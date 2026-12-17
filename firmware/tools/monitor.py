"""Single serial reader; mirrors actual board output to a timestamped log."""
import argparse
from datetime import datetime
from pathlib import Path
import time
import serial

p = argparse.ArgumentParser()
p.add_argument('--port', default='COM8')
p.add_argument('--seconds', type=float, default=0, help='0 runs until Ctrl+C')
p.add_argument('--log-dir', type=Path, help='Optional separate capture directory')
a = p.parse_args()
logs = a.log_dir if a.log_dir else Path(__file__).parent / 'logs'
logs.mkdir(exist_ok=True)
path = logs / (datetime.now().strftime('%Y%m%d_%H%M%S') + '.log')
print(f'Studentlocker terminal | {a.port} @ 115200 | Ctrl+C exits\nLog: {path}', flush=True)
s = serial.Serial(port=None, baudrate=115200, timeout=0.2)
s.dtr = False
s.rts = False
s.port = a.port
try:
    with s, path.open('w', encoding='utf-8', buffering=1) as log:
        start = time.monotonic()
        while not a.seconds or time.monotonic() - start < a.seconds:
            raw = s.readline()
            if raw:
                line = raw.decode('utf-8', errors='replace').rstrip('\r\n')
                out = f'[{datetime.now():%H:%M:%S}] {line}'
                print(out, flush=True)
                log.write(out + '\n')
except KeyboardInterrupt:
    print('\nMonitor stopped; port released.', flush=True)
except serial.SerialException as e:
    print(f'Serial error: {e}', flush=True)
    raise SystemExit(1)
