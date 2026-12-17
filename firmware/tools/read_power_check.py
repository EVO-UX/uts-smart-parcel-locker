"""Bounded read-only USB check. No reset, flash, TFT preview, card or motor command."""
import os
import argparse
from datetime import datetime
import json
import math
from pathlib import Path
import time
import serial
from serial.tools import list_ports


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', default='COM8')
    parser.add_argument('--seconds', type=float, default=12)
    parser.add_argument('--interval', type=float, default=0,
                        help='Optional periodic STATUS interval;0uses only fixed query stages.')
    args = parser.parse_args()
    if not 2 <= args.seconds <= 30:
        raise SystemExit('Use a bounded2..30second check.')
    if not math.isfinite(args.interval) or args.interval < 0 or 0 < args.interval < 0.5:
        raise SystemExit('Interval must be0or at least0.5seconds.')
    root = Path(__file__).resolve().parents[1]
    ports = [dict(port=p.device, description=p.description, vid=p.vid, pid=p.pid,
                  serial=p.serial_number, hwid=p.hwid) for p in list_ports.comports()]
    target = next((p for p in ports if p['port'].upper() == args.port.upper()), None)
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    log_path = root / 'logs' / (stamp + '_readonly_power_check.log')
    report_path = root / 'logs' / (stamp + '_readonly_power_check.json')
    report = dict(observed_at_local=datetime.now().astimezone().isoformat(), ports=ports,
                  target=target, serial_log=str(log_path.relative_to(root)),
                  reset_requested=False, flash_performed=False, motor_command_sent=False,
                  tft_physical_observation='awaiting operator', rfid_power_lamp='awaiting operator')
    messages = []
    status_times = []
    try:
        if (not target or target['vid'] != 0x303A or target['pid'] != 0x1001 or
                (target['serial'] or '').replace(':', '').upper() != os.environ.get('LOCKER_USB_SERIAL', '021AB0000001').replace(':', '').replace('-', '').upper()):
            raise RuntimeError('Intended ESP identity not present; no port opened.')
        connection = serial.Serial(port=None, baudrate=115200, timeout=0.1, write_timeout=0.5)
        connection.dtr = False
        connection.rts = False
        connection.port = args.port
        with log_path.open('w', encoding='utf-8', buffering=1) as log, connection:
            pending = bytearray()
            received_bytes = 0
            started = time.monotonic()
            stages = [(0, ('INFO', 'VERSION', 'STATUS')), (3, ('STATUS',)), (10, ('INFO', 'STATUS'))]
            next_poll = args.interval
            while time.monotonic() - started < args.seconds:
                elapsed = time.monotonic() - started
                while stages and elapsed >= stages[0][0]:
                    _, commands = stages.pop(0)
                    for command in commands:
                        connection.write((command + '\n').encode('ascii'))
                        log.write('> ' + command + '\n')
                if args.interval and elapsed >= next_poll:
                    connection.write(b'STATUS\n')
                    log.write('> STATUS\n')
                    next_poll = elapsed + args.interval
                chunk = connection.read(connection.in_waiting or 1)
                received_bytes += len(chunk)
                pending.extend(chunk)
                while b'\n' in pending:
                    raw, _, remainder = pending.partition(b'\n')
                    pending = bytearray(remainder)
                    line = raw.rstrip(b'\r').decode('utf-8', 'replace')
                    log.write(line + '\n')
                    try:
                        message = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(message, dict):
                        messages.append(message)
                        if message.get('type') == 'status':
                            status_times.append(time.monotonic() - started)
                if len(pending) > 65536:
                    pending.clear()
            if pending:
                log.write('[Trailing incomplete line] ' + pending.decode('utf-8', 'replace') + '\n')
            report['received_bytes'] = received_bytes
        report['port_released'] = True
        for kind in ('info', 'version', 'status'):
            values = [m for m in messages if m.get('type') == kind]
            report[kind] = values[-1] if values else None
        report['serial_response_received'] = bool(messages)
        report['json_message_received'] = bool(messages)
        statuses = [m for m in messages if m.get('type') == 'status']
        report['status_count'] = len(statuses)
        report['boot_ids'] = sorted({m['boot_id'] for m in statuses if m.get('boot_id')})
        report['status_time_span_s'] = round(status_times[-1] - status_times[0], 3) if status_times else 0
        report['max_status_gap_s'] = round(max((b-a for a,b in zip(status_times, status_times[1:])), default=0), 3)
    except (OSError, ValueError, RuntimeError, serial.SerialException) as exc:
        report['error'] = str(exc)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    latest = root / 'LATEST_POWER_CHECK.json'
    latest.write_text(json.dumps(dict(report, report_file=str(report_path.relative_to(root))),
                                 ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(report_file=str(report_path), **report), ensure_ascii=True, indent=2))


if __name__ == '__main__':
    main()
