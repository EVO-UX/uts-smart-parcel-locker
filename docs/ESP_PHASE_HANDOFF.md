# ESP32 phase handoff

The dashboard is deployed at https://uts-smart-parcel-locker.vercel.app. The ESP connection remains reserved for the final phase, with both commissioning gates disabled. Device APIs use HTTPS TCP port 443 at this hostname.

Prepared: protected HTTPS endpoints, strict request validators, command lifecycle, completion-event processing, telemetry display, freshness checks, student-cache synchronization and default-disabled commissioning gates. The reserved remote port is **443**. Local website development uses **3000**. The USB COM port is intentionally unassigned.

Required input before firmware integration:

1. Existing Arduino/PlatformIO project, actual board configuration and libraries.
2. Confirmed GPIO/wiring, TFT/logo implementation, servo power and ultrasonic ECHO voltage protection.
3. Exact registered student name and RFID UID from firmware, plus current persistent parcel assignment.
4. Existing command dispatcher, timing/state-machine contracts and recovery behavior.
5. Firebase owner configuration and a dedicated device identity.

Reuse the controller and serial dispatcher. Add a bounded cloud transport which invokes existing handlers. Preserve 0° closed/100° open commands, smooth motion, ≤8 cm presence, >8 cm absence and continuous five-second confirmation. Verify these behaviors from the actual source before changing anything.

Stage a supervised initial import, including cloud/local transaction reconciliation and a versioned authorization cache. Do not restore the initial occupied demo state automatically. Keep both integration gates disabled until credentials, hardware state and tests are ready. No enable button is provided in the normal dashboard.

Test actual deposit, RFID collection, manual opening/closing, sensor faults, disconnection, duplicate delivery, stale requests and power-loss recovery. Validate independent operation with the developer computer switched off only after cloud deployment. No physical, firmware compilation, upload or cross-device result is claimed in this dashboard phase.
