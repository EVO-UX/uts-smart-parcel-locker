"""Supervised slow servo calibration. No movement on construction/reconnect."""
import time
import tkinter as tk
from tkinter import ttk


class ServoPanel:
    def __init__(self, app, parent):
        self.app = app
        self.active = None
        self.expected = None
        self.boot = None
        self.direction_boot = None
        self.position = None
        self.endpoints = {}
        self.enabled = tk.BooleanVar(value=False)
        self.reverse = tk.BooleanVar(value=False)
        self.saved_positions = tk.StringVar(value='等待 ESP 读取已保存位置')
        self.hint = tk.StringVar(value='先脱开机械负载。方向暂定，实物相反请勾选反转。首次初始化可能快速定位。')
        frame = ttk.LabelFrame(parent, text='舵机慢速调校 / Servo calibration', padding=6)
        frame.pack(fill='x', padx=10, pady=5, before=app.output)
        row = ttk.Frame(frame)
        row.pack(fill='x')
        ttk.Checkbutton(row, text='已脱开负载，进入调校', variable=self.enabled, command=self.mode_changed).pack(side='left')
        ttk.Checkbutton(row, text='方向反转', variable=self.reverse, command=self.reverse_changed).pack(side='left', padx=8)
        ttk.Button(row, text='无负载初始化 1500µs', command=lambda: self.begin('init')).pack(side='left', padx=4)
        ttk.Button(row, text='顺时针 ↻ 约10°', command=lambda: self.begin('jog', -1)).pack(side='left', padx=4)
        ttk.Button(row, text='逆时针 ↺ 约10°', command=lambda: self.begin('jog', 1)).pack(side='left', padx=4)
        row = ttk.Frame(frame)
        row.pack(fill='x', pady=(4,0))
        ttk.Button(row, text='设置开门位置', command=lambda: self.begin('open')).pack(side='left', padx=4)
        ttk.Button(row, text='设置关门位置', command=lambda: self.begin('closed')).pack(side='left', padx=4)
        ttk.Button(row, text='开门测试', command=lambda: self.begin('test_open')).pack(side='left', padx=(16,4))
        ttk.Button(row, text='关门测试', command=lambda: self.begin('test_closed')).pack(side='left', padx=4)
        ttk.Button(row, text='登记关门起点', command=lambda: self.begin('reference')).pack(side='left', padx=4)
        ttk.Button(row, text='立即停止', command=lambda: app.send('STOP')).pack(side='left', padx=4)
        ttk.Label(row, textvariable=self.saved_positions).pack(side='left', padx=8)
        ttk.Label(frame, textvariable=self.hint, wraplength=1050).pack(fill='x')

    def mode_changed(self):
        current = self.app.last_status or {}
        if self.enabled.get() and (current.get('operation_state') != 'RECOVERY_REQUIRED'
                                   or current.get('busy') or current.get('servo_moving')):
            self.enabled.set(False)
            self.hint.set('需要ESP处于恢复状态且舵机已停止，才能进入调校。')
            return
        for name in ('home_button','clear_button','reset_button','led_button','rfid_test_button'):
            getattr(self.app, name).configure(state='disabled' if self.enabled.get() else 'normal')
        if not self.enabled.get():
            self.app.send('STOP')
            self.invalidate('退出调校，PWM停止；重新初始化后才能微调。')

    def invalidate(self, reason):
        self.active = None
        self.expected = None
        self.position = None
        self.boot = None
        self.endpoints = {}
        self.saved_positions.set('等待 ESP 读取已保存位置')
        self.hint.set(reason)

    def reverse_changed(self):
        self.endpoints = {}
        self.hint.set('已交换顺/逆时针按钮方向；端点草稿已清除，请重新设置两端。')

    def begin(self, kind, direction=0):
        a = self.app
        if not self.enabled.get() and kind not in ('test_open', 'test_closed', 'reference'):
            self.hint.set('先脱开负载，再勾选进入调校。'); return
        if self.active or a.home_state or a.clear_state or a.led_test_state or a.rfid_test_state or a.usb_reset_running:
            self.hint.set('当前操作尚未结束，请勿连续点击。'); return
        if not a.link_ready:
            self.hint.set('等待ESP连接，未发送移动指令。'); return
        self.active = dict(kind=kind, direction=direction, token='tune-'+format(time.time_ns(),'x'),
                           phase='check', deadline=time.monotonic()+5, accepted=False,
                           finished=False, next_query=time.monotonic()+.3)
        a.send('STATUS')
        token = self.active['token']
        a.root.after(100, lambda: self.poll(token))

    def poll(self, token=None):
        s = self.active
        if not s or (token is not None and token != s['token']): return
        now = time.monotonic()
        if now >= s['deadline']:
            self.app.send('STOP')
            self.invalidate('未确认操作完成，已请求STOP；不自动重试。'); return
        if now >= s['next_query']:
            self.app.send('STATUS'); s['next_query'] = now+.35
        token = s['token']
        self.app.root.after(100, lambda: self.poll(token))

    def transmit(self, command, timeout=5, phase='run'):
        self.expected = '@'+self.active['token']+' '+command
        self.active.update(phase=phase, deadline=time.monotonic()+timeout)
        if not self.app.send(self.expected):
            self.invalidate('发送失败，请重新连接。')

    def message(self, m):
        if m.get('device_id') != 'uts-locker-esp32-01' or m.get('locker_id') != 1:
            return
        if m.get('type')=='event' and m.get('event_type')=='OPERATOR_STOP':
            self.invalidate('PWM已停止；当前位置未知，需要无负载初始化。'); return
        if m.get('type')=='status':
            if self.boot and m.get('boot_id') != self.boot:
                self.invalidate('ESP已重启，调校参考已失效。'); return
            self.boot = m.get('boot_id')
            closed, opened = m.get('servo_closed_us'), m.get('servo_open_us')
            if m.get('servo_calibrated') and type(closed) is int and type(opened) is int:
                self.saved_positions.set(f'已保存  开门 {opened} µs   关门 {closed} µs')
                if m.get('servo_reference_supported') and self.direction_boot != self.boot:
                    self.reverse.set(opened < closed)
                    self.direction_boot = self.boot
            else:
                self.saved_positions.set('ESP 尚无有效开关门标定')
        s = self.active
        if not s: return
        if m.get('type')=='ack' and m.get('command_id')==s['token']:
            if not m.get('accepted'):
                self.invalidate('ESP拒绝操作：'+str(m.get('code'))); return
            s['accepted']=True
            return
        if m.get('type')=='event' and m.get('boot_id')==self.boot:
            if m.get('event_type')=='CALIBRATION_PULSE_REQUESTED':
                s['request_seq']=m.get('sequence')
            if (m.get('event_type')=='CALIBRATION_PULSE_FINISHED'
                    and s.get('request_seq') is not None
                    and m.get('sequence')==s['request_seq']+1):
                s['finished']=True
        if m.get('type')!='status': return
        if s['phase']=='check':
            if (not m.get('servo_tune_supported') or m.get('servo_gpio')!=3
                    or m.get('operation_state')!='RECOVERY_REQUIRED'
                    or m.get('busy') or m.get('servo_moving') or m.get('pending_command_id')
                    or not m.get('storage_healthy')):
                self.active=None; self.hint.set('需要支持调校的新固件、恢复状态且无进行中的动作。'); return
            current=m.get('servo_tune_us')
            self.position=current if type(current) is int else None
            if s['kind']=='init':
                if self.position is not None:
                    self.active=None
                    self.hint.set('已有本次开机的指令参考，请直接慢速微调；不重复快速初始化。')
                    return
                self.endpoints={}
                s['target']=1500
                self.transmit('SERVO_PULSE 1 1500 CONFIRM')
            elif s['kind'] == 'reference':
                if not m.get('servo_reference_supported') or not m.get('servo_calibrated'):
                    self.active = None
                    self.hint.set('登记起点需要新版固件和已保存的关门位置。')
                    return
                if self.position is not None:
                    self.active = None
                    self.hint.set('已有本次开机的位置参考，可以直接点击开门或关门测试。')
                    return
                if not self.app.closed_confirmed.get():
                    self.active = None
                    self.hint.set('请先目测关门到位，勾选“已确认关闭位置”，再登记关门起点。')
                    return
                self.app.closed_confirmed.set(False)
                s['target'] = m['servo_closed_us']
                self.transmit(f'SERVO_REFERENCE 1 {s["target"]} CONFIRM', phase='reference')
            elif self.position is None:
                self.active=None
                self.hint.set('当前位置未知。门已关好时可登记关门起点，脱开负载时可初始化。')
            elif s['kind'] in ('test_open', 'test_closed'):
                if not m.get('servo_endpoint_supported') or not m.get('servo_calibrated'):
                    self.active = None
                    self.hint.set('开关门测试需要新版固件和已保存的位置。')
                    return
                opening = s['kind'] == 'test_open'
                target = m.get('servo_open_us' if opening else 'servo_closed_us')
                if type(target) is not int or not 500 <= target <= 2400:
                    self.active = None
                    self.hint.set('ESP 返回的端点超出范围，请重新设置。')
                    return
                label = '开门' if opening else '关门'
                s.update(target=target, label=label)
                timeout = 5 + abs(target - self.position) * 0.03
                self.hint.set(f'正在慢速测试{label}位置 {target} µs…')
                self.transmit(f'SERVO_ENDPOINT 1 {"OPEN" if opening else "CLOSED"} CONFIRM', timeout)
            elif s['kind']=='jog':
                sign=s['direction'] * (-1 if self.reverse.get() else 1)
                target=self.position+110*sign
                if not 600<=target<=2300:
                    self.active=None; self.hint.set('已到调校范围边界，未移动。'); return
                s['target']=target
                self.transmit(f'SERVO_TUNE 1 {target} CONFIRM')
            else:
                self.endpoints[s['kind']]=self.position
                if len(self.endpoints)<2:
                    self.active=None
                    label = '开门' if s['kind']=='open' else '关门'
                    self.hint.set(f'已暂存{label}={self.position}µs；再设置另一端后配对写入ESP。'); return
                c,o=self.endpoints['closed'],self.endpoints['open']
                ccw_sign=-1 if self.reverse.get() else 1
                if not 500<=abs(o-c)<=1500 or (o-c)*ccw_sign<=0:
                    self.active=None
                    self.hint.set(f'未写入：关闭{c} / 打开{o}µs。跨度需500–1500µs，开门方向需为所选逆时针。'); return
                s['saved_pair'] = (c, o)
                self.transmit(f'SERVO_CONFIG 1 {c} {o} CONFIRM', phase='save')
        elif s.get('accepted') and not m.get('servo_moving') and not m.get('busy') and not m.get('pending_command_id'):
            if s['phase'] == 'reference':
                if m.get('servo_tune_us') != s['target']:
                    return
                self.position = s['target']
                self.active = self.expected = None
                self.hint.set('关门起点已登记。可以点击开门测试或关门测试。')
            elif s['phase']=='save':
                if (m.get('servo_closed_us'), m.get('servo_open_us')) != s['saved_pair']: return
                self.active=None; self.expected=None
                self.hint.set(f'已保存到ESP：关闭{m["servo_closed_us"]}µs / 打开{m["servo_open_us"]}µs。未自动归位或解除恢复。')
            elif s.get('finished') and m.get('servo_tune_us')==s['target']:
                self.position=s['target'];self.active=None;self.expected=None
                if 'label' in s:
                    self.hint.set(f'{s["label"]}测试完成，已输出 {self.position} µs 并停止 PWM。请核对实物位置。')
                else:
                    self.hint.set(f'已到指令位置 {self.position}µs，PWM已停止。请目测方向，再微调或设置端点。')
