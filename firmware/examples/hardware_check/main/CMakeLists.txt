idf_component_register(SRCS "main.c" "rfid_card.c" "../../../main/locker_peripherals.c"
    INCLUDE_DIRS "." "../../../main"
    REQUIRES esp_driver_spi esp_driver_gpio esp_driver_ledc esp_timer esp_rom nvs_flash)
option(HARDWARE_SERVO_TEST "Run the automatic ten-second unloaded servo test" OFF)
option(HARDWARE_SERVO_GENTLE_TEST "Run one ten-second center-area replacement-servo test" OFF)
target_compile_definitions(${COMPONENT_LIB} PRIVATE RUN_SERVO_TEST=$<BOOL:${HARDWARE_SERVO_TEST}>)
target_compile_definitions(${COMPONENT_LIB} PRIVATE RUN_SERVO_GENTLE_TEST=$<BOOL:${HARDWARE_SERVO_GENTLE_TEST}>)
