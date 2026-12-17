#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <stdatomic.h>
#include <fcntl.h>
#include <unistd.h>
#include "core/locker_controller.h"
#include "core/door_indicator.h"
#include "services/cloud_locker.h"
#include "services/serial_commands.h"
#include "services/storage.h"
#include "services/ui.h"
#include "hardware/hardware.h"
#include "cJSON.h"
#include "esp_timer.h"
#include "esp_random.h"
#include "esp_system.h"
#include "esp_app_desc.h"
#include "esp_heap_caps.h"
#include "driver/gpio.h"
#include "driver/usb_serial_jtag.h"
#include "driver/usb_serial_jtag_vfs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
typedef enum { INPUT_COMMAND, INPUT_CARD, INPUT_VERIFY, INPUT_OVERFLOW } input_kind_t;
typedef struct {
    input_kind_t kind;
    bool registered;
    int verification_result;
    char text[256];
} input_t;
static QueueHandle_t inputs, views;
static atomic_bool reader_online, reader_probed, tft_ready, tft_failed;
static bool range_ready, motor_ready, monitor_distance, verifying;
static bool indicator_ready;
static door_indicator_t door_indicator;
static bool led_test_active;
static uint64_t led_test_started;
static char led_test_id[48];
static void led_test_output(const char *phase) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddNumberToObject(o, "schema_version", 1);
    cJSON_AddStringToObject(o, "type", "led_test");
    cJSON_AddStringToObject(o, "device_id", DEVICE_ID);
    cJSON_AddNumberToObject(o, "locker_id", LOCKER_ID);
    cJSON_AddStringToObject(o, "command_id", led_test_id);
    cJSON_AddStringToObject(o, "phase", phase);
    cJSON_AddBoolToObject(o, "physical_verified", false);
    char *json = cJSON_PrintUnformatted(o);
    if (json) { puts(json); free(json); }
    cJSON_Delete(o);
}
static uint64_t diagnostic_until, verifying_until, next_distance, preview_next;
static int preview = -1;
static controller_t controller;
static bool recovery_closing;
static char cloud_preview_id[48];
static char cloud_rfid_test_id[48];
static uint64_t cloud_rfid_test_until;
static unsigned cloud_rfid_test_scans;
static bool cloud_rfid_test_verified;
static uint64_t now_ms(void) {
    return (uint64_t)(esp_timer_get_time() / 1000);
}
static void output(cJSON *object) {
    if (!object)
        return;
    char *json = cJSON_PrintUnformatted(object);
    if (json) {
        puts(json);
        free(json);
    }
    cJSON_Delete(object);
}
static cJSON *message(const char *type) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddNumberToObject(o, "schema_version", 1);
    cJSON_AddStringToObject(o, "type", type);
    cJSON_AddStringToObject(o, "device_id", DEVICE_ID);
    return o;
}
static void event_output(void *ctx, const event_t *event) {
    (void)ctx;
    cJSON *o = message("event");
    char id[64];
    snprintf(id, sizeof(id), "%s-%llu", event->boot_id, (unsigned long long)event->sequence);
    cJSON_AddStringToObject(o, "event_id", id);
    cJSON_AddNumberToObject(o, "sequence", (double)event->sequence);
    cJSON_AddStringToObject(o, "event_type", event->type);
    cJSON_AddNumberToObject(o, "locker_id", 1);
    cJSON_AddStringToObject(o, "actor_type", event->actor);
    if (!strcmp(event->actor, "unknown")) {
        cJSON_AddNullToObject(o, "actor_id");
        cJSON_AddNullToObject(o, "actor_name");
    } else {
        cJSON_AddStringToObject(o, "actor_id",
                                !strcmp(event->actor, "student") ? STUDENT_ID
                                : !strcmp(event->actor, "admin") ? "local_usb_admin"
                                                                 : "device");
        cJSON_AddStringToObject(o, "actor_name",
                                !strcmp(event->actor, "student") ? STUDENT_NAME
                                : !strcmp(event->actor, "admin") ? "Local administrator"
                                                                 : "System");
    }
    if (*event->command_id)
        cJSON_AddStringToObject(o, "command_id", event->command_id);
    else
        cJSON_AddNullToObject(o, "command_id");
    cJSON_AddStringToObject(o, "previous_status", occupancy_name(event->previous_status));
    cJSON_AddStringToObject(o, "new_status", occupancy_name(event->new_status));
    if (*event->reason)
        cJSON_AddStringToObject(o, "reason", event->reason);
    else
        cJSON_AddNullToObject(o, "reason");
    cJSON_AddNumberToObject(o, "uptime_ms", (double)event->uptime_ms);
    cJSON_AddStringToObject(o, "boot_id", event->boot_id);
    cJSON_AddNullToObject(o, "timestamp");
    output(o);
}
static bool save_record(void *ctx, const record_t *record) {
    (void)ctx;
    return storage_save(record);
}
static bool move_motor(void *ctx, int angle, unsigned a, unsigned b) {
    (void)ctx;
    return servo_move(angle, a, b);
}
static bool pulse_motor(void *ctx, unsigned us) {
    (void)ctx;
    return servo_pulse(us);
}
static bool tune_motor(void *ctx, unsigned us, bool saved_endpoint) {
    (void)ctx;
    return servo_tune(us, saved_endpoint);
}
static bool reference_motor(void *ctx, unsigned us) {
    (void)ctx;
    return servo_reference(us);
}
static void stop_motor(void *ctx) {
    (void)ctx;
    servo_stop();
}
static bool pause_motor(void *ctx, bool pause) {
    (void)ctx;
    return servo_pause_motion(pause);
}
static void number_or_null(cJSON *o, const char *key, bool valid, double value) {
    if (valid)
        cJSON_AddNumberToObject(o, key, value);
    else
        cJSON_AddNullToObject(o, key);
}
static void distance_output(void) {
    sensor_t s = ultrasonic_read();
    uint64_t now = now_ms();
    cJSON *o = message("distance");
    bool fresh = sensor_fresh(&s, now);
    cJSON_AddBoolToObject(o, "valid", fresh);
    number_or_null(o, "raw_cm", s.valid, s.raw_cm);
    number_or_null(o, "filtered_cm", fresh, s.filtered_cm);
    cJSON_AddNumberToObject(o, "age_ms", (double)(now - s.measured_ms));
    cJSON_AddNumberToObject(o, "timeouts", ultrasonic_timeouts());
    cJSON_AddNumberToObject(o, "threshold_cm", PARCEL_DISTANCE_THRESHOLD_CM);
    ultrasonic_diagnostics_t d = ultrasonic_diagnostics();
    cJSON_AddNumberToObject(o, "trigger_requests", d.trigger_requests);
    cJSON_AddNumberToObject(o, "trigger_rises", d.trigger_rises);
    cJSON_AddNumberToObject(o, "trigger_falls", d.trigger_falls);
    cJSON_AddNumberToObject(o, "last_trigger_high_us", d.last_trigger_high_us);
    cJSON_AddNumberToObject(o, "trigger_level", d.trigger_level);
    cJSON_AddNumberToObject(o, "echo_level", d.echo_level);
    cJSON_AddNumberToObject(o, "echo_rises", d.echo_rises);
    cJSON_AddNumberToObject(o, "echo_falls", d.echo_falls);
    cJSON_AddNumberToObject(o, "echo_high_skips", d.echo_high_skips);
    cJSON_AddNumberToObject(o, "last_echo_high_us", d.last_echo_high_us);
    static const char *const results[] = {"ECHO_OK", "ECHO_HIGH_BEFORE_TRIGGER",
                                          "NO_COMPLETED_ECHO", "ECHO_OUT_OF_RANGE"};
    cJSON_AddStringToObject(o, "echo_result", d.last_result < 4 ? results[d.last_result] : "UNKNOWN");
    if (fresh)
        cJSON_AddBoolToObject(o, "parcel_detected", s.filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM);
    else
        cJSON_AddNullToObject(o, "parcel_detected");
    output(o);
}
static void status_output(void) {
    controller_t *c = &controller;
    sensor_t s = ultrasonic_read();
    uint64_t now = now_ms();
    bool fresh = sensor_fresh(&s, now);
    cJSON *o = message("status");
    cJSON_AddNumberToObject(o, "locker_id", 1);
    cJSON_AddBoolToObject(o, "physical_locker", true);
    cJSON_AddStringToObject(o, "firmware_version", FW_VERSION);
    cJSON_AddStringToObject(o, "occupancy_status", occupancy_name(c->record.occupancy));
    cJSON_AddStringToObject(o, "operation_state", state_name(c->state));
    cJSON_AddStringToObject(o, "door_command_state", door_name(c->door));
    cJSON_AddBoolToObject(o, "physical_door_verified", false);
    int estimate = servo_estimate(), target = servo_target();
    number_or_null(o, "servo_target_angle", target >= 0, target);
    number_or_null(o, "servo_estimated_angle", estimate >= 0, estimate);
    cJSON_AddBoolToObject(o, "servo_moving", servo_moving());
    cJSON_AddBoolToObject(o, "closing_sensor_retry", c->closing_sensor_retry);
    cJSON_AddBoolToObject(o, "recovery_closing", recovery_closing);
    cJSON_AddBoolToObject(o, "cloud_manual_enabled", cloud_enabled());
    cJSON_AddBoolToObject(o, "offline_pickup_ready", cloud_offline_pickup_ready());
    cJSON_AddBoolToObject(o, "cloud_wifi_connected", cloud_wifi_connected());
    cJSON_AddBoolToObject(o, "cloud_time_synced", cloud_time_synchronized());
    cJSON_AddBoolToObject(o, "cloud_token_current", cloud_token_current());
    cJSON_AddBoolToObject(o, "servo_calibrated", c->record.calibrated);
    cJSON_AddNumberToObject(o, "servo_gpio", SERVO_GPIO);
    int tune_us = servo_tune_position();
    number_or_null(o, "servo_tune_us", tune_us >= 0, tune_us);
    cJSON_AddBoolToObject(o, "servo_tune_supported", true);
    cJSON_AddBoolToObject(o, "servo_endpoint_supported", true);
    cJSON_AddBoolToObject(o, "servo_reference_supported", true);
    cJSON_AddNumberToObject(o, "servo_step_ms", SERVO_STEP_MS);
    cJSON_AddNumberToObject(o, "servo_closed_us", c->record.closed_us);
    cJSON_AddNumberToObject(o, "servo_open_us", c->record.open_us);
    cJSON_AddNumberToObject(o, "door_led_red_gpio", DOOR_LED_RED_GPIO);
    cJSON_AddNumberToObject(o, "door_led_green_gpio", DOOR_LED_GREEN_GPIO);
    cJSON_AddBoolToObject(o, "door_led_ready", indicator_ready);
    cJSON_AddBoolToObject(o, "led_test_supported", true);
    cJSON_AddBoolToObject(o, "led_test_active", led_test_active);
    cJSON_AddBoolToObject(o, "door_led_blinking", indicator_ready && door_indicator.blinking);
    cJSON_AddBoolToObject(o, "door_led_red_high", indicator_ready && door_indicator.red);
    cJSON_AddBoolToObject(o, "door_led_green_high", indicator_ready && door_indicator.green);
    cJSON_AddBoolToObject(o, "door_led_physical_verified", false);
    servo_signal_t signal = servo_signal_read();
    cJSON_AddNumberToObject(o, "servo_pulse_count", signal.count);
    cJSON *first = cJSON_AddArrayToObject(o, "servo_first_high_us");
    for (unsigned i = 0; i < 4 && i < signal.count; i++)
        cJSON_AddItemToArray(first, cJSON_CreateNumber(signal.first_high_us[i]));
    cJSON_AddNumberToObject(o, "servo_last_high_us", signal.last_high_us);
    cJSON_AddNumberToObject(o, "servo_min_high_us", signal.min_high_us);
    cJSON_AddNumberToObject(o, "servo_max_high_us", signal.max_high_us);
    cJSON_AddNumberToObject(o, "servo_min_period_us", signal.min_period_us);
    cJSON_AddNumberToObject(o, "servo_max_period_us", signal.max_period_us);
    if (c->record.parcel_count) {
        cJSON_AddStringToObject(o, "receiver_name", c->record.student_name);
        cJSON_AddStringToObject(o, "student_id", c->record.student_id);
    } else {
        cJSON_AddNullToObject(o, "receiver_name");
        cJSON_AddNullToObject(o, "student_id");
    }
    cJSON_AddNumberToObject(o, "parcel_count", c->record.parcel_count);
    number_or_null(o, "distance_cm", fresh, s.filtered_cm);
    number_or_null(o, "raw_distance_cm", s.valid, s.raw_cm);
    cJSON_AddBoolToObject(o, "distance_valid", fresh);
    if (fresh)
        cJSON_AddBoolToObject(o, "parcel_detected", s.filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM);
    else
        cJSON_AddNullToObject(o, "parcel_detected");
    cJSON_AddBoolToObject(o, "busy", controller_busy(c) || verifying);
    cJSON_AddBoolToObject(o, "reader_online", atomic_load(&reader_online));
    cJSON_AddBoolToObject(o, "storage_healthy", c->storage_ok);
    cJSON_AddBoolToObject(o, "reconciliation_required", c->record.reconcile);
    cJSON_AddStringToObject(o, "error_code", result_name(c->error));
    cJSON_AddNumberToObject(o, "confirmation_remaining_s", controller_countdown(c, now));
    cJSON_AddStringToObject(o, "pending_command_id", c->record.pending_id);
    cJSON_AddStringToObject(o, "last_transaction", c->record.last_transaction);
    cJSON_AddNumberToObject(o, "uptime_ms", (double)now);
    cJSON_AddStringToObject(o, "boot_id", c->boot_id);
    cJSON_AddNullToObject(o, "timestamp");
    output(o);
}
static void ack(const command_t *cmd, result_t result) {
    cJSON *o = message("ack");
    if (cmd && *cmd->id)
        cJSON_AddStringToObject(o, "command_id", cmd->id);
    else
        cJSON_AddNullToObject(o, "command_id");
    cJSON_AddNumberToObject(o, "locker_id", cmd && cmd->locker ? cmd->locker : LOCKER_ID);
    cJSON_AddBoolToObject(o, "accepted", result == OK);
    cJSON_AddStringToObject(o, "code", result_name(result));
    cJSON_AddStringToObject(o, "operation_state", state_name(controller.state));
    cJSON_AddStringToObject(o, "message",
                            result == OK ? "Request accepted; completion is reported separately"
                                         : result_name(result));
    output(o);
}
static void information(void) {
    cJSON *o = message("info");
    cJSON_AddStringToObject(o, "chip", "ESP32-C6");
    cJSON_AddStringToObject(o, "board_model", "unconfirmed PCB product name");
    cJSON_AddStringToObject(o, "idf_version", esp_get_idf_version());
    cJSON_AddStringToObject(o, "firmware_version", FW_VERSION);
    cJSON_AddStringToObject(o, "rfid", "RC522 SPI2 CS10 CLK6 MOSI7 MISO2 RST11; 100kHz first");
    cJSON_AddStringToObject(
        o, "tft", "ST7735S 160x128 landscape; softwareSPI CLK0 MOSI1 CS18 DC19 RST20; MADCTL0xA8");
    cJSON_AddStringToObject(o, "ultrasonic",
                            "HC-SR04 TRIG21 ECHO22 via operator-confirmed divider; 5V/VBUS direct");
    cJSON_AddStringToObject(o, "servo",
                            "GPIO3, nativeLEDC50Hz14bit, logical0..100, PWM stops after movement");
    cJSON_AddStringToObject(o, "door_led",
                            "HW-479 R=GPIO16/TX, G=GPIO23, minus=GND, B=NC; "
                            "occupied=steady RED, vacant=steady GREEN; opening through closing="
                            "RED500msON/500msOFF, GREENoff; interruption retains flashing "
                            "until closed asserted; colors report stored assignment, not physical door feedback");
    cJSON_AddBoolToObject(o, "door_led_ready", indicator_ready);
    cJSON_AddStringToObject(o, "power",
                            "LaptopUSB only; servo and HC-SR04 VCC direct5V/VBUS; commonGND; "
                            "RFID/TFT3.3V; current margin unmeasured");
    cJSON_AddBoolToObject(o, "tft_init_commands_sent", atomic_load(&tft_ready));
    cJSON_AddBoolToObject(o, "tft_readback_available", false);
    cJSON_AddBoolToObject(o, "ultrasonic_task_ready", range_ready);
    cJSON_AddBoolToObject(o, "servo_task_ready", motor_ready);
    cJSON_AddNumberToObject(o, "reset_reason", esp_reset_reason());
    cJSON_AddNumberToObject(o, "free_heap", esp_get_free_heap_size());
    cJSON_AddStringToObject(o, "cloud_transport", "not implemented; USB trusted local only");
    output(o);
}
static const char *help_lines[] = {
    "HELP | STATUS | INFO | VERSION | LIST_STUDENTS | LOGS",
    "SCAN_UID | TEST_RFID: intentional raw UID diagnostics for30s; no writes",
    "DISTANCE | TEST_ULTRASONIC | MONITOR_DISTANCE ON|OFF",
    "TEST_TFT | TEST_ALL: preview15screens; no motor movement",
    "TEST_LED: RED1.5s, GREEN1.5s, REDblink3s, restore normal LEDs; no motor/NVS change",
    "DEPOSIT 1 15Demo00001: MOVES MOTOR; vacant locker only",
    "OPEN 1 <reason>: MOVES MOTOR; override preserves assignment",
    "CLOSE 1: MOVES MOTOR; only an active admin override",
    "RECONCILE 1: inspect; RECONCILE 1 VACANT CONFIRM or OCCUPIED <id> CONFIRM",
    "RECOVER 1: inspect; RECOVER 1 CLOSED CONFIRM: operator asserts physical closed, NO movement",
    "SERVO_CONFIG 1 <closed_us> <open_us> CONFIRM: save calibration, NO movement",
    "SERVO_TUNE 1 <600..2300us> CONFIRM: slow jog <=110us; initialize unloaded first",
    "SERVO_ENDPOINT 1 OPEN|CLOSED CONFIRM: slowly verify saved endpoint in recovery",
    "SERVO_REFERENCE 1 <last_known_us> CONFIRM: confirm near-endpoint reference in recovery, no PWM",
    "RECOVERY_CLOSE 1 <last_pulse_us> CONFIRM: USB-only, supervised empty deposit recovery",
    "SERVO_PULSE 1 1500 CONFIRM: unloaded center initialization ONLY; may move fast",
    "TEST_SERVO 1 CONFIRM: MOVES MOTOR open/close, calibrated and recovered IDLE only",
    "STOP: cancel motor; preserve pending operation; supervised recovery required",
    "RESET_DEMO CONFIRM: explicit data reset, preserve logs/calibration; no movement",
    "Optional @command-id prefix provides persisted duplicate protection for mutations",
    "Future JSON schema1 commands accepted over trusted USB only; see docs/SERIAL_COMMANDS.md"};
static void help(void) {
    for (unsigned i = 0; i < sizeof(help_lines) / sizeof(*help_lines); i++) {
        cJSON *o = message("help");
        cJSON_AddStringToObject(o, "text", help_lines[i]);
        output(o);
    }
}
static result_t start_recovery_close(const command_t *cmd, uint64_t now) {
    if (recovery_closing || servo_moving()) return BUSY;
    if (cmd->locker != LOCKER_ID) return LOCKER_NOT_SUPPORTED;
    if (controller.state != RECOVERY_REQUIRED || controller.record.pending != OP_DEPOSIT ||
        controller.record.occupancy != VACANT || controller.record.parcel_count != 0 ||
        !controller.record.calibrated || !controller.storage_ok)
        return RECOVERY_NEEDED;
    if (!controller.stable_known || controller.stable_present ||
        now - controller.stable_ms < PARCEL_CONFIRMATION_MS ||
        !sensor_matches(&controller.sensor, now, false))
        return CONDITION_NOT_CONFIRMED;
    int open = controller.record.open_us, closed = controller.record.closed_us;
    int lower = open < closed ? open : closed;
    int upper = open > closed ? open : closed;
    if (cmd->pulse_a < lower || cmd->pulse_a > upper || servo_tune_position() != -1)
        return BAD_COMMAND;
    if (!controller_note(&controller, "RECOVERY_CLOSE_REQUESTED",
                         "Supervised local closure after test parcel removed", now))
        return STORAGE_ERROR;
    if (!servo_reference((unsigned)cmd->pulse_a) || !servo_tune((unsigned)closed, true)) {
        servo_stop();
        return HARDWARE_ERROR;
    }
    recovery_closing = true;
    return OK;
}
static void handle_command(const char *line) {
    if (!strncmp(line, "CLOUD_FIELD ", 12) || !strcmp(line, "CLOUD_ARM CONFIRM") ||
        !strcmp(line, "CLOUD_DISARM CONFIRM")) {
        bool ok = false;
        if (!controller_busy(&controller) && !servo_moving()) {
            if (!strcmp(line, "CLOUD_ARM CONFIRM")) {
                if (controller.state == IDLE && controller.record.occupancy == VACANT &&
                    controller.door == CLOSED_COMMANDED &&
                    sensor_matches(&controller.sensor, now_ms(), false))
                    ok = cloud_arm();
            } else if (!strcmp(line, "CLOUD_DISARM CONFIRM")) {
                ok = cloud_disarm();
            } else {
                const char *field = line + 12, *space = strchr(field, ' ');
                char key[16];
                if (space && space > field && (size_t)(space - field) < sizeof(key)) {
                    memcpy(key, field, space - field);
                    key[space - field] = 0;
                    ok = cloud_store_field(key, space + 1);
                }
            }
        }
        ack(NULL, ok ? OK : BAD_COMMAND);
        return;
    }
    command_t cmd = {0};
    result_t result = transport_parse(line, &cmd);
    uint64_t now = now_ms();
    if (result != OK) {
        ack(&cmd, result);
        return;
    }
    // Any non-query operation interrupts the visual test before it can change door state.
    if (led_test_active && cmd.kind != CMD_TEST_LED && cmd.kind != CMD_STATUS &&
        cmd.kind != CMD_INFO && cmd.kind != CMD_VERSION && cmd.kind != CMD_HELP &&
        cmd.kind != CMD_DISTANCE && cmd.kind != CMD_MONITOR_OFF && cmd.kind != CMD_LOGS) {
        led_test_active = false;
        led_test_output("CANCELLED");
    }
    switch (cmd.kind) {
    case CMD_TEST_LED:
        if (!indicator_ready) { result = HARDWARE_ERROR; break; }
        if (led_test_active || controller_busy(&controller) || verifying || servo_moving() ||
            *controller.record.pending_id || door_indicator.blinking) {
            result = BUSY;
            break;
        }
        led_test_active = true;
        led_test_started = now;
        snprintf(led_test_id, sizeof(led_test_id), "%s", cmd.id);
        led_test_output("STARTED");
        break;
    case CMD_HELP:
        help();
        break;
    case CMD_STATUS:
        status_output();
        break;
    case CMD_INFO:
        information();
        break;
    case CMD_VERSION: {
        cJSON *o = message("version");
        char sha[65];
        const uint8_t *digest = esp_app_get_description()->app_elf_sha256;
        for (unsigned i = 0; i < 32; i++)
            snprintf(sha + 2 * i, 3, "%02x", digest[i]);
        cJSON_AddStringToObject(o, "version", FW_VERSION);
        cJSON_AddStringToObject(o, "elf_sha256", sha);
        output(o);
        break;
    }
    case CMD_LIST_STUDENTS: {
        cJSON *o = message("student");
        cJSON_AddStringToObject(o, "name", controller.record.student_name);
        cJSON_AddStringToObject(o, "student_id", controller.record.student_id);
        cJSON_AddBoolToObject(o, "rfid_registered", true);
        cJSON_AddNumberToObject(o, "parcel_count", controller.record.parcel_count);
        output(o);
        break;
    }
    case CMD_SCAN_UID:
    case CMD_TEST_RFID:
        diagnostic_until = now + 30000;
        rfid_set_diagnostic(true);
        puts("[TEST REQUIRED] Tap a card; raw UID output is enabled intentionally for30s. No card "
             "writes.");
        break;
    case CMD_DISTANCE:
        distance_output();
        break;
    case CMD_TEST_ULTRASONIC:
        monitor_distance = true;
        next_distance = now;
        puts("[TEST REQUIRED] Place a flat target at known distances; use MONITOR_DISTANCE OFF to "
             "stop diagnostics.");
        break;
    case CMD_MONITOR_ON:
        monitor_distance = true;
        next_distance = now;
        break;
    case CMD_MONITOR_OFF:
        monitor_distance = false;
        break;
    case CMD_LOGS:
        for (unsigned i = 0; i < controller.record.event_count; i++) {
            unsigned index = (controller.record.event_next + EVENT_CAPACITY -
                              controller.record.event_count + i) %
                             EVENT_CAPACITY;
            event_output(NULL, &controller.record.events[index]);
        }
        break;
    case CMD_RECOVER_STATUS:
    case CMD_RECONCILE_STATUS:
        result = controller_command(&controller, &cmd, now);
        if (result == OK)
            status_output();
        break;
    case CMD_TEST_TFT:
    case CMD_TEST_ALL:
        if (controller_busy(&controller)) {
            result = BUSY;
            break;
        }
        preview = 0;
        preview_next = now;
        puts("[TEST REQUIRED] Observe15 English landscape screens,2seconds each; check logo, "
             "colors, alignment. No servo motion.");
        if (cmd.kind == CMD_TEST_ALL) {
            diagnostic_until = now + 30000;
            rfid_set_diagnostic(true);
            information();
            distance_output();
        }
        break;
    default:
        if (cmd.kind == CMD_RECOVERY_CLOSE) {
            result = start_recovery_close(&cmd, now);
            break;
        }
        if (recovery_closing && cmd.kind != CMD_STOP) {
            result = BUSY;
            break;
        }
        if (cmd.kind == CMD_STOP) recovery_closing = false;
        // A supervised occupied reconciliation can follow a physical closure assertion.
        // The controller also requires five seconds of matching range before committing.
        bool supervised_occupied = cmd.kind == CMD_RECONCILE_OCCUPIED &&
            controller.state == RECOVERY_REQUIRED && controller.error == PARCEL_MISMATCH &&
            controller.door == CLOSED_COMMANDED && controller.record.pending == OP_NONE &&
            controller.record.occupancy == VACANT && !controller.record.parcel_count &&
            !servo_moving();
        if (cloud_enabled() && cmd.kind != CMD_STOP && cmd.kind != CMD_RECOVER_CLOSED &&
            !supervised_occupied) {
            result = NOT_AUTHORIZED;
            break;
        }
        if (verifying && cmd.kind != CMD_STOP) {
            result = BUSY;
            break;
        }
        result = controller_command(&controller, &cmd, now);
        if (result == OK && (cmd.kind == CMD_RECOVER_CLOSED || cmd.kind == CMD_RECONCILE_OCCUPIED ||
                             cmd.kind == CMD_RECONCILE_VACANT)) {
            servo_assert_position(0);
            if (cmd.kind == CMD_RECOVER_CLOSED && controller.state == IDLE)
                cloud_set_servo_fault(NULL);
        }
        preview = -1;
        break;
    }
    ack(&cmd, result);
}
static void handle_cloud_request(const cloud_request_t *request) {
    const command_t *command = &request->command;
    uint64_t now = now_ms();
    result_t result = NOT_AUTHORIZED;
    if (cloud_enabled() && (int64_t)now < request->deadline_ms && !verifying &&
        command->kind == CMD_CLOUD_CLEAR_ERROR && !recovery_closing && !servo_moving() &&
        controller_can_clear_error(&controller, now) &&
        (controller.record.pending == OP_NONE ||
         (controller.record.pending == OP_DEPOSIT && *command->reason &&
          !strcmp(controller.record.pending_id, command->reason)))) {
        command_t recovery = *command;
        recovery.kind = CMD_RECOVER_CLOSED;
        result = controller_command(&controller, &recovery, now);
        if (result == OK && controller.state == IDLE) {
            servo_assert_position(0);
            cloud_set_servo_fault(NULL);
            cloud_diagnostic_finished(command->id);
            preview = -1;
        }
    } else if (cloud_enabled() && (int64_t)now < request->deadline_ms && !verifying &&
        command->kind == CMD_CLOUD_COLLECT) {
        result = controller_collect_reserved(&controller, command->id, now);
        if (result == OK) preview = -1;
    } else if (cloud_enabled() && (int64_t)now < request->deadline_ms && !verifying &&
        (command->kind == CMD_OPEN || command->kind == CMD_CLOSE || command->kind == CMD_DEPOSIT) &&
        controller.record.occupancy == VACANT && controller.record.parcel_count == 0 &&
        sensor_matches(&controller.sensor, now, false)) {
        if (led_test_active) {
            led_test_active = false;
            led_test_output("CANCELLED");
        }
        result = controller_command(&controller, command, now);
        preview = -1;
    } else if (cloud_enabled() && (int64_t)now < request->deadline_ms && !verifying &&
               controller.record.occupancy == VACANT && controller.record.parcel_count == 0 &&
               controller.record.pending == OP_NONE && !servo_moving() &&
               sensor_matches(&controller.sensor, now, false)) {
        if (command->kind == CMD_RECOVER_CLOSED && controller.door == CLOSED_COMMANDED &&
            (controller.state == IDLE || controller.state == RECOVERY_REQUIRED)) {
            servo_stop();
            result = controller_command(&controller, command, now);
            if (result == OK && controller.state == IDLE) {
                servo_assert_position(0);
                cloud_set_servo_fault(NULL);
                cloud_diagnostic_finished(command->id);
            }
        } else if (controller.state == IDLE && controller.door == CLOSED_COMMANDED) {
            if (command->kind == CMD_TEST_LED && indicator_ready && !led_test_active) {
                led_test_active = true;
                led_test_started = now;
                snprintf(led_test_id, sizeof(led_test_id), "%s", command->id);
                led_test_output("STARTED");
                result = OK;
            } else if (command->kind == CMD_TEST_TFT && atomic_load(&tft_ready) && preview < 0) {
                preview = 0;
                preview_next = now;
                snprintf(cloud_preview_id, sizeof(cloud_preview_id), "%s", command->id);
                result = OK;
            } else if (command->kind == CMD_TEST_RFID && controller.reader_ok && !cloud_rfid_test_until) {
                snprintf(cloud_rfid_test_id, sizeof(cloud_rfid_test_id), "%s", command->id);
                cloud_rfid_test_until = now + CLOUD_RFID_TEST_MS;
                cloud_rfid_test_scans = 0;
                cloud_rfid_test_verified = false;
                cloud_rfid_test_update(true, 0, false);
                result = OK;
            } else if (command->kind == CMD_TEST_SERVO) {
                result = controller_command(&controller, command, now);
            }
        }
    }
    cloud_return_result(command, result);
}
static void serial_worker(void *arg) {
    (void)arg;
    char line[256];
    size_t used = 0;
    bool overflow = false;
    while (1) {
        uint8_t bytes[64];
        int n = usb_serial_jtag_read_bytes(bytes, sizeof(bytes), pdMS_TO_TICKS(20));
        for (int i = 0; i < n; i++) {
            char ch = (char)bytes[i];
            if (!ch) {
                overflow = true;
                continue;
            }
            if (ch == '\r')
                continue;
            if (ch == '\n') {
                input_t event = {.kind = overflow ? INPUT_OVERFLOW : INPUT_COMMAND};
                line[used] = 0;
                snprintf(event.text, sizeof(event.text), "%s", line);
                if (used || overflow)
                    xQueueSend(inputs, &event, pdMS_TO_TICKS(20));
                used = 0;
                overflow = false;
            } else if (used < sizeof(line) - 1)
                line[used++] = ch;
            else
                overflow = true;
        }
        vTaskDelay(1);
    }
}
static void scan_started(void) {
    input_t event = {.kind = INPUT_VERIFY};
    xQueueSend(inputs, &event, 0);
}
static void rfid_worker(void *arg) {
    (void)arg;
    bool online = false;
    uint64_t probe_at = 0, health_at = 0;
    while (1) {
        uint64_t now = now_ms();
        if (!online && now >= probe_at) {
            online = rfid_card_init();
            atomic_store(&reader_online, online);
            atomic_store(&reader_probed, true);
            probe_at = now_ms() + 10000;
            health_at = now_ms();
        }
        if (online) {
            char uid[30], name[17], student[17];
            int card = rfid_card_poll(uid, name, student);
            if (card) {
                input_t event = {
                    .kind = INPUT_CARD, .registered = card == 2, .verification_result = card};
                snprintf(event.text, sizeof(event.text), "%s", uid);
                xQueueSend(inputs, &event, pdMS_TO_TICKS(20));
            }
            // Initialization and card polling can advance the clock substantially.
            // Never subtract a newer health_at from the pre-initialization timestamp.
            now = now_ms();
            if (now >= health_at && now - health_at >= 1000) {
                online = rfid_card_online();
                atomic_store(&reader_online, online);
                health_at = now;
                if (!online)
                    probe_at = now + 10000;
            }
        }
        vTaskDelay(pdMS_TO_TICKS(100));
    }
}
static void display_worker(void *arg) {
    (void)arg;
    if (!display_init()) {
        atomic_store(&tft_failed, true);
        vTaskDelete(NULL);
        return;
    }
    atomic_store(&tft_ready, true);
    static uint16_t frame[LCD_WIDTH * LCD_HEIGHT];
    ui_view_t view;
    while (1)
        if (xQueueReceive(views, &view, portMAX_DELAY) == pdTRUE) {
            ui_render(&view, frame);
            display_flush(frame);
        }
}
static void control_worker(void *arg) {
    (void)arg;
    gpio_config_t off = {.pin_bit_mask =
                             (1ULL << SERVO_GPIO) | (1ULL << RFID_CS) | (1ULL << TFT_CS),
                         .mode = GPIO_MODE_OUTPUT};
    gpio_config(&off);
    gpio_set_level(SERVO_GPIO, 0);
    gpio_set_level(RFID_CS, 1);
    gpio_set_level(TFT_CS, 1);
    indicator_ready = door_led_init();
    if (!hardware_bus_init()) {
        puts("FATAL: bus mutex allocation failed; servo remains LOW");
        vTaskDelete(NULL);
        return;
    }
    inputs = xQueueCreate(12, sizeof(input_t));
    views = xQueueCreate(1, sizeof(ui_view_t));
    if (!inputs || !views) {
        puts("FATAL: queue allocation failed; servo remains LOW");
        vTaskDelete(NULL);
        return;
    }
    motor_ready = servo_init();
    range_ready = ultrasonic_init();
    rfid_set_scan_hook(scan_started);
    bool display_created = xTaskCreate(display_worker, "tft", 4096, NULL, 1, NULL) == pdPASS;
    bool reader_created = xTaskCreate(rfid_worker, "rfid", 6144, NULL, 2, NULL) == pdPASS;
    bool serial_created = xTaskCreate(serial_worker, "usb_commands", 4096, NULL, 3, NULL) == pdPASS;
    ui_view_t init = {.screen = UI_INIT};
    xQueueOverwrite(views, &init);
    record_t record;
    storage_result_t storage = storage_load(&record);
    uint64_t started = now_ms();
    while (now_ms() - started < 2500 && (!atomic_load(&reader_probed) || !atomic_load(&tft_ready)))
        vTaskDelay(pdMS_TO_TICKS(20));
    char boot[17];
    snprintf(boot, sizeof(boot), "%08lx%08lx", (unsigned long)esp_random(),
             (unsigned long)esp_random());
    controller_io_t io = {save_record, move_motor, pulse_motor, stop_motor, event_output, NULL,
                          tune_motor, reference_motor, pause_motor};
    controller_init(&controller, &record, io, boot, now_ms(),
                    storage == STORAGE_LOADED || storage == STORAGE_SEEDED);
    // A card can be queued during hardware initialization; use the completed reader probe.
    controller.reader_ok = atomic_load(&reader_online);
    if (controller.storage_ok)
        controller_note(
            &controller,
            atomic_load(&reader_online) && range_ready && motor_ready && atomic_load(&tft_ready)
                ? "HARDWARE_INITIALIZED"
                : "HARDWARE_INITIALIZATION_FAILED",
            atomic_load(&reader_online) ? "Check INFO for individual initialization results"
                                        : "RFID not responding; no collection allowed",
            now_ms());
    if (controller.state == IDLE)
        servo_assert_position(0);
    if (!motor_ready || !range_ready || !display_created || !reader_created || !serial_created ||
        atomic_load(&tft_failed)) {
        servo_stop();
        controller.state = SYSTEM_ERROR;
        controller.error = HARDWARE_ERROR;
    }
    information();
    status_output();
    cloud_start();
    ui_view_t previous = {0};
    bool have_previous = false;
    state_t previous_state = controller.state;
    while (1) {
        uint64_t now = now_ms();
        input_t input;
        for (unsigned processed = 0; processed < 8 && xQueueReceive(inputs, &input, 0) == pdTRUE;
             processed++) {
            now = now_ms();
            if (input.kind == INPUT_OVERFLOW) {
                ack(NULL, BAD_COMMAND);
                continue;
            }
            if (input.kind == INPUT_COMMAND)
                handle_command(input.text);
            else if (input.kind == INPUT_VERIFY) {
                if (!cloud_enabled() && controller.state == IDLE) {
                    verifying = true;
                    verifying_until = now + 2000;
                }
            } else if (input.kind == INPUT_CARD) {
                if (cloud_enabled()) {
                    if (cloud_rfid_test_until > now) {
                        cloud_rfid_test_verified = input.registered;
                        cloud_rfid_test_update(true, ++cloud_rfid_test_scans, input.registered);
                    } else if (!cloud_rfid_test_until && !*cloud_preview_id && !led_test_active &&
                               controller_ready_screen(controller.state) && !servo_moving()) {
                        if (input.verification_result >= 3)
                            controller_card_failure(&controller,
                                input.verification_result == 3 ? CARD_READ_FAILED : CARD_PROFILE_MISMATCH,
                                now);
                        else if (!input.registered || controller.record.occupancy == VACANT)
                            controller_card(&controller, input.registered, now);
                        else if (controller.record.occupancy == OCCUPIED &&
                                 sensor_matches(&controller.sensor, now, true)) {
                            char request[37];
                            if (controller.reader_ok && controller.storage_ok &&
                                controller.record.calibrated && controller.door == CLOSED_COMMANDED &&
                                controller.record.pending == OP_NONE && !controller.record.reconcile &&
                                cloud_claim_offline_pickup(request)) {
                                result_t local = controller_collect_reserved(&controller, request, now);
                                if (local == OK) puts("LOCAL collection: verified card and saved pickup permit.");
                                else ack(NULL, local);
                            } else if (cloud_submit_card()) {
                                puts("CLOUD collection: verified card; waiting for reservation.");
                            } else {
                                ack(NULL, NOT_AUTHORIZED);
                            }
                        }
                        else
                            ack(NULL, NOT_AUTHORIZED);
                    }
                    continue;
                }
                if (led_test_active) {
                    led_test_active = false;
                    led_test_output("CANCELLED");
                }
                verifying = false;
                preview = -1;
                if (diagnostic_until > now) {
                    cJSON *o = message("rfid_diagnostic");
                    cJSON_AddStringToObject(o, "uid", input.text);
                    cJSON_AddBoolToObject(o, "profile_verified", input.registered);
                    cJSON_AddNumberToObject(o, "read_result", input.verification_result);
                    output(o);
                }
                result_t result = input.verification_result >= 3
                                      ? controller_card_failure(&controller,
                                                                input.verification_result == 3
                                                                    ? CARD_READ_FAILED
                                                                    : CARD_PROFILE_MISMATCH,
                                                                now)
                                      : controller_card(&controller, input.registered, now);
                if (result != OK)
                    ack(NULL, result);
            }
        }
        if (verifying && now >= verifying_until)
            verifying = false;
        if (diagnostic_until && now >= diagnostic_until) {
            diagnostic_until = 0;
            rfid_set_diagnostic(false);
        }
        if (cloud_rfid_test_until && now >= cloud_rfid_test_until) {
            cloud_rfid_test_until = 0;
            cloud_rfid_test_update(false, cloud_rfid_test_scans, cloud_rfid_test_verified);
            cloud_diagnostic_finished(cloud_rfid_test_id);
            cloud_rfid_test_id[0] = 0;
        }
        if (servo_take_fault()) {
            recovery_closing = false;
            cloud_set_servo_fault("PWM_OUTPUT_FAILED");
            controller_hardware_fault(&controller, "LEDC output update failed", now);
        }
        // Commands may yield while serial/NVS work runs. Read the sensor before taking the
        // decision timestamp: otherwise a higher-priority echo update can appear to come from
        // the future and a valid closing condition is incorrectly rejected as stale.
        sensor_t observation = ultrasonic_read();
        bool movement_done = servo_take_done();
        now = now_ms();
        if (recovery_closing && !sensor_matches(&observation, now, false)) {
            servo_stop();
            recovery_closing = false;
            cloud_set_servo_fault("RECOVERY_CLOSURE_INTERRUPTED");
            controller_note(&controller, "RECOVERY_CLOSE_INTERRUPTED",
                            "Empty sensor evidence lost or servo stopped", now);
        } else if (recovery_closing && movement_done) {
            recovery_closing = false;
            controller_note(&controller, "RECOVERY_CLOSE_COMMAND_FINISHED",
                            "Inspect physical closure before clearing pending deposit", now);
        }
        state_t before_tick = controller.state;
        controller_tick(&controller, now, observation, movement_done,
                        atomic_load(&reader_online));
        if (controller.state == RECOVERY_REQUIRED &&
            (before_tick == DEPOSIT_CLOSING || before_tick == COLLECTION_CLOSING ||
             before_tick == ADMIN_OVERRIDE_CLOSING || before_tick == TEST_CLOSING))
            cloud_set_servo_fault("CLOSURE_INTERRUPTED");
        cloud_request_t cloud_request;
        if (cloud_take_request(&cloud_request))
            handle_cloud_request(&cloud_request);
        cloud_publish(&controller, now);
        if (indicator_ready) {
            bool old_red = door_indicator.red, old_green = door_indicator.green;
            door_indicator_update(&door_indicator, controller.door, controller.record.occupancy, now);
            if (led_test_active) {
                bool red, green;
                bool allowed = !controller_busy(&controller) && !verifying && !servo_moving() &&
                               !*controller.record.pending_id && !door_indicator.blinking;
                bool testing = allowed && door_indicator_test(now - led_test_started, &red, &green);
                if (testing) {
                    door_indicator.red = red;
                    door_indicator.green = green;
                } else {
                    led_test_active = false;
                    led_test_output(allowed ? "DONE" : "CANCELLED");
                    if (allowed) cloud_diagnostic_finished(led_test_id);
                }
            }
            if (old_red != door_indicator.red || old_green != door_indicator.green)
                door_led_set(door_indicator.red, door_indicator.green);
        }
        if (controller.state != previous_state) {
            preview = -1;
            cloud_preview_id[0] = 0;
            previous_state = controller.state;
        }
        ui_view_t view = ui_from_controller(&controller, now);
        if (verifying && controller.state == IDLE)
            view.screen = UI_VERIFY;
        if (preview >= 0) {
            if (now >= preview_next) {
                preview_next = now + 2000;
                preview++;
            }
            if (preview > UI_COUNT) {
                preview = -1;
                if (*cloud_preview_id) {
                    cloud_diagnostic_finished(cloud_preview_id);
                    cloud_preview_id[0] = 0;
                }
            } else {
                view.screen = (screen_t)(preview - 1);
                view.countdown = 5;
                view.error = SENSOR_UNAVAILABLE;
            }
        }
        if (!have_previous || view.screen != previous.screen ||
            view.countdown != previous.countdown || view.error != previous.error ||
            view.sensor_retry != previous.sensor_retry ||
            strcmp(view.name, previous.name) || strcmp(view.student_id, previous.student_id)) {
            xQueueOverwrite(views, &view);
            previous = view;
            have_previous = true;
        }
        if (monitor_distance && now >= next_distance) {
            next_distance = now + 500;
            distance_output();
        }
        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
void app_main(void) {
    usb_serial_jtag_driver_config_t usb = {.tx_buffer_size = 8192, .rx_buffer_size = 1024};
    if (usb_serial_jtag_driver_install(&usb) != ESP_OK) {
        gpio_set_direction(SERVO_GPIO, GPIO_MODE_OUTPUT);
        gpio_set_level(SERVO_GPIO, 0);
        return;
    }
    usb_serial_jtag_vfs_use_driver();
    fcntl(fileno(stdout), F_SETFL, O_NONBLOCK);
    setvbuf(stdout, NULL, _IOLBF, BUFSIZ);
    if (xTaskCreate(control_worker, "locker_controller", 32768, NULL, 3, NULL) != pdPASS) {
        gpio_set_direction(SERVO_GPIO, GPIO_MODE_OUTPUT);
        gpio_set_level(SERVO_GPIO, 0);
        puts("FATAL: controller task allocation failed");
    }
}
