#pragma once

#include "core/model.h"
#include "cJSON.h"

typedef struct {
    command_t command;
    int64_t deadline_ms;
} cloud_request_t;

bool cloud_command_id_valid(const char *id);
bool cloud_command_parse(const cJSON *item, int64_t wall_now, int64_t monotonic_now,
                         cloud_request_t *request);
