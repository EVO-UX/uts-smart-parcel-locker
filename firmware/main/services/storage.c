#include "storage.h"
#include "nvs_flash.h"
#include "nvs.h"
#include <string.h>
#include <stddef.h>
typedef struct {
    uint32_t magic, version, size, crc;
    record_t record;
} envelope_t;
static uint32_t crc32(const void *data, size_t n) {
    const unsigned char *p = data;
    uint32_t crc = ~0u;
    while (n--) {
        crc ^= *p++;
        for (unsigned b = 0; b < 8; b++)
            crc = (crc >> 1) ^ (0xedb88320u & (0u - (crc & 1u)));
    }
    return ~crc;
}
bool storage_save(const record_t *record) {
    if (!record_valid(record))
        return false;
    nvs_handle_t handle;
    if (nvs_open("uts_locker", NVS_READWRITE, &handle) != ESP_OK)
        return false;
    envelope_t blob = {0};
    blob.magic = 0x55545331;
    blob.version = RECORD_SCHEMA;
    blob.size = sizeof(record_t);
    blob.record = *record;
    blob.crc = crc32(&blob.record, sizeof(blob.record));
    esp_err_t err = nvs_set_blob(handle, "state", &blob, sizeof(blob));
    if (err == ESP_OK)
        err = nvs_commit(handle);
    nvs_close(handle);
    return err == ESP_OK;
}
storage_result_t storage_load(record_t *record) {
    record_defaults(record);
    // Deliberately never erase other namespaces or silently repair incompatible data.
    if (nvs_flash_init() != ESP_OK)
        return STORAGE_UNAVAILABLE;
    nvs_handle_t handle;
    esp_err_t err = nvs_open("uts_locker", NVS_READWRITE, &handle);
    if (err != ESP_OK)
        return STORAGE_UNAVAILABLE;
    envelope_t blob = {0};
    size_t length = sizeof(blob);
    err = nvs_get_blob(handle, "state", &blob, &length);
    nvs_close(handle);
    if (err == ESP_ERR_NVS_NOT_FOUND)
        return storage_save(record) ? STORAGE_SEEDED : STORAGE_UNAVAILABLE;
    if (err != ESP_OK || length != sizeof(blob) || blob.magic != 0x55545331 ||
        blob.version != RECORD_SCHEMA || blob.size != sizeof(record_t) ||
        blob.crc != crc32(&blob.record, sizeof(blob.record)) || !record_valid(&blob.record))
        return STORAGE_CORRUPT;
    *record = blob.record;
    return STORAGE_LOADED;
}
