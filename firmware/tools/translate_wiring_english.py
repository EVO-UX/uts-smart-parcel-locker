"""English text sibling of the reviewed full wiring diagram; geometry is unchanged."""
from pathlib import Path
from html import escape
import json
import re

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'wiring'
items = json.loads((OUT/'full_direct_draw_commands.json').read_text(encoding='utf-8'))
translations = {
    'UTS SmartBox · 完整直连布线图': 'UTS SmartBox | Complete Point-to-Point Wiring',
    '按实物 30 针排布：元件面朝你，天线在上，USB 在下。所有电源线、地线和信号线均连续画出。':
        'Actual 30-pin board: component side facing you, antenna UP, USB ports DOWN. Every power, ground and signal wire is shown.',
    '先断电接线。带圆点才连接；跨线留白处不连接。线色用于区分，实际以引脚名称为准。':
        'Disconnect power before wiring. Dots connect; gaps at crossings do not. Wire colors are guides; follow pin names.',
    '↑ 天线端': 'ANTENNA UP',
    '按照片核对孔位': 'Photo pin layout',
    '不接': 'NC',
    '备用，不接': 'Spare / NC',
    'USB 保留': 'USB reserved',
    'IRQ：不接': 'IRQ: NC',
    '1.8″ 128×160': '1.8 in | 128 x 160',
    '定位型舵机': 'Positional Servo',
    '红线 · 5V': 'Red: 5V',
    '棕线 · GND': 'Brown: GND',
    '橙 / 黄 · 信号': 'Orange / yellow: Signal',
    '信号接 GPIO3': 'Signal to GPIO3',
    'VCC · 5V': 'VCC: 5V',
    'ECHO 必须经过分压': 'ECHO requires a voltage divider',
    '两电阻中点 → GPIO22': 'Divider midpoint -> GPIO22',
    'R1 / R2 沿用现有分压器': 'Keep the existing R1 / R2 divider',
    '阻值此前未提供': 'Resistor values not verified',
    '两组 GND 分别接 ESP；它们在板内相通':
        'Two GND return groups; both ESP GND pins are common inside the board',
    '3.3V：只接 RC522 和 TFT': '3.3V: RC522 and TFT only',
    '5V：舵机红线 + HC-SR04 VCC': '5V: servo red wire + HC-SR04 VCC',
    '电脑 / 充电宝': 'Computer / Power Bank',
    '二选一 · 5V USB 输出': 'One source only | 5V USB output',
    '外围模块按丝印名称接线；模块端子在图中的排列用于清晰布线，不代表实际排针顺序。':
        'Follow peripheral pin LABELS. Module terminal placement in this drawing is schematic, not the physical header order.',
    '* TFT BLK 直连 3.3V 需要模块自带背光限流。3.3V 与 5V 不可相连，ECHO 不可直接接 GPIO22。':
        '* Direct BLK-to-3.3V requires onboard backlight current limiting. Keep 3.3V and 5V separate. Never connect raw ECHO directly to GPIO22.',
    'ESP 的灰色针脚均已标明“不接 / 备用 / USB保留”。GPIO2接RFID MISO，GPIO3接舵机信号。':
        'NC = not connected. USB-reserved pins stay free. GPIO2 connects to RFID MISO; GPIO3 connects to the servo signal.',
    '对应用户实物照片：2026-12-08 18:53:14 · 固件 2.0.7 · 接线时请先拔掉所有电源。':
        'Based on the user photo: 2026-12-08 18:53:14 | Firmware 2.0.7 | Disconnect all power before wiring.',
}
for item in items:
    if item['type'] == 'text':
        original = item['value']
        if original in translations:
            item['value'] = translations[original]
        assert not re.search(r'[\u3400-\u9fff]', item['value']), original
        # English status labels and longer module notes must fit their existing spaces.
        if original == 'USB 保留':
            item['size'] = 16
        if original == 'ECHO 必须经过分压':
            item['size'] = 21
        if original == '橙 / 黄 · 信号':
            item['size'] = 24
        if original == '二选一 · 5V USB 输出':
            item['size'] = 25

(OUT/'full_direct_draw_commands_en.json').write_text(json.dumps(items,ensure_ascii=False),encoding='utf-8')
W,H=3200,2650
svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
     '<title>UTS SmartBox - Complete Point-to-Point Wiring, English</title>']
for o in items:
    if o['type']=='rect':svg.append('<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" rx="8"/>'.format(**o))
    elif o['type']=='line':
        points=' '.join(f'{x},{y}' for x,y in o['points'])
        svg.append(f'<polyline points="{points}" fill="none" stroke="{o["color"]}" stroke-width="{o["width"]}" stroke-linejoin="round" stroke-linecap="round"/>')
    elif o['type']=='circle':svg.append('<circle cx="{x}" cy="{y}" r="{radius}" fill="{fill}"/>'.format(**o))
    else:
        weight='700' if o['bold'] else '400'
        svg.append(f'<text x="{o["x"]}" y="{o["y"]}" font-family="Microsoft YaHei,Segoe UI,sans-serif" font-size="{o["size"]}" font-weight="{weight}" fill="{o["color"]}" text-anchor="{o["anchor"]}">{escape(o["value"])}</text>')
svg.append('</svg>')
(OUT/'Studentlocker_full_direct_wiring_EN.svg').write_text('\n'.join(svg),encoding='utf-8')
original=json.loads((OUT/'full_direct_draw_commands.json').read_text(encoding='utf-8'))
assert [o for o in original if o['type']!='text']==[o for o in items if o['type']!='text']
assert [(o['x'],o['y']) for o in original if o['type']=='text']==[(o['x'],o['y']) for o in items if o['type']=='text']
print('PASS: English text only; every wire, terminal, junction and pin position is unchanged.')
print(OUT/'Studentlocker_full_direct_wiring_EN.svg')
