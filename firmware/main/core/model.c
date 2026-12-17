#include "model.h"
#include <string.h>
#include <ctype.h>
#include <math.h>
#include <stdio.h>
const char *state_name(state_t v) {
    static const char *names[] = {"INITIALIZING",
                                  "IDLE",
                                  "VERIFYING_CARD",
                                  "ACCESS_DENIED",
                                  "NO_PARCEL",
                                  "COLLECTION_OPENING",
                                  "COLLECTION_WAITING",
                                  "COLLECTION_CONFIRMING",
                                  "COLLECTION_CLOSING",
                                  "COLLECTION_COMPLETED",
                                  "DEPOSIT_OPENING",
                                  "DEPOSIT_WAITING",
                                  "DEPOSIT_CONFIRMING",
                                  "DEPOSIT_CLOSING",
                                  "DEPOSIT_COMPLETED",
                                  "ADMIN_OVERRIDE_OPENING",
                                  "ADMIN_OVERRIDE_ACTIVE",
                                  "ADMIN_OVERRIDE_CLOSING",
                                  "TEST_OPENING",
                                  "TEST_WAITING",
                                  "TEST_CLOSING",
                                  "CALIBRATING",
                                  "RECOVERY_REQUIRED",
                                  "ERROR",
                                  "CARD_RETRY"};
    return (unsigned)v < sizeof(names) / sizeof(*names) ? names[v] : "UNKNOWN";
}
const char *result_name(result_t v) {
    static const char *names[] = {"OK",
                                  "BUSY",
                                  "LOCKER_NOT_SUPPORTED",
                                  "BAD_COMMAND",
                                  "UNREGISTERED_STUDENT",
                                  "NO_PARCEL_ASSIGNED",
                                  "LOCKER_OCCUPIED",
                                  "SENSOR_UNAVAILABLE",
                                  "PARCEL_MISMATCH",
                                  "RFID_UNAVAILABLE",
                                  "STORAGE_ERROR",
                                  "CALIBRATION_REQUIRED",
                                  "RECOVERY_REQUIRED",
                                  "REASON_REQUIRED",
                                  "CONFIRM_REQUIRED",
                                  "DUPLICATE_COMMAND",
                                  "NOT_AUTHORIZED",
                                  "HARDWARE_ERROR",
                                  "CONDITION_NOT_CONFIRMED",
                                  "CARD_READ_FAILED",
                                  "CARD_PROFILE_MISMATCH"};
    return (unsigned)v < sizeof(names) / sizeof(*names) ? names[v] : "UNKNOWN_ERROR";
}
const char *occupancy_name(unsigned v) {
    return v == VACANT ? "VACANT" : v == OCCUPIED ? "OCCUPIED" : "UNKNOWN";
}
const char *door_name(unsigned v) {
    static const char *names[] = {"UNKNOWN", "CLOSED_COMMANDED", "OPENING", "OPEN_COMMANDED",
                                  "CLOSING"};
    return v < 5 ? names[v] : "UNKNOWN";
}
void record_defaults(record_t *r) {
    memset(r, 0, sizeof(*r));
    r->schema = RECORD_SCHEMA;
    snprintf(r->student_name, sizeof(r->student_name), "%s", STUDENT_NAME);
    snprintf(r->student_id, sizeof(r->student_id), "%s", STUDENT_ID);
    snprintf(r->student_uid, sizeof(r->student_uid), "%s", STUDENT_UID);
    r->occupancy = OCCUPIED;
    r->parcel_count = 1;
    r->last_door = DOOR_UNKNOWN;
    // Candidates only; never armed until supervised calibration explicitly saves them.
    r->closed_us = 850;
    r->open_us = 1960;
    r->calibrated = 0;
}
bool record_valid(const record_t *r) {
    if (r->schema != RECORD_SCHEMA || memcmp(r->student_name, STUDENT_NAME, sizeof(STUDENT_NAME)) ||
        memcmp(r->student_id, STUDENT_ID, sizeof(STUDENT_ID)) ||
        memcmp(r->student_uid, STUDENT_UID, sizeof(STUDENT_UID)))
        return false;
    if (r->occupancy > OCCUPANCY_UNKNOWN || r->parcel_count > 1 || r->pending > OP_DIAGNOSTIC ||
        r->last_door > CLOSING || r->reconcile > 1 || r->calibrated > 1 ||
        r->command_next >= COMMAND_HISTORY || r->event_next >= EVENT_CAPACITY ||
        r->event_count > EVENT_CAPACITY)
        return false;
    if ((r->occupancy == OCCUPIED && r->parcel_count != 1) ||
        (r->occupancy == VACANT && r->parcel_count != 0))
        return false;
    if (r->closed_us < 500 || r->closed_us > 2400 || r->open_us < 500 || r->open_us > 2400)
        return false;
    int span = (int)r->open_us - (int)r->closed_us;
    if (span < 0)
        span = -span;
    if (r->calibrated && (span < 500 || span > 1500))
        return false;
    if ((r->pending == OP_COLLECTION && (r->occupancy != OCCUPIED || r->parcel_count != 1)) ||
        (r->pending == OP_DEPOSIT && (r->occupancy != VACANT || r->parcel_count != 0)))
        return false;
    for (unsigned i = 0; i < COMMAND_HISTORY; i++)
        if (!memchr(r->command_ids[i], 0, sizeof(r->command_ids[i])))
            return false;
    if (!memchr(r->pending_id, 0, sizeof(r->pending_id)) ||
        !memchr(r->last_transaction, 0, sizeof(r->last_transaction)))
        return false;
    for (unsigned i = 0; i < EVENT_CAPACITY; i++) {
        const event_t *e = &r->events[i];
        if (!memchr(e->boot_id, 0, sizeof(e->boot_id)) || !memchr(e->type, 0, sizeof(e->type)) ||
            !memchr(e->actor, 0, sizeof(e->actor)) || !memchr(e->reason, 0, sizeof(e->reason)) ||
            !memchr(e->command_id, 0, sizeof(e->command_id)))
            return false;
    }
    return true;
}
bool student_matches(const char *id) {
    const char *expected = STUDENT_ID;
    while (*id && *expected)
        if (toupper((unsigned char)*id++) != *expected++)
            return false;
    return !*id && !*expected;
}
bool sensor_fresh(const sensor_t *s, uint64_t now) {
    return s->valid && isfinite(s->raw_cm) && isfinite(s->filtered_cm) && s->raw_cm >= 2 &&
           s->raw_cm <= 400 && s->filtered_cm >= 2 && s->filtered_cm <= 400 &&
           now >= s->measured_ms && now - s->measured_ms <= SENSOR_FRESH_MS;
}
bool sensor_matches(const sensor_t *s, uint64_t now, bool present) {
    return sensor_fresh(s, now) && ((s->filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM) == present) &&
           ((s->raw_cm <= PARCEL_DISTANCE_THRESHOLD_CM) == present);
}
