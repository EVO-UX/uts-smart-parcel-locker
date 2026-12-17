#pragma once
#include "config.h"
int servo_next_angle(int current, int target);
unsigned servo_angle_pulse(int angle, unsigned closed_us, unsigned open_us);
