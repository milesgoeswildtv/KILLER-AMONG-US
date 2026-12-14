"""Generate tileable PBR surface accents and a static contact-occlusion mask."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SIZE = 384
OUT = Path(__file__).resolve().parents[2] / 'public/assets/overdrive'
OUT.mkdir(parents=True, exist_ok=True)
RNG = np.random.default_rng(811)


def periodic_noise(cells_x, cells_y):
    small = RNG.uniform(0, 255, size=(cells_y, cells_x)).astype('uint8')
    tiled = np.tile(small, (3, 3))
    image = Image.fromarray(tiled).resize((SIZE * 3, SIZE * 3), Image.Resampling.BICUBIC)
    return np.asarray(image.crop((SIZE, SIZE, SIZE * 2, SIZE * 2)), dtype='float32') / 255


def save(name, data, quality=86):
    array = np.uint8(np.clip(data, 0, 1) * 255 + .5)
    Image.fromarray(array).save(OUT / f'{name}.webp', quality=quality, method=6)


def normal_map(name, height, strength):
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    normal = np.stack((-dx, dy, np.ones_like(dx)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    save(f'{name}-normal', normal * .5 + .5, 95)


fine = periodic_noise(144, 144)
coarse = periodic_noise(12, 12)
wear = periodic_noise(43, 43)
concrete = coarse * .45 + wear * .34 + fine * .21
pits = np.maximum(0, fine - .69)
save('concrete', .62 + concrete*.29 - pits*.22)
normal_map('concrete', concrete - pits*.7, 1.05)

brushed = periodic_noise(28, 173) * .47 + periodic_noise(3, 91) * .53
save('steel', .63 + brushed*.30-fine*.075)
normal_map('steel', brushed, .46)
save('steel-finish', np.stack((np.ones_like(brushed), .55+wear*.38, .68+brushed*.30), axis=-1))

grain = periodic_noise(163, 7)
save('walnut', .48+grain*.38+coarse*.06)
normal_map('walnut', grain, .30)

weave = np.indices((SIZE, SIZE))
fabric = .68 + .15 * np.sin(weave[0]*np.pi/3)*np.sin(weave[1]*np.pi/3) + fine*.10
save('fabric', fabric)

contact = Image.new('RGBA', (96, 96), (0, 0, 0, 0))
grid = np.linspace(-1, 1, 96)
radius = np.hypot(grid[:, None], grid)
alpha = Image.fromarray(np.uint8(np.maximum(0, 1-radius**1.8)*255))
contact.putalpha(alpha.filter(ImageFilter.GaussianBlur(2)))
contact.save(OUT / 'contact.webp', lossless=True, method=6)
