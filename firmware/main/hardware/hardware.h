#pragma once
#include "core/model.h"
bool door_led_init(void);
void door_led_set(bool red, bool green);
bool servo_init(void);
bool servo_move(int angle, unsigned closed_us, unsigned open_us);
bool servo_pulse(unsigned us);
bool servo_tune(unsigned us, bool saved_endpoint);
int servo_tune_position(void);
bool servo_reference(unsigned us);
void servo_stop(void);
void servo_assert_position(int angle);
bool servo_take_done(void);
bool servo_take_fault(void);
typedef struct {
    uint32_t count, first_high_us[4], last_high_us, min_high_us, max_high_us, min_period_us,
        max_period_us;
} servo_signal_t;
servo_signal_t servo_signal_read(void);
bool servo_moving(void);
bool servo_pause_motion(bool pause);
int servo_estimate(void);
int servo_target(void);
bool ultrasonic_init(void);
sensor_t ultrasonic_read(void);
uint32_t ultrasonic_timeouts(void);
typedef struct {
    uint32_t trigger_requests, trigger_rises, trigger_falls, last_trigger_high_us;
    uint32_t echo_rises, echo_falls, echo_high_skips, last_echo_high_us;
    int trigger_level, echo_level;
    unsigned last_result;
} ultrasonic_diagnostics_t;
ultrasonic_diagnostics_t ultrasonic_diagnostics(void);
bool rfid_card_init(void);
bool rfid_card_online(void);
int rfid_card_poll(char uid[30], char name[17], char student_id[17]);
// poll:0none,1unknown UID,2verified profile,3registered UID/read failure,4profile mismatch.
void rfid_set_diagnostic(bool on);
bool display_init(void);
void display_flush(const uint16_t *frame);
bool hardware_bus_init(void);
void hardware_bus_lock(void);
void hardware_bus_unlock(void);
void rfid_set_scan_hook(void (*hook)(void));
