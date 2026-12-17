#include "hardware.h"
#include "core/servo_math.h"
#include "driver/ledc.h"
#include "driver/gpio.h"
#include "esp_attr.h"
#include "esp_intr_alloc.h"
#include "hal/gpio_ll.h"
#include "soc/gpio_struct.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include <string.h>
static SemaphoreHandle_t lock;
static bool moving, done, raw, ready, failed, paused;
static int estimate = -1, target = -1;
static int command_us = -1, tune_target, tune_step_us;
static bool tuning;
static unsigned close_us, open_us;
static int64_t raw_deadline, next_step;
static portMUX_TYPE signal_mux = portMUX_INITIALIZER_UNLOCKED;
static servo_signal_t signal_stats;
static int64_t rising_us, previous_rising_us;
static void IRAM_ATTR signal_edge(void *arg) {
    (void)arg;
    int64_t now = esp_timer_get_time();
    portENTER_CRITICAL_ISR(&signal_mux);
    if (gpio_ll_get_level(&GPIO, SERVO_GPIO)) {
        if (previous_rising_us) {
            uint32_t period = (uint32_t)(now - previous_rising_us);
            if (!signal_stats.min_period_us || period < signal_stats.min_period_us)
                signal_stats.min_period_us = period;
            if (period > signal_stats.max_period_us)
                signal_stats.max_period_us = period;
        }
        rising_us = previous_rising_us = now;
    } else if (rising_us) {
        uint32_t width = (uint32_t)(now - rising_us);
        rising_us = 0;
        if (signal_stats.count < 4)
            signal_stats.first_high_us[signal_stats.count] = width;
        signal_stats.count++;
        signal_stats.last_high_us = width;
        if (!signal_stats.min_high_us || width < signal_stats.min_high_us)
            signal_stats.min_high_us = width;
        if (width > signal_stats.max_high_us)
            signal_stats.max_high_us = width;
    }
    portEXIT_CRITICAL_ISR(&signal_mux);
}
servo_signal_t servo_signal_read(void) {
    portENTER_CRITICAL(&signal_mux);
    servo_signal_t value = signal_stats;
    portEXIT_CRITICAL(&signal_mux);
    return value;
}
static bool output(unsigned us) {
    uint32_t duty = (us * (1U << 14) + 10000) / SERVO_FRAME_US;
    bool ok = ledc_set_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, duty) == ESP_OK &&
              ledc_update_duty(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0) == ESP_OK;
    command_us = ok ? (int)us : -1;
    return ok;
}
static bool begin_output(unsigned us) {
    // Output begins10ms into a freshly reset20ms frame, not at an arbitrary counter phase.
    if (ledc_timer_pause(LEDC_LOW_SPEED_MODE, LEDC_TIMER_0) != ESP_OK)
        return false;
    ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
    if (ledc_timer_rst(LEDC_LOW_SPEED_MODE, LEDC_TIMER_0) != ESP_OK)
        return false;
    portENTER_CRITICAL(&signal_mux);
    memset(&signal_stats, 0, sizeof(signal_stats));
    rising_us = previous_rising_us = 0;
    portEXIT_CRITICAL(&signal_mux);
    bool ok = output(us);
    if (ledc_timer_resume(LEDC_LOW_SPEED_MODE, LEDC_TIMER_0) != ESP_OK)
        ok = false;
    if (!ok)
        ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
    return ok;
}
static void worker(void *arg) {
    (void)arg;
    while (1) {
        xSemaphoreTake(lock, portMAX_DELAY);
        int64_t now = esp_timer_get_time();
        // A normal completion must not shorten the final HIGH pulse. STOP remains immediate.
        if (moving && raw && now >= raw_deadline && !gpio_get_level(SERVO_GPIO)) {
            ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
            moving = false;
            done = true;
        }
        if (moving && tuning && now >= next_step && !gpio_get_level(SERVO_GPIO)) {
            // No catch-up after scheduling delays. Endpoint tests use 7us per frame, jogs 2us.
            next_step = now + 20000;
            int delta = tune_target - command_us;
            int step = delta > tune_step_us ? tune_step_us :
                       delta < -tune_step_us ? -tune_step_us : delta;
            if (!output((unsigned)(command_us + step))) {
                moving = tuning = false;
                failed = true;
                command_us = -1;
                ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
            } else if (command_us == tune_target) {
                tuning = false;
                raw = true;
                raw_deadline = now + 300000;
            }
        }
        if (moving && !raw && !tuning && now >= next_step && !gpio_get_level(SERVO_GPIO)) {
            next_step = now + SERVO_STEP_MS * 1000;
            estimate = servo_next_angle(estimate, target);
            unsigned us = servo_angle_pulse(estimate, close_us, open_us);
            if (!output(us)) {
                moving = false;
                failed = true;
                estimate = -1;
                ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
            } else if (estimate == target) {
                raw = true;
                raw_deadline = now + 300000;
            }
        }
        xSemaphoreGive(lock);
        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
bool servo_init(void) {
    lock = xSemaphoreCreateMutex();
    if (!lock)
        return false;
    ledc_timer_config_t timer = {.speed_mode = LEDC_LOW_SPEED_MODE,
                                 .duty_resolution = LEDC_TIMER_14_BIT,
                                 .timer_num = LEDC_TIMER_0,
                                 .freq_hz = 50,
                                 .clk_cfg = LEDC_AUTO_CLK};
    ledc_channel_config_t channel = {.gpio_num = SERVO_GPIO,
                                     .speed_mode = LEDC_LOW_SPEED_MODE,
                                     .channel = LEDC_CHANNEL_0,
                                     .timer_sel = LEDC_TIMER_0,
                                     .duty = 0,
                                     .hpoint = SERVO_HPOINT_TICKS};
    if (ledc_timer_config(&timer) != ESP_OK || ledc_channel_config(&channel) != ESP_OK ||
        ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0) != ESP_OK)
        return false;
    esp_err_t isr_result = gpio_install_isr_service(ESP_INTR_FLAG_IRAM);
    if (isr_result != ESP_OK && isr_result != ESP_ERR_INVALID_STATE)
        return false;
    if (gpio_input_enable(SERVO_GPIO) != ESP_OK ||
        gpio_set_intr_type(SERVO_GPIO, GPIO_INTR_ANYEDGE) != ESP_OK ||
        gpio_isr_handler_add(SERVO_GPIO, signal_edge, NULL) != ESP_OK ||
        gpio_intr_enable(SERVO_GPIO) != ESP_OK)
        return false;
    ready = xTaskCreate(worker, "servo", 3072, NULL, 4, NULL) == pdPASS;
    return ready;
}
bool servo_move(int angle, unsigned a, unsigned b) {
    if (!ready || angle < 0 || angle > SERVO_OPEN_ANGLE)
        return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool accept = !moving && estimate >= 0;
    if (accept) {
        accept = begin_output(servo_angle_pulse(estimate, a, b));
    }
    if (accept) {
        close_us = a;
        open_us = b;
        target = angle;
        raw = false;
        tuning = false;
        done = false;
        moving = true;
        next_step = esp_timer_get_time() + SERVO_STEP_MS * 1000;
    }
    xSemaphoreGive(lock);
    return accept;
}
bool servo_pulse(unsigned us) {
    // Raw positioning is only the explicit unloaded center initialization.
    // All subsequent calibration movement uses the firmware-limited slew path.
    if (!ready || us != 1500)
        return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool accept = !moving && command_us < 0;
    if (accept) {
        accept = begin_output(us);
        if (accept) {
            raw = true;
            tuning = false;
            moving = true;
            done = false;
            estimate = target = -1;
            raw_deadline = esp_timer_get_time() + 500000;
        }
    }
    xSemaphoreGive(lock);
    return accept;
}
int servo_tune_position(void) {
    if (!lock) return -1;
    xSemaphoreTake(lock, portMAX_DELAY);
    int value = command_us;
    xSemaphoreGive(lock);
    return value;
}
bool servo_reference(unsigned us) {
    if (!ready || us < 500 || us > 2400)
        return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool accept = !moving && command_us < 0;
    // An operator-observed starting position seeds the next ramp without energizing the servo.
    if (accept)
        command_us = (int)us;
    xSemaphoreGive(lock);
    return accept;
}
bool servo_tune(unsigned us, bool saved_endpoint) {
    int min_us = saved_endpoint ? 500 : 600;
    int max_us = saved_endpoint ? 2400 : 2300;
    if (!ready || us < (unsigned)min_us || us > (unsigned)max_us) return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    // A saved endpoint may use the full range; both modes use the same slow worker.
    int delta = (int)us - command_us;
    bool accept = !moving && command_us >= min_us && command_us <= max_us &&
                  (saved_endpoint || (delta >= -110 && delta <= 110));
    if (accept) accept = begin_output((unsigned)command_us);
    if (accept) {
        tune_target = (int)us;
        tune_step_us = saved_endpoint ? 7 : 2;
        tuning = true;
        raw = false;
        moving = true;
        done = false;
        estimate = target = -1;
        next_step = esp_timer_get_time() + 20000;
    }
    xSemaphoreGive(lock);
    return accept;
}
bool servo_pause_motion(bool pause) {
    if (!ready) return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool ok;
    if (pause) {
        ok = done || (moving && !tuning && estimate >= 0 && command_us >= 0 &&
                      ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0) == ESP_OK);
        if (ok && !done) {
            paused = true;
            moving = false;
        }
    } else {
        ok = paused && begin_output((unsigned)command_us);
        if (ok) {
            int64_t now = esp_timer_get_time();
            next_step = now + SERVO_STEP_MS * 1000;
            if (raw) raw_deadline = now + 300000;
            paused = false;
            moving = true;
        }
    }
    xSemaphoreGive(lock);
    return ok;
}
void servo_stop(void) {
    if (!lock)
        return;
    xSemaphoreTake(lock, portMAX_DELAY);
    if (ready)
        ledc_stop(LEDC_LOW_SPEED_MODE, LEDC_CHANNEL_0, 0);
    moving = done = tuning = paused = false;
    command_us = -1;
    estimate = target = -1;
    xSemaphoreGive(lock);
}
void servo_assert_position(int angle) {
    if (!lock)
        return;
    xSemaphoreTake(lock, portMAX_DELAY);
    if (!moving)
        estimate = target = angle;
    xSemaphoreGive(lock);
}
bool servo_take_done(void) {
    if (!lock)
        return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool value = done;
    done = false;
    xSemaphoreGive(lock);
    return value;
}
bool servo_take_fault(void) {
    if (!lock)
        return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool value = failed;
    failed = false;
    xSemaphoreGive(lock);
    return value;
}
bool servo_moving(void) {
    if (!lock)
        return false;
    xSemaphoreTake(lock, portMAX_DELAY);
    bool value = moving;
    xSemaphoreGive(lock);
    return value;
}
int servo_estimate(void) {
    if (!lock)
        return -1;
    xSemaphoreTake(lock, portMAX_DELAY);
    int value = estimate;
    xSemaphoreGive(lock);
    return value;
}
int servo_target(void) {
    if (!lock)
        return -1;
    xSemaphoreTake(lock, portMAX_DELAY);
    int value = target;
    xSemaphoreGive(lock);
    return value;
}
