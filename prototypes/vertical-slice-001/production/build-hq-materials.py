"""Generate original tileable HQ texture sets and their bounded runtime derivatives."""
from pathlib import Path

import numpy as np
from PIL import Image

OUTPUT = Path(__file__).resolve().parents[1] / "public/assets/hq-materials"
SIZE = 2048
OUTPUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(84215)
v, u = np.mgrid[:SIZE, :SIZE].astype(np.float32) / SIZE


def noise(w, h):
    """Interpolate periodically so opposite texture edges agree through mipmapping."""
    grid = rng.integers(0, 256, (h, w), dtype=np.uint8)
    margins = 3
    wrapped = Image.fromarray(np.pad(grid, margins, mode="wrap"))
    box = (margins, margins, margins + w, margins + h)
    return np.asarray(wrapped.resize((SIZE, SIZE), Image.Resampling.BICUBIC, box), np.float32) / 255 - .5


def wave(axis):
    return np.sin(axis * (2 * np.pi))


def line(axis, width):
    return np.exp(-np.abs(wave(axis)) * width)


def image(field):
    return Image.fromarray(np.uint8(np.clip(np.rint(field), 0, 255)))


def write(name, color, height, rough, metal=0, ao=1):
    gx = (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * 6
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 6
    magnitude = np.sqrt(1 + gx * gx + gy * gy)
    normal = 127.5 + 127.5 * np.stack((gx/magnitude, gy/magnitude, 1/magnitude), axis=-1)
    packed = np.stack(np.broadcast_arrays(ao, rough, metal), axis=-1) * 255
    src = {"base": image(color), "normal": image(normal), "orm": image(packed)}
    for size in (512, 1024, 2048):
        for kind, bitmap in src.items():
            if size != 1024 and kind != "base":
                continue
            derivative = bitmap if size == SIZE else bitmap.resize((size, size), Image.Resampling.LANCZOS)
            # Lossless normal/ORM values after resampling. Base color is visually compressed.
            derivative.save(OUTPUT / f"{name}-{size}-{kind}.webp",
                            lossless=kind != "base", quality=86 if kind == "base" else 70, method=4)


def tone(rgb, variation):
    return np.array(rgb, dtype=np.float32) + variation[..., None]


cloud = noise(8, 8)
grain = noise(391, 397)
wear = noise(78, 84)
wash = .60 * cloud + .40 * noise(21, 25)

# Honed limestone and black marble with branching mineral veins and worn grout.
for name, base, polish in (("stone", (77, 69, 59), .56), ("marble", (52, 47, 45), .38)):
    fractures = noise(6, 7) * .59 + noise(31, 33) * .21 + grain * .025
    major = line(u + 2*v + fractures, 26)
    minor = line(3*u - v + fractures * 1.74, 65) * (.43 + .48 * line(u + 2*v + fractures, 5))
    calcite = major * (15 if name == "stone" else 45) + minor * (8 if name == "stone" else 25)
    relief = .05 * wash + .020 * wear + .003 * grain + calcite * .00058
    write(name, tone(base, wash * 23 + grain * 7 + wear * 12) + calcite[..., None] * [1.28, 1, .76],
          relief, np.clip(polish + .23 * wash + .09 * wear, .24, .74), .03, .93 + .09 * wash)

# Poured, damp concrete with tooling, patches, pinholes, and exposed fine aggregate.
pores = np.clip((noise(273, 319) - .23) * 3.9, 0, 1)
streak = noise(74, 4)
concrete = tone((76, 73, 68), cloud*17+wash*24+grain*16+streak*9-pores*22)
write("concrete", concrete, .04*wash+.013*wear+.004*grain-pores*.006,
      np.clip(.61 + .17*wash + .12*wear, .43, .79), 0, 1 - pores*.27)

# Dark steel and aged brass use directional scratches, oxidation and worn highlights.
for name, base, alloy, roughness in (("steel",(80, 77, 71),.68,.52),("brass",(135, 101, 64),.78,.45)):
    brush = noise(4, 684)
    corrosion = np.clip((noise(16, 13) + wash*.66 - .12)*2.8, 0, 1)
    scratches = np.maximum(0, noise(11, 879) - .32) * 6
    write(name, tone(base, brush*17+grain*6+cloud*22+scratches*13-corrosion*24),
          brush*.0035+wear*.005+scratches*.002+corrosion*.017,
          np.clip(roughness+brush*.05+corrosion*.30-scratches*.04,.30,.87),
          alloy*(1-.84*corrosion), 1-.24*corrosion)

# Open-pore dark walnut and distressed oxblood leather for bars, desks and booths.
fiber = wave(22*u + noise(17, 3)*.51 + wave(3*v)*.114 + wave(u)*.241)
veins = line(102*u + wave(7*u) + noise(22, 3)*.32, 7)
timber = fiber * 5 + grain * 4 + noise(212, 5)*15 - veins*9 + cloud*17
write("wood", tone((82, 48, 31), timber), fiber*.006+grain*.001-veins*.005,
      .55 + wash*.23+veins*.13, 0, 1-veins*.15)

cells = 1 - np.maximum(np.abs(wave(201*u+noise(88, 96)*.60)), np.abs(wave(213*v+noise(96, 81)*.60)))
creases = line(u+v+noise(19, 21)*.86, 26)
write("leather", tone((79,32,38), wash*26+cells*14+grain*8-creases*9),
      .008*cells-.013*creases+.015*wear, .56-.14*cells+.17*creases+.1*wear, 0,
      .97-.12*creases)

# Glazed service ceramics and actual repeating iron mesh over a dark recess.
seam = np.maximum(line(3*u, 74), line(3*v, 74))
write("tile", tone((133, 140, 133), wash*43+grain*12-seam*62), -.025*seam+wear*.008,
      .57+.28*seam+.1*wear, 0, .98-.29*seam)
lattice = np.maximum(line(6*(u+v), 5), line(6*(u-v), 5))
write("grating", tone((22,19,16), lattice*52+wear*12+grain*6), lattice*.041+grain*.003,
      np.clip(.85-.35*lattice+.13*wear,.34,.94), lattice*.72, .39+.61*lattice)

# Woven casino felt and repeating jacquard upholstery with subtle nap.
weave = wave(303*u) * wave(301*v) * .5 + grain*.65
write("felt", tone((56, 71, 58), weave*12+wash*23), weave*.005+wear*.003,
      .84 + .14*wash+.05*weave)
diamond = np.minimum(1, line(2*(u+v),12)+line(2*(u-v),12))
petal = np.maximum(0, wave(4*u)*wave(4*v))**4 * np.maximum(0, wave(8*u+.25)*wave(8*v+.25))
write("jacquard", tone((64,32,37), diamond*24+petal*37+weave*10+wash*18),
      weave*.005+diamond*.008+petal*.006, .78 + .11*wash - .10*petal)
