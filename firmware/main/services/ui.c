#include "ui.h"
#include "font8x8_basic.h"
#include "generated/uts_logo_bitmap.h"
#include <string.h>
#include <stdio.h>
#define RGB(r, g, b) ((((r) >> 3) << 11) | (((g) >> 2) << 5) | ((b) >> 3))
#define BG RGB(217, 239, 255)
#define NAVY RGB(22, 44, 80)
#define BLUE RGB(22, 74, 145)
#define WHITE 0xffff
#define GREEN RGB(21, 128, 61)
#define RED RGB(220, 38, 38)
#define AMBER RGB(217, 119, 6)
static void rect(uint16_t *f, int x, int y, int w, int h, uint16_t color) {
    for (int yy = y; yy < y + h; yy++)
        for (int xx = x; xx < x + w; xx++)
            if (xx >= 0 && xx < LCD_WIDTH && yy >= 0 && yy < LCD_HEIGHT)
                f[yy * LCD_WIDTH + xx] = color;
}
static void text(uint16_t *f, int x, int y, const char *s, unsigned scale, uint16_t color) {
    while (*s) {
        unsigned char ch = (unsigned char)*s++;
        if (ch >= 128)
            ch = '?';
        for (unsigned row = 0; row < 8; row++)
            for (unsigned col = 0; col < 8; col++)
                if ((uint8_t)font8x8_basic[ch][row] & (1u << col))
                    rect(f, x + (int)(col * scale), y + (int)(row * scale), scale, scale, color);
        x += (int)(8 * scale);
    }
}
static void center(uint16_t *f, int y, const char *s, unsigned scale, uint16_t color) {
    text(f, (LCD_WIDTH - (int)strlen(s) * 8 * (int)scale) / 2, y, s, scale, color);
}
static int lines(uint16_t *f, int y, const char *s, unsigned limit, uint16_t color) {
    char line[21];
    unsigned n = 0;
    while (*s) {
        while (*s == ' ')
            s++;
        if (!*s)
            break;
        const char *end = s;
        while (*end && *end != ' ')
            end++;
        unsigned len = (unsigned)(end - s);
        if (n && n + 1 + len > limit) {
            line[n] = 0;
            center(f, y, line, 1, color);
            y += 11;
            n = 0;
        }
        if (n)
            line[n++] = ' ';
        while (len) {
            unsigned take = len;
            if (take > limit - n)
                take = limit - n;
            memcpy(line + n, s, take);
            n += take;
            s += take;
            len -= take;
            if (n == limit) {
                line[n] = 0;
                center(f, y, line, 1, color);
                y += 11;
                n = 0;
            }
        }
        s = end;
    }
    if (n) {
        line[n] = 0;
        center(f, y, line, 1, color);
        y += 11;
    }
    return y;
}
static void header(uint16_t *f, const char *title, uint16_t color) {
    rect(f, 0, 0, LCD_WIDTH, 29, color);
    lines(f, 5, title, 19, WHITE);
    rect(f, 5, 34, 150, 88, WHITE);
}
static const char *error_text(result_t error) {
    switch (error) {
    case CARD_READ_FAILED:
        return "Card read failed";
    case CARD_PROFILE_MISMATCH:
        return "Card profile differs";
    case CALIBRATION_REQUIRED:
        return "Calibration required";
    case RFID_UNAVAILABLE:
        return "RFID unavailable";
    case SENSOR_UNAVAILABLE:
        return "Sensor unavailable";
    case PARCEL_MISMATCH:
        return "Assignment mismatch";
    case STORAGE_ERROR:
        return "Storage unavailable";
    case HARDWARE_ERROR:
        return "Hardware unavailable";
    default:
        return "Interrupted operation";
    }
}
ui_view_t ui_from_controller(const controller_t *c, uint64_t now) {
    ui_view_t v = {0};
    v.countdown = controller_countdown(c, now);
    v.error = c->error;
    v.sensor_retry = c->closing_sensor_retry;
    snprintf(v.name, sizeof(v.name), "%s", c->record.student_name);
    snprintf(v.student_id, sizeof(v.student_id), "%s", c->record.student_id);
    switch (c->state) {
    case INITIALIZING:
        v.screen = UI_INIT;
        break;
    case IDLE:
        v.screen = UI_IDLE;
        break;
    case VERIFYING_CARD:
        v.screen = UI_VERIFY;
        break;
    case COLLECTION_OPENING:
        v.screen = UI_GRANTED;
        break;
    case COLLECTION_WAITING:
        v.screen = c->reminded ? UI_REMINDER : UI_WAIT;
        break;
    case COLLECTION_CONFIRMING:
    case DEPOSIT_CONFIRMING:
        v.screen = UI_COUNTDOWN;
        break;
    case COLLECTION_CLOSING:
    case DEPOSIT_CLOSING:
    case ADMIN_OVERRIDE_CLOSING:
    case TEST_CLOSING:
        v.screen = UI_CLOSING;
        break;
    case COLLECTION_COMPLETED:
        v.screen = UI_SUCCESS;
        break;
    case ACCESS_DENIED:
        v.screen = UI_DENIED;
        break;
    case NO_PARCEL:
        v.screen = UI_NO_PARCEL;
        break;
    case DEPOSIT_OPENING:
    case DEPOSIT_WAITING:
        v.screen = UI_DEPOSIT;
        break;
    case DEPOSIT_COMPLETED:
        v.screen = UI_DEPOSIT_SUCCESS;
        break;
    case ADMIN_OVERRIDE_OPENING:
    case ADMIN_OVERRIDE_ACTIVE:
    case TEST_OPENING:
    case TEST_WAITING:
    case CALIBRATING:
        v.screen = UI_OVERRIDE;
        break;
    default:
        v.screen = UI_ERROR;
        break;
    }
    return v;
}
void ui_render(const ui_view_t *v, uint16_t *f) {
    for (unsigned i = 0; i < LCD_WIDTH * LCD_HEIGHT; i++)
        f[i] = BG;
    char buffer[96];
    int y;
    switch (v->screen) {
    case UI_INIT:
        header(f, "UTS SMART PARCEL LOCKER", BLUE);
        lines(f, 63, "Initializing system...", 18, NAVY);
        break;
    case UI_IDLE:
        for (unsigned row = 0; row < UTS_LOGO_HEIGHT; row++)
            for (unsigned col = 0; col < UTS_LOGO_WIDTH; col++)
                f[(row + 3) * LCD_WIDTH + 48 + col] = uts_logo_rgb565[row * UTS_LOGO_WIDTH + col];
        center(f, 65, "SMART PARCEL LOCKER", 1, NAVY);
        center(f, 88, "Tap your student", 1, NAVY);
        center(f, 99, "card to collect", 1, NAVY);
        center(f, 110, "your parcel", 1, NAVY);
        break;
    case UI_VERIFY:
        header(f, "VERIFYING STUDENT CARD", BLUE);
        center(f, 72, "Please wait...", 1, NAVY);
        break;
    case UI_GRANTED:
        header(f, "ACCESS GRANTED", GREEN);
        center(f, 37, "Welcome,", 1, NAVY);
        center(f, 48, v->name, 1, NAVY);
        snprintf(buffer, sizeof(buffer), "ID: %s", v->student_id);
        center(f, 59, buffer, 1, NAVY);
        center(f, 72, "YOUR PARCEL IS IN", 1, NAVY);
        center(f, 84, "LOCKER 01", 2, BLUE);
        center(f, 108, "Opening...", 1, NAVY);
        break;
    case UI_WAIT:
    case UI_REMINDER:
        header(f, v->screen == UI_REMINDER ? "PLEASE COLLECT YOUR PARCEL" : "LOCKER 01",
               v->screen == UI_REMINDER ? AMBER : BLUE);
        center(f, 42, "LOCKER 01", 2, BLUE);
        lines(f, 68, "Please collect your parcel.", 18, NAVY);
        center(f, 101, "Open position sent", 1, NAVY);
        break;
    case UI_COUNTDOWN:
        header(f, "LOCKER CLOSING", AMBER);
        snprintf(buffer, sizeof(buffer), "%u", v->countdown ? v->countdown : 1);
        center(f, 42, buffer, 4, AMBER);
        lines(f, 88, "Please keep your hands clear.", 18, NAVY);
        break;
    case UI_CLOSING:
        header(f, v->sensor_retry ? "CHECKING SENSOR" : "CLOSING LOCKER 01", AMBER);
        center(f, 54, "LOCKER 01", 2, BLUE);
        center(f, 88, "Please keep clear.", 1, NAVY);
        break;
    case UI_SUCCESS:
        header(f, "COLLECTION SUCCESSFUL", GREEN);
        snprintf(buffer, sizeof(buffer), "Thank you, %s!", v->name);
        y = lines(f, 39, buffer, 18, NAVY);
        y = lines(f, y + 4, "Your parcel has been collected.", 18, NAVY);
        lines(f, y + 5, "Have a nice day!", 18, NAVY);
        break;
    case UI_DENIED:
        header(f, "ACCESS DENIED", RED);
        center(f, 49, "Unregistered card.", 1, RED);
        lines(f, 76, "Please use your student card.", 18, NAVY);
        break;
    case UI_NO_PARCEL:
        header(f, "NO PARCEL FOUND", BLUE);
        center(f, 36, "Welcome,", 1, NAVY);
        center(f, 47, v->name, 1, NAVY);
        snprintf(buffer, sizeof(buffer), "ID: %s", v->student_id);
        center(f, 58, buffer, 1, NAVY);
        y = lines(f, 74, "No parcel is assigned to you.", 18, NAVY);
        lines(f, y + 3, "Please check again later.", 18, NAVY);
        break;
    case UI_DEPOSIT:
        header(f, "ADMIN MODE", BLUE);
        center(f, 39, "LOCKER 01", 2, BLUE);
        center(f, 65, "Parcel Deposit", 1, NAVY);
        lines(f, 85, "Please place the parcel inside.", 18, NAVY);
        break;
    case UI_DEPOSIT_SUCCESS:
        header(f, "PARCEL DEPOSITED", GREEN);
        center(f, 40, "LOCKER 01", 2, BLUE);
        center(f, 67, "Status: Occupied", 1, GREEN);
        lines(f, 87, "Parcel assigned successfully.", 18, NAVY);
        break;
    case UI_OVERRIDE:
        header(f, "ADMIN ACCESS", AMBER);
        center(f, 40, "LOCKER 01", 2, BLUE);
        lines(f, 73, "Maintenance / Authorized Access", 18, NAVY);
        break;
    default: {
        bool retry = v->error == CARD_READ_FAILED || v->error == CARD_PROFILE_MISMATCH;
        header(f, retry ? "PLEASE TAP AGAIN" : "SYSTEM ERROR", retry ? AMBER : RED);
        lines(f, 43, error_text(v->error), 18, retry ? AMBER : RED);
        lines(f, 75,
              retry ? "Remove card, then tap again." : "Check USB terminal. Recovery required.", 18,
              NAVY);
    } break;
    }
}
