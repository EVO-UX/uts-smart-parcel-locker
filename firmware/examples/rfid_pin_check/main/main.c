#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include "config.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_rom_sys.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define VERSION_REG 0x37
#define TIMER_RELOAD_HIGH 0x2c
#define TIMER_RELOAD_LOW 0x2d
#define ANTENNA_REG 0x14
#define SAMPLES 24

static spi_device_handle_t spi;
static unsigned spi_errors;

static void pause_ms(unsigned ms) {
    vTaskDelay(pdMS_TO_TICKS(ms));
}

static void check_output(const char *name, gpio_num_t pin, int idle) {
    unsigned errors = 0;
    for (unsigned i = 0; i < 8; ++i) {
        int expected = i % 2;
        gpio_set_level(pin, expected);
        esp_rom_delay_us(20);
        errors += gpio_get_level(pin) != expected;
    }
    gpio_set_level(pin, idle);
    printf("PIN %s GPIO%d | ESP pad transitions=%u/8 | module end unmeasured\n",
           name, pin, 8 - errors);
}

static uint8_t software_byte(uint8_t tx) {
    uint8_t rx = 0;
    for (unsigned bit = 0; bit < 8; ++bit) {
        gpio_set_level(RFID_MOSI, (tx & 0x80) != 0);
        esp_rom_delay_us(20);
        gpio_set_level(RFID_CLK, 1);
        esp_rom_delay_us(20);
        rx = (uint8_t)((rx << 1) | gpio_get_level(RFID_MISO));
        gpio_set_level(RFID_CLK, 0);
        tx <<= 1;
    }
    return rx;
}

static uint8_t transfer(uint8_t address, uint8_t data) {
    if (spi) {
        spi_transaction_t t = {.length = 16, .flags = SPI_TRANS_USE_TXDATA | SPI_TRANS_USE_RXDATA};
        t.tx_data[0] = address;
        t.tx_data[1] = data;
        if (spi_device_polling_transmit(spi, &t) != ESP_OK) {
            ++spi_errors;
            return 0;
        }
        return t.rx_data[1];
    }
    gpio_set_level(RFID_CS, 0);
    esp_rom_delay_us(20);
    software_byte(address);
    uint8_t reply = software_byte(data);
    gpio_set_level(RFID_CS, 1);
    return reply;
}

static uint8_t read_reg(uint8_t reg) {
    return transfer(0x80 | (reg << 1), 0);
}

static void write_reg(uint8_t reg, uint8_t value) {
    transfer(reg << 1, value);
}

static bool valid_version(uint8_t version) {
    return version == 0x88 || version == 0x90 || version == 0x91 || version == 0x92;
}

static void sample_miso_drive(const char *label, bool selected) {
    unsigned valid = 0, follows_both_pulls = 0, held_low = 0, held_high = 0;
    uint8_t up = 0, down = 0;
    for (unsigned sample = 0; sample < 16; ++sample) {
        gpio_set_level(RFID_CS, selected ? 0 : 1);
        esp_rom_delay_us(20);
        software_byte(0x80 | (VERSION_REG << 1));
        up = 0;
        down = 0;
        gpio_set_level(RFID_MOSI, 0);
        for (unsigned bit = 0; bit < 8; ++bit) {
            esp_rom_delay_us(20);
            gpio_set_level(RFID_CLK, 1);
            gpio_set_pull_mode(RFID_MISO, GPIO_PULLUP_ONLY);
            esp_rom_delay_us(30);
            up = (uint8_t)((up << 1) | gpio_get_level(RFID_MISO));
            gpio_set_pull_mode(RFID_MISO, GPIO_PULLDOWN_ONLY);
            esp_rom_delay_us(30);
            down = (uint8_t)((down << 1) | gpio_get_level(RFID_MISO));
            gpio_set_level(RFID_CLK, 0);
        }
        gpio_set_level(RFID_CS, 1);
        gpio_set_pull_mode(RFID_MISO, GPIO_FLOATING);
        valid += up == down && valid_version(up);
        follows_both_pulls += up == 0xff && down == 0;
        held_low += up == 0 && down == 0;
        held_high += up == 0xff && down == 0xff;
        pause_ms(20);
    }
    printf("MISO DRIVE %s | valid=%u/16 tracks_pulls=%u/16 held_low=%u/16 held_high=%u/16 "
           "| last_pull_up=0x%02X last_pull_down=0x%02X\n",
           label, valid, follows_both_pulls, held_low, held_high, up, down);
}

static void reset_reader(void) {
    gpio_set_level(RFID_RST, 0);
    pause_ms(30);
    gpio_set_level(RFID_RST, 1);
    pause_ms(160);
}

static void sample_link(const char *name, bool antenna_on) {
    unsigned valid = 0, matched = 0, zero = 0, ff = 0, antenna_matched = 0;
    char versions[3 * SAMPLES + 1];
    const uint8_t patterns[] = {0xaa, 0x55, 0xa9, 0x00, 0xff};
    uint8_t tx_expected = antenna_on ? 0x83 : 0x80;
    if (valid_version(read_reg(VERSION_REG)))
        write_reg(ANTENNA_REG, tx_expected);
    uint8_t tx_first = read_reg(ANTENNA_REG);
    for (unsigned i = 0; i < SAMPLES; ++i) {
        uint8_t version = read_reg(VERSION_REG);
        snprintf(versions + 3 * i, 4, "%02X ", version);
        zero += version == 0;
        ff += version == 0xff;
        if (valid_version(version)) {
            ++valid;
            antenna_matched += read_reg(ANTENNA_REG) == tx_expected;
            uint8_t expected = patterns[i % sizeof(patterns)];
            write_reg(TIMER_RELOAD_LOW, expected);
            matched += read_reg(TIMER_RELOAD_LOW) == expected;
        }
        pause_ms(50);
    }
    write_reg(ANTENNA_REG, 0x80);
    printf("LINK %s | RF requested=%s | first TxControl=0x%02X | RF matched=%u/%u | "
           "VersionReg=%u/%u | timer patterns=%u/%u | "
           "zero=%u ff=%u | versions=%s\n",
           name, antenna_on ? "ON" : "OFF", tx_first, antenna_matched, valid, valid, SAMPLES, matched, valid,
           zero, ff, versions);
}

static void check_reset(const char *mode) {
    uint8_t version_before = read_reg(VERSION_REG);
    if (!valid_version(version_before)) {
        printf("RST functional %s | inconclusive | initial version=0x%02X\n", mode, version_before);
        return;
    }
    write_reg(TIMER_RELOAD_LOW, 0xa5);
    uint8_t marker = read_reg(TIMER_RELOAD_LOW);
    gpio_set_level(RFID_RST, 0);
    pause_ms(30);
    uint8_t held = read_reg(VERSION_REG);
    gpio_set_level(RFID_RST, 1);
    pause_ms(160);
    uint8_t restored = read_reg(VERSION_REG);
    uint8_t after = read_reg(TIMER_RELOAD_LOW);
    bool pass = marker == 0xa5 && !valid_version(held) && restored == version_before && after == 0;
    printf("RST functional %s | %s | marker=0x%02X held_version=0x%02X release_version=0x%02X "
           "reload_after_reset=0x%02X\n",
           mode, pass ? "PASS" : "inconclusive", marker, held, restored, after);
}

static void probe_antenna_enable(const char *mode) {
    const uint8_t commands[] = {0x80, 0x83, 0x80, 0x83};
    const uint8_t n_drive[] = {0x00, 0x11, 0x44, 0x88};
    const uint8_t p_drive[] = {0x00, 0x04, 0x10, 0x20};
    for (unsigned drive = 0; drive < sizeof(n_drive); ++drive) {
    for (unsigned i = 0; i < sizeof(commands); ++i) {
        write_reg(ANTENNA_REG, 0x80);
        write_reg(0x27, n_drive[drive]);
        write_reg(0x28, p_drive[drive]);
        write_reg(0x29, p_drive[drive]);
        uint8_t actual_n = read_reg(0x27);
        uint8_t actual_p = read_reg(0x28);
        write_reg(TIMER_RELOAD_HIGH, 0x5a);
        write_reg(TIMER_RELOAD_LOW, 0xa5);
        uint8_t version = read_reg(VERSION_REG);
        uint8_t before_high = read_reg(TIMER_RELOAD_HIGH);
        uint8_t before_low = read_reg(TIMER_RELOAD_LOW);
        uint8_t before_tx = read_reg(ANTENNA_REG);
        if (!valid_version(version) || before_high != 0x5a || before_low != 0xa5 || before_tx != 0x80 ||
                actual_n != n_drive[drive] || actual_p != p_drive[drive]) {
            printf("RF ENABLE %s | request=0x%02X skipped | baseline version=0x%02X timer=%02X%02X Tx=0x%02X\n",
                   mode, commands[i], version, before_high, before_low, before_tx);
            continue;
        }
        write_reg(ANTENNA_REG, commands[i]);
        uint8_t immediate_tx = read_reg(ANTENNA_REG);
        uint8_t immediate_high = read_reg(TIMER_RELOAD_HIGH);
        uint8_t immediate_low = read_reg(TIMER_RELOAD_LOW);
        pause_ms(30);
        uint8_t after_tx = read_reg(ANTENNA_REG);
        uint8_t after_high = read_reg(TIMER_RELOAD_HIGH);
        uint8_t after_low = read_reg(TIMER_RELOAD_LOW);
        uint8_t after_version = read_reg(VERSION_REG);
        write_reg(ANTENNA_REG, 0x80);
        printf("RF ENABLE %s | drive_n=0x%02X drive_p=0x%02X | request=0x%02X timer_before=%02X%02X | "
               "immediate Tx=0x%02X timer=%02X%02X | after Tx=0x%02X timer=%02X%02X version=0x%02X\n",
               mode, actual_n, actual_p, commands[i], before_high, before_low, immediate_tx, immediate_high, immediate_low,
               after_tx, after_high, after_low, after_version);
    }
    }
}

void app_main(void) {
    setvbuf(stdout, NULL, _IONBF, 0);
    gpio_config_t servo = {.pin_bit_mask = 1ULL << SERVO_GPIO, .mode = GPIO_MODE_OUTPUT};
    ESP_ERROR_CHECK(gpio_config(&servo));
    gpio_set_level(SERVO_GPIO, 0);
    gpio_config_t bus_gpio = {
        .pin_bit_mask = (1ULL << RFID_CS) | (1ULL << RFID_CLK) | (1ULL << RFID_MOSI) |
                        (1ULL << RFID_RST),
        .mode = GPIO_MODE_INPUT_OUTPUT,
    };
    ESP_ERROR_CHECK(gpio_config(&bus_gpio));
    gpio_set_level(RFID_CS, 1);
    gpio_set_level(RFID_RST, 0);
    gpio_config_t miso = {.pin_bit_mask = 1ULL << RFID_MISO, .mode = GPIO_MODE_INPUT};
    ESP_ERROR_CHECK(gpio_config(&miso));
    pause_ms(3000);
    puts("RFID PIN CHECK 1.1.0 START");
    check_output("SDA/CS", RFID_CS, 1);
    check_output("SCK", RFID_CLK, 0);
    check_output("MOSI", RFID_MOSI, 0);
    check_output("RST", RFID_RST, 0);
    reset_reader();
    gpio_set_pull_mode(RFID_MISO, GPIO_PULLUP_ONLY);
    esp_rom_delay_us(100);
    int miso_up = gpio_get_level(RFID_MISO);
    gpio_set_pull_mode(RFID_MISO, GPIO_PULLDOWN_ONLY);
    esp_rom_delay_us(100);
    int miso_down = gpio_get_level(RFID_MISO);
    gpio_set_pull_mode(RFID_MISO, GPIO_FLOATING);
    printf("PIN MISO GPIO%d | deselected input with weak pull-up=%d pull-down=%d | "
           "idle electrical behavior only\n", RFID_MISO, miso_up, miso_down);
    puts("PIN 3V3/GND | external voltage measurement required");
    puts("PIN IRQ | unused");

    sample_miso_drive("CS high, RST released", false);
    sample_miso_drive("CS low, RST released", true);
    gpio_set_level(RFID_RST, 0);
    pause_ms(30);
    sample_miso_drive("CS low, RST held low", true);
    reset_reader();
    sample_miso_drive("CS low, RST released again", true);
    check_reset("software ~25kHz");
    probe_antenna_enable("software ~25kHz");
    reset_reader();
    spi_bus_config_t bus = {.mosi_io_num = RFID_MOSI, .miso_io_num = RFID_MISO,
                            .sclk_io_num = RFID_CLK, .quadwp_io_num = -1, .quadhd_io_num = -1,
                            .max_transfer_sz = 64};
    ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_DISABLED));
    const int speeds[] = {100000, 1000000, 100000};
    for (unsigned i = 0; i < sizeof(speeds) / sizeof(speeds[0]); ++i) {
        spi_device_interface_config_t config = {
            .clock_speed_hz = speeds[i], .mode = 0, .spics_io_num = RFID_CS, .queue_size = 1};
        ESP_ERROR_CHECK(spi_bus_add_device(SPI2_HOST, &config, &spi));
        reset_reader();
        char mode[32];
        snprintf(mode, sizeof(mode), "hardware %dkHz #%u", speeds[i] / 1000, i + 1);
        probe_antenna_enable(mode);
        sample_link(mode, false);
        sample_link(mode, true);
        check_reset(mode);
        ESP_ERROR_CHECK(spi_bus_remove_device(spi));
        spi = NULL;
    }
    printf("RFID PIN CHECK DONE | SPI API errors=%u | servo held LOW\n", spi_errors);
    gpio_set_level(RFID_RST, 0);
}
