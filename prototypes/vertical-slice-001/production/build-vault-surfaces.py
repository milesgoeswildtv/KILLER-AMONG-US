"""Generate original, repeatable Vault finish maps from periodic noise."""
from pathlib import Path

import numpy as np
from PIL import Image

OUTPUT = Path(__file__).resolve().parents[1] / "public" / "assets" / "vault"
SIZE = 512
rng = np.random.default_rng(5218)

def noise(width, height):
    coarse = rng.integers(0, 256, (height, width), dtype=np.uint8)
    periodic = np.tile(coarse, (3, 3))
    image = Image.fromarray(periodic).resize((SIZE * 3, SIZE * 3), Image.Resampling.BICUBIC)
    return np.asarray(image, dtype=float)[SIZE:SIZE*2, SIZE:SIZE*2] / 255 - .5

def rgb(data, name):
    Image.fromarray(np.rint(data).clip(0, 255).astype(np.uint8)).save(
        OUTPUT / (name + ".webp"), quality=86, method=6
    )

def normal(field, intensity, name):
    x = (np.roll(field, 1, axis=1) - np.roll(field, -1, axis=1)) * intensity
    y = (np.roll(field, -1, axis=0) - np.roll(field, 1, axis=0)) * intensity
    field = np.stack([x, y, np.ones_like(x)], axis=-1)
    field /= np.linalg.norm(field, axis=-1, keepdims=True)
    rgb(127.5 + field * 127.5, name)

OUTPUT.mkdir(parents=True, exist_ok=True)
v, u = np.mgrid[:SIZE, :SIZE] / SIZE
cloud = noise(7, 7)
aggregate = noise(52, 52)
grit = noise(211, 211)
warp = (cloud * 1.25 + noise(17, 13) * .22 + aggregate * .032)
calcite = np.abs(np.sin(np.pi * (u * 3 - v * 2 + warp)))
branch = np.abs(np.sin(np.pi * (u * 5 - v * 4 + warp * 1.56 + .37)))
seams = np.exp(-calcite * 35) * (.73 + cloud * .5)
seams += np.exp(-branch * 58) * (.10 + .27 * np.maximum(0, 1 - calcite * 2))
stone = cloud * 18 + aggregate * 13 + grit * 8 + 9 * np.exp(-calcite * 8)
rgb(np.array([57, 51, 46]) + stone[..., None] + seams[..., None] * np.array([53, 42, 32]), "limestone")
normal(aggregate * .23 + grit * .048 + seams * .034, 1.4, "limestone-normal")

rolling = noise(192, 20)
oxidation = noise(14, 14)
abrasion = noise(95, 26) * noise(16, 13)
steel = rolling * 9 + grit * 9 + cloud * 8 + oxidation * 12 + abrasion * 8
rgb(np.array([75, 70, 64]) + steel[..., None] + oxidation[..., None] * np.array([11, 4, -6]), "gunmetal")
normal(rolling * .072 + grit * .062 + abrasion * .08, .94, "gunmetal-normal")

# The appraisal counter uses a separate sealed, veined black marble slab.
# Distinct ridge scales keep it identifiable beside the honed limestone.
stone_warp = noise(6, 8) * .93 + noise(16, 13) * .22 + aggregate * .017
seam = np.abs(np.sin(np.pi * (3*u + 2*v + stone_warp)))
cross = np.abs(np.sin(np.pi * (7*u - 5*v + stone_warp * 1.28 + .42)))
vein = np.exp(-seam*61) * (.65 + cloud*.28)
vein += np.exp(-cross*86) * .22 * np.exp(-seam*7)
stone_cloud = cloud*22 + aggregate*7 + grit*6 + np.exp(-seam*8)*8
rgb(np.array([34, 34, 32]) + stone_cloud[..., None]
    + vein[..., None]*np.array([152, 123, 93]), "counter-marble")
normal(aggregate*.098 + grit*.046 + vein*.033, 1.36, "counter-marble-normal")
rgb(255*(.58 + cloud*.20 + grit*.075 - vein*.16), "counter-marble-rough")
# Floor wear reads through specular response, even under a single flashlight.
tread = .77 + noise(9, 13)*.19 + aggregate*.13 + grit*.075
rgb(255*np.clip(tread, .57, .97), "limestone-rough")
