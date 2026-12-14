"""Build original texture swatches and Casino textiles from reproducible sources."""
import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFont

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('output',type=Path)
parser.add_argument('--wood',type=Path,required=True)
args=parser.parse_args()
args.output.mkdir(parents=True,exist_ok=True)
rng=np.random.default_rng(49821)
size=512
v,u=np.indices((size,size))/size
fine=rng.uniform(-1,1,(size,size))
coarse=np.asarray(Image.fromarray(np.uint8(rng.uniform(0,255,(14,14)))).resize((size,size),Image.Resampling.BICUBIC))/127.-1.


def channels(hexstring):
    return np.array(tuple(bytes.fromhex(hexstring)),dtype=float)


def color(name,tone,pattern):
    pixels=np.uint8(np.clip(channels(tone)[None,None,:]*pattern[:,:,None],0,255))
    Image.fromarray(pixels).save(args.output/(name+'.jpg'),quality=89,optimize=True)


def normal(name,height,strength):
    dx=(np.roll(height,-1,1)-np.roll(height,1,1))*strength
    dy=(np.roll(height,-1,0)-np.roll(height,1,0))*strength
    n=np.stack((-dx,dy,np.ones_like(height)),axis=2)
    n/=np.linalg.norm(n,axis=2,keepdims=True)
    Image.fromarray(np.uint8((n*.5+.5)*255)).save(args.output/(name+'-normal.png'),optimize=True)


weave=np.sin(u*2*np.pi*95)*np.cos(v*2*np.pi*95)
leather=.92+coarse*.13+fine*.13
textile=.95+fine*.11+coarse*.09+weave*.08
plush=.96+fine*.20+coarse*.16+weave*.045
hair=.88+np.sin(u*np.pi*94+np.sin(v*11))*.105+fine*.05
for name,tone,pattern in (
    ('black-leather','393039',leather),
    ('tailored','2b2934',textile),
    ('charcoal-denim','443f45',textile+.05*np.sin((u+v)*350)),
    ('ivory-knit','d0b2a4',textile),
    ('rose-plush','cb7e8c',plush),
    ('ivory-plush','e8bdab',plush),
    ('oxblood-satin','8a293b',.93+coarse*.11),
    ('brown-hair','4c2c2b',hair),
    ('dark-hair','3b2a34',hair),
    ('felt','254d41',textile),
):
    color(name,tone,pattern)
normal('cloth',fine*.20+weave*.16,.23)
normal('plush',fine*.26+coarse*.19,.32)
normal('leather',fine*.12+coarse*.22,.22)
normal('hair',np.sin(u*np.pi*94+np.sin(v*11))*.18,.28)
fishnet=.82+coarse*.1
fishnet[np.minimum(np.abs(np.sin((u+v)*np.pi*36)),np.abs(np.sin((u-v)*np.pi*36)))<.31]*=.32
color('fishnet','966e64',fishnet)

for channel in ('diff','normal','rough'):
    with Image.open(args.wood/(channel+'.jpg')) as original:
        im=original.resize((512,512),Image.Resampling.LANCZOS)
        if channel=='diff':
            im=ImageEnhance.Brightness(im).enhance(.57)
            im=ImageEnhance.Color(im).enhance(.80)
        im.save(args.output/('walnut-'+channel+'.jpg'),quality=88,optimize=True)

def casino_felt():
    im=Image.open(args.output/'felt.jpg').convert('RGB').resize((1024,640))
    draw=ImageDraw.Draw(im)
    ink=(176,154,115)
    draw.rounded_rectangle((70,66,954,574),radius=175,outline=ink,width=4)
    draw.rounded_rectangle((78,74,946,566),radius=168,outline=(107,115,88),width=2)
    for index in range(5):
        x=220+index*145
        draw.rounded_rectangle((x-36,146,x+36,253),radius=10,outline=(139,132,98),width=3)
        draw.ellipse((x-23,441,x+23,487),outline=(139,132,98),width=3)
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',36)
    minor=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14)
    draw.text((512,311),'FULL TILT',anchor='mm',fill=ink,font=font)
    draw.text((512,350),'PRIVATE GAMING',anchor='mm',fill=(158,146,113),font=minor)
    im.save(args.output/'casino-felt.jpg',quality=92,optimize=True)

casino_felt()
