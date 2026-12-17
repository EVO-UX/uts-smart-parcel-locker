#include "services/ui.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    struct {
        uint32_t before;
        uint16_t pixels[LCD_WIDTH * LCD_HEIGHT];
        uint32_t after;
    } guarded;
    for (unsigned screen = 0; screen < UI_COUNT; screen++) {
        ui_view_t view = {0};
        view.screen = (screen_t)screen;
        view.countdown = 5;
        view.error = SENSOR_UNAVAILABLE;
        snprintf(view.name, sizeof(view.name), "%s", STUDENT_NAME);
        snprintf(view.student_id, sizeof(view.student_id), "%s", STUDENT_ID);
        guarded.before = 0x12345678;
        guarded.after = 0x87654321;
        ui_render(&view, guarded.pixels);
        if (guarded.before != 0x12345678 || guarded.after != 0x87654321)
            return 2;
        if (screen == UI_IDLE && guarded.pixels[3 * LCD_WIDTH + 48] != guarded.pixels[0]) {
            fprintf(stderr, "Logo alpha background does not match RGB565 UI background\n");
            return 4;
        }
        char path[96];
        snprintf(path, sizeof(path), "test/output/screen_%02u.ppm", screen);
        FILE *file = fopen(path, "wb");
        if (!file)
            return 3;
        fprintf(file, "P6\n160 128\n255\n");
        for (unsigned i = 0; i < LCD_WIDTH * LCD_HEIGHT; i++) {
            uint16_t p = guarded.pixels[i];
            unsigned char rgb[3] = {(unsigned char)(((p >> 11) & 31) * 255 / 31),
                                    (unsigned char)(((p >> 5) & 63) * 255 / 63),
                                    (unsigned char)((p & 31) * 255 / 31)};
            fwrite(rgb, 1, 3, file);
        }
        fclose(file);
    }
    printf("PASS: %u production-rendered160x128 screens; framebuffer guards intact.\n", UI_COUNT);
    return 0;
}
