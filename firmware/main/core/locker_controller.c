#include "locker_controller.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
bool controller_ready_screen(state_t state) {
    return state == IDLE || state == DEPOSIT_COMPLETED || state == COLLECTION_COMPLETED;
}
bool controller_can_clear_error(const controller_t *c, uint64_t now) {
    bool occupied = c->record.occupancy == OCCUPIED;
    bool known = (occupied && c->record.parcel_count == 1) ||
                 (c->record.occupancy == VACANT && !c->record.parcel_count);
    bool recoverable = c->error == OK || c->error == RECOVERY_NEEDED ||
                       c->error == PARCEL_MISMATCH || c->error == SENSOR_UNAVAILABLE ||
                       c->error == RFID_UNAVAILABLE;
    return known && recoverable && (c->state == IDLE || c->state == RECOVERY_REQUIRED) &&
        c->storage_ok && c->record.calibrated && c->reader_ok &&
        (c->record.pending == OP_NONE || c->record.pending == OP_DEPOSIT) &&
        c->stable_known && c->stable_present == occupied &&
        now - c->stable_ms >= PARCEL_CONFIRMATION_MS && sensor_matches(&c->sensor, now, occupied);
}
bool controller_busy(const controller_t *c) {
    return c->state != IDLE && c->state != ACCESS_DENIED && c->state != NO_PARCEL &&
           c->state != COLLECTION_COMPLETED && c->state != DEPOSIT_COMPLETED &&
           c->state != RECOVERY_REQUIRED && c->state != SYSTEM_ERROR;
}
static void fault(controller_t *c, result_t error) {
    if (c->io.stop)
        c->io.stop(c->io.ctx);
    c->error = error;
    c->state = error == STORAGE_ERROR ? SYSTEM_ERROR : RECOVERY_REQUIRED;
    c->door = DOOR_UNKNOWN;
    c->confirming = false;
    c->awaiting_final_sensor = false;
    c->closing_sensor_retry = false;
    c->closing_retry_deadline = 0;
}
static bool commit(controller_t *c, record_t *next, const char *type, const char *actor,
                   const char *reason, uint64_t now) {
    next->sequence = c->record.sequence + 1;
    event_t *event = &next->events[next->event_next];
    memset(event, 0, sizeof(*event));
    event->sequence = next->sequence;
    event->uptime_ms = now;
    snprintf(event->boot_id, sizeof(event->boot_id), "%s", c->boot_id);
    snprintf(event->type, sizeof(event->type), "%s", type);
    snprintf(event->actor, sizeof(event->actor), "%s", actor);
    snprintf(event->reason, sizeof(event->reason), "%s", reason ? reason : "");
    snprintf(event->command_id, sizeof(event->command_id), "%s",
             *next->pending_id ? next->pending_id : c->record.pending_id);
    event->previous_status = c->record.occupancy;
    event->new_status = next->occupancy;
    unsigned index = next->event_next;
    next->event_next = (next->event_next + 1) % EVENT_CAPACITY;
    if (next->event_count < EVENT_CAPACITY)
        next->event_count++;
    if (!c->storage_ok || !c->io.save || !c->io.save(c->io.ctx, next)) {
        c->storage_ok = false;
        fault(c, STORAGE_ERROR);
        return false;
    }
    c->record = *next;
    if (c->io.event)
        c->io.event(c->io.ctx, &c->record.events[index]);
    return true;
}
static bool log_event(controller_t *c, const char *type, const char *actor, const char *reason,
                      uint64_t now) {
    record_t next = c->record;
    return commit(c, &next, type, actor, reason, now);
}
bool controller_note(controller_t *c, const char *type, const char *reason, uint64_t now) {
    return log_event(c, type, "system", reason, now);
}
void controller_hardware_fault(controller_t *c, const char *reason, uint64_t now) {
    if (!c->storage_ok) {
        fault(c, STORAGE_ERROR);
        return;
    }
    if (c->storage_ok && !log_event(c, "HARDWARE_ERROR", "system", reason, now))
        return;
    fault(c, HARDWARE_ERROR);
}
static void remember(record_t *r, const command_t *cmd) {
    if (!*cmd->id)
        return;
    snprintf(r->command_ids[r->command_next], sizeof(r->command_ids[0]), "%s", cmd->id);
    r->command_next = (r->command_next + 1) % COMMAND_HISTORY;
}
static bool begin_move(controller_t *c, int target) {
    c->awaiting_final_sensor = false;
    if (!c->io.move || !c->io.move(c->io.ctx, target, c->record.closed_us, c->record.open_us)) {
        fault(c, HARDWARE_ERROR);
        return false;
    }
    return true;
}
static result_t require_ready(controller_t *c, uint64_t now) {
    if (!c->storage_ok)
        return STORAGE_ERROR;
    if (!c->record.calibrated)
        return CALIBRATION_REQUIRED;
    if (!controller_ready_screen(c->state))
        return controller_busy(c) ? BUSY : RECOVERY_NEEDED;
    if (!c->reader_ok)
        return RFID_UNAVAILABLE;
    if (!sensor_fresh(&c->sensor, now))
        return SENSOR_UNAVAILABLE;
    if (c->record.reconcile)
        return PARCEL_MISMATCH;
    return OK;
}
void controller_init(controller_t *c, const record_t *record, controller_io_t io,
                     const char *boot_id, uint64_t now, bool storage_ok) {
    memset(c, 0, sizeof(*c));
    c->record = *record;
    c->io = io;
    c->boot_ms = now;
    c->last_valid_ms = now;
    c->storage_ok = storage_ok;
    c->door = (door_t)record->last_door;
    snprintf(c->boot_id, sizeof(c->boot_id), "%s", boot_id);
    c->state = IDLE;
    c->error = OK;
    if (!storage_ok) {
        fault(c, STORAGE_ERROR);
        return;
    }
    if (!record->calibrated)
        fault(c, CALIBRATION_REQUIRED);
    else if (record->pending != OP_NONE || record->last_door != CLOSED_COMMANDED)
        fault(c, RECOVERY_NEEDED);
    else if (record->reconcile || record->occupancy == OCCUPANCY_UNKNOWN)
        fault(c, PARCEL_MISMATCH);
    log_event(c, "SYSTEM_STARTED", "system", result_name(c->error), now);
}
result_t controller_card(controller_t *c, bool registered, uint64_t now) {
    if (c->state != IDLE)
        return BUSY;
    if (!c->reader_ok)
        return RFID_UNAVAILABLE;
    c->state = VERIFYING_CARD;
    c->card_pending = true;
    c->card_valid = registered;
    c->deadline = now;
    return OK;
}
static result_t start_collection(controller_t *c, const char *id, uint64_t now) {
    record_t next = c->record;
    next.pending = OP_COLLECTION;
    next.last_door = OPENING;
    snprintf(next.pending_id, sizeof(next.pending_id), "%s", id);
    if (!commit(c, &next, "COLLECTION_STARTED", "student", "Door opening commanded", now))
        return STORAGE_ERROR;
    c->state = COLLECTION_OPENING;
    c->door = OPENING;
    c->reminded = false;
    return begin_move(c, SERVO_OPEN_ANGLE) ? OK : HARDWARE_ERROR;
}
result_t controller_collect_reserved(controller_t *c, const char *id, uint64_t now) {
    result_t ready = require_ready(c, now);
    if (ready != OK) return ready;
    if (!id || !*id || strlen(id) >= sizeof(c->record.pending_id))
        return BAD_COMMAND;
    if (c->record.pending != OP_NONE || c->door != CLOSED_COMMANDED)
        return RECOVERY_NEEDED;
    if (c->record.occupancy != OCCUPIED || c->record.parcel_count != 1)
        return NO_PARCEL_ASSIGNED;
    if (!sensor_matches(&c->sensor, now, true)) return PARCEL_MISMATCH;
    return start_collection(c, id, now);
}
static void authorize(controller_t *c, uint64_t now) {
    c->card_pending = false;
    if (!log_event(c, "RFID_SCAN_RECEIVED", c->card_valid ? "student" : "unknown", "", now))
        return;
    if (!c->card_valid) {
        if (!log_event(c, "UNAUTHORIZED_CARD", "unknown", "Unregistered card", now))
            return;
        c->state = ACCESS_DENIED;
        c->deadline = now + DENIED_SCREEN_MS;
        return;
    }
    if (!log_event(c, "REGISTERED_CARD", "student", "", now))
        return;
    if (c->record.occupancy != OCCUPIED || !c->record.parcel_count) {
        if (!log_event(c, "NO_PARCEL_FOUND", "student", "", now))
            return;
        c->state = NO_PARCEL;
        c->deadline = now + NO_PARCEL_SCREEN_MS;
        return;
    }
    if (!sensor_fresh(&c->sensor, now)) {
        fault(c, SENSOR_UNAVAILABLE);
        return;
    }
    if (!sensor_matches(&c->sensor, now, true)) {
        record_t next = c->record;
        next.reconcile = 1;
        if (commit(c, &next, "PARCEL_DISCREPANCY", "system", "Assigned parcel not detected", now))
            fault(c, PARCEL_MISMATCH);
        return;
    }
    start_collection(c, "", now);
}
result_t controller_card_failure(controller_t *c, result_t reason, uint64_t now) {
    if (c->state != IDLE)
        return BUSY;
    if (reason != CARD_READ_FAILED && reason != CARD_PROFILE_MISMATCH)
        return BAD_COMMAND;
    if (!log_event(c, "CARD_VERIFICATION_FAILED", "unknown", result_name(reason), now))
        return STORAGE_ERROR;
    c->card_pending = false;
    c->error = reason;
    c->state = CARD_RETRY;
    c->deadline = now + 3000;
    return OK;
}
static void start_closing(controller_t *c, uint64_t now, state_t state) {
    record_t next = c->record;
    next.last_door = CLOSING;
    if (!commit(c, &next, "DOOR_CLOSING_COMMANDED",
                c->record.pending == OP_COLLECTION ? "student" : "admin", "", now))
        return;
    c->state = state;
    c->door = CLOSING;
    c->confirming = false;
    c->closing_retry_deadline = 0;
    begin_move(c, SERVO_CLOSED_ANGLE);
}
static void complete_closing(controller_t *c, uint64_t now) {
    if (!log_event(c, "DOOR_CLOSE_COMMAND_COMPLETED", "system", "Physical position unverified",
                   now))
        return;
    record_t next = c->record;
    operation_t op = (operation_t)next.pending;
    if (!sensor_fresh(&c->sensor, now)) {
        fault(c, SENSOR_UNAVAILABLE);
        return;
    }
    if (op == OP_COLLECTION && !sensor_matches(&c->sensor, now, false)) {
        fault(c, PARCEL_MISMATCH);
        return;
    }
    if (op == OP_DEPOSIT && !sensor_matches(&c->sensor, now, true)) {
        fault(c, PARCEL_MISMATCH);
        return;
    }
    const char *event = "ADMIN_OVERRIDE_CLOSED";
    if (op == OP_COLLECTION) {
        next.occupancy = VACANT;
        next.parcel_count = 0;
        event = "PARCEL_COLLECTED";
    }
    if (op == OP_DEPOSIT) {
        next.occupancy = OCCUPIED;
        next.parcel_count = 1;
        event = "PARCEL_DEPOSITED";
    }
    if (op == OP_DIAGNOSTIC)
        event = "SERVO_TEST_COMPLETED";
    next.last_door = CLOSED_COMMANDED;
    next.pending = OP_NONE;
    next.transaction++;
    snprintf(next.last_transaction, sizeof(next.last_transaction), "tx-%08lx-%08lx",
             (unsigned long)(uint32_t)(next.transaction >> 32),
             (unsigned long)(uint32_t)next.transaction);
    next.pending_id[0] = 0;
    if ((op == OP_OVERRIDE || op == OP_DIAGNOSTIC) &&
        !sensor_matches(&c->sensor, now, next.occupancy == OCCUPIED))
        next.reconcile = 1;
    if (!commit(c, &next, event, op == OP_COLLECTION ? "student" : "admin",
                "Commanded closure completed; physical position unverified", now))
        return;
    c->door = CLOSED_COMMANDED;
    c->error = OK;
    if (next.reconcile) {
        fault(c, PARCEL_MISMATCH);
        return;
    }
    c->state = op == OP_COLLECTION ? COLLECTION_COMPLETED
               : op == OP_DEPOSIT  ? DEPOSIT_COMPLETED
                                   : IDLE;
    c->deadline = now + SUCCESS_SCREEN_MS;
}
void controller_tick(controller_t *c, uint64_t now, sensor_t sensor, bool movement_done,
                     bool reader_ok) {
    bool observation_gap = c->last_tick && now - c->last_tick > SENSOR_FRESH_MS;
    c->sensor = sensor;
    c->reader_ok = reader_ok;
    c->last_tick = now;
    bool valid = sensor_fresh(&sensor, now);
    if (valid)
        c->last_valid_ms = now;
    bool present = sensor_matches(&sensor, now, true), absent = sensor_matches(&sensor, now, false);
    if (!present && !absent)
        c->stable_known = false;
    else if (!c->stable_known || c->stable_present != present) {
        c->stable_known = true;
        c->stable_present = present;
        c->stable_ms = now;
    }
    if (!c->storage_ok)
        return;
    if (observation_gap) {
        c->stable_known = false;
        if (c->confirming) {
            if (!log_event(c, "CONFIRMATION_CANCELLED", "system", "Controller observation gap",
                           now))
                return;
            c->confirming = false;
            if (c->state == COLLECTION_CONFIRMING)
                c->state = COLLECTION_WAITING;
            if (c->state == DEPOSIT_CONFIRMING)
                c->state = DEPOSIT_WAITING;
        }
    }
    if (c->state == CALIBRATING) {
        if (movement_done) {
            record_t next = c->record;
            next.pending = OP_NONE;
            next.last_door = DOOR_UNKNOWN;
            if (commit(c, &next, "CALIBRATION_PULSE_FINISHED", "admin", "No position inference",
                       now)) {
                // Worker already stopped PWM. Keep only the volatile commanded pulse for slow jogs.
                c->state = RECOVERY_REQUIRED;
                c->error = RECOVERY_NEEDED;
                c->door = DOOR_UNKNOWN;
                c->confirming = false;
                c->awaiting_final_sensor = false;
            }
        }
        return;
    }
    if (c->state == RECOVERY_REQUIRED || c->state == SYSTEM_ERROR)
        return;
    if (!reader_ok) {
        if (log_event(c, "RFID_FAILURE", "system", "Reader offline", now))
            fault(c, RFID_UNAVAILABLE);
        return;
    }
    bool parcel_closing = c->state == COLLECTION_CLOSING || c->state == DEPOSIT_CLOSING;
    bool closing_match = c->state == DEPOSIT_CLOSING ? present : absent;
    if (parcel_closing && (c->closing_sensor_retry || !valid)) {
        // Preserve completed motion, but require a valid reading before committing the parcel.
        if (movement_done) {
            c->awaiting_final_sensor = true;
            c->movement_finished_ms = now;
            movement_done = false;
        }
        if (!c->closing_retry_deadline)
            c->closing_retry_deadline = now + CLOSING_SENSOR_RETRY_MS;
        if (now >= c->closing_retry_deadline || (valid && !closing_match)) {
            if (log_event(c, "CLOSURE_INTERRUPTED", "system",
                          valid ? "Parcel condition changed" : "Ultrasonic retry expired", now))
                fault(c, RECOVERY_NEEDED);
            return;
        }
        if (!c->closing_sensor_retry) {
            if (!c->awaiting_final_sensor &&
                (!c->io.pause_motion || !c->io.pause_motion(c->io.ctx, true))) {
                fault(c, HARDWARE_ERROR);
                return;
            }
            c->closing_sensor_retry = true;
            log_event(c, "CLOSURE_SENSOR_RETRY", "system", "Waiting for a valid ultrasonic reading", now);
            return;
        }
        if (!closing_match || !c->stable_known || now - c->stable_ms < 400)
            return;
        if (!c->awaiting_final_sensor && !c->io.pause_motion(c->io.ctx, false)) {
            fault(c, HARDWARE_ERROR);
            return;
        }
        c->closing_sensor_retry = false;
        if (!log_event(c, "CLOSURE_SENSOR_RESUMED", "system", "Ultrasonic condition restored", now))
            return;
    }
    if (!valid && now - c->last_valid_ms >= SENSOR_FAILURE_MS) {
        if (log_event(c, "SENSOR_FAILURE", "system", "No fresh valid measurement", now))
            fault(c, SENSOR_UNAVAILABLE);
        return;
    }
    if ((c->state == COLLECTION_CLOSING && !absent) || (c->state == DEPOSIT_CLOSING && !present) ||
        ((c->state == ADMIN_OVERRIDE_CLOSING || c->state == TEST_CLOSING) && !valid)) {
        if (log_event(c, "CLOSURE_INTERRUPTED", "system",
                      "Sensor condition interrupted during closing", now))
            fault(c, RECOVERY_NEEDED);
        return;
    }
    if (c->state == VERIFYING_CARD && c->card_pending) {
        authorize(c, now);
        return;
    }
    if (c->state == CARD_RETRY || c->state == ACCESS_DENIED || c->state == NO_PARCEL ||
        c->state == COLLECTION_COMPLETED || c->state == DEPOSIT_COMPLETED) {
        if (now >= c->deadline) {
            c->state = IDLE;
            c->error = OK;
        }
        return;
    }
    if (c->state == IDLE && valid &&
        ((c->record.occupancy == OCCUPIED && absent) ||
         (c->record.occupancy == VACANT && present))) {
        record_t next = c->record;
        next.reconcile = 1;
        if (commit(c, &next, "PARCEL_DISCREPANCY", "system", "Sensor/assignment mismatch", now))
            fault(c, PARCEL_MISMATCH);
        return;
    }
    if (movement_done) {
        if (c->state == COLLECTION_OPENING || c->state == DEPOSIT_OPENING ||
            c->state == ADMIN_OVERRIDE_OPENING || c->state == TEST_OPENING) {
            state_t old = c->state;
            record_t next = c->record;
            next.last_door = OPEN_COMMANDED;
            if (!commit(c, &next, "DOOR_OPEN_COMMAND_COMPLETED",
                        old == COLLECTION_OPENING ? "student" : "admin",
                        "Physical position unverified", now))
                return;
            c->door = OPEN_COMMANDED;
            c->opened_ms = now;
            c->state = old == COLLECTION_OPENING ? COLLECTION_WAITING
                       : old == DEPOSIT_OPENING  ? DEPOSIT_WAITING
                       : old == TEST_OPENING     ? TEST_WAITING
                                                 : ADMIN_OVERRIDE_ACTIVE;
        } else if (c->state == COLLECTION_CLOSING || c->state == DEPOSIT_CLOSING ||
                   c->state == ADMIN_OVERRIDE_CLOSING || c->state == TEST_CLOSING) {
            c->awaiting_final_sensor = true;
            c->movement_finished_ms = now;
        }
    }
    if (c->awaiting_final_sensor && sensor.measured_ms >= c->movement_finished_ms) {
        c->awaiting_final_sensor = false;
        complete_closing(c, now);
        return;
    }
    if (c->state == TEST_WAITING && now - c->opened_ms >= 1000) {
        start_closing(c, now, TEST_CLOSING);
        return;
    }
    if (c->state == ADMIN_OVERRIDE_ACTIVE && valid &&
        ((c->record.occupancy == OCCUPIED && absent) ||
         (c->record.occupancy == VACANT && present)) &&
        !c->record.reconcile) {
        record_t next = c->record;
        next.reconcile = 1;
        commit(c, &next, "OVERRIDE_DISCREPANCY", "admin",
               "Assignment preserved; reconciliation required", now);
    }
    bool collection = c->state == COLLECTION_WAITING || c->state == COLLECTION_CONFIRMING;
    bool deposit = c->state == DEPOSIT_WAITING || c->state == DEPOSIT_CONFIRMING;
    if (!collection && !deposit)
        return;
    if (collection && !c->reminded && now - c->opened_ms >= COLLECTION_REMINDER_MS) {
        c->reminded = true;
        if (!log_event(c, "COLLECTION_TIMEOUT", "system", "Door remains commanded open", now))
            return;
    }
    bool match = collection ? absent : present;
    if (!match) {
        if (c->confirming &&
            !log_event(c, "CONFIRMATION_CANCELLED", "system", "Condition interrupted", now))
            return;
        c->confirming = false;
        c->state = collection ? COLLECTION_WAITING : DEPOSIT_WAITING;
        return;
    }
    if (!c->confirming) {
        c->confirming = true;
        c->confirmation_ms = now;
        c->state = collection ? COLLECTION_CONFIRMING : DEPOSIT_CONFIRMING;
        if (!log_event(c, "CONFIRMATION_STARTED", collection ? "student" : "admin",
                       collection ? "Parcel absent" : "Parcel present", now))
            return;
    }
    if (now - c->confirmation_ms >= PARCEL_CONFIRMATION_MS)
        start_closing(c, now, collection ? COLLECTION_CLOSING : DEPOSIT_CLOSING);
}
unsigned controller_countdown(const controller_t *c, uint64_t now) {
    if (!c->confirming)
        return 0;
    uint64_t elapsed = now - c->confirmation_ms;
    return elapsed >= PARCEL_CONFIRMATION_MS
               ? 0
               : (unsigned)((PARCEL_CONFIRMATION_MS - elapsed + 999) / 1000);
}
result_t controller_command(controller_t *c, const command_t *cmd, uint64_t now) {
    if (!cmd->authorized)
        return NOT_AUTHORIZED;
    if (cmd->locker != LOCKER_ID && cmd->kind != CMD_RESET_DEMO && cmd->kind != CMD_STOP)
        return LOCKER_NOT_SUPPORTED;
    if (*cmd->id)
        for (unsigned i = 0; i < COMMAND_HISTORY; i++)
            if (!strcmp(cmd->id, c->record.command_ids[i]))
                return DUPLICATE_COMMAND;
    if (cmd->kind == CMD_STOP) {
        fault(c, RECOVERY_NEEDED);
        if (c->storage_ok) {
            record_t next = c->record;
            next.last_door = DOOR_UNKNOWN;
            commit(c, &next, "OPERATOR_STOP", "admin", "Pending operation preserved", now);
        }
        return OK;
    }
    if (cmd->kind == CMD_RECONCILE_STATUS || cmd->kind == CMD_RECOVER_STATUS)
        return OK;
    if (cmd->kind == CMD_CLOSE) {
        if (c->state != ADMIN_OVERRIDE_ACTIVE)
            return BUSY;
        if (!sensor_fresh(&c->sensor, now))
            return SENSOR_UNAVAILABLE;
        record_t next = c->record;
        next.last_door = CLOSING;
        remember(&next, cmd);
        if (*cmd->id)
            snprintf(next.pending_id, sizeof(next.pending_id), "%s", cmd->id);
        if (!commit(c, &next, "ADMIN_CLOSE_REQUESTED", "admin", "Supervised override closure", now))
            return STORAGE_ERROR;
        c->state = ADMIN_OVERRIDE_CLOSING;
        c->door = CLOSING;
        return begin_move(c, SERVO_CLOSED_ANGLE) ? OK : HARDWARE_ERROR;
    }
    if (controller_busy(c))
        return BUSY;
    if (!c->storage_ok)
        return STORAGE_ERROR;
    if (cmd->kind == CMD_SERVO_CONFIG) {
        if (cmd->pulse_a < 500 || cmd->pulse_a > 2400 || cmd->pulse_b < 500 ||
            cmd->pulse_b > 2400 || abs(cmd->pulse_a - cmd->pulse_b) < 500 ||
            abs(cmd->pulse_a - cmd->pulse_b) > 1500)
            return BAD_COMMAND;
        record_t next = c->record;
        next.closed_us = cmd->pulse_a;
        next.open_us = cmd->pulse_b;
        next.calibrated = 1;
        next.last_door = DOOR_UNKNOWN;
        remember(&next, cmd);
        if (!commit(c, &next, "SERVO_CONFIGURATION_SAVED", "admin",
                    "Logical 0..100 mapping; operator calibration", now))
            return STORAGE_ERROR;
        // Saving endpoints does not move the shaft. Keep an existing jog reference.
        if (c->state != RECOVERY_REQUIRED)
            fault(c, RECOVERY_NEEDED);
        return OK;
    }
    bool endpoint = cmd->kind == CMD_SERVO_ENDPOINT;
    bool slow = endpoint || cmd->kind == CMD_SERVO_TUNE;
    if (cmd->kind == CMD_SERVO_REFERENCE) {
        if (c->state != RECOVERY_REQUIRED || c->record.pending != OP_NONE)
            return RECOVERY_NEEDED;
        if (!c->record.calibrated)
            return CALIBRATION_REQUIRED;
        if (cmd->pulse_a < 500 || cmd->pulse_a > 2400 ||
            (abs(cmd->pulse_a - (int)c->record.closed_us) > 110 &&
             abs(cmd->pulse_a - (int)c->record.open_us) > 110))
            return BAD_COMMAND;
        return c->io.reference && c->io.reference(c->io.ctx, (unsigned)cmd->pulse_a)
                   ? OK : BAD_COMMAND;
    }
    if (cmd->kind == CMD_SERVO_PULSE || slow) {
        if (slow && c->state != RECOVERY_REQUIRED)
            return RECOVERY_NEEDED;
        if (endpoint && !c->record.calibrated)
            return CALIBRATION_REQUIRED;
        unsigned pulse_us = endpoint ? (cmd->open_endpoint ? c->record.open_us : c->record.closed_us)
                                     : (unsigned)cmd->pulse_a;
        if (cmd->kind == CMD_SERVO_PULSE && cmd->pulse_a != 1500)
            return BAD_COMMAND;
        if (cmd->kind == CMD_SERVO_TUNE && (cmd->pulse_a < 600 || cmd->pulse_a > 2300))
            return BAD_COMMAND;
        if (pulse_us < 500 || pulse_us > 2400)
            return BAD_COMMAND;
        record_t next = c->record;
        next.pending = OP_DIAGNOSTIC;
        next.last_door = DOOR_UNKNOWN;
        remember(&next, cmd);
        const char *reason = endpoint ? (cmd->open_endpoint ? "Verify saved open endpoint" : "Verify saved closed endpoint")
                                      : slow ? "Slow jog max 2us/20ms" : "500ms supervised raw pulse";
        if (!commit(c, &next, "CALIBRATION_PULSE_REQUESTED", "admin", reason, now))
            return STORAGE_ERROR;
        c->state = CALIBRATING;
        c->door = DOOR_UNKNOWN;
        bool started = slow ? c->io.tune && c->io.tune(c->io.ctx, pulse_us, endpoint)
                            : c->io.pulse && c->io.pulse(c->io.ctx, pulse_us);
        if (!started) {
            fault(c, HARDWARE_ERROR);
            return HARDWARE_ERROR;
        }
        return OK;
    }
    if (cmd->kind == CMD_RESET_DEMO) {
        record_t next = c->record;
        next.occupancy = OCCUPIED;
        next.parcel_count = 1;
        next.pending = OP_NONE;
        next.reconcile = 0;
        next.last_door = DOOR_UNKNOWN;
        next.pending_id[0] = 0;
        remember(&next, cmd);
        if (!commit(c, &next, "DEMO_RESET", "admin", "Explicit confirmed reset; activity preserved",
                    now))
            return STORAGE_ERROR;
        fault(c, c->record.calibrated ? RECOVERY_NEEDED : CALIBRATION_REQUIRED);
        return OK;
    }
    if (cmd->kind == CMD_RECOVER_CLOSED) {
        if (!c->record.calibrated)
            return CALIBRATION_REQUIRED;
        if (!c->reader_ok)
            return RFID_UNAVAILABLE;
        if (!sensor_fresh(&c->sensor, now))
            return SENSOR_UNAVAILABLE;
        record_t next = c->record;
        next.last_door = CLOSED_COMMANDED;
        next.pending = OP_NONE;
        next.pending_id[0] = 0;
        next.reconcile = !sensor_matches(&c->sensor, now, next.occupancy == OCCUPIED);
        remember(&next, cmd);
        if (!commit(c, &next, "RECOVERY_COMPLETED", "admin",
                    "Operator confirms closed position; no motor movement", now))
            return STORAGE_ERROR;
        c->door = CLOSED_COMMANDED;
        c->state = next.reconcile ? RECOVERY_REQUIRED : IDLE;
        c->error = next.reconcile ? PARCEL_MISMATCH : OK;
        return OK;
    }
    if (cmd->kind == CMD_RECONCILE_OCCUPIED || cmd->kind == CMD_RECONCILE_VACANT) {
        bool occupied = cmd->kind == CMD_RECONCILE_OCCUPIED;
        if (occupied && !student_matches(cmd->student))
            return UNREGISTERED_STUDENT;
        if (c->record.last_door != CLOSED_COMMANDED)
            return RECOVERY_NEEDED;
        if (!sensor_matches(&c->sensor, now, occupied) || !c->stable_known ||
            c->stable_present != occupied || now - c->stable_ms < PARCEL_CONFIRMATION_MS)
            return CONDITION_NOT_CONFIRMED;
        record_t next = c->record;
        next.occupancy = occupied ? OCCUPIED : VACANT;
        next.parcel_count = occupied ? 1 : 0;
        next.reconcile = 0;
        next.pending = OP_NONE;
        remember(&next, cmd);
        if (!commit(c, &next, "ASSIGNMENT_RECONCILED", "admin",
                    "Explicit ownership change; history preserved", now))
            return STORAGE_ERROR;
        c->state = IDLE;
        c->error = OK;
        c->door = CLOSED_COMMANDED;
        return OK;
    }
    result_t ready = require_ready(c, now);
    if (ready != OK)
        return ready;
    if (cmd->kind == CMD_DEPOSIT && !student_matches(cmd->student))
        return UNREGISTERED_STUDENT;
    if (cmd->kind == CMD_DEPOSIT && c->record.occupancy != VACANT)
        return LOCKER_OCCUPIED;
    if (cmd->kind == CMD_DEPOSIT && !sensor_matches(&c->sensor, now, false))
        return PARCEL_MISMATCH;
    if (cmd->kind == CMD_OPEN && !*cmd->reason)
        return REASON_REQUIRED;
    if (cmd->kind != CMD_DEPOSIT && cmd->kind != CMD_OPEN && cmd->kind != CMD_TEST_SERVO)
        return BAD_COMMAND;
    record_t next = c->record;
    next.pending = cmd->kind == CMD_DEPOSIT ? OP_DEPOSIT
                   : cmd->kind == CMD_OPEN  ? OP_OVERRIDE
                                            : OP_DIAGNOSTIC;
    next.last_door = OPENING;
    remember(&next, cmd);
    snprintf(next.pending_id, sizeof(next.pending_id), "%s", cmd->id);
    const char *event = cmd->kind == CMD_DEPOSIT ? "ADMIN_DEPOSIT_REQUESTED"
                        : cmd->kind == CMD_OPEN  ? "ADMIN_OVERRIDE_REQUESTED"
                                                 : "SERVO_TEST_REQUESTED";
    if (!commit(c, &next, event, "admin", cmd->reason, now))
        return STORAGE_ERROR;
    c->door = OPENING;
    c->state = cmd->kind == CMD_DEPOSIT ? DEPOSIT_OPENING
               : cmd->kind == CMD_OPEN  ? ADMIN_OVERRIDE_OPENING
                                        : TEST_OPENING;
    c->reminded = false;
    return begin_move(c, SERVO_OPEN_ANGLE) ? OK : HARDWARE_ERROR;
}
