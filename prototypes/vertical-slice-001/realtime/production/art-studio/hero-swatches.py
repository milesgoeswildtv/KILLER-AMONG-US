"""Generate the two reference tops and roughness swatches from original patterns."""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
size = 512
v, u = np.indices((size, size), dtype=float) / size
rng = np.random.default_rng(1517)
fine = rng.normal(0, .48, (size, size)).clip(-1, 1)
rib = np.cos(u*np.pi*2*57)**4
silk = np.sin((u*.58+v)*2*np.pi*29)*np.cos(v*np.pi*2*37)
for name, tint, pattern, roughness in [
    ("champagne-cowl",(215,197,175),.964+fine*.013+silk*.016,.35+.025*silk),
    ("ribbed-ivory",(211,195,179),.94+fine*.023+.048*rib,.77-.06*rib),
    ("charcoal-worn-denim",(72,66,65),.94+fine*.16+.055*np.sin((u+v)*630)
      +.04*np.cos(u*44+np.sin(v*40)),.72+.051*fine),
]:
    pixels = np.uint8(np.clip(pattern[..., None]*np.array(tint),0,255))
    Image.fromarray(pixels).save(out/(name+".jpg"),quality=92,optimize=True)
    Image.fromarray(np.uint8(np.clip(roughness*255,0,255))).save(out/(name+"-rough.png"),optimize=True)
