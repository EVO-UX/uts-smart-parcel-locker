#include "services/cloud_command.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    cJSON *item = cJSON_Parse("{\"id\":\"7bce1385-a5da-4e15-9273-aa8db22f5812\","
        "\"deviceId\":\"uts-locker-esp32-01\",\"lockerId\":1,\"status\":\"PENDING\","
        "\"expiresAt\":1790000020000,\"type\":\"ADMIN_OPEN\",\"reason\":\"Inspect door\"}");
    cloud_request_t request;
    const int64_t now = 1790000000000LL;
    assert(item && cloud_command_parse(item, now, 100, &request));
    assert(request.command.kind == CMD_OPEN && request.command.authorized &&
           request.deadline_ms == 20100 && !strcmp(request.command.reason, "Inspect door"));
    assert(!cloud_command_parse(item, now + 20000, 100, &request)); // Expired at equality.
    assert(!cloud_command_parse(item, now - 10001, 100, &request)); // Too far in the future.
    cJSON_SetNumberValue(cJSON_GetObjectItem(item, "lockerId"), 2);
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetNumberValue(cJSON_GetObjectItem(item, "lockerId"), 1);
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "deviceId"), "different");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "deviceId"), DEVICE_ID);
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "status"), "IN_PROGRESS");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "status"), "PENDING");
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "reason"), "Inspect\nDoor");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "reason"), "   ");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "type"), "DEPOSIT");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_AddStringToObject(item, "studentId", "UNKNOWN");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "studentId"), "15Demo00001");
    assert(cloud_command_parse(item, now, 100, &request));
    assert(request.command.kind == CMD_DEPOSIT && !strcmp(request.command.student, STUDENT_ID));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "type"), "ADMIN_CLOSE");
    assert(cloud_command_parse(item, now, 100, &request));
    assert(request.command.kind == CMD_CLOSE && !*request.command.reason);
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "type"), "RESET_SERVO");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_AddBoolToObject(item, "areaClear", true);
    assert(cloud_command_parse(item, now, 100, &request));
    assert(request.command.kind == CMD_RECOVER_CLOSED);
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "type"), "TEST_RFID");
    assert(cloud_command_parse(item, now, 100, &request));
    assert(request.command.kind == CMD_TEST_RFID);
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "type"), "RECONCILE");
    assert(cloud_command_parse(item, now, 100, &request));
    assert(request.command.kind == CMD_CLOUD_CLEAR_ERROR);
    cJSON_AddStringToObject(item, "interruptedCommandId", "invalid");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_SetValuestring(cJSON_GetObjectItem(item, "id"), "illegal\n");
    assert(!cloud_command_parse(item, now, 100, &request));
    cJSON_Delete(item);
    puts("PASS: cloud command bounds, identity, deadline, reason and single-student deposit gating.");
    return 0;
}
