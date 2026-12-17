#include "door_indicator.h"

bool door_indicator_test(uint64_t elapsed_ms, bool *red, bool *green) {
    *red = false;
    *green = false;
    if (elapsed_ms >= 6000)
        return false;
    if (elapsed_ms < 1500)
        *red = true;
    else if (elapsed_ms < 3000)
        *green = true;
    else
        *red = ((elapsed_ms - 3000) / 500) % 2 == 0;
    return true;
}

void door_indicator_update(door_indicator_t *led, door_t door, occupancy_t occupancy, uint64_t now) {
    if (door == CLOSED_COMMANDED) {
        led->blinking = false;
    } else if (door == OPENING || door == OPEN_COMMANDED || door == CLOSING) {
        if (!led->blinking)
            led->started_ms = now;
        led->blinking = true;
    }
    // After interrupted motion, keep flashing until closed is explicitly established.
    // On boot, a steady color reports the persistent assignment, never physical closure.
    led->red = led->blinking
                   ? ((now - led->started_ms) / DOOR_LED_HALF_PERIOD_MS) % 2 == 0
                   : occupancy == OCCUPIED;
    led->green = !led->blinking && occupancy == VACANT;
}
