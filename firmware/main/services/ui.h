#pragma once
#include "core/locker_controller.h"
typedef enum {
    UI_INIT,
    UI_IDLE,
    UI_VERIFY,
    UI_GRANTED,
    UI_WAIT,
    UI_COUNTDOWN,
    UI_CLOSING,
    UI_SUCCESS,
    UI_DENIED,
    UI_NO_PARCEL,
    UI_REMINDER,
    UI_DEPOSIT,
    UI_DEPOSIT_SUCCESS,
    UI_OVERRIDE,
    UI_ERROR,
    UI_COUNT
} screen_t;
typedef struct {
    screen_t screen;
    unsigned countdown;
    result_t error;
    bool sensor_retry;
    char name[32], student_id[17];
} ui_view_t;
ui_view_t ui_from_controller(const controller_t *c, uint64_t now);
void ui_render(const ui_view_t *view, uint16_t *frame);
