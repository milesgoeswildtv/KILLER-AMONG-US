# Full Tilt HQ Phase 02 · FX review

Baseline `62b61f7` is preserved at `checkpoint/pre-phase02-asset-integration`. The work is on `feature/lockdown-phase02-fx`. The hosted deduction rules, gameplay camera, room geometry, movement, roles, health, power dependencies, doors, items and persistence continue to use their existing implementations. The presentation preview uses the existing local Lockdown v2 namespace.

## Asset intake

All 12 archives passed ZIP CRC verification. The source ZIP is preserved byte for byte. The audit records the SHA-256, measurements, and format validation of every unpacked file. It found 641 valid files and 46 byte-identical groups containing 52 extra copies. A valid file can still be source material, a duplicated dependency, or a prototype requiring visual review.

| Pack | Source files | Registry entries | Runtime use |
| --- | ---: | ---: | --- |
| 01 Fire | 25 | 9 | Fire phases and auxiliary particles |
| 02 Atmosphere | 73 | 7 | Smoke, steam, fog, dust and particles |
| 03 Electrical | 73 | 7 | Electrical pulses and generator feedback |
| 04 Destruction | 110 | 12 | Material impacts, particle fragments and decals |
| 05 Lighting | 81 | 14 | Projection masks, light overlays and emergency cues |
| 06 Status | 145 | 14 | Status sheets and targeting textures |
| 07 Objects | 18 | 16 | Prototype state variants and named pivots |
| 08 Rig | 3 | 1 | Reference rig and diagnostic clip |
| 09 Universal animations | 16 | 13 | Combined GLB, 13 independently inspectable clips |
| 10 Signature | 17 | 2 | Sam gesture and synchronized timeline |
| 11 Environmental audio | 14 | 12 | Room loops and environmental one-shots |
| 12 Gameplay audio | 66 | 32 | Spatial and private cues with WAV alternatives |

The compiler checks PNG modes, alpha, atlas geometry and visible pixels against the ordered source frames. It audits GLB headers, embedded dependencies, vertex and index bounds, skeleton rest compatibility, animation times, clip names, declared model node names, pivots, and triangle counts. It decodes the audio and checks channel count, sample rate and declared duration. Original Pack 10 dependencies match their master copies. Pack 10 has no audio track of its own. The runtime timeline pairs its ignition, combustion and conditional destruction markers with Pack 12 cues. Pack 11 retains its original OGG files and also provides 24 kHz mono PCM WAV fallbacks for clients that cannot decode Vorbis.

No source files were missing or invalid. The source fire sheet has documented edge bleed and timing limitations. The technical rig uses rigid weights, and its gestures lack contact IK. The prototype object materials and procedural audio need in-context creative review. The runtime keeps these entries unreviewed. Standalone contact sheets and redundant per-clip GLBs remain in the source archive. The runtime uses atlases, the combined animation GLB, and a small set of individual fire frames for the inspection toggle.

## Start the FX Lab

Run `npm run dev:fx` and open `/fx-lab` on the same service. The FX Lab is gated by the local Worker flag `FX_LAB=true`. The normal deployment configuration does not enable it. The `asset` query parameter can open an asset directly, such as `/fx-lab?asset=p10.sam_burn_container`.

The lab renders the actual Full Tilt HQ room assets with the gameplay camera at 30 degrees above horizontal. The inspection camera adds zoom within the lab. Choose a pack and asset, then play, pause, stop, restart, loop, step frames or scrub. The inspector supports placement, opacity, scale, speed, tint, blending, lighting intensity and radius, emission tuning, audio volume and distance, object variants and named attachments. Sam’s tracks can be isolated, moved on the timeline or tuned individually. The environment presets cover low light, blackout, emergency lighting, generator-powered lighting, the Casino, and a corridor. Layering adds concurrent steam and sparks. The audio mixer requires a user gesture to enable playback.

Review status and draft adjustments are stored in that browser. Export produces versioned JSON. Import validates the selected asset, ranges and track indices. Approved presets can be added to `public/fx/presets.json` as data. The game resolves preset overrides from this file after approval. Local previews may inspect unreviewed items, and there are no approved presets yet.

## Presentation and gameplay boundaries

- The asset registry and loader cache are shared by the FX Lab and the opt-in match presentation. Assets have stable IDs. Source path changes are confined to the registry.
- Atlas quads use straight alpha, half-texel frame insets, shared geometry, depth testing and bounded pooling. The lighting pool provides localized point and spot illumination on existing materials. The three quality tiers cap texture resolution at render time, active effects, particles, lights and preview update cadence.
- The GLB presentation uses the shared loader and original named anchors. The lab evaluates crate lids, doors, electrical panels and hatch pivots against the supplied open pose and animates fans on the operational generator. Lab props are independent of match collision and room geometry.
- The AnimationMixer controller can blend, pose and stop the audited reference rig clips. The authored player pieces are illustrated tokens and the standard characters are unrigged geometry. They keep their current appearance and authoritative tile motion in matches. The prototype mannequin appears only in the FX Lab.
- Opt-in Lockdown v2 presentation derives cues from the authorized snapshot for the local seat. It responds to local footsteps, accepted container searches, personal HP changes, a locally observed generator coming online, a nearby accessible hatch, the seat’s turn, and an authorized reveal. Station power and the seat’s own observable status may change restrained ambience. Room audio, cosmetic dust, and the tension layer never read the Killer’s position, role, trap ownership, or another seat’s inventory or health.
- The Worker adds an observation timestamp to each opt-in preview response. It discloses no action or actor. Snapshots older than the retained projection are ignored. Stable per-seat cue keys, explicit cleanup and a fresh baseline on reconnect prevent ordinary duplicate playback or historical action replay. Persistent marker and power states restore from authoritative gameplay.
- Sam’s reference sequence contains the original rig gesture, sparks, localized ignition, warm lighting, developed fire, optional debris and charred-model transition, smoke, embers, and recovery blending. Charred and intact playback are both available. Lockdown v2 does not implement a burn-container command, a charred container state, or an authoritative Sam event. The sequence therefore runs in the FX Lab. Wiring it into matches requires a separately authorized gameplay event with recipient filtering and a persistent object state.

## Current production limits

Approved room and door assets remain in place during play. The supplied prototype GLBs have working controls in the lab and have not replaced the production fixtures. The preview does not add sabotage or trap cues based on private actions. Match-wide synchronization for a shared future signature event still requires an authoritative, timestamped, recipient-filtered server event. Shape-matched player rigs, creative approval, and physical iPhone Safari validation remain required. High-tier shadows and bloom are pending visual and device review.

## Reproduce the asset pipeline

Unpack the Dropbox folder archive, then unpack the 12 inner ZIPs into separate directories named after their archives. Keep this source directory out of `public`. Run the audit compiler with Python, Pillow, FFmpeg and FFprobe installed.

```sh
python scripts/fx/audit.py /path/to/originals --report /path/to/asset-audit.json
npm test
npm run build
npm run dev:fx
```

Run the browser tests against the local service with `npm run test:fx:browser`. Set `CHROMIUM_PATH` if using system Chromium and `KAU_ARTIFACTS` to change the output directory. Testing evidence and device measurements accompany the review handoff.

## Verification and measured performance

The Wrangler build packaged the Worker and asset library. The Node suite passed 78 tests, including registry validation, atlas timing and UVs, the conditional Sam object transition, source-model pivots, cache cancellation, and preview cue privacy. The FX Lab browser suite also passed both tests. It exercised desktop and portrait Chromium, sampled Sam’s ignition and aftermath, used atlas and individual-frame playback, validated an animated crate pivot, round-tripped a preset, forced the fallback from OGG to PCM, and ran a real six-seat Lockdown search with reconnect and match termination. The independent observer’s server projection contained neither the searched container nor another player’s role, HP, or inventory. A Worker started without the preview flag returned 404 for both FX Lab routes.

| Chromium 156, SwiftShader | Quality | Measured FPS | Frame interval | Draw calls | Visible triangles | Resident FX texture estimate |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1440 × 900 desktop viewport | Standard | 0.2 | 5,255 ms | 25 | 24,786 | 22.3 MiB |
| 390 × 844 touch portrait | Low | 0.9 | 1,172 ms | 25 | 23,442 | 20.3 MiB |

These are samples from the headless software renderer with three simultaneous effects and the actual HQ scene. They are below the target and do not establish hardware performance. The texture estimate covers the FX cache. It excludes architectural textures and browser render targets. Hardware mobile frame pacing and VRAM remain unverified. The Lab renders directly to the HQ WebGL canvas. Actual matches retain the existing canvas path and draw only when gameplay, board lighting, or opted-in FX require it.

Linux Playwright WebKit 26 loaded the HQ scene in a portrait touch viewport and decoded the nearly 12-second mono WAV fallback. This verifies WebKit behavior in the Linux test environment. Safari on a physical iPhone and its audio policy remain to be tested.

## Source inventory

- Loader and renderer changes are in `client/headquarters-scene.js`, `public/headquarters-art.js`, and `public/board-scene.js`.
- The independent lab uses `client/fx-lab.js`, `public/fx-lab.html`, and `public/fx/lab.css`.
- Three.js effects, object poses, skeletal playback, asset caching and coordination are in `client/fx/`.
- The shared schemas, timeline, Web Audio engine, preset file and snapshot projection are in `public/fx/`. The generated registry and deduplicated presentation files are in `public/fx/library/`.
- The feature gate, observation timestamp and local commands are in `worker.js`, `wrangler.toml`, `package.json`, and `scripts/build-rooms.mjs`. Match UI glue is in `public/app.js` and `public/board.js`.
- The audit compiler is in `scripts/fx/audit.py`. Coverage is in `tests/fx.test.js` and `tests/fx-browser.mjs`.

An independent six-seat progression check against the local Worker completed 108 turns. It observed 0%, 25%, 50%, 75%, and 100% power in order, then verified one Survivor escape and the final result. The flagless browser regression also verified redemption and board rendering for Sam’s original game piece.

An unchanged preview poll now advances the snapshot-ordering watermark without rebuilding the HUD. The match browser test verifies DOM stability across that poll, then repeats the authorized search and reconnect checks. The longer visual regression initially timed out waiting for the Round 1 HUD. After the poll fix, the six-seat Chromium rerun passed in 129 seconds. It verified mobile movement, generator operation, all four restorations, the powered hatch, a Survivor escape, and reconnect before match completion.

## Review priorities

- Profile the actual gameplay and Lab on a representative phone and desktop GPU. Review frame pacing before increasing particle or dynamic light budgets.
- Approve or refine the authored FX in context. Use the timeline export for Sam's final camera-facing placement, fire contact, impact timing, and audio levels.
- Supply compatible production rigs for the established characters when skeletal match animations are approved.
- Connect Sam’s timeline to an approved, recipient-filtered burn event and persistent charred state when those gameplay definitions exist.

## Rendering follow-up

The FX Lab now offers **Adaptive** and **Full quality** resolution. Adaptive playback lowers only the WebGL backing resolution when the measured frame interval repeatedly misses the selected quality tier's budget. The viewport, 30° camera projection, scene geometry, animation clock, and effect authorization stay fixed. Full quality uses the tier's regular resolution at any time for visual inspection.

The renderer also leaves parked point and spot lights out of the scene's light list. Active lights still use the existing pool, and unused slots leave the light list when an effect ends. The HQ renderer skips its transparent route and Flood Light plane on frames with no tiles to mark.

Controlled Chromium 156 SwiftShader samples used the gameplay camera, steam and two additional effect layers.

| Test | Regular raster | Adaptive raster |
| --- | --- | --- |
| Desktop standard, 1440 × 900 browser viewport | 0.3 FPS at 1104 × 681 on the deployed Phase 02 build | 0.7–0.8 FPS at 552 × 341 |
| Emulated portrait low, 390 × 844 browser viewport | 0.8 FPS at 390 × 456 in the initial window | 2.2–3.8 FPS at 195 × 228 |

The results remain below the production target on software rendering. Desktop and phone GPU measurements remain open. The texture estimate stayed at 8 MiB for this comparison and the scene geometry stayed fixed. The empty-plane optimization removed one draw call and two triangles. The before-and-after logs retain each sampled window, including the resize transition.

The follow-up passed 81 unit tests and a Wrangler dry run. Chromium verified that the Lab releases idle light slots, renders point and spot cues, adapts its backing resolution, and restores full quality without moving the viewport. The desktop and portrait HQ regression passed for darkness, exact spotlight tiles, door routing, board rotation, movement, and fallback rendering.
