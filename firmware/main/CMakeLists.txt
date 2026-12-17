idf_component_register(SRCS
    "app_main.c" "core/model.c" "core/command_parser.c" "core/sensor_filter.c" "core/servo_math.c" "core/locker_controller.c"
    "services/storage.c" "services/ui.c" "services/serial_commands.c" "services/cloud_locker.c" "services/cloud_command.c" "core/door_indicator.c" "hardware/door_led.c"
    "hardware/rfid_reader.c" "hardware/servo.c" "hardware/ultrasonic.c" "hardware/display.c" "hardware/spi_guard.c"
    INCLUDE_DIRS "." "core" "hardware" "services"
    REQUIRES esp_driver_spi esp_driver_gpio esp_driver_ledc esp_driver_usb_serial_jtag esp_timer esp_rom nvs_flash json esp_app_format esp_system vfs esp_wifi esp_netif esp_event esp_http_client mbedtls)
