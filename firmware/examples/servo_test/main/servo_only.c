#include <stdio.h>
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "esp_timer.h"
#include "nvs_flash.h"
#include "nvs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define SERVO_GPIO 23
#define RUN_KEY "sg_only01"
static bool claim_run(void) {
    esp_err_t err=nvs_flash_init();
    if(err!=ESP_OK) { printf("TEST SKIPPED | NVS init: %s\n",esp_err_to_name(err)); return false; }
    nvs_handle_t nvs;
    if(nvs_open("servo_solo",NVS_READWRITE,&nvs)!=ESP_OK) return false;
    uint8_t consumed=0;
    err=nvs_get_u8(nvs,RUN_KEY,&consumed);
    if((err==ESP_OK && consumed) || (err!=ESP_OK && err!=ESP_ERR_NVS_NOT_FOUND)) {
        nvs_close(nvs); printf("TEST SKIPPED | run already consumed or marker unreadable\n"); return false;
    }
    err=nvs_set_u8(nvs,RUN_KEY,1);
    if(err==ESP_OK) err=nvs_commit(nvs);
    nvs_close(nvs);
    return err==ESP_OK;
}
static void keep_other_modules_inactive(void) {
    // Known wiring: assert RFID/TFT reset, deselect SPI CS, hold HC-SR04 TRIG low.
    // No SPI drivers or other sensor/application tasks are started.
    gpio_config_t output={.pin_bit_mask=(1ULL<<11)|(1ULL<<20)|(1ULL<<21)|(1ULL<<10)|(1ULL<<18),
        .mode=GPIO_MODE_OUTPUT};
    ESP_ERROR_CHECK(gpio_config(&output));
    gpio_set_level(10,1); gpio_set_level(18,1);
    gpio_set_level(11,0); gpio_set_level(20,0); gpio_set_level(21,0);
}
void app_main(void) {
    setvbuf(stdout,NULL,_IOLBF,BUFSIZ);
    keep_other_modules_inactive();
    ledc_timer_config_t timer={.speed_mode=LEDC_LOW_SPEED_MODE,
        .duty_resolution=LEDC_TIMER_14_BIT,.timer_num=LEDC_TIMER_0,
        .freq_hz=50,.clk_cfg=LEDC_AUTO_CLK};
    ESP_ERROR_CHECK(ledc_timer_config(&timer));
    ledc_channel_config_t channel={.gpio_num=SERVO_GPIO,.speed_mode=LEDC_LOW_SPEED_MODE,
        .channel=LEDC_CHANNEL_0,.intr_type=LEDC_INTR_DISABLE,.timer_sel=LEDC_TIMER_0,.duty=0,.hpoint=0};
    ESP_ERROR_CHECK(ledc_channel_config(&channel));
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    vTaskDelay(pdMS_TO_TICKS(3000));
    printf("SG90 SOLO v1.1.0 | GPIO23 50Hz | RFID/TFT held reset, ultrasonic inactive\n");
    if(claim_run()) {
        for(int seconds=5;seconds>0;seconds--) {
            printf("VIDEO COUNTDOWN %d\n",seconds);
            vTaskDelay(pdMS_TO_TICKS(1000));
        }
        const unsigned pulses[]={1500,1400,1600,1400,1600,1400,1600,1400,1600,1500};
        printf("TEST START | duration_ms=10000 | pulse_us=1400..1600\n");
        int64_t start=esp_timer_get_time();
        TickType_t previous=xTaskGetTickCount();
        for(unsigned step=0;step<10;step++) {
            uint32_t duty=(pulses[step]*(1U<<14)+10000)/20000;
            ESP_ERROR_CHECK(ledc_set_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,duty));
            ESP_ERROR_CHECK(ledc_update_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0));
            printf("SOLO STEP %u/10 | pulse_us=%u\n",step+1,pulses[step]);
            vTaskDelayUntil(&previous,pdMS_TO_TICKS(1000));
        }
        ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
        printf("TEST DONE | elapsed_ms=%lld | PWM STOPPED | no automatic repeat\n",
            (long long)((esp_timer_get_time()-start)/1000));
    }
    while(1) vTaskDelay(pdMS_TO_TICKS(1000));
}
