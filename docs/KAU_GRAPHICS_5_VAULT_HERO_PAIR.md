# Vault and Survivor pair review

This branch builds the QUEENPIN and HELLBUNNY Survivor variants, applies a Vault-only finish pass and exercises both in a six-seat local match. The playable map and its interactions, the camera, the multiplayer rules and the Killer variants inherit revision `1c7b39e`. The Vault is the only environment in this review.

## Character review

The approved illustrations were used for hair silhouettes, garments, complexion, makeup, accessories and color. QUEENPIN has a fitted suit with an ivory cowl, squared glasses, auburn swept waves and spade hardware. HELLBUNNY has center-parted dark waves, a pink-lined bomber, a ribbed cropped top, cargo stitching, a chain and a rabbit charm. The retained armature uses the same sockets and shared clip library. The two models use revised arm poses for idle, walk and flashlight clips, with their original durations intact.

| Variant | Triangles | Materials | Embedded images | GLB size | Joints |
| --- | ---: | ---: | ---: | ---: | ---: |
| QUEENPIN Survivor | 37,765 | 21 | 8 | 1.79 MB | 32 |
| QUEENPIN Survivor mobile | 26,271 | 20 | 8 | 1.33 MB | 32 |
| HELLBUNNY Survivor | 36,365 | 25 | 11 | 1.99 MB | 32 |
| HELLBUNNY Survivor mobile | 25,539 | 24 | 11 | 1.56 MB | 32 |

All four GLBs validate with zero errors. HELLBUNNY exports have 10 validator warnings each and QUEENPIN exports have eight each. The review package includes diagnostic renders, editable packed Blender files, comparison sheets and the original approved references for these two roles. Unseen garment and hair surfaces were reconstructed conservatively from the front illustrations.

The pair is playable. It still falls short of the supplied visual standard. The side-by-side diagnostics show simplified facial structure and expression, hair that reads as broad bands, and garment shapes that lack the tailoring and drape of the approved artwork. The candidate adds visual detail and submission cost. A later likeness pass needs individually sculpted heads, garment geometry with believable folds and weight, and more detailed hair. Reducing material slots through atlas baking should accompany that art work before expanding production.

## Vault review

The Vault adds separate limestone floor and black marble counter finishes, each with appropriate normal and roughness response. Brass inlay and recessed cabinet details fit the existing counter footprint. An appraisal lamp adds a bounded local light pool on High and Ultra only when the NW quadrant is powered. Lower presets use the baked material response. A roughness-dependent floor highlight uses the existing occluded flashlight field in BLACKØUT. The Vault door, both electronic entrances, NW generator and loot retain their coordinates and rules.

| Fixed-camera capture | Medium before draws / triangles | Medium candidate draws / triangles | Ultra candidate draws / triangles |
| --- | ---: | ---: | ---: |
| Powered with both Survivors | 152 / 86,726 | 169 / 111,794 | 170 / 111,796 |
| BLACKØUT with flashlight | 153 / 86,738 | 170 / 111,806 | 208 / 154,488 |

Matched images use the same actor coordinates, canonical camera, 1,024 × 576 viewport and 819 × 460 internal render resolution. These are rendered frame counters. The higher Ultra flashlight workload includes additional shadow work. Current surface detail is an incremental pass on the existing room. The wider reference's lighting depth, fixture and prop detail, and character realism remain outstanding.

## Verification

- Realtime tests passed 96 of 96, root tests passed 12 of 12 and prototype simulation tests passed eight of eight. The production Realtime Vite build passed with an existing large-bundle advisory.
- A local authoritative match used six occupied seats, with a rendered player and protocol clients for the other seats. It crossed both Vault entrances, verified flashlight operation, restored only NW power, loaded both new Survivor rigs together and searched `loot:vault:1`. A second browser instance rejoined the same seat with an emulated iPhone viewport and drove the existing joystick without scrolling. Match and comparable capture runs reported no browser errors.
- The recording is approximately 41 seconds of actual play. The local test uses the server's accelerated repair and loot timing. Its recorded video cadence is independent of the frame-rate benchmark.
- The shipped Quick Vault benchmark completed on Cloud Chromium using ANGLE SwiftShader software rendering at Medium and 921 × 518 internal resolution. It loaded all expected rigs in each scene. It measured 1.20 FPS powered (10 intervals), 2.12 FPS with flashlight (17 intervals), and 1.04 FPS with six moving characters (nine intervals). The Cloud run missed the 30 FPS gate. This sample is too small for a useful tail-latency comparison, and the software renderer cannot establish the phone result. The exported report includes actual intervals and display settings.
- The physical-device benchmark of revision `734d397` predates these assets. The 30 FPS floor for this branch still needs a physical-device run. The local preview exposes the existing benchmark at `/realtime/benchmark.html?scene=vault`, with powered, flashlight and six-character scenes.

## Reproducing the review

Run from `prototypes/vertical-slice-001`. The art script uses Blender 4.3.2 with MPFB 2.0.18 and the existing MakeHuman data and art-studio swatches. The review package contains the input swatches and editable sources.

```sh
python realtime/production/art-studio/hero-swatches.py <swatch-directory>
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python realtime/production/art-studio/build-characters.py -- \
  <swatch-directory> <output-glb-directory> <output-blend-directory> \
  --reference-survivors queenpin-survivor hellbunny-survivor
blender -b --factory-startup -t 3 --python-exit-code 1 \
  --python realtime/production/art-studio/render-diagnostics.py -- \
  <output-blend-directory> <diagnostics-directory> queenpin-survivor hellbunny-survivor
python production/build-vault-surfaces.py
npm run test:realtime
npm run build:realtime
npm run serve:realtime
```

For a full local run, visit `/realtime/` and start a lobby. Use Fill with bots for solo review. For repeatable screenshots and match verification, run the following Chromium scripts with Chromium installed and the Playwright browser available.

```sh
VAULT_SCENES=heropower,herobeam,dark VAULT_PRESETS=medium,ultra VAULT_SAMPLE_MS=0 \
  node realtime/performance/capture-vault.mjs <capture-directory>
VAULT_HERO_PAIR=1 node realtime/performance/play-vault.mjs dist-realtime <playtest-directory>
```

The principal changes are in `realtime/production/art-studio`, `public/assets/graphics4`, `production/build-vault-surfaces.py`, `public/assets/vault`, the Realtime client renderer and the Vault performance fixtures. The review branch is isolated from the public game and existing public benchmark.
