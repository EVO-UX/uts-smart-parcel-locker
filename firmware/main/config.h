#pragma once
#define FW_VERSION "2.0.25"
#define DEVICE_ID "uts-locker-esp32-01"
#define LOCKER_ID 1
#if __has_include("locker_private.h")
#include "locker_private.h"
#define LOCKER_HAS_ENROLLED_CARD 1
#else
#define LOCKER_HAS_ENROLLED_CARD 0
#define STUDENT_NAME "Demo Student"
#define STUDENT_ID "15DEMO00001"
#define STUDENT_UID "02:11:22:33"
#define STUDENT_UID_BYTES {0x02, 0x11, 0x22, 0x33}
#define CLOUD_HOST "https://locker.example.invalid"
#endif
#define RFID_CS 10
#define RFID_CLK 6
#define RFID_MOSI 7
#define RFID_MISO 2
#define RFID_RST 11
#define TFT_CLK 0
#define TFT_MOSI 1
#define TFT_CS 18
#define TFT_DC 19
#define TFT_RST 20
#define ULTRA_TRIG 21
#define ULTRA_ECHO 22
#define SERVO_GPIO 3
#define DOOR_LED_GREEN_GPIO 23
#define DOOR_LED_RED_GPIO 16
#define DOOR_LED_HALF_PERIOD_MS 500u
#define SERVO_CLOSED_ANGLE 0
#define SERVO_OPEN_ANGLE 100
#define SERVO_FRAME_US 20000
#define SERVO_HPOINT_TICKS 8192
#define SERVO_STEP_MS 30
#define SERVO_STEP_DEGREES 1
#define PARCEL_DISTANCE_THRESHOLD_CM 8.0f
#define PARCEL_CONFIRMATION_MS 5000u
#define COLLECTION_REMINDER_MS 30000u
#define SENSOR_SAMPLE_MS 200u
#define SENSOR_FRESH_MS 600u
#define SENSOR_FAILURE_MS 3000u
#define CLOSING_SENSOR_RETRY_MS 5000u
#define SUCCESS_SCREEN_MS 5000u
#define NO_PARCEL_SCREEN_MS 5000u
#define DENIED_SCREEN_MS 3000u
#define RECORD_SCHEMA 1u
#define EVENT_CAPACITY 12
#define COMMAND_HISTORY 8
#define LCD_WIDTH 160
#define LCD_HEIGHT 128
#define TFT_MADCTL 0x68 // Rotate landscape 180 degrees by toggling MY and MX.
#define TFT_X_OFFSET 0
#define TFT_Y_OFFSET 0
