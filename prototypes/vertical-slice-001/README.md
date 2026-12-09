# KILLEЯ AMØNG US · LØCKDØWN

Vertical Slice 001 is a local, real-time Three.js playtest in the FULL TILT HQ Workshop and corridor. The player character is a provisional skeletal reconstruction of Samoxic. His approved artwork appears in the HUD.

## Play

Run with Node.js 20.19 or later.

```sh
npm ci
npm run dev
```

Open `http://localhost:3000/`. For a production build, run `npm run build` followed by `npm run preview`. The app expects its own HTTP origin at the root path. The downloadable package also includes the built `dist/` folder. Serve it with `python3 -m http.server 3000 --directory dist` to play from the package without installing dependencies.

| Input | Action |
| --- | --- |
| WASD or arrow keys | Camera-relative movement |
| Shift | Sprint |
| E | Use the nearby target or interrupt an active action |
| F | Toggle the hand-mounted flashlight |
| Q | Ignite an eligible supply case |
| 1–4 | Select an inventory slot or use a Health Pack while injured |
| Z / C | Rotate the camera by one quarter turn |
| Esc | Settings |
| F3 | Development diagnostics |

The first target is the supply case near spawn. Search it to collect a Health Pack, then try Q within reach. Follow the workshop floor markings north to the SW generator. Move or press E during repair to interrupt it. Use the power switch beside the east doorway to cycle normal, green, crimson, and blackout. The doorway connects to the HQ corridor and the operable security gate.

On a touch device, hold and drag the left joystick and use the right-side controls. Landscape gives the most room. Settings include joystick side, dead zone, graphics preset, and an option to force the touch layout. `?touch=1` also previews the touch layout.

## Review the build

- [Production audit and technical notes](production/TECHNICAL.md)
- [Runtime screenshots and character inspection](evidence/README.md)
- [Editable Samoxic Blender file](production/samoxic-provisional.blend)
- [Editable Workshop and corridor Blender file](production/workshop-corridor.blend)
- [Runtime collision and interaction coordinates](production/navigation.json)

Append `?dev=1` to expose diagnostics in a preview build. On touch screens, open Development Diagnostics from Settings or add `&diagnostics=1` to the URL. Use `?dev=1&inspect=three_front&clip=run` for a looping character inspection. See the evidence index for all views and clips.

## Reproduce checks

```sh
npm test
npm run test:browser
node tests/browser.mjs --sustained
```

Run the server before the browser commands. Set `CHROMIUM` to a Chromium executable and `SLICE_URL` to the server root if needed. The sustained test defaults to 900 seconds. `DURATION` and `BENCH_PRESET` override its length and preset. Set `NATIVE_GRAPHICS=1` to use Chromium’s default graphics path instead of forcing software WebGL.
