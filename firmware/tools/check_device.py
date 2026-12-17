"""Refuse flashing a different ESP simply because it acquired historical COM8."""
import os
import argparse
from serial.tools import list_ports

parser = argparse.ArgumentParser()
parser.add_argument('--port', required=True)
args = parser.parse_args()
ports = [p for p in list_ports.comports() if p.device.upper() == args.port.upper()]
if not ports:
    raise SystemExit(f'{args.port} is not present; reconnect and identify the intended board.')
port = ports[0]
identity = (port.serial_number or '').replace(':', '').replace('-', '').upper()
if port.vid != 0x303A or port.pid != 0x1001 or identity != os.environ.get('LOCKER_USB_SERIAL', '021AB0000001').replace(':', '').replace('-', '').upper():
    raise SystemExit(f'Target identity not confirmed: {port.device}, VID/PID={port.vid}/{port.pid}, serial={port.serial_number}. Inspect before flashing.')
print(f'Confirmed intended ESP: {port.device}, serial={port.serial_number}.')
