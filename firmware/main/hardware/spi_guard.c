#include "hardware.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
static SemaphoreHandle_t lock;
bool hardware_bus_init(void) {
    lock = xSemaphoreCreateMutex();
    return lock != NULL;
}
void hardware_bus_lock(void) {
    xSemaphoreTake(lock, portMAX_DELAY);
}
void hardware_bus_unlock(void) {
    xSemaphoreGive(lock);
}
