#include "command_parser.h"
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <ctype.h>
static bool number(const char *s, int *v) {
    if (!*s)
        return false;
    int n = 0;
    while (*s) {
        if (!isdigit((unsigned char)*s) || n > 9999)
            return false;
        n = n * 10 + (*s++ - '0');
    }
    *v = n;
    return true;
}
result_t command_parse(const char *line, command_t *out) {
    memset(out, 0, sizeof(*out));
    out->authorized = true;
    if (strlen(line) > 255)
        return BAD_COMMAND;
    for (const unsigned char *q = (const unsigned char *)line; *q; q++)
        if (*q < 32 && *q != '\t')
            return BAD_COMMAND;
    char buf[256];
    snprintf(buf, sizeof(buf), "%s", line);
    char *words[32];
    unsigned n = 0;
    char *p = buf;
    while (*p) {
        while (*p && isspace((unsigned char)*p))
            p++;
        if (!*p)
            break;
        if (n == 32)
            return BAD_COMMAND;
        words[n++] = p;
        while (*p && !isspace((unsigned char)*p))
            p++;
        if (*p)
            *p++ = 0;
    }
    if (!n)
        return BAD_COMMAND;
    if (words[0][0] == '@') {
        if (strlen(words[0] + 1) == 0 || strlen(words[0] + 1) >= sizeof(out->id))
            return BAD_COMMAND;
        for (char *q = words[0] + 1; *q; q++)
            if (!isalnum((unsigned char)*q) && *q != '-' && *q != '_')
                return BAD_COMMAND;
        snprintf(out->id, sizeof(out->id), "%s", words[0] + 1);
        for (unsigned i = 1; i < n; i++)
            words[i - 1] = words[i];
        if (!--n)
            return BAD_COMMAND;
    }
    static const struct {
        const char *name;
        command_kind_t kind;
    } simple[] = {{"HELP", CMD_HELP},
                  {"STATUS", CMD_STATUS},
                  {"INFO", CMD_INFO},
                  {"VERSION", CMD_VERSION},
                  {"LIST_STUDENTS", CMD_LIST_STUDENTS},
                  {"SCAN_UID", CMD_SCAN_UID},
                  {"DISTANCE", CMD_DISTANCE},
                  {"LOGS", CMD_LOGS},
                  {"TEST_RFID", CMD_TEST_RFID},
                  {"TEST_LED", CMD_TEST_LED},
                  {"TEST_TFT", CMD_TEST_TFT},
                  {"TEST_ULTRASONIC", CMD_TEST_ULTRASONIC},
                  {"TEST_ALL", CMD_TEST_ALL},
                  {"STOP", CMD_STOP}};
    for (unsigned i = 0; i < sizeof(simple) / sizeof(*simple); i++)
        if (!strcmp(words[0], simple[i].name)) {
            if (n != 1)
                return BAD_COMMAND;
            out->kind = simple[i].kind;
            return OK;
        }
    if (!strcmp(words[0], "MONITOR_DISTANCE")) {
        if (n != 2)
            return BAD_COMMAND;
        if (!strcmp(words[1], "ON"))
            out->kind = CMD_MONITOR_ON;
        else if (!strcmp(words[1], "OFF"))
            out->kind = CMD_MONITOR_OFF;
        else
            return BAD_COMMAND;
        return OK;
    }
    if (!strcmp(words[0], "RESET_DEMO")) {
        if (n != 2 || strcmp(words[1], "CONFIRM"))
            return CONFIRM_REQUIRED;
        out->kind = CMD_RESET_DEMO;
        return OK;
    }
    if (n < 2 || !number(words[1], &out->locker))
        return BAD_COMMAND;
    if (!strcmp(words[0], "DEPOSIT")) {
        if (n != 3 || strlen(words[2]) >= sizeof(out->student))
            return BAD_COMMAND;
        out->kind = CMD_DEPOSIT;
        snprintf(out->student, sizeof(out->student), "%s", words[2]);
    } else if (!strcmp(words[0], "OPEN")) {
        if (n < 3)
            return REASON_REQUIRED;
        out->kind = CMD_OPEN;
        size_t used = 0;
        for (unsigned i = 2; i < n; i++) {
            size_t len = strlen(words[i]);
            if (used + len + (i > 2 ? 1 : 0) >= sizeof(out->reason))
                return BAD_COMMAND;
            if (i > 2)
                out->reason[used++] = ' ';
            memcpy(out->reason + used, words[i], len + 1);
            used += len;
        }
    } else if (!strcmp(words[0], "CLOSE")) {
        if (n != 2)
            return BAD_COMMAND;
        out->kind = CMD_CLOSE;
    } else if (!strcmp(words[0], "RECOVER")) {
        if (n == 2)
            out->kind = CMD_RECOVER_STATUS;
        else if (n == 4 && !strcmp(words[2], "CLOSED") && !strcmp(words[3], "CONFIRM"))
            out->kind = CMD_RECOVER_CLOSED;
        else
            return CONFIRM_REQUIRED;
    } else if (!strcmp(words[0], "RECONCILE")) {
        if (n == 2)
            out->kind = CMD_RECONCILE_STATUS;
        else if (n == 4 && !strcmp(words[2], "VACANT") && !strcmp(words[3], "CONFIRM"))
            out->kind = CMD_RECONCILE_VACANT;
        else if (n == 5 && !strcmp(words[2], "OCCUPIED") && !strcmp(words[4], "CONFIRM") &&
                 strlen(words[3]) < sizeof(out->student)) {
            out->kind = CMD_RECONCILE_OCCUPIED;
            snprintf(out->student, sizeof(out->student), "%s", words[3]);
        } else
            return BAD_COMMAND;
    } else if (!strcmp(words[0], "TEST_SERVO")) {
        if (n != 3 || strcmp(words[2], "CONFIRM"))
            return CONFIRM_REQUIRED;
        out->kind = CMD_TEST_SERVO;
    } else if (!strcmp(words[0], "SERVO_CONFIG")) {
        if (n != 5 || strcmp(words[4], "CONFIRM"))
            return CONFIRM_REQUIRED;
        if (!number(words[2], &out->pulse_a) || !number(words[3], &out->pulse_b))
            return BAD_COMMAND;
        out->kind = CMD_SERVO_CONFIG;
    } else if (!strcmp(words[0], "SERVO_ENDPOINT")) {
        if (n != 4 || strcmp(words[3], "CONFIRM"))
            return CONFIRM_REQUIRED;
        if (strcmp(words[2], "OPEN") && strcmp(words[2], "CLOSED"))
            return BAD_COMMAND;
        out->kind = CMD_SERVO_ENDPOINT;
        out->open_endpoint = !strcmp(words[2], "OPEN");
    } else if (!strcmp(words[0], "SERVO_REFERENCE") || !strcmp(words[0], "RECOVERY_CLOSE")) {
        if (n != 4 || strcmp(words[3], "CONFIRM"))
            return CONFIRM_REQUIRED;
        if (!number(words[2], &out->pulse_a))
            return BAD_COMMAND;
        out->kind = !strcmp(words[0], "RECOVERY_CLOSE") ? CMD_RECOVERY_CLOSE : CMD_SERVO_REFERENCE;
    } else if (!strcmp(words[0], "SERVO_PULSE") || !strcmp(words[0], "SERVO_TUNE")) {
        if (n != 4 || strcmp(words[3], "CONFIRM"))
            return CONFIRM_REQUIRED;
        if (!number(words[2], &out->pulse_a))
            return BAD_COMMAND;
        out->kind = !strcmp(words[0], "SERVO_TUNE") ? CMD_SERVO_TUNE : CMD_SERVO_PULSE;
    } else
        return BAD_COMMAND;
    return OK;
}
