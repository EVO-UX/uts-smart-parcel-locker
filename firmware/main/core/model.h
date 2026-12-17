#pragma once
#include <stdbool.h>
#include <stdint.h>
#include "config.h"
typedef enum { VACANT, OCCUPIED, OCCUPANCY_UNKNOWN } occupancy_t;
typedef enum { DOOR_UNKNOWN, CLOSED_COMMANDED, OPENING, OPEN_COMMANDED, CLOSING } door_t;
typedef enum { OP_NONE, OP_COLLECTION, OP_DEPOSIT, OP_OVERRIDE, OP_DIAGNOSTIC } operation_t;
typedef enum {
    INITIALIZING,
    IDLE,
    VERIFYING_CARD,
    ACCESS_DENIED,
    NO_PARCEL,
    COLLECTION_OPENING,
    COLLECTION_WAITING,
    COLLECTION_CONFIRMING,
    COLLECTION_CLOSING,
    COLLECTION_COMPLETED,
    DEPOSIT_OPENING,
    DEPOSIT_WAITING,
    DEPOSIT_CONFIRMING,
    DEPOSIT_CLOSING,
    DEPOSIT_COMPLETED,
    ADMIN_OVERRIDE_OPENING,
    ADMIN_OVERRIDE_ACTIVE,
    ADMIN_OVERRIDE_CLOSING,
    TEST_OPENING,
    TEST_WAITING,
    TEST_CLOSING,
    CALIBRATING,
    RECOVERY_REQUIRED,
    SYSTEM_ERROR,
    CARD_RETRY
} state_t;
typedef enum {
    OK,
    BUSY,
    LOCKER_NOT_SUPPORTED,
    BAD_COMMAND,
    UNREGISTERED_STUDENT,
    NO_PARCEL_ASSIGNED,
    LOCKER_OCCUPIED,
    SENSOR_UNAVAILABLE,
    PARCEL_MISMATCH,
    RFID_UNAVAILABLE,
    STORAGE_ERROR,
    CALIBRATION_REQUIRED,
    RECOVERY_NEEDED,
    REASON_REQUIRED,
    CONFIRM_REQUIRED,
    DUPLICATE_COMMAND,
    NOT_AUTHORIZED,
    HARDWARE_ERROR,
    CONDITION_NOT_CONFIRMED,
    CARD_READ_FAILED,
    CARD_PROFILE_MISMATCH
} result_t;
typedef struct {
    uint64_t sequence, uptime_ms;
    char boot_id[17], type[40], actor[12], reason[80], command_id[48];
    uint8_t previous_status, new_status;
} event_t;
typedef struct {
    uint32_t schema;
    char student_name[32], student_id[17], student_uid[30];
    uint8_t occupancy, parcel_count, pending, last_door, reconcile, calibrated;
    uint16_t closed_us, open_us;
    uint64_t sequence, transaction;
    char pending_id[48], last_transaction[48];
    char command_ids[COMMAND_HISTORY][48];
    uint8_t command_next, event_next, event_count;
    event_t events[EVENT_CAPACITY];
} record_t;
typedef struct {
    bool valid;
    float raw_cm, filtered_cm;
    uint64_t measured_ms;
} sensor_t;
typedef enum {
    CMD_NONE,
    CMD_HELP,
    CMD_STATUS,
    CMD_INFO,
    CMD_VERSION,
    CMD_LIST_STUDENTS,
    CMD_SCAN_UID,
    CMD_DISTANCE,
    CMD_MONITOR_ON,
    CMD_MONITOR_OFF,
    CMD_LOGS,
    CMD_TEST_RFID,
    CMD_TEST_TFT,
    CMD_TEST_ULTRASONIC,
    CMD_TEST_ALL,
    CMD_DEPOSIT,
    CMD_OPEN,
    CMD_CLOSE,
    CMD_RECONCILE_STATUS,
    CMD_RECONCILE_OCCUPIED,
    CMD_RECONCILE_VACANT,
    CMD_RESET_DEMO,
    CMD_RECOVER_STATUS,
    CMD_RECOVER_CLOSED,
    CMD_TEST_SERVO,
    CMD_SERVO_CONFIG,
    CMD_SERVO_PULSE,
    CMD_SERVO_TUNE,
    CMD_SERVO_ENDPOINT,
    CMD_SERVO_REFERENCE,
    CMD_RECOVERY_CLOSE,
    CMD_STOP,
    CMD_TEST_LED,
    CMD_CLOUD_COLLECT,
    CMD_CLOUD_CLEAR_ERROR
} command_kind_t;
typedef struct {
    command_kind_t kind;
    int locker, pulse_a, pulse_b;
    bool authorized, open_endpoint;
    char student[17], reason[80], id[48];
} command_t;
const char *state_name(state_t v);
const char *result_name(result_t v);
const char *occupancy_name(unsigned v);
const char *door_name(unsigned v);
void record_defaults(record_t *r);
bool record_valid(const record_t *r);
bool sensor_fresh(const sensor_t *s, uint64_t now);
bool sensor_matches(const sensor_t *s, uint64_t now, bool present);
bool student_matches(const char *id);
