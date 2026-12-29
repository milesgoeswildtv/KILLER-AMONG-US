# Degen Killers Club

A multiplayer investigation game set inside Full Tilt Headquarters. Six to eight players investigate the same case. One is secretly the Killer and must reconstruct their own crime before an Investigator solves it.

## Play the High FPS build

Open [LØCKDØWN High FPS](https://killer-among-us.afterdarklabs.workers.dev/realtime/) and sign in with CrashØut NetwØrk. The game takes your player identity from your account. Create a private lobby and share its code, or choose **Fill with bots** to play solo or fill open seats. Each human equips a Survivor and a Killer loadout in the Degen List, then readies up in HQ before the host starts. The original game is available at the site root.

To run the Cloudflare deployment locally, use Node 24 and run `npm ci`, `npm run build`, then `npm run dev -- --port 8787`. Open `http://127.0.0.1:8787/realtime/` in separate browser profiles and choose **Enter local playtest**. Run `node --test tests/realtime-worker.mjs` while the local Worker is running to verify the release route with six sessions.

The build emits the High FPS client into `public/realtime/`. The Worker authenticates through the same CrashØut integration as the root game. Each High FPS lobby stores its state in a separate `RealtimeRoom` Durable Object. It advances the shared rules in 25 Hz steps as requests arrive and saves periodic checkpoints and gameplay transitions. Lobby access requires both the CrashØut session and the match seat grant. Returning to the same lobby code with the same account recovers the seat. Finished or inactive rooms are removed according to their retention deadline.

### Degen loadouts and combat controls

The Degen List stores each role’s skin and perk slots independently for all 13 Degens. **Save** writes that Degen’s loadout. **Equip** changes the Degen used for the selected role. Matchmaking snapshots both picks at entry. If a pick conflicts on your assigned side, choose another Degen outside HQ and rejoin. Standard skins and empty perk slots are valid defaults.

Drag the world to orbit the existing camera. Controls settings include sensitivity and mouse-button choices. Slots **1–5** quick-cast on desktop, and **F** also toggles the flashlight. On touch, tap to cast, hold for information, or drag a directional slot to aim and release. Hellbunny’s crouch abilities build stacks before release, and Hellbunny and Firestarter retain their contextual crate passives. Queenpin’s room and tunnel targets can also be selected in the contextual control. PRISMITE uses the approved role rigs and standard role controls while its authored kit is pending.

Add approved perks through the registry in `realtime/shared/loadouts.js` under the vertical-slice prototype. Each role can define passive modifiers and event-triggered modifiers independently. The runtime in `realtime/server/perks.js` installs effects from the match snapshot and tracks cooldowns, charges, stacking and duration against the match clock. No production perk definitions or progression schedule are enabled.

Run `npm run test:realtime --prefix prototypes/vertical-slice-001` for engine coverage. With the local Worker running, run `node --test tests/realtime-worker.mjs tests/realtime-phone-browser.mjs` for authenticated six-player matchmaking and desktop and touch-emulated combat.

## Play the concurrent Lockdown development build

Run `npm ci` and `npm run dev:lockdown:v3 -- --port 3011`, then open `http://127.0.0.1:3011` and create a lobby. Invite other players or use **Fill with bots** to take the remaining seats. Start after all six seats are ready. Move with MP, use AP on contextual actions, and restore power to open extraction. See the [Phase 01–05 implementation report](docs/lockdown-concurrent.md) for rules, navigation diagrams and verification commands.

The previous local playtests remain available through `npm run dev:lockdown` and `npm run dev:lockdown:v2`. Their rules and outstanding design decisions are documented in [Lockdown](docs/LOCKDOWN.md) and [Lockdown Protocol v2](docs/LOCKDOWN_V2.md).

## Preview the Lockdown HUD

Run `npm run dev:hud` and open `http://127.0.0.1:3017`. The local HUD Lab exercises role, phase, recovery, item and interaction states over the game renderer. See the [HUD specification](docs/lockdown-hud.md) for the state contract and verification commands.

## Play the legacy local build

```sh
npm ci
npm run dev -- --port 8787
```

Open `http://127.0.0.1:8787` in six independent browser profiles. Choose **Enter local playtest** in each. Create a lobby, share the code, and ready up. A host can choose **Fill with bots** to reach six seats, including when playing solo. Remove bots from the lobby before starting if you want those seats back. Bots roll, pursue evidence, vote, testify, and submit a case from their own information. Use **Suspects** to browse the gold cards and open each dossier, variant, and game piece from any screen. A private, loopback-only identity cookie lets each profile recover its own seat after signing out or reopening the game. The local identities and lobbies use separate namespaces from release matches.

Roll the movement die, then select any legal tile on the board or use the destination control. Drag the 2.5D model to pan and pinch or use the mouse wheel to zoom. The rotate buttons turn the tabletop around your current view. **You** centers on your piece and **Fit** shows the full headquarters. Room names stay upright as the camera moves. Use the casebook to review private clues, mark deductions, and read the public case. During a conference players discuss and vote. Eligible players on the Casino Floor can file a sealed theory during discussion or voting. Queued theories resolve before testimony.

## Architecture

The standalone browser app and same-origin Worker deploy together. The Worker authenticates each request and sends it to a lobby-specific Durable Object. A separate Durable Object namespace holds single-use OAuth transactions and opaque server sessions. Seat ownership is keyed to the verified CrashØut subject. The game has no dependency on the Network website's frontend or persistence schema.

- `server/lobby.js` owns shared seats, readiness and character assignment. `server/match.js` owns legacy deduction match transitions and `server/lockdown/` owns the local survival rules.
- `server/board.js` builds tile routes and per-player visibility from the room, door, wall, and spotlight configuration in `server/maps.js`.
- `server/evidence.js` constructs equivalent A/B constraints and verifies all 256 selections before the match starts.
- `server/network-oauth.js` and `server/identity.js` implement CrashØut OIDC and session management.
- `worker.js` is the same-origin API. Each room stores its match as a SQLite record. Server alarms advance deadlines, and an action checks the current phase and the player's command sequence before committing. The browser polls that player's authorized snapshot and receives movement paths only for its own active move.

The implementation retains Cloudflare Workers, per-match Durable Objects, lobby codes, the repository's assets, and the CrashØut OAuth contract from PR #1. The 31×31 board, bearer-token seat flow, legacy rules engine, and layered browser clients were replaced. Earlier board studies and scripts remain available in Git history.

## CrashØut sign-in and Cloudflare cutover

The hosted issuer is `https://qcmfnkuyinhfdxnuvneb.supabase.co/auth/v1`. Its discovery document advertises authorization-code and refresh grants, S256 PKCE, and asymmetric OIDC verification keys. The adapter uses the same confidential client flow as the existing Network integrations. Game sign-out clears the server session and leaves the central CrashØut account signed in.

The hosted project has clients for Poker and SHYST. Degen Killers Club needs its own confidential `client_secret_basic` client with the exact production callback `https://killer-among-us.afterdarklabs.workers.dev/api/auth/network/callback`. Supply its client ID, secret and callback through Worker configuration as `CRASHOUT_OIDC_CLIENT_ID`, `CRASHOUT_OIDC_CLIENT_SECRET`, and `CRASHOUT_OIDC_REDIRECT_URI`. Use platform secret storage for the secret. A real Network browser round trip requires that registration and a disposable account.

`wrangler.toml` targets the existing `killer-among-us` Worker. The v1 migration records its legacy `MatchLobby` namespace. The additive v2 migration creates separate `GameRoom` and `GameIdentity` namespaces and keeps legacy match data intact. Existing lobbies do not transfer to v0.3. Drain active legacy matches before the cutover. Cloudflare requires a direct deployment for this migration, so plan the cutover after login configuration and live sign-in verification. CI runs verification and has no deploy step. The existing Worker configuration opts into the approved hosted playtest with provisional rules using `HOSTED_PLAYTEST=true`. Hosted play uses the real CrashØut login. The loopback development identity stays local. The project version and lockfile are independent of CrashØut Network.

## Legacy investigation notes

New matches use the expanded 35×33 Headquarters. Each active doorway has at least seven walkable steps between its exterior tile and the exterior tile of any other room’s active entrance on A and B, with passages excluded. Both settings connect all 1,023 playable tiles. Existing matches retain their original 29×27 map until the next match begins.

Each player gets a personal lantern painted in board coordinates. Rooms stay faintly legible, corridors fade into shadow, and walls and active door openings shape the lantern’s soft edge. It follows the local piece along the server-approved move. Camera rotation and zoom leave the light attached to the same floor. Reduced motion keeps the light steady and skips the move and dice animations.

The Back Office and The Vault use approved GLBs and separate baked irradiance maps. Both sample the same board lighting field as the corridors. If a model cannot load or WebGL is unavailable, the existing tabletop art and legal route controls remain available. The standalone studio previews show the assets under review lighting.

The lantern brief supersedes the earlier rule that disclosed tokens within six spaces or in the same room. The six-space graph calculation is retained, but ordinary play sends only the viewer’s own position. Flood Lights expose current occupants of their floor tiles and conferences temporarily show everyone. A concealed corridor occupant cannot affect the destination list or block an otherwise legal move, because either behavior would disclose the occupied tile. Players may therefore share a corridor cell while concealed. A disclosed occupant still blocks ending a move on that corridor tile. Secret passages remain movement shortcuts.

From the Back Office, choose **West Wing** or **East Wing** to roll a separate D6 for **Flood Lights**. A 1 or 6 lights the chosen wing’s two chokepoints and announces the activation to everyone. Other rolls return private feedback. Each success replaces the previous lighting and starts a full player cycle. The board displays how many completed turns remain, including the activating turn, and conference phases do not consume any turns. Standing on a lit tile reveals your token to everyone. A move into a light zone can show a brief **PLAYER EXPOSED** alert with no player ID or coordinates. Fog of War applies again as soon as you leave the lit tiles.

The D6 and turn timer stay in use. The shortest normal corridor increases from four to seven steps, which raises the expected crossing from about 1.59 to 2.52 rolls on an unobstructed route.

- **Roster and evidence.** The Dropbox artwork supplies the 12-suspect pool, 12 gold and Killer card pairs, 12 game pieces, and 11 infographics. Highsmokezz’s dossier displays the card and piece while its infographic is pending. The procedural clue text is for validation and playtest pending the finalized narrative library.
- **Accusation follow-up.** Confirm which evidence counts toward the three-clue threshold and whether failed accusers can file again, rebuild eligibility, or recover a discarded hand. The playtest uses personal discoveries and supports the first filing and both penalties. Repeat filing after a failure remains disabled in that configuration. The carried-forward six-round cadence is in effect.
- **Presentation.** Final animation and sound, player statistics or match-history screens, and Discord launch remain outside this build pending their final specifications.

## Game-piece access

Signed-in players can copy their game-specific **Player ID** from **Settings**. Configure the owner’s ID as `PIECE_ADMIN_PLAYER_ID` on the Worker to enable **Issue a piece code** for that account. Enter a recipient’s Player ID and select the piece to generate a one-time code. Generating a fresh code for an unclaimed piece invalidates its previous code.

The recipient redeems the code in **Settings**. The piece is equipped by default for the next match. The player may switch to a standard marker in Settings. Codes are stored as hashes and can be redeemed only by the account they were issued to. Bot seats and unassigned players use standard markers. All artwork can be viewed in Suspects. The local playtest uses a separate locker and allows local test identities to issue codes for QA.

## Verification

```sh
npm test
npm run build
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
```

Start the local Worker with an isolated persistence directory for each browser QA run. The redemption test creates a permanent local entitlement. Use `KAU_BASE_URL` if the server runs on a different loopback port. It plays across six independent authenticated Chromium contexts, driving the main desktop and mobile interfaces and using those contexts' own authenticated APIs for supporting turns. Tests use actual server dice and real conference clocks, so the full match can take several minutes. Screenshots default to the untracked `artifacts/` directory. Set `KAU_ARTIFACTS` to choose another output path.
