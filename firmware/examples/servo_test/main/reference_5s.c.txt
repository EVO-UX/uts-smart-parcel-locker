#include <stdio.h>
#include "driver/ledc.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

// Standalone positional-servo test. No RFID, screen, Wi-Fi or card-writing code.
// SG90: orange/yellow=GPIO23, red=5V, brown=common GND.
// These two pulses were exercised in the preceding hardware test.
#define SERVO_GPIO 23
#define POSITION_A_US 1000
#define POSITION_B_US 2000
#define TEST_DURATION_US 5000000LL
#define STEP_DURATION_US 500000LL

static void set_pulse(unsigned us) {
    unsigned duty=(us*(1U<<14)+10000)/20000;
    ESP_ERROR_CHECK(ledc_set_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,duty));
    ESP_ERROR_CHECK(ledc_update_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0));
}
void app_main(void) {
    setvbuf(stdout,NULL,_IOLBF,BUFSIZ);
    ledc_timer_config_t timer={.speed_mode=LEDC_LOW_SPEED_MODE,
        .duty_resolution=LEDC_TIMER_14_BIT,.timer_num=LEDC_TIMER_0,
        .freq_hz=50,.clk_cfg=LEDC_AUTO_CLK};
    ESP_ERROR_CHECK(ledc_timer_config(&timer));
    ledc_channel_config_t channel={.gpio_num=SERVO_GPIO,
        .speed_mode=LEDC_LOW_SPEED_MODE,.channel=LEDC_CHANNEL_0,
        .intr_type=LEDC_INTR_DISABLE,.timer_sel=LEDC_TIMER_0,.duty=0,.hpoint=0};
    ESP_ERROR_CHECK(ledc_channel_config(&channel));
    // Leave the output idle while the operator and serial terminal get ready.
    vTaskDelay(pdMS_TO_TICKS(3000));
    printf("SERVO ONLY v1.0.0 | GPIO23 | 50Hz | positional back-and-forth | START IN 3s\n");
    vTaskDelay(pdMS_TO_TICKS(3000));
    printf("TEST START | duration_ms=5000 | positions_us=1000,2000 | step_ms=500\n");
    int64_t start=esp_timer_get_time();
    int previous=-1;
    while(1) {
        int64_t elapsed=esp_timer_get_time()-start;
        if(elapsed>=TEST_DURATION_US) break;
        int step=(int)(elapsed/STEP_DURATION_US);
        if(step!=previous) {
            unsigned pulse=(step&1)?POSITION_B_US:POSITION_A_US;
            set_pulse(pulse);
            printf("STEP %d/10 | elapsed_ms=%lld | pulse_us=%u\n",
                step+1,(long long)(elapsed/1000),pulse);
            previous=step;
        }
        vTaskDelay(1);
    }
    // End signal generation after five seconds rather than continuing to hold a position.
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    printf("TEST DONE | elapsed_ms=%lld | PWM STOPPED | runs once per reset\n",
        (long long)((esp_timer_get_time()-start)/1000));
    while(1) vTaskDelay(pdMS_TO_TICKS(1000));
}
