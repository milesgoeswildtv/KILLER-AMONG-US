"""Bake decorative fixture pools for the canonical HQ surface plan."""
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[1]
plan = json.loads(subprocess.check_output(["node", "--input-type=module", "--eval", """
import { FLOORS, ROOMS } from './realtime/shared/world.js';
import { hqFixture, lightBounds } from './realtime/client/hq-style.js';
console.log(JSON.stringify({rooms:ROOMS, lights:FLOORS.L0.walls.map(hqFixture).filter(Boolean), bounds:lightBounds}));
"""], cwd=root))
size = 512
xmin, zmin, xmax, zmax = plan["bounds"]
z, x = np.mgrid[:size, :size].astype(np.float32)
x = xmin + (x+.5) * (xmax-xmin) / size
z = zmin + (z+.5) * (zmax-zmin) / size
areas = np.zeros((size, size), dtype=np.uint8)
ids = {"gallery": 0}
for idx, room in enumerate(plan["rooms"], 1):
    b = room["rect"]
    areas[(x>=b["x1"]) & (x<=b["x2"]) & (z>=b["z1"]) & (z<=b["z2"])] = idx
    ids[room["id"]] = idx
rgb = np.zeros((size, size, 3), dtype=np.float32)
reflections = np.zeros((size, size), dtype=np.float32)
for light in plan["lights"]:
    dx, dz = x-light["x"], z-light["z"]
    inward = dx*light["nx"] + dz*light["nz"]
    cross = dz*light["nx"] - dx*light["nz"]
    # Tight wall wash, then a wider elliptical footprint. Mask on canonical room.
    falloff = .84*np.exp(-.58*(inward-1.06)**2-.49*cross**2)
    falloff += .20*np.exp(-.092*(inward-1.46)**2-.115*cross**2)
    same_room = (inward > -.20) & (areas==ids[light["room"]])
    falloff *= same_room
    rgb += falloff[..., None] * np.array(light["color"], dtype=np.float32)
    reflections += same_room * np.exp(-.88 * (inward-.91)**2-10*cross**2) * (
        1. - .12 * np.cos(21*inward + light["x"]*.7)
    )
# Source texture rows are reversed so Three.js's default Y inversion maps world Z.
rgba = np.dstack([rgb, .015+.985*reflections])
bitmap = Image.fromarray(np.uint8(np.rint(np.clip(rgba[::-1], 0, 1)*255)))
bitmap.save(root/"public/assets/hq-materials/fixture-pools.webp", lossless=True, method=6)
print(f"Baked {len(plan['lights'])} placed fixtures")
