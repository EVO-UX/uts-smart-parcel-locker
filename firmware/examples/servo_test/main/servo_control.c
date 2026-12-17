#include <stdio.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

typedef enum { IDLE, COUNTDOWN, RUNNING } test_state_t;
_Static_assert(SERVO_OUTPUT_GPIO==3 || SERVO_OUTPUT_GPIO==23,"Unsupported servo test GPIO");
static test_state_t state=IDLE;
static int64_t deadline,start;
static int64_t duration_us=10000000,step_us=1000000;
static int previous_step=-1,previous_count=-1;
static const char *state_name(void) { return state==IDLE?"IDLE":state==COUNTDOWN?"COUNTDOWN":"RUNNING"; }
static void stop_pwm(const char *reason) {
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    state=IDLE;
    printf("%s | PWM STOPPED\n",reason);
}
static void status(void) {
    printf("STATUS | protocol=SG90CTRL2 | state=%s | gpio=%d | duration_ms=%lld | run_min_us=850 | run_max_us=2150\n",state_name(),SERVO_OUTPUT_GPIO,(long long)(duration_us/1000));
}
static void command(const char *line) {
    if(!strcmp(line,"STOP")) { stop_pwm("TEST STOPPED"); status(); }
    else if(!strcmp(line,"STATUS")) status();
    else if(!strcmp(line,"RUN") || !strcmp(line,"PULSE")) {
        if(state!=IDLE) { printf("BUSY | state=%s\n",state_name()); return; }
        state=COUNTDOWN; deadline=esp_timer_get_time()+3000000;
        duration_us=!strcmp(line,"PULSE")?500000:10000000;
        step_us=duration_us==500000?250000:1000000;
        previous_count=-1; previous_step=-1;
        printf("ACK %s | protocol=SG90CTRL2 | countdown_ms=3000 | duration_ms=%lld\n",line,(long long)(duration_us/1000));
    } else if(*line) printf("ERROR | commands: RUN PULSE STOP STATUS\n");
}
void app_main(void) {
    gpio_config_t inactive={.pin_bit_mask=(1ULL<<11)|(1ULL<<20)|(1ULL<<21)|(1ULL<<10)|(1ULL<<18),.mode=GPIO_MODE_OUTPUT};
    ESP_ERROR_CHECK(gpio_config(&inactive));
    gpio_set_level(10,1); gpio_set_level(18,1);
    gpio_set_level(11,0); gpio_set_level(20,0); gpio_set_level(21,0);
    ledc_timer_config_t timer={.speed_mode=LEDC_LOW_SPEED_MODE,.duty_resolution=LEDC_TIMER_14_BIT,
        .timer_num=LEDC_TIMER_0,.freq_hz=50,.clk_cfg=LEDC_AUTO_CLK};
    ESP_ERROR_CHECK(ledc_timer_config(&timer));
    ledc_channel_config_t channel={.gpio_num=SERVO_OUTPUT_GPIO,.speed_mode=LEDC_LOW_SPEED_MODE,.channel=LEDC_CHANNEL_0,
        .intr_type=LEDC_INTR_DISABLE,.timer_sel=LEDC_TIMER_0,.duty=0,.hpoint=0};
    ESP_ERROR_CHECK(ledc_channel_config(&channel));
    ESP_ERROR_CHECK(ledc_stop(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,0));
    usb_serial_jtag_driver_config_t usb={.tx_buffer_size=4096,.rx_buffer_size=256};
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb));
    usb_serial_jtag_vfs_use_driver();
    fcntl(fileno(stdout),F_SETFL,O_NONBLOCK); // Host disconnect must not block the ten-second cutoff.
    setvbuf(stdout,NULL,_IOLBF,BUFSIZ);
    printf("SG90 SOLO CONTROL v2.3.0 | GPIO%d | other modules inactive | idle until command\n",SERVO_OUTPUT_GPIO);
    status();
    char line[32]; size_t used=0; bool overflow=false;
    while(1) {
        uint8_t bytes[64];
        int n=usb_serial_jtag_read_bytes(bytes,sizeof(bytes),0);
        for(int i=0;i<n;i++) {
            char c=(char)bytes[i];
            if(c=='\r') continue;
            if(c=='\n') {
                if(!overflow) { line[used]=0; command(line); }
                else printf("ERROR | command too long\n");
                used=0; overflow=false;
            } else if(used<sizeof(line)-1) line[used++]=c;
            else overflow=true;
        }
        int64_t now=esp_timer_get_time();
        if(state==COUNTDOWN) {
            if(now>=deadline) {
                state=RUNNING; start=now;
                printf("TEST START | duration_ms=%lld\n",(long long)(duration_us/1000));
            } else {
                int seconds=(int)((deadline-now+999999)/1000000);
                if(seconds!=previous_count) { previous_count=seconds; printf("COUNTDOWN %d\n",seconds); }
            }
        }
        if(state==RUNNING) {
            if(now-start>=duration_us) {
                int64_t elapsed=now-start;
                stop_pwm("TEST DONE");
                printf("ELAPSED_MS %lld\n",(long long)(elapsed/1000));
                status();
            } else {
                int step=(int)((now-start)/step_us);
                if(step!=previous_step) {
                    unsigned pulse=duration_us==500000?((step&1)?1550:1450):
                        (step==0 || step==9)?1500:(step&1)?850:2150;
                    uint32_t duty=(pulse*(1U<<14)+10000)/20000;
                    ESP_ERROR_CHECK(ledc_set_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0,duty));
                    ESP_ERROR_CHECK(ledc_update_duty(LEDC_LOW_SPEED_MODE,LEDC_CHANNEL_0));
                    printf("STEP %d/%d | pulse_us=%u\n",step+1,duration_us==500000?2:10,pulse);
                    previous_step=step;
                }
            }
        }
        vTaskDelay(1);
    }
}
