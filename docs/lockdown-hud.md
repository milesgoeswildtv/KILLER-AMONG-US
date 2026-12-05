# LØCKDØWN HUD

The interface is integrated into concurrent Lockdown v3. It uses the existing board camera, game pieces, lighting and fog of war. Earlier rulesets continue using their existing match interface.

## Layout and controls

| Zone | Contents |
| --- | --- |
| Top center | Phase, elapsed match time, conditional identification or escape window, final-minute warning |
| Bottom left | Private character identity, portrait, current room or named hall, health, MP, AP, Killer AP where applicable, global refresh and private status effects |
| Bottom center | Passive, signature and exclusive slots, post-reveal attack information, four inventory slots, contextual actions |
| Right | Four generators, circuit accessibility, personal clues, identification status and extraction. This panel opens by default on larger viewports and collapses on compact ones. |
| Context | Nearby action with its resource cost, known blockers, emergency egress direction, and the time and cancellation control for an actual emergency release |

Native buttons, selects and dialogs support mouse, touch and keyboard. **E** invokes the displayed contextual action, **O** toggles Objectives, **1–4** open inventory slots, and **Esc** closes dialogs. The dialog preserves focus and drafts during snapshot updates. Controller navigation can build on those focusable elements. Device controller mappings remain outside this implementation.

## Visual language

Charcoal and smoked glass keep the map dominant. Brass is neutral, subdued green identifies Survivor advantage and subdued crimson identifies Killer advantage. Amber emphasizes the final minute. Each state has a text label. The public reveal uses a short banner and an optional sound in the Match menu. The HUD honors reduced-motion settings.

| Symbol | Meaning |
| --- | --- |
| ✚ | Health and healing |
| ↟ / ◆ / ♠ | Movement, general action and restricted Killer action |
| ϟ / ⊠ | Power and sealed circuits |
| ▤ / ▣ | Notes or intelligence and the identification terminal |
| ⇥ / ⌄ | Extraction and tunnel access |
| ◖ | Walkie communication |
| ◇ / ✦ / ⊕ | Passive, signature and attack slots |

Each gameplay timer comes from the Worker snapshot. The elapsed clock counts from the start and freezes on match completion. The refresh countdown uses the common resource schedule. The identification countdown stops at whichever comes first, the grace deadline or natural Lockdown. Escape time uses the authoritative Lockout deadline. The emergency release bar uses actual start and end times, with AP due on successful completion.

## Information and action permissions

- The health, resource, ability, inventory and status displays read only `me` from the player-scoped snapshot. The restricted action has no public HUD counterpart. The reveal banner reads the public Killer identity only after Lockdown.
- Both alignments use the same Back Office dialog. The Worker validates range, eligibility, the single attempt and AP cost. Success displays **Submission received**. The dialog receives the roster and the local permission to submit.
- Personal intelligence displays only known clues. Extraction progress appears near eligible escape points. The collapsible right panel shows public world state and terminal availability. The scene keeps its existing restricted camera and visibility rules.
- Inventory actions use the server-advertised permissions and costs. Tilt Juice, Health Pack, Flashlight, Lockpick, Walkie and Notepad share the slot and details patterns. Walkie and Notes open focused overlays. A silenced player loses the communication actions and their delivery payload while the effect lasts.
- Recovery labels use current eligibility. Powered Afterhours indicates revivable, an unpowered facility indicates knocked out, and permanent elimination or closed recovery indicates dead. The Down timer keeps its existing recovery deadline. The status panel uses a five-MP Down limit. Concurrent inventory capacity is four. Both limits are enforced in the match engine.
- Supported signatures expose their actual availability. Empty passive slots and unreleased abilities show their current availability. The Attack slot appears only for the revealed Killer. The skillshot, standalone revival lock or countdown, and game mechanics that apply new statuses require backend rules. The HUD supports displaying a timed reviving state when a future authoritative source provides one.

## HUD Lab and checks

Run `npm run dev:hud` and open `http://127.0.0.1:3017`. The state selector covers the two pre-Lockdown roles, both Lockdown outcomes, urgent timing, all health states, different inventories, the confidential terminal, the extraction hatch and a tunnel release. The lab uses isolated match fixtures on loopback and is outside the deployable assets directory. Its synthetic statuses and timed reviving case exercise presentation hooks. The normal game uses the authenticated Worker and authoritative match state.

```sh
npm test
npm run build
CHROMIUM_PATH=/usr/bin/chromium node --test tests/hud-preview.mjs
```

Run the v3 Worker locally before `CHROMIUM_PATH=/usr/bin/chromium node --test tests/concurrent-browser.mjs` to repeat the six-seat match and responsive picking smoke test. Use `KAU_HUD_URL` to override the lab URL and `KAU_ARTIFACTS` to select a screenshot directory.

The handoff passed all 97 automated tests and the Worker build dry run. Chromium passed the HUD state matrix and the desktop, portrait and landscape checks with the 3D board. An authenticated six-seat Worker test passed simultaneous movement, reconnects and mobile touch picking after rotation. A separate shortened-clock match passed power restoration, tunnel traversal, gate operation and extraction.
