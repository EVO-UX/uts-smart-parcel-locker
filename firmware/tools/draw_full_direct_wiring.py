"""Single continuous wiring drawing: photo-confirmed ESP headers, no off-page nets."""
from pathlib import Path
from html import escape
from collections import Counter
import json
import re

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'wiring'
headers = json.loads((OUT/'photo_confirmed_header_map.json').read_text(encoding='utf-8'))
source = (ROOT/'main/config.h').read_text(encoding='utf-8')
gpio = {k:int(v) for k,v in re.findall(r'^#define\s+(\w+)\s+(\d+)\s*$',source,re.M)}
left=headers['diagram_left_top_to_bottom'];right=headers['diagram_right_top_to_bottom']
W,H=3200,2650
BG='#F4F7FC';INK='#172B4D';MUTED='#52657D';GND='#475569';V3='#C21878';V5='#DC2626'
RF=['#007A5E','#188B7A','#3C7F32','#718013','#0C687B']
TF=['#2563EB','#007CB8','#3156B5','#4457DB','#256898']
PURPLE='#7C3AED';ORANGE='#D97706'
items=[];junctions=[];endpoints=[];cables=[];module_connected=[]
coords={(side,label):(1300 if side=='L' else 1900,600+i*70)
        for side,labels in [('L',left),('R',right)] for i,label in enumerate(labels)}
gpio_header_alias = {'16': 'TX', '17': 'RX'}
def rect(x,y,w,h,fill='#FFFFFF',stroke='#CDD8E7',width=2):
    items.append(dict(type='rect',x=x,y=y,w=w,h=h,fill=fill,stroke=stroke,width=width))
def line(points,color=INK,width=4):items.append(dict(type='line',points=points,color=color,width=width))
def text(x,y,value,size=27,color=INK,bold=False,anchor='start'):
    items.append(dict(type='text',x=x,y=y,value=value,size=size,color=color,bold=bold,anchor=anchor))
def dot(x,y,color=INK,radius=7):items.append(dict(type='circle',x=x,y=y,radius=radius,fill=color))
def cable(name,points,color=INK,width=5,source=None,target=None):
    # A pale under-stroke makes undotted crossings visibly pass over one another.
    line(points,BG,width+8);line(points,color,width)
    endpoints.extend([(points[0][0],points[0][1],color),(points[-1][0],points[-1][1],color)])
    cables.append(dict(name=name,source=source,target=target,points=points,color=color))
    if target and target.startswith(('RC522.','TFT.','HC_SR04.','SERVO.','LED.')):
        module_connected.append(target)
def signal(key,side,target,points,color):
    start=coords[(side,gpio_header_alias.get(str(gpio[key]), str(gpio[key])))]
    assert points[0]==start,(key,points[0],start)
    cable(key,points,color,5,'ESP.GPIO'+str(gpio[key]),target)

rect(0,0,W,H,BG,BG)
text(70,73,'UTS SmartBox · 完整直连布线图',51,INK,True)
text(70,124,'按实物 30 针排布：元件面朝你，天线在上，USB 在下。所有电源线、地线和信号线均连续画出。',29,MUTED)
text(70,172,'先断电接线。带圆点才连接；跨线留白处不连接。线色用于区分，实际以引脚名称为准。',28,'#85500A',True)

# Board orientation and physical header rows, transcribed from the supplied photo.
rect(1300,450,600,1290,'#172B32','#101D25',3)
rect(1380,468,440,90,'#242E30','#71818A',2)
for i in range(6):
    x=1400+i*64
    line([(x,540),(x,485),(x+32,485),(x+32,540)],'#8FA2A7',5)
text(1600,432,'↑ 天线端',27,INK,True,'middle')
rect(1450,600,300,560,'#C9D0D1','#8F9FA4',3)
text(1600,840,'ESP32-C6',34,INK,True,'middle')
text(1600,894,'WROOM-1 / N8',27,INK,True,'middle')
text(1600,970,'按照片核对孔位',24,MUTED,False,'middle')
rect(1450,1430,100,70,'#B9C2C5','#71818A');text(1500,1475,'BOOT',23,INK,True,'middle')
rect(1650,1430,100,70,'#B9C2C5','#71818A');text(1700,1475,'RST',23,INK,True,'middle')
rect(1370,1660,140,100,'#C7CCD0','#6E7E8A',3)
rect(1690,1660,140,100,'#C7CCD0','#6E7E8A',3)
text(1440,1720,'COM',29,INK,True,'middle');text(1760,1720,'USB',29,INK,True,'middle')

active={gpio_header_alias.get(str(gpio[k]), str(gpio[k])) for k in ['RFID_CS','RFID_CLK','RFID_MOSI','RFID_MISO','RFID_RST',
                             'TFT_CLK','TFT_MOSI','TFT_CS','TFT_DC','TFT_RST',
                             'ULTRA_TRIG','ULTRA_ECHO','SERVO_GPIO','DOOR_LED_GREEN_GPIO','DOOR_LED_RED_GPIO']}
# Identify repeated GND labels by physical row position, not label alone.
used_power={('L',1),('L',2),('L',15),('R',14)}
pin_usage=[]
for side,labels in [('L',left),('R',right)]:
    for i,label in enumerate(labels):
        x=1300 if side=='L' else 1900;y=600+i*70
        rect(x-14,y-14,28,28,'#D4AF58','#B08D3A',2)
        on=label in active or (side,i+1) in used_power
        c='#F2F6FA' if on else '#A6B6C1'
        shown = 'TX/16' if label == 'TX' else label
        if (side,i+1) == ('L',1): shown = 'GND A'
        if (side,i+1) == ('R',14): shown = 'GND B'
        text(x+(25 if side=='L' else -25),y+10,shown,29,c,True,'start' if side=='L' else 'end')
        note=''
        if not on:
            note='USB 保留' if label in ('12','13') else '备用，不接' if label in ('GND','5V') else '不接'
            text(x+(25 if side=='L' else -25),y+38,note,18,'#9BAEBB',False,'start' if side=='L' else 'end')
        pin_usage.append(dict(side=side,position_from_top=i+1,label=label,used=on,unused_note=note))

# All module pins get their own visible terminal, including supply and ground.
rect(200,430,400,650,'#FFFFFF','#9DD7D0',3)
text(230,480,'RC522 RFID',33,RF[0],True)
text(230,520,'3.3V',28,V3,True);endpoints.append((200,510,V3))
text(230,580,'GND',28,GND,True);endpoints.append((200,570,GND))
for label,y,color in [('SCK',650,RF[0]),('MOSI',730,RF[1]),('SDA / CS',810,RF[2]),('RST',890,RF[3]),('MISO',970,RF[4])]:
    text(570,y+10,label,28,color,True,'end')
text(230,1045,'IRQ：不接',24,MUTED,True)

rect(200,1260,400,710,'#FFFFFF','#A7C2F7',3)
text(230,1310,'ST7735S TFT',32,TF[0],True)
for label,y,color in [('VDD',1350,V3),('BLK*',1420,V3),('GND',1490,GND)]:text(230,y+10,label,28,color,True)
for label,y,color in [('SCK / CLK',1540,TF[0]),('SDA / MOSI',1620,TF[1]),('SC / CS',1700,TF[2]),('DC / A0',1780,TF[3]),('RST / RES',1860,TF[4])]:
    text(570,y+10,label,27,color,True,'end')
text(230,1935,'1.8″ 128×160',23,MUTED)

rect(2650,450,380,440,'#FFFFFF','#F3C98C',3)
text(2680,505,'定位型舵机',32,ORANGE,True)
text(2680,549,'SG90 / MG90S',26,MUTED)
text(3000,610,'红线 · 5V',28,V5,True,'end')
text(3000,690,'棕线 · GND',28,GND,True,'end')
text(2680,750,'橙 / 黄 · 信号',27,ORANGE,True)
text(2680,840,'信号接 GPIO3',25,MUTED)

rect(2650,990,380,500,'#FFFFFF','#C7B5F3',3)
text(2680,1040,'HC-SR04',33,PURPLE,True)
text(2680,1100,'ECHO',28,PURPLE,True)
text(2680,1170,'TRIG',28,PURPLE,True)
text(3000,1270,'VCC · 5V',28,V5,True,'end')
text(3000,1350,'GND',28,GND,True,'end')
text(2680,1445,'ECHO 必须经过分压',23,MUTED,True)

rect(2650,1600,380,410,'#FFFFFF','#86CBA7',3)
text(2680,1650,'HW-479 RGB LED',28,'#15803D',True)
text(2680,1710,'G : GREEN',28,'#15803D',True)
text(2680,1780,'R : RED',28,'#B91C1C',True)
text(3000,1850,'- : GND',28,GND,True,'end')
text(2680,1900,'B : NC / not connected',23,MUTED,True)
text(2680,1935,'RED: occupied / open blink',21,MUTED)
text(2680,1970,'GREEN: vacant (steady)',21,MUTED)

# Signal routes: no jump labels or implicit power connections.
signal('RFID_CLK','L','RC522.SCK',[(1300,950),(760,950),(760,650),(600,650)],RF[0])
signal('RFID_MOSI','L','RC522.MOSI',[(1300,1020),(820,1020),(820,730),(600,730)],RF[1])
signal('RFID_CS','L','RC522.SDA_CS',[(1300,1300),(880,1300),(880,810),(600,810)],RF[2])
signal('RFID_RST','L','RC522.RST',[(1300,1370),(940,1370),(940,890),(600,890)],RF[3])
signal('RFID_MISO','R','RC522.MISO',[(1900,670),(2010,670),(2010,380),(1000,380),(1000,970),(600,970)],RF[4])
signal('SERVO_GPIO','R','SERVO.SIGNAL',[(1900,740),(2650,740)],ORANGE)
signal('DOOR_LED_GREEN_GPIO','R','LED.G',[(1900,1020),(1990,1020),(1990,1700),(2650,1700)],'#15803D')
signal('DOOR_LED_RED_GPIO','R','LED.R',[(1900,810),(2050,810),(2050,1770),(2650,1770)],'#B91C1C')
signal('TFT_CLK','L','TFT.SCK',[(1300,1090),(1120,1090),(1120,1540),(600,1540)],TF[0])
signal('TFT_MOSI','L','TFT.SDA_MOSI',[(1300,1160),(1060,1160),(1060,1620),(600,1620)],TF[1])
signal('TFT_CS','R','TFT.CS',[(1900,1370),(2260,1370),(2260,2140),(680,2140),(680,1700),(600,1700)],TF[2])
signal('TFT_DC','R','TFT.DC',[(1900,1300),(2320,1300),(2320,2210),(740,2210),(740,1780),(600,1780)],TF[3])
signal('TFT_RST','R','TFT.RST',[(1900,1230),(2380,1230),(2380,2280),(800,2280),(800,1860),(600,1860)],TF[4])
signal('ULTRA_TRIG','R','HC_SR04.TRIG',[(1900,1160),(2650,1160)],PURPLE)
signal('ULTRA_ECHO','R','DIVIDER.MIDPOINT',[(1900,1090),(2100,1090)],PURPLE)
cable('ECHO to R1',[(2650,1090),(2440,1090)],PURPLE,5,'HC_SR04.ECHO','R1.INPUT')
module_connected.append('HC_SR04.ECHO')
cable('R1 to midpoint',[(2360,1090),(2100,1090)],PURPLE,5,'R1.OUTPUT','DIVIDER.MIDPOINT')
cable('midpoint to R2',[(2100,1090),(2100,1000)],PURPLE,5,'DIVIDER.MIDPOINT','R2.INPUT')
junctions.append((2100,1090,PURPLE))

# Two physically separate return bundles. They share ground inside the ESP board.
cable('GND A feed: RFID and TFT',[(1300,600),(1250,600),(1250,220),(30,220),(30,1490)],
      GND,7,'ESP.GND_A','GROUND_A')
for target,p,node in [('RC522.GND',(200,570),(30,570)),('TFT.GND',(200,1490),(30,1490))]:
    cable(target,[p,node],GND,6,'GROUND_A',target);junctions.append((*node,GND))
assert coords[('R','GND')] == (1900,1510)  # Lower-right GND, immediately above5V.
cable('GND B feed: servo HC-SR04 LED and divider',
      [(1900,1510),(1930,1510),(1930,2330),(3150,2330),(3150,220),(2100,220)],
      GND,7,'ESP.GND_B','GROUND_B')
for target,p,node in [('SERVO.BROWN',(3030,680),(3150,680)),('HC_SR04.GND',(3030,1340),(3150,1340)),
                       ('LED.MINUS',(3030,1840),(3150,1840))]:
    cable(target,[p,node],GND,6,'GROUND_B',target);junctions.append((*node,GND))
cable('R2 ground',[(2100,920),(2100,220)],GND,6,'R2.GROUND','GROUND_B')
junctions.append((2100,220,GND))
text(1600,1210,'GND A + GND B',23,'#DEE6E9',True,'middle')
text(1600,1242,'Internally common',20,'#BACBD0',False,'middle')

# Continuous3.3V tree, supplying only the reader/display/backlight.
cable('3V3 trunk',[(1300,670),(1210,670),(1210,300),(70,300),(70,1420)],V3,7,'ESP.3V3','3V3_TRUNK')
for target,p,node in [('RC522.3V3',(200,510),(70,510)),('TFT.VDD',(200,1350),(70,1350)),('TFT.BLK',(200,1420),(70,1420))]:
    cable(target,[node,p],V3,6,'ESP.3V3',target);junctions.append((*node,V3))

# Continuous5V tree from the actual left-bottom5V header pin.
cable('5V trunk',[(1300,1580),(1180,1580),(1180,2400),(3090,2400),(3090,600)],V5,7,'ESP.5V','5V_TRUNK')
for target,p,node in [('SERVO.RED',(3030,600),(3090,600)),('HC_SR04.VCC',(3030,1260),(3090,1260))]:
    cable(target,[node,p],V5,6,'ESP.5V',target);junctions.append((*node,V5))

# Resistor symbols are placed after crossing paths, with explicit connection endpoints.
rect(2360,1075,80,30,'#FFFFFF',PURPLE,3)
rect(2085,920,30,80,'#FFFFFF',PURPLE,3)
text(2400,1060,'R1',25,PURPLE,True,'middle')
text(2135,1040,'R2',25,PURPLE,True)
text(2170,900,'两电阻中点 → GPIO22',26,PURPLE,True)
text(2170,940,'R1 / R2 沿用现有分压器',23,MUTED)
text(2170,978,'阻值此前未提供',23,MUTED)
text(1370,200,'两组 GND 分别接 ESP；它们在板内相通',25,GND,True)
text(170,200,'A: RFID + TFT',27,GND,True)
text(170,350,'A: 3 connected terminals',23,GND,True)
text(2200,265,'B: Servo + HC-SR04 + LED + R2',23,GND,True)
text(2500,2300,'B: 5 connected terminals',23,GND,True)
text(460,284,'3.3V：只接 RC522 和 TFT',25,V3,True)
text(1650,2378,'5V：舵机红线 + HC-SR04 VCC',27,V5,True)

# USB supply goes directly to the nativeUSBconnector; it is not a separate5Vheader source.
rect(1400,1850,500,170,'#FFFFFF','#8FACDA',3)
text(1650,1915,'电脑 / 充电宝',33,INK,True,'middle')
text(1650,1960,'二选一 · 5V USB 输出',27,MUTED,True,'middle')
cable('USB supply',[(1650,1850),(1650,1810),(1760,1810),(1760,1760)],INK,7,'USB_POWER','ESP.NATIVE_USB')
line([(1748,1780),(1760,1760),(1772,1780)],INK,5)

# Mark every true electrical junction and every device/header terminal last.
for x,y,c in endpoints:dot(x,y,c,7)
for x,y,c in junctions:dot(x,y,c,10)
text(70,2490,'外围模块按丝印名称接线；模块端子在图中的排列用于清晰布线，不代表实际排针顺序。',27,INK,True)
text(70,2538,'* TFT BLK 直连 3.3V 需要模块自带背光限流。3.3V 与 5V 不可相连，ECHO 不可直接接 GPIO22。',26,MUTED)
text(70,2586,'ESP 的灰色针脚均已标明“不接 / 备用 / USB保留”。GPIO2接RFID MISO，GPIO3接舵机信号。',26,MUTED)
text(70,2630,'对应用户实物照片：2026-12-08 18:53:14 · 固件 2.0.7 · 接线时请先拔掉所有电源。',24,MUTED)

# Completeness checks: every peripheral terminal is explicit, except intentionally openIRQ.
expected={'RC522.'+p for p in ['3V3','GND','SCK','MOSI','SDA_CS','RST','MISO']}
expected|={'TFT.'+p for p in ['VDD','BLK','GND','SCK','SDA_MOSI','CS','DC','RST']}
expected|={'SERVO.'+p for p in ['SIGNAL','RED','BROWN']}
expected|={'HC_SR04.'+p for p in ['ECHO','TRIG','VCC','GND']}
expected|={'LED.G','LED.R','LED.MINUS'}
assert set(module_connected)==expected
assert all(count==1 for count in Counter(module_connected).values())
assert len(pin_usage)==30 and sum(p['used'] for p in pin_usage)==19
ground_groups = {
    'A': {'esp_header': 'left top GND', 'physical_row': 1,
          'returns': ['RC522.GND','TFT.GND'], 'shared_connector_positions': 3},
    'B': {'esp_header': 'right lower GND, immediately above5V', 'physical_row': 14,
          'returns': ['SERVO.BROWN','HC_SR04.GND','LED.MINUS','R2.GROUND'],
          'shared_connector_positions': 5},
    'internal_connection': 'Both ESP GND header pins are common on the board; no extra external bridge required.'}
metadata={'canvas':[W,H],'orientation':'component side,antenna up,USBdown',
          'header_reference':'photo_confirmed_header_map.json','firmware_version':'2.0.7',
          'esp_pin_usage':pin_usage,'cables':cables,'true_junctions':junctions,
          'intentionally_open':['RC522.IRQ','LED.B'],'peripheral_terminals_connected':sorted(module_connected),
          'gpio_header_alias':gpio_header_alias,
          'ground_groups':ground_groups,
          'resistor_values':'unconfirmed; retain existing divider','no_hardware_access':True}
(OUT/'full_direct_wiring_netlist.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(OUT/'full_direct_draw_commands.json').write_text(json.dumps(items,ensure_ascii=False),encoding='utf-8')
svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
     '<title>UTS SmartBox complete continuous point-to-point wiring, actual30-pin ESP32-C6 board</title>']
for o in items:
    if o['type']=='rect':svg.append('<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" rx="8"/>'.format(**o))
    elif o['type']=='line':
        points=' '.join(f'{x},{y}' for x,y in o['points'])
        svg.append(f'<polyline points="{points}" fill="none" stroke="{o["color"]}" stroke-width="{o["width"]}" stroke-linejoin="round" stroke-linecap="round"/>')
    elif o['type']=='circle':svg.append('<circle cx="{x}" cy="{y}" r="{radius}" fill="{fill}"/>'.format(**o))
    else:
        weight='700' if o['bold'] else '400'
        svg.append(f'<text x="{o["x"]}" y="{o["y"]}" font-family="Microsoft YaHei,Noto Sans CJK SC,sans-serif" font-size="{o["size"]}" font-weight="{weight}" fill="{o["color"]}" text-anchor="{o["anchor"]}">{escape(o["value"])}</text>')
svg.append('</svg>')
(OUT/'Studentlocker_full_direct_wiring.svg').write_text('\n'.join(svg),encoding='utf-8')
print('PASS:30ESPpin dispositions and25explicit peripheral terminal connections; IRQ and LED B intentionally open. TX=GPIO16.')
print(OUT/'Studentlocker_full_direct_wiring.svg')
