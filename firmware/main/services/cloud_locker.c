#include "cloud_locker.h"
#include "hardware/hardware.h"
#include "cJSON.h"
// The ESP32-C6 ROM headers reachable through TLS expose unprefixed OK/BUSY.
#define OK ESP_ROM_RESULT_OK
#define BUSY ESP_ROM_RESULT_BUSY
#include "esp_crt_bundle.h"
#include "esp_event.h"
#include "esp_http_client.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "nvs.h"
#undef BUSY
#undef OK
#include <ctype.h>
#include <limits.h>
#include <math.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>

#define CLOUD_NAMESPACE "locker_cloud"
#define BODY_LIMIT 12288
#define TOKEN_LIMIT 3072
// ESP HTTP Client cannot split a single header field across transmit buffers.
// Fit a maximum-length Firebase Bearer token, URI and the remaining headers.
#define CLOUD_HTTP_TX_LIMIT (TOKEN_LIMIT + 1024)
enum { JOURNAL_EMPTY, JOURNAL_PREPARED, JOURNAL_RUNNING, JOURNAL_COMPLETE };
// Values 0 and 1 retain the layout and meanings of the 2.0.17 journal.
enum { REMOTE_OPEN, REMOTE_CLOSE, REMOTE_DEPOSIT, REMOTE_COLLECTION,
       REMOTE_LED, REMOTE_TFT, REMOTE_SERVO_TEST, REMOTE_SERVO_RESET, REMOTE_RFID,
       REMOTE_LOCAL_PICKUP, REMOTE_CLEAR_ERROR };

typedef struct {
    char ssid[33], wifi_password[65], email[101], password[97], api_key[81];
} cloud_config_t;
typedef struct {
    uint64_t sequence;
    uint64_t event_sequence;
    char id[37];
    uint8_t phase;
    uint8_t action;
    float distance;
} journal_t;
typedef struct {
    char request[37];
    char student[17];
    char parcel[81];
} collection_record_t;
typedef struct {
    char permit[37];
    collection_record_t owner;
    float completed_distance;
} pickup_t;
typedef struct {
    char id[48];
    result_t result;
} cloud_result_t;
typedef struct {
    char *body;
    size_t length;
    bool truncated;
} response_t;

static cloud_config_t config;
static journal_t journal;
static collection_record_t collection_record;
static pickup_t pickup;
static SemaphoreHandle_t pickup_lock;
static atomic_bool armed, got_ip, time_valid;
static atomic_bool token_current;
static QueueHandle_t views, requests, results, cards;
static const char *servo_fault;
static TaskHandle_t cloud_task;
static bool rfid_test_active;
static bool rfid_test_started;
static unsigned rfid_test_scans;
static bool rfid_test_last_verified;
static char diagnostic_finished[48];
static nvs_handle_t store;
static char *response_body;
static char id_token[TOKEN_LIMIT], refresh_token[TOKEN_LIMIT];
static int64_t auth_until;
static const char *const keys[] = {"ssid", "wifi", "email", "password", "apikey"};
static const size_t limits[] = {32, 64, 100, 96, 80};

static int64_t monotonic_ms(void) { return esp_timer_get_time() / 1000; }

static int hex_digit(char value) {
    if (value >= '0' && value <= '9') return value - '0';
    if (value >= 'a' && value <= 'f') return value - 'a' + 10;
    if (value >= 'A' && value <= 'F') return value - 'A' + 10;
    return -1;
}

bool cloud_store_field(const char *key, const char *hex) {
    if (cloud_enabled()) return false;
    size_t index = 0;
    while (index < sizeof(keys) / sizeof(*keys) && strcmp(key, keys[index])) index++;
    if (index == sizeof(keys) / sizeof(*keys)) return false;
    size_t length = strlen(hex);
    if (length == 0 || length % 2 || length / 2 > limits[index]) return false;
    char value[121] = {0};
    for (size_t i = 0; i < length / 2; ++i) {
        int high = hex_digit(hex[2 * i]), low = hex_digit(hex[2 * i + 1]);
        if (high < 0 || low < 0 || high * 16 + low < 32 || high * 16 + low == 127) return false;
        value[i] = (char)(high * 16 + low);
        if (index == 4 && !isalnum((unsigned char)value[i]) && value[i] != '-' && value[i] != '_')
            return false;
    }
    nvs_handle_t handle;
    if (nvs_open(CLOUD_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return false;
    bool ok = nvs_set_str(handle, key, value) == ESP_OK && nvs_commit(handle) == ESP_OK;
    nvs_close(handle);
    return ok;
}

static bool load_config(nvs_handle_t handle, cloud_config_t *output) {
    char *destinations[] = {output->ssid, output->wifi_password, output->email,
                           output->password, output->api_key};
    for (size_t i = 0; i < sizeof(keys) / sizeof(*keys); ++i) {
        size_t length = limits[i] + 1;
        if (nvs_get_str(handle, keys[i], destinations[i], &length) != ESP_OK || length <= 1)
            return false;
    }
    return strchr(output->email, '@') && strlen(output->wifi_password) >= 8;
}

bool cloud_arm(void) {
    if (cloud_enabled()) return false;
    nvs_handle_t handle;
    if (nvs_open(CLOUD_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return false;
    cloud_config_t candidate;
    bool ok = load_config(handle, &candidate);
    size_t size = sizeof(journal_t);
    journal_t existing = {0};
    esp_err_t found = nvs_get_blob(handle, "journal", &existing, &size);
    if (ok && found == ESP_ERR_NVS_NOT_FOUND)
        ok = nvs_set_blob(handle, "journal", &existing, sizeof(existing)) == ESP_OK;
    else if (found != ESP_OK || size != sizeof(existing))
        ok = false;
    if (ok) ok = nvs_set_u8(handle, "enabled", 1) == ESP_OK && nvs_commit(handle) == ESP_OK;
    nvs_close(handle);
    return ok;
}

bool cloud_disarm(void) {
    nvs_handle_t handle;
    if (nvs_open(CLOUD_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return false;
    bool ok = nvs_set_u8(handle, "enabled", 0) == ESP_OK && nvs_commit(handle) == ESP_OK;
    nvs_close(handle);
    // A restart is required. Never switch authorization sources during an operation.
    return ok;
}

static bool save_journal(journal_t next) {
    if (nvs_set_blob(store, "journal", &next, sizeof(next)) != ESP_OK || nvs_commit(store) != ESP_OK)
        return false;
    journal = next;
    return true;
}

static esp_err_t receive_http(esp_http_client_event_t *event) {
    if (event->event_id != HTTP_EVENT_ON_DATA) return ESP_OK;
    response_t *response = event->user_data;
    size_t length = event->data_len;
    if (length >= BODY_LIMIT - response->length) {
        response->truncated = true;
        return ESP_FAIL;
    }
    memcpy(response->body + response->length, event->data, length);
    response->length += length;
    response->body[response->length] = 0;
    return ESP_OK;
}

static int https(const char *url, const char *body, const char *content_type, bool authorized) {
    if (!atomic_load(&got_ip) || !atomic_load(&time_valid)) return 0;
    response_t response = {.body = response_body};
    response.body[0] = 0;
    esp_http_client_config_t settings = {
        .url = url, .method = body ? HTTP_METHOD_POST : HTTP_METHOD_GET, .timeout_ms = 8000,
        .buffer_size_tx = CLOUD_HTTP_TX_LIMIT,
        .crt_bundle_attach = esp_crt_bundle_attach, .disable_auto_redirect = true,
        .event_handler = receive_http, .user_data = &response,
    };
    esp_http_client_handle_t http = esp_http_client_init(&settings);
    if (!http) return 0;
    char *authorization = NULL;
    bool configured = true;
    if (authorized) {
        configured = asprintf(&authorization, "Bearer %s", id_token) >= 0;
        if (configured)
            configured = esp_http_client_set_header(http, "Authorization", authorization) == ESP_OK;
    }
    if (configured && body)
        configured = esp_http_client_set_header(http, "Content-Type", content_type) == ESP_OK &&
                     esp_http_client_set_post_field(http, body, strlen(body)) == ESP_OK;
    esp_err_t result = configured ? esp_http_client_perform(http) : ESP_FAIL;
    int status = result == ESP_OK && !response.truncated
                     ? esp_http_client_get_status_code(http) : 0;
    esp_http_client_cleanup(http);
    free(authorization);
    if (authorized && status != 200) {
        // The URL is the fixed device API. Never log auth requests, tokens or payloads.
        printf("CLOUD %s: status=%d transport=%s\n", url + sizeof(CLOUD_HOST) - 1,
               status, esp_err_to_name(result));
    }
    if (authorized && status == 401) {
        auth_until = 0;
        atomic_store(&token_current, false);
    }
    return status;
}

static bool copy_token(const cJSON *root, const char *key, char target[TOKEN_LIMIT]) {
    const cJSON *item = cJSON_GetObjectItemCaseSensitive(root, key);
    if (!cJSON_IsString(item) || !*item->valuestring || strlen(item->valuestring) >= TOKEN_LIMIT)
        return false;
    for (const unsigned char *p = (const unsigned char *)item->valuestring; *p; ++p)
        if (!isalnum(*p) && *p != '.' && *p != '-' && *p != '_') return false;
    strcpy(target, item->valuestring);
    return true;
}

static bool authenticate(void) {
    if (monotonic_ms() < auth_until) return true;
    atomic_store(&token_current, false);
    char url[184];
    bool refreshed = *refresh_token != 0;
    int status;
    if (refreshed) {
        snprintf(url, sizeof(url), "https://securetoken.googleapis.com/v1/token?key=%s", config.api_key);
        char *body = NULL;
        if (asprintf(&body, "grant_type=refresh_token&refresh_token=%s", refresh_token) < 0) return false;
        status = https(url, body, "application/x-www-form-urlencoded", false);
        free(body);
        if (status == 400 || status == 401) refresh_token[0] = 0;
    } else {
        snprintf(url, sizeof(url), "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=%s",
                 config.api_key);
        cJSON *login = cJSON_CreateObject();
        if (!login || !cJSON_AddStringToObject(login, "email", config.email) ||
            !cJSON_AddStringToObject(login, "password", config.password) ||
            !cJSON_AddBoolToObject(login, "returnSecureToken", true)) {
            cJSON_Delete(login);
            return false;
        }
        char *body = cJSON_PrintUnformatted(login);
        cJSON_Delete(login);
        if (!body) return false;
        status = https(url, body, "application/json", false);
        free(body);
    }
    if (status != 200) return false;
    cJSON *body = cJSON_Parse(response_body);
    const cJSON *expiration = cJSON_GetObjectItemCaseSensitive(body, refreshed ? "expires_in" : "expiresIn");
    char *end = NULL;
    long seconds = cJSON_IsString(expiration) ? strtol(expiration->valuestring, &end, 10) : 0;
    bool ok = end && !*end && seconds >= 120 && seconds <= 7200 &&
              copy_token(body, refreshed ? "id_token" : "idToken", id_token) &&
              copy_token(body, refreshed ? "refresh_token" : "refreshToken", refresh_token);
    cJSON_Delete(body);
    if (ok) {
        auth_until = monotonic_ms() + (seconds - 90) * 1000;
        atomic_store(&token_current, true);
    }
    return ok;
}

static int post(const char *url, cJSON *object) {
    if (!object) return 0;
    char *body = cJSON_PrintUnformatted(object);
    cJSON_Delete(object);
    if (!body) return 0;
    int status = https(url, body, "application/json", true);
    free(body);
    return status;
}

static int acknowledge(const char *id, const char *status, const char *error) {
    cJSON *object = cJSON_CreateObject();
    if (!object || !cJSON_AddStringToObject(object, "commandId", id) ||
        !cJSON_AddStringToObject(object, "status", status) ||
        (error && !cJSON_AddStringToObject(object, "error", error))) {
        cJSON_Delete(object);
        return 0;
    }
    return post(CLOUD_HOST "/api/device/acknowledge", object);
}

static const char *operation_name(state_t state) {
    switch (state) {
    case IDLE: return "IDLE";
    case ADMIN_OVERRIDE_OPENING: return "ADMIN_OPENING";
    case ADMIN_OVERRIDE_ACTIVE: return "ADMIN_OPEN";
    case ADMIN_OVERRIDE_CLOSING: return "ADMIN_CLOSING";
    case DEPOSIT_OPENING: return "DEPOSIT_OPENING";
    case DEPOSIT_WAITING:
    case DEPOSIT_CONFIRMING: return "DEPOSIT_WAITING";
    case DEPOSIT_CLOSING: return "DEPOSIT_CLOSING";
    case COLLECTION_OPENING: return "COLLECTION_OPENING";
    case COLLECTION_WAITING:
    case COLLECTION_CONFIRMING: return "COLLECTION_WAITING";
    case COLLECTION_CLOSING: return "COLLECTION_CLOSING";
    case COLLECTION_COMPLETED:
    case DEPOSIT_COMPLETED: return "IDLE";
    case TEST_OPENING: return "ADMIN_OPENING";
    case TEST_WAITING: return "ADMIN_OPEN";
    case TEST_CLOSING: return "ADMIN_CLOSING";
    case ACCESS_DENIED:
    case NO_PARCEL:
    case CARD_RETRY: return "IDLE";
    case SYSTEM_ERROR: return "ERROR";
    default: return "RECOVERY_REQUIRED";
    }
}

static bool valid_distance(const sensor_t *sensor) {
    return sensor->valid && isfinite(sensor->filtered_cm) && sensor->filtered_cm > 0 &&
           sensor->filtered_cm <= 500;
}

static cJSON *telemetry(cloud_view_t view, uint64_t sequence) {
    const char *operation = operation_name(view.state);
    bool valid = valid_distance(&view.sensor);
    bool recovery = view.uncertain || (!view.vacant && !view.occupied) || !view.ready ||
                    view.state == RECOVERY_REQUIRED || view.state == SYSTEM_ERROR;
    cJSON *object = cJSON_CreateObject();
    if (!object || !cJSON_AddNumberToObject(object, "sequence", (double)sequence) ||
        !(valid ? cJSON_AddNumberToObject(object, "distanceCm", view.sensor.filtered_cm)
                : cJSON_AddNullToObject(object, "distanceCm")) ||
        !cJSON_AddBoolToObject(object, "distanceValid", valid) ||
        !cJSON_AddStringToObject(object, "door", door_name(view.door)) ||
        !cJSON_AddStringToObject(object, "operation", operation) ||
        !(view.door == DOOR_UNKNOWN ? cJSON_AddNullToObject(object, "servoTargetAngle")
                : cJSON_AddNumberToObject(object, "servoTargetAngle",
                    view.door == OPENING || view.door == OPEN_COMMANDED ? 100 : 0)) ||
        !cJSON_AddNumberToObject(object, "confirmationElapsedMs", view.confirmation_elapsed_ms) ||
        !cJSON_AddBoolToObject(object, "recoveryRequired", recovery) ||
        !cJSON_AddStringToObject(object, "firmwareVersion", FW_VERSION) ||
        !cJSON_AddStringToObject(object, "boardModel", "ESP32-C6") ||
        !cJSON_AddBoolToObject(object, "manualControlOnly", true) ||
        !cJSON_AddBoolToObject(object, "cloudRfidCollection", true) ||
        !cJSON_AddBoolToObject(object, "hardwareDiagnostics", true) ||
        !cJSON_AddBoolToObject(object, "readerOnline", view.reader_online) ||
        !cJSON_AddBoolToObject(object, "recoveryAvailable", view.recovery_available) ||
        !cJSON_AddBoolToObject(object, "rfidTestActive", view.rfid_test_active) ||
        (view.rfid_test_started &&
         !cJSON_AddNumberToObject(object, "rfidTestScans", view.rfid_test_scans)) ||
        (view.rfid_test_scans &&
         !cJSON_AddBoolToObject(object, "rfidTestLastVerified", view.rfid_test_last_verified)) ||
        !cJSON_AddBoolToObject(object, "servoMoving", view.servo_moving) ||
        !cJSON_AddBoolToObject(object, "servoCalibrated", view.servo_calibrated) ||
        !(view.servo_fault ? cJSON_AddStringToObject(object, "servoFault", view.servo_fault)
                          : cJSON_AddNullToObject(object, "servoFault")) ||
        !cJSON_AddStringToObject(object, "depositStudentId", STUDENT_ID) ||
        (view.error != OK && !cJSON_AddStringToObject(object, "error", result_name(view.error)))) {
        cJSON_Delete(object);
        return NULL;
    }
    return object;
}

static bool publish_status(cloud_view_t view) {
    journal_t next = journal;
    next.sequence++;
    cJSON *object = telemetry(view, next.sequence);
    if (!object || !save_journal(next)) {
        cJSON_Delete(object);
        return false;
    }
    return post(CLOUD_HOST "/api/device/telemetry", object) == 200;
}

static bool clear_journal(void) {
    journal_t next = {.sequence = journal.sequence};
    return save_journal(next);
}

static const char *string_field(const cJSON *object, const char *key);
static bool valid_parcel_id(const char *id);
static bool save_pickup(pickup_t next) {
    if (nvs_set_blob(store, "pickup", &next, sizeof(next)) != ESP_OK ||
        nvs_commit(store) != ESP_OK) return false;
    pickup = next;
    return true;
}
static pickup_t pickup_snapshot(void) {
    xSemaphoreTake(pickup_lock, portMAX_DELAY);
    pickup_t result = pickup;
    xSemaphoreGive(pickup_lock);
    return result;
}
bool cloud_offline_pickup_ready(void) {
    if (!pickup_lock) return false;
    pickup_t saved = pickup_snapshot();
    return *saved.permit && !*saved.owner.request;
}
static bool store_deposit_permit(const char *expected_id) {
    cJSON *reply = cJSON_Parse(response_body);
    const cJSON *grant = cJSON_GetObjectItemCaseSensitive(reply, "pickupPermit");
    if (!grant) {
        cJSON_Delete(reply);
        return true;
    }
    const char *permit = string_field(grant, "permitId");
    const char *student = string_field(grant, "studentId");
    const char *parcel = string_field(grant, "parcelId");
    pickup_t next = {0};
    bool valid = cloud_command_id_valid(permit) && (!expected_id || !strcmp(permit, expected_id)) &&
                 student_matches(student) && valid_parcel_id(parcel);
    if (valid) {
        snprintf(next.permit, sizeof(next.permit), "%s", permit);
        snprintf(next.owner.student, sizeof(next.owner.student), "%s", student);
        snprintf(next.owner.parcel, sizeof(next.owner.parcel), "%s", parcel);
    }
    cJSON_Delete(reply);
    if (!valid) return false;
    xSemaphoreTake(pickup_lock, portMAX_DELAY);
    bool saved = !strcmp(pickup.permit, next.permit) || save_pickup(next);
    xSemaphoreGive(pickup_lock);
    return saved;
}
static bool send_completion(void) {
    bool deposit = journal.action == REMOTE_DEPOSIT;
    bool offline = journal.action == REMOTE_LOCAL_PICKUP;
    bool collected = journal.action == REMOTE_COLLECTION || offline;
    bool diagnostic = journal.action >= REMOTE_LED && journal.action <= REMOTE_RFID;
    pickup_t grant = pickup_snapshot();
    collection_record_t owner = offline ? grant.owner : collection_record;
    cloud_view_t finished = {
        .state = IDLE, .door = CLOSED_COMMANDED, .error = OK,
        .sensor = {.valid = true, .filtered_cm = journal.distance}, .ready = true,
        .vacant = journal.distance > PARCEL_DISTANCE_THRESHOLD_CM,
        .occupied = journal.distance <= PARCEL_DISTANCE_THRESHOLD_CM, .servo_calibrated = true,
    };
    cJSON *object = telemetry(finished, journal.event_sequence);
    const char *event = journal.action == REMOTE_CLEAR_ERROR ? "RECONCILED" :
                        deposit ? "DEPOSIT_COMPLETED" : collected ? "COLLECTION_COMPLETED" :
                        diagnostic ? "DIAGNOSTIC_COMPLETED" : "MANUAL_COMPLETED";
    if (!object || !cJSON_AddStringToObject(object, "type", event) ||
        !cJSON_AddStringToObject(object, "eventId", journal.id) ||
        !(collected
            ? (!strcmp(owner.request, journal.id) &&
               cJSON_AddStringToObject(object, "collectionRequestId", journal.id) &&
               cJSON_AddStringToObject(object, "parcelId", owner.parcel) &&
               cJSON_AddStringToObject(object, "studentId", owner.student))
            : cJSON_AddStringToObject(object, "commandId", journal.id) != NULL) ||
        !cJSON_AddNumberToObject(object, "confirmationMs",
                               deposit || collected ? PARCEL_CONFIRMATION_MS : 0) ||
        (deposit && !cJSON_AddBoolToObject(object, "offlinePickup", true)) ||
        (offline && !cJSON_AddStringToObject(object, "pickupPermitId", grant.permit))) {
        cJSON_Delete(object);
        return false;
    }
    if (post(CLOUD_HOST "/api/device/events", object) != 200) return false;
    if (deposit && !store_deposit_permit(journal.id)) return false;
    if (!clear_journal()) return false;
    if (offline) {
        xSemaphoreTake(pickup_lock, portMAX_DELAY);
        save_pickup((pickup_t){0});
        xSemaphoreGive(pickup_lock);
    }
    return true;
}

static const char *string_field(const cJSON *object, const char *key) {
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(object, key);
    return cJSON_IsString(value) ? value->valuestring : "";
}

static int64_t epoch_ms(void) {
    struct timeval time_now;
    gettimeofday(&time_now, NULL);
    return (int64_t)time_now.tv_sec * 1000 + time_now.tv_usec / 1000;
}

static bool read_cloud_state(bool require_empty) {
    if (https(CLOUD_HOST "/api/device/state", NULL, NULL, true) != 200) return false;
    cJSON *object = cJSON_Parse(response_body);
    const cJSON *locker = cJSON_GetObjectItemCaseSensitive(object, "locker");
    const cJSON *parcel = cJSON_GetObjectItemCaseSensitive(object, "parcel");
    const cJSON *reservation = cJSON_GetObjectItemCaseSensitive(locker, "collectionRequestId");
    const cJSON *sequence = cJSON_GetObjectItemCaseSensitive(object, "lastSequence");
    bool valid = cJSON_IsObject(locker) && cJSON_IsNumber(sequence) &&
                 sequence->valuedouble >= 0 && sequence->valuedouble <= (double)journal.sequence &&
                 floor(sequence->valuedouble) == sequence->valuedouble;
    bool empty = !strcmp(string_field(locker, "occupancy"), "VACANT") && cJSON_IsNull(parcel) &&
                 (!reservation || cJSON_IsNull(reservation));
    cJSON_Delete(object);
    return valid && (!require_empty || empty);
}
static void generate_request_id(char id[37]) {
    unsigned char bytes[16];
    esp_fill_random(bytes, sizeof(bytes));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    snprintf(id, 37, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
             bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
             bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]);
}
bool cloud_claim_offline_pickup(char request[37]) {
    if (!pickup_lock) return false;
    xSemaphoreTake(pickup_lock, portMAX_DELAY);
    bool accepted = false;
    if (*pickup.permit && !*pickup.owner.request) {
        pickup_t next = pickup;
        generate_request_id(next.owner.request);
        accepted = save_pickup(next);
        if (accepted) memcpy(request, next.owner.request, sizeof(next.owner.request));
    }
    xSemaphoreGive(pickup_lock);
    return accepted;
}
static bool valid_parcel_id(const char *id) {
    if (!*id || strlen(id) > 80) return false;
    for (const unsigned char *p = (const unsigned char *)id; *p; ++p)
        if (!isalnum(*p) && *p != '_' && *p != '-') return false;
    return true;
}
static bool reserve_collection(int64_t deadline) {
    if (monotonic_ms() >= deadline || https(CLOUD_HOST "/api/device/state", NULL, NULL, true) != 200)
        return false;
    cJSON *state = cJSON_Parse(response_body);
    const cJSON *locker = cJSON_GetObjectItemCaseSensitive(state, "locker");
    const cJSON *parcel = cJSON_GetObjectItemCaseSensitive(state, "parcel");
    const char *student = string_field(parcel, "studentId");
    const char *id = string_field(parcel, "id");
    collection_record_t candidate = {0};
    bool valid = !strcmp(string_field(locker, "occupancy"), "OCCUPIED") &&
                 !strcmp(string_field(locker, "parcelId"), id) &&
                 !strcmp(string_field(parcel, "status"), "AWAITING_COLLECTION") &&
                 cJSON_IsNull(cJSON_GetObjectItemCaseSensitive(state, "activeCommand")) &&
                 !*string_field(locker, "collectionRequestId") &&
                 student_matches(student) && valid_parcel_id(id);
    if (valid) {
        snprintf(candidate.student, sizeof(candidate.student), "%s", student);
        snprintf(candidate.parcel, sizeof(candidate.parcel), "%s", id);
    }
    cJSON_Delete(state);
    if (!valid || monotonic_ms() >= deadline) return false;
    generate_request_id(candidate.request);
    journal_t next = journal;
    next.action = REMOTE_COLLECTION;
    next.phase = JOURNAL_PREPARED;
    memcpy(next.id, candidate.request, sizeof(next.id));
    if (nvs_set_blob(store, "rfid_owner", &candidate, sizeof(candidate)) != ESP_OK ||
        !save_journal(next)) return false;
    collection_record = candidate;
    cJSON *body = cJSON_CreateObject();
    if (!body || !cJSON_AddStringToObject(body, "requestId", candidate.request) ||
        !cJSON_AddStringToObject(body, "studentId", candidate.student) ||
        !cJSON_AddStringToObject(body, "parcelId", candidate.parcel) ||
        !cJSON_AddStringToObject(body, "cardUid", STUDENT_UID)) {
        cJSON_Delete(body);
        clear_journal();
        return false;
    }
    cJSON *retry = cJSON_Duplicate(body, true);
    int status = post(CLOUD_HOST "/api/device/collection-start", body);
    bool first_reply_uncertain = status == 0 || status >= 500;
    if (first_reply_uncertain && monotonic_ms() + 3000 < deadline && retry) {
        // A lost response can hide a successful reservation. Retry its exact UUID and owner.
        status = post(CLOUD_HOST "/api/device/collection-start", retry);
        retry = NULL;
    }
    cJSON_Delete(retry);
    if (status == 400 || status == 401 || status == 403 || status == 404 || status == 409) {
        if (!first_reply_uncertain) clear_journal();
        return false;
    }
    if (status != 200) return false; // A lost reply may hide an accepted reservation.
    cJSON *reply = cJSON_Parse(response_body);
    valid = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(reply, "reserved")) &&
            !strcmp(string_field(reply, "requestId"), candidate.request);
    cJSON_Delete(reply);
    if (!valid || monotonic_ms() >= deadline) return false;
    cloud_request_t request = {
        .command = {.kind = CMD_CLOUD_COLLECT, .locker = LOCKER_ID, .authorized = true},
        .deadline_ms = deadline,
    };
    memcpy(request.command.id, candidate.request, sizeof(candidate.request));
    next.phase = JOURNAL_RUNNING;
    return save_journal(next) && xQueueSend(requests, &request, 0) == pdTRUE;
}

static bool can_poll_commands(cloud_view_t view) {
    return view.ready && (view.recovery_available || (view.vacant && !view.uncertain &&
        (controller_ready_screen(view.state) || view.state == ADMIN_OVERRIDE_ACTIVE)));
}
static void poll_commands(cloud_view_t view) {
    bool normal = view.vacant && view.state != RECOVERY_REQUIRED && !view.uncertain;
    if (!can_poll_commands(view) ||
        https(CLOUD_HOST "/api/device/commands", NULL, NULL, true) != 200) return;
    cJSON *object = cJSON_Parse(response_body);
    const cJSON *sequence = cJSON_GetObjectItemCaseSensitive(object, "lastSequence");
    if (!cJSON_IsNumber(sequence) || sequence->valuedouble < 0 ||
        sequence->valuedouble > (double)journal.sequence ||
        floor(sequence->valuedouble) != sequence->valuedouble) {
        cJSON_Delete(object);
        return;
    }
    cJSON *commands = cJSON_GetObjectItemCaseSensitive(object, "commands");
    cJSON *candidate;
    cloud_request_t request;
    bool found = false;
    cJSON_ArrayForEach(candidate, commands) {
        if (cloud_command_parse(candidate, epoch_ms(), monotonic_ms(), &request) &&
            (request.command.kind == CMD_CLOUD_CLEAR_ERROR ? view.recovery_available : normal)) {
            found = true;
            break;
        }
    }
    cJSON_Delete(object);
    if (!found) return;
    journal_t next = journal;
    next.phase = JOURNAL_PREPARED;
    switch (request.command.kind) {
    case CMD_DEPOSIT: next.action = REMOTE_DEPOSIT; break;
    case CMD_CLOSE: next.action = REMOTE_CLOSE; break;
    case CMD_TEST_LED: next.action = REMOTE_LED; break;
    case CMD_TEST_TFT: next.action = REMOTE_TFT; break;
    case CMD_TEST_RFID: next.action = REMOTE_RFID; break;
    case CMD_TEST_SERVO: next.action = REMOTE_SERVO_TEST; break;
    case CMD_RECOVER_CLOSED: next.action = REMOTE_SERVO_RESET; break;
    case CMD_CLOUD_CLEAR_ERROR: next.action = REMOTE_CLEAR_ERROR; break;
    default: next.action = REMOTE_OPEN; break;
    }
    memcpy(next.id, request.command.id, sizeof(next.id)); // Validated UUID plus terminator.
    bool deposit = request.command.kind == CMD_DEPOSIT;
    if (!save_journal(next) ||
        acknowledge(journal.id, "ACCEPTED", NULL) != 200 ||
        (!deposit && acknowledge(journal.id, "IN_PROGRESS", NULL) != 200) ||
        monotonic_ms() >= request.deadline_ms)
        return;
    next.phase = JOURNAL_RUNNING;
    if (!save_journal(next) || xQueueSend(requests, &request, 0) != pdTRUE) return;
    cloud_result_t result;
    if (xQueueReceive(results, &result, pdMS_TO_TICKS(1200)) == pdTRUE &&
        !strcmp(result.id, request.command.id) && result.result != OK) {
        if (acknowledge(journal.id, "FAILED", result_name(result.result)) == 200)
            clear_journal();
    }
}

static void clock_ready(struct timeval *tv) {
    atomic_store(&time_valid, tv->tv_sec >= 1767225600); // 2026-01-01 UTC
}

static void network_event(void *context, esp_event_base_t base, int32_t id, void *data) {
    (void)context;
    (void)data;
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP)
        atomic_store(&got_ip, true);
    else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED)
        atomic_store(&got_ip, false);
}

static bool network_init(void) {
    if (esp_netif_init() != ESP_OK || esp_event_loop_create_default() != ESP_OK ||
        !esp_netif_create_default_wifi_sta()) return false;
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    if (esp_wifi_init(&init) != ESP_OK ||
        esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, network_event, NULL) != ESP_OK ||
        esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, network_event, NULL) != ESP_OK ||
        esp_wifi_set_storage(WIFI_STORAGE_RAM) != ESP_OK || esp_wifi_set_mode(WIFI_MODE_STA) != ESP_OK)
        return false;
    wifi_config_t wifi = {.sta = {.threshold.authmode = WIFI_AUTH_WPA2_PSK}};
    memcpy(wifi.sta.ssid, config.ssid, strlen(config.ssid));
    memcpy(wifi.sta.password, config.wifi_password, strlen(config.wifi_password));
    return esp_wifi_set_config(WIFI_IF_STA, &wifi) == ESP_OK && esp_wifi_start() == ESP_OK;
}

static void worker(void *arg) {
    (void)arg;
    response_body = malloc(BODY_LIMIT);
    if (!response_body || !network_init()) goto failed;
    bool sntp_started = false, sequence_verified = false;
    int64_t next_connection = 0, next_telemetry = 0, next_sequence_check = 0, next_command_poll = 0;
    int64_t occupied_heartbeat = 0;
    int64_t failure_after = monotonic_ms() + 15000;
    while (true) {
        int64_t now = monotonic_ms();
        if (!atomic_load(&got_ip)) {
            sequence_verified = false;
            occupied_heartbeat = 0;
            if (now >= next_connection) {
                esp_wifi_connect();
                next_connection = now + 8000;
            }
        } else if (!sntp_started) {
            esp_sntp_config_t sntp = ESP_NETIF_SNTP_DEFAULT_CONFIG("time.google.com");
            sntp.sync_cb = clock_ready;
            sntp_started = esp_netif_sntp_init(&sntp) == ESP_OK;
        } else if (atomic_load(&time_valid) && authenticate()) {
            if (!sequence_verified && now >= next_sequence_check) {
                sequence_verified = read_cloud_state(false);
                next_sequence_check = now + 5000;
            }
            cloud_view_t view;
            if (sequence_verified && xQueuePeek(views, &view, 0) == pdTRUE) {
                bool manual_done = journal.action == REMOTE_CLOSE && view.state == IDLE &&
                                   view.vacant && !strcmp(view.completed_close, journal.id) &&
                                   view.sensor.filtered_cm > PARCEL_DISTANCE_THRESHOLD_CM;
                bool deposit_done = journal.action == REMOTE_DEPOSIT && view.occupied &&
                                    (view.state == IDLE || view.state == DEPOSIT_COMPLETED) &&
                                    !strcmp(view.completed_deposit, journal.id) &&
                                    view.sensor.filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM;
                bool collection_done = journal.action == REMOTE_COLLECTION && view.vacant &&
                                       (view.state == IDLE || view.state == COLLECTION_COMPLETED) &&
                                       !strcmp(view.completed_collection, journal.id) &&
                                       view.sensor.filtered_cm > PARCEL_DISTANCE_THRESHOLD_CM;
                bool diagnostic_done = journal.action >= REMOTE_LED && journal.action <= REMOTE_RFID &&
                                       view.state == IDLE &&
                                       view.vacant && view.sensor.raw_cm > PARCEL_DISTANCE_THRESHOLD_CM &&
                                       view.sensor.filtered_cm > PARCEL_DISTANCE_THRESHOLD_CM &&
                                       !strcmp(view.completed_test, journal.id);
                bool recovery_done = journal.action == REMOTE_CLEAR_ERROR && view.state == IDLE &&
                                     !strcmp(view.completed_test, journal.id) &&
                                     (view.occupied == (view.sensor.filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM)) &&
                                     (view.occupied == (view.sensor.raw_cm <= PARCEL_DISTANCE_THRESHOLD_CM));
                bool complete = manual_done || deposit_done || collection_done || diagnostic_done || recovery_done;
                pickup_t grant = pickup_snapshot();
                if (journal.phase == JOURNAL_EMPTY && *grant.owner.request &&
                    grant.completed_distance > PARCEL_DISTANCE_THRESHOLD_CM) {
                    journal_t next = journal;
                    next.phase = JOURNAL_COMPLETE;
                    next.action = REMOTE_LOCAL_PICKUP;
                    next.event_sequence = ++next.sequence;
                    next.distance = grant.completed_distance;
                    memcpy(next.id, grant.owner.request, sizeof(next.id));
                    if (!save_journal(next)) {
                        vTaskDelay(pdMS_TO_TICKS(1000));
                        continue;
                    }
                }
                bool unresolved_collection = journal.action == REMOTE_COLLECTION &&
                    (journal.phase == JOURNAL_PREPARED ||
                     (journal.phase == JOURNAL_RUNNING && now >= failure_after &&
                      !view.collection_active && !collection_done));
                if (unresolved_collection) view.uncertain = true;
                if (journal.phase == JOURNAL_RUNNING && complete &&
                    view.door == CLOSED_COMMANDED && view.error == OK &&
                    view.ready && !view.uncertain && valid_distance(&view.sensor)) {
                    journal_t next = journal;
                    next.phase = JOURNAL_COMPLETE;
                    next.event_sequence = ++next.sequence;
                    next.distance = view.sensor.filtered_cm;
                    save_journal(next);
                }
                if (journal.phase == JOURNAL_COMPLETE) {
                    send_completion();
                } else if (journal.action != REMOTE_COLLECTION && (journal.phase == JOURNAL_PREPARED ||
                           (journal.phase == JOURNAL_RUNNING && now >= failure_after &&
                            !(view.state == ADMIN_OVERRIDE_ACTIVE && journal.action == REMOTE_OPEN) &&
                            !(view.deposit_active && journal.action == REMOTE_DEPOSIT) &&
                            !(journal.action == REMOTE_RFID && view.rfid_test_active) &&
                            !complete))) {
                    if (acknowledge(journal.id, "FAILED", "Physical result unresolved; inspect locally.") == 200)
                        clear_journal();
                } else if (journal.phase == JOURNAL_RUNNING && journal.action == REMOTE_OPEN &&
                           view.state == ADMIN_OVERRIDE_ACTIVE && view.door == OPEN_COMMANDED) {
                    if (publish_status(view)) clear_journal();
                } else {
                    int64_t card_deadline;
                    bool card_ready = journal.phase == JOURNAL_EMPTY &&
                        xQueueReceive(cards, &card_deadline, 0) == pdTRUE &&
                        now < card_deadline && controller_ready_screen(view.state) &&
                        view.occupied && view.ready &&
                        view.reader_online && !view.uncertain && valid_distance(&view.sensor) &&
                        view.sensor.raw_cm <= PARCEL_DISTANCE_THRESHOLD_CM &&
                        view.sensor.filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM;
                    if (card_ready) {
                        // The reservation endpoint still checks fresh authoritative telemetry.
                        // Reuse the last idle occupied heartbeat when it has enough time left.
                        if ((occupied_heartbeat && now - occupied_heartbeat < 8000) ||
                            publish_status(view)) {
                            int64_t started = monotonic_ms();
                            failure_after = started + 45000;
                            bool queued = reserve_collection(card_deadline);
                            printf("CLOUD collection reservation: %s after %lld ms\n",
                                   queued ? "queued" : "not queued", (long long)(monotonic_ms() - started));
                        }
                    } else if (now >= next_telemetry) {
                        bool published = publish_status(view);
                        occupied_heartbeat = published && controller_ready_screen(view.state) && view.occupied &&
                            view.door == CLOSED_COMMANDED && !view.uncertain && view.error == OK &&
                            valid_distance(&view.sensor) &&
                            view.sensor.filtered_cm <= PARCEL_DISTANCE_THRESHOLD_CM ? now : 0;
                        if (published && journal.phase == JOURNAL_EMPTY) {
                            failure_after = monotonic_ms() + 45000;
                            if (view.occupied && !view.recovery_available && controller_ready_screen(view.state) &&
                                !*grant.permit && view.door == CLOSED_COMMANDED && !view.uncertain &&
                                valid_distance(&view.sensor) &&
                                https(CLOUD_HOST "/api/device/state", NULL, NULL, true) == 200)
                                store_deposit_permit(NULL);
                        }
                        next_telemetry = now + (view.state == IDLE ? 4500 : 2000);
                    }
                    if (!card_ready && journal.phase == JOURNAL_EMPTY && can_poll_commands(view) &&
                        now >= next_command_poll) {
                        failure_after = monotonic_ms() + 45000;
                        poll_commands(view);
                        next_command_poll = monotonic_ms() + (view.recovery_available ? 2500 : 1200);
                    }
                }
            }
        }
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(journal.phase == JOURNAL_EMPTY &&
                                             atomic_load(&token_current) ? 250 : 1000));
    }
failed:
    cloud_task = NULL;
    free(response_body);
    puts("Cloud worker unavailable; cloud commands blocked.");
    vTaskDelete(NULL);
}

bool cloud_enabled(void) { return atomic_load(&armed); }
bool cloud_wifi_connected(void) { return atomic_load(&got_ip); }
bool cloud_time_synchronized(void) { return atomic_load(&time_valid); }
bool cloud_token_current(void) { return cloud_wifi_connected() && atomic_load(&token_current); }

bool cloud_start(void) {
    if (nvs_open(CLOUD_NAMESPACE, NVS_READWRITE, &store) != ESP_OK) return false;
    uint8_t enabled = 0;
    if (nvs_get_u8(store, "enabled", &enabled) != ESP_OK || enabled != 1) {
        nvs_close(store);
        return false;
    }
    atomic_store(&armed, true);
    size_t size = sizeof(journal);
    if (!load_config(store, &config) || nvs_get_blob(store, "journal", &journal, &size) != ESP_OK ||
        size != sizeof(journal) || journal.sequence >= (1ULL << 53) - 1000 ||
        journal.phase > JOURNAL_COMPLETE || journal.action > REMOTE_CLEAR_ERROR ||
        (journal.phase != JOURNAL_EMPTY && (journal.id[36] || !cloud_command_id_valid(journal.id))))
        return false;
    if (journal.phase != JOURNAL_EMPTY && journal.action == REMOTE_COLLECTION) {
        size = sizeof(collection_record);
        if (nvs_get_blob(store, "rfid_owner", &collection_record, &size) != ESP_OK ||
            size != sizeof(collection_record) || collection_record.request[36] ||
            collection_record.student[16] || collection_record.parcel[80] ||
            strcmp(collection_record.request, journal.id) ||
            !student_matches(collection_record.student) || !valid_parcel_id(collection_record.parcel))
            return false;
    }
    pickup_lock = xSemaphoreCreateMutex();
    size = sizeof(pickup);
    esp_err_t stored_pickup = nvs_get_blob(store, "pickup", &pickup, &size);
    if (!pickup_lock || (stored_pickup != ESP_ERR_NVS_NOT_FOUND &&
        (stored_pickup != ESP_OK || size != sizeof(pickup) || pickup.permit[36] ||
         pickup.owner.request[36] || pickup.owner.student[16] || pickup.owner.parcel[80] ||
         (*pickup.permit && (!cloud_command_id_valid(pickup.permit) ||
          !student_matches(pickup.owner.student) || !valid_parcel_id(pickup.owner.parcel))) ||
         (*pickup.owner.request && (!*pickup.permit || !cloud_command_id_valid(pickup.owner.request))) ||
         !isfinite(pickup.completed_distance) || pickup.completed_distance < 0 ||
         pickup.completed_distance > 400)))
        return false;
    views = xQueueCreate(1, sizeof(cloud_view_t));
    requests = xQueueCreate(1, sizeof(cloud_request_t));
    results = xQueueCreate(1, sizeof(cloud_result_t));
    cards = xQueueCreate(1, sizeof(int64_t));
    return views && requests && results && cards &&
           xTaskCreate(worker, "cloud", 10240, NULL, 1, &cloud_task) == pdPASS;
}
bool cloud_submit_card(void) {
    if (!cards || !cloud_task || !cloud_token_current()) return false;
    int64_t deadline = monotonic_ms() + 20000;
    if (xQueueSend(cards, &deadline, 0) != pdTRUE) return false;
    xTaskNotifyGive(cloud_task);
    return true;
}
void cloud_set_servo_fault(const char *fault) { servo_fault = fault; }
void cloud_rfid_test_update(bool active, unsigned scans, bool verified) {
    rfid_test_started = true;
    rfid_test_active = active;
    rfid_test_scans = scans;
    rfid_test_last_verified = verified;
}
const char *cloud_servo_fault(void) { return servo_fault; }
void cloud_diagnostic_finished(const char *id) {
    snprintf(diagnostic_finished, sizeof(diagnostic_finished), "%s", id);
}

void cloud_publish(const controller_t *controller, uint64_t now) {
    static uint64_t next = 0;
    if (!cloud_enabled() || !views) return;
    if (now < next) return;
    next = now + 100;
    cloud_view_t view = {
        .state = controller->state, .door = controller->door, .error = controller->error,
        .sensor = controller->sensor, .ready = controller->storage_ok && controller->record.calibrated,
        .vacant = controller->record.occupancy == VACANT && !controller->record.parcel_count,
        .occupied = controller->record.occupancy == OCCUPIED && controller->record.parcel_count == 1,
        .uncertain = controller->record.reconcile != 0,
        .deposit_active = controller->record.pending == OP_DEPOSIT &&
                          controller->state >= DEPOSIT_OPENING && controller->state <= DEPOSIT_CLOSING,
        .collection_active = controller->record.pending == OP_COLLECTION &&
                             controller->state >= COLLECTION_OPENING &&
                             controller->state <= COLLECTION_CLOSING,
        .reader_online = controller->reader_ok,
        .recovery_available = controller->state == RECOVERY_REQUIRED &&
                              !servo_moving() && controller_can_clear_error(controller, now),
        .rfid_test_active = rfid_test_active,
        .rfid_test_started = rfid_test_started,
        .rfid_test_scans = rfid_test_scans,
        .rfid_test_last_verified = rfid_test_last_verified,
        .servo_moving = servo_moving(),
        .servo_calibrated = controller->record.calibrated,
        .servo_fault = cloud_servo_fault(),
    };
    view.sensor.valid = sensor_fresh(&view.sensor, now);
    if ((view.deposit_active || view.collection_active) &&
        controller->confirming && now >= controller->confirmation_ms)
        view.confirmation_elapsed_ms = (unsigned)((now - controller->confirmation_ms) > PARCEL_CONFIRMATION_MS
            ? PARCEL_CONFIRMATION_MS : (now - controller->confirmation_ms));
    snprintf(view.completed_test, sizeof(view.completed_test), "%s", diagnostic_finished);
    for (unsigned i = 0; i < controller->record.event_count; ++i) {
        unsigned index = (controller->record.event_next + EVENT_CAPACITY - i - 1) % EVENT_CAPACITY;
        const event_t *event = &controller->record.events[index];
        if (!*view.completed_close && !strcmp(event->type, "ADMIN_OVERRIDE_CLOSED"))
            snprintf(view.completed_close, sizeof(view.completed_close), "%s", event->command_id);
        if (!*view.completed_deposit && !strcmp(event->type, "PARCEL_DEPOSITED"))
            snprintf(view.completed_deposit, sizeof(view.completed_deposit), "%s", event->command_id);
        if (!*view.completed_collection && !strcmp(event->type, "PARCEL_COLLECTED"))
            snprintf(view.completed_collection, sizeof(view.completed_collection), "%s", event->command_id);
        if (!*view.completed_test && !strcmp(event->type, "SERVO_TEST_COMPLETED"))
            snprintf(view.completed_test, sizeof(view.completed_test), "%s", event->command_id);
    }
    if (*view.completed_collection && view.vacant && view.door == CLOSED_COMMANDED &&
        !view.uncertain && view.error == OK && valid_distance(&view.sensor) &&
        view.sensor.raw_cm > PARCEL_DISTANCE_THRESHOLD_CM &&
        view.sensor.filtered_cm > PARCEL_DISTANCE_THRESHOLD_CM) {
        xSemaphoreTake(pickup_lock, portMAX_DELAY);
        if (!pickup.completed_distance && !strcmp(view.completed_collection, pickup.owner.request)) {
            pickup_t completed = pickup;
            completed.completed_distance = view.sensor.filtered_cm;
            save_pickup(completed);
        }
        xSemaphoreGive(pickup_lock);
    }
    xQueueOverwrite(views, &view);
}

bool cloud_take_request(cloud_request_t *request) {
    return requests && xQueueReceive(requests, request, 0) == pdTRUE;
}
void cloud_return_result(const command_t *command, result_t result) {
    cloud_result_t reply = {.result = result};
    snprintf(reply.id, sizeof(reply.id), "%s", command->id);
    if (results) xQueueOverwrite(results, &reply);
}
