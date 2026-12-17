# Studentlocker firmware

From an ESP-IDF 5.5.6 shell in this directory, run `idf.py set-target esp32c6` and `idf.py build`. The firmware hardware map is in `main/config.h`. The complete prototype wiring is in [the wiring diagram](assets/wiring/Studentlocker_full_direct_wiring_EN.svg).

For an enrolled locker, copy `main/locker_private.h.example` to `main/locker_private.h` and fill in its locally enrolled card profile and HTTPS base URL. The sample build does not authorize a card. Keep the card configuration and device credentials local. The dashboard and ESP must agree on the device identity and intended locker.

The Windows scripts under `tools` and the host tests under `test` are included. Set the ESP-IDF and compiler paths for your machine before running those scripts. For USB tools that validate board identity, set `LOCKER_USB_SERIAL` to the intended board's USB serial number.
