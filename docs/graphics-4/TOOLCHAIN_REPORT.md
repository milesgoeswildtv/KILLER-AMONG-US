# Graphics 4.0 toolchain

## Verified tools

| Tool | Version and source | License | Verified operation |
| --- | --- | --- | --- |
| Blender | 4.3.2, Debian package | GPL | Headless mesh editing, UV lofts, armature weights, Cycles CPU color baking, animated diagnostics, GLB and packed Blender files |
| MPFB | Official MakeHuman Community release 2.0.18 | GPL-3.0-or-later for the extension. Bundled anatomy, targets, UV and weights are CC0 | Headless generation with individual proportions and skin weights mapped to the 32-joint runtime armature |
| Python | 3.12.14 system runtime, Pillow 13.0.0, NumPy 2.3.5, SciPy 1.17.0 | PSF, HPND and BSD family | Texture generation, full-size alpha matting and review composites |
| Node.js | 24.22.3 system runtime | MIT | Vite build, local six-seat match server and reporting |
| Three.js | 0.180.0 from the realtime lockfile | MIT | WebGL 2 GLB loading, rig animation and integrated materials |
| glTF Validator | 2.0.0-dev.3.10, Khronos npm package | Apache-2.0 | Validated nine exported GLBs |
| Playwright | 1.56.1 from the lockfile | Apache-2.0 | Local Chromium rendering, viewport capture and gameplay automation |

The development machine runs Debian 13 x86-64. It had approximately 27 GB of free storage, a 16 GiB memory limit and a four CPU quota at audit. Hardware GPU access was unavailable. Blender baking used the CPU. Chromium used ANGLE SwiftShader. Tool caches are disposable.

## Reproduce the source assets

Run from the repository root. The recipes build derivatives into the chosen locations. Keep the tools, packed sources and approved masters outside the web root.

```sh
ART=prototypes/vertical-slice-001/realtime/production/art-studio
TOOLS=/tmp/kau-gfx4-tools
SOURCES=/tmp/kau-gfx4-sources
RUNTIME=prototypes/vertical-slice-001/public/assets/graphics4
REVIEWS=/tmp/kau-gfx4-diagnostics
bash "$ART/bootstrap.sh" "$TOOLS"
python "$ART/make-textures.py" "$SOURCES/textures" --wood "$TOOLS/wood"
blender -b --factory-startup -t 3 --python-exit-code 1 --python "$ART/build-casino.py" -- "$SOURCES/textures" "$RUNTIME" "$SOURCES"
XDG_CONFIG_HOME="$TOOLS/config" blender -b --factory-startup -t 3 --python-exit-code 1 --python "$ART/build-characters.py" -- "$SOURCES/textures" "$RUNTIME" "$SOURCES"
blender -b --factory-startup -t 3 --python-exit-code 1 --python "$ART/render-diagnostics.py" -- "$SOURCES" "$REVIEWS"
```

Requires curl, unzip, checksum utilities and DejaVu Sans for diegetic table markings. The extraction pins the original MPFB archive and Poly Haven textures. The Blender release must match the extension path in the bootstrap script.

The source exports include edited human anatomy. They still need manual anatomy, cloth, facial likeness and deformation review. Detailed tattoo and hairstyle reconstruction remains open. The GLBs use embedded color and normal textures plus runtime-generated tangent space. The Khronos results contain zero errors and retain portability warnings for tangent space and nested skinned meshes. The production renderer already supports KTX2. Basis encoding and Meshopt compression of these derivatives remain unmeasured. No additional paid tooling is required to reproduce the review.
