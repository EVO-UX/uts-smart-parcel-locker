#include "cloud_command.h"
#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

bool cloud_command_id_valid(const char *id) {
    if (!id || strlen(id) != 36) return false;
    for (size_t i = 0; i < 36; ++i) {
        bool separator = i == 8 || i == 13 || i == 18 || i == 23;
        if (separator ? id[i] != '-' : !isxdigit((unsigned char)id[i])) return false;
    }
    return true;
}

static const char *string_field(const cJSON *object, const char *key) {
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(object, key);
    return cJSON_IsString(value) ? value->valuestring : "";
}

static bool reason_valid(const char *reason, size_t length) {
    if (length < 3 || length >= sizeof(((command_t *)0)->reason)) return false;
    bool nonspace = false;
    for (const unsigned char *p = (const unsigned char *)reason; *p; ++p) {
        if (*p < 32 || *p == 127) return false;
        if (*p != ' ') nonspace = true;
    }
    return nonspace;
}

bool cloud_command_parse(const cJSON *item, int64_t wall_now, int64_t monotonic_now,
                         cloud_request_t *request) {
    const char *id = string_field(item, "id");
    const char *kind = string_field(item, "type");
    const char *reason = string_field(item, "reason");
    const cJSON *locker = cJSON_GetObjectItemCaseSensitive(item, "lockerId");
    const cJSON *expiry = cJSON_GetObjectItemCaseSensitive(item, "expiresAt");
    bool area_clear = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(item, "areaClear"));
    if (!cloud_command_id_valid(id) || strcmp(string_field(item, "deviceId"), DEVICE_ID) ||
        strcmp(string_field(item, "status"), "PENDING") || !cJSON_IsNumber(locker) ||
        locker->valuedouble != LOCKER_ID || !cJSON_IsNumber(expiry) ||
        !(expiry->valuedouble > wall_now && expiry->valuedouble <= wall_now + 30000) ||
        floor(expiry->valuedouble) != expiry->valuedouble)
        return false;
    memset(request, 0, sizeof(*request));
    if (!strcmp(kind, "ADMIN_OPEN") && reason_valid(reason, strlen(reason))) {
        request->command.kind = CMD_OPEN;
        memcpy(request->command.reason, reason, strlen(reason) + 1);
    } else if (!strcmp(kind, "ADMIN_CLOSE")) {
        request->command.kind = CMD_CLOSE;
    } else if (!strcmp(kind, "DEPOSIT") && student_matches(string_field(item, "studentId"))) {
        request->command.kind = CMD_DEPOSIT;
        // Use the firmware's registered ID; the cloud keeps its original key casing.
        memcpy(request->command.student, STUDENT_ID, sizeof(STUDENT_ID));
    } else if (!strcmp(kind, "TEST_LED")) {
        request->command.kind = CMD_TEST_LED;
    } else if (!strcmp(kind, "TEST_TFT")) {
        request->command.kind = CMD_TEST_TFT;
    } else if (!strcmp(kind, "TEST_RFID")) {
        request->command.kind = CMD_TEST_RFID;
    } else if (!strcmp(kind, "TEST_SERVO") && area_clear) {
        request->command.kind = CMD_TEST_SERVO;
    } else if (!strcmp(kind, "RESET_SERVO") && area_clear) {
        request->command.kind = CMD_RECOVER_CLOSED;
    } else if (!strcmp(kind, "RECONCILE") && area_clear) {
        const char *interrupted = string_field(item, "interruptedCommandId");
        if (*interrupted && !cloud_command_id_valid(interrupted)) return false;
        request->command.kind = CMD_CLOUD_CLEAR_ERROR;
        snprintf(request->command.reason, sizeof(request->command.reason), "%s", interrupted);
    } else {
        return false;
    }
    request->command.authorized = true;
    request->command.locker = LOCKER_ID;
    memcpy(request->command.id, id, 37);
    request->deadline_ms = monotonic_now + (int64_t)expiry->valuedouble - wall_now;
    return true;
}
