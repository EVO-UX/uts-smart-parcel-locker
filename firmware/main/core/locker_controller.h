#pragma once
#include "model.h"
typedef struct {
    bool (*save)(void *ctx, const record_t *record);
    bool (*move)(void *ctx, int angle, unsigned closed_us, unsigned open_us);
    bool (*pulse)(void *ctx, unsigned us);
    void (*stop)(void *ctx);
    void (*event)(void *ctx, const event_t *event);
    void *ctx;
    bool (*tune)(void *ctx, unsigned us, bool saved_endpoint);
    bool (*reference)(void *ctx, unsigned us);
    bool (*pause_motion)(void *ctx, bool pause);
} controller_io_t;
typedef struct {
    record_t record;
    controller_io_t io;
    sensor_t sensor;
    state_t state;
    result_t error;
    door_t door;
    char boot_id[17];
    uint64_t boot_ms, deadline, opened_ms, confirmation_ms, stable_ms, last_tick;
    bool reader_ok, storage_ok, reminded, confirming, stable_known, stable_present;
    bool card_pending, card_valid;
    bool awaiting_final_sensor;
    uint64_t movement_finished_ms;
    uint64_t last_valid_ms;
    uint64_t closing_retry_deadline;
    bool closing_sensor_retry;
} controller_t;
void controller_init(controller_t *c, const record_t *record, controller_io_t io,
                     const char *boot_id, uint64_t now, bool storage_ok);
void controller_tick(controller_t *c, uint64_t now, sensor_t sensor, bool movement_done,
                     bool reader_ok);
result_t controller_card(controller_t *c, bool registered, uint64_t now);
result_t controller_collect_reserved(controller_t *c, const char *id, uint64_t now);
result_t controller_card_failure(controller_t *c, result_t reason, uint64_t now);
result_t controller_command(controller_t *c, const command_t *cmd, uint64_t now);
bool controller_busy(const controller_t *c);
bool controller_ready_screen(state_t state);
bool controller_can_clear_error(const controller_t *c, uint64_t now);
unsigned controller_countdown(const controller_t *c, uint64_t now);
bool controller_note(controller_t *c, const char *type, const char *reason, uint64_t now);
void controller_hardware_fault(controller_t *c, const char *reason, uint64_t now);
