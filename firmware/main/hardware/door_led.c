#include "hardware.h"
#include "driver/gpio.h"

#define PIN_FREE(p) ((p) != SERVO_GPIO && (p) != ULTRA_TRIG && (p) != ULTRA_ECHO && \
                    (p) != RFID_CS && (p) != RFID_CLK && (p) != RFID_MOSI && \
                    (p) != RFID_MISO && (p) != RFID_RST && (p) != TFT_CLK && \
                    (p) != TFT_MOSI && (p) != TFT_CS && (p) != TFT_DC && (p) != TFT_RST && \
                    (p) != 12 && (p) != 13 && (p) != 4 && (p) != 5 && (p) != 8 && \
                    (p) != 9 && (p) != 15)
_Static_assert(PIN_FREE(DOOR_LED_RED_GPIO) && PIN_FREE(DOOR_LED_GREEN_GPIO) &&
                   DOOR_LED_RED_GPIO != DOOR_LED_GREEN_GPIO,
               "LED channels must have dedicated non-USB, non-strapping GPIOs");

bool door_led_init(void) {
    gpio_set_level(DOOR_LED_RED_GPIO, 0);
    gpio_set_level(DOOR_LED_GREEN_GPIO, 0);
    gpio_config_t config = {.pin_bit_mask = (1ULL << DOOR_LED_RED_GPIO) | (1ULL << DOOR_LED_GREEN_GPIO),
                            .mode = GPIO_MODE_OUTPUT};
    return gpio_config(&config) == ESP_OK && gpio_set_level(DOOR_LED_RED_GPIO, 0) == ESP_OK &&
           gpio_set_level(DOOR_LED_GREEN_GPIO, 0) == ESP_OK;
}
void door_led_set(bool red, bool green) {
    // Clear channels first to avoid mixed yellow during a red/green transition.
    if (!red) gpio_set_level(DOOR_LED_RED_GPIO, 0);
    if (!green) gpio_set_level(DOOR_LED_GREEN_GPIO, 0);
    if (red) gpio_set_level(DOOR_LED_RED_GPIO, 1);
    if (green) gpio_set_level(DOOR_LED_GREEN_GPIO, 1);
}
