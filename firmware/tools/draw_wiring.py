"""Deterministic wiring diagram from the active pin map; no hardware access."""
from pathlib import Path
import json
import re
from html import escape

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'wiring'
OUT.mkdir(parents=True, exist_ok=True)
config = (ROOT / 'main' / 'config.h').read_text(encoding='utf-8')
pins = {k: int(v) for k, v in re.findall(r'^#define\s+(\w+)\s+(\d+)\s*$', config, re.M)}
items = []
INK = '#172B4D'
MUTED = '#52657D'
GND = '#475569'
V3 = '#B51675'
V5 = '#DC2626'
RFID = '#008577'
TFT = '#2563EB'
ULTRA = '#7C3AED'
SERVO = '#D97706'


def rect(x, y, w, h, fill='#FFFFFF', stroke='#D6E0ED', width=2):
    items.append(dict(type='rect', x=x, y=y, w=w, h=h, fill=fill, stroke=stroke, width=width))


def line(points, color=INK, width=4):
    items.append(dict(type='line', points=points, color=color, width=width))


def text(x, y, value, size=24, color=INK, bold=False, anchor='start'):
    items.append(dict(type='text', x=x, y=y, value=value, size=size, color=color,
                      bold=bold, anchor=anchor))


def dot(x, y, color=INK, radius=6):
    items.append(dict(type='circle', x=x, y=y, radius=radius, fill=color))


def terminal(x, y, label, color, size=22):
    dot(x, y, color)
    text(x + 14, y + 8, label, size, color, True)


rect(0, 0, 1600, 2000, '#F4F7FC', '#F4F7FC')
text(60, 68, 'UTS SmartBox · 无面包板完整布线图', 42, INK, True)
text(60, 112, 'ESP32-C6 · 固件 2.0.6 · 按 GPIO 名称接线，图中位置不代表实物引脚排列', 24, MUTED)
rect(60, 147, 1480, 105, '#FFF6E6', '#F6C66E')
text(85, 188, '先拔掉 USB 再布线；电脑与充电宝二选一，通过 ESP 的 USB 接口供电。', 27, '#85500A', True)
text(85, 226, 'P3V3 / P5V / PGND 是分线端子或做好绝缘的焊接分线点。', 24, '#85500A')

# Supply is deliberately separate from board pin order: exact PCB model is unknown.
rect(665, 275, 310, 1040, '#E9F1FF', '#8FACDA', 3)
rect(700, 291, 240, 68, '#FFFFFF', '#8FACDA')
text(820, 333, 'USB ← 5V 电源', 27, INK, True, 'middle')
text(820, 693, 'ESP32-C6', 37, INK, True, 'middle')
text(820, 733, 'GPIO 逻辑连接', 23, MUTED, False, 'middle')
text(820, 1177, '电源引脚', 25, INK, True, 'middle')
text(820, 1218, 'GPIO12/13：USB', 20, MUTED, False, 'middle')

# Left modules with direct signal routes.
rect(60, 300, 305, 365, '#FFFFFF', '#9DD7D0', 3)
text(85, 341, 'RC522 RFID', 31, RFID, True)
text(85, 374, 'SPI 读卡器', 22, MUTED)
rfid = [('SDA / CS', 'RFID_CS'), ('SCK', 'RFID_CLK'), ('MOSI', 'RFID_MOSI'),
        ('MISO', 'RFID_MISO'), ('RST', 'RFID_RST')]
for i, (label, key) in enumerate(rfid):
    y = 405 + i * 44
    text(90, y + 8, label, 25, RFID, True)
    line([(365, y), (665, y)], RFID)
    dot(365, y, RFID)
    dot(665, y, RFID)
    text(682, y + 8, 'GPIO' + str(pins[key]), 25, RFID, True)
text(85, 620, '3.3V → P3V3   GND → PGND', 19, MUTED)
text(85, 650, 'IRQ：不接', 22, MUTED)

rect(60, 755, 305, 372, '#FFFFFF', '#A7C2F7', 3)
text(85, 797, 'ST7735S TFT', 29, TFT, True)
text(85, 830, '1.8″ 128×160', 23, MUTED)
tft = [('SCK / CLK', 'TFT_CLK'), ('SDA / MOSI', 'TFT_MOSI'), ('SC / CS', 'TFT_CS'),
       ('DC / A0', 'TFT_DC'), ('RST / RES', 'TFT_RST')]
for i, (label, key) in enumerate(tft):
    y = 866 + i * 44
    text(85, y + 8, label, 24, TFT, True)
    line([(365, y), (665, y)], TFT)
    dot(365, y, TFT)
    dot(665, y, TFT)
    text(682, y + 8, 'GPIO' + str(pins[key]), 25, TFT, True)
text(85, 1090, 'VDD + BLK* → P3V3', 21, MUTED)
text(85, 1117, 'GND → PGND', 21, MUTED)

# Right: ultrasonic. Echo divider shown electrically, not as a direct GPIO wire.
rect(1300, 300, 240, 365, '#FFFFFF', '#C7B5F3', 3)
text(1320, 341, 'HC-SR04', 30, ULTRA, True)
text(1320, 376, '超声波', 24, MUTED)
text(1320, 418, 'TRIG', 26, ULTRA, True)
text(1320, 512, 'ECHO', 26, ULTRA, True)
text(1320, 597, 'VCC → P5V', 23, V5, True)
text(1320, 637, 'GND → PGND', 22, GND, True)
text(958, 418, 'GPIO' + str(pins['ULTRA_TRIG']), 24, ULTRA, True, 'end')
line([(975, 410), (1300, 410)], ULTRA)
dot(975, 410, ULTRA)
dot(1300, 410, ULTRA)
text(958, 512, 'GPIO' + str(pins['ULTRA_ECHO']), 24, ULTRA, True, 'end')
line([(975, 504), (1145, 504)], ULTRA)
rect(1145, 491, 70, 26, '#FFFFFF', ULTRA, 3)
line([(1215, 504), (1300, 504)], ULTRA)
text(1180, 478, 'R1', 23, ULTRA, True, 'middle')
dot(975, 504, ULTRA)
dot(1300, 504, ULTRA)
dot(1070, 504, ULTRA, 8)
line([(1070, 504), (1070, 556)], ULTRA)
rect(1057, 556, 26, 65, '#FFFFFF', ULTRA, 3)
text(1099, 598, 'R2', 23, ULTRA, True)
line([(1070, 621), (1070, 650)], GND)
terminal(1070, 650, 'PGND', GND)
text(1060, 701, 'GPIO22 接两电阻中点', 22, ULTRA, True)
text(1060, 736, 'R1/R2 沿用现有分压器', 21, MUTED)
text(1060, 767, '阻值此前未核实', 21, MUTED)

# Right: servo, using electrical wire colors.
rect(1260, 875, 280, 252, '#FFFFFF', '#F3C98C', 3)
text(1280, 919, '定位型舵机', 29, SERVO, True)
text(1280, 954, 'SG90 / MG90S 接法', 21, MUTED)
text(958, 1010, 'GPIO' + str(pins['SERVO_GPIO']), 25, SERVO, True, 'end')
line([(975, 1002), (1260, 1002)], SERVO, 5)
dot(975, 1002, SERVO)
dot(1260, 1002, SERVO)
text(1280, 1010, '橙 / 黄：信号', 23, SERVO, True)
text(1280, 1055, '红：P5V', 25, V5, True)
text(1280, 1100, '棕：PGND', 25, '#79513A', True)

# Board power pins to distribution terminals. Separate voltage domains.
for x, label, color in [(725, '3V3', V3), (820, '5V / VBUS', V5), (915, 'GND', GND)]:
    text(x, 1280, label, 21, color, True, 'middle')
    dot(x, 1315, color)
line([(725, 1315), (725, 1340), (285, 1340), (285, 1450)], V3, 5)
line([(820, 1315), (820, 1450)], V5, 5)
line([(915, 1315), (915, 1355), (1315, 1355), (1315, 1450)], GND, 5)

rect(60, 1410, 450, 370, '#FFF1F8', '#E6ADC9')
rect(555, 1410, 450, 370, '#FFF1F1', '#F0B0B0')
rect(1050, 1410, 490, 370, '#EFF3F7', '#BDC9D7')
line([(725, 1315), (725, 1340), (285, 1340), (285, 1450)], V3, 5)
line([(820, 1315), (820, 1450)], V5, 5)
line([(915, 1315), (915, 1355), (1315, 1355), (1315, 1450)], GND, 5)
for cx, label, color in [(285, 'P3V3 · 3.3V 分线点', V3),
                         (820, 'P5V · 5V 分线点', V5),
                         (1315, 'PGND · 公共地分线点', GND)]:
    dot(cx, 1450, color, 8)
    text(cx, 1498, label, 26, color, True, 'middle')

def branch_group(trunk, rows, color, label_x):
    line([(trunk, 1520), (trunk, rows[-1][0])], color, 4)
    for y, label in rows:
        line([(trunk, y), (label_x - 15, y)], color, 4)
        dot(trunk, y, color, 5)
        text(label_x, y + 8, label, 24, color, True)

branch_group(95, [(1560, 'RC522：3.3V'), (1635, 'TFT：VDD'), (1710, 'TFT：BLK*')], V3, 160)
branch_group(590, [(1580, 'HC-SR04：VCC'), (1680, '舵机：红线')], V5, 655)
branch_group(1085, [(1550, 'RC522：GND'), (1595, 'TFT：GND'), (1640, 'HC-SR04：GND'),
                     (1685, '舵机：棕线'), (1730, '分压电阻 R2 下端')], GND, 1150)
for a, b, color in [(285, 95, V3), (820, 590, V5), (1315, 1085, GND)]:
    line([(a, 1450), (b, 1450), (b, 1520)], color, 4)

text(60, 1830, '● 表示连接点；模块旁的 P3V3 / P5V / PGND 对应同名分线组。', 24, INK, True)
text(60, 1873, '3.3V 与 5V 分开。ECHO 必须经过分压，GPIO22 不能直接短接 GND。', 24, INK)
text(60, 1916, '* TFT 的 BLK 直连 3.3V，需要模块自带背光限流。所有接头固定并绝缘。', 23, MUTED)
text(60, 1959, '安装舵盘、锁舌和柜门时先断电；装配后再校准实际开关位置。', 23, MUTED)

svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="2000" viewBox="0 0 1600 2000">']
svg.append('<title>UTS SmartBox point-to-point wiring, firmware2.0.6</title>')
svg.append('<desc>Logical GPIO wiring and power distribution without a breadboard. GPIO22 receives the midpoint of the two-resistor ECHO divider. Exact PCB pin locations and resistor values are unconfirmed.</desc>')
for item in items:
    typ = item['type']
    if typ == 'rect':
        svg.append('<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" rx="12"/>'.format(**item))
    elif typ == 'line':
        points = ' '.join(f'{x},{y}' for x, y in item['points'])
        svg.append(f'<polyline points="{points}" fill="none" stroke="{item["color"]}" stroke-width="{item["width"]}" stroke-linecap="round" stroke-linejoin="round"/>')
    elif typ == 'circle':
        svg.append('<circle cx="{x}" cy="{y}" r="{radius}" fill="{fill}"/>'.format(**item))
    elif typ == 'text':
        weight = '700' if item['bold'] else '400'
        svg.append(f'<text x="{item["x"]}" y="{item["y"]}" font-family="Microsoft YaHei, Noto Sans CJK SC, sans-serif" font-size="{item["size"]}" font-weight="{weight}" fill="{item["color"]}" text-anchor="{item["anchor"]}">{escape(item["value"])}</text>')
svg.append('</svg>')
(OUT / 'Studentlocker_wiring_no_breadboard.svg').write_text('\n'.join(svg), encoding='utf-8')
(OUT / 'draw_commands.json').write_text(json.dumps(items, ensure_ascii=False), encoding='utf-8')
print(OUT / 'Studentlocker_wiring_no_breadboard.svg')
