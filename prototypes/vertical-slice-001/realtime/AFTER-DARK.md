# AFTER DARK

The cinematic frontend lives at `/realtime/`. The original board-game entry point at `/` remains available. AFTER DARK uses the current real-time match API and the same CrashØut NetwØrk identity, character-selection, readiness, bot, host, role, reconnect, and results workflows. It requires no database migration or Worker binding.

## Run locally

```sh
npm ci
npm run build
LOCKDOWN_APP_DIST="$PWD/public/realtime" npm --prefix prototypes/vertical-slice-001 run serve:realtime
```

Open `http://localhost:3000/realtime/`. This standalone service uses local test identities and in-memory matches. For authenticated Worker integration on loopback, run `npm run dev -- --port 8787` and open `/realtime/` on that port. The deployed Worker uses its existing CrashØut NetwØrk OIDC configuration.

## Architecture

| File | Responsibility |
| --- | --- |
| `realtime/index.html` | Permanent title element, navigation, named screen sections, sign-in and lobby form elements, game and settings shells |
| `realtime/client/after-dark/front.js` | Screen transitions, session-scoped intro, keyboard focus, settings sections, canonical roster adapter, character profiles and optional media |
| `realtime/client/after-dark/manifest.js` | Archive manifest, category weighting, character art and optional role-specific production slots |
| `realtime/client/after-dark/archive.js` | Shuffle bag, exposure weighting, next-image warmup, two-frame crossfades, fallback rendering, visibility and resource lifecycle |
| `realtime/client/after-dark/style.css` | Cinematic presentation, responsive layouts, intro, transition and environmental animation presets |
| `realtime/client/main.js` and `style.css` | Existing API integration, settings, and input plus separate menu and gameplay scheduling and on-demand Three.js |
| `realtime/client/audio.js` | Ambient home mixer, scene layers, interface cues and playback cleanup in the existing Web Audio engine |
| `realtime/server/http.js` and `vite.realtime.config.js` | Local AVIF and WebM media types and package hashing for AVIF, WebM and MP4 |
| `public/assets/after-dark/*.webp` | Thirty runtime stills derived from existing production assets |
| `realtime/production/prepare-after-dark.py` | Rebuild the stills from canonical cards and the specified runtime evidence directories |
| `realtime/tests/after-dark.test.js` and root `tests/after-dark-browser.mjs` | Manifest, shuffle and media-tier tests plus integrated Chromium navigation, media, preferences, cache and gameplay entry |
| `realtime/tests/{browser,blackout-browser}.mjs` | Updated existing browser regression entry steps for the new lobby screens |

On first entry, the wordmark moves from center into its final position in about 3.6 seconds. Skip and Escape bypass it. A valid incoming route can go straight to Join Lobby. Returning within the session skips the full intro. The header uses the existing typographic wordmark spelling and casing. A separate approved master wordmark was unavailable.

The background controller uses a weighted shuffle bag. Each registered scene can appear once per complete bag, immediate repeats are excluded across bag boundaries, and character exposure downweights already frequent characters. The initial scene is selected from the official cast. Subsequent scenes typically hold 9–14 seconds. Only the current image and next image are requested on home. A transition retains at most the incoming and outgoing frames. Video sources are muted, use inline playback and release when replaced. The archive pauses while the tab is hidden and releases on loading or gameplay. Lightweight mode turns off the live decorative layers and uses posters where available. System reduced motion and user reduced motion remove the intro and automatic scene changes.

The existing ordered game input, server authority, and gameplay HUD remain in use. The frontend retains the authenticated session and uses the same API for successful Create and Join transitions. It also preserves deep-link codes through sign-in. Settings persist with the original display and audio preferences. The Load Files section hosts the original service worker package preparation workflow. It verifies package hashes, reports status and remains restricted to production builds on secure contexts with service worker support.

Menu audio uses existing project ventilation, transformer hum, relay, distant metal and adaptive score assets. Quiet scene accents use the same cached Web Audio buffers, voice caps, settings and interruption handling as gameplay. Menu-specific sources fade and disconnect when leaving the frontend. No new audio recordings were needed.

## Cinematic inventory

| Category | Count | Sources |
| --- | ---: | --- |
| Individual characters | 12 | Artwork cropped from the repository's canonical Survivor cards, including Highsmokezz |
| Cast | 4 | Editorial contact sheets assembled from existing card portraits, three characters per sheet |
| HQ surveillance | 4 | Actual V0.4 gameplay captures from the Vault, Workshop, High Roller and Casino Floor |
| BLACKØUT | 4 | Actual runtime frames from the gate, Underbelly, flashlight gameplay and Control Room |
| Details | 6 | Crops of Samoxic, Kass, Greatlegs, Leda, John Wick and aNDu |

The shipped stills are approximately 1.7 MiB in total and use WebP. Profiles offer canonical Survivor and Killer cards and open approved composite artwork where available. Eleven composite dossiers are available. Highsmokezz has both role cards and a cinematic crop, with no additional source dossier. Draft mechanics printed on original production artwork are art references. Active gameplay remains governed by the existing runtime character data.

### Missing production assets

| Filename or pattern relative to `assets/after-dark/` | Required source and export |
| --- | --- |
| `branding/wordmark.webp` and `branding/wordmark.png` | Approved typographic master, transparent, include minimum 1920 px wide @2× raster deliverable. Supply the editable vector or layered master separately. |
| `cast-photo-01.webp` through `cast-photo-04.webp` | Four approved cast photographs or original approved cast compositions. Match canonical identities. Use 1920 × 1080 masters, plus 1080 × 1440 portrait crops if the desktop composition cannot reframe. |
| `portraits/<id>-full.webp` | Final art for each canonical ID, true full silhouette and anatomically faithful. Recommended 1440 × 1800 master, subject visible from head to footwear, generous crop margins and optional transparent WebP or PNG. |
| `profiles/<id>-survivor-idle.webm` and `profiles/<id>-killer-idle.webm` | Approved role idle performances, 4–8 seconds seamless, 24 fps, 720 px tall starting tier, no audio baked in. Include H.264 MP4 equivalents for devices that need them and standalone WebP posters. |
| `profiles/<id>-weapon.webp`, `profiles/<id>-ability-<key>.webm`, `profiles/<id>-skin-<key>.webp` | Approved equipment photographs, ability clips and cosmetic variants. 4–8 seconds for moving media, provide a poster for every clip. The exact key comes from approved content. |
| `profiles/highsmokezz-dossier.webp` | Approved composite character dossier, comparable to the other canonical dossiers. |
| `hq-<location>-loop.webm`, `blackout-<location>-loop.webm` | Optional HQ footage captured with the actual environments and no HUD. 8–12 seconds, 24 fps, 1280 × 720 reference export, WebM and H.264 MP4, with an individual still for lightweight mode. |
| `audio/archive-<scene>-accent.ogg` and `.m4a` | Optional original short, low-volume environment details. Deliver a WAV master and named runtime derivatives. Coordinate with the existing menu audio buses. |

Use AVIF or WebP for opaque stills, WebP or PNG for alpha layers. Keep typical wide stills under 180 KiB and portrait stills under 100 KiB where the source tolerates it. For video, test a 1–2 Mbps 720p encode first and preserve a static fallback. Retain the uncropped masters and record focal points separately. Archive lighting and transition accents should stay subdued.

### Register media

Place new files under `prototypes/vertical-slice-001/public/assets/after-dark/`. Add one object to `scenes` in `manifest.js`. The supported keys are `id`, `name`, `category`, `characters`, `src`, `type`, `poster`, `foreground`, `background`, `duration`, `weight`, `animation`, `transition`, `focal`, `mobile`, `effects`, `audio`, `tier` and `enabled`. Character IDs come from `public/characters.js`.

- Use `image` for WebP, AVIF or PNG, `animated` for animated WebP, `video` for an array of equivalent WebM/MP4 sources, `sprite` for a horizontal image sheet with `frames` and optional `spriteSeconds`, or `procedural` for an ambient background with no source. Layer lists can contain relative asset paths or entries with `src`.
- Animation presets include `drift`, `push`, `pull`, `handheld`, `parallax`, `breathe` and `none`. Transition presets include `cut`, `dissolve`, `dark`, `signal`, `corrupt`, `shutter`, `exposure`, `burn`, `switch`, `interrupted` and `quiet`. Effects are optional independent flags.
- Use `tier: 'high'` for heavy scenes. Supply a still `poster` for the lightweight and reduced-motion paths. `audio` picks a scene layer from the mixer. Shipped associations are `ventilation` and `electrical_hum`. Add new original cues in the shared audio controller and check the existing audio category mix.
- Add optional canonical character overrides under `profileMedia[characterId]`. An `idle` or `roles.survivor` / `roles.killer` object accepts `src`, `poster`, `type`, `label`, `backdrop` (still scene ID), and `audio`. `previews[]` entries add a selectable equipment, ability or cosmetic image or loop with `id`, `label`, and optional `role`. Add approved `bio`, `personality`, `weapon`, `role`, `abilities`, `statuses`, or `cosmetics` in the optional presentation metadata when available. Gameplay data and identities remain in their canonical sources.

## Validation

A cold, signed-out idle menu benchmark sampled three local desktop Chromium runs per build at 1440 × 900 with SwiftShader, normal motion suppressed and no user gesture. The sampled window extended 4.4 seconds after client boot. Values below are medians. Asset bytes are uncompressed body sizes reported by the Resource Timing API on the same local service, including the document and roster response.

| Menu metric | BLACKØUT baseline `a0b3d48` | AFTER DARK |
| --- | ---: | ---: |
| Requests | 11 | 6 |
| Response body bytes | 3,372,848 | approximately 197,000 |
| JavaScript body bytes | 688,685 | approximately 82,000 |
| GLB requests | 1 | 0 |
| World canvases | 1 | 0 |
| Idle world draw calls per frame | 105 | 0 |

The performance measurements describe menu startup. The gameplay renderer remains in its own approximately 627 kB minified chunk, downloaded on match loading. Vite emits a size advisory for this chunk. The complete verified package is larger because it includes the archive and original character cards. Normal menu use only fetches visible or next-up assets.

Use `npm test`, `npm --prefix prototypes/vertical-slice-001 run test:realtime`, `npm run build` and `node --test tests/after-dark-browser.mjs` with the local service running. Set `KAU_TEST_CACHE=1` to verify the full cached package and `KAU_AFTER_DARK_EVIDENCE=/path/to/evidence` to capture Desktop and mobile layouts. The repository uses no separate lint command.

Chromium mobile viewports and touch input were exercised with iPhone 13 portrait and 844 × 390 landscape layouts. Physical iOS Safari, Android Chrome, and installed PWA audio behavior require device validation. The local authenticated Worker uses an authorized loopback test sign-in. The live external CrashØut NetwØrk identity provider was not part of this test.

Verification covered 98 root tests, 39 realtime tests, two authenticated Worker integration tests, and two AFTER DARK Chromium scenarios on both services. The existing BLACKØUT browser regression covered six seats, concurrent generator actions and desktop/touch skill checks. The release build and Cloudflare dry run completed.
