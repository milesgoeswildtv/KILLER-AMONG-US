# BLACKØUT implementation

BLACKØUT runs in the real-time game at `/realtime/` through the existing HTTP polling and Cloudflare Durable Object transport. New and reopened hosted lobbies use the new rules. Existing active records retain their serialized rules for the duration of the match. The older game at the site root is outside this ruleset. The branch builds with the existing static asset pipeline and needs no new bindings, migrations, secrets, account registrations, or audio downloads.

## Rule and interface changes

| System | Implementation |
| --- | --- |
| Match initialization | Lobby views contain roster selections and readiness. At loading, every seat receives the same server-assigned Killer identity and its own role. The Killer gets a large role banner. Identification and clue submissions have no authority in BLACKØUT. |
| Spawns | Reuses the authored 18-position HQ pool. Closed rooms, blocked coordinates, and furniture overlaps are excluded. Randomized selection enforces pairwise minimum distances. The straight-line separation is a lower bound on navigable separation. Preferred layouts also check a real route of at most 48 units to the closest Survivor. The deterministic fallback uses valid separated seats if the preferred routing test finds none. |
| Darkness | Starts with no energized quadrants. Everyone has a flashlight outside inventory and starts with it off. F and Flashlight/LIGHT use the same server action. Sight uses floor, walls, doors, flashlight cones and power. A lamp aimed at the viewer can expose its holder. Light from other active flashlights can illuminate a target where both optical paths are clear. Roles stay known throughout the match. Hidden actors are omitted from the snapshot. |
| Power | NW, NE, SW and SE each power their own quadrant. Renderer materials use the same split at world x=32.5 and z=30.5. Closed circuit rooms suppress lighting locally. Sabotage and power restoration update server visibility and renderer power. A single shadowed spotlight samples solid walls, doors, gates and tall props during BLACKØUT, including the reduced preset. |
| Movement and pursuit | Survivors retain existing walk and sprint speeds. The Killer starts at 90% and uses the specified 30-second multipliers. The chase timer reads the same visibility rule as actor projection. Changing visible targets preserves momentum. Lost contact pauses it for five seconds. Progress, current speed, maximum speed and the grace countdown are private Killer HUD state. |
| Tunnels | The powered CØNTRØL switch opens the linked hatches for 45 seconds. Those entrances lock on expiration. A Survivor at either side of an ordinary hatch can perform ØVERRIDE to rearm the switch. The ØVERRIDDEN HUD state is switch-ready and all entrances are closed. A running window keeps its original deadline during LØCKDØWN. Once CØNTRØL shuts down, it cannot start another window. The existing emergency hatch is now a dedicated manual, B1-only release. That action opens only an individual route to L0. It never reopens the network or automatically moves occupants. Existing B1 gate controls remain operable. |
| Afterhours | First DØWNED expiry transfers the Survivor to AFTERHØURS as INCAPACITATED. The existing recovery and eligibility windows advance only with power and access. LØCKDØWN traps occupants and suspends recovery. A living Survivor outside can use the service panel by the east doorway to open the room and resume recovery. A second DØWNED expiry causes permanent death. Five simultaneously incapacitated Survivors in AFTERHØURS before full power means an immediate Killer victory. |
| Lockdown | All four online generators trigger LØCKDØWN immediately, shut north/south/east/west room access, and make Escape A eligible. Escape B remains unavailable under BLACKØUT because the south room closes. An occupant of another closed room can leave. AFTERHØURS specifically traps occupants until external rescue. There is no guessing, elimination-count, 20-minute, or identification-grace Lockdown trigger. |
| Attacks | A basic melee attack works from match start, deals one HP through the normal damage pipeline and can injure healthy Survivors. V, Strike and the mobile STRIKE button use server validation. The server pins an attack ID, delivery, committed aim, telegraph time, cooldown, animation and VFX metadata. A projectile profile uses the recorded origin and a wall-checked ray at release. Melee checks reach from the attacker at impact. At most one valid target receives damage per basic attack. |
| PARANØIA and PREY | A Survivor receives a private proximity Boolean and an ear HUD indicator. The warning is centered and non-directional, with no coordinate, exact distance, or rotation. PREY schedules randomized injured-Survivor sounds and varies three authored samples. Unseen recipients get a muffled, non-directional event without a source ID or position. Healing or changing life state stops new cues. |
| DØNT SLIP | Each repairing Survivor gets a private randomly placed world-space marker with a three-second deadline. It is projected onto a safe screen position and can be clicked or tapped. Accepts only that survivor’s active, unexpired ID. Explicit cancellation, movement, replacement by another interaction, and expiry produce one STATIC SHØCK tally. The interruption pauses repair globally for that generator. At three tallies, the server clears all repair sessions and pending checks for the generator, resets progress and tallies, and applies one damage per participating Survivor. The event is emitted once, including under simultaneous failures. |

## Initial configuration and open balance

Configuration lives in `shared/config.js` under `BLACKOUT_RULES`. Gameplay timing uses server seconds. The preview uses the separately named `FAST_BLACKOUT` timers where listed in `server/http.js`. Measurements and release defaults below use the standard profile.

| Control | Initial value |
| --- | --- |
| Killer minimum spawn distance | 18 world units |
| Survivor minimum spawn distance | 3 world units |
| Valid spawn locations / max attempts | Authored 18-position pool in `shared/world.js`, optional `validSpawnLocations` override, 24 randomized attempts plus deterministic fallback |
| Walk / sprint | 2.5 / 4 units per second before multipliers |
| Survivor / Killer multiplier | 1.0 / 0.90 |
| Chase | 30 s stages through 150 s, 0.90 / 0.9333 / 0.9667 / 1.0 / 1.0333 / 1.0667, 5 s grace |
| Flashlight | 13 units, 0.925 horizontal cone cosine, about 22° half angle |
| Tunnel open / Øverride / individual emergency release | 45 / 5 / 5 s |
| AFTERHØURS external Øverride | 12 s |
| First / second DØWNED window | 240 / 120 s |
| Powered AFTERHØURS eligibility lock / eligible window / assisted revive | 120 / 240 / 60 s |
| Standard repair capacity and rate | 120 work units, 1 work unit per second solo, effective cooperation rates `[0,1,2,3]` and max 3 |
| DØNT SLIP | 12–22 s between checks, 3 s response, 1.35-unit generator radius, 46 CSS-pixel button |
| STATIC SHØCK / ØVERLØAD | 2 s interruption, 3 shared tallies, 1 HP |
| Basic melee | 2.15-unit range, 0.82-unit half width, 0.45 s windup, 8 s cooldown |
| PARANØIA | 7-unit straight-line radius on the same floor, 1-unit exit buffer, centered cue at most every 8 s |
| PREY | Random 7–14 s interval while injured, same-floor audible range up to 8 units |
| Absolute match clock | Existing 1,800 s cap from initialization |

Solo and cooperation times remain **120 / 60 / 40 seconds** of uninterrupted repair for one, two, or three qualified contributors. This preserves the previous standard rate during evaluation. Nearby eligible players still preserve unattended progress within maintenance range. Loss of all nearby players resets progress and preserves tallies. Forced interruptions by damage, statuses, or disconnect expiry clear the check without adding a voluntary penalty. A disconnected player can still let a live check expire. A check cleared by generator completion or ØVERLØAD cannot later be charged. Overload hits all participating Survivors directly through the health pipeline and bypasses transfer protections so a single participant cannot take two redirected hits.

Decisions left for playtesting include the absolute cap and any separate post-power escape clock, repair rates, suspense cue volumes, base attack reach/cooldown, proximity radius, and rescue pacing. The powered eligible AFTERHØURS window still expires if a Survivor receives no assistance. This preserves the existing recovery limit. An already started valid secondary revival may finish after eligibility expires. After hours are sealed, the window waits for an external Øverride. A valid Killer target survives an ordinary transient connection loss under the existing reconnect grace. An absent Killer stops accumulating pursuit after the nine-second presence threshold.

## Deployment and tests

Run `npm run build` from the repository root to build the production Worker and asset bundle. For a standalone accelerated preview run `npm --prefix prototypes/vertical-slice-001 run build:realtime` and `LOCKDOWN_FAST=1 npm --prefix prototypes/vertical-slice-001 run serve:realtime`. The build uses the same WebGL renderer, desktop bindings and native touch controls. The experimental WebGPU benchmark needs a separate material equivalent before it can render BLACKØUT quadrant lighting.

```sh
npm test
npm --prefix prototypes/vertical-slice-001 run test:realtime
npm --prefix prototypes/vertical-slice-001 run build:realtime
node prototypes/vertical-slice-001/realtime/tests/blackout-browser.mjs
KAU_BASE_URL=http://127.0.0.1:8798 node --test tests/realtime-worker.mjs
```

The Worker integration command expects Wrangler on port 8798 with `--local --ip 127.0.0.1 --var LOCAL_PLAY:true` and the production assets built. All 98 root tests, 36 real-time tests and two Worker integration tests passed. In a separate six-seat Chromium match, desktop and touch clients resolved private checks, then received the same single overload event from concurrent requests. Physical Android and iOS, actual mobile GPU and battery cost of the flashlight shadow pass, and sustained production network play remain device tests.

## Files and character-kit handoff

- New `server/blackout.js` contains spawn validation, pursuit, proximity and skill scheduling helpers. `server/match.js`, `server/view.js`, `server/bots.js` and `server/http.js` integrate authority, visibility, bot controls and standalone rules. The root `server/realtime-worker.js` selects the rules and checkpoints the new multiplayer state in the existing Durable Object record. There is no schema change.
- `shared/config.js` centralizes tuning. `shared/world.js` contains the valid spawn points, optical geometry, quadrant mapping and rescue panel location.
- `client/blackout-light.js`, `client/render.js`, `client/region.js`, `client/main.js`, `client/style.css` and `index.html` update lighting, shadow casters, spatial checks and HUD controls. `client/audio.js` and `client/audio-design.js` preserve the adaptive mix and add contextual warnings and injury cues.
- `production/render-immersion-audio.py` defines the newly authored clips. `public/assets/audio/immersion/` includes `paranoia`, `prey_1` through `prey_3`, and `overload` in Vorbis and AAC.
- New `tests/blackout.test.js` and `tests/blackout-browser.mjs` cover the new authority and interaction paths. Root `tests/realtime-worker.mjs` checks the hosted rules over six independent authenticated connections and a bot match.

Supply finalized basic attacks through `BLACKOUT_RULES.characterAttacks`, keyed by approved character ID. Provide a stable attack ID, melee/projectile delivery, range, width, cooldown, windup, animation clip key, VFX key and sound cue. Optional statuses resolve through the existing server status API. Register runtime assets for newly supplied animation, VFX and sound keys. The supplied projectile transport is hitscan at release. Ballistic flight, character ability exceptions, and entirely new presentation types need dedicated handlers if requested by a finalized kit. No individual kit has been created here.
