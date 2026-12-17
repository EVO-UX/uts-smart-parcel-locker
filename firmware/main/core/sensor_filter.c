#include "sensor_filter.h"
#include <math.h>
void sensor_filter_push(sensor_filter_t *f, bool valid, float cm, uint64_t now) {
    f->value.measured_ms = now;
    f->value.raw_cm = cm;
    if (!valid || !isfinite(cm) || cm < 2 || cm > 400) {
        f->count = f->next = 0;
        f->value.valid = false;
        return;
    }
    f->samples[f->next] = cm;
    f->next = (f->next + 1) % 5;
    if (f->count < 5)
        f->count++;
    float sorted[5];
    for (unsigned i = 0; i < f->count; i++)
        sorted[i] = f->samples[i];
    for (unsigned i = 1; i < f->count; i++) {
        float v = sorted[i];
        unsigned j = i;
        while (j && sorted[j - 1] > v) {
            sorted[j] = sorted[j - 1];
            j--;
        }
        sorted[j] = v;
    }
    f->value.filtered_cm = sorted[f->count / 2];
    f->value.valid = f->count >= 3;
}
