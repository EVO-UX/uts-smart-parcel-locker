"""Temporarily run the RFID pin check, then put the verified locker app back."""

import os
import argparse
from datetime import datetime
import json
from pathlib import Path
import subprocess
import sys
import time

import serial
from serial.tools import list_ports


ROOT = Path(__file__).resolve().parents[1]
PYTHON = sys.executable
APP_OFFSET = '0x10000'

def wait_device(port):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        for device in list_ports.comports():
            if (device.device == port and device.vid == 0x303a and device.pid == 0x1001
                    and (device.serial_number or '').replace(':', '').upper() == os.environ.get('LOCKER_USB_SERIAL', '021AB0000001').replace(':', '').replace('-', '').upper()):
                return
        time.sleep(0.2)
    raise RuntimeError('Expected ESP USB identity did not reappear within 8 seconds.')


def open_serial(port):
    wait_device(port)
    link = serial.Serial(port=None, baudrate=115200, timeout=0.15, write_timeout=0.5)
    link.dtr = False
    link.rts = False
    link.port = port
    link.open()
    return link


def locker_status(port, seconds=5):
    messages = {}
    with open_serial(port) as link:
        start = time.monotonic()
        next_query = start
        while time.monotonic() - start < seconds:
            now = time.monotonic()
            if now >= next_query:
                link.write(b'VERSION\nSTATUS\n')
                next_query = now + 1
            try:
                message = json.loads(link.readline())
            except (ValueError, UnicodeError):
                continue
            if isinstance(message, dict) and message.get('device_id') == 'uts-locker-esp32-01':
                messages[message.get('type')] = message
            if 'status' in messages and 'version' in messages:
                return messages['status'], messages['version']
    raise RuntimeError('No fresh locker STATUS and VERSION received.')


def run_capture(port, log):
    with open_serial(port) as link, log.open('w', encoding='utf-8', buffering=1) as out:
        deadline = time.monotonic() + 24
        started = False
        while time.monotonic() < deadline:
            line = link.readline().decode('utf-8', 'replace').rstrip()
            if not line:
                continue
            print(line, file=out)
            if line.startswith(('RFID PIN CHECK', 'PIN ', 'LINK ', 'RST functional', 'MISO DRIVE ',
                                'RF ENABLE ')):
                print(line, flush=True)
            if line.startswith('RFID PIN CHECK ') and line.endswith(' START'):
                started = True
            if line.startswith('RFID PIN CHECK DONE'):
                if not started:
                    raise RuntimeError('Diagnostic capture missed its start marker.')
                return
    raise RuntimeError(f'Diagnostic did not finish within 24 seconds. See {log}.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', default='COM8')
    args = parser.parse_args()
    port = args.port
    app = ROOT / 'build/Studentlocker.bin'
    diagnostic = ROOT / 'examples/rfid_pin_check/build/Studentlocker_rfid_pin_check.bin'
    metadata = json.loads((ROOT / 'build/flasher_args.json').read_text())
    if metadata['app']['offset'] != APP_OFFSET or not diagnostic.is_file():
        raise RuntimeError('App offset or RFID test build unavailable.')
    reference = app.read_bytes()
    if len(reference) < 0x1000 or len(reference) > 0x100000 or diagnostic.stat().st_size > 0x100000:
        raise RuntimeError('An app image size is outside the expected factory partition.')

    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    log = ROOT / 'logs' / f'{stamp}_rfid_pin_check.log'
    backup = ROOT / 'backups' / f'{stamp}_before_rfid_pin_check_app.bin'
    reset_args = [PYTHON, '-m', 'esptool', '--chip', 'esp32c6', '--port', port, '--baud',
                  '460800', '--before', 'usb_reset', '--after', 'hard_reset']

    def verify_device():
        wait_device(port)
        subprocess.run([PYTHON, str(ROOT / 'tools/check_device.py'), '--port', port], check=True)

    def esptool(operation, *arguments):
        verify_device()
        flash_log = log.with_name(f'{log.stem}_{operation}.log')
        with flash_log.open('a', encoding='utf-8') as out:
            subprocess.run(reset_args + list(arguments), cwd=ROOT, check=True, stdout=out,
                           stderr=subprocess.STDOUT)

    def flash(operation, image):
        esptool(operation, 'write_flash', '--flash_mode', 'keep', '--flash_size', 'keep',
                '--flash_freq', 'keep', APP_OFFSET, str(image))

    verify_device()
    before, version_before = locker_status(port)
    if (before.get('busy') or before.get('servo_moving') or before.get('pending_command_id') or
            before.get('operation_state') not in ('IDLE', 'RECOVERY_REQUIRED', 'SYSTEM_ERROR')):
        raise RuntimeError('Locker transaction or motion in progress. Test skipped.')
    esptool('backup', 'read_flash', APP_OFFSET, str(len(reference)), str(backup))
    if backup.read_bytes() != reference:
        raise RuntimeError(f'Installed app differs from local build. No diagnostic flashed. See {backup}.')
    print(f'Original app verified and backed up to {backup.name}.', flush=True)
    try:
        flash('test_flash', diagnostic)
        run_capture(port, log)
    finally:
        flash('restore', backup)
        after, version_after = locker_status(port)
        preserved_fields = ('parcel_count', 'receiver_name', 'student_id', 'servo_closed_us',
                            'servo_open_us')
        if (version_before.get('elf_sha256') != version_after.get('elf_sha256') or
                any(before.get(key) != after.get(key) for key in preserved_fields)):
            raise RuntimeError('Restored firmware or saved assignment/calibration failed verification.')
        print(f'Restored firmware {version_after["version"]}. Saved assignment and calibration verified.',
              flush=True)
    print(f'Diagnostic log: {log}', flush=True)


if __name__ == '__main__':
    main()
