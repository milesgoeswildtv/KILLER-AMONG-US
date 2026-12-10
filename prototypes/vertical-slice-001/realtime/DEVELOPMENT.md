# FULL TILT HQ v0.3–v0.4 development report

## Preservation and production audit

The isolated branch is `development/lockdown-realtime`, based on v0.2 commit `2df1525` and recoverable through `rollback/lockdown-v0.2`. The original browser, board-game Worker, routes, and CrashØut account database remain independently usable. The Cloud service runs v0.1 at `/`, v0.2 at `/v0.2/`, and the multiplayer variant at `/realtime/`. No database migrations ran. No production data was copied into this build.

| Existing source reviewed | Decision |
| --- | --- |
| Worker, CrashØut OAuth, GameRoom and GameIdentity Durable Objects | Kept the live implementation separate. Reused lobby primitives and complementary clue generation in the new guest adapter. The board-game Worker couples movement and actions to discrete positions, MP and AP. |
| v0.2 Three.js/Vite, shared input, Web Audio, camera and provisional Blender rig | Reused the Three.js engine, keyboard/touch input, audio assets and v0.2 skeletal assets. The new client has its own per-seat UI state projection and 30° orthographic renderer. |
| Original nine room GLBs, board-scale atlases and indirect lighting, Blender export source, expanded v0.2 plan | Preserved the nine room positions, cardinal circuits, original marble and the 65 × 61 m plan. The older models use consolidated board-scale mesh batches. Center-line geometry and interactables were authored as explicit continuous surfaces and source boxes so dimensions and occluders can be edited independently. |
| Dropbox project root, `Character Library`, original repository roster, `Maps & Environments`, supplied handoff archives, twelve `VFX` archives | Preserved all twelve character IDs and sourced their original portraits. Reused approved fire, smoke and spark flipbooks already integrated in v0.2 and existing audio. The exported architecture adds a contemporary scale shell with gameplay markers. |
| Original loot and player systems | Used the six requested core item classes with 22 generated item instances across 54 sites. All characters use one replaceable provisional rig with presentation variants. Permanent character-specific kits remain pending. |

## Architecture

- `shared/world.js` owns room bounds, floor rectangles, collision, line of sight, gates, hatches, doors, generator and extraction placement, loot, intelligence and spawn sites. Render and server share the layout. This branch adds the open three-dimensional galleries and two separately simulated logical floors. Collision and LOS account for walls, floor membership, gates, circuit-locked rooms and opaque furniture.
- `server/match.js` holds server-authoritative motion, roles, stamina, status, inventory, traps, phase timers, circuits, health, recovery, attack, items, submissions and objectives. Commands are applied serially in the server process. Movement, health, inventory and deadlines survive temporary reconnects. A disconnected seat has 100 seconds by default. It stops moving after input expires, remains in the world during grace, then becomes permanently inactive. A disconnected Killer's public identity can still be revealed by the normal deadlines.
- `server/view.js` serializes a fresh seat projection. LOS, range, floor and private permissions are applied before transmission. Concealed role, clue locations, unpublished traps, unsearched items, private inventory and other players' submissions do not appear in an unauthorized snapshot. Tracked positions are scoped to the authorized owner and floor. Indirect flashlight patches carry approximate coordinates without a holder identifier. Visible sounds may carry a coarse source. Muffled sounds omit coordinates.
- `server/http.js` is a single-host Node adapter. The 25 Hz fixed step runs independently of client requests. The client sends approximately 12.5 authenticated input polls per second in an active match, with increasing input sequence and server acknowledgement. Simulation steps do not write to account storage. A host restart ends current sessions. Remote smooth interpolation and local movement prediction use position correction and bounded hard resyncs. Full unacknowledged-input replay, packet loss benchmarking and production Durable Object transport integration remain open.
- `client/main.js` manages session recovery, lobby, controls, HUD, menus and browser-predicted movement. The server owns movement and all outcomes. `client/render.js` uses the same geometry and snapshots, interpolates remote actors, and maps network states to runtime animation clips. WebGL 2 uses floor-specific stage activation, frustum and spatial chunk culling, static per-material geometry batches, compressed WebP reference materials, adaptive render resolution, capped DPR and three presets. Camera wall fade is presentation only.
- `production/export-plan.mjs`, `render-plan.py` and `export-blender.py` generate the annotated plans, source geometry and collision-aligned GLB from the actual shared layout. The GLB is an interchange shell. Scene details and gameplay objects are generated by the browser client. The Blender source also includes marker collections and a −4 m B1 reference offset.

## Integrated mechanics

- Six-seat private lobby codes, unique selection from 12 approved identities, readiness, private role assignment and synchronized initial spawn. Results and host return to lobby. The guest adapter uses portable high-entropy session tokens. CrashØut sign-in and cross-process session persistence are open.
- Four cooperative physical generators with up to three contributors. An occupied maintenance area preserves incomplete progress. Cardinal circuits protect eligible generators and unlock the correct room. The Killer can sabotage isolated powered generators before Lockdown.
- Local randomized clue searches, complementary evidence, anonymous room-scoped dissemination, optional one-time confidential submissions and the three-correct/three-incorrect Survivor majority safeguard. The Killer gets the same submission receipt.
- Independent Escape A/B contribution, Survivor-only progress preservation, location-based escape and early match completion. Post-power and natural deadlines contract the map, free tunnel gates and retain emergency egress. The normal 20/30-minute natural/hard timeline and 15/10-minute outcome allowances use the server clock.
- Two-health life economy, field revival, first DOWN transfer to Afterhours, secondary revival and Last Chance, second DOWN and permanent death. Active rescue begun before its deadline may finish if uninterrupted. Lockdown resolves Afterhours patients to DEAD. Healthy Survivors are immune to ordinary direct strikes. A narrow telegraphed attack locks aim on commitment, checks walls and floors and consumes cooldown on a miss.
- Status durations, one-hit protection framework, eight fictional trap definitions with detection and disarm, inventory instance ownership, pick-up/drop/transfer, Tilt Juice, Health Pack, Flashlight, Lockpick, Walkie and Notepad. Walkie is text relay between eligible equipped users. Ground notes give no authorship guarantee. No voice service was added.
- The north circuit opens seven ordinary tunnel hatches. A dedicated emergency hatch becomes available from below during evacuation. Five gates have open, opening, closing, closed and override states. Both sides provide control; override is available after closure. Gates and room contraction are server-authoritative.

## Configuration and provisional decisions

`shared/config.js` contains the balance profile. The mandatory sections are two HP and one damage, cardinal circuit assignments, private role and intelligence policies, first/second DOWN recovery timeline, first valid Lockdown outcome, player limits and absolute deadlines. Match phase bonuses, stamina model, status durations, interaction requirements, loot quantities, walkie cooldown, trap geometry and reach are playtest values.

| Area | Standard profile |
| --- | --- |
| Movement | 2.5 m/s walk, 4.0 m/s sprint, ×0.75 injured and ×0.25 walking for DOWN |
| Stamina | 100 maximum, 20/s sprint drain, 1.5 s pause, 15/s recovery, 12-point sprint restart threshold |
| Claimed interactions | 120 player-seconds per generator and 140 per extraction. Up to three contributors. 12 s clue, 5 s ordinary loot, 6 s Health Pack |
| Recovery | 240 s first DOWN, 120 s recovery lock, 240 s secondary rescue window, 60 s rescue. Field revival 8 s and second DOWN 120 s |
| Trap and attack | 4 traps, 30 s standard cooldown, 4 s arming, 300 s lifespan. 5 m attack range, 1.35 s commitment, 30 s cooldown |
| Match clocks | 300 s post-power, 1200 s natural, 1800 s absolute. Allowances 900 s Survivor advantage or 600 s Killer advantage |
| Contraction | Earliest post-power and natural deadline. Back Office stays open if Survivor advantage keeps Escape B eligible. |
| Graphics | Low caps DPR at 1 and simplifies FX and spotlight shadows. Standard caps DPR at 1.25. High caps DPR at 1.6 and uses a higher floor for adaptive resolution. |

## Architecture measurements

The actual floor union is 2,612 m² for L0 and 418 m² for B1 before furniture. The controller path test validated every initial spawn to all four generators, full-power approach ranges for all 54 ordinary cases and all 20 intelligence sites, both extraction routes, and hatch-to-egress access on contraction. Gates are sampled in the closed state and logical floor separation is tested.

| Journey through collision geometry | Distance | Walk |
| --- | ---: | ---: |
| Workshop interior sample | 8.8 m | 3.5 s |
| Workshop generator to Casino hatch | 37.7 m | 15.1 s |
| Vault to High Roller generators | 56.7 m | 22.7 s |
| Opposite corner generators | 69.8 m | 27.9 s |
| West to east galleries | 24.9 m | 10.0 s |
| Equivalent west to east tunnel segment | 23.0 m | 9.2 s |
| Vault gallery to salon gallery, surface / tunnel | 32.0 m / 23.0 m | 12.8 s / 9.2 s before hatch use |
| Control service hatch to High Roller gallery, surface / tunnel | 22.2 m / 12.0 m | 8.9 s / 4.8 s before hatch use |

The 27.9-second opposite-corner path falls below the requested 40–60 second test target. Underbelly advantage varies by route. The northern shortcut is approximately 21% faster after both 1.1-second hatch transitions, while some routes are longer than the surface. The 65 × 61 m footprint is retained for empirical six-person playtesting.

## Asset interface and open work

Roster identity and original portraits live separately from the provisional body. The renderer binds a GLB skeleton and uses its `flashlight_mount` socket. Shared animation names include `idle`, `walk`, `run`, `turn`, `start`, `stop`, `injured_idle`, `injured_walk`, `crawl`, `repair`, `search`, `switch`, `pickup`, `heal`, `flashlight_hold`, `flashlight_walk`, and `sam_burn_container`. Heal, search and repair clips provisionally stand in for revival, disarming and extraction. A provisional skeletal strike is driven by telegraph state. Pickup, movement start, stop and turn clip integration and additional blending need an animation pass. A Samoxic ability consumes a nearby case and plays the approved effect. Other roster kits and the final rig/avatar deformation pass remain future work. The source archive includes the v0.2 editable prototype rig.

The new rooms are playable architectural graybox-to-material passes. Full baked lighting, finished bespoke props, texture atlases with universal GPU formats, progressive room assets and final production environment polish remain open. The current implementation uses dynamic ambient and localized lights, tiled compressed textures and bounded effects. It has floor-aware culling and spatial chunks, but no complete portal culling system. Flashlights fall back to CPU-clipped beam direction at low quality. Light transmission and presentation against complex props need visual QA. Role toolkit and accessibility settings need broader user validation.

No physical iOS or Android device, desktop discrete GPU, or six-human group session was available in the Cloud environment. Production thresholds, public multi-user deployment with CrashØut access, long-running process supervision, and latency under poor network conditions remain acceptance gaps. Only the authorized seat's state is exposed by the developer browser overlay. There is no live server mutation or hidden-data endpoint. Test fixtures provide controlled clocks, roles, health, items, clues, circuits and gates offline.

## Validation and performance

The authoritative integration suite includes 12 gameplay/network scenarios and four navigation tests. The v0.2 regression suite includes eight tests. Tests drive ordinary commands and clocks with short fixture durations. Fixtures place participants at positions for targeted checks. The HTTP test and Chromium sessions enter through the actual network adapter.

| Requested scenario | Evidence |
| --- | --- |
| A early escape, B successful investigation, C failed identification | Authoritative tests cover all three outcomes, including completion and confidential state. Browser capture exercises the physical generator, intelligence and identification UI, extraction contributions, and green Lockdown. |
| D two permanent deaths, E Afterhours rescue, F Afterhours closes | The gameplay integration suite exercises the health, role, rescue, closure and directional attack rules using controlled setup. |
| G Underbelly encounter and gate, H Lockout | Two-floor and gate transitions run in Chromium. Automated checks cover authorized gate behavior, evacuation from B1, floor isolation and terminal Lockout. |
| I desktop and touch in the same game, J network interruption | Six concurrent sessions with two Chromium browsers and four HTTP-controlled seats. Desktop WASD and touch joystick, sprint, rotation, cancellation and refresh were verified from the client. |

All browser measurements used a Cloud VM with 5 AMD EPYC 9V74 vCPUs, Chromium 156 and ANGLE SwiftShader software rendering. Output dimensions are actual internal sizes after adaptive scaling. A touch viewport is browser emulation.

| View and connected clients | Preset and internal pixels | FPS | Mean / p95 / max frame ms | Triangles / calls / textures |
| --- | --- | ---: | --- | --- |
| Desktop 1152 × 648, 1 visible, 6 seats, 2 rendered browser sessions | Low, 599 × 336 | 10.9 | 92.1 / 116.7 / 149.9 | 14,596 / 161 / 13 |
| Touch-emulated 844 × 390, 1 visible, 6 seats, 2 rendered browser sessions | Low, 438 × 202 | 7.1 | 140.3 / 216.6 / 283.3 | 10,788 / 147 / 12 |
| Desktop 1024 × 576, 6 visible, 6 actual authenticated seats, 1 rendered browser session | Low, 532 × 299 | 11.6 | 86.1 / 116.7 / 216.7 | 46,782 / 216 / 39 |

Each mixed-device viewport used 90 sampled animation frames, with observed JavaScript heap approximately 18.6 MB desktop and 19.2 MB emulated mobile at the sampling point. The six-avatar measurement collected 100 samples over 8.6 seconds. These are short software-renderer measurements. The loopback playtest used five independent protocol drivers in its six-avatar run. It did not establish real-device 30/60 FPS, sustained thermals or memory behavior, or WAN latency and bandwidth. The encoded trailer frame rate is independent of the sampled game FPS.

The encounter capture logged 4,259 local HTTP sync responses from protocol-controlled seats. Median round-trip time was 4.73 ms, p95 was 14.72 ms and the mean JSON response was 2,667 bytes. The test used loopback and includes both gameplay and setup requests. JSON sizes exclude headers and browser-rendered seat traffic.

The gameplay trailer combines real runtime footage and labeled runtime stills from accelerated private sessions. It covers all nine HQ rooms, B1, a closing gate, a flashlight test in blackout, directional combat, field revival, and a completed Escape A match. The flashlight recording used a test loot profile to guarantee equipment. The approved standard loot distribution and full timing remain the playable defaults.
