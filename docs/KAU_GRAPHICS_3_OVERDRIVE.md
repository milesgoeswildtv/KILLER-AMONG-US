# BLACKØUT Graphics 3.0

The development build is based on the deployed roster at `ef70256`. The comparable test harness is also available against the pre-optimization renderer at `bb545a0`. The browser runtime keeps Three.js 0.180 and WebGL 2. The 30-degree camera keeps its approved projection and magnification.

## OVERDRIVE

- FULL TILT HQ and the Underbelly stay resident in room and corridor chunks. A bounding-volume hierarchy rejects off-camera branches. Only the active floor's intersecting groups participate in Three.js scene traversal. Tall architecture, doorway geometry and the existing foreground wall fades remain available at the camera's cutaway edges. This uses conservative frustum bounds and doorway-aware detail, with gameplay occlusion still supplied by the match service.
- All Survivor and Killer GLBs retain their existing mesh, weights, sockets and appearance. Remote actors can use the existing mobile model at smaller projected sizes and greater distances. Hysteresis prevents switching at every threshold crossing. Local, attacking and interaction poses update every displayed frame. Smaller or off-camera incidental poses accumulate elapsed time and sample at a lower cadence. Rig templates share clip data inside a match. Match exit releases character buffers, materials and bone textures.
- Low and Performance use a projected flashlight on WebGL. The existing sight function samples the legal cone against the current floor, closed doors, gates and barricades. An updated gate or door immediately invalidates the beam cache. Standard and higher settings keep the dynamic spotlight and scheduled shadows. Both paths render only the actors and objects the match service has already disclosed. The projected cone uses the authorized gameplay range, while the nearby atmospheric effect shares the same reach samples.
- Performance runs at display refresh by default. Low retains its 30 FPS compatibility cap. Auto and Performance can lower the 3D canvas resolution under sustained pressure. Custom exposes the adaptive setting alongside a base scale, DPR limit and display refresh or an explicit cap. HTML HUD and artwork resolution are independent.
- Canvas backing-buffer changes are applied at the start of a painted frame. This avoids clearing the scene after presentation when adaptive resolution steps down during a slow frame.
- Lobby updates reuse existing roster elements. Ability markers use one instanced floor submission for authorized fields. The marker geometry, shared effect pulses and attack telegraph do not participate in hit detection, target selection or ability timers.

## Graphics and CLEAN SLATE

Concrete, brushed steel, walnut and fabric have shared tileable art. Higher settings use tangent-space normals and a packed roughness and metalness map on the brushed finish. Existing furniture footprints now carry cabinet details, gaming chips, desk finishes, soft contact shadows and powered ventilation. The Underbelly has its own concrete finish and industrial trim. Detail stays within existing furniture and wall footprints. Low removes optional prop trim and ventilation detail. Workshop's baked irradiance, selective shadows and optional Ultra grade are still used.

Powered quadrant light fades in independently. A disconnected quadrant immediately loses its powered lighting. Blackout retains a dim baseline and local light falloff. The shared ability renderer styles sigils, timers, traps, sensors, smoke, chemical pools, neon, fire and projectiles from authorized snapshots. Character-specific action meshes, bespoke animation polish and dedicated effect compositions remain separate art work.

The 24 approved masters remain the inputs to the asset pipeline. The six masters with an existing alpha channel retain it. For JPEG masters, the pipeline removes the border-connected studio background, handles manually inspected enclosed backdrop gaps, and unmixes neutral edge pixels where they resemble contamination. The image content remains the approved image. The script writes the 768 × 1056 full WebP and 256 × 352 thumbnail. No source image or rig is overwritten.

## Reproduce

From `prototypes/vertical-slice-001`:

```sh
python realtime/production/build-overdrive-surfaces.py
python realtime/production/prepare-characters.py /path/to/KAU_24_Characters_Approved_Source.zip
npm run build:realtime
npm run serve:realtime
```

The first command requires NumPy and Pillow. The portrait tool also uses SciPy. The browser build runs at `/realtime/`. Its asset manifest includes each derivative's SHA-256. The existing Basis Universal tier remains available for its supported environment and VFX textures. The new maps use WebP with runtime mipmaps. The 48 rig GLBs remain unchanged, with no embedded images. Geometry compression and additional KTX2 coverage require measurements with a representative device and a verified runtime decoder.

```sh
node realtime/performance/audit-rigs.mjs /tmp/rig-audit.json
LOCKDOWN_RIGS=roster LOCKDOWN_LOD=lod2 LOCKDOWN_VIEWPORT=touch \
  LOCKDOWN_SCENES=casino-6,blackout,abilities,underbelly LOCKDOWN_QUALITY=low \
  LOCKDOWN_SCALE=.67 LOCKDOWN_WARM_MS=7500 LOCKDOWN_SAMPLE_MS=12000 \
  node realtime/performance/run-browser.mjs /tmp/overdrive-low.json
node realtime/performance/run-overdrive-playtest.mjs dist-realtime /tmp/overdrive-playtest
```

The fixed renderer scenarios use actual rigs and deterministic snapshots containing the actors and effects under test. They cover an empty floor, Casino actor counts, Workshop, darkness, fire, the Underbelly, Lockdown, concurrent fields and a room sweep. Long samples can be configured with `LOCKDOWN_SAMPLE_MS`. The separate playtest opens two rendered seats in a six-client local match. It uses normal match and input routes. Set `OVERDRIVE_WEBKIT=1` with a local Playwright WebKit install to render the emulated iPhone viewport in WebKit.

## Measured on Cloud

Headless Chromium 156, WebGL 2 through ANGLE SwiftShader, four vCPU of Cloud scheduling allowance. The paired Low run used an 844 × 390 touch viewport, a 565 × 261 3D buffer, and six real roster assets per scene. Each measurement requested 12 seconds after a 7.5-second warmup. The benchmark renders a simulated presentation workload. The connected playtest is a separate functional test.

| Low fixture | Avg FPS before → after | 1% low before → after | Median ms before → after | p95 / p99 ms before → after | Mean draws before → after | Samples before → after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Casino | 1.88 → 2.73 | 1.11 → 1.30 | 533 → 350 | 900 / 900 → 767 / 767 | 131 → 135 | 23 → 34 |
| BLACKØUT and flashlight | 0.14 → 0.61 | 0.13 → 0.50 | 6633 → 1667 | 7816 / 7816 → 1983 / 1983 | 175 → 183 | 2 → 8 |
| Simultaneous abilities | 2.29 → 1.41 | 1.15 → 0.78 | 433 → 650 | 800 / 867 → 1283 / 1283 | 137 → 135 | 29 → 18 |
| Underbelly | 1.06 → 3.88 | 0.32 → 1.43 | 833 → 250 | 3083 / 3083 → 650 / 700 | 70 → 71 | 15 → 48 |

The baseline BLACKØUT result captured only two frames and cannot establish a stable speedup ratio. The deterministic gate test and live playtest both verified that the projected Low beam uses zero shadow-map passes. The ability-only follow-up, with simpler Low marker shading, measured 1.49 FPS over 25 frames. Its workload still costs more than the comparison baseline. Ultra rendered with compressed textures and one grade resolve in both checked scenes. Its six-character Casino sample used about 57,716 triangles and 156 draws at 771 × 434. Its blackout sample was dominated by multi-second stalls.

The largest costs observed were software raster and fragment work, shader and submission stalls on scene changes, blackout shadow work, visible character geometry, and scene submission overhead. In the paired Casino run, mean synchronous render work moved from 58 to 41 ms while the mean software GPU timer moved from 476 to 344 ms. These timers cover different pipeline stages. They cannot be added to derive a device frame budget.

Low resident texture estimates rose from 9.54 MB to 12.73 MB with the new shared material and contact maps. Estimated resident geometry rose from 2.61 MB to 2.64 MB. The browser package is 28.14 MiB across 265 hashed files, including 48 character GLBs, 48 character WebPs and nine new surface maps. The 36 changed WebPs cover 18 JPEG-derived role variants. All of the opacity masks were checked for valid alpha and silhouette coverage. The greatest change in thresholded silhouette area was 1.43 percent.

The rig audit measures 32 joints and two to three materials per variant, with no embedded images. Standard GLBs range from 7,894 to 10,246 triangles and 336 to 416 kB. Mobile GLBs range from 4,354 to 5,498 triangles and 201 to 268 kB. The shared animation source supplies 17 clips. These are the existing asset budgets and do not certify a sustainable budget for heavier future sculpts.

A 62-second touch-emulated HQ sweep recorded 191 samples at 3.04 FPS, with a 267 ms median, 817 ms p95, 1,650 ms p99 and a 0.59 FPS 1% low. Geometry and shader objects grew while visiting new rooms. The sampled JavaScript heap ended at 27.0 MB after reaching 36.7 MB. Three subsequent in-renderer lifecycle cycles each returned from 2.64 MB to 1.35 MB of estimated resident geometry and the same WebGL texture and geometry object counts. This verifies cleanup for those cycles. A longer device soak is still needed.

The final checks passed 105 repository tests and 95 realtime tests. The packaged build's 265 asset hashes matched. Six clients entered one local match. Chromium exercised the Killer rig, keyboard movement, the flashlight and a basic attack. WebKit with an emulated iPhone viewport loaded the Survivor rig, operated the flashlight and moved with a joystick pointer drag. A live scale change from 0.72 to 0.60 produced a rendered Workshop capture with the flashlight active and the HUD still at device resolution. Native touch drags and thermal performance still require checks on a physical phone.

## Acceptance limits

The Cloud machine uses a software graphics adapter. Its numbers describe this workload, including cold shader and driver stalls. They cannot establish physical desktop or iPhone frame budgets or thermal stability. Short samples with few presented frames should be read as stall observations. Physical device runs and a full-duration mixed-device match are pending. WebGPU produced no usable adapter in the current baseline probe. The earlier isolated WebGPU experiment stays separate and production continues to use WebGL.
