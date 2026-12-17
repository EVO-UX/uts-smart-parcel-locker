"""Photo-confirmed 30-pin board layout. Source photo:2026-12-08 18:53:14."""
from pathlib import Path
from html import escape
import json
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'wiring'
REF = OUT / 'references'
REF.mkdir(parents=True, exist_ok=True)
photo = Path('C:/Users/laisi/Downloads/WhatsApp Image 2026-12-08 at 18.53.14.jpeg')
shutil.copy2(photo, REF / 'esp_front_clear_20261208_185314.jpeg')
config = (ROOT / 'main' / 'config.h').read_text(encoding='utf-8')
pins = {k: int(v) for k, v in re.findall(r'^#define\s+(\w+)\s+(\d+)\s*$', config, re.M)}
# Directly transcribed from the provided component-side photograph, USB at left.
photo_top = ['5V','13','12','11','10','8','1','0','7','6','5','4','RST','3V3','GND']
photo_bottom = ['5V','GND','9','18','19','20','21','22','23','15','RX','TX','3','2','GND']
# Rotate the component-side view counterclockwise90deg: antenna up, USB down.
left = list(reversed(photo_top))
right = list(reversed(photo_bottom))
coords = {('L', name): (700,400+i*60) for i,name in enumerate(left)}
coords.update({('R', name): (1100,400+i*60) for i,name in enumerate(right)})
used = {str(pins[k]) for k in ['RFID_CS','RFID_CLK','RFID_MOSI','RFID_MISO','RFID_RST',
                             'TFT_CLK','TFT_MOSI','TFT_CS','TFT_DC','TFT_RST',
                             'ULTRA_TRIG','ULTRA_ECHO','SERVO_GPIO']}
assert all(sum(label == pin for label in left+right) == 1 for pin in used)
assert len(left)==len(right)==15
(OUT/'photo_confirmed_header_map.json').write_text(json.dumps({
    'source_photo':'references/esp_front_clear_20261208_185314.jpeg',
    'source_orientation':'component side,USBleft,antennaright',
    'photo_top_left_to_right':photo_top,'photo_bottom_left_to_right':photo_bottom,
    'diagram_orientation':'component side,antenna up,USBdown,photo rotated counterclockwise90deg',
    'diagram_left_top_to_bottom':left,'diagram_right_top_to_bottom':right,
    'board_product_revision':'not conclusively identified; actual photograph takes precedence',
    'resistor_values':'not supplied or measured; preserve existing ECHO divider'
},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

W,H=1800,2260
items=[]
INK='#172B4D'; MUTED='#52657D'; GREEN='#008577'; BLUE='#2563EB'
PURPLE='#7C3AED'; ORANGE='#D97706'; V3='#B51675'; V5='#DC2626'; GND='#475569'
def rect(x,y,w,h,fill='#FFFFFF',stroke='#CDD8E7',width=2):
    items.append(dict(type='rect',x=x,y=y,w=w,h=h,fill=fill,stroke=stroke,width=width))
def line(points,color=INK,width=4):items.append(dict(type='line',points=points,color=color,width=width))
def text(x,y,value,size=24,color=INK,bold=False,anchor='start'):
    items.append(dict(type='text',x=x,y=y,value=value,size=size,color=color,bold=bold,anchor=anchor))
def dot(x,y,color=INK,radius=6):items.append(dict(type='circle',x=x,y=y,radius=radius,fill=color))
def endpoint(x,y,label,color,anchor='start'):
    dot(x,y,color);text(x+(14 if anchor=='start' else -14),y-12,label,22,color,True,anchor)

rect(0,0,W,H,'#F4F7FC','#F4F7FC')
text(55,65,'UTS SmartBox · 按实物排针位置布线',42,INK,True)
text(55,112,'元件面朝你：天线在上，两个 USB 口在下。照片已逆时针旋转 90°。',26,MUTED)
rect(55,141,1690,66,'#FFF6E6','#F6C66E')
text(80,183,'先断电布线。只有实心圆点表示接点；交叉但无圆点的线互不连接。',27,'#85500A',True)

# Board geometry and visible orientation landmarks.
rect(700,270,400,1090,'#172B32','#101D25',3)
rect(750,283,300,83,'#242E30','#69777C',2)
for i in range(5):
    xx=767+i*52
    line([(xx,350),(xx,305),(xx+28,305),(xx+28,350)],'#8FA2A7',5)
text(900,394,'↑ 天线端',23,'#CFD7E2',True,'middle')
rect(785,420,230,400,'#C9D0D1','#8F9FA4',3)
text(900,540,'ESP32-C6',28,INK,True,'middle')
text(900,585,'WROOM-1',25,INK,True,'middle')
text(900,628,'N8',24,MUTED,False,'middle')
text(900,727,'元件面视图',23,MUTED,True,'middle')
rect(830,965,74,58,'#B9C2C5','#71818A');text(867,1003,'BOOT',16,INK,True,'middle')
rect(966,965,74,58,'#B9C2C5','#71818A');text(1003,1003,'RST',18,INK,True,'middle')
rect(756,1300,122,90,'#C7CCD0','#6E7E8A',3)
rect(927,1300,122,90,'#C7CCD0','#6E7E8A',3)
text(817,1347,'COM',23,INK,True,'middle');text(988,1347,'USB',23,INK,True,'middle')
text(55,1440,'USB 供电：电脑或充电宝',22,INK,True)
text(55,1480,'沿用可连接 COM8 的接口',21,MUTED)

pin_colors={str(pins[k]):GREEN for k in ['RFID_CS','RFID_CLK','RFID_MOSI','RFID_MISO','RFID_RST']}
pin_colors.update({str(pins[k]):BLUE for k in ['TFT_CLK','TFT_MOSI','TFT_CS','TFT_DC','TFT_RST']})
pin_colors.update({str(pins['ULTRA_TRIG']):PURPLE,str(pins['ULTRA_ECHO']):PURPLE,str(pins['SERVO_GPIO']):ORANGE})
for side,names in [('L',left),('R',right)]:
    for i,name in enumerate(names):
        x=700 if side=='L' else 1100;y=400+i*60
        color=pin_colors.get(name, V3 if name=='3V3' else V5 if name=='5V' else GND if name=='GND' else '#9AA8B0')
        rect(x-12,y-12,24,24,'#D4AF58','#B08D3A',2)
        dot(x,y,color,5)
        text(x+(25 if side=='L' else -25),y+9,name,25,color if color not in (GND,) else '#CFD7E2',True,'start' if side=='L' else 'end')

# Modules are logical header connections; exact module header order was not photographed.
rect(55,330,345,460,'#FFFFFF','#9DD7D0',3)
text(80,375,'RC522 RFID',30,GREEN,True)
text(80,412,'3.3V → P3V3',22,V3,True)
text(80,447,'GND → PGND',22,GND,True)
rf_ports=[('SCK',500),('MOSI',560),('SDA / CS',620),('RST',680),('MISO',740)]
for label,y in rf_ports:text(80,y+8,label,25,GREEN,True);dot(400,y,GREEN)
text(80,778,'IRQ 不接',20,MUTED)
line([(400,500),(450,500),(450,700),(700,700)],GREEN)
line([(400,560),(480,560),(480,760),(700,760)],GREEN)
line([(400,620),(510,620),(510,1000),(700,1000)],GREEN)
line([(400,680),(540,680),(540,1060),(700,1060)],GREEN)
line([(400,740),(660,740),(660,230),(1190,230),(1190,460),(1100,460)],GREEN)
text(1200,360,'MISO → GPIO2',21,GREEN,True)

rect(1410,330,335,330,'#FFFFFF','#F3C98C',3)
text(1435,375,'定位型舵机',30,ORANGE,True)
text(1435,413,'SG90 / MG90S',23,MUTED)
text(1435,528,'橙 / 黄：信号',24,ORANGE,True)
text(1435,581,'红：P5V',24,V5,True)
text(1435,628,'棕：PGND',24,'#79513A',True)
line([(1100,520),(1410,520)],ORANGE,5);dot(1410,520,ORANGE)
text(1250,500,'GPIO3',23,ORANGE,True,'middle')

rect(1410,747,335,360,'#FFFFFF','#C7B5F3',3)
text(1435,790,'HC-SR04',30,PURPLE,True)
text(1435,828,'ECHO',25,PURPLE,True)
text(1435,888,'TRIG',25,PURPLE,True)
text(1435,991,'VCC → P5V',23,V5,True)
text(1435,1040,'GND → PGND',23,GND,True)
line([(1100,880),(1410,880)],PURPLE);dot(1410,880,PURPLE)
line([(1100,820),(1270,820)],PURPLE)
rect(1270,807,70,26,'#FFFFFF',PURPLE,3)
line([(1340,820),(1410,820)],PURPLE);dot(1410,820,PURPLE)
text(1305,793,'R1',22,PURPLE,True,'middle')
dot(1200,820,PURPLE,7)
line([(1200,820),(1200,700)],PURPLE)
rect(1187,640,26,60,'#FFFFFF',PURPLE,3)
text(1223,680,'R2',22,PURPLE,True)
line([(1200,640),(1200,610)],GND)
endpoint(1200,610,'PGND',GND)
text(1435,1083,'GPIO22 接分压中点',20,PURPLE,True)

rect(55,957,345,430,'#FFFFFF','#A7C2F7',3)
text(80,998,'ST7735S TFT',29,BLUE,True)
for label,y in [('SCK / CLK',1040),('SDA / MOSI',1100),('SC / CS',1160),('DC / A0',1220),('RST / RES',1280)]:
    text(80,y+8,label,24,BLUE,True);dot(400,y,BLUE)
text(80,1335,'VDD + BLK* → P3V3',20,V3,True)
text(80,1370,'GND → PGND',20,GND,True)
line([(700,820),(620,820),(620,1040),(400,1040)],BLUE)
line([(700,880),(590,880),(590,1100),(400,1100)],BLUE)
line([(1100,1060),(1290,1060),(1290,1400),(430,1400),(430,1160),(400,1160)],BLUE)
line([(1100,1000),(1320,1000),(1320,1440),(460,1440),(460,1220),(400,1220)],BLUE)
line([(1100,940),(1350,940),(1350,1480),(490,1480),(490,1280),(400,1280)],BLUE)

# Power port labels are ordinary same-name electrical nets, avoiding a spaghetti drawing.
line([(700,400),(645,400)],GND);endpoint(645,400,'PGND',GND,'end')
line([(700,460),(645,460)],V3);endpoint(645,460,'P3V3',V3,'end')
line([(700,1240),(645,1240)],V5);endpoint(645,1240,'P5V',V5,'end')
text(1410,1210,'GPIO12 / 13：USB 专用',23,MUTED,True)
text(1410,1250,'本项目不接外设',22,MUTED)
text(1410,1350,'R1 / R2 沿用现有分压器',21,MUTED)
text(1410,1387,'阻值未提供，未在图中猜测',21,MUTED)

# Electrical connections must appear above the board body and have endpoint dots.
for side,name in [('L','6'),('L','7'),('L','10'),('L','11'),('R','2'),('R','3'),('L','0'),('L','1'),('R','18'),('R','19'),('R','20'),('R','21'),('R','22')]:
    x,y=coords[(side,name)];dot(x,y,pin_colors[name],7)

text(55,1551,'电源分线：同名 P3V3 / P5V / PGND 端点各自连接',29,INK,True)
rect(55,1580,525,400,'#FFF1F8','#E6ADC9')
rect(635,1580,525,400,'#FFF1F1','#F0B0B0')
rect(1215,1580,530,400,'#EFF3F7','#BDC9D7')
for x,label,color in [(95,'P3V3 ← ESP 3V3',V3),(675,'P5V ← ESP 5V',V5),(1255,'PGND ← ESP GND',GND)]:
    text(x,1627,label,27,color,True)

def branches(x,rows,color):
    line([(x,1660),(x,rows[-1][0])],color)
    for y,label in rows:
        dot(x,y,color);line([(x,y),(x+45,y)],color);text(x+65,y+8,label,24,color,True)
branches(95,[(1702,'RC522：3.3V'),(1800,'TFT：VDD'),(1898,'TFT：BLK*')],V3)
branches(675,[(1730,'舵机：红线'),(1875,'HC-SR04：VCC')],V5)
branches(1255,[(1687,'RC522：GND'),(1745,'TFT：GND'),(1803,'HC-SR04：GND'),(1861,'舵机：棕线'),(1919,'R2 下端')],GND)
text(55,2040,'ESP 的孔位按这张实物照片核对；模块端按引脚名称接，不按图形位置数针。',25,INK,True)
text(55,2086,'分线点可用端子或绝缘焊接分线。3.3V 与 5V 分开；所有模块共地。',25,INK)
text(55,2132,'* BLK 直连 3.3V 需要模块自带背光限流。ECHO 不可直接接 GPIO22。',24,MUTED)
text(55,2178,'不要同时并接电脑和充电宝的正极供电；安装机构后再校准舵机位置。',24,MUTED)
text(55,2224,'照片来源：用户提供 2026-12-08 18:53:14 · 固件 GPIO：main/config.h / 2.0.6',22,MUTED)

svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">']
svg.append('<title>Photo-confirmed ESP32-C6 30-pin wiring layout, antenna up and USB down</title>')
for item in items:
    typ=item['type']
    if typ=='rect':svg.append('<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke}" stroke-width="{width}" rx="8"/>'.format(**item))
    elif typ=='line':
        points=' '.join(f'{x},{y}' for x,y in item['points'])
        svg.append(f'<polyline points="{points}" fill="none" stroke="{item["color"]}" stroke-width="{item["width"]}" stroke-linejoin="round" stroke-linecap="round"/>')
    elif typ=='circle':svg.append('<circle cx="{x}" cy="{y}" r="{radius}" fill="{fill}"/>'.format(**item))
    else:
        weight='700' if item['bold'] else '400'
        svg.append(f'<text x="{item["x"]}" y="{item["y"]}" font-family="Microsoft YaHei,Noto Sans CJK SC,sans-serif" font-size="{item["size"]}" font-weight="{weight}" fill="{item["color"]}" text-anchor="{item["anchor"]}">{escape(item["value"])}</text>')
svg.append('</svg>')
(OUT/'Studentlocker_physical_wiring.svg').write_text('\n'.join(svg),encoding='utf-8')
(OUT/'physical_draw_commands.json').write_text(json.dumps(items,ensure_ascii=False),encoding='utf-8')
print('Photo map:',OUT/'photo_confirmed_header_map.json')
print('Diagram:',OUT/'Studentlocker_physical_wiring.svg')
