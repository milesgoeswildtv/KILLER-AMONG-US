"""Bake compact floor irradiance maps for the reference two-floor sector."""
from math import exp
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT/'public/assets/lighting'
DEST.mkdir(exist_ok=True)
PROFILES = {
    "l0": (
        (-9,-18.2,15.55,4.16),
        [(-6.4,-4.7,1.12),(-1.1,.5,.67),(5.6,-1.4,.72),(4.85,-11.8,.68),(11.5,-16.45,.54)],
        [(-6.5,-4.7,1.4,.5),(-4.4,-3.8,.9,.55),(-2.83,2.4,.66,.39),(10.1,-17.36,1.05,.41)],
    ),
    "b1": (
        (3.1,-20.6,13.5,-7.9),
        [(4.6,-9.7,.42),(4.75,-13.1,.51),(4.8,-17.0,.45),(10.8,-16.9,.48)],
        [(3.36,-12,.18,1.5),(6.18,-13.8,.21,.4),(10,-17.85,1.9,.15)],
    ),
}
for floor,(bounds,fixtures,occluders) in PROFILES.items():
    min_x,min_z,max_x,max_z=bounds
    size=384 if floor=='l0' else 256
    image=Image.new('RGB',(size,size))
    pixels=image.load()
    for py in range(size):
        z=min_z+(max_z-min_z)*py/(size-1)
        for px in range(size):
            x=min_x+(max_x-min_x)*px/(size-1)
            indirect=0.0
            for lx,lz,power in fixtures:
                d2=(x-lx)**2+(z-lz)**2
                visibility=.24 if floor=='l0' and (lx<2)!=(x<2) and not -1.8<z<.18 else 1
                indirect+=power*(.65*exp(-d2/5.2)+.35*exp(-d2/24))*visibility
            occlusion=sum(.29*exp(-((x-ox)/wx)**4-((z-oz)/wz)**4) for ox,oz,wx,wz in occluders)
            warm=(.95,.76,.56) if floor=='l0' else (.55,.73,.67)
            pixels[px,py]=tuple(min(240,round((.065+indirect*c*.68)*196*(1-min(.66,occlusion)))) for c in warm)
    image.save(DEST/f'{floor}-indirect.webp','WEBP',quality=84,method=6)
    print(DEST/f'{floor}-indirect.webp')
