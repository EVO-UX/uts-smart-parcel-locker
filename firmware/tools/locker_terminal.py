"""Interactive single-reader USB terminal; connecting performs STATUS only."""
import os
import argparse
import json
import math
import subprocess
import sys
from datetime import datetime
from pathlib import Path
import queue
import threading
import time
import tkinter as tk
from tkinter import ttk
from tkinter.scrolledtext import ScrolledText
import serial
from serial.tools import list_ports
from servo_panel import ServoPanel


def is_locker_usb(port):
    return (port.vid == 0x303A and port.pid == 0x1001
            and (port.serial_number or '').replace(':', '').upper() == os.environ.get('LOCKER_USB_SERIAL', '021AB0000001').replace(':', '').replace('-', '').upper())


class LockerTerminal:
    def __init__(self, root, port, log_dir=None):
        self.root = root
        self.serial = None
        self.link_ready = False
        self.follow_locker_usb = port.upper() == 'AUTO'
        self.retry_after = 0.0
        self.on_first_connect = None
        self.usb_reset_running = False
        self.usb_reset_results = queue.Queue()
        self.usb_reset_pending_status = False
        self.stop_reader = threading.Event()
        self.inbox = queue.Queue()
        self.closing = False
        self.clear_state = None
        self.home_state = None
        self.led_test_state = None
        self.rfid_test_state = None
        self.distance_monitor = False
        self.last_status = None
        self.last_guidance_key = None
        self.last_guidance_time = 0
        root.title('UTS Smart Parcel Locker — USB Terminal')
        root.geometry('1200x880')
        root.protocol('WM_DELETE_WINDOW', self.close)
        top = ttk.Frame(root, padding=10)
        top.pack(fill='x')
        ttk.Label(top, text='Locker 01 · 115200 · trusted local USB',
                  font=('Segoe UI', 12, 'bold')).pack(side='left')
        available_ports = list(list_ports.comports())
        if port.upper() == 'AUTO':
            native = [p for p in available_ports if is_locker_usb(p)]
            port = native[0].device if len(native) == 1 else ''
        self.port = tk.StringVar(value=port)
        self.port_box = ttk.Combobox(top, textvariable=self.port,
                                    values=[p.device for p in available_ports], width=10,
                                    postcommand=self.refresh_ports)
        self.port_box.pack(side='right')
        ttk.Button(top, text='刷新串口', command=self.refresh_ports).pack(side='right', padx=3)
        self.connect_button = ttk.Button(top, text='Connect', command=self.connect)
        self.connect_button.pack(side='right', padx=10)
        self.usb_reset_button = ttk.Button(top, text='重启ESP / 恢复USB', command=self.reset_usb)
        self.usb_reset_button.pack(side='right', padx=3)
        actions = ttk.Frame(root, padding=(10, 0))
        actions.pack(fill='x')
        for label, command in [('STATUS', 'STATUS'), ('HELP', 'HELP'), ('INFO', 'INFO'),
                               ('DISTANCE', 'DISTANCE'), ('Preview TFT', 'TEST_TFT'),
                               ('RFID diagnostic', 'TEST_RFID'), ('STOP PWM', 'STOP')]:
            ttk.Button(actions, text=label, command=lambda c=command: self.send(c)).pack(side='left', padx=3)
        self.led_button = ttk.Button(actions, text='测试灯 / Test LED', command=self.test_led)
        self.led_button.pack(side='left', padx=3)
        rfid_row = ttk.Frame(root, padding=(10, 6, 10, 0))
        rfid_row.pack(fill='x')
        self.rfid_test_button = ttk.Button(rfid_row, text='RFID 测试 10 分钟',
                                           command=self.toggle_rfid_test)
        self.rfid_test_button.pack(side='left', padx=(0, 12))
        self.rfid_test_hint = tk.StringVar(value='持续记录读卡与掉线，10分钟后停止续订诊断。')
        ttk.Label(rfid_row, textvariable=self.rfid_test_hint, wraplength=800).pack(side='left')
        self.led_hint = tk.StringVar(value='灯测试：红灯1.5秒 → 绿灯1.5秒 → 红闪3秒；不转动舵机。')
        ttk.Label(root, textvariable=self.led_hint, padding=(10, 5, 10, 0), wraplength=1060).pack(fill='x')
        homing = ttk.Frame(root, padding=(10, 8, 10, 0))
        homing.pack(fill='x')
        self.home_button = ttk.Button(homing, text='舵机归位 / Return servo', command=self.home_servo)
        self.home_button.pack(side='left', padx=(0, 12))
        self.home_hint = tk.StringVar(value='850µs / 0.5秒：当前无负载关闭参考位；完成后停止PWM，需目测确认。')
        ttk.Label(homing, textvariable=self.home_hint, wraplength=850).pack(side='left')
        recovery = ttk.Frame(root, padding=(10, 10, 10, 0))
        recovery.pack(fill='x')
        ttk.Style(root).configure('ClearError.TButton', font=('Segoe UI', 11, 'bold'))
        self.clear_button = ttk.Button(recovery, text='解除错误 / Clear error',
                                       style='ClearError.TButton', command=self.clear_error)
        self.clear_button.pack(side='left', padx=(0, 12))
        self.clear_hint = tk.StringVar(value='Keeps the current parcel record. No servo movement.')
        ttk.Label(recovery, textvariable=self.clear_hint, wraplength=800).pack(side='left')
        confirmation = ttk.Frame(root, padding=(10, 4, 10, 0))
        confirmation.pack(fill='x')
        self.closed_confirmed = tk.BooleanVar(value=False)
        ttk.Checkbutton(confirmation, text='已确认关闭位置 / Closed position checked',
                        variable=self.closed_confirmed).pack(side='left')
        ttk.Label(confirmation, text='Only tick after checking the door or unloaded closed reference. One-use confirmation.',
                  wraplength=750).pack(side='left', padx=12)
        demo = ttk.Frame(root, padding=(10, 8, 10, 0))
        demo.pack(fill='x')
        self.reset_button = ttk.Button(demo, text='重置 Law 1件 / Reset Law: 1 parcel',
                                       style='ClearError.TButton', command=self.reset_law)
        self.reset_button.pack(side='left', padx=(0, 12))
        ttk.Label(demo, text='Resets the test assignment to Law / 15DEMO00001 / 1 parcel. Keeps calibration and history. No motion.',
                  wraplength=650).pack(side='left')
        self.distance_hint = tk.StringVar(value='Distance: press DISTANCE to read. Threshold: present <=8 cm; absent >8 cm.')
        ttk.Label(root, textvariable=self.distance_hint, padding=(10, 8, 10, 0),
                  font=('Segoe UI', 11, 'bold')).pack(fill='x')
        self.status = tk.StringVar(value='Disconnected. Connecting sends STATUS only.')
        ttk.Label(root, textvariable=self.status, padding=10).pack(fill='x')
        self.next_step = tk.StringVar(value='下一步：连接ESP后查看当前状态。旧错误日志会保留，不代表设备现在仍有错误。')
        ttk.Label(root, textvariable=self.next_step, padding=(10, 0, 10, 8),
                  wraplength=1060, foreground='#8B4513').pack(fill='x')
        self.output = ScrolledText(root, state='disabled', wrap='word', bg='#101820',
                                  fg='#d3f0dd', font=('Consolas', 10), height=8)
        bottom = ttk.Frame(root, padding=10)
        bottom.pack(side='bottom', fill='x')
        self.command = tk.StringVar()
        self.entry = ttk.Entry(bottom, textvariable=self.command, font=('Consolas', 12))
        self.entry.pack(side='left', fill='x', expand=True)
        self.entry.bind('<Return>', lambda event: self.submit())
        ttk.Button(bottom, text='Send', command=self.submit).pack(side='right', padx=8)
        ttk.Label(root, text='DEPOSIT / OPEN / CLOSE / SERVO_PULSE / TEST_SERVO move the motor. '
                            'Closing this terminal does not stop an active device session.',
                  padding=(10, 0, 10, 10), wraplength=1060).pack(side='bottom', fill='x')
        # Reserve input controls before allocating remaining height to the log.
        self.output.pack(fill='both', expand=True, padx=10)
        self.tuner = ServoPanel(self, root)
        logs = Path(log_dir) if log_dir else Path(__file__).resolve().parents[1] / 'logs'
        logs.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        self.log = (logs / (stamp + '_interactive.log')).open('w', encoding='utf-8', buffering=1)
        self.json_log = (logs / (stamp + '_device.jsonl')).open('w', encoding='utf-8', buffering=1)
        self.root.after(50, self.drain)
        if self.follow_locker_usb:
            self.root.after(250, self.watch_usb)
        else:
            self.root.after(250, self.connect)

    def append(self, line, received=False):
        message = f'[{datetime.now():%H:%M:%S}] {line}\n'
        self.log.write(message)
        if received and line.startswith('{'):
            self.json_log.write(line + '\n')
        if self.rfid_test_state:
            if line.startswith('RFID HEALTH FAIL'):
                line = '[NFC] 读卡器通信校验失败。'
            elif not line.startswith(('CARD READ', 'PROFILE ', '[NFC]', '[RFID 10分钟]')):
                return
            message = f'[{datetime.now():%H:%M:%S}] {line}\n'
        self.output.configure(state='normal')
        self.output.insert('end', message)
        self.output.see('end')
        self.output.configure(state='disabled')

    def refresh_ports(self):
        ports = list(list_ports.comports())
        self.port_box.configure(values=[p.device for p in ports])
        if self.serial and self.serial.is_open:
            return
        native = [p for p in ports if is_locker_usb(p)]
        if len(native) == 1 and self.port.get() not in [p.device for p in ports]:
            previous = self.port.get()
            self.port.set(native[0].device)
            self.append(f'串口已更新：{previous or "未选择"} → {native[0].device}（已核对ESP原生USB身份）；点击Connect连接。')

    def watch_usb(self):
        if self.closing or not self.follow_locker_usb:
            return
        if self.usb_reset_running:
            self.root.after(750, self.watch_usb)
            return
        try:
            ports = list(list_ports.comports())
        except OSError:
            ports = None
        if ports is not None:
            matching = [p.device for p in ports if is_locker_usb(p)]
            if self.serial and self.serial.is_open and self.follow_locker_usb:
                if self.serial.port not in matching:
                    self.disconnect('Windows 已找不到原来的 ESP 串口。')
            if not self.serial and len(matching) == 1 and time.monotonic() >= self.retry_after:
                self.port.set(matching[0])
                self.connect(automatic=True)
        self.root.after(750, self.watch_usb)

    def connect(self, automatic=False):
        if self.usb_reset_running:
            return
        if self.serial and self.serial.is_open:
            return
        self.retry_after = time.monotonic() + 3
        self.refresh_ports()
        port = self.port.get().strip()
        if not port:
            self.status.set('等待 ESP USB 连接。')
            return
        try:
            connection = serial.Serial(port=None, baudrate=115200, timeout=0.1, write_timeout=0.3)
            connection.dtr = False
            connection.rts = False
            connection.port = port
            connection.open()
        except (serial.SerialException, ValueError) as exc:
            self.append(f'Connection failed: {exc}')
            return
        self.serial = connection
        device = next((p for p in list_ports.comports() if p.device == connection.port), None)
        if self.follow_locker_usb and not automatic and device and not is_locker_usb(device):
            # Honor a manual port selection. Only follow the identified locker ESP.
            self.follow_locker_usb = False
        if device and device.vid == 0x1A86:
            self.append('当前连接CH343串口桥/COM孔。主固件指令使用原生USB孔；若无STATUS回复，请把线换到板上USB孔后重新连接，勿将UART口识别当作同一设备验证。')
        self.stop_reader = threading.Event()
        self.connect_button.configure(state='disabled')
        self.status.set(f'{port} 已打开，等待 ESP 的 STATUS 回复…')
        threading.Thread(target=self.reader, args=(connection, self.stop_reader), daemon=True).start()
        self.root.after(300, lambda: self.check_link(connection))
        self.entry.focus_set()

    def check_link(self, connection, attempt=1):
        if self.closing or self.serial is not connection or self.link_ready:
            return
        if attempt > 4:
            self.disconnect('串口已出现，但 ESP 没有回复 STATUS。')
            self.retry_after = time.monotonic() + 10
            self.next_step.set('ESP 持续没有回复时，可点击「重启ESP / 恢复USB」。此操作会重启控制器。')
            return
        if self.send('STATUS'):
            self.root.after(1250, lambda: self.check_link(connection, attempt + 1))

    def reader(self, connection, stop):
        pending = bytearray()
        try:
            while not stop.is_set():
                pending.extend(connection.read(connection.in_waiting or 1))
                while b'\n' in pending:
                    raw, _, rest = pending.partition(b'\n')
                    pending = bytearray(rest)
                    self.inbox.put((connection, 'line', raw.rstrip(b'\r').decode('utf-8', 'replace')))
                if len(pending) > 16384:
                    pending.clear()
                    self.inbox.put((connection, 'line', '[Host discarded an overlong output line]'))
        except (OSError, serial.SerialException) as exc:
            self.inbox.put((connection, 'error', str(exc)))

    def send(self, command):
        if self.usb_reset_running:
            self.append('正在恢复 USB，请等待 ESP 重新连接。')
            return False
        if not self.serial or not self.serial.is_open:
            self.append('Not connected.')
            return False
        if len(command.encode('utf-8')) > 255 or '\n' in command or '\r' in command or '\x00' in command:
            self.append('Rejected locally: one line, at most255 UTF-8 bytes, no NUL.')
            return False
        if not self.link_ready and command not in ('STATUS', 'STOP'):
            self.append('等待 ESP 状态确认，请连接成功后再发送。')
            return False
        if hasattr(self, 'tuner') and (self.tuner.enabled.get() or self.tuner.active):
            if command not in ('STATUS', 'STOP', 'INFO', 'HELP', 'DISTANCE', self.tuner.expected):
                self.append('调校模式只允许查询、STOP及调校面板操作；请先退出调校再刷卡测试。')
                return False
        if command == 'STOP' and hasattr(self, 'tuner'):
            self.tuner.invalidate('已请求STOP；当前位置未知，需要重新初始化。')
        if self.rfid_test_state:
            diagnostic = '@' + self.rfid_test_state['token'] + ' TEST_RFID'
            if command not in ('STATUS', 'INFO', 'HELP', 'DISTANCE', 'STOP', diagnostic):
                self.append('RFID长时间测试中，请先点停止测试再执行其他操作。')
                return False
        if self.home_state:
            allowed = ('STATUS', 'INFO', 'HELP', 'DISTANCE', 'STOP', 'MONITOR_DISTANCE OFF')
            own_pulse = '@' + self.home_state['token'] + ' SERVO_PULSE 1 850 CONFIRM'
            if command not in allowed and command != own_pulse:
                self.append('归位期间只允许查询或STOP；请等待定位结束。')
                return False
        try:
            self.serial.write((command + '\n').encode('utf-8'))
            self.append('> ' + command)
            return True
        except (OSError, serial.SerialException) as exc:
            self.inbox.put((self.serial, 'error', str(exc)))
            return False

    def toggle_rfid_test(self):
        if self.rfid_test_state:
            self.finish_rfid_test('已停止。')
            return
        if not self.link_ready or not self.serial or not self.serial.is_open:
            self.rfid_test_hint.set('请先连接 ESP，并等待 STATUS 回复。')
            return
        if self.home_state or self.clear_state or self.led_test_state or self.usb_reset_running:
            self.rfid_test_hint.set('请等待当前操作结束。')
            return
        self.rfid_test_state = dict(token='rfid-' + format(time.time_ns(), 'x'),
                                    deadline=None, last_status=time.monotonic(),
                                    next_query=time.monotonic() + 2, next_diagnostic=0,
                                    ack_deadline=None, verified=0, online=None, drops=0)
        self.output.configure(state='normal')
        self.output.delete('1.0', 'end')
        self.output.configure(state='disabled')
        self.rfid_test_button.configure(text='停止 RFID 测试')
        for button in (self.home_button, self.clear_button, self.reset_button, self.led_button):
            button.configure(state='disabled')
        self.rfid_test_hint.set('正在确认当前状态…')
        self.append('[RFID 10分钟] 请求开始，等待新的 STATUS。')
        self.send('STATUS')
        token = self.rfid_test_state['token']
        self.root.after(1000, lambda: self.poll_rfid_test(token))

    def finish_rfid_test(self, reason):
        if not self.rfid_test_state:
            return
        count = self.rfid_test_state['verified']
        drops = self.rfid_test_state['drops']
        self.rfid_test_state = None
        self.rfid_test_button.configure(text='RFID 测试 10 分钟')
        for button in (self.home_button, self.clear_button, self.reset_button, self.led_button):
            button.configure(state='normal')
        text = f'{reason} 验证成功{count}次，观察到掉线{drops}次。设备诊断输出最多再持续30秒。'
        self.rfid_test_hint.set(text)
        self.append('[RFID 10分钟] ' + text)

    def poll_rfid_test(self, token):
        state = self.rfid_test_state
        if self.closing or not state or state['token'] != token:
            return
        now = time.monotonic()
        if state['deadline'] is not None and now >= state['deadline']:
            self.finish_rfid_test('10分钟测试结束。')
            return
        if now - state['last_status'] > 6 or (
                state['ack_deadline'] is not None and now >= state['ack_deadline']):
            self.finish_rfid_test('ESP 没有及时回复，测试中断。')
            return
        if now >= state['next_query']:
            state['next_query'] = now + 2
            self.send('STATUS')
        if state['deadline'] is not None and now >= state['next_diagnostic']:
            state['next_diagnostic'] = now + 25
            state['ack_deadline'] = now + 4
            self.send('@' + token + ' TEST_RFID')
        if state['deadline'] is not None:
            remaining = max(0, math.ceil(state['deadline'] - now))
            self.rfid_test_hint.set(f'剩余 {remaining // 60:02d}:{remaining % 60:02d}，'
                                    f'NFC{"在线" if state["online"] else "离线"}，'
                                    f'验证成功 {state["verified"]} 次，掉线 {state["drops"]} 次。')
        self.root.after(1000, lambda: self.poll_rfid_test(token))

    def on_rfid_test_message(self, message):
        state = self.rfid_test_state
        if not state or message.get('device_id') != 'uts-locker-esp32-01':
            return
        if message.get('type') == 'status':
            if (message.get('schema_version') != 1 or message.get('locker_id') != 1
                    or message.get('physical_locker') is not True
                    or message.get('operation_state') != 'RECOVERY_REQUIRED'
                    or message.get('busy') or message.get('servo_moving')
                    or message.get('pending_command_id')):
                self.finish_rfid_test('当前状态不适合单独读卡测试。')
                return
            state['last_status'] = time.monotonic()
            online = message.get('reader_online') is True
            if online != state['online']:
                if state['online'] is True and not online:
                    state['drops'] += 1
                state['online'] = online
                self.append('[NFC] 读卡器' + ('在线，请刷卡。' if online else '离线，等待恢复。'))
            if state['deadline'] is None:
                state['deadline'] = time.monotonic() + 600
                self.append('[RFID 10分钟] 已开始，请刷卡。')
        elif message.get('type') == 'ack' and message.get('command_id') == state['token']:
            if message.get('accepted') is not True:
                self.finish_rfid_test('ESP 拒绝诊断指令。')
            else:
                state['ack_deadline'] = None
        elif message.get('type') == 'rfid_diagnostic' and message.get('profile_verified') is True:
            state['verified'] += 1

    def home_servo(self):
        """One explicit, bounded pulse to the operator-verified unloaded reference."""
        if self.home_state or self.clear_state or self.led_test_state:
            return
        if not self.serial or not self.serial.is_open:
            self.home_hint.set('请先连接ESP，再点击舵机归位。')
            return
        self.closed_confirmed.set(False)
        self.home_state = dict(token='home-' + format(time.time_ns(), 'x'),
                               deadline=time.monotonic() + 6, sent=False,
                               accepted=False, finished=False, boot=None, pulses=None,
                               requested_sequence=None, uptime=None)
        for button in (self.home_button, self.clear_button, self.reset_button):
            button.configure(state='disabled')
        self.home_hint.set('正在读取设备状态；只归位一次，不更改包裹记录。')
        token = self.home_state['token']
        if self.send('STATUS'):
            self.root.after(250, lambda: self.poll_home(token))
        else:
            self.finish_home('未发送归位指令，请检查连接。')

    def finish_home(self, message):
        self.home_state = None
        for button in (self.home_button, self.clear_button, self.reset_button):
            button.configure(state='normal')
        self.home_hint.set(message)
        self.append('[舵机归位] ' + message)

    def poll_home(self, token):
        state = self.home_state
        if self.closing or not state or state['token'] != token:
            return
        if time.monotonic() >= state['deadline']:
            self.finish_home('未收到完整结束确认，不自动重试。请检查实物；500ms指令会自行停止PWM。')
            return
        if not self.send('STATUS'):
            self.finish_home('连接中断，归位结果未知，请检查实物；不会自动重试。')
            return
        self.root.after(250, lambda: self.poll_home(token))

    def on_home_message(self, message):
        state = self.home_state
        if not state:
            return
        if message.get('device_id') != 'uts-locker-esp32-01' or message.get('locker_id') != 1:
            return
        if message.get('type') == 'ack' and message.get('command_id') == state['token']:
            if message.get('accepted') is True:
                state['accepted'] = True
                self.home_hint.set('850µs定位已接受，等待500ms结束及PWM停止确认…')
            else:
                self.finish_home('设备拒绝归位：' + str(message.get('code')) + '；未完成归位。')
            return
        if message.get('type') == 'event':
            if message.get('event_type') == 'OPERATOR_STOP':
                self.finish_home('已中断归位；请检查实物位置。')
            # Firmware2.0.6 raw-pulse events omit command_id. Correlate the ordered
            # request/finish pair with this boot and the fresh pre-request uptime.
            elif (state['sent'] and message.get('boot_id') == state['boot']
                  and message.get('event_type') == 'CALIBRATION_PULSE_REQUESTED'
                  and type(message.get('sequence')) is int
                  and isinstance(message.get('uptime_ms'), (int, float))
                  and message['uptime_ms'] >= state['uptime']):
                state['requested_sequence'] = message['sequence']
            elif (message.get('event_type') == 'CALIBRATION_PULSE_FINISHED'
                  and state['requested_sequence'] is not None
                  and message.get('sequence') == state['requested_sequence'] + 1
                  and message.get('boot_id') == state['boot']):
                state['finished'] = True
                self.send('STATUS')
            return
        if message.get('type') != 'status':
            return
        if not state['sent']:
            if (message.get('schema_version') != 1 or message.get('physical_locker') is not True
                    or message.get('firmware_version') not in ('2.0.6', '2.0.7', '2.0.8', '2.0.9') or message.get('servo_gpio') != 3
                    or (message.get('firmware_version') in ('2.0.7', '2.0.8', '2.0.9') and message.get('servo_closed_us') != 850)
                    or message.get('servo_calibrated') is not True):
                self.finish_home('设备/固件/校准不符合当前850µs无负载参考，未发送归位指令。')
                return
            if (message.get('busy') is not False or message.get('servo_moving') is not False
                    or message.get('pending_command_id')):
                self.finish_home('存在运行中或未完成的操作；先查看STATUS，必要时STOP后处理。未发送归位。')
                return
            if (message.get('storage_healthy') is not True
                    or message.get('error_code') in ('HARDWARE_ERROR', 'STORAGE_ERROR', 'CALIBRATION_REQUIRED')):
                self.finish_home('硬件/存储/校准异常，请先处理；未发送归位指令。')
                return
            if (not message.get('boot_id') or type(message.get('servo_pulse_count')) is not int
                    or not isinstance(message.get('uptime_ms'), (int, float))):
                self.finish_home('缺少启动和PWM诊断数据；未发送归位指令。')
                return
            state.update(sent=True, boot=message['boot_id'], pulses=message['servo_pulse_count'],
                         uptime=message['uptime_ms'])
            if not self.send('@' + state['token'] + ' SERVO_PULSE 1 850 CONFIRM'):
                self.finish_home('发送结果未知，请检查实物；不会自动重试。')
        elif message.get('boot_id') != state['boot']:
            self.finish_home('ESP在归位期间重启，结果未知；不会自动重试。')
        elif (state['accepted'] and state['finished'] and message.get('servo_moving') is False
              and message.get('busy') is False
              and type(message.get('servo_pulse_count')) is int
              and message['servo_pulse_count'] > state['pulses']):
            self.finish_home('定位指令已结束，PWM已停止。请目测已回关闭起点，再勾选“已确认关闭位置”并解除错误。')

    def finish_clear(self, message):
        state = self.clear_state
        label = 'Reset Law' if state and state.get('mode') == 'reset' else 'Clear error'
        if state and state.get('mode') == 'reset' and state.get('reset_done'):
            message = 'Law / 1 parcel reset saved. ' + message
        self.clear_state = None
        self.clear_button.configure(state='normal')
        self.reset_button.configure(state='normal')
        self.clear_hint.set(message)
        self.append('[' + label + '] ' + message)
        self.print_guidance(reason=message, force=True)

    def recovery_steps(self):
        """Local operator guidance based on the latest real status, never an action."""
        if not self.serial or not self.serial.is_open:
            return ['请用USB把ESP接回电脑；仅接充电宝时，电脑按钮无法发送指令。',
                    '在窗口选择正确COM口，点Connect；连接后再点解除错误。']
        s = self.last_status
        if not s:
            return ['先点击STATUS读取当前状态，再点击解除错误。']
        if s.get('servo_moving') or s.get('busy'):
            return ['当前流程正在执行，请先完成取件/存件。',
                    '只有需要中断时才点STOP PWM；中断后须先让舵机归位并确认关闭位置。']
        if not s.get('storage_healthy') or s.get('error_code') == 'STORAGE_ERROR':
            return ['存储故障尚未解决，点击INFO查看信息；不要通过反复重置覆盖记录。']
        if not s.get('reader_online'):
            return ['RC522尚未在线：断电核对3.3V/GND、CS10、CLK6、MOSI7、MISO2、RST11。',
                    '接好后等读卡器恢复，再点击解除错误。']
        if not s.get('servo_calibrated') or s.get('error_code') == 'CALIBRATION_REQUIRED':
            return ['尚未完成舵机校准。先完成关闭/打开参考位校准，再解除；重置包裹不会代替校准。']
        if s.get('error_code') == 'HARDWARE_ERROR':
            return ['点击INFO检查是哪项硬件初始化/输出失败；修复后再解除，不要先刷卡。']
        present = s.get('parcel_count') == 1
        target = '把书/平板固定在探头正前方5-6cm' if present else '把空柜背景板固定在探头前15-20cm（必须大于8cm）'
        values = (s.get('distance_cm'), s.get('raw_distance_cm'))
        valid = s.get('distance_valid') is True and all(
            isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
            and 2 <= v <= 400 for v in values)
        if not valid:
            return ['没有有效回波：' + target + '，平面正对两个圆探头。',
                    '等待实时距离有效并稳定至少5秒，再点解除错误。',
                    '仍无回波时先断电，再检查VCC到5V、GND、TRIG21、ECHO经电阻分压到22。']
        if not all((v <= 8) == present for v in values):
            return [f'当前记录为{1 if present else 0}件；原始/过滤距离为{values[1]:.2f}/{values[0]:.2f}cm，与记录不一致。',
                    target + '并保持至少5秒；舵盘和手不要经过探头前方。',
                    '避开8cm临界位置；稳定后再点解除错误。要改成Law有1件时，点独立的重置Law1件按钮。']
        if s.get('pending_command_id'):
            return ['存在未完成操作。先检查实物和日志；解除错误不会偷偷取消它。',
                    '若明确要放弃这次演示并恢复Law1件，可点击重置Law1件；该按钮不负责机械归位。']
        if s.get('error_code') == 'OK' and s.get('operation_state') == 'IDLE':
            return [f'设备当前正常：IDLE / OK，包裹数量{ s.get("parcel_count", "?") }件。旧日志会保留，不代表现在仍报错。',
                    '保持当前测试物体位置。可刷Law卡开始取件；拿走物体后仍须保留远处背景回波。']
        return ['先检查舵机是否已回到关闭起点；还在半途时不要勾选位置确认。',
                '确认实物已归位后，勾选“已确认关闭位置”，再点解除错误。',
                target + '并保持至少5秒，等顶部显示当前状态IDLE / OK。']

    def print_guidance(self, reason=None, force=False):
        s = self.last_status or {}
        steps = self.recovery_steps()
        self.next_step.set('下一步：' + ' '.join(steps))
        key = (s.get('error_code'), s.get('parcel_count'), tuple(steps))
        now = time.monotonic()
        if not force and (key == self.last_guidance_key or now - self.last_guidance_time < 5):
            return
        self.last_guidance_key = key
        self.last_guidance_time = now
        self.append('[中文操作提示]' + (' ' + reason if reason else ''))
        for i, step in enumerate(steps, 1):
            self.append(f'  {i}. {step}')

    def clear_error(self):
        self.start_recovery('clear')

    def reset_law(self):
        """Explicit operator-requested demo assignment reset, without motor commands."""
        self.start_recovery('reset')

    def start_recovery(self, mode):
        if self.clear_state or self.home_state or self.led_test_state:
            return
        if not self.serial or not self.serial.is_open:
            self.finish_clear('Connect the ESP first.')
            return
        token = mode + '-' + format(time.time_ns(), 'x')
        self.clear_state = dict(token=token, mode=mode, reset_sent=False, reset_done=False,
                                deadline=time.monotonic() + 25,
                                stable_since=None, last_seen=None, assignment=None,
                                requested=False, door_requested=False,
                                closed_confirmed=self.closed_confirmed.get(),
                                condition='Waiting for fresh device status.')
        self.closed_confirmed.set(False)
        self.clear_button.configure(state='disabled')
        self.reset_button.configure(state='disabled')
        self.clear_hint.set('Checking for the requested demo reset; no motion.' if mode == 'reset'
                            else 'Checking sensors and current record; servo remains stopped...')
        if self.send('STATUS'):
            self.root.after(500, lambda: self.poll_clear(token))
        else:
            self.finish_clear('Could not send STATUS. Check the connection.')

    def poll_clear(self, token):
        state = self.clear_state
        if self.closing or not state or state['token'] != token:
            return
        if time.monotonic() >= state['deadline']:
            self.finish_clear('Not cleared: ' + state['condition'])
            return
        if not self.send('STATUS'):
            self.finish_clear('Connection lost; no recovery completed.')
            return
        self.root.after(500, lambda: self.poll_clear(token))

    def test_led(self):
        if self.led_test_state or self.home_state or self.clear_state:
            return
        if not self.serial or not self.serial.is_open:
            self.led_hint.set('请先用USB连接ESP，选择COM端口并点击Connect。')
            self.append('[测试灯] 未连接ESP，未发送测试指令。')
            return
        self.led_test_state = dict(token='led-' + format(time.time_ns(), 'x'), sent=False,
                                   boot=None, accepted=False, done=False,
                                   deadline=time.monotonic() + 12)
        self.led_button.configure(state='disabled')
        self.led_hint.set('正在检查灯测试支持情况；不发送舵机或包裹重置指令。')
        token = self.led_test_state['token']
        if not self.send('STATUS'):
            self.finish_led('未能发送状态查询，请检查USB连接。')
            return
        self.root.after(500, lambda: self.poll_led(token))

    def finish_led(self, text):
        self.led_test_state = None
        self.led_button.configure(state='normal')
        self.led_hint.set(text)
        self.append('[测试灯] ' + text)

    def poll_led(self, token):
        state = self.led_test_state
        if self.closing or not state or state['token'] != token:
            return
        if time.monotonic() >= state['deadline']:
            self.finish_led('未收到测试结束确认，不自动重试；请检查ESP连接及固件版本。')
            return
        if not self.send('STATUS'):
            self.finish_led('USB连接中断，测试结果未知；不会自动重试。')
            return
        self.root.after(500, lambda: self.poll_led(token))

    def on_led_message(self, message):
        state = self.led_test_state
        if not state:
            return
        if message.get('device_id') != 'uts-locker-esp32-01' or message.get('locker_id') != 1:
            if message.get('type') == 'status':
                self.finish_led('设备身份不符，未发送灯测试。')
            return
        if message.get('type') == 'status':
            if not state['sent']:
                if message.get('schema_version') != 1 or message.get('physical_locker') is not True:
                    self.finish_led('状态格式不符，未发送灯测试。')
                    return
                if message.get('led_test_supported') is not True:
                    self.finish_led('ESP当前固件不支持灯测试，需要刷入2.0.8或兼容固件后再点击。')
                    return
                if (message.get('door_led_ready') is not True or
                        message.get('door_led_red_gpio') != 16 or message.get('door_led_green_gpio') != 23):
                    self.finish_led('灯驱动未就绪或引脚不符：R→TX/16，G→23，−→GND；未执行。')
                    return
                if (message.get('busy') is not False or message.get('servo_moving') is not False or
                        message.get('pending_command_id') or message.get('door_led_blinking') or
                        message.get('led_test_active') or not message.get('boot_id')):
                    self.finish_led('当前有活动/待恢复操作，请先完成处理；不打断开门流程。')
                    return
                state.update(sent=True, boot=message['boot_id'])
                if not self.send('@' + state['token'] + ' TEST_LED'):
                    self.finish_led('发送结果未知，请检查连接；不自动重试。')
            elif message.get('boot_id') != state['boot']:
                self.finish_led('ESP已重启，测试结果未知；不自动重试。')
            elif state['done'] and state['accepted'] and message.get('led_test_active') is False:
                self.finish_led('灯测试指令已结束并恢复状态灯。请目测确认红灯、绿灯和红闪是否正常。')
        elif message.get('type') == 'ack' and message.get('command_id') == state['token']:
            if message.get('accepted') is not True:
                self.finish_led('ESP拒绝灯测试：' + str(message.get('code')))
            else:
                state['accepted'] = True
                self.led_hint.set('测试中：红灯 → 绿灯 → 红闪，约6秒后恢复原状态。')
        elif message.get('type') == 'led_test' and message.get('command_id') == state['token']:
            if message.get('phase') == 'CANCELLED':
                self.finish_led('灯测试被其他操作中断，已恢复正常灯逻辑。')
            elif message.get('phase') == 'DONE':
                state['done'] = True
                self.send('STATUS')

    def on_device_message(self, message):
        self.tuner.message(message)
        self.on_rfid_test_message(message)
        self.on_led_message(message)
        self.on_home_message(message)
        if message.get('type') == 'status':
            self.last_status = message
            if message.get('servo_tune_supported'):
                self.home_button.configure(state='disabled')
                self.home_hint.set('旧快速归位已禁用，请使用下方慢速调校面板设置位置。')
            self.status.set(f'当前状态: {message.get("operation_state", "?")} | {message.get("occupancy_status", "?")} | '
                            f'包裹: {message.get("parcel_count", "?")} | 当前错误: {message.get("error_code", "?")}')
            self.print_guidance()
        if message.get('type') == 'event' and message.get('event_type') in (
                'DOOR_OPEN_COMMAND_COMPLETED', 'DOOR_CLOSING_COMMANDED', 'CLOSURE_INTERRUPTED',
                'PARCEL_COLLECTED', 'PARCEL_DEPOSITED', 'SENSOR_FAILURE', 'PARCEL_DISCREPANCY',
                'RECOVERY_COMPLETED', 'ASSIGNMENT_RECONCILED', 'OPERATOR_STOP',
                'CALIBRATION_PULSE_FINISHED', 'DEMO_RESET'):
            self.send('STATUS')
            if self.distance_monitor:
                self.send('DISTANCE')
        if message.get('type') == 'distance':
            cm, raw = message.get('filtered_cm'), message.get('raw_cm')
            if message.get('valid') and all(isinstance(v, (int, float)) and not isinstance(v, bool)
                                           and math.isfinite(v) for v in (cm, raw)):
                detected = ('CHANGING (raw/filter disagree)' if (cm <= 8) != (raw <= 8)
                            else 'PRESENT (<=8 cm)' if cm <= 8 else 'ABSENT (>8 cm)')
                self.distance_hint.set(f'Distance: {cm:.2f} cm | raw: {raw:.2f} cm | {detected} | timeouts: {message.get("timeouts", "?")}')
            else:
                self.distance_hint.set(f'Distance: INVALID / no fresh echo | timeouts: {message.get("timeouts", "?")}')
        state = self.clear_state
        if not state:
            return
        if message.get('type') == 'ack' and message.get('command_id') == state['token'] + '-reset':
            if not message.get('accepted'):
                self.finish_clear('Reset not completed: ' + str(message.get('code')))
            else:
                state['reset_done'] = True
                state['condition'] = 'Waiting for device confirmation of Law / 1 parcel.'
                self.send('STATUS')
            return
        if message.get('type') == 'ack' and message.get('command_id') in (state['token'], state['token'] + '-door'):
            code = message.get('code')
            if (code == 'RECOVERY_REQUIRED' and state['closed_confirmed'] and
                    not state['door_requested'] and message.get('command_id') == state['token']):
                state['door_requested'] = True
                state['condition'] = 'Waiting for recovery using your explicit closed-position confirmation.'
                if not self.send('@' + state['token'] + '-door RECOVER 1 CLOSED CONFIRM'):
                    self.finish_clear('Connection lost before confirmed-position recovery.')
            elif code == 'CONDITION_NOT_CONFIRMED':
                state.update(requested=False, stable_since=None,
                             condition='Sensor confirmation was interrupted; checking again.')
            elif not message.get('accepted'):
                reason = {
                    'RECOVERY_REQUIRED': 'Check the closed position, tick Closed position checked, then press Clear error again. No motor command was sent.',
                    'STORAGE_ERROR': 'Storage is unhealthy; repair it before recovery.',
                    'BUSY': 'The device is busy. Finish or stop that operation first.',
                }.get(code, str(code))
                self.finish_clear('Not cleared: ' + reason)
            else:
                self.send('STATUS')
            return
        if message.get('type') != 'status':
            return
        if (message.get('schema_version') != 1 or
                message.get('device_id') != 'uts-locker-esp32-01' or
                message.get('locker_id') != 1 or message.get('physical_locker') is not True):
            self.finish_clear('Unsupported device. No recovery command sent.')
            return
        if message.get('servo_moving') or message.get('busy'):
            self.finish_clear('Device is busy; this button does not interrupt or move the servo.')
            return
        if not message.get('storage_healthy'):
            self.finish_clear('Storage fault remains. Record preserved.')
            return
        if state.get('mode') == 'reset':
            if not state['reset_sent']:
                state['reset_sent'] = True
                state['condition'] = 'Waiting for confirmed demo reset.'
                if not self.send('@' + state['token'] + '-reset RESET_DEMO CONFIRM'):
                    self.finish_clear('Connection lost before reset delivery.')
                return
            if not state['reset_done']:
                return
            if (message.get('occupancy_status') != 'OCCUPIED' or message.get('parcel_count') != 1
                    or message.get('student_id') != '15DEMO00001'):
                return
            if not state['closed_confirmed']:
                self.finish_clear('To become ready, check the closed position, tick its box, then press Clear error. Servo stays stopped.')
                return
        if message.get('error_code') in ('HARDWARE_ERROR', 'STORAGE_ERROR', 'CALIBRATION_REQUIRED'):
            self.finish_clear('Hardware, storage or calibration repair is required. Inspect INFO; record preserved.')
            return
        if not message.get('reader_online'):
            self.finish_clear('RFID reader is offline. Check its power and connections.')
            return
        if not message.get('servo_calibrated'):
            self.finish_clear('Calibration is required; this button does not move the servo.')
            return
        if message.get('pending_command_id'):
            self.finish_clear('An interrupted operation is pending. Inspect it before recovery.')
            return
        occupancy, count = message.get('occupancy_status'), message.get('parcel_count')
        if type(count) is not int or (occupancy, count) not in (('OCCUPIED', 1), ('VACANT', 0)):
            self.finish_clear('Unknown assignment. Explicit reconciliation is required.')
            return
        student = message.get('student_id')
        if occupancy == 'OCCUPIED' and student != '15DEMO00001':
            self.finish_clear('Unknown student assignment. Record preserved.')
            return
        assignment = (occupancy, count, student)
        if state['assignment'] is None:
            state['assignment'] = assignment
        elif assignment != state['assignment']:
            self.finish_clear('Assignment changed during checking. Press Clear error again.')
            return
        if message.get('error_code') == 'OK' and message.get('operation_state') == 'IDLE':
            self.finish_clear('Ready: no error. Current parcel record preserved; no servo movement.')
            return
        if state['requested']:
            return
        now = time.monotonic()
        if state['last_seen'] is not None and now - state['last_seen'] > 1.2:
            state['stable_since'] = None
        state['last_seen'] = now
        values = (message.get('distance_cm'), message.get('raw_distance_cm'))
        valid = message.get('distance_valid') is True and all(
            isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
            and 2 <= v <= 400 for v in values)
        expected_present = occupancy == 'OCCUPIED'
        matches = valid and all((v <= 8) == expected_present for v in values)
        if not matches:
            state['stable_since'] = None
            if not valid:
                state['condition'] = 'No valid echo. Point the sensor at a flat target.'
            elif expected_present:
                state['condition'] = 'Record has 1 parcel: hold the test object at 5-6 cm. Assignment is kept.'
            else:
                state['condition'] = 'Record is empty: keep a valid background target farther than 8 cm.'
            self.clear_hint.set(state['condition'])
            return
        if state['stable_since'] is None:
            state['stable_since'] = now
        remaining = max(0, 5 - (now - state['stable_since']))
        self.clear_hint.set(f'Valid matching distance. Confirming for {remaining:.1f}s; no motion.')
        if remaining > 0:
            return
        command = ('RECONCILE 1 OCCUPIED 15DEMO00001 CONFIRM' if expected_present
                   else 'RECONCILE 1 VACANT CONFIRM')
        state['requested'] = True
        state['condition'] = 'Waiting for confirmed recovery status.'
        if not self.send('@' + state['token'] + ' ' + command):
            self.finish_clear('Could not send the recovery command. Check the connection.')

    def start_distance_monitor(self):
        if self.send('MONITOR_DISTANCE ON'):
            self.distance_monitor = True

    def submit(self):
        command = self.command.get().strip()
        if command:
            self.send(command)
            self.command.set('')

    def drain(self):
        for _ in range(200):
            try:
                connection, kind, line = self.inbox.get_nowait()
            except queue.Empty:
                break
            if self.serial is not connection:
                continue
            if kind == 'line':
                self.append(line, received=True)
                if line.startswith('{'):
                    try:
                        message = json.loads(line)
                    except (ValueError, TypeError):
                        continue
                    if isinstance(message, dict):
                        if not self.link_ready and (
                                message.get('type') == 'status'
                                and message.get('schema_version') == 1
                                and message.get('device_id') == 'uts-locker-esp32-01'
                                and message.get('locker_id') == 1
                                and message.get('physical_locker') is True):
                            self.link_ready = True
                            self.append(f'{connection.port} 通信已确认，收到 ESP 状态。')
                            if self.usb_reset_pending_status:
                                self.usb_reset_pending_status = False
                                self.append('USB 恢复完成，ESP 重启后已返回状态。')
                            if self.on_first_connect:
                                callback, self.on_first_connect = self.on_first_connect, None
                                self.root.after_idle(callback)
                        self.on_device_message(message)
            else:
                self.disconnect(line)
        if not self.closing:
            self.root.after(50, self.drain)

    def reset_usb(self):
        if self.rfid_test_state:
            self.finish_rfid_test('USB重启前停止测试。')
        if self.usb_reset_running:
            return
        devices = [p for p in list_ports.comports() if is_locker_usb(p)]
        if len(devices) != 1:
            self.append('未找到原来的 ESP USB 设备，请先接回板上的 USB 接口。')
            return
        s = self.last_status or {}
        if self.home_state or self.led_test_state or self.clear_state or s.get('busy') or s.get('servo_moving'):
            self.append('当前操作尚未结束，请等操作结束后恢复 USB。')
            return
        port = devices[0].device
        self.disconnect('操作员请求重启 ESP 以恢复 USB。')
        self.usb_reset_running = True
        self.usb_reset_pending_status = False
        self.usb_reset_button.configure(state='disabled')
        self.connect_button.configure(state='disabled')
        self.status.set('正在重启 ESP，等待 USB 重新出现…')
        self.append('正在核对设备身份并执行 USB 重启。')

        def worker():
            root = Path(__file__).resolve().parents[1]
            log_path = root / 'logs' / (datetime.now().strftime('%Y%m%d_%H%M%S') + '_usb_button_reset.log')
            python = Path(sys.executable).with_name('python.exe')
            options = dict(cwd=root, check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           timeout=20, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            try:
                log_path.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run([str(python), str(root / 'tools/check_device.py'), '--port', port], **options)
                result = subprocess.run(
                    [str(python), '-m', 'esptool', '--chip', 'esp32c6', '--port', port,
                     '--baud', '115200', '--before', 'usb_reset', '--after', 'hard_reset',
                     '--no-stub', '--connect-attempts', '2', 'chip_id'], **options)
                log_path.write_bytes(result.stdout)
                self.usb_reset_results.put((True, port, str(log_path)))
            except (OSError, subprocess.SubprocessError) as exc:
                details = getattr(exc, 'output', None) or str(exc).encode('utf-8')
                try:
                    log_path.write_bytes(details)
                except OSError:
                    self.usb_reset_results.put((False, port, str(exc)))
                else:
                    self.usb_reset_results.put((False, port, str(log_path)))

        threading.Thread(target=worker, daemon=True).start()
        self.root.after(100, self.poll_usb_reset)

    def poll_usb_reset(self):
        if self.closing:
            return
        try:
            success, port, path = self.usb_reset_results.get_nowait()
        except queue.Empty:
            self.root.after(100, self.poll_usb_reset)
            return
        self.usb_reset_running = False
        self.usb_reset_button.configure(state='normal')
        self.connect_button.configure(state='normal')
        self.retry_after = time.monotonic() + 1
        if success:
            self.usb_reset_pending_status = True
            self.port.set(port)
            self.status.set('ESP 重启已完成，等待设备返回 STATUS…')
            self.append('ESP 重启已完成，正在重新连接。日志 ' + path)
            if not self.follow_locker_usb:
                self.root.after(1500, self.connect)
        else:
            self.status.set('USB 恢复失败，请检查连接。')
            self.append('USB 恢复失败，请查看日志 ' + path)

    def disconnect(self, reason):
        self.tuner.invalidate('USB断开，调校参考已失效；不自动重试。')
        if self.rfid_test_state:
            self.finish_rfid_test('USB连接中断。')
        if self.home_state:
            self.finish_home('USB连接中断，归位结果未知；请检查实物，不会自动重试。')
        if self.led_test_state:
            self.finish_led('USB已断开，灯测试结果未知；不自动重试。')
        if self.clear_state:
            self.finish_clear('Disconnected; recovery did not complete.')
        self.append('Disconnected: ' + reason)
        self.stop_reader.set()
        connection, self.serial = self.serial, None
        if connection:
            try:
                connection.close()
            except OSError:
                pass
        self.link_ready = False
        self.last_status = None
        self.closed_confirmed.set(False)
        self.distance_hint.set('Distance: 等待新的测距结果。')
        self.retry_after = time.monotonic() + 1.5
        self.connect_button.configure(state='normal')
        self.status.set('USB 通信中断，等待重新连接。' if self.follow_locker_usb else 'USB 通信中断，请重新连接。')
        self.next_step.set('重新收到 ESP 状态后才能确认通信恢复。')

    def close(self):
        if (self.tuner.enabled.get() or self.tuner.active) and self.serial and self.serial.is_open:
            self.send('STOP')
        if self.rfid_test_state:
            self.finish_rfid_test('测试窗口关闭。')
        self.closing = True
        self.led_test_state = None
        self.clear_state = None
        self.home_state = None
        if self.distance_monitor and self.serial and self.serial.is_open:
            self.send('MONITOR_DISTANCE OFF')
        self.stop_reader.set()
        if self.serial:
            self.serial.close()
        self.log.close()
        self.json_log.close()
        self.root.destroy()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', default='auto')
    recovery = parser.add_mutually_exclusive_group()
    recovery.add_argument('--clear-error', action='store_true',
                          help='Explicitly run the no-motion Clear error action after connecting.')
    recovery.add_argument('--reset-law', action='store_true',
                          help='Explicitly reset the demo assignment to Law / 1 parcel after connecting.')
    parser.add_argument('--monitor-distance', action='store_true',
                        help='Explicitly enable read-only continuous distance diagnostics.')
    args = parser.parse_args()
    window = tk.Tk()
    terminal = LockerTerminal(window, args.port)
    def initial_actions():
        if args.monitor_distance:
            terminal.start_distance_monitor()
        if args.clear_error:
            terminal.clear_error()
        elif args.reset_law:
            terminal.reset_law()

    if args.clear_error or args.reset_law or args.monitor_distance:
        terminal.on_first_connect = initial_actions
    window.mainloop()
