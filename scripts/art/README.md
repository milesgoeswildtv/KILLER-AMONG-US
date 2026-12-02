# Rebuild the authored Full Tilt HQ runtime assets

Use the editable `.blend` files in the prior nine-room Blender source archive and the matching geometry JSON inside each room's validation folder. Use the approved geometry for every export. Pipeline inputs are the studio collections, the UV0 material atlases, and existing static fixture objects. Existing room placements and door states come from the game.

Run the exporter using Blender 4.3 or later. For example, for the Casino:

```sh
blender -b /path/to/source/casino/casino.blend --python-exit-code 6 \
  -P scripts/art/export-authored-room.py -- \
  /path/to/source/casino/validation/casino-geometry.json /path/to/output
```

Run the source package's `casino/optimize_glb.py` for the opaque base color, then run `python scripts/art/pack-environment.py /path/to/output/*.glb` for the shared atlases and lossless WebP data maps. Convert the separate 768 × 768 irradiance PNGs to quality 90 WebP. Keep all relative atlas files alongside the GLBs. Copy only these outputs into `public/tabletop/environment/`. The construction of shared floor detailing, partitions, and perimeter fixtures lives in `client/circulation.js`. Its partition runs use the authoritative navigation edge list.

The diagnostic view exists inside `tests/hq-environment-browser.mjs`. It uses the runtime renderer with the gameplay angle and a wider test-only frame. The player camera remains at 30° with fixed scale per viewport and 90° azimuth steps.
