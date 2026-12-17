#pragma once
#include "model.h"
typedef struct {
    bool blinking, red, green;
    uint64_t started_ms;
} door_indicator_t;
// Commanded door state only; this is not physical door feedback.
void door_indicator_update(door_indicator_t *led, door_t door, occupancy_t occupancy, uint64_t now);
// Pure bounded test output. Returns false at/after6000ms; caller restores normal policy.
bool door_indicator_test(uint64_t elapsed_ms, bool *red, bool *green);
