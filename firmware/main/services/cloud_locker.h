#pragma once

#include "core/locker_controller.h"
#include "cloud_command.h"

typedef struct {
    state_t state;
    door_t door;
    result_t error;
    sensor_t sensor;
    bool ready;
    bool vacant;
    bool occupied;
    bool uncertain;
    bool deposit_active;
    bool collection_active;
    bool reader_online;
    bool recovery_available;
    bool rfid_test_active;
    unsigned rfid_test_scans;
    bool rfid_test_started;
    bool rfid_test_last_verified;
    bool servo_moving;
    bool servo_calibrated;
    const char *servo_fault;
    unsigned confirmation_elapsed_ms;
    char completed_close[48];
    char completed_deposit[48];
    char completed_collection[48];
    char completed_test[48];
} cloud_view_t;

// The controller task owns motion; the network worker only submits bounded requests.
bool cloud_start(void);
bool cloud_enabled(void);
bool cloud_wifi_connected(void);
bool cloud_time_synchronized(void);
bool cloud_token_current(void);
void cloud_publish(const controller_t *controller, uint64_t now);
bool cloud_submit_card(void);
bool cloud_claim_offline_pickup(char request[37]);
bool cloud_offline_pickup_ready(void);
void cloud_set_servo_fault(const char *fault);
const char *cloud_servo_fault(void);
void cloud_diagnostic_finished(const char *id);
#define CLOUD_RFID_TEST_MS 600000U
void cloud_rfid_test_update(bool active, unsigned scans, bool verified);
bool cloud_take_request(cloud_request_t *request);
void cloud_return_result(const command_t *command, result_t result);
bool cloud_store_field(const char *key, const char *hex);
bool cloud_arm(void);
bool cloud_disarm(void);
