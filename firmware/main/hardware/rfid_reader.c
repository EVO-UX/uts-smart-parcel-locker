#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include <stdbool.h>
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "hardware.h"
#include <stdatomic.h>

// Chip GPIO numbers supplied by the operator; these are not Arduino D labels.
#define PIN_CS RFID_CS
#define PIN_CLK RFID_CLK
#define PIN_MOSI RFID_MOSI
#define PIN_MISO RFID_MISO
#define PIN_RST RFID_RST
#define PROFILE_WRITE_ENABLED 0
#define SERVO_TEST_ON_BOOT 0
static const uint8_t profile_uid[4] = STUDENT_UID_BYTES;
static const uint8_t profile_data[2][16] = {STUDENT_NAME, STUDENT_ID};
static spi_device_handle_t dev;
static unsigned spi_errors;
static esp_err_t last_spi_error;
static atomic_bool diagnostic;
static void (*scan_hook)(void);
void rfid_set_scan_hook(void (*hook)(void)) {
    scan_hook = hook;
}
void rfid_set_diagnostic(bool on) {
    atomic_store(&diagnostic, on);
}
#define printf(...)                                                                                \
    do {                                                                                           \
        if (atomic_load(&diagnostic))                                                              \
            printf(__VA_ARGS__);                                                                   \
    } while (0)

static uint8_t rd(uint8_t reg) {
    spi_transaction_t t = {.length = 16, .flags = SPI_TRANS_USE_TXDATA | SPI_TRANS_USE_RXDATA};
    t.tx_data[0] = 0x80 | ((reg << 1) & 0x7e);
    hardware_bus_lock();
    esp_err_t result = spi_device_polling_transmit(dev, &t);
    hardware_bus_unlock();
    if (result != ESP_OK) {
        spi_errors++;
        last_spi_error = result;
        return 0;
    }
    return t.rx_data[1];
}
static void wr(uint8_t reg, uint8_t value) {
    spi_transaction_t t = {.length = 16, .flags = SPI_TRANS_USE_TXDATA};
    t.tx_data[0] = (reg << 1) & 0x7e;
    t.tx_data[1] = value;
    hardware_bus_lock();
    esp_err_t result = spi_device_polling_transmit(dev, &t);
    hardware_bus_unlock();
    if (result != ESP_OK) {
        spi_errors++;
        last_spi_error = result;
        return;
    }
}
static uint16_t crc_a(const uint8_t *p, size_t n) {
    uint16_t crc = 0x6363;
    while (n--) {
        uint8_t b = *p++ ^ (uint8_t)crc;
        b ^= b << 4;
        crc = (crc >> 8) ^ ((uint16_t)b << 8) ^ ((uint16_t)b << 3) ^ (b >> 4);
    }
    return crc;
}
static void append_crc(uint8_t *p, size_t n) {
    uint16_t c = crc_a(p, n);
    p[n] = c;
    p[n + 1] = c >> 8;
}
// Return 0 for success, 1 for timeout/no card, 2 for RF/protocol errors.
static int exchange_raw(const uint8_t *tx, size_t len, uint8_t bits, uint8_t *rx, size_t cap,
                        size_t *got, uint8_t *last_bits) {
    *got = 0;
    *last_bits = 0;
    wr(0x01, 0);
    wr(0x04, 0x7f);
    wr(0x0a, 0x80);
    for (size_t i = 0; i < len; i++)
        wr(0x09, tx[i]);
    wr(0x0d, bits);
    wr(0x01, 0x0c);
    wr(0x0d, bits | 0x80);
    int64_t end = esp_timer_get_time() + 60000;
    uint8_t irq = 0;
    while (esp_timer_get_time() < end) {
        irq = rd(0x04);
        if (irq & 0x31)
            break;
        vTaskDelay(1);
    }
    wr(0x0d, bits);
    if (!(irq & 0x30)) {
        wr(0x01, 0);
        return 1;
    }
    if (rd(0x06) & 0x1b) {
        wr(0x01, 0);
        return 2;
    }
    size_t n = rd(0x0a);
    if (n > cap) {
        wr(0x01, 0);
        return 2;
    }
    *last_bits = rd(0x0c) & 7;
    for (size_t i = 0; i < n; i++)
        rx[i] = rd(0x09);
    *got = n;
    wr(0x01, 0);
    return 0;
}
static int exchange(const uint8_t *tx, size_t len, uint8_t bits, uint8_t *rx, size_t cap,
                    size_t *got) {
    uint8_t last_bits;
    int result = exchange_raw(tx, len, bits, rx, cap, got, &last_bits);
    return result ? result : last_bits ? 2 : 0;
}
static bool get_uid(uint8_t uid[10], size_t *uidlen, uint8_t *sak, uint8_t atqa[2]) {
    uint8_t tx[9], rx[16];
    size_t n;
    *uidlen = 0;
    // WUPA also wakes previously halted cards, allowing debounced repeat scans.
    tx[0] = 0x52;
    int wake_result = exchange(tx, 1, 7, rx, sizeof(rx), &n);
    if (wake_result || n != 2) {
        static int64_t next_wake_log;
        int64_t now = esp_timer_get_time();
        if (now >= next_wake_log) {
            printf("RFID WUPA | result=%d | bytes=%u | version=0x%02X | tprescaler=0x%02X | "
                   "spi_errors=%u\n", wake_result, (unsigned)n, rd(0x37), rd(0x2b), spi_errors);
            next_wake_log = now + 1000000;
        }
        return false;
    }
    memcpy(atqa, rx, 2);
    for (int level = 0; level < 3; level++) {
        uint8_t sel = 0x93 + 2 * level;
        tx[0] = sel;
        tx[1] = 0x20;
        if (exchange(tx, 2, 0, rx, sizeof(rx), &n) || n != 5)
            return false;
        if ((rx[0] ^ rx[1] ^ rx[2] ^ rx[3]) != rx[4])
            return false;
        bool cascade = rx[0] == 0x88;
        if (cascade && level == 2)
            return false;
        size_t count = cascade ? 3 : 4;
        if (*uidlen + count > 10)
            return false;
        memcpy(uid + *uidlen, rx + (cascade ? 1 : 0), count);
        *uidlen += count;
        tx[0] = sel;
        tx[1] = 0x70;
        memcpy(tx + 2, rx, 5);
        append_crc(tx, 7);
        if (exchange(tx, 9, 0, rx, sizeof(rx), &n) || n != 3)
            return false;
        uint16_t crc = crc_a(rx, 1);
        if (rx[1] != (uint8_t)crc || rx[2] != (uint8_t)(crc >> 8))
            return false;
        *sak = rx[0];
        if (!(*sak & 4)) {
            if (cascade)
                return false;
            return true;
        }
        if (!cascade)
            return false;
    }
    return false;
}
static void stop_crypto(void) {
    wr(0x08, rd(0x08) & ~0x08);
}
static void halt_card(void) {
    uint8_t tx[4] = {0x50, 0}, rx[4];
    size_t n;
    append_crc(tx, 2);
    exchange(tx, 4, 0, rx, sizeof(rx), &n); // HALT intentionally has no response.
    stop_crypto();
}
static void reset_field(void) {
    stop_crypto();
    wr(0x14, rd(0x14) & ~3);
    vTaskDelay(pdMS_TO_TICKS(10));
    wr(0x14, rd(0x14) | 3);
    vTaskDelay(pdMS_TO_TICKS(10));
}
static bool authenticate_default(uint8_t block, const uint8_t uid[4]) {
    uint8_t cmd[12] = {0x60, block, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff};
    memcpy(cmd + 8, uid, 4);
    wr(0x01, 0);
    wr(0x04, 0x7f);
    wr(0x0a, 0x80);
    wr(0x0d, 0);
    for (size_t i = 0; i < sizeof(cmd); i++)
        wr(0x09, cmd[i]);
    wr(0x01, 0x0e); // MF_AUTHENT, Key A.
    int64_t deadline = esp_timer_get_time() + 60000;
    uint8_t irq = 0;
    while (esp_timer_get_time() < deadline) {
        irq = rd(0x04);
        if (irq & 0x11)
            break;
        vTaskDelay(1);
    }
    bool ok = (irq & 0x10) && !(rd(0x06) & 0x13) && (rd(0x08) & 8);
    wr(0x01, 0);
    return ok;
}
static bool read_block(uint8_t block, uint8_t data[18]) {
    uint8_t cmd[4] = {0x30, block};
    size_t n;
    append_crc(cmd, 2);
    if (exchange(cmd, 4, 0, data, 18, &n) || n != 18)
        return false;
    uint16_t c = crc_a(data, 16);
    return data[16] == (uint8_t)c && data[17] == (uint8_t)(c >> 8);
}

static bool bus_initialized;
static bool known_version(uint8_t v) {
    return v == 0x88 || v == 0x90 || v == 0x91 || v == 0x92;
}
bool rfid_card_online(void) {
    if (!bus_initialized || !dev)
        return false;
    uint8_t version = rd(0x37), timer = rd(0x2b);
    bool online = known_version(version) && timer == 0xa9;
    if (!online)
        fprintf(stdout, "RFID HEALTH FAIL | version=0x%02X | tprescaler=0x%02X expected=0xA9 | "
                        "spi_errors=%u last_spi_error=%d\n",
                version, timer, spi_errors, (int)last_spi_error);
    return online;
}
bool rfid_card_init(void) {
    if (!bus_initialized) {
        gpio_config_t rst = {.pin_bit_mask = 1ULL << PIN_RST, .mode = GPIO_MODE_OUTPUT};
        if (gpio_config(&rst) != ESP_OK)
            return false;
        gpio_set_level(PIN_RST, 0);
        spi_bus_config_t bus = {.mosi_io_num = PIN_MOSI,
                                .miso_io_num = PIN_MISO,
                                .sclk_io_num = PIN_CLK,
                                .quadwp_io_num = -1,
                                .quadhd_io_num = -1,
                                .max_transfer_sz = 64};
        if (spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_DISABLED) != ESP_OK)
            return false;
        bus_initialized = true;
    }
    const int rates[] = {100000, 1000000};
    for (unsigned rate = 0; rate < 2; rate++) {
        if (dev) {
            if (spi_bus_remove_device(dev) != ESP_OK)
                return false;
            dev = NULL;
        }
        spi_device_interface_config_t cfg = {
            .clock_speed_hz = rates[rate], .mode = 0, .spics_io_num = PIN_CS, .queue_size = 1};
        if (spi_bus_add_device(SPI2_HOST, &cfg, &dev) != ESP_OK)
            return false;
        for (unsigned attempt = 1; attempt <= 2; attempt++) {
            gpio_set_level(PIN_RST, 0);
            vTaskDelay(pdMS_TO_TICKS(20));
            gpio_set_level(PIN_RST, 1);
            vTaskDelay(pdMS_TO_TICKS(150));
            uint8_t v = rd(0x37), v2 = rd(0x37);
            printf("RFID PROBE | spi_hz=%d | attempt=%u | version=0x%02X repeat=0x%02X\n",
                   rates[rate], attempt, v, v2);
            if (!known_version(v) || v != v2)
                continue;
            wr(0x12, 0);
            wr(0x13, 0);
            wr(0x24, 0x26);
            wr(0x2a, 0x80);
            wr(0x2b, 0xa9);
            wr(0x2c, 3);
            wr(0x2d, 0xe8);
            wr(0x15, 0x40);
            wr(0x11, 0x3d);
            wr(0x26, 0x70);
            if (rd(0x2b) != 0xa9 || rd(0x2d) != 0xe8 || rd(0x11) != 0x3d) {
                printf("RFID PROBE | register readback FAIL\n");
                continue;
            }
            wr(0x14, rd(0x14) | 3);
            printf("RFID READY | version=0x%02X | spi_hz=%d | register readback PASS | present one "
                   "card\n",
                   v, rates[rate]);
            return true;
        }
    }
    printf("RFID OFFLINE | no verified SPI response at 100kHz or 1MHz | auto retry in 10s\n");
    return false;
}
int rfid_card_poll(char uid_text[30], char name[17], char student_id[17]) {
    static uint8_t previous[10];
    static size_t previous_len;
    static unsigned misses;
    uint8_t uid[10], sak, atqa[2];
    size_t len;
    if (!get_uid(uid, &len, &sak, atqa)) {
        if (misses < 5)
            misses++;
        if (misses == 5)
            previous_len = 0;
        return 0;
    }
    misses = 0;
    bool fresh = len != previous_len || memcmp(uid, previous, len);
    memcpy(previous, uid, len);
    previous_len = len;
    if (!fresh) {
        halt_card();
        return 0;
    }
    if (scan_hook)
        scan_hook();
    uid_text[0] = 0;
    name[0] = 0;
    student_id[0] = 0;
    for (size_t i = 0; i < len; i++)
        snprintf(uid_text + i * 3, 30 - i * 3, "%02X%s", uid[i], i + 1 < len ? ":" : "");
    printf("CARD READ | UID=%s | SAK=%02X | ATQA=%02X%02X\n", uid_text, sak, atqa[1], atqa[0]);
    int result = 1;
    // Only this registered card gets a memory read; other cards get UID only.
    if (LOCKER_HAS_ENROLLED_CARD && len == 4 && !memcmp(uid, profile_uid, 4) && sak == 0x08) {
        uint8_t data[2][18];
        bool read_ok = false;
        for (unsigned attempt = 0; attempt < 3; attempt++) {
            if (attempt) {
                reset_field();
                vTaskDelay(pdMS_TO_TICKS(20));
                uint8_t selected[10], selected_sak, selected_atqa[2];
                size_t selected_len;
                if (!get_uid(selected, &selected_len, &selected_sak, selected_atqa) ||
                    selected_len != 4 || memcmp(selected, profile_uid, 4) || selected_sak != 0x08)
                    continue;
                printf("PROFILE READ RETRY | attempt=%u/3 | same registered UID\n", attempt + 1);
            }
            if (authenticate_default(4, uid) && read_block(4, data[0]) && read_block(5, data[1])) {
                read_ok = true;
                break;
            }
        }
        if (read_ok) {
            memcpy(name, data[0], 16);
            name[16] = 0;
            memcpy(student_id, data[1], 16);
            student_id[16] = 0;
            if (!memcmp(data[0], profile_data[0], 16) && !memcmp(data[1], profile_data[1], 16)) {
                result = 2;
                printf("PROFILE VERIFIED | UID=%s | Name=%s | StudentID=%s | read only\n", uid_text,
                       name, student_id);
            } else {
                result = 4;
                printf("PROFILE MISMATCH | UID read succeeded, stored profile differs\n");
            }
        } else {
            result = 3;
            printf("PROFILE READ FAILED | UID read succeeded, memory result unknown\n");
            reset_field();
        }
    } else if (len == 4 && !memcmp(uid, profile_uid, 4)) {
        result = 4;
    }
    halt_card();
    return result;
}
