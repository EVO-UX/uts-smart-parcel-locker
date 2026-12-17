#include "serial_commands.h"
#include "cJSON.h"
#include <string.h>
#include <stdio.h>
#include <ctype.h>
static const char *string(cJSON *o, const char *key) {
    cJSON *v = cJSON_GetObjectItemCaseSensitive(o, key);
    return cJSON_IsString(v) ? v->valuestring : NULL;
}
result_t transport_parse(const char *line, command_t *command) {
    memset(command, 0, sizeof(*command));
    while (*line == ' ' || *line == '\t')
        line++;
    if (*line != '{')
        return command_parse(line, command);
    if (strlen(line) > 255)
        return BAD_COMMAND;
    if (strstr(line, "\\u0000"))
        return BAD_COMMAND;
    const char *end = NULL;
    cJSON *root = cJSON_ParseWithOpts(line, &end, true);
    if (!root)
        return BAD_COMMAND;
    result_t result = BAD_COMMAND;
    const char *allowed[] = {"schema_version", "device_id", "command_id", "command",  "locker_id",
                             "student_id",     "reason",    "actor_type", "actor_id", "expires_at"};
    cJSON *field = NULL;
    cJSON_ArrayForEach(field, root) {
        if (!field->string)
            goto finish;
        bool known = false;
        for (unsigned i = 0; i < sizeof(allowed) / sizeof(*allowed); i++)
            if (!strcmp(field->string, allowed[i]))
                known = true;
        if (!known)
            goto finish;
        for (cJSON *prior = root->child; prior != field; prior = prior->next)
            if (!strcmp(prior->string, field->string))
                goto finish;
    }
    cJSON *schema = cJSON_GetObjectItemCaseSensitive(root, "schema_version"),
          *locker = cJSON_GetObjectItemCaseSensitive(root, "locker_id");
    const char *device = string(root, "device_id"), *id = string(root, "command_id"),
               *name = string(root, "command"), *reason = string(root, "reason"),
               *student = string(root, "student_id");
    const char *actor = string(root, "actor_type");
    cJSON *optional_actor = cJSON_GetObjectItemCaseSensitive(root, "actor_type");
    cJSON *optional_student = cJSON_GetObjectItemCaseSensitive(root, "student_id");
    cJSON *optional_reason = cJSON_GetObjectItemCaseSensitive(root, "reason");
    cJSON *optional_actor_id = cJSON_GetObjectItemCaseSensitive(root, "actor_id");
    if ((optional_actor && !cJSON_IsString(optional_actor)) ||
        (optional_student && !cJSON_IsString(optional_student)) ||
        (optional_reason && !cJSON_IsString(optional_reason) && !cJSON_IsNull(optional_reason)) ||
        (optional_actor_id && !cJSON_IsString(optional_actor_id)))
        goto finish;
    if (!cJSON_IsNumber(schema) || schema->valuedouble != 1 || !device ||
        strcmp(device, DEVICE_ID) || !id || !*id || !name || !cJSON_IsNumber(locker) ||
        locker->valuedouble != locker->valueint)
        goto finish;
    if (strlen(id) >= sizeof(command->id))
        goto finish;
    for (const unsigned char *q = (const unsigned char *)id; *q; q++)
        if (!isalnum(*q) && *q != '-' && *q != '_')
            goto finish;
    snprintf(command->id, sizeof(command->id), "%s", id);
    command->locker = locker->valueint;
    if (locker->valueint != LOCKER_ID) {
        result = LOCKER_NOT_SUPPORTED;
        goto finish;
    }
    if (actor && strcmp(actor, "admin")) {
        result = NOT_AUTHORIZED;
        goto finish;
    }
    cJSON *expires = cJSON_GetObjectItemCaseSensitive(root, "expires_at");
    if (expires && !cJSON_IsNull(expires))
        goto finish; // No reliable wall clock in Phase1.
    char text[256];
    int count = -1;
    if (!strcmp(name, "GET_STATUS"))
        count = snprintf(text, sizeof(text), "@%s STATUS", id);
    else if (!strcmp(name, "DEPOSIT") && student)
        count = snprintf(text, sizeof(text), "@%s DEPOSIT 1 %s", id, student);
    else if (!strcmp(name, "ADMIN_OPEN") && reason)
        count = snprintf(text, sizeof(text), "@%s OPEN 1 %s", id, reason);
    else if (!strcmp(name, "ADMIN_CLOSE"))
        count = snprintf(text, sizeof(text), "@%s CLOSE 1", id);
    else if (!strcmp(name, "RECONCILE"))
        count = snprintf(text, sizeof(text), "@%s RECONCILE 1", id);
    if (count < 0 || count >= (int)sizeof(text))
        goto finish;
    result = command_parse(text, command);
finish:
    cJSON_Delete(root);
    return result;
}
