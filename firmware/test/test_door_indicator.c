#include "door_indicator.h"
#include <assert.h>
#include <stdio.h>
static void check(door_indicator_t *led, door_t door, occupancy_t occupancy, uint64_t now,
                  bool red, bool green, bool blinking) {
    door_indicator_update(led, door, occupancy, now);
    assert(led->red == red && led->green == green && led->blinking == blinking);
    assert(!(led->red && led->green));
}
int main(void) {
    door_indicator_t led = {0};
    check(&led, DOOR_UNKNOWN, OCCUPIED, 5000, true, false, false);
    check(&led, CLOSED_COMMANDED, VACANT, 6000, false, true, false);
    check(&led, CLOSED_COMMANDED, OCCUPIED, 6100, true, false, false);
    check(&led, OPENING, OCCUPIED, 6200, true, false, true);
    check(&led, OPENING, OCCUPIED, 6699, true, false, true);
    check(&led, OPEN_COMMANDED, OCCUPIED, 6700, false, false, true);
    check(&led, OPEN_COMMANDED, VACANT, 7200, true, false, true);
    check(&led, CLOSING, VACANT, 7700, false, false, true);
    check(&led, DOOR_UNKNOWN, VACANT, 8200, true, false, true);
    check(&led, CLOSED_COMMANDED, VACANT, 8250, false, true, false);
    check(&led, OPENING, VACANT, 8300, true, false, true);
    check(&led, CLOSED_COMMANDED, OCCUPIED, 8400, true, false, false);
    check(&led, CLOSED_COMMANDED, OCCUPANCY_UNKNOWN, 8500, false, false, false);
    door_indicator_t reboot = {0};
    check(&reboot, DOOR_UNKNOWN, VACANT, 9000, false, true, false);
    bool red, green;
    assert(door_indicator_test(0, &red, &green) && red && !green);
    assert(door_indicator_test(1499, &red, &green) && red && !green);
    assert(door_indicator_test(1500, &red, &green) && !red && green);
    assert(door_indicator_test(2999, &red, &green) && !red && green);
    assert(door_indicator_test(3000, &red, &green) && red && !green);
    assert(door_indicator_test(3500, &red, &green) && !red && !green);
    assert(door_indicator_test(4000, &red, &green) && red && !green);
    assert(door_indicator_test(5999, &red, &green) && !red && !green);
    assert(!door_indicator_test(6000, &red, &green) && !red && !green);
    assert(!door_indicator_test(UINT64_MAX, &red, &green));
    puts("PASS: occupied RED, vacant GREEN, unknown OFF; opening/open/closing RED500ms blink with GREENoff; interrupted closure retained; closure restores assignment color; no mixed colors.");
}
