# Degen Killers Club · LØCKDØWN v0.2

A playable visual prototype of the Workshop, the FULL TILT HQ service gallery, and the Underbelly. The expanded 65 × 61 HQ drawings cover all nine planned areas. The three reference environments are the playable implementation.

## Launch

```sh
npm ci
npm run dev
```

Open `http://localhost:3000/v0.2/`. Use `npm run build` and `npm run preview` for the production build. The portable download also includes a static build. Serve its `dist/` directory with `python3 -m http.server 3000 --directory dist` and use the same `/v0.2/` URL.

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | WASD or arrows | Analog joystick |
| Sprint | Hold Shift | Hold the up-arrow button |
| Use / interrupt | E | Context button |
| Flashlight | F | Flashlight button |
| Aim | Hold right mouse button and point | Drag on open world space, or move to aim by heading |
| Ignite supply case | Q | Firestarter button |
| Inventory | 1–4 | Tap a slot |
| Rotate | Z / C | Rotate buttons |

Settings expose WASD / ZQSD, camera magnification, graphics presets, touch layout and joystick dead zone. The ZQSD setting uses **A / C** for rotation and **X** for Firestarter. Add `?dev=1` and use F3 or Settings to open diagnostics.

Repair the SW generator and try the Workshop's power switch. Use the east doorway and open the HQ security gate. A hatch beyond it leads down to the Underbelly. Open the mechanical gate, follow the east fork, and use the second hatch to return through the service gallery.

## Deliverables

- [Production implementation report](production/IMPLEMENTATION-V0.2.md)
- [HQ architectural plan (PDF)](production/hq-blueprint-v0.2.pdf) and [editable layout data](production/hq-blueprint.json)
- [v0.2 runtime evidence and performance](evidence/v0.2/README.md)
- [Editable Samoxic refinement](production/samoxic-provisional.blend)
- [Editable L0 and B1 reference environment](production/workshop-corridor.blend)

The recoverable v0.1 baseline is Git tag `rollback/lockdown-v0.1`.

## Checks

```sh
npm test
node tests/record-v02.mjs
node tests/presets-and-touch.mjs
node tests/inspect-rig.mjs
node tests/validate-looks-v02.mjs
node tests/measure-v02.mjs
```

Start the preview before running browser checks. The measuring script runs Chromium software WebGL by default. Set `NATIVE_GRAPHICS=1` to use Chromium’s default graphics path and `SAMPLE_SECONDS` to choose the sample duration.
