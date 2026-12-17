#pragma once
#include "model.h"
typedef struct {
    float samples[5];
    unsigned count, next;
    sensor_t value;
} sensor_filter_t;
void sensor_filter_push(sensor_filter_t *f, bool valid, float cm, uint64_t now);
