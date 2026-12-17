#pragma once
#include "core/model.h"
typedef enum {
    STORAGE_LOADED,
    STORAGE_SEEDED,
    STORAGE_UNAVAILABLE,
    STORAGE_CORRUPT
} storage_result_t;
storage_result_t storage_load(record_t *record);
bool storage_save(const record_t *record);
