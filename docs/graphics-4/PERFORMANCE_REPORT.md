# Graphics 4.0 performance review

The captured baseline uses Graphics 3.0 at `c3432d9`. Both captures used Linux headless Chromium 156, ANGLE SwiftShader WebGL 2, Medium, a 1152 × 648 viewport with internal 771 × 434 rendering, high character detail and local renderer fixtures. The old and new runs were made separately on the Cloud virtual machine. Each scenario requested a 6.5-second warmup and 13 seconds of sampling. The first Graphics 4.0 run preceded the final Casino floor color adjustment. No physical iPhone, Android or desktop GPU was available for these results.

| Scene | Graphics 3.0 FPS | Graphics 4.0 FPS | 4.0 p95 frame time | 4.0 mean draws | 4.0 mean triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Empty HQ view | 13.39 | 6.96 | 266.6 ms | 123 | 11,456 |
| Casino, six animated actors | 5.22 | 2.14 | 666.7 ms | 157 | 80,046 |
| BLACKØUT | 1.56 | 0.91 | 2,749.9 ms | 214 | 78,890 |
| Simultaneous abilities | 4.32 | 1.33 | 1,316.7 ms | 159 | 80,240 |
| Underbelly | 3.56 | 2.13 | 866.6 ms | 93 | 69,760 |
| LØCKDØWN | 3.66 | 0.63 | 2,000.0 ms | 162 | 80,177 |
| Headquarters traversal | 5.03 | 2.28 | 1,149.9 ms | 112 | 40,054 |

The ability surfaces were changed from transparent quads to instanced discs to reduce covered pixels and remove a per-fragment radius discard. Both the ability and non-ability workloads regressed against the older software baseline. A faster effect pass has not been established. The new actor meshes, material passes and texture residency materially increase the submitted workload. The before/after textures are estimates of resident texture memory at the final sample, rising from 25.3 to 48.6 MiB. Geometry rose from an estimated 3.3 to 4.2 MiB. Initialization rose from 385 to 558 ms for the measured fixture, separate from network transfer.

The new active-light and shadow scenarios are the slowest of the software samples. WebGL GPU timer timing was unavailable. The sample count is particularly small in LØCKDØWN and BLACKØUT. Preserve the existing projected-light path on compatibility settings. Material consolidation, a reduced mesh with a stronger screen-space budget, and physical hardware measurements are still required before adopting this fidelity as a roster-wide standard.

A separate short run toggled Studio assets on the same build and graphics settings. With Studio off versus on, Casino measured 1.2 versus 0.9 FPS, and the simultaneous-ability fixture measured 2.4 versus 1.9 FPS. These are low-sample software-rendered measurements. That toggle isolates the added art workload better than the older baseline, although it leaves the new effect shader enabled in both variants.

## Private local playtest and phone benchmark

From the repository root, build and run the isolated app:

```sh
LOCKDOWN_APP_DIST=/tmp/kau-graphics4-build npm --prefix prototypes/vertical-slice-001 run build:realtime
LOCKDOWN_APP_DIST=/tmp/kau-graphics4-build PORT=3000 npm --prefix prototypes/vertical-slice-001 run serve:realtime
```

Open `/realtime/` and start a local multiplayer lobby. Open Settings → Display → Device benchmark, or access `/realtime/benchmark.html` directly. Run the quick test for about one minute or the stability test for about five minutes. Choose each graphics preset deliberately when comparing runs. Keep the screen visible and export the JSON. The benchmark reports observed frame intervals, resolution, browser and renderer information where available, draws, triangles and estimated resources.

The benchmark is a local fixture with simulated actors. The separate six-seat HTTP test started a shared match and reconnected a real Chromium gameplay client as Killer on desktop and as Survivor in an emulated mobile viewport. It validated model selection, flashlight toggles, authoritative movement, a Killer attack, mobile render resizing and zero page scrolling during the tested joystick pointer drags. Both views were recorded. These recordings document functional gameplay under software rendering. They provide no hardware frame-rate measurement, physical-device touch test or thermal result.

The in-game benchmark completed its six-stage quick run in an emulated 390 × 664 mobile Chromium viewport and produced the portable JSON file. The Workshop multiplayer playtest completed the SW repair and verified that SW alone powered up. In the unpowered room, both Low and Ultra kept remote actors filtered. The evidence includes powered and unpowered screenshots, a repair action frame and graphics preset captures. The generator test used an accelerated repair duration for validation. The fixture benchmarks used the default gameplay rendering code.

The root suite passed 12 test files and the realtime suite passed 95 tests. The final Vite build succeeded with a large-renderer-chunk advisory. The playable build, benchmark page and Studio GLB route were verified on the development service. No server or data migration is necessary.
