idf_component_register(SRCS "main.c" "../../hardware_check/main/rfid_card.c" "../../../main/locker_peripherals.c"
    INCLUDE_DIRS "." "../../hardware_check/main" "../../../main"
    REQUIRES esp_driver_spi esp_driver_gpio esp_driver_ledc esp_timer esp_rom nvs_flash)
target_compile_definitions(${COMPONENT_LIB} PRIVATE RUN_SERVO_TEST=0 RUN_SERVO_GENTLE_TEST=0)
