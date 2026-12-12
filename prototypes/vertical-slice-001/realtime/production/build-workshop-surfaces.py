"""Create the repeatable material inputs and linear irradiance bake for Graphics 2.0."""
from pathlib import Path
import json

import numpy as np
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[2]
output = root / 'public/assets/graphics2'
output.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(4317)
n = 768
x, y = np.meshgrid(np.arange(n)/n, np.arange(n)/n)


def noise(scale):
    field = np.zeros_like(x)
    for _ in range(18):
        a, b = rng.integers(-scale, scale + 1, size=2)
        field += np.cos((a*x+b*y)*2*np.pi+rng.uniform(0, 2*np.pi))
    return np.clip(field/8, -1, 1)


def save(name, values, limit=255):
    image = Image.fromarray((np.clip(values, 0, 1)*limit).astype('uint8'))
    image.save(output / (name+'.webp'), quality=88, method=6)
    return image


fine, grain, pores, swells, broad = (noise(k) for k in (190, 96, 49, 13, 5))
nicks = np.power(np.maximum(pores, 0), 3)
aggregate = fine*.019 + grain*.047 + swells*.058 + broad*.072 - nicks*.072
cement = (np.array([.55, .54, .49])+aggregate[...,None])
save('cement', cement).resize((384,384), Image.Resampling.LANCZOS).save(output/'cement-mobile.webp',quality=85)
steel = np.array([.57,.59,.58]) + (np.sin(y*2*np.pi*176+x*.55)*.022+grain*.025+broad*.09+nicks*.08)[...,None]
save('steel',steel)
height = fine*.05 + grain*.12 - nicks*.24 + swells*.07
du = np.roll(height,-1,1)-np.roll(height,1,1)
dv = np.roll(height,1,0)-np.roll(height,-1,0)
normal = np.stack((-du*1.75,-dv*1.75,np.ones_like(du)),axis=-1)
normal /= np.linalg.norm(normal,axis=-1,keepdims=True)
save('normal',normal*.5+.5).resize((384,384),Image.Resampling.LANCZOS).save(output/'normal-mobile.webp',quality=85)
roughness = np.clip(.68 + broad*.25 + swells*.21 - nicks*.3,.25,.93)
save('roughness',np.stack((np.ones_like(roughness),roughness,np.ones_like(roughness)),axis=-1))

# Linear world-space diffuse irradiance and contact occlusion. Use canonical plan
# rectangles for furniture footprint masks, and authored fluorescent pools.
plan = json.loads((root/'production/hq-blueprint.json').read_text())
area = next(a for a in plan['areas'] if a['id']=='workshop')['bounds']
world_x, world_z = np.meshgrid(np.linspace(5,22,512),np.linspace(53.5,42.5,384))
pool = np.full_like(world_x,.22)
for lx,lz,strength,sx,sz in ((7.8,45.3,.7,1.9,1.6),(11,47.4,.79,1.4,2.3),
                            (13.8,49.7,.72,2.0,1.17),(17.3,48.2,.58,1.65,.7),(20,48.2,.48,1.7,1.25)):
    pool += strength*np.exp(-((world_x-lx)/sx)**2-((world_z-lz)/sz)**2)
for u,v,w,d in ((.13,.09,1.86,1.11),(.40,.43,1.86,1.11),(.83,.13,1.55,.62),(.72,.57,1.86,1.11)):
    ox=area[0]+(area[2]-area[0])*u
    oz=area[1]+(area[3]-area[1])*v
    dist2=(np.maximum(np.abs(world_x-ox)-w/2,0)**2+np.maximum(np.abs(world_z-oz)-d/2,0)**2)
    pool *= 1-.68*np.exp(-dist2/.095)
wall = np.minimum.reduce([world_x-5.1,16-world_x,world_z-43.47,53.02-world_z])
pool *= np.where(wall>=0,1-.42*np.exp(-wall*8),1)
save('workshop-irradiance',np.clip(pool,0,1))

r=np.hypot(x-.5,y-.5)*2
cookie=np.exp(-r*r*2.4)*(.86+.10*np.sin(r*20)*np.exp(-r*2))
cookie *= np.clip(1-(r-.69)*3.2,0,1)
save('flash-cookie',np.dstack([cookie]*3))

# A neutral equirectangular reflection rig with two soft strip luminaries.
def lobe(u,v,sx,sy):
    return np.exp(-((np.minimum(abs(x-u),1-abs(x-u))/sx)**2+((y-v)/sy)**2))
env = np.array([.075,.081,.081]) + lobe(.18,.26,.13,.021)[...,None]*[.56,.64,.65]
env += lobe(.66,.38,.13,.028)[...,None]*[.54,.43,.31]
env += lobe(.89,.61,.08,.12)[...,None]*[.13,.045,.03]
save('strip-reflections',env).resize((512,256),Image.Resampling.LANCZOS).save(output/'strip-reflections.webp',quality=87)

# Gridded safety/decal atlas. Alpha is kept independent of the floor texture.
atlas=Image.new('RGBA',(768,384))
draw=ImageDraw.Draw(atlas)
fonts='/usr/share/fonts/truetype/dejavu/DejaVuSans'
bold=ImageFont.truetype(fonts+'-Bold.ttf',34)
small=ImageFont.truetype(fonts+'Mono.ttf',19)
gold='#c4944a'
draw.rounded_rectangle((14,14,368,173),radius=7,outline=gold,width=5)
draw.text((36,39),'SERVICE BAY',fill='#c9b78a',font=bold)
draw.text((37,99),'S-04   MECHANICAL',fill='#b2986b',font=small)
draw.line((36,135,337,135),fill=gold,width=3)
draw.rounded_rectangle((397,17,756,174),radius=8,fill='#232723',outline='#73694c',width=4)
draw.text((416,40),'WORKSHOP',fill='#e8d4a4',font=bold)
draw.text((416,101),'FULL TILT HQ  /  STAFF',fill='#c6a572',font=small)
draw.rectangle((16,214,368,349),fill='#7b2f28',outline='#65533b',width=4)
draw.text((38,238),'HIGH VOLTAGE',fill='#ead6a4',font=bold)
draw.text((38,305),'LOCAL BREAKER  SW',fill='#ebc67a',font=small)
draw.rectangle((400,219,754,356),fill='#b6924f')
for i in range(424,730,42):
    draw.polygon([(i,221),(i+24,221),(i-14,355),(i-34,355)],fill='#282924')
for _ in range(1100):
    px,py=rng.integers(0,[768,384])
    if atlas.getpixel((int(px),int(py)))[3]:
        shade=int(rng.integers(48,117))
        atlas.putpixel((int(px),int(py)),(shade,shade-4,shade-10,120))
atlas.save(output/'decals.webp',quality=91,method=6)
