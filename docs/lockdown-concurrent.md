# Killeя Amøng Us · Concurrent LØCKDØWN

Development handoff for Phase 01–05. The implementation lives on `feature/lockdown-concurrent`. The rollback branch `checkpoint/pre-lockdown-concurrent` points to `f80116c751c53fb041afff0c9891553f02af8674`, the audited hosted baseline. Separate local and hosted namespaces isolate concurrent Lockdown from prior matches. With `HOSTED_LOCKDOWN_V3=true`, new authenticated hosted lobbies use the concurrent rules. Existing hosted lobby codes continue using their stored rules.

## Run the playtest

From this checkout, run `npm run dev:lockdown:v3 -- --port 3011`. Visit `http://127.0.0.1:3011`, enter the local playtest, and use six separate browser profiles. Create a lobby in one profile and join it from the other five. After all six ready up, start from the host seat. A tile tap orders movement. The Actions drawer holds the destination list and contextual interactions. The Objectives drawer shows generators, circuits and available extraction points.

Generate the offline diagrams and machine-readable coordinates with `node scripts/lockdown-navigation.mjs artifacts/concurrent/navigation`. The diagnostics are generated from the authoritative layout and are outside the hosted assets directory.

## Audit and preservation

| Area | Audited baseline | Concurrent implementation |
| --- | --- | --- |
| Layout | Expanded 35 × 33 HQ in `server/maps.js` with room boundaries, A/B apertures, partitions and two direct secret-passage connections | 49 × 45 L0 grid with translated room footprints and the complete physical aperture schedule, terrain mask, wider circulation, exit-only room closure and a separate traversable B1 grid |
| Renderer | Existing Three.js orthographic 30-degree camera, board projection and picking, room GLBs and irradiance maps, canvas fallback | Same camera, GLBs, lightmaps, picking and cutaway. Modular shared architecture and per-floor scene loading use the new masks |
| Player presentation | Existing character art, equipped game pieces and FX library | Same roster, piece grants and presentation registry. Own movement is animated from confirmed server steps |
| Backend | Worker with Cloudflare Durable Object SQLite state, identity sessions, login and piece grants | Same bindings and tables. Versioned state in the local playtest namespace carries additional fields. Commands commit serially after validation |
| Gameplay | v2 turns and dice, cooperative generators, room capacity, two inventory slots, traps, HP and three active character signatures | Concurrent MP/AP, timed stations and gates, circuit protection, two intelligence rooms, private identification and extraction. Compatible health, inventory and signatures carry forward |

## Navigation and geometry

| Floor | Grid | Gross tiles | Walkable | Blocked |
| --- | --- | ---: | ---: | ---: |
| L0 · Full Tilt HQ | 49 × 45 | 2,205 | 1,245 | 960 |
| B1 · The Underbelly | 27 × 21 | 567 | 168 | 399 |

L0 contains 255 room tiles and 990 circulation tiles. At contraction, 1,130 L0 tiles remain reachable from the corridor with all four cardinal rooms sealed. People inside a closing room have outward access. Survivor advantage retains Back Office access for Escape B. Both layers use 1-based grid coordinates. A tile center projects to Three.js world `(column − 0.5, 0, row − 0.5)` in its own scene. Room meshes use the northwest room corner `(column − 1, 0, row − 1)` and retain scale and orientation.

| Room | NW tile | Footprint | Primary objective |
| --- | --- | --- | --- |
| Vault | (7,6) | 6 × 5 | NW generator (10,8) |
| Control Room | (23,6) | 6 × 5 | Northern circuit and tunnel access |
| High Roller | (39,6) | 5 × 5 | NE generator (41,8) |
| Afterhours | (7,21) | 6 × 5 | Intelligence 01 and eligible revival |
| Casino Floor | (23,21) | 6 × 5 | Escape A (26,23) |
| Kitchen | (39,21) | 5 × 5 | Intelligence 02 |
| Workshop | (7,36) | 6 × 5 | SW generator (10,38) |
| Back Office | (23,36) | 6 × 5 | Submission terminal (25,37), Escape B (27,39) |
| Back Room | (39,36) | 5 × 5 | SE generator (41,38) |

The L0 circulation uses a service perimeter, north/south cross-galleries and longitudinal links. All 24 physical room apertures remain connected. Circuit access supersedes A/B routing in v3. A standard room can hold three active bodies, including Downed players. The Casino Floor permits larger extraction groups. Avatars can share tiles, so a player cannot block a corridor or ladder by standing on it. The server checks capacity when a route crosses a doorway. Destination highlights use the static and circuit graph so they cannot be used to probe hidden room occupancy.

There are twelve upstairs spawn candidates. Six are selected without overlap, with a minimum seven-step separation in the initial graph. Candidate spawns are 7–19 MP from their nearest generator. Assignment uses the same random pool for all alignments. Spawn, aperture, container and strategic distances are included in the generated navigation JSON.

### Underbelly

Two-tile-wide passages form three horizontal rails, three north/south links and five major forks. The previous direct shortcuts are replaced with traversable paths. A ladder crossing costs 1 MP. The local floor is the only floor rendered during play.

| Access | L0 | B1 |
| --- | --- | --- |
| Northwest | (9,9) | (4,4) |
| Northeast | (41,9) | (23,4) |
| Southwest | (9,38) | (4,17) |
| Southeast | (41,39) | (23,17) |
| West service | (5,23) | (4,10) |
| East service | (44,23) | (23,10) |
| Emergency egress | (25,31) | (12,10) |

| Gate | Blocked tile edges when closed | Switches |
| --- | --- | --- |
| North rail | (8,4) ↔ (9,4) and (8,5) ↔ (9,5) | Both ends of each edge |
| East rail | (22,7) ↔ (22,8) and (23,7) ↔ (23,8) | Both ends of each edge |
| South rail | (17,16) ↔ (18,16) and (17,17) ↔ (18,17) | Both ends of each edge |
| West rail | (4,13) ↔ (4,14) and (5,13) ↔ (5,14) | Both ends of each edge |

Normal gate switches cost one general AP and cycle in two seconds. Collision begins when closure completes. Manual override holds the player stationary for ten seconds and commits one AP on completion. Cancellation restores the closed gate. A Lockpick is consumed at the start of the three-second override. At shutdown, gates release, normal ladder transitions close, and emergency egress remains available from B1. The server projects gate state and ladder hardware only through eligible local observation.

### Traversal measurements

| Journey | Measured open-route cost | Requested target |
| --- | --- | --- |
| Nearby rooms, closest connected interior doorway tiles | 11 MP | 8–14 MP |
| Standard room, traversable footprint | 4–9 MP across representative short and diagonal crossings | 4–8 MP |
| Adjacent corner generators, L0 station to station | 30–31 MP | 12–20 MP |
| Corner generator to central hatch | 30–31 MP | 15–25 MP |
| Opposite corner generators, L0 | 61 MP | 40–60 MP |
| Adjacent corner ladders through B1 | 15–21 MP with both transitions | Meaningful shortcut |
| Opposite corner ladders through B1 | 34 MP with both transitions | Meaningful shortcut |
| West service ladder to east service ladder | 55 MP upstairs, 21 MP via B1 | Meaningful shortcut |

Generator-to-generator and corner-to-hub distances are above target on L0. The established room order and dimensions were prioritized, so those journeys generally span more than one pre-Lockdown cycle. Spawn placement and the B1 shortcuts partly offset that pacing. The generated JSON provides the individual route costs for balance review.

## Clocks, generators, identification and extraction

- All six seats receive 20 MP and one general AP at start. The concealed Killer gets one additional restricted AP. Global refreshes follow the start epoch at 120-second intervals. Inventory use and reconnection leave the schedule intact.
- The server spends one MP per traversed tile. Movement is interruptible and rechecks topology and occupancy each step. A player can act with general AP and continue moving. Releases hold movement while the interaction is active.
- Each generator requires three contributions from standing players within range. A standing participant in its room maintains the incomplete progress. The Killer may contribute normally. A restricted AP can sabotage an isolated powered generator, while either adjacent completed cardinal circuit protects it.
- NW + NE supplies Control and B1. NW + SW supplies Afterhours. NE + SE supplies Kitchen. SW + SE supplies Back Office. All four supply extraction.
- The first full network starts a 300-second identification window when unresolved. Contraction occurs at the earlier of the post-power deadline or minute 20. The two clocks remain distinct from the active escape allowance.
- Both intelligence rooms have ten search sites with independent uniform placement. Each clue contains the actual Killer and two other distinct characters. The two alternate pairs are disjoint. The server validates the intersection and grants a clue only to eligible players present at discovery. AP and exhaustion are authoritative.
- The private terminal accepts one permanent submission per eligible player, including a cover submission from the Killer. The final confirmation is identical. The first three correct Survivor submissions trigger Survivor advantage. Three incorrect Survivor submissions trigger Killer advantage. The Killer's cover submission counts as incorrect in the sealed record and cannot disqualify an achievable correct Survivor majority.
- Killer advantage also triggers on two unique Survivor eliminations from Killer traps, unresolved grace expiry or the natural minute-20 deadline. The first outcome is final. Both outcomes publicly reveal the Killer and expose the future Killer ability permission in that player's private state.
- Survivor advantage increases both roles to 30 MP and allows 15 minutes to escape. Killer advantage yields 20 Survivor MP and 40 Killer MP with 10 minutes to escape. Only the movement-limit difference is added to current MP. Escape allowances stop at the absolute 30-minute deadline. Timed Lockout eliminates remaining Survivors. A match also ends once every Survivor is dead or escaped.
- Escape A is available at full power, including before Lockdown. Escape B additionally requires Survivor advantage. A hatch opens after seven Survivor general AP contributions. A standing Survivor within the maintenance area preserves incomplete progress. Each opened exit persists, and living Survivors standing on its interaction tile can leave individually for free.

## Inventory and existing abilities

The v3 HUD directive increases inventory capacity to four slots. The 13-instance stock is three Health Packs, one Flashlight, one Lockpick, two Notepads, three Walkies and three Tilt Juices. Distribution selects from 58 unique container sites using room, corridor and underground weights of 3, 2 and 1. An exhausted container cannot generate another item. Capacity prevents automatic pickup but leaves a discovered item available locally. Dropping and picking up visible items are free. Escape removes held items. Death drops them in the player's floor and tile.

| Item | Cost and behavior |
| --- | --- |
| Tilt Juice | Free and single-use. Restores current phase MP to its limit. “Bad decisions require energy.” |
| Health Pack | One general AP. Heals one HP on a reachable eligible patient or supplies an eligible Afterhours revival |
| Flashlight | Free toggle and facing. Longer, narrower light and authorized sight, bounded by floor, walls and gates |
| Lockpick | Free and single-use. Accelerates a B1 release. Circuit, extraction and shutdown rules still apply |
| Walkie | Available to living owners of either alignment. One shared channel with history starting when the item is obtained |
| Notepad | One general AP to place. Nearby authorized players can read anonymously for free |

Health retains two HP, one standard trap damage, Downed crawling with up to five MP per refresh, directional distress, and the existing first-death Afterhours revival. The five-own-turn Downed window becomes ten minutes, or five default resource-cycle durations. The playable Greatlegs, Squeaky and Highsmokezz signatures retain their existing roles. Their old turn-based restrictions use the shared cycle. Rest Assured uses the cycle's movement and general AP. No character-specific Killer abilities were added.

## State, files and rendering

The existing Durable Object row and identity bindings are reused. The server advances due deadlines before it accepts a command. Simultaneous requests resolve in Durable Object processing order. Scheduled movement at the same instant resolves in roster order. Each accepted action increments the seat sequence. Rejected actions preserve elapsed clock transitions and discard partial interactions. Owner secrets are omitted from other seats' JSON projections.

| Files | Responsibility |
| --- | --- |
| `server/lockdown/concurrent/config.js`, `geometry.js` | Versioned defaults, expanded layout, floor masks, navigation and spawn selection |
| `server/lockdown/concurrent/lifecycle.js`, `network.js` | Timers, movement, elimination, gates, circuit state and maintenance |
| `server/lockdown/concurrent/match.js`, `intelligence.js`, `items.js`, `signatures.js` | Validated actions, per-seat projection, evidence, inventory and compatible signatures |
| `server/board.js`, `server/lobby.js`, `worker.js` | Shared grid and lobby support, mode isolation and atomic persistence |
| `public/concurrent-lockdown.js`, `public/app.js`, `public/gameplay-shell.js`, `public/gameplay.css` | Resource HUD, destination and interaction controls, inventory, radio and objectives |
| `public/board.js`, `public/board-scene.js`, `public/board-lighting.js`, `public/board-architecture.js` | Confirmed movement, floor-specific picking, occlusion, emergency hues and fallback presentation |
| `client/headquarters-scene.js`, `client/circulation.js`, `client/lockdown-architecture.js`, `public/fx/match-presentation.js` | Preserved room GLBs, instanced textured corridors and walls, gates, ladder hardware and authorized audiovisual cues |
| `tests/concurrent.test.js`, `tests/concurrent-browser.mjs`, `tests/concurrent-flow.mjs` | Deterministic rules coverage, normal-clock browser checks and complete Worker match |
| `tests/support/concurrent-preview-worker.mjs` | Isolated browser-test Worker clock using 12-second cycles, 70 ms steps and 90-second grace |
| `scripts/lockdown-navigation.mjs` | Coordinate diagrams, paths and machine-readable geometry |

## Review and limitations

The expanded corridors and tunnel assembly use runtime modular architecture, existing materials and retained rooms. Room and gate presentation is ready for playtest art review. Environmental audio reuses local cues and does not yet have a tunnel-specific echo or simulation of sound travel through the tunnel graph. The branded Tilt Juice label and flavor text are implemented in the HUD. Dedicated item artwork and container-destruction gameplay are outside this phase. The earlier v2 reveal pause is superseded by the synchronous public Lockdown transition. The v2 Kitchen healing service is superseded by the Kitchen intelligence objective.

Browser automation uses desktop Chromium with software WebGL and responsive emulation. Physical mobile hardware, Safari, accessibility changes beyond the existing HUD, stress tests beyond six concurrent seats, and long-form balance playtests remain unverified. The larger L0 required geometric compromises against some traversal targets. The lower-cost B1 routes depend on players first powering the northern circuit.

## Verification commands and evidence

```sh
npm test
npm run build
CHROMIUM_PATH=/usr/bin/chromium node --test tests/concurrent-browser.mjs
```

For the complete browser route, run the isolated test Worker in a second terminal with its own persistence directory and then run the route test.

```sh
npx wrangler dev tests/support/concurrent-preview-worker.mjs --ip 127.0.0.1 --port 3012 --persist-to .wrangler/concurrent-qa --var LOCAL_PLAY:true --var LOCKDOWN_V3_PLAYTEST:true --var FX_LAB:true
CHROMIUM_PATH=/usr/bin/chromium node --test tests/concurrent-flow.mjs
```

The rules suite passed 93 tests, including all 12 concurrent scenarios and all 16 electrical combinations. The Worker bundle passed its dry run. The normal-clock browser check passed with six independent authenticated Chromium contexts, simultaneous movement, a stale-command rejection, reconnect resource continuity, a legal loot search and desktop and mobile rendering. Mobile portrait, landscape and rotated touch selection passed after correcting how the pointer retains its intended tile across camera updates.

The complete six-session browser route used isolated shortened clock values. Its six seats traveled to their objectives, restored all four generators, entered B1, closed a gate, returned upstairs, and opened Escape A after seven contributions. All five Survivors escaped before Lockdown. Engine-level coverage exercised station sabotage, both identification outcomes, both extraction points, cancelable manual releases, timed lockdowns and emergency evacuation with the default rule values. The browser evidence includes desktop and responsive screenshots, the B1 gate screenshot and two JSON result summaries. The initial mobile touch rerun selected a different tile after rotation. The corrected run verified both the tile received by the input handler and the exact tile sent to the Worker.

The legacy restricted-camera test reproduced the same narrow portrait framing at the rollback commit and on this branch. The existing test expects 12 cells across and reported 5.67 in both runs. Both runs reported labels within bounds and no label overlap. The concurrent test used the existing restricted camera and independently verified touch picking and responsive screen behavior.
