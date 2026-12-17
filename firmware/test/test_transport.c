#include "services/serial_commands.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
static unsigned count;
#define CHECK(x)                                                                                   \
    do {                                                                                           \
        count++;                                                                                   \
        if (!(x)) {                                                                                \
            fprintf(stderr, "FAIL transport line%d: %s\n", __LINE__, #x);                          \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)
int main(void) {
    command_t q;
    CHECK(transport_parse("{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_"
                          "id\":\"dep1\",\"command\":\"DEPOSIT\",\"locker_id\":1,\"student_id\":"
                          "\"15Demo00001\",\"actor_type\":\"admin\"}",
                          &q) == OK);
    CHECK(q.kind == CMD_DEPOSIT && !strcmp(q.id, "dep1") && q.authorized);
    CHECK(transport_parse(
              "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"o1\","
              "\"command\":\"ADMIN_OPEN\",\"locker_id\":1,\"reason\":\"Maintenance inspection\"}",
              &q) == OK);
    CHECK(q.kind == CMD_OPEN && !strcmp(q.reason, "Maintenance inspection"));
    const char *bad[] = {
        "{}",
        "[]",
        "{invalid}",
        "{\"schema_version\":1} extra",
        "{\"schema_version\":1,\"device_id\":\"wrong\",\"command_id\":\"a\",\"command\":\"GET_"
        "STATUS\",\"locker_id\":1}",
        "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"x OPEN 1 "
        "reason\",\"command\":\"GET_STATUS\",\"locker_id\":1}",
        "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"a\","
        "\"command\":\"GET_STATUS\",\"locker_id\":1,\"locker_id\":2}",
        "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"a\","
        "\"command\":\"GET_STATUS\",\"locker_id\":1,\"unexpected\":true}",
        "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"a\","
        "\"command\":\"GET_STATUS\",\"locker_id\":1,\"expires_at\":1000}",
        "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"a\","
        "\"command\":\"ADMIN_OPEN\",\"locker_id\":1}"};
    for (unsigned i = 0; i < sizeof(bad) / sizeof(*bad); i++)
        CHECK(transport_parse(bad[i], &q) != OK);
    CHECK(transport_parse("{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_"
                          "id\":\"a\",\"command\":\"GET_STATUS\",\"locker_id\":2}",
                          &q) == LOCKER_NOT_SUPPORTED);
    CHECK(transport_parse(
              "{\"schema_version\":1,\"device_id\":\"uts-locker-esp32-01\",\"command_id\":\"a\","
              "\"command\":\"ADMIN_CLOSE\",\"locker_id\":1,\"actor_type\":\"student\"}",
              &q) == NOT_AUTHORIZED);
    char random[257];
    unsigned seed = 17;
    for (unsigned trial = 0; trial < 5000; trial++) {
        unsigned length = trial % 256;
        for (unsigned i = 0; i < length; i++) {
            seed = seed * 1664525u + 1013904223u;
            random[i] = (char)(32 + (seed % 95));
        }
        random[length] = 0;
        result_t result = transport_parse(random, &q);
        CHECK(result != OK);
    }
    printf("PASS: %u transport checks, including5000 deterministic malformed-input trials.\n",
           count);
    return 0;
}
