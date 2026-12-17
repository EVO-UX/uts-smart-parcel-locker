"""Bounded native-USB host handshake comparison; queries only, never flash or motor."""
import os
from datetime import datetime
import json
from pathlib import Path
import time
import serial
from serial.tools import list_ports

root = Path(__file__).resolve().parents[1]
ports = [p for p in list_ports.comports() if p.vid == 0x303A and p.pid == 0x1001
         and (p.serial_number or '').replace(':', '').upper() == os.environ.get('LOCKER_USB_SERIAL', '021AB0000001').replace(':', '').replace('-', '').upper()]
if len(ports) != 1:
    raise SystemExit('Exactly one intended nativeUSBdevice required.')
stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
path = root / 'logs' / (stamp + '_usb_handshake.json')
report = dict(observed_at_local=datetime.now().astimezone().isoformat(), port=ports[0].device,
              rts=False, hardware_reset_requested=False, flash=False, phases=[])
s = serial.Serial(port=None, baudrate=115200, timeout=0.1, write_timeout=0.5)
s.dtr = False
s.rts = False
s.port = ports[0].device
try:
    with s:
        for dtr in (False, True, False):
            phase = dict(dtr=dtr, received_bytes=0, text='')
            report['phases'].append(phase)
            s.dtr = dtr
            start = time.monotonic()
            s.write(b'\nSTATUS\nINFO\nVERSION\n')
            data = bytearray()
            while time.monotonic() - start < 4:
                data.extend(s.read(s.in_waiting or 1))
            phase['received_bytes'] = len(data)
            phase['text'] = data.decode('utf-8', 'replace')
except (OSError, serial.SerialException) as exc:
    report['error'] = str(exc)
finally:
    s.close()
    path.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(report_file=str(path.relative_to(root)), **report), indent=2))
