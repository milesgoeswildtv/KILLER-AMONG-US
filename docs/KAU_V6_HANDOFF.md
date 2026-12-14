# Killeя Amøng Us V6 implementation handoff

Development starts from production revision ee6f27d on development/v6-overhaul. The game runs at /realtime/. No production deployment was performed.

## Implementation checklist

- [x] Read the master assignment and inspect all 24 supplied original images.
- [x] Use a single 12-archetype registry across real-time selection, lobby, role reveal, archive, THE SHIT LIST and the gameplay HUD.
- [x] Package full and thumbnail derivatives for both roles while retaining the original ZIP separately.
- [x] Add the authoritative kit runtime, source-tagged effects, role checks, targeting, ownership, cooldowns and counterplay. Verify the covered cases below.
- [x] Expand the canonical HQ and exercise navigation, collision, LOS, objective connectivity and egress.
- [x] Connect gameplay kit controls and touch targeting. Exercise real lobby and gameplay flows in Chromium and validate the Worker package.
- [ ] Add the missing V6 Bible and official Survivor/Killer promotional posters.
- [ ] Reconstruct, skin and animate all 24 matching models. Validate likeness, movement and equipment in 3D.
- [ ] Finish the exhaustive kit QA, individual audiovisual production and sustained physical-device validation.

## Runtime and assets

The paths below are relative to prototypes/vertical-slice-001 unless otherwise specified.

- [realtime/shared/roster.js](../prototypes/vertical-slice-001/realtime/shared/roster.js) contains 12 stable identities, 24 art and rig registrations and 72 slots. [prepare-characters.py](../prototypes/vertical-slice-001/realtime/production/prepare-characters.py) reproduces the 48 runtime files with Pillow, NumPy and SciPy. It removes edge-connected near-white backgrounds from the JPEG derivatives and preserves authored alpha for the PNGs. Art canvases are 768 × 1056 and thumbnails 256 × 352. The full archive is stored outside the public runtime package.
- The [archive manifest](../prototypes/vertical-slice-001/realtime/client/after-dark/manifest.js) feeds home, lobby and pregame with all 24 approved individual images. To register the official posters when available, add their URLs and distinct IDs to promotionalScenes with category cast and contain true. These compositions disclose no assigned role. The server reveals the Killer only on the active match transition.
- [kits.js](../prototypes/vertical-slice-001/realtime/server/kits.js), [kit-effects.js](../prototypes/vertical-slice-001/realtime/server/kit-effects.js), match.js and blackout.js handle abilities, health, repair, movement, visibility, objects and timers. view.js projects each client's authorized snapshot. main.js, render.js and audio.js present the kit panel, world aim, feedback and role-linked art. Shared animations and existing licensed sound effects are reused where available.
- [realtime-worker.js](../server/realtime-worker.js) activates V6 for new matches and upgrades idle lobbies. It clears invalid historical human selections and reassigns invalid bot selections. Active persisted rooms retain their stored ruleset. The CrashØut identity integration, Durable Object bindings and reconnect credentials remain in place. No database migration is required. The local server has its existing isolated playtest access.
- The realtime Vite package excludes old roster artwork. Its shared versioned runtime package manifest continues to include current asset hashes. The historical board-game root retains its original files and separate interfaces.

## Roster coverage

**Verified** means an automated test exercised the named mechanic. **Integrated** means there is a server and presentation path and specific playtest cases remain. All 72 slots use provisional presentation. Unique role-specific prop and animation production remains outstanding.

| Archetype | Survivor passive | Survivor ability one | Survivor ability two | Killer passive | Basic attack | Killer special |
| --- | --- | --- | --- | --- | --- | --- |
| ØCCULTIST | ØCCULTIST sensing · integrated | DISTØRTIØN · integrated | BLØØD BØND · one-hit transfer verified | ØCCULTIST sensing · integrated | PENANCE · verified | UNHØLY GRØUND · integrated |
| QUEENPIN | QUEENPIN door states · integrated | MY HØUSE · integrated | CEØ · integrated | QUEENPIN door notifications · integrated | ATTACK · verified | LØCK-IN · override verified |
| HELLBUNNY | RABBITS FØØT · integrated | PRØBLEM CHILD · integrated | HARE TRIGGER · integrated | BUNNY TRAP · integrated | CUTE AGGRESSIØN · verified | BUNNY HOP · integrated |
| RAVEN | NEØN ADDICT · integrated | LIGHT UP THE NIGHT · light, destruction and decay verified | AFTERGLØW · integrated | ULTRAVIØLET · integrated | NEØN STRIKE · damage verified | BLACKLIGHT · integrated |
| WILDCARD | JACK ØF ALL TRADES · integrated | I GØT YØU · carry through DOWN expiry verified | FIVE FINGER DISCØUNT · upgrade and charge verified | MASTER ØF NØNE · integrated | DIRTY WØRK · damage verified | SHUT UP · suppression and recovery verified |
| ØPPØRTUNIST | ØPPØRTUNIST stacks · integrated | ØN TIME · integrated | BØRRØWED TIME · duration and reset verified | ØPPØRTUNIST missed-check room · integrated | CLØCK ØUT · verified | TICK TØCK, BITCH · integrated |
| REMNANT | KEEPING TABS · integrated | MINDING YØUR BUSINESS · integrated | LØCATIØN SERVICES · integrated | PAPER TRAIL · integrated | PERSØN ØF INTEREST · verified | PANØPTICØN · integrated |
| TØXICØLØGIST | TØXICØLØGIST · integrated | DØUBLE DØSE · integrated | INHIBITØR · integrated | CRØSS CØNTAMINATIØN · cure and expiry verified | PØISØN DARTS · damage verified | MØLØTØXIC · integrated |
| DELINQUENT | RECKLESS injured actions · integrated | VANDALIZE · integrated | PLAY DEAD · revive and carry eligibility verified | RECKLESS chase · integrated | AGGRAVATED BATTERY · verified | PUBLIC DISTURBANCE · integrated |
| GHØST | DEAD SILENT · integrated | PHANTØM · integrated | ECHØ · integrated | SILENT AND DEADLY · integrated | MUTE PØINT · verified | BLACKØUT · restoration verified |
| FIRESTARTER | FIRESTARTER crate ignition · counterplay verified | BURN IT DØWN · integrated | FIREWØRK · integrated | FIRESTARTER crate fire trap · integrated | CATCH THESE FLAMES · verified | BURNING BRIDGES · fire integrated, hazard open |
| DISRUPTØR | STATIC BØX · integrated | CRØSSED WIRES · one-shot sabotage interruption verified | HØT BØX · integrated | STATIC BØX · repair interval verified | SHØRT CIRCUIT · verified | NØISE CØMPLAINT · integrated |

## Character rig coverage

All 24 approved images load through the registry. All 24 production rig fields are unassigned. Gameplay uses the existing shared skeletal development rig and three existing LOD exports. Its existing movement, repair, search, flashlight and recovery clips exercise the runtime. Individual weapon presentation, carry and leap animations, production meshes, texture masters, weights and likeness approval are outstanding.

Blender 4.3.2 is available. To integrate an approved skinned GLB, keep metre scale, a ground-aligned root and in-place clips with common skeleton names. Supply a flashlight_mount socket or set the variant's flashlightMount option. Add each approved export to the variant's rig.lods object under high, lod1 or lod2 after reviewing coat, mask, hands, grips, body silhouette, foot contact and distinguishing role accessories. Existing standard clip names are listed in render.js. The loader caches by path and can replace a role model without changing gameplay state. Front references do not determine unseen surfaces. Those surfaces require reconstruction and review.

## HQ measurements

The [HQ blueprint](../prototypes/vertical-slice-001/production/hq-blueprint.json) is shared by rendering, collision and navigation. The nominal footprint expands from 65 × 61 m to 78 × 73 m. The measured L0 floor-polygon union grows from 2,612.04 m² to 3,005.33 m², up 15.1% before subtracting furniture and walls.

| Tested route | Before | V6 |
| --- | ---: | ---: |
| Workshop interior | 9.1 m / 3.6 s | 9.1 m / 3.6 s |
| Workshop generator to Casino extraction | 37.8 m / 15.0 s | 37.8 m / 15.0 s |
| Vault generator to High Roller generator | 57.5 m / 22.9 s | 57.5 m / 22.9 s |
| Opposite generator corners | 70.6 m / 28.1 s | 70.6 m / 28.1 s |
| Underbelly west to east fork | 23.0 m / 9.2 s | 23.0 m / 9.2 s |
| East mechanical bypass sample | — | 40.4 m |
| South receiving loop sample | — | 44.4 m |
| East maintenance loop sample | — | 27.1 m |
| South maintenance loop sample | — | 21.1 m |

Timed routes use the authoritative walking controller. New sample distances use the actual navigation graph. The 45-second tunnel window is unchanged. Average chase duration and repeated underground travel during full matches need human playtesting.

## Local launch and QA

~~~sh
npm ci
npm ci --prefix prototypes/vertical-slice-001
npm --prefix prototypes/vertical-slice-001 run build:realtime
PORT=3000 node prototypes/vertical-slice-001/realtime/server/http.js
~~~

Open http://localhost:3000/realtime/. Use local playtest access, fill the remaining seats with bots or connect independent browsers to the same lobby. The authenticated Cloud preview requires the owner's ChatGPT session.

~~~sh
npm test
npm --prefix prototypes/vertical-slice-001 run test:realtime
KAU_BASE_URL=http://127.0.0.1:3000 CHROMIUM_BIN=/usr/bin/chromium node --test tests/after-dark-browser.mjs
npm run build
~~~

The last command is a Wrangler dry run. No separate lint or typecheck script is present. Physical mobile performance, installed PWA performance and a fully dressed six-player GPU workload remain unverified. See [open decisions](KAU_OPEN_DECISIONS.md) for unresolved mechanics and asset dependencies.

## Observed validation

- Root test suite passed all 11 entry points. Realtime suite passed all 69 tests, including 30 V6 cases. The six-seat V6 HTTP case verified private loading, synchronized reveal, kit snapshots and flashlight input. The authoritative outcome fixtures verified all-five AFTERHØURS and a Survivor extraction win.
- Both Chromium automation cases passed. The two-browser case ran desktop keyboard and emulated iPhone landscape touch against one real room with four bots. The touch drag moved the player without moving the page. This was viewport and input emulation, not a physical iPhone.
- Vite and Wrangler dry-run builds passed. The role-art derivatives total about 3 MB, the menu smoke loaded just two archive assets initially and did not load the 3D renderer until pregame. Vite reported an existing large lazy-loaded rendering chunk.
- One software WebGL smoke sample from Chromium + SwiftShader with two active browser clients observed 3.66 FPS, a 273 ms frame interval, 89 draw calls, 8,502 triangles and a 966 × 604 render buffer under AUTO. The sample showed 52 ms localhost request round-trip time. GPU timing was unavailable. These figures characterize the software test environment and do not establish device or release performance.
