# The Lockdown Protocol v2 playtest

Run `npm ci` and `npm run dev:lockdown:v2`. Open `http://127.0.0.1:8787`, enter local playtest, and create a lobby with six to eight participants. A host can fill open seats with bots. The board camera and the Destination selector work together when a legal destination is off screen.

The recoverable checkpoint is `6f2a4f3` (`checkpoint/pre-lockdown-v2`). The Worker pins v2 lobbies to the local `lockdown-v2` namespace. `npm run dev:lockdown` opens the original Lockdown playtest and `npm run dev` opens local deduction. Hosted lobbies continue using their existing engine.

## Geometry and systems

The architectural handoff matches the runtime board at 35 × 33, with 9 rooms, 24 doorway apertures, 32 fixed partitions, 768 circulation tiles, and floor datum Y=0. Both passage pairs remain in their existing positions. The 29 × 27 compatibility layout keeps its original geometry. The v2 search markers use existing tiles. All 32 were checked against the handoff tile ledger and avoid reserved doorway, passage, and Flood Light tiles. Corridor search cues are UI markers flush to the board presentation. Physical prop authoring and final art placement require approval.

The playtest uses one D6 budget, split route submissions, and one ordinary action. The action can occur before the roll, between route submissions, or after movement. The server enforces three-person room occupancy and charges only movement actually traversed. The route list omits known full destinations. An attempted entry blocked by unseen occupants returns a generic legal-destination error, without exposing who is there.

Each corner station begins work at zero. Only the initiating operator’s returning turn can credit a completed cycle. A complete qualified cycle grants 2, 3, or 6 points for one, two, or three operators. Late joiners count from the next cycle. When the initiating operator leaves, the new operator’s first turn begins the new cycle. Remaining operators preserve accumulated progress and a vacant station resets to zero. Work consumes the ordinary action and commits the operator until they abandon or complete it. Abandoning is free for this playtest. A disconnected seat remains committed while its persisted turn clock advances.

Adjacent powered stations secure each other through their side room. A Killer inside an isolated, diagonal, or otherwise unsecured station can spend their action to undo its restoration. Eligible direct witnesses receive the identity privately. The four power feeds determine quadrant lighting, services, and hatch eligibility.

The server seeds 32 fixed search nodes at match start with exactly 13 items and 19 empty results. Each noncentral room gets one item. Five of the eight corridor nodes receive the remaining items. A search requires the same tile or an adjacent reachable tile within the same room or shared circulation, and it consumes the ordinary action. It resolves without a die roll. A nearby searched cue persists and clients never receive undiscovered contents or the seed.

## Class and reveal mechanics

All eleven concepts map to existing roster identities and use the same signature description for both roles. Only the Killer receives their exclusive concept in the private character panel. Greatlegs, Squeaky, and Highsmokezz have playable shared signature prototypes. Greatlegs can aid an adjacent Downed Survivor without consuming the ordinary action, once per turn during testing. Squeaky spends a turn to heal one HP. Highsmokezz can replace a single concealed marker after a three-personal-turn cooldown. Another player moving into its three-space sightline consumes it and sends a private observation with the player and general area.

The existing roster spells the Renegade **3EYS** while v2.0 uses **3YES**. The registry uses the existing asset ID and name. John Wick stays in the roster with the baseline actions because v2.0 specifies no class for that character.

The Reveal Ceremony prototype uses a powered Back Office and one private ordinary action. The Killer can seal a cover guess. Living and first-death revivable Survivors are required unless they escape. Permanently dead players are excluded. Once the required guesses are in, the clock pauses for 4.5 seconds, publicly names the Killer, then resumes with the remaining time. Only correct voters receive the Killer’s coarse room or corridor region. The client never receives the guesses, correctness list, or position through this mechanic. The hatch can be used without holding a ceremony.

## Open settings and release limits

The playtest exempts Casino Floor from capacity and counts Downed occupants. It uses two inventory slots, blocks new searches while inventory is full, includes three Kitchen treatments, and retains the four/two/two/two/three item mix. Ordinary direct rescue is disabled in v2. Revival restores two HP during testing. Unpowered rooms can still be searched.

The other eight shared signatures and all Killer exclusives are design previews. Individual Lockpick rules, container traps, item transfer, quadrant Flood Lights, trap detection and disarming, detailed bot policies, and final escape timing and win conditions still need definition or implementation. The playable hatch records individual escapes and the host can end a development session.

## Verification

Run `npm test` and `npm run build`. For the v2 browser flow, start the v2 Worker and run `KAU_LOCKDOWN_V2=1 node --test tests/lockdown-browser.mjs`. `KAU_BASE_URL` can point to an alternate local port. `CHROMIUM_PATH` can point to a local Chromium installation. `KAU_ARTIFACTS` sets the screenshot directory.
