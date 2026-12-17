"""Offline target-identity checks with fabricated port records only."""
from contextlib import redirect_stdout
import io
from pathlib import Path
import runpy
from types import SimpleNamespace
from unittest.mock import patch

tool = Path(__file__).resolve().parents[1] / 'tools/check_device.py'
target = SimpleNamespace(device='COM8', vid=0x303A, pid=0x1001, serial_number='02:1A:B0:00:00:01')
wrong = SimpleNamespace(device='COM8', vid=0x303A, pid=0x1001, serial_number='00:11:22:33:44:55')
for ports, accepted in [([target], True), ([wrong], False), ([], False)]:
    with patch('serial.tools.list_ports.comports', return_value=ports), patch('sys.argv', ['check_device.py', '--port', 'COM8']), redirect_stdout(io.StringIO()):
        try:
            runpy.run_path(str(tool), run_name='__main__')
            result = True
        except SystemExit:
            result = False
    assert result == accepted
print('PASS: target-port identity guard accepts known device, refuses wrong serial and absent port; no hardware enumeration.')
