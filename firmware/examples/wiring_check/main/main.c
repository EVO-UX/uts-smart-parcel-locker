#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "driver/ledc.h"
#include "esp_timer.h"
#include "esp_rom_sys.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
#include "locker_peripherals.h"
#include "rfid_card.h"
#include "nvs_flash.h"
#include "nvs.h"

// Requires a verified ECHO voltage divider, isolated positive supplies and common GND.
#define TRIG_PIN 21
#define ECHO_PIN 22
#define OCCUPIED_LIMIT_US (8U*58U+1U) // <=8cm present; diagnostic only.
#define SERVO_DURATION_US 10000000LL
#define SERVO_MIN_US 600
#define SERVO_MAX_US 2400
#define SERVO_TEST_RUN_ID "20261207_mg90_repeat03"
#if RUN_SERVO_GENTLE_TEST
static bool claim_servo_test(void) {
    // Persist BEFORE moving: a reset or power interruption must not repeat this run.
    // Keep all existing NVS data; initialization failures skip motion, never erase.
    esp_err_t err=nvs_flash_init();
    if(err!=ESP_OK) {
        printf("SERVO TEST SKIPPED | NVS init failed: %s\n",esp_err_to_name(err));
        return false;
    }
    nvs_handle_t handle;
    err=nvs_open("servo_test",NVS_READWRITE,&handle);
    if(err!=ESP_OK) {
        printf("SERVO TEST SKIPPED | NVS open failed\n"); return false;
    }
    char previous[64]; size_t size=sizeof(previous);
    err=nvs_get_str(handle,"last_run",previous,&size);
    if(err==ESP_OK && !strcmp(previous,SERVO_TEST_RUN_ID)) {
        nvs_close(handle);
        printf("SERVO TEST ALREADY CONSUMED | run_id=%s | PWM stays stopped\n",SERVO_TEST_RUN_ID);
        return false;
    }
    if(err!=ESP_OK && err!=ESP_ERR_NVS_NOT_FOUND) {
        nvs_close(handle); printf("SERVO TEST SKIPPED | cannot verify run marker\n"); return false;
    }
    err=nvs_set_str(handle,"last_run",SERVO_TEST_RUN_ID);
    if(err==ESP_OK) err=nvs_commit(handle);
    nvs_close(handle);
    if(err!=ESP_OK) {
        printf("SERVO TEST SKIPPED | cannot persist run marker\n"); return false;
    }
    printf("SERVO TEST CLAIMED | run_id=%s | automatic repeats blocked\n",SERVO_TEST_RUN_ID);
    return true;
}
#endif
static TaskHandle_t range_task;
static portMUX_TYPE echo_mux=portMUX_INITIALIZER_UNLOCKED;
static volatile int64_t rise_us;
static volatile uint32_t echo_width;
static volatile unsigned accepted,timeout_count,invalid_count;

typedef struct { int event; char uid[30],name[17],student_id[17]; } card_event_t;
static QueueHandle_t card_queue;
static void card_display(void *arg) {
    card_event_t card;
    while(1) if(xQueueReceive(card_queue,&card,portMAX_DELAY)==pdTRUE) {
        locker_show_card_test(card.event,card.uid,card.name,card.student_id);
        printf("TFT CARD FRAME | event=%d | UID=%s | profile=%s\n",card.event,card.uid,card.event==2?card.name:"not verified");
    }
}
static void card_reader(void *arg) {
    bool online=false;
    int64_t next_probe=0,last_health=0;
    while(1) {
        int64_t now=esp_timer_get_time();
        if(!online && now>=next_probe) {
            online=rfid_card_init();
            card_event_t event={.event=online?0:-1};
            xQueueOverwrite(card_queue,&event);
            next_probe=esp_timer_get_time()+10000000;
            last_health=esp_timer_get_time();
        }
        if(online) {
            card_event_t card={0};
            card.event=rfid_card_poll(card.uid,card.name,card.student_id);
            if(card.event) xQueueOverwrite(card_queue,&card);
            if(now-last_health>3000000) {
                online=rfid_card_online(); last_health=now;
                if(!online) {
                    card_event_t event={.event=-1}; xQueueOverwrite(card_queue,&event);
                    next_probe=0;
                }
            }
        }
        vTaskDelay(pdMS_TO_TICKS(100));
    }
}
static void echo_isr(void *arg) {
    int64_t now=esp_timer_get_time();
    BaseType_t wake=pdFALSE;
    portENTER_CRITICAL_ISR(&echo_mux);
    if(gpio_get_level(ECHO_PIN)) rise_us=now;
    else if(rise_us) {
        echo_width=(uint32_t)(now-rise_us); rise_us=0;
        vTaskNotifyGiveFromISR(range_task,&wake);
    }
    portEXIT_CRITICAL_ISR(&echo_mux);
    if(wake) portYIELD_FROM_ISR();
}
static void ranging(void *arg) {
    // Let app_main enable the ISR before emitting the first trigger pulse.
    vTaskDelay(pdMS_TO_TICKS(20));
    unsigned sample=0;
    TickType_t previous=xTaskGetTickCount();
    while(1) {
        unsigned width=0;
        ++sample;
        if(gpio_get_level(ECHO_PIN)) {
            invalid_count++;
            printf("ULTRA #%u | ECHO_STUCK_HIGH | status=Occupancy unknown | TRIG=21 ECHO=22\n",sample);
        } else {
            ulTaskNotifyTake(pdTRUE,0);
            portENTER_CRITICAL(&echo_mux); rise_us=0; echo_width=0; portEXIT_CRITICAL(&echo_mux);
            gpio_set_level(TRIG_PIN,0); esp_rom_delay_us(3);
            gpio_set_level(TRIG_PIN,1); esp_rom_delay_us(12); gpio_set_level(TRIG_PIN,0);
            if(ulTaskNotifyTake(pdTRUE,pdMS_TO_TICKS(40))) {
                portENTER_CRITICAL(&echo_mux); width=echo_width; portEXIT_CRITICAL(&echo_mux);
                float cm=width/58.0f;
                if(cm>=2 && cm<=400) {
                    accepted++;
                    int occupied=width<OCCUPIED_LIMIT_US;
                    printf("ULTRA #%u | echo_us=%u | distance_cm=%.2f | status=Locker is %s | valid=%u timeout=%u invalid=%u\n",
                        sample,width,(double)cm,occupied?"occupied":"vacant",accepted,timeout_count,invalid_count);
                } else {
                    invalid_count++;
                            printf("ULTRA #%u | echo_us=%u | OUT_OF_RANGE | status=Occupancy unknown\n",sample,width);
                }
            } else {
                timeout_count++;
                    printf("ULTRA #%u | NO_ECHO_TIMEOUT | status=Occupancy unknown | valid=%u timeout=%u invalid=%u\n",
                    sample,accepted,timeout_count,invalid_count);
            }
        }
        vTaskDelayUntil(&previous,pdMS_TO_TICKS(200));
    }
}
static void sensor_init(void) {
    card_queue=xQueueCreate(1,sizeof(card_event_t));
    if(!card_queue) ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    if(xTaskCreate(card_display,"card_tft",4096,NULL,1,NULL)!=pdPASS)
        ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    gpio_config_t trig={.pin_bit_mask=1ULL<<TRIG_PIN,.mode=GPIO_MODE_OUTPUT};
    gpio_config_t echo={.pin_bit_mask=1ULL<<ECHO_PIN,.mode=GPIO_MODE_INPUT,.intr_type=GPIO_INTR_ANYEDGE};
    ESP_ERROR_CHECK(gpio_config(&trig)); gpio_set_level(TRIG_PIN,0);
    ESP_ERROR_CHECK(gpio_config(&echo));
    ESP_ERROR_CHECK(gpio_install_isr_service(0));
    // Set the task handle before enabling the interrupt handler.
    ESP_ERROR_CHECK(gpio_intr_disable(ECHO_PIN));
    ESP_ERROR_CHECK(gpio_isr_handler_add(ECHO_PIN,echo_isr,NULL));
    BaseType_t ok=xTaskCreate(ranging,"ultrasonic",4096,NULL,5,&range_task);
    if(ok!=pdPASS) ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    ESP_ERROR_CHECK(gpio_intr_enable(ECHO_PIN));
}
void app_main(void) {
    gpio_config_t servo_off={.pin_bit_mask=1ULL<<3,.mode=GPIO_MODE_OUTPUT};
    ESP_ERROR_CHECK(gpio_config(&servo_off)); gpio_set_level(3,0);
    setvbuf(stdout,NULL,_IOLBF,BUFSIZ);
    vTaskDelay(pdMS_TO_TICKS(3000));
    printf("SMARTBOX WIRING CHECK v1.0.0 | distance <=8cm occupied; >8cm vacant | SERVO GPIO3 LOW, NO MOTION | no card writes\n");
    locker_peripherals_init_passive();
    printf("TFT: card prompts and scanned card information only; occupancy stays in terminal\n");
    sensor_init();
    if(xTaskCreate(card_reader,"card_reader",6144,NULL,2,NULL)!=pdPASS)
        ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    printf("ULTRASONIC: HC-SR04 | TRIG=21 ECHO=22 through verified divider | readings every 200ms\n");
#if RUN_SERVO_GENTLE_TEST
    if(claim_servo_test()) {
    printf("MG90S GENTLE TEST | starts in 5s | 1400..1600us | duration_ms=10000 | observe motor\n");
    vTaskDelay(pdMS_TO_TICKS(5000));
    const unsigned pulses[]={1500,1400,1600,1400,1600,1400,1600,1400,1600,1500};
    int64_t gentle_start=esp_timer_get_time();
    TickType_t step_tick=xTaskGetTickCount();
    for(unsigned i=0;i<10;i++) {
        uint32_t duty=(pulses[i]*(1U<<14)+10000)/20000;
        ESP_ERROR_CHECK(ledc_set_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,duty));
        ESP_ERROR_CHECK(ledc_update_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0));
        printf("MG90S STEP %u/10 | pulse_us=%u\n",i+1,pulses[i]);
        vTaskDelay(pdMS_TO_TICKS(40));
        locker_servo_diagnostics();
        vTaskDelayUntil(&step_tick,pdMS_TO_TICKS(1000));
    }
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    printf("MG90S GENTLE TEST DONE | elapsed_ms=%lld | PWM STOPPED\n",
        (long long)((esp_timer_get_time()-gentle_start)/1000));
    } else {
        ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    }
#elif RUN_SERVO_TEST
    printf("SERVO: unloaded 600..2400us wide-range test starts in 5s; stop power if mechanically blocked\n");
    vTaskDelay(pdMS_TO_TICKS(5000));
    int64_t start=esp_timer_get_time();
    int last=-1;
    printf("SERVO TEST START | duration_ms=10000 | range_us=600,2400 | physical angle unverified\n");
    while(esp_timer_get_time()-start<SERVO_DURATION_US) {
        int step=(int)((esp_timer_get_time()-start)/1000000);
        if(step!=last) {
            unsigned pulse=(step&1)?SERVO_MAX_US:SERVO_MIN_US;
            uint32_t duty=(pulse*(1U<<14)+10000)/20000;
            ESP_ERROR_CHECK(ledc_set_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,duty));
            ESP_ERROR_CHECK(ledc_update_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0));
            printf("SERVO STEP %d/10 | pulse_us=%u\n",step+1,pulse);
            last=step;
        }
        vTaskDelay(1);
    }
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    printf("SERVO TEST DONE | elapsed_ms=%lld | PWM STOPPED | ultrasonic continues\n",
        (long long)((esp_timer_get_time()-start)/1000));
#else
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    printf("SERVO AUTO TEST DISABLED | PWM STOPPED | ultrasonic continues\n");
#endif
    while(1) vTaskDelay(pdMS_TO_TICKS(1000));
}
