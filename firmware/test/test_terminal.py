"""Offline GUI callbacks with fake serial; never enumerate/connect a physical port."""
import importlib.util
import json
from pathlib import Path
import tempfile
import sys
import time
import tkinter as tk

root_dir = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root_dir / 'tools'))
spec = importlib.util.spec_from_file_location('locker_terminal', root_dir / 'tools/locker_terminal.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class FakeSerial:
    def __init__(self, **kwargs):
        self.is_open = False
        self.in_waiting = 0
        self.writes = []

    def open(self):
        self.is_open = True

    def close(self):
        self.is_open = False

    def read(self, count):
        time.sleep(0.02)
        return b''

    def write(self, data):
        self.writes.append(data)
        return len(data)


module.serial.Serial = FakeSerial
module.list_ports.comports = lambda: []
with tempfile.TemporaryDirectory(dir=root_dir / 'test/output') as logs:
    root = tk.Tk()
    root.withdraw()
    app = module.LockerTerminal(root, 'FAKE', log_dir=logs)
    deadline = time.monotonic() + 0.65
    while time.monotonic() < deadline:
        root.update()
        time.sleep(0.02)
    connection = app.serial
    assert connection.writes == [b'STATUS\n'], connection.writes
    assert not app.send('OPEN 1 before STATUS confirmed')
    app.inbox.put((connection, 'line', json.dumps(dict(
        type='status', schema_version=1, device_id='uts-locker-esp32-01',
        locker_id=1, physical_locker=True))))
    app.drain()
    assert app.link_ready
    app.send('HELP')
    app.send('OPEN 1 deliberately requested offline test')
    before = len(connection.writes)
    app.send('x' * 256)
    app.send('STATUS\nOPEN 1 injected')
    app.send('STATUS\x00OPEN')
    assert len(connection.writes) == before
    assert connection.writes[-1] == b'OPEN 1 deliberately requested offline test\n'

    def status(**changes):
        message = dict(type='status', schema_version=1, device_id='uts-locker-esp32-01',
                       locker_id=1, physical_locker=True, occupancy_status='OCCUPIED',
                       parcel_count=1, student_id='15DEMO00001', distance_valid=True,
                       distance_cm=5.0, raw_distance_cm=5.0, servo_moving=False, busy=False,
                       storage_healthy=True, reader_online=True, servo_calibrated=True,
                       pending_command_id='', error_code='SENSOR_UNAVAILABLE',
                       operation_state='RECOVERY_REQUIRED')
        message.update(changes)
        return message

    def begin_clear():
        assert app.clear_state is None
        app.clear_button.invoke()
        assert connection.writes[-1] == b'STATUS\n'
        assert app.clear_state is not None

    def stable(message):
        app.on_device_message(message)
        app.clear_state['stable_since'] -= 5.1
        app.on_device_message(message)

    begin_clear()
    app.on_device_message(status(error_code='OK', operation_state='IDLE'))
    assert app.clear_state is None and 'Ready' in app.clear_hint.get()

    for changes in [dict(servo_moving=True), dict(busy=True), dict(storage_healthy=False),
                    dict(reader_online=False), dict(servo_calibrated=False),
                    dict(pending_command_id='pending-deposit'), dict(student_id='unknown'),
                    dict(device_id='different-device'), dict(parcel_count=True),
                    dict(error_code='HARDWARE_ERROR')]:
        begin_clear()
        before = len(connection.writes)
        app.on_device_message(status(**changes))
        assert app.clear_state is None and len(connection.writes) == before, changes

    begin_clear()
    before = len(connection.writes)
    app.on_device_message(status())
    app.clear_state['stable_since'] -= 10
    app.on_device_message(status(distance_valid=False, distance_cm=None, raw_distance_cm=None))
    assert app.clear_state['stable_since'] is None
    app.on_device_message(status(distance_cm=5, raw_distance_cm=20))
    assert app.clear_state['stable_since'] is None and len(connection.writes) == before
    app.on_device_message(status(distance_cm=float('nan')))
    assert len(connection.writes) == before
    app.clear_state['deadline'] = time.monotonic() - 1
    app.poll_clear(app.clear_state['token'])
    assert app.clear_state is None and 'Not cleared' in app.clear_hint.get()

    # Reconcile preserves the actual occupied record, and never asserts a physical door state.
    begin_clear()
    stable(status())
    assert connection.writes[-1].endswith(b' RECONCILE 1 OCCUPIED 15DEMO00001 CONFIRM\n')
    token = app.clear_state['token']
    app.on_device_message(dict(type='ack', command_id='another-command', accepted=False, code='BUSY'))
    assert app.clear_state is not None
    app.on_device_message(dict(type='ack', command_id=token, accepted=False, code='CONDITION_NOT_CONFIRMED'))
    assert not app.clear_state['requested'] and app.clear_state['stable_since'] is None
    stable(status())
    app.on_device_message(dict(type='ack', command_id=token, accepted=False, code='RECOVERY_REQUIRED'))
    assert app.clear_state is None and 'Closed position checked' in app.clear_hint.get()
    assert not any(b'RECOVER 1 CLOSED' in x or b'RESET_DEMO' in x for x in connection.writes)

    # An unknown door state is asserted only after the operator explicitly checks the box.
    app.closed_confirmed.set(True)
    begin_clear()
    assert not app.closed_confirmed.get()
    stable(status())
    token = app.clear_state['token']
    app.on_device_message(dict(type='ack', command_id=token, accepted=False, code='RECOVERY_REQUIRED'))
    assert connection.writes[-1] == ('@' + token + '-door RECOVER 1 CLOSED CONFIRM\n').encode('ascii')
    app.on_device_message(dict(type='ack', command_id=token + '-door', accepted=True, code='OK'))
    app.on_device_message(status(error_code='OK', operation_state='IDLE'))
    assert app.clear_state is None

    begin_clear()
    stable(status())
    token = app.clear_state['token']
    app.on_device_message(dict(type='ack', command_id=token, accepted=True, code='OK'))
    assert connection.writes[-1] == b'STATUS\n' and app.clear_state is not None
    app.on_device_message(status(error_code='OK', operation_state='IDLE'))
    assert app.clear_state is None and 'Ready' in app.clear_hint.get()

    begin_clear()
    empty = status(occupancy_status='VACANT', parcel_count=0, student_id=None,
                   distance_cm=20, raw_distance_cm=20)
    stable(empty)
    assert connection.writes[-1].endswith(b' RECONCILE 1 VACANT CONFIRM\n')
    app.on_device_message(dict(empty, error_code='OK', operation_state='IDLE'))
    assert app.clear_state is None

    begin_clear()
    app.on_device_message(status())
    before = len(connection.writes)
    app.on_device_message(empty)
    assert app.clear_state is None and len(connection.writes) == before
    assert 'Assignment changed' in app.clear_hint.get()

    def begin_reset(closed=False):
        assert app.clear_state is None
        app.closed_confirmed.set(closed)
        app.reset_button.invoke()
        assert connection.writes[-1] == b'STATUS\n'
        assert app.clear_state['mode'] == 'reset'

    # The separate explicit reset button may change count0to1, but never moves the servo.
    begin_reset()
    app.on_device_message(empty)
    token = app.clear_state['token']
    assert connection.writes[-1] == ('@' + token + '-reset RESET_DEMO CONFIRM\n').encode('ascii')
    app.on_device_message(dict(type='ack', command_id=token + '-reset', accepted=True, code='OK'))
    assert app.clear_state is not None
    before = len(connection.writes)
    app.on_device_message(status())
    assert app.clear_state is None and len(connection.writes) == before
    assert 'Law / 1 parcel reset saved' in app.clear_hint.get()
    assert 'closed position' in app.clear_hint.get()

    for changes in [dict(busy=True), dict(servo_moving=True), dict(storage_healthy=False)]:
        begin_reset()
        before = len(connection.writes)
        app.on_device_message(status(**changes))
        assert app.clear_state is None and len(connection.writes) == before

    # Recovery can follow a reset only after explicit one-use closed-position confirmation
    # AND the usual valid matching sensor confirmation.
    begin_reset(closed=True)
    assert not app.closed_confirmed.get()
    app.on_device_message(status())
    token = app.clear_state['token']
    app.on_device_message(dict(type='ack', command_id=token + '-reset', accepted=True, code='OK'))
    stable(status())
    assert connection.writes[-1].endswith(b' RECONCILE 1 OCCUPIED 15DEMO00001 CONFIRM\n')
    app.on_device_message(dict(type='ack', command_id=token, accepted=False, code='RECOVERY_REQUIRED'))
    assert connection.writes[-1].endswith(b'-door RECOVER 1 CLOSED CONFIRM\n')
    app.on_device_message(dict(type='ack', command_id=token + '-door', accepted=True, code='OK'))
    app.on_device_message(status(error_code='OK', operation_state='IDLE'))
    assert app.clear_state is None and 'Law / 1 parcel reset saved' in app.clear_hint.get()

    before = len(connection.writes)
    app.on_device_message(dict(type='distance', valid=True, filtered_cm=12.8, raw_cm=12.8, timeouts=3))
    assert 'ABSENT (>8 cm)' in app.distance_hint.get() and '12.80' in app.distance_hint.get()
    app.on_device_message(dict(type='distance', valid=True, filtered_cm=8.8, raw_cm=7.9, timeouts=3))
    assert 'CHANGING' in app.distance_hint.get()
    app.on_device_message(dict(type='distance', valid=False, filtered_cm=None, raw_cm=None, timeouts=4))
    assert 'INVALID' in app.distance_hint.get() and len(connection.writes) == before
    app.distance_monitor = True
    app.on_device_message(dict(type='event', event_type='CLOSURE_INTERRUPTED'))
    assert connection.writes[-2:] == [b'STATUS\n', b'DISTANCE\n']
    app.distance_monitor = False

    # Explicit return button sends one bounded pulse only after a fresh guarded status.
    home_status = status(firmware_version='2.0.6', servo_gpio=3, boot_id='test-boot',
                         uptime_ms=10000, servo_pulse_count=0)
    def begin_home():
        assert app.home_state is None and app.clear_state is None
        app.home_button.invoke()
        assert connection.writes[-1] == b'STATUS\n' and app.home_state

    for changes in [dict(busy=True), dict(servo_moving=True), dict(storage_healthy=False),
                    dict(servo_calibrated=False), dict(servo_gpio=23),
                    dict(firmware_version='other'), dict(pending_command_id='pending'),
                    dict(firmware_version='2.0.7', servo_closed_us=1960),
                    dict(firmware_version='2.0.9', servo_closed_us=1960),
                    dict(error_code='HARDWARE_ERROR')]:
        begin_home()
        before = len(connection.writes)
        app.on_device_message(dict(home_status, **changes))
        assert app.home_state is None and len(connection.writes) == before, changes

    begin_home()
    app.on_device_message(dict(home_status, firmware_version='2.0.9', servo_closed_us=850))
    assert connection.writes[-1].endswith(b' SERVO_PULSE 1 850 CONFIRM\n')
    app.on_device_message(dict(type='ack', device_id='uts-locker-esp32-01', locker_id=1,
                               command_id=app.home_state['token'], accepted=False, code='BUSY'))
    assert app.home_state is None

    app.closed_confirmed.set(True)
    begin_home()
    assert not app.closed_confirmed.get()
    app.on_device_message(home_status)
    token = app.home_state['token']
    pulse = ('@' + token + ' SERVO_PULSE 1 850 CONFIRM\n').encode('ascii')
    assert connection.writes[-1] == pulse
    app.home_button.invoke()  # Disabled; no repeat.
    before = len(connection.writes)
    app.send('OPEN 1 conflicting')
    app.reset_law()
    assert len(connection.writes) == before
    app.on_device_message(dict(type='ack', device_id='uts-locker-esp32-01', locker_id=1,
                               command_id=token, accepted=True, code='OK'))
    app.on_device_message(dict(home_status, servo_pulse_count=24))
    assert app.home_state  # Accepted ack and PWM count alone cannot prove completion.
    def event(kind, seq, **changes):
        value = dict(type='event', device_id='uts-locker-esp32-01', locker_id=1,
                     event_type=kind, command_id=None, boot_id='test-boot',
                     sequence=seq, uptime_ms=10100)
        value.update(changes)
        return value
    app.on_device_message(event('CALIBRATION_PULSE_REQUESTED', 10))
    app.on_device_message(event('CALIBRATION_PULSE_FINISHED', 11, boot_id='old-boot'))
    assert not app.home_state['finished']
    app.on_device_message(event('CALIBRATION_PULSE_FINISHED', 11))
    app.on_device_message(dict(home_status, servo_pulse_count=24, servo_moving=True))
    assert app.home_state
    app.on_device_message(dict(home_status, servo_pulse_count=24))
    assert app.home_state is None and not app.closed_confirmed.get()
    assert 'PWM' in app.home_hint.get()
    assert connection.writes.count(pulse) == 1

    begin_home()
    app.on_device_message(home_status)
    app.on_device_message(dict(home_status, boot_id='new-boot'))
    assert app.home_state is None
    begin_home()
    app.home_state['deadline'] = time.monotonic() - 1
    app.poll_home(app.home_state['token'])
    assert app.home_state is None
    begin_home()
    app.on_device_message(home_status)
    app.send('STOP')
    assert connection.writes[-1] == b'STOP\n'
    app.on_device_message(event('OPERATOR_STOP', 12))
    assert app.home_state is None

    # Test LED is an explicit non-motor command; old firmware must not silently pass.
    before = len(connection.writes)
    app.led_button.invoke()
    app.on_device_message(home_status)
    assert app.led_test_state is None
    assert connection.writes[before:] == [b'STATUS\n']
    ready_led = dict(home_status, firmware_version='2.0.8', led_test_supported=True,
                     door_led_ready=True, door_led_red_gpio=16, door_led_green_gpio=23,
                     door_led_blinking=False, led_test_active=False)
    for changes in [dict(busy=True), dict(servo_moving=True), dict(pending_command_id='pending'),
                    dict(door_led_ready=False), dict(door_led_red_gpio=23),
                    dict(door_led_blinking=True), dict(device_id='other'), dict(led_test_active=True)]:
        before = len(connection.writes)
        app.led_button.invoke()
        app.on_device_message(dict(ready_led, **changes))
        assert app.led_test_state is None and connection.writes[before:] == [b'STATUS\n']
    before = len(connection.writes)
    app.led_button.invoke()
    app.on_device_message(ready_led)
    token = app.led_test_state['token']
    assert connection.writes[before:] == [b'STATUS\n', ('@' + token + ' TEST_LED\n').encode()]
    app.led_button.invoke()
    assert len(connection.writes) == before + 2
    ack_led = dict(type='ack', device_id='uts-locker-esp32-01', locker_id=1,
                   command_id=token, accepted=True, code='OK')
    app.on_device_message(ack_led)
    app.on_device_message(ready_led)
    assert app.led_test_state  # Ack/status alone is not completion.
    app.on_device_message(dict(type='led_test', device_id='uts-locker-esp32-01', locker_id=1,
                               command_id=token, phase='DONE'))
    app.on_device_message(ready_led)
    assert app.led_test_state is None
    assert all(x == b'STATUS\n' or x.endswith(b' TEST_LED\n') for x in connection.writes[before:])
    app.led_button.invoke()
    app.led_test_state['deadline'] = time.monotonic() - 1
    app.poll_led(app.led_test_state['token'])
    assert app.led_test_state is None
    # Run all 600 simulated seconds through real button callbacks and acknowledgments.
    before = len(connection.writes)
    original_monotonic = module.time.monotonic
    clock = [original_monotonic()]
    module.time.monotonic = lambda: clock[0]
    try:
        app.toggle_rfid_test()
        token = app.rfid_test_state['token']
        app.on_device_message(status())
        deadline = app.rfid_test_state['deadline']
        assert deadline == clock[0] + 600
        raw_status = json.dumps(status())
        app.append(raw_status, received=True)
        app.append('> STATUS')
        app.append('RFID WUPA | result=1 | bytes=0')
        app.append('CARD READ | UID=02:11:22:33')
        app.append('PROFILE VERIFIED | Name=Demo Student')
        visible = app.output.get('1.0', 'end')
        assert 'CARD READ' in visible and 'PROFILE VERIFIED' in visible
        assert 'schema_version' not in visible and '> STATUS' not in visible and 'WUPA' not in visible
        app.log.flush()
        assert raw_status in Path(app.log.name).read_text(encoding='utf-8')
        app.on_device_message(status(reader_online=False))
        assert app.rfid_test_state['drops'] == 1
        app.on_device_message(status())
        for elapsed in range(600):
            clock[0] = deadline - 600 + elapsed
            app.on_device_message(status())
            app.poll_rfid_test(token)
            app.on_device_message(dict(type='ack', device_id='uts-locker-esp32-01',
                                       command_id=token, accepted=True))
        assert app.rfid_test_state
        app.on_device_message(dict(type='rfid_diagnostic', device_id='uts-locker-esp32-01',
                                   profile_verified=True))
        assert app.rfid_test_state['verified'] == 1
        clock[0] = deadline
        app.poll_rfid_test(token)
        assert app.rfid_test_state is None
        diagnostic = ('@' + token + ' TEST_RFID\n').encode()
        assert connection.writes[before:].count(diagnostic) == 24
        assert all(c == b'STATUS\n' or c == diagnostic for c in connection.writes[before:])
        app.toggle_rfid_test()
        app.on_device_message(status(operation_state='IDLE'))
        assert app.rfid_test_state is None
        app.toggle_rfid_test()
        app.on_device_message(status())
        app.toggle_rfid_test()
        assert app.rfid_test_state is None
    finally:
        module.time.monotonic = original_monotonic
    # Changing connectors updates stale dropdowns only while disconnected, without
    # opening another port or silently replacing an active serial connection.
    from types import SimpleNamespace
    native_port = SimpleNamespace(device='COM8', vid=0x303A, pid=0x1001,
                                  serial_number='02:1A:B0:00:00:01')
    module.list_ports.comports = lambda: [native_port]
    before = len(connection.writes)
    app.port.set('COM7')
    app.refresh_ports()
    assert app.port.get() == 'COM7' and app.serial is connection
    connection.is_open = False
    app.refresh_ports()
    assert app.port.get() == 'COM8' and not connection.is_open
    assert len(connection.writes) == before
    connection.is_open = True
    app.follow_locker_usb = True
    app.closed_confirmed.set(True)
    app.inbox.put((connection, 'error', 'test unplug'))
    app.drain()
    assert not connection.is_open and app.serial is None and not app.link_ready
    assert not app.closed_confirmed.get()
    app.retry_after = 0
    app.watch_usb()
    replacement = app.serial
    assert replacement is not connection and replacement.port == 'COM8'
    app.inbox.put((connection, 'error', 'late error from old reader'))
    app.drain()
    assert app.serial is replacement and replacement.is_open
    app.check_link(replacement)
    assert replacement.writes == [b'STATUS\n']
    app.inbox.put((replacement, 'line', json.dumps(status())))
    app.drain()
    assert app.link_ready
    app.disconnect('test reconnect with silent firmware')
    app.retry_after = 0
    app.watch_usb()
    silent = app.serial
    for attempt in range(1, 6):
        app.check_link(silent, attempt)
    assert silent.writes == [b'STATUS\n'] * 4
    assert app.serial is None and not app.link_ready and not silent.is_open
    # Explicit recovery closes the reader, runs only identity/read-reset commands,
    # then waits for a fresh STATUS before declaring recovery complete.
    calls = []
    original_thread = module.threading.Thread
    original_run = module.subprocess.run
    class ImmediateThread:
        def __init__(self, target, **kwargs):
            self.target = target
        def start(self):
            self.target()
    def fake_run(command, **kwargs):
        calls.append(command)
        return SimpleNamespace(stdout=b'reset completed')
    module.threading.Thread = ImmediateThread
    module.subprocess.run = fake_run
    try:
        app.last_status = dict(busy=True)
        app.reset_usb()
        assert not calls
        app.last_status = None
        app.reset_usb()
        assert app.usb_reset_running and len(calls) == 2
        assert calls[0][-2:] == ['--port', 'COM8']
        assert calls[1][-1] == 'chip_id' and '--before' in calls[1]
        assert not any('write_flash' in c or 'erase_flash' in c for c in calls)
        app.poll_usb_reset()
        assert not app.usb_reset_running and app.usb_reset_pending_status
        assert not app.link_ready
    finally:
        module.threading.Thread = original_thread
        module.subprocess.run = original_run
    # Slow tuning: no startup motion; explicit init, bounded jog, completion and paired save.
    app.usb_reset_pending_status = False
    app.serial = replacement
    replacement.is_open = True
    app.link_ready = True
    panel = app.tuner
    actual_panel_message = panel.message
    panel.message = lambda m: actual_panel_message(dict({'device_id':'uts-locker-esp32-01','locker_id':1}, **m))
    writes_before = len(replacement.writes)
    panel.begin('jog', 1)
    assert len(replacement.writes) == writes_before
    panel.enabled.set(True)
    ready = status(servo_tune_supported=True, servo_endpoint_supported=True, servo_gpio=3, servo_tune_us=None,
                   boot_id='tune-boot', servo_closed_us=850, servo_open_us=1960)
    panel.begin('jog', 1)
    panel.message(ready)
    assert panel.active is None and '未知' in panel.hint.get()
    panel.begin('init')
    panel.message(ready)
    assert replacement.writes[-1].endswith(b'SERVO_PULSE 1 1500 CONFIRM\n')
    def tune_done(position, seq):
        token = panel.active['token']
        panel.message(dict(type='event',event_type='CALIBRATION_PULSE_REQUESTED',boot_id='tune-boot',sequence=seq))
        panel.message(dict(type='ack',command_id=token,accepted=True))
        panel.message(dict(type='status', **{k:v for k,v in ready.items() if k!='type'}, servo_pulse_count=24))
        assert panel.active is not None
        panel.message(dict(type='event',event_type='CALIBRATION_PULSE_FINISHED',boot_id='tune-boot',sequence=seq+1))
        panel.message(dict(ready,servo_tune_us=position))
        assert panel.active is None and panel.position == position
    tune_done(1500,100)
    panel.begin('jog',1)
    panel.message(dict(ready,servo_tune_us=1500))
    assert replacement.writes[-1].endswith(b'SERVO_TUNE 1 1610 CONFIRM\n')
    count=len(replacement.writes)
    panel.begin('jog',1)
    assert len(replacement.writes)==count
    assert not app.send('OPEN 1 blocked while tuning')
    tune_done(1610,102)
    panel.begin('closed');panel.message(dict(ready,servo_tune_us=850))
    assert panel.endpoints['closed']==850 and panel.active is None
    panel.begin('open');panel.message(dict(ready,servo_tune_us=1960))
    assert replacement.writes[-1].endswith(b'SERVO_CONFIG 1 850 1960 CONFIRM\n')
    token=panel.active['token']
    panel.message(dict(type='ack',command_id=token,accepted=True))
    assert panel.active is not None  # ACK alone is not persisted confirmation.
    panel.message(dict(ready,servo_closed_us=850,servo_open_us=1960))
    assert panel.active is None and '已保存' in panel.hint.get()
    saved = dict(ready, servo_closed_us=1170, servo_open_us=2050)
    panel.begin('test_open')
    panel.message(saved)
    assert panel.active is None and replacement.writes[-1] == b'STATUS\n'
    panel.begin('test_open')
    panel.message(dict(saved, servo_tune_us=1170))
    assert replacement.writes[-1].endswith(b'SERVO_ENDPOINT 1 OPEN CONFIRM\n')
    assert panel.active['deadline'] - time.monotonic() > 8.8
    assert '2050' in panel.saved_positions.get() and '1170' in panel.saved_positions.get()
    tune_done(2050, 104)
    assert '开门测试完成' in panel.hint.get()
    panel.begin('test_closed')
    panel.message(dict(saved, servo_tune_us=2050))
    assert replacement.writes[-1].endswith(b'SERVO_ENDPOINT 1 CLOSED CONFIRM\n')
    tune_done(1170, 106)
    assert '关门测试完成' in panel.hint.get()
    panel.enabled.set(False)
    mounted = dict(saved, servo_closed_us=2110, servo_open_us=1170,
                   servo_reference_supported=True)
    panel.begin('reference')
    panel.message(mounted)
    assert panel.active is None and replacement.writes[-1] == b'STATUS\n'
    app.closed_confirmed.set(True)
    panel.begin('reference')
    panel.message(mounted)
    assert replacement.writes[-1].endswith(b'SERVO_REFERENCE 1 2110 CONFIRM\n')
    token = panel.active['token']
    panel.message(dict(type='ack', command_id=token, accepted=True))
    panel.message(dict(mounted, servo_tune_us=2110))
    assert panel.active is None and not app.closed_confirmed.get()
    panel.begin('test_open')
    panel.message(dict(mounted, servo_tune_us=2110))
    assert replacement.writes[-1].endswith(b'SERVO_ENDPOINT 1 OPEN CONFIRM\n')
    tune_done(1170, 108)
    assert '开门测试完成' in panel.hint.get()
    panel.enabled.set(True)
    panel.reverse.set(False)
    panel.begin('jog',1);panel.message(dict(ready,servo_tune_us=2250))
    assert panel.active is None and '边界' in panel.hint.get()
    panel.begin('init');panel.message(ready)
    panel.active['deadline']=0
    panel.poll()
    assert panel.active is None and replacement.writes[-1]==b'STOP\n'
    panel.enabled.set(False)
    app.close()
    assert not replacement.is_open
print('PASS: interactive terminal fake-serial checks; automatic STATUS only, typed commands, input rejection, clean close; no device accessed.')
print('PASS: Clear error button; stable matching conditions, occupied/vacant record preservation, confirmation retry, timeout, busy/offline/unknown/pending guards; no motion/reset; door assertion only with one-use operator confirmation.')
print('PASS: separate Reset Law1parcel button; explicit reset, busy/storage guards, authoritative status, optional confirmed recovery, and live distance classification; no motor commands.')
print('PASS: Return servo button; guarded fresh status, one 850us/500ms pulse, no repeat/conflicting action, accepted ack plus matching boot/request/finish/PWM-stop confirmation, reboot/timeout/STOP handling; no physical port accessed.')
print('PASS: Test LED button; capability/device/pin/busy checks, one request, actual completion vs ack, timeout, and no motor/reset commands; fake serial only.')
print('PASS: USB removal, identity-matched reconnect, stale serial event rejection, and bounded STATUS retries for a silent port.')
print('PASS: RFID 600-second button timer, 24 diagnostic renewals, card counter, state guard and manual stop.')
print('PASS: slow tuning initialization/jog guards, repeat-click rejection, paired endpoint save confirmation, bounds and timeout STOP; fake serial only.')
