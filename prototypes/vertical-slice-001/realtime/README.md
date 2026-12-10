# KILLEЯ AMØNG US · LØCKDØWN

FULL TILT HQ v0.3–v0.4 is an isolated six-seat development build. It uses the existing browser engine, HUD direction, provisional humanoid assets, and roster. The original game backend and production account data are outside this build.

## Run the packaged build

Use Node.js 22 or later. From the extracted archive root, run:

```sh
node prototypes/vertical-slice-001/realtime/server/http.js
```

Open http://localhost:3000/realtime/. For a six-player LAN playtest, all players must open the host computer's LAN address on port 3000. The same private lobby code connects the six sessions. Each player needs a separate browser session or device and a unique character selection. The host starts after all six are ready. The Cloud preview uses owner-only access. For a remote group, host the Node service reachable by all six players.

The regular server uses the full match timing. Set `LOCKDOWN_FAST=1` for a separate accelerated development session. `PORT` overrides the listener. The server is completely in-memory, so restart the service only between playtests.

## Rebuild from source

```sh
cd prototypes/vertical-slice-001
npm ci
npm run build:realtime
npm run test:realtime
npm run serve:realtime
```

`npm test` covers the preserved v0.2 simulation. With Chromium available, launch a fast server on port 3001 and run `node realtime/tests/browser.mjs`. Its default report location is `/tmp/lockdown-v04-browser`. Set `REALTIME_URL`, `REALTIME_EVIDENCE`, or `CHROMIUM` to use another installation. `node realtime/tests/record.mjs` starts its own ephemeral playtest and records actual Chromium frames.

## Play

- **Desktop** uses WASD or arrows, Shift to sprint, E to interact, F for the flashlight, Q for the signature ability, R for the Killer toolkit, V for a revealed Killer's directional strike, 1–4 to select inventory, Z/C to rotate, Tab for intelligence, and Esc for settings. Right-drag the world to aim.
- **Touch** uses the lower-left analog stick and right-side controls. Aim by facing the target or holding and dragging the gameplay area. Intel opens objectives and clues. Gear opens alternate interactions, item use, item transfer, and eligible communication. The revealed Killer gets a separate strike control.
- **Everyone** can repair and search. Survivors must power all generators and open Escape A, with an optional identification route to Escape B. The Killer places fictional game traps during the concealed phase and can commit a narrow directional attack against injured Survivors after Lockdown.
- The display exposes only the state authorized for the current seat. A dead or escaped player waits for the result. Reconnection uses a session token in the same tab. Refresh retains the token.

[Development report](DEVELOPMENT.md)
