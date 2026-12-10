# LØCKDØWN high FPS engineering assessment

## Decision

Keep the realtime build on its pinned Three.js 0.180.0 and WebGL 2. The existing repository root lists a separate Three.js 0.187.0 dependency for the legacy application. Preserve FULL TILT HQ and the 30-degree camera. Continue the WebGPU work on its isolated test branch. Qualify a backend or a character budget against representative physical hardware before committing to the final twelve-character production run.

The authority and visibility rules still belong to the server. The revised client selects render regions after it receives a seat's authorized snapshot. The game can continue at 25 authoritative steps per second while rendering at display refresh or a player-selected cap. Input and snapshots still run on their own schedule. Compatibility caps presentation at 30 FPS. Actual stability at that target depends on the device.

## What changed

- The complete HQ and Underbelly remain resident. The renderer groups room geometry and corridor segments, selects one floor, and frustum-culls regional bounds. Instanced static materials group props and walls. The renderer submits independent translucent wall meshes only while they fade and retains a material pool for that transition. Floor tessellation submits only the visible top surfaces. Shared signage uses one atlas of the original sign designs.
- Collision, walls and furniture broad-phase checks use four-metre spatial cells. The server evaluates exactly the same gate, room and line-of-sight rules. The client reuses the same collision snapshot until the next server snapshot and skips idle frame collision probes.
- Animated mixers update for the authorized visible crew. Local flashlight tracing caches world data and beam samples. Standard and High shadow maps update only when needed, with 15/30 Hz upper cadences. The existing point lights, fire, electrical effects and room-darkness treatment remain. The fire's repeated embers use a single instanced geometry batch.
- Auto governs resolution after sustained slow samples and recovers slowly. Manual modes expose render scale, DPR cap, frame cap, flashlight shadow quality, reflection highlights, texture tier, particle count and decorative detail. The HUD remains HTML at display resolution. HUD phase and generator nodes update only when their visible values change. Context loss zeros local movement while preserving network connection. Three.js then restores resources on the browser recovery event.
- The Standard texture tier keeps the existing images. Reduced lowers the marble and flipbook resolution. The optional compressed tier opens Basis UASTC KTX2 using the adapter's available compression formats and falls back to Standard when needed. A static package prep button verifies release assets and can warm the current shader set.
- The dev overlay exposes frame history, average and 1% low FPS, CPU time, available GPU timing, draw calls, triangles, regions, actors, lights, effects, shader programs, canvas dimensions, preset and round-trip time. It exports JSON for device runs.

The portable build runs the optimized server. The separate Cloud client preview can use the existing V0.3–V0.4 API to preserve its live service and session state.

## Bottleneck ranking

1. **Pixel and shader work on the available software adapter.** The baseline six-avatar Casino scene at 1152 × 648 averaged 9.02 ms in synchronous browser render work, versus 205 ms on ANGLE SwiftShader's timer. Frame intervals were much closer to the software GPU timer. This diagnoses the Cloud workload and says little about what wins on a physical mobile GPU.
2. **Visible character workload.** Bringing six provisional avatars into view increased indexed triangles, skinning work and material submissions compared with one. The LOD experiment holds projected crew size and output dimensions fixed.
3. **Spotlight and shadow workload.** The same blackout scene can be measured with or without its shadow pass. Extra unshadowed beams are a stress-only fixture. The shipping renderer prioritizes one authoritative visible handheld spotlight and can show permitted indirect light separately.
4. **Cold shader and upload stalls.** In the baseline desktop CPU profile, shader and program log queries accounted for about 0.96 s of sampled work across loading and scene changes. Texture uploads and program state setup were visible as smaller clusters. This cumulative sampled time is separate from per-frame GPU cost.
5. **Draw and scene submission overhead.** The baseline Casino averaged about 223 draws with six actors. Room batches, wall participation, instanced props and visible-face floors lower that count while retaining the same location and visual configuration. The CPU profile also captures vertex-array binding, matrix propagation and per-mesh uniforms.

Spatial query work was the largest confirmed server-side opportunity. In-process collision and projection timings are reported separately from browser FPS. Neither end-to-end WAN latency nor physical GPU memory pressure was measured. Decoded memory estimates and byte counts describe allocation and bandwidth budgets.

## Architecture and asset standards

Treat the measured graybox workloads as regression baselines. Sustainable room and avatar ceilings require physical-device headroom with six actors, equipment, transitions and effects. Use weighted p95 and 1% lows rather than a best-case average when approving an increase in asset cost.

**Environment.** Author metric-scale GLB, independent room and corridor chunks, separately identified animated gates, individually fading wall segments and simple 2D or convex collision proxies. Keep collision, lighting, visual thumbnails and networking authority separate. Reuse repeated props through instancing and use texture atlases where UV padding and mip behavior are verified. The current renderer ships frustum and floor partitioning plus doorway-aware decorative distance detail in Custom Reduced mode. Full doorway-to-doorway visual portal traversal and finished baked lighting remain separate work. The elevated camera can see through cutaways, so aggressive portal rejection must be checked against readability and existing wall fades. Bake approved static lighting into a second UV set, store linear data with an explicitly validated lightmap encoding and compare normal and emergency states at matching camera exposure. The existing v0.2 bakes cover a smaller map and require new production bake coverage for v0.3–v0.4.

**Characters.** Export skinned GLB 2.0 with the current 32-joint skeleton interface and named gear sockets. Preserve shared animation tracks and up to four skin influences per vertex. The current runtime reference LOD has 5,970 indexed triangles, 3,374 vertices, five material primitives, no image textures and a 745 kB GLB. Two heavier samples use 8,416 and 15,546 triangles. Until physical data is available, treat the lowest measured reference as a starting envelope for the six-visible case. Consolidate materials, keep accessories in the same LOD budget, retain skinned limbs and readable gear, and validate animation blending at 30, 60, 120 and 144 presentation rates. A future lower LOD may trade small seams or finger detail for a larger on-screen count. Textures, more materials, more bones and gear geometry add costs absent from this provisional model. Approve dimensions and memory after the first physically tested textured character.

**Compression.** GPU-compressed optional marble and flipbooks are UASTC KTX2 with sRGB color and mipmaps. Prefer KTX2 ETC1S for color maps only where the visual comparison passes. Prefer UASTC for important alpha edges, normal maps and higher-fidelity marks. Keep normal, ORM and lightmaps in their correct linear interpretation. Build Blender export, glTF validation, texture encode and version hashing into CI. The playable release needs the Three.js Basis transcoder and the selected texture tier only. The authoring environment needs Blender, Pillow, a versioned Basis encoder and a representative device lab. Device tools include Safari Web Inspector, Android Chrome remote debugging, Instruments or platform GPU tooling and a desktop GPU frame capture.

## What we need from the team

1. **A physical test matrix.** At minimum one recent iPhone and the lowest iPhone you intend to support, an Android Adreno device, an Android Mali device, a low-power desktop iGPU, and a desktop discrete GPU with a 120/144 Hz display. Identify the supported OS/browser versions, actual resolutions, refresh modes and power states. Test ordinary browsers and installed PWA on the same devices using the same fixed scenes and presets. Run three 30-minute room/FX/multiplayer sessions per target class after a warm-up, log thermal/charging state and use the JSON export. Capture renderer GPU timers or platform counters wherever supported.
2. **Authoring references and one representative final character.** Supply the approved Blender source and textures for one furnished HQ room, an approved lightmap look for normal and emergency lighting, and one final-quality textured humanoid with gear and animations. Approve a maximum supported image-memory class for mobile.
3. **The CRASHØUT NETWØRK PWA integration contract.** Confirm the live origin, app scope, service-worker owner, manifest schema, content integrity/versioning rules and the match-safe update policy. Share an owner-accessible staging environment and signed build procedure if integration is authorized. This checkout contains no separate PWA project to modify.
4. **A representative deployment.** Provide a staging endpoint shared by six testers, regional RTT targets, TLS and a capacity projection. Authoritative test traffic currently runs in memory with loopback or the private preview. Use version-compatible snapshot contracts and CDN-backed immutable assets. Add a WAN loss/jitter and concurrency run before deciding that HTTP snapshots should be replaced or reduced.
5. **A decision on device classes before native.** Instrument hardware first. The present evidence locates a software-rendering limit and a server visibility cost. It does not identify the browser or JavaScript as a reason to build a native renderer. Revisit native only after measuring a device-class limit that a native prototype can isolate and improve.

## Potential operating costs

The portable client needs no paid runtime SDK. Capacity and transfer dominate deployment estimates. The 30-minute server simulation averaged about 2.34 kB of serialized state per seat per snapshot. At 12.5 snapshots per second for six seats across 1,800 seconds, that represents roughly 0.32 GB of uncompressed response bodies per fully occupied match, before headers, retries or transport savings. A thousand such matches represent about 320 GB. Multiply actual billed transfer by the provider's rate, and size CPU/regions from real concurrency and p95 tick and response budgets. The verified package is a versioned one-time CDN/cache download per browser profile and release, rather than a per-match media cost. Budget for device lab access and automated build minutes separately. No provider quote or production bill was available.

## Production roadmap

1. Lock the WebGL quality ladder and gather normalized physical-browser and installed-mode runs.
2. Validate production-tier lighting and a single textured character in the six-avatar stress scene, then approve asset envelopes.
3. Author per-room baked lighting and test a portal visibility pilot at two troublesome doorways with the game camera.
4. Compare stable browser backends on physical adapter classes and re-evaluate WebGPU only after image parity and crash-free runs.
5. Attach packages to CRASHØUT's update lifecycle, then run external six-player WAN and thermal soak tests before labeling any mode sustained.

## Matched renderer measurements

Chromium 156 on Linux with 5 AMD EPYC 9V74 vCPUs. ANGLE identified Vulkan SwiftShader for all WebGL samples. No physical GPU or iOS/Android device is exposed in this Cloud environment. These short A/B runs use the actual game renderer with simulated, authorized presentation records. The browser process does not run a full match in this harness. Each scene had around 3.3 seconds of warm-up and a 2.75-second sampling window. Individual samples and timings fluctuate under software rendering.

Desktop Standard uses a fixed 1152 × 648 render canvas at effective DPR 1. Touch emulation uses an 844 × 390 CSS viewport, with a fixed 616 × 284 render canvas at effective DPR .73 on Low-equivalent visual settings. The game itself is uncapped for these measurements. Figures are baseline → optimized. CPU measures synchronous renderer work. GPU timing comes from the disjoint timer query when reported and includes SwiftShader's software emulation work.

| Desktop scene | FPS | p95 frame ms | Draw calls | Indexed triangles | CPU / GPU ms, optimized |
| --- | ---: | ---: | ---: | ---: | ---: |
| casino-1 | 6.6 → 7.9 | 283.3 → 250.0 | 193 → 151 | 17937 → 10948 | 6.7 / 119.3 |
| casino-2 | 5.9 → 8.0 | 450.0 → 216.6 | 198 → 157 | 23979 → 16911 | 7.6 / 120.6 |
| casino-6 | 4.8 → 6.6 | 433.3 → 283.4 | 223 → 181 | 47915 → 40852 | 8.8 / 145.7 |
| workshop | 4.8 → 6.6 | 383.3 → 183.4 | 208 → 173 | 44050 → 40125 | 9.3 / 150.8 |
| blackout | 3.8 → 5.0 | 299.9 → 433.3 | 226 → 178 | 44895 → 40316 | 8.6 / 194.3 |
| fire | 4.8 → 5.2 | 250.0 → 333.3 | 223 → 168 | 43311 → 40044 | 9.7 / 176.9 |
| underbelly | 7.4 → 6.5 | 233.3 → 216.6 | 100 → 83 | 36852 → 36684 | 8.0 / 145.5 |
| lockdown | 3.9 → 4.4 | 466.7 → 250.0 | 226 → 186 | 47926 → 40940 | 8.7 / 227.8 |
| headquarters | 6.4 → 6.6 | 216.6 → 300.1 | 175 → 157 | 36757 → 33531 | 9.2 / 146.2 |

The six-avatar Casino gained about 37% at the same desktop pixel count. Draw calls fell by about 19% and p95 improved from 433 to 283 ms. The Underbelly mean FPS regressed in this short run, while its p95 and call count improved. Fire and blackout also retained measurable frame pacing variance. These remain below device targets.

| Touch-emulated scene | FPS | p95 frame ms | Draw calls | 1% low FPS |
| --- | ---: | ---: | ---: | ---: |
| casino-1 | 19.3 → 23.6 | 66.7 → 66.7 | 197 → 160 | 12.0 → 15.0 |
| casino-6 | 14.9 → 14.8 | 83.4 → 83.4 | 227 → 190 | 12.0 → 10.0 |
| workshop | 12.5 → 13.0 | 100.0 → 133.3 | 197 → 177 | 8.6 → 6.7 |
| blackout | 11.5 → 11.9 | 100.1 → 133.3 | 222 → 183 | 8.6 → 7.5 |
| underbelly | 19.5 → 17.7 | 66.7 → 83.3 | 90 → 83 | 10.0 → 12.0 |

Touch-emulated six-avatar mean FPS was essentially unchanged and its 1% low declined. The lower draw count is an optimization result with a mixed frame-rate result at this software viewport. Physical mobile qualification remains open.

The same software desktop Casino scene measured 6.59 FPS with LOD2, 5.62 with LOD1 and 5.27 with the full provisional model. Submitted triangles moved from roughly 40,852 to 55,592 and 98,365. Two additional active flashlight spotlights in the blackout fixture reduced mean FPS from 5.00 to 3.51. A separate shadow-disabled blackout sample measured 4.47 FPS, with higher CPU and GPU timings in that run. This sample cannot establish a shadow-only win. The fixture's additional spotlights are unshadowed, and ship mode still budgets one selected handheld spotlight.

A verified packaged browser run transcodes the compressed tier and estimates 7.18 MB of texture image/mip data compared with 20.17 MB in Standard. These estimates are based on mip payloads, not driver allocation counters. The same run verified a release package, exported diagnostics and recovered from a forced WebGL context loss. See raw reports for the precise package size and sample details.

## Room regression baselines

These are the resident static region budgets from the optimized scene. Face counts include instances and use the existing graybox geometry. Draw budgets count the potential submissions in that area before camera selection. They omit the temporary translucent wall replacement, six actors, transient effects and additional shadow passes. Treat the current values as room-specific starting budgets and record any change against the full six-avatar workload.

| Region | Spatial batches | Static triangles | Potential base draws |
| --- | ---: | ---: | ---: |
| Vault | 9 | 1,610 | 76 |
| Control Room | 9 | 1,714 | 83 |
| High Roller | 9 | 1,396 | 77 |
| Afterhours | 9 | 1,740 | 82 |
| Casino Floor | 6 | 1,758 | 81 |
| Kitchen | 9 | 1,828 | 82 |
| Workshop | 6 | 1,504 | 74 |
| Back Office | 6 | 1,510 | 73 |
| Back Room | 6 | 1,600 | 76 |
| Corridors | 83 | 17,152 | 488 |
| Underbelly | 31 | 3,438 | 196 |

The captured resident scene estimated 0.76 MB of unique geometry/instance attributes and 20.17 MB of texture mip data with Standard textures. Key active Casino frames used around 180 draws and 41k indexed triangles with six avatars. The overlay also reports visible regions, lights and shader program count. The raw files contain the 1% lows, start-to-ready measurements, GPU samples and frame-section timings.

## Authoritative workload

Across 24,000 seeded collision and 24,000 seeded sight inputs on both floors, results matched the preserved code. This includes closed gates, blocked rooms, the map edge and differing player positions. In-process microbenchmarks repeated the same cases 16 times, with 384,000 calls per operation.

| Work | Baseline | Optimized |
| --- | ---: | ---: |
| Collision query batch | 224 ms | 80 ms |
| Line-of-sight query batch | 2,765 ms | 145 ms |
| Six-seat simulation tick p95 | 0.1215 ms | 0.0307 ms |
| Six authorized projections mean | 1.103 ms | 0.295 ms |
| Six authorized projections p95 | 2.000 ms | 0.407 ms |
| Serialize six snapshots mean | 0.078 ms | 0.071 ms |
| Response bytes per seat | 2,339 | 2,339 |

The in-process simulated six-seat run reached the original 1,800-second match deadline and finished with the same outcome. It advanced 45,075 fixed ticks, including the initial loading time, and did not wait thirty real minutes. Tick and projection maxima were noisier than p95 and occasionally increased. These tests do not measure network transit, thermal throttling or frame pacing during physical matches.

## Sustained software and connected-client checks

The fixed low-quality touch-emulated room sweep ran for 110 measured seconds at 616 × 284. It averaged 16.44 FPS over 1,809 intervals, with p95 of 83.4 ms, a 7.08 FPS 1% low and a 216.7 ms worst interval. The workload visits every primary room with six animated actors and exercises camera-selected geometry. The sampled WebGL texture, geometry and program counts stayed at 32, 162 and 11. Observed JS heap ranged from approximately 22.7 to 35.5 MB during the sampled intervals. This is a software-rendering stability check. A full-duration physical thermal and gameplay validation is still required.

The real browser test connected six authenticated seats, with two rendered Chromium contexts and four protocol-driven seats. It verified WASD, landscape touch joystick input, simultaneous sprint and rotation, touch cancellation and reconnection into the same seat. The two Auto renderers competed for the VM's software renderer during the test. Desktop and touch-emulated 90-frame averages were 12.77 and 8.50 FPS with one locally visible avatar in each measurement. These numbers have a different workload from the single-renderer fixtures and should stand on their own.

## WebGPU experiment

The isolated branch uses the same Three.js scene, camera, GLB rigs and presentation fixtures with an explicit WebGPU backend. Chromium's probe identified the adapter as fallback SwiftShader. The first diagnostic flags allowed rendering commands and native readback, but Chrome captured black presentation frames. A minimal native WebGPU red clear read back correctly. Enabling the Vulkan presentation path restored ordinary screenshot output. The figures below are from that visually checked run at matching 1152 × 648 dimensions, fixed Standard settings and the same scripted scene inputs. These comparisons use an earlier optimized snapshot shared by both experimental backends.

| Scene | WebGL 2 FPS | WebGPU FPS | WebGPU samples |
| --- | ---: | ---: | ---: |
| Casino, one avatar | 7.74 | 1.48 | 13 |
| Casino, six avatars | 7.04 | 3.41 | 18 |
| Blackout spotlight | 3.82 | 0.17 | 2 |
| Underbelly | 7.82 | 3.80 | 20 |

The WebGPU blackout run had a 6.42-second frame interval. Treat its two-frame average as a stall observation. Casino figures are the more readable comparison. The WebGPU run rendered GLB skinning and animation, Phong surfaces, signage atlas, stage lights and the gated Underbelly. The earlier exploratory run also exercised fire flipbooks and emergency lighting. Canvas output verification and consistent shadow accounting are required before quoting backend equivalence for those effects. The two renderer information interfaces count passes differently.

The experiment needed async renderer initialization, an explicit adapter check, the camera coordinate system in custom frustum extraction, and different counter/timestamp access. Three.js's node material library translated the tested legacy materials. Further work includes a production-quality match for flashlight depth/bias and wall-fade alpha sorting, verified WebGPU KTX2 transcoding, device-loss recovery for the WebGPU backend, a backend-neutral baked lightmap pipeline and a tested node-based post stack if post-processing is added. No post-processing chain ships in this build. The validated WebGL renderer stays the production path.

## Installed-mode and package readiness

Chromium verified 81 packaged files, approximately 14.08 MB total, and cached static assets only. The compressed tier loaded and reported the expected GPU-format mip payloads. The browser restored the scene after an explicitly triggered WebGL context loss, and the diagnostics export downloaded successfully.

An ordinary headless profile returned “Webapps are not available in current profile.” A disposable persistent Chromium profile then returned `kWebAppDisabled` from Chrome's install command. A browser-versus-installed timing comparison remains open for the physical device matrix. Package caching and install-mode frame delivery are separate measurements.

## Release spot check

After freezing static transforms and keeping diagnostics aggregation off the per-frame path, a longer five-second sample reproduced the Casino improvement. The release six-avatar desktop scene measured 6.65 FPS at 1152 × 648, with p95 of 183.4 ms and synchronous renderer work of 6.21 ms. The earlier optimized pass measured 6.59 FPS. The Underbelly release repeat averaged 5.14 FPS against a baseline of 7.37 and remains a regression to investigate with a stable adapter and repeated shadow/overdraw captures. CPU submission was lower in that repeat, so the FPS result does not support blaming CPU submission.

The touch-emulated release repeat measured 16.85 FPS for the six-avatar Casino at 616 × 284, up from 14.91 in the baseline. The earlier optimized pass was 14.82 and the release 1% low was 8.56. Software pacing remains inconsistent. A separate render-scale experiment at 422 × 195 reached 22.05 FPS for the six-avatar Casino and 19.89 in blackout, with p95 values of 66.7 and 83.3 ms. That experiment gives the pixel-cost tradeoff directly. It uses lower canvas resolution and is not an equivalent-quality FPS gain.
