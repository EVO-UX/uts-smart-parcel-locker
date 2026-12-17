#include "hardware.h"
#include "core/sensor_filter.h"
#include "driver/gpio.h"
#include "esp_timer.h"
#include "esp_rom_sys.h"
#include "esp_attr.h"
#include "esp_intr_alloc.h"
#include "hal/gpio_ll.h"
#include "soc/gpio_struct.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
static portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
static TaskHandle_t worker;
static volatile bool active;
static volatile int64_t rise, echo_finished_us;
static volatile uint32_t width, timeouts;
static sensor_filter_t filter;
static ultrasonic_diagnostics_t diagnostics;
static int64_t trigger_rising_us;
static void IRAM_ATTR trigger_irq(void *p) {
    (void)p;
    int64_t now = esp_timer_get_time();
    portENTER_CRITICAL_ISR(&mux);
    if (gpio_ll_get_level(&GPIO, ULTRA_TRIG)) {
        diagnostics.trigger_rises++;
        trigger_rising_us = now;
    } else {
        diagnostics.trigger_falls++;
        if (trigger_rising_us)
            diagnostics.last_trigger_high_us = (uint32_t)(now - trigger_rising_us);
        trigger_rising_us = 0;
    }
    portEXIT_CRITICAL_ISR(&mux);
}
static void IRAM_ATTR echo_irq(void *p) {
    (void)p;
    BaseType_t wake = pdFALSE;
    int64_t now = esp_timer_get_time();
    portENTER_CRITICAL_ISR(&mux);
    bool high = gpio_ll_get_level(&GPIO, ULTRA_ECHO);
    if (high)
        diagnostics.echo_rises++;
    else
        diagnostics.echo_falls++;
    if (active) {
        if (high)
            rise = now;
        else if (rise) {
            width = (uint32_t)(now - rise);
            echo_finished_us = now;
            rise = 0;
            active = false;
            vTaskNotifyGiveFromISR(worker, &wake);
        }
    }
    portEXIT_CRITICAL_ISR(&mux);
    if (wake)
        portYIELD_FROM_ISR();
}
static void sample(void *p) {
    (void)p;
    vTaskDelay(pdMS_TO_TICKS(30));
    TickType_t previous = xTaskGetTickCount();
    while (1) {
        bool valid = false;
        uint32_t pulse = 0;
        int64_t completed_us = 0;
        if (!gpio_get_level(ULTRA_ECHO)) {
            ulTaskNotifyTake(pdTRUE, 0);
            portENTER_CRITICAL(&mux);
            rise = 0;
            width = 0;
            active = true;
            diagnostics.trigger_requests++;
            diagnostics.last_result = 2; // Trigger sent, no completed echo yet.
            portEXIT_CRITICAL(&mux);
            gpio_set_level(ULTRA_TRIG, 0);
            esp_rom_delay_us(3);
            gpio_set_level(ULTRA_TRIG, 1);
            esp_rom_delay_us(12);
            gpio_set_level(ULTRA_TRIG, 0);
            if (ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(40))) {
                portENTER_CRITICAL(&mux);
                pulse = width;
                completed_us = echo_finished_us;
                diagnostics.last_echo_high_us = pulse;
                diagnostics.last_result = pulse >= 116 && pulse <= 23200 ? 0 : 3;
                portEXIT_CRITICAL(&mux);
                valid = true;
            }
        } else {
            portENTER_CRITICAL(&mux);
            diagnostics.echo_high_skips++;
            diagnostics.last_result = 1;
            portEXIT_CRITICAL(&mux);
        }
        portENTER_CRITICAL(&mux);
        active = false;
        if (!valid)
            timeouts++;
        // Freshness follows the actual echo edge, not a potentially delayed task wake after flash
        // IO.
        sensor_filter_push(&filter, valid, pulse / 58.0f,
                           (uint64_t)((valid ? completed_us : esp_timer_get_time()) / 1000));
        portEXIT_CRITICAL(&mux);
        vTaskDelayUntil(&previous, pdMS_TO_TICKS(SENSOR_SAMPLE_MS));
    }
}
bool ultrasonic_init(void) {
    // Input readback observes the MCU pad only; it does not measure the module connector.
    gpio_config_t trig = {.pin_bit_mask = 1ULL << ULTRA_TRIG,
                          .mode = GPIO_MODE_INPUT_OUTPUT,
                          .intr_type = GPIO_INTR_ANYEDGE};
    gpio_config_t echo = {.pin_bit_mask = 1ULL << ULTRA_ECHO,
                          .mode = GPIO_MODE_INPUT,
                          .intr_type = GPIO_INTR_ANYEDGE};
    if (gpio_config(&trig) != ESP_OK || gpio_set_level(ULTRA_TRIG, 0) != ESP_OK ||
        gpio_config(&echo) != ESP_OK)
        return false;
    esp_err_t result = gpio_install_isr_service(ESP_INTR_FLAG_IRAM);
    if (result != ESP_OK && result != ESP_ERR_INVALID_STATE)
        return false;
    gpio_intr_disable(ULTRA_ECHO);
    gpio_intr_disable(ULTRA_TRIG);
    if (gpio_isr_handler_add(ULTRA_ECHO, echo_irq, NULL) != ESP_OK)
        return false;
    if (gpio_isr_handler_add(ULTRA_TRIG, trigger_irq, NULL) != ESP_OK ||
        gpio_intr_enable(ULTRA_TRIG) != ESP_OK)
        return false;
    if (xTaskCreate(sample, "ultrasonic", 3072, NULL, 5, &worker) != pdPASS)
        return false;
    return gpio_intr_enable(ULTRA_ECHO) == ESP_OK;
}
sensor_t ultrasonic_read(void) {
    portENTER_CRITICAL(&mux);
    sensor_t s = filter.value;
    portEXIT_CRITICAL(&mux);
    return s;
}
uint32_t ultrasonic_timeouts(void) {
    portENTER_CRITICAL(&mux);
    uint32_t value = timeouts;
    portEXIT_CRITICAL(&mux);
    return value;
}
ultrasonic_diagnostics_t ultrasonic_diagnostics(void) {
    portENTER_CRITICAL(&mux);
    ultrasonic_diagnostics_t value = diagnostics;
    value.trigger_level = gpio_ll_get_level(&GPIO, ULTRA_TRIG);
    value.echo_level = gpio_ll_get_level(&GPIO, ULTRA_ECHO);
    portEXIT_CRITICAL(&mux);
    return value;
}
