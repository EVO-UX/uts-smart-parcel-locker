#include "servo_math.h"
int servo_next_angle(int current, int target) {
    if (current < target) {
        current += SERVO_STEP_DEGREES;
        if (current > target)
            current = target;
    } else if (current > target) {
        current -= SERVO_STEP_DEGREES;
        if (current < target)
            current = target;
    }
    return current;
}
unsigned servo_angle_pulse(int angle, unsigned closed_us, unsigned open_us) {
    return (unsigned)((int)closed_us + ((int)open_us - (int)closed_us) * angle / SERVO_OPEN_ANGLE);
}
