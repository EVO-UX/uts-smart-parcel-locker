#include "services/storage.h"
#include "nvs.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static unsigned char committed[8192], staged[8192];
static size_t length, stage_length;
static bool fail_init, fail_set, fail_commit;
static unsigned writes, checks;
#define CHECK(x)                                                                                   \
    do {                                                                                           \
        checks++;                                                                                  \
        if (!(x)) {                                                                                \
            fprintf(stderr, "FAIL storage line%d: %s\n", __LINE__, #x);                            \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)
esp_err_t nvs_flash_init(void) {
    return fail_init ? ESP_FAIL : ESP_OK;
}
esp_err_t nvs_open(const char *name, int mode, nvs_handle_t *handle) {
    CHECK(!strcmp(name, "uts_locker") && mode == NVS_READWRITE);
    *handle = 1;
    return ESP_OK;
}
void nvs_close(nvs_handle_t handle) {
    CHECK(handle == 1);
}
esp_err_t nvs_get_blob(nvs_handle_t handle, const char *key, void *value, size_t *size) {
    CHECK(handle == 1 && !strcmp(key, "state"));
    if (!length)
        return ESP_ERR_NVS_NOT_FOUND;
    if (*size < length)
        return ESP_FAIL;
    memcpy(value, committed, length);
    *size = length;
    return ESP_OK;
}
esp_err_t nvs_set_blob(nvs_handle_t handle, const char *key, const void *value, size_t size) {
    CHECK(handle == 1 && !strcmp(key, "state") && size <= sizeof(staged));
    writes++;
    if (fail_set)
        return ESP_FAIL;
    memcpy(staged, value, size);
    stage_length = size;
    return ESP_OK;
}
esp_err_t nvs_commit(nvs_handle_t handle) {
    CHECK(handle == 1);
    if (fail_commit)
        return ESP_FAIL;
    memcpy(committed, staged, stage_length);
    length = stage_length;
    return ESP_OK;
}
int main(void) {
    record_t r;
    CHECK(storage_load(&r) == STORAGE_SEEDED);
    CHECK(r.parcel_count == 1 && !r.calibrated);
    unsigned before = writes;
    CHECK(storage_load(&r) == STORAGE_LOADED && writes == before);
    r.occupancy = VACANT;
    r.parcel_count = 0;
    CHECK(storage_save(&r));
    CHECK(storage_load(&r) == STORAGE_LOADED && r.parcel_count == 0 && r.occupancy == VACANT);
    unsigned char saved[8192];
    memcpy(saved, committed, length);
    committed[length - 1] ^= 0x80;
    before = writes;
    CHECK(storage_load(&r) == STORAGE_CORRUPT && writes == before);
    memcpy(committed, saved, length);
    committed[4] ^= 1;
    CHECK(storage_load(&r) == STORAGE_CORRUPT);
    memcpy(committed, saved, length);
    CHECK(storage_load(&r) == STORAGE_LOADED);
    r.schema = 999;
    before = writes;
    CHECK(!storage_save(&r) && writes == before);
    CHECK(storage_load(&r) == STORAGE_LOADED);
    r.occupancy = OCCUPIED;
    r.parcel_count = 1;
    fail_commit = true;
    CHECK(!storage_save(&r));
    fail_commit = false;
    CHECK(storage_load(&r) == STORAGE_LOADED && r.occupancy == VACANT);
    fail_set = true;
    CHECK(!storage_save(&r));
    fail_set = false;
    fail_init = true;
    CHECK(storage_load(&r) == STORAGE_UNAVAILABLE);
    fail_init = false;
    printf("PASS: %u storage checks; actual CRC/schema/seed/save code with simulated NVS backend; "
           "record_bytes=%u.\n",
           checks, (unsigned)sizeof(record_t));
    return 0;
}
