# Captures from the playable build

## Gameplay

- [Workshop and desktop HUD](01-workshop-desktop.jpg)
- [Lighter at the supply case](02-lighter.jpg)
- [Burning supply case](03-burning-container.jpg)
- [Generator repair](04-generator-repair.jpg)
- [Green emergency lighting](05-emergency-green.jpg)
- [Crimson emergency lighting](06-emergency-crimson.jpg)
- [Flashlight in blackout](07-flashlight-blackout.jpg)
- [HQ corridor traversal](08-corridor-traversal.jpg)
- [Security gate](09-security-gate.jpg)
- [Landscape mobile HUD in Chromium emulation](10-mobile-hud.jpg)

## Character review

[Front](character-front.jpg) · [Rear](character-rear.jpg) · [Left](character-left.jpg) · [Right](character-right.jpg) · [Front three-quarter](character-three_front.jpg) · [Rear three-quarter](character-three_rear.jpg) · [Neutral rigging pose](character-pose.jpg) · [Gameplay camera](01-workshop-desktop.jpg)

The following WebM clips capture the exported character playing in the running browser.

[Idle](animation/idle.webm) · [Walk](animation/walk.webm) · [Run](animation/run.webm) · [Injured walk](animation/injured_walk.webm) · [Crawl](animation/crawl.webm) · [Repair](animation/repair.webm) · [Flashlight walk](animation/flashlight_walk.webm) · [Lighter sequence](animation/sam_burn_container.webm)

The browser inspection page also plays the exported clips. After launching the prototype, open `/?dev=1&inspect=three_front&clip=` and append `idle`, `walk`, `run`, `injured_walk`, `crawl`, `repair`, `flashlight_walk`, or `sam_burn_container`. The full generator and burn effects can be played in the Workshop.

## Recorded checks

- [Browser checks and final state snapshots](browser-checks.json)
- [Graphics presets, simultaneous touch sprint, and touch cancellation](presets-touch-check.json)
- [Rig hierarchy, weights, and sampled joint ranges](character-validation.json)
- [15-minute software-rendering report](PERFORMANCE.md) and [recorded samples](sustained-chromium.json)
