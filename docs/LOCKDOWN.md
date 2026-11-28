# Lockdown development playtest

The pre-overhaul production source is tagged `checkpoint/pre-lockdown-0ab95a5` at `0ab95a5fc0e4a2b553930c3b2c4514cf240d17fa`. Development takes place in `feature/lockdown-overhaul`. The legacy rules remain available for persisted legacy matches through their existing Worker path. No HQ geometry, room or character asset, OIDC flow, or Durable Object storage binding changes are needed.

## Repository audit

The existing Worker has durable lobby and match records, per-seat sequence numbers, phase epochs, reconnectable identities, turn alarms and server-side projections. The board already handles D6 paths, both doorway routings and secret passages. The client has reusable board picking, a lantern mask, authorized token rendering and a responsive match desk. The old engine couples room actions, clocks, bots, evidence, Case Cards and victory to deduction. Lockdown has a distinct rules engine selected by the development lobby's stored mode. Shared lobby and board logic serves both engines.

## Run the playtest

From this worktree, run `npm ci` and `npm run dev:lockdown`, then open `http://127.0.0.1:8787`. Enter the local playtest, create a lobby, and fill the open seats with bots or join from separate browser profiles. The standard `npm run dev` command still starts the legacy local mode. The `LOCKDOWN_PLAYTEST` flag is honored only with loopback local authentication. Lockdown lobbies have a separate local key prefix and a durable mode marker. Public traffic still uses the legacy engine unless a future release explicitly changes that policy.

## Implemented gameplay

- Six to eight players use the existing readiness, identities, character assignments, boards, D6 turns and server-authoritative routes. One Killer receives private controls. Survivor and Killer ability slots use the existing character roster. Movement allowances and trap damage can use role-specific modifiers. The private card uses approved art for the current role.
- Independent stations power Vault, High Roller, Workshop and Back Room. The four intermediate rooms display partial supply and open their implemented services at full supply. The Casino uses all four feeds. Permanent restoration and temporary disruption have separate state. The renderer blends quadrant lighting with the personal lantern and preserves the existing board geometry and orientation.
- Standard health starts at two HP. A trap removes one HP. Downed players choose a directional Yell or a crawl of one to three cells. The countdown is private. A first death can be revived in a powered Afterhours with one Health Pack. A second death is permanent. Dead and escaped players receive no live power, route, player-position, note or radio feed.
- Shared room caches contain the five item types. Health Packs heal one HP or fund a revival. The powered Kitchen has a finite medical supply. Flashlights grant directional visibility in place of peripheral light. Walkie holders share one channel regardless of role. Notes can be read only from eligible nearby positions. Lockpicks have a defined inventory type with interaction rules pending.
- The Killer can spend an action to place a single-use trap. The mover stops on the first eligible trap in their route. A witness receives a private verified observation only with authorized line of sight. Ordinary actions and lighting never disclose a player's role. The viewer's local visibility also determines which occupants can block a corridor destination, avoiding a hidden-position side channel.
- Survivors use the marked Casino hatch tile after the fourth station is activated. The engine records individual escapes. The host can end the development match and reopen its lobby. The engine also closes the playtest when no Survivor can continue. The summary reports outcomes without assigning winners or identifying the Killer.

## Provisional rules and approvals

All prototypes are local to this ruleset. The values in `server/lockdown/config.js` are test defaults.

| Area | Playtest behavior | Awaiting design approval |
| --- | --- | --- |
| Turns and medical care | Existing 45-second turn, five own Downed turns, adjacent Survivor rescue to one HP, and first revival to full health. Kitchen has two one-HP treatments. | Turn and countdown timing, rescue conditions, revival HP, other-player Health Pack use, and Kitchen supply. |
| Inventory | One search per person per room, configured per-population caches, capacity four. Dead players retain a sealed inventory until revival. | Item discovery, quantities, durability, transfers, dropping, replenishment, and death handling. |
| Killer | Four traps in reserve, up to three active, placement on the player's tile, immediate arming, single use, no stacking, no trigger for the Killer or a Downed Survivor, and no placement on the hatch tile. | Trap economy, range, detection, arming, disarming, effects, and character-specific variations. |
| Electrical and room services | Deterministic room action after the D6 roll. Secret passages toggle at a fully powered Control Room. Door routing starts on A. Powered geometry changes ambient light. | Activation requirements, partial-power services, alternative routing, Lockpicks, Back Office surveillance and Flood Lights, sabotage, and how additional illumination affects player visibility. |
| Visibility and communication | Conservative grid sightlines across open doors, a configurable flashlight cone, directional distress without coordinates, nearby anonymous notes, and Walkie history from acquisition. | Health visibility, exact aura and beam tuning, note policy, radio history, dead communication, proximity chat, and spectator rules. |
| Endgame and expansions | Hatch opens at full power, one eligible Survivor physically escapes at a time, and results remain descriptive. | Activation and timing of the hatch, Killer interference, victory rules, stalemate prevention, scoring, character abilities, and Lockdown events. |

## Retired on the Lockdown path

Evidence selection, Case Card deals, deduction sheets, recurring mandatory conferences, forced testimony, three-clue gates, accusation queues, and the old Killer self-accusation objective remain in the legacy engine and its tests. Lockdown does not create those fields or expose those actions. The old Back Office Flood Light actions still work in the legacy engine. The Lockdown Back Office has an electrical dependency and uses the shared rendering assets while the new surveillance interaction awaits approval.

## Verification

`npm test` covers both engines and exercises all 16 power combinations, six through eight seats, role and trap privacy, legal movement, trap injury, Downed turns, Yell and crawl, rescue, revival, permanent death, item scarcity and consumption, private communications, flashlight visibility, and escape. It includes a full deterministic bot match and retains the legacy board, gameplay, OIDC and piece tests. `npm run build` checks the Worker bundle and assets without publishing.

Run `node --test tests/lockdown-browser.mjs` against the local Lockdown Worker on port 8787, or set `KAU_BASE_URL` for another local port. The browser test creates six authenticated sessions, runs desktop and portrait Chrome, checks a competing duplicate command, drives real legal moves and station actions, checks that a rendered corridor brightens with power, reconnects a seat, and exits through the rendered hatch. `CHROMIUM_PATH` can point to a local Chromium installation. `KAU_ARTIFACTS` sets the screenshot output folder. The first browser harness attempt tried to parse the local login's HTTP 204 body. The harness now handles 204 before reading JSON.

The legacy Worker was also started without the Lockdown flag. A local identity created a legacy lobby, filled it with bots, and received the original case projection after starting. The first manual probe supplied only one of the two local cookies. The successful repeat returned both. The shared HQ renderer check exercises desktop and emulated portrait Chrome. Physical-device performance has not been measured.
