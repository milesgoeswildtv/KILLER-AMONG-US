# GRAPHICS 5.0 — Vault review

The first review covers the canonical Vault and its two thresholds. The paired Vault illustrations drove the material and lighting choices. The playable map, room dimensions, gameplay camera, spawn positions, collision, navigation, generator and loot coordinates, access rules, rigs, server and account systems continue to use their existing definitions. The circular vault face is a fixed architectural feature on an existing solid wall. The two traversable electronic entries retain their original openings.

## What changed

- The Vault floor and appraisal counter use dark veined limestone. Gunmetal, warm brushed brass, copper, painted steel and rubber have independent roughness and metallic response. The Vault adds a circular bank door with radial locking bars, deposit drawers, wall cladding, restrained conduit and fixtures, a marble appraisal counter, a cargo trolley, and six hinged supply-case shells. The generator uses the existing NW interaction anchor and displays its existing replicated power state.
- A compact Vault illumination map represents eight fixture positions. The ambient renderer is unchanged. The new fixture emissives and baked floor sheen follow existing quadrant state and its activation ramp. The renderer continues to use the existing projected flashlight and WebGL shadow path. Closed-room optics refresh from the existing authorized lock state. Environment finishes remain separate from character disclosure.
- Static parts share region culling and materials. Solid and metal batches retain per-part color, roughness and metalness. Foreground decoration follows its own wall's cutaway. Low disables the Vault normal maps and follows the existing matte preset. Dynamic resolution, the roster LOD system and existing flashlight quality settings remain available.

## Asset and file inventory

All four WebP maps were produced for the project from deterministic procedural source. The render meshes are authored parametrically. Existing contact-shadow art and the existing roster files are reused.

| Path under `prototypes/vertical-slice-001/` | Purpose |
| --- | --- |
| `realtime/client/vault-studio.js` | Vault mesh assemblies, lights and PBR materials |
| `realtime/client/render.js` | Existing renderer integration and room-scoped assembly selection |
| `realtime/client/blackout-light.js` | Vault illumination and per-surface material attributes |
| `vite.realtime.config.js` | Keeps the navigable benchmark page out of the prepared static package |
| `production/build-vault-surfaces.py` | Reproducible limestone and gunmetal texture generation |
| `public/assets/vault/{limestone,limestone-normal,gunmetal,gunmetal-normal}.webp` | Four 512 × 512 runtime maps, 39,626 bytes combined |
| `realtime/performance/{frame-fixtures.js,benchmark-page.js,capture-vault.mjs}` | Identical gameplay-camera fixtures, image capture and frame metrics |
| `realtime/performance/play-vault.mjs` | Live six-seat review, interaction checks and browser recording |

## Launch

Run these commands from `prototypes/vertical-slice-001` and open `http://localhost:3000/realtime/`. Create a lobby and use the existing Fill with bots option for a solo review. Follow the NW objective to the Vault.

```sh
npm ci
npm run build:realtime
npm run serve:realtime
```

Regenerate the maps with `python production/build-vault-surfaces.py` using NumPy and Pillow. The committed WebP files are sufficient for the build. Capture a fixed-resolution comparison with `node realtime/performance/capture-vault.mjs /path/to/output`. Set `VAULT_SOURCE` to the baseline prototype directory with the same benchmark and fixture files copied in to compare the archived renderer. For the live recording, use `node realtime/performance/play-vault.mjs dist-realtime /path/to/output` with Chromium and the Playwright FFmpeg binary available. The local walkthrough shortens NW repair and loot timers for verification.

## Live regression evidence

The production client bundle and the local authoritative server started a six-seat match. The walkthrough used one rendered seat and five protocol clients with real session tokens. It crossed both existing Vault openings, repaired the NW generator, checked that the other three quadrants stayed offline, opened `loot:vault:1`, and moved using keyboard input. The same seat rejoined in an emulated iPhone viewport and moved using the joystick without page scroll. The interaction script reported no browser shader errors or uncaught page errors. The recording is 40.6 seconds and uses the existing gameplay HUD and camera.

The Vite Realtime build passed. The repository reported 105 passing root tests, eight passing prototype simulation tests and 95 passing Realtime tests. The Realtime suite covers visibility, electrical restoration and cuts, spawn routes, gates, egress and reconnect behavior. A source comparison against the baseline confirms the camera, server and shared simulation files match the original revision.

The original preview returned “Unexpected game file in package” because the asset manifest included the navigable `benchmark.html` page. The package now verifies 282 files, including all four Vault WebPs. The benchmark remains available online through its existing route. This check ran in Chromium.

## Performance and acceptance

The review uses the production Three.js 0.180 WebGL 2 renderer in Chromium 156 on a Debian Cloud machine using ANGLE SwiftShader. Each repeatable camera fixture used an identical 1024 × 576 viewport and 819 × 460 internal render resolution. Three existing rigs appear in the powered fixture and one in the flashlight fixture. The separate multiplayer recording exercises the actual client and server.

| Preset and fixture | FPS before → after | p95 frame time before → after | Draw calls before → after | Rendered triangles before → after |
| --- | ---: | ---: | ---: | ---: |
| Medium, NW powered | 3.14 → 2.01 | 600 → 1,100 ms | 140 → 154 | 61,740 → 84,398 |
| Medium, BLACKØUT with flashlight | 4.27 → 2.14 | 417 → 617 ms | 110 → 124 | 12,422 → 35,080 |
| Low, NW powered | 3.73 → 2.73 | 517 → 800 ms | 120 → 147 | 60,900 → 84,122 |
| Low, BLACKØUT with flashlight | 6.02 → 3.78 | 350 → 517 ms | 90 → 117 | 11,582 → 34,804 |

Each timed sample uses an 8.5-second measurement window after warmup. Individual samples contain 18–52 frame intervals. The medium powered run estimated 62.2 → 68.5 MB of resident textures and 4.0 → 8.3 MB of geometry for the loaded scene. These are resident estimates, and the geometry value includes hidden regions. Before the material batching pass, an exploratory Medium powered view submitted 223 draws at a different camera position. The final identical-camera measurements above are the comparison against baseline.

The extra asset cost is measurable on the software backend. These FPS results do not validate hardware performance or 30/60 FPS targets. Establish a physical iPhone and representative desktop GPU baseline before applying this level of detail across HQ. The first optimization targets are simplified low-tier assemblies for the door and cabinetry, indexed baked meshes, and evaluation of compressed normal maps on-device.

This is an owner approval slice. Additional rooms and Underbelly art, character mesh and animation production, and broader gameplay VFX remain future work. The current Vault uses baked pools and floor sheen. The WebGL path still owns dynamic flashlight shadows. Real-time mirror reflections, volumetric ceiling treatments, and dedicated character interaction poses are outside this slice.
