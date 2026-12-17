"""Provision the dedicated ESP account locally over native USB, without logging credentials."""

import os
import argparse
import getpass
import json
import sys
import time

from serial.tools.list_ports import comports

from run_rfid_pin_check import locker_status, open_serial


def checked_port():
    ports = [
        item.device for item in comports()
        if item.vid == 0x303A and item.pid == 0x1001
        and (item.serial_number or '').replace(':', '').upper() == os.environ.get('LOCKER_USB_SERIAL', '021AB0000001').replace(':', '').replace('-', '').upper()
    ]
    if len(ports) != 1:
        raise SystemExit('The intended Locker 01 ESP was not found. Connect its native USB port.')
    return ports[0]


def send(link, text):
    link.reset_input_buffer()
    link.write(text.encode('ascii') + b'\n')
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        try:
            message = json.loads(link.readline())
        except (ValueError, UnicodeError):
            continue
        if (isinstance(message, dict) and message.get('device_id') == 'uts-locker-esp32-01'
                and message.get('type') == 'ack' and message.get('locker_id') == 1):
            if message.get('accepted') is True:
                return
            raise SystemExit('ESP rejected the setup step. Verify current state and field lengths.')
    raise SystemExit('ESP did not confirm the setup step. No command will be retried automatically.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['store', 'arm', 'disarm'])
    args = parser.parse_args()
    if not sys.stdin.isatty():
        raise SystemExit('Use an interactive local terminal. Do not pipe or pass credentials as arguments.')
    port = checked_port()
    status, version = locker_status(port)
    if version.get('version') not in ('2.0.16', '2.0.17'):
        raise SystemExit('This setup requires remote-control firmware 2.0.16 or 2.0.17.')
    if status.get('busy') or status.get('servo_moving') or status.get('pending_command_id'):
        raise SystemExit('Finish the current locker operation first.')
    if args.action == 'store':
        fields = [
            ('ssid', input('Locker Wi-Fi name (2.4 GHz): '), 32),
            ('wifi', getpass.getpass('Wi-Fi password: '), 64),
            ('email', getpass.getpass('Dedicated Firebase device account email: '), 100),
            ('password', getpass.getpass('Dedicated Firebase device account password: '), 96),
            ('apikey', getpass.getpass('Firebase Web API key: '), 80),
        ]
        encoded = []
        for key, value, limit in fields:
            raw = value.encode('utf-8')
            if not 1 <= len(raw) <= limit or any(byte < 32 or byte == 127 for byte in raw):
                raise SystemExit(f'Invalid length or control character in {key}. Credentials were not sent.')
            if key == 'apikey' and not all(
                    chr(byte).isascii() and (chr(byte).isalnum() or chr(byte) in '-_')
                    for byte in raw):
                raise SystemExit('Firebase Web API key has an invalid character.')
            encoded.append(f'CLOUD_FIELD {key} {raw.hex()}')
        with open_serial(port) as link:
            for item in encoded:
                send(link, item)
        print('Credentials stored locally on ESP. Remote mode is still off.')
    elif args.action == 'arm':
        if (status.get('operation_state') != 'IDLE' or status.get('door_command_state') != 'CLOSED_COMMANDED'
                or status.get('occupancy_status') != 'VACANT' or status.get('parcel_count') != 0
                or status.get('distance_valid') is not True or (status.get('distance_cm') or 0) <= 8):
            raise SystemExit('Commissioning requires a closed, empty Locker 01 and a valid empty reading.')
        if input('Confirm the door is physically closed and Locker 01 is empty. Type EMPTY CLOSED: ') != 'EMPTY CLOSED':
            raise SystemExit('Setup cancelled.')
        with open_serial(port) as link:
            send(link, 'CLOUD_ARM CONFIRM')
        print('Remote mode will start after the ESP reboots. The two server commissioning gates still apply.')
    else:
        with open_serial(port) as link:
            send(link, 'CLOUD_DISARM CONFIRM')
        print('Remote mode will turn off after the ESP reboots.')


if __name__ == '__main__':
    main()
