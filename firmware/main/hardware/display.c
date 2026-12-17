#include "hardware.h"
#include "driver/gpio.h"
#include "esp_rom_sys.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <string.h>
static uint16_t previous[LCD_WIDTH * LCD_HEIGHT];
static bool have_frame;
static void byte(uint8_t b) {
    for (unsigned i = 0; i < 8; i++) {
        gpio_set_level(TFT_MOSI, (b & 0x80) != 0);
        gpio_set_level(TFT_CLK, 1);
        esp_rom_delay_us(1);
        gpio_set_level(TFT_CLK, 0);
        b <<= 1;
    }
}
static void command(uint8_t cmd, const uint8_t *data, unsigned size) {
    hardware_bus_lock();
    gpio_set_level(TFT_CS, 0);
    gpio_set_level(TFT_DC, 0);
    byte(cmd);
    gpio_set_level(TFT_DC, 1);
    for (unsigned i = 0; i < size; i++)
        byte(data[i]);
    gpio_set_level(TFT_CS, 1);
    hardware_bus_unlock();
}
#define CMD(c, ...)                                                                                \
    do {                                                                                           \
        const uint8_t d[] = {__VA_ARGS__};                                                         \
        command(c, d, sizeof(d));                                                                  \
    } while (0)
bool display_init(void) {
    gpio_config_t out = {.pin_bit_mask = (1ULL << TFT_CLK) | (1ULL << TFT_MOSI) | (1ULL << TFT_CS) |
                                         (1ULL << TFT_DC) | (1ULL << TFT_RST),
                         .mode = GPIO_MODE_OUTPUT};
    if (gpio_config(&out) != ESP_OK)
        return false;
    gpio_set_level(TFT_CS, 1);
    gpio_set_level(TFT_CLK, 0);
    gpio_set_level(TFT_RST, 0);
    vTaskDelay(pdMS_TO_TICKS(20));
    gpio_set_level(TFT_RST, 1);
    vTaskDelay(pdMS_TO_TICKS(120));
    command(0x01, NULL, 0);
    vTaskDelay(pdMS_TO_TICKS(150));
    command(0x11, NULL, 0);
    vTaskDelay(pdMS_TO_TICKS(150));
    CMD(0xb1, 0x01, 0x2c, 0x2d);
    CMD(0xb2, 0x01, 0x2c, 0x2d);
    CMD(0xb3, 0x01, 0x2c, 0x2d, 0x01, 0x2c, 0x2d);
    CMD(0xb4, 0x07);
    CMD(0xc0, 0xa2, 0x02, 0x84);
    CMD(0xc1, 0xc5);
    CMD(0xc2, 0x0a, 0x00);
    CMD(0xc3, 0x8a, 0x2a);
    CMD(0xc4, 0x8a, 0xee);
    CMD(0xc5, 0x0e);
    CMD(0x36, TFT_MADCTL);
    CMD(0x3a, 0x05);
    CMD(0xe0, 0x02, 0x1c, 0x07, 0x12, 0x37, 0x32, 0x29, 0x2d, 0x29, 0x25, 0x2b, 0x39, 0x00, 0x01,
        0x03, 0x10);
    CMD(0xe1, 0x03, 0x1d, 0x07, 0x06, 0x2e, 0x2c, 0x29, 0x2d, 0x2e, 0x2e, 0x37, 0x3f, 0x00, 0x00,
        0x02, 0x10);
    command(0x20, NULL, 0);
    command(0x13, NULL, 0);
    command(0x29, NULL, 0);
    vTaskDelay(pdMS_TO_TICKS(100));
    return true;
}
void display_flush(const uint16_t *frame) {
    for (unsigned row = 0; row < LCD_HEIGHT; row++) {
        const uint16_t *pixels = frame + row * LCD_WIDTH;
        if (have_frame && !memcmp(pixels, previous + row * LCD_WIDTH, LCD_WIDTH * 2))
            continue;
        unsigned x0 = TFT_X_OFFSET, x1 = x0 + LCD_WIDTH - 1, y0 = TFT_Y_OFFSET + row;
        CMD(0x2a, x0 >> 8, x0, x1 >> 8, x1);
        CMD(0x2b, y0 >> 8, y0, y0 >> 8, y0);
        hardware_bus_lock();
        gpio_set_level(TFT_CS, 0);
        gpio_set_level(TFT_DC, 0);
        byte(0x2c);
        gpio_set_level(TFT_DC, 1);
        for (unsigned col = 0; col < LCD_WIDTH; col++) {
            byte(pixels[col] >> 8);
            byte(pixels[col]);
        }
        gpio_set_level(TFT_CS, 1);
        hardware_bus_unlock();
        memcpy(previous + row * LCD_WIDTH, pixels, LCD_WIDTH * 2);
        if ((row & 3) == 3)
            vTaskDelay(1);
    }
    have_frame = true;
}
