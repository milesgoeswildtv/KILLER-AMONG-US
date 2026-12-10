# Camera and audio production handoff

The previous production projection was 1.0×. The orthographic projection now defaults to 1.50× with 30° elevation. This changes the camera bounds while preserving the character mesh, navigation, aim projection, floor separation, and server visibility. The horizontal lead scales with the projection. Foreground occlusion uses the orthographic viewing direction.

The comparison build exposes **Settings → Camera comparison** when built with `VITE_LOCKDOWN_CAMERA_LAB=1` and opened with `?dev=1`. The choices are 1.0×, 1.25×, 1.50×, 1.75×, and 2.0×. The normal build locks 1.50×. The laboratory control changes presentation only.

## A. Existing usable audio

The previous real-time client reused the vertical-slice Web Audio mixer, 21 mono 48 kHz Ogg clips, and paired AAC conversions. The prototype production handoff attributes the material to the supplied production VFX/audio packs. The repository files provide no per-clip external redistribution licenses. No third-party music has been added.

| Existing files | Measured duration | Use |
| --- | --- | --- |
| `step_marble_01`, `step_marble_02`, `step_metal_01`, `step_metal_02` | 0.28–0.35 s | Authority-backed cadence, alternating sample and rate variation |
| `container_open`, `container_search`, `item_pickup`, `heal` | 0.35–1.10 s | Search, pickup, and healing |
| `door_open`, `door_close`, `electrical_discharge`, `distant_metal_clank` | 0.65–3.00 s | Doors, effects, electrical surge, and occasional Underbelly accent |
| `fire_ignite`, `fire_combustion` | 0.65 s, 2.50 s | Ignition and localized sustained fire |
| `generator_start`, `generator_motor` | 1.80 s, 12.00 s | Online transition and individual attenuated generator idle |
| `electrical_hum`, `ventilation`, `workshop_machinery`, `corridor_air` | 10.00–12.00 s | Reusable existing machinery. The authored gallery ambience now fills the corridor role. |
| `lockdown_alarm` | 2.80 s | Retained Killer-advantage warning |

## B. Existing audio requiring refinement

The old mix used one master gain, two samples per surface, a short shared room delay, and ran its six bed nodes at once. It had basic directional panning. The real-time adapter played its generator loop only in the Workshop and mapped both power transitions to startup. There was no dedicated score or room palette. The original generator and fire samples remain effective with local gain and low-pass filtering. The existing footsteps need more recorded surface and shoe variants. The original Killer alarm could use a dedicated final arrangement. `corridor_air` remains available for future authoring and the older standalone slice.

## C. Audio generated procedurally for this build

[The reproducible synthesis source](../production/render-immersion-audio.py) creates 31 original production-study assets in Ogg Vorbis with AAC fallbacks. Each file has a controlled peak and the stems share a sample-aligned sixteen-second loop at 60 BPM, centered on D. Sources include a drone, close dissonance, industrial texture, pulse, sparse piano-like tension, Lockdown intensity, and extraction urgency. Room colors differ across the nine HQ rooms, gallery corridors, and Underbelly. The implementation separately provides concrete steps, contact and tool cues, a lighter, filtered breathing, a relay, generator repair and shutdown, a gate motor, and a distinct Survivor Lockdown warning.

The score joins the running loop clock without restarting the other stems. Musical decisions use public match progress, the open interface, and the local seat’s authorized condition. They never read remote actors or traps. Music gain smoothly ducks for important cues. A hidden-source sound arrives only through the server’s existing anonymous, position-free event projection. Machinery positioning comes from the known public locations of the four generators and the server’s generator state. The same wall, locked-room, floor, and gate geometry drives filtering. Public power events no longer play a generic startup sample independently of the machine.

## D. Dedicated external production

The remaining final recording and composition brief is in the [audio production manifest](AUDIO-ASSET-MANIFEST.csv). It lists final replacement candidates and separately identified future hooks. Runtime names in the manifest use the current `assets/audio/immersion/` folder for original cues and stems and `assets/audio/` for existing clips. Additional numbered variations, gate-latch and generator-load assets need event or variation hooks after delivery. Submit loop masters with phase-aligned starts, wrapped tails, no encoder padding in loop metadata, and no baked spatial pan. Send peak-safe versions so the independent buses retain headroom. A measured 8-second study is supplied for each space. Longer seamless, original production edits can follow after review without replacing the mixer.

## Runtime and compatibility

- Master, music, environmental ambience, machinery, spatial effects, character, interface and communication have independent settings. Headphones, speakers and reduced dynamic range adjust stereo width or compression. The output compressor and priority ducking protect peaks.
- The browser creates Web Audio on an interaction, resumes on foreground or the next interaction, and retires effects on background or match change. Below-deck ambience uses a darker room bed and one longer filtered echo. There is no microphone or voice transport.
- PCM is cached on demand. Music zero-gain stems retire after their fade. Nonplaying assets are released from the decode cache under memory pressure. The mixer ticks at the existing HUD cadence with no per-render-frame acoustic ray pass. One-shot effects use 8, 12 or 16 pooled filters and pans.
- Online machines remain individually audible under blackout because the blackout switch controls room fixtures and does not sabotage the generators. The motor level falls, powered fixture loops stop, and the score shifts. Restart and sabotage use authoritative state edges. The provisional sound does not include externally authored load recordings or physical Bluetooth validation.

## Reproduce

```sh
VITE_LOCKDOWN_CAMERA_LAB=1 npm --prefix prototypes/vertical-slice-001 run build:realtime
REALTIME_SEQUENCE=immersion REALTIME_CAPTURE=/tmp/kau-immersion node prototypes/vertical-slice-001/realtime/tests/record.mjs
```

The recording tooling creates a real six-seat match, uses the normal movement and interaction APIs, takes five runtime frames of the same scene, and records the rendering canvas with the Web Audio output directly. A capture has its own software-rendering and encoding overhead. Physical iOS, Android, installed PWA audio interruptions, speakers, and Bluetooth still need physical hardware coverage.

## Measured preview performance

The test used Chromium 156 on a five-vCPU AMD EPYC 9V74 Linux cloud instance with WebGL 2 and SwiftShader software rendering. The capture used six real match connections with one rendered browser. Comparisons kept the same Workshop position at 1024 × 576 CSS pixels and Auto reduced the framebuffer to 512 × 288. These are runtime samples from that software environment.

| Framing vs. previous build | Draw calls | Visible triangles | Reported renderer CPU | Rolling FPS sample |
| --- | ---: | ---: | ---: | ---: |
| Baseline | 145 | 10,330 | 3.65 ms | 18.4 |
| +25% | 123 | 9,412 | 3.36 ms | 20.2 |
| +50% | 106 | 9,136 | 3.20 ms | 21.3 |
| +75% | 90 | 8,758 | 3.13 ms | 21.8 |
| +100% | 88 | 8,710 | 3.17 ms | 21.7 |

The mixer averaged 1.44 ms per update over 348 samples. Decoded audio retained 9.51 MiB at the end and peaked at 11.45 MiB. The capture saw three simultaneous one-shots and ended with six active loops. Twenty-four fetches and decodes averaged 42.7 ms end to end, including local transfer. These figures cover client-side orchestration and the estimated decoded PCM, with no operating-system audio thread instrumentation. They do not include physical-device battery, latency, or sustained performance measurements.

The 37.8-second demonstration includes Workshop ignition, the full circuit coming online, transition into the Underbelly, a gate closure, and Survivor Lockdown during play. The measured stereo output was −23.8 LUFS integrated and −7.0 dBFS true peak in the encoded deliverable. The MP4 uses 24 FPS encoding independently of the measured gameplay frame rate.
