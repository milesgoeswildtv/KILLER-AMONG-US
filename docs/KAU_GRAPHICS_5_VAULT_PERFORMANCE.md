# Graphics 5.0 Vault performance follow-up

The candidate preserves indexed meshes when batching Vault props. It limits the Vault shader to the NW power channel, skips baked light sampling at zero power, and skips direct lighting whose contribution is zero. These changes apply to the Vault rendering path. The production camera, map, actor visibility rules and game simulation are inherited from the review build.

## Matched Cloud measurements

Chromium 156, ANGLE SwiftShader, 1024 × 576 viewport and 819 × 460 fixed internal resolution. The first four comparisons used 10-second samples. The Medium powered repeat used 16-second samples and ran the optimized build first. Sample counts ranged from 13 to 45. Compare this candidate against the Graphics 5.0 review commit, `ab86235`.

| Workload | Review FPS | Candidate FPS | Median GPU timer, review → candidate |
| --- | ---: | ---: | ---: |
| Medium powered, first pass | 1.99 | 1.25 | 466.7 → 682.3 ms |
| Medium powered, reverse-order repeat | 1.07 | 1.73 | 793.7 → 482.7 ms |
| Medium BLACKØUT with flashlight | 1.03 | 1.99 | 769.0 → 410.5 ms |
| Low powered | 2.67 | 4.03 | 325.6 → 217.1 ms |
| Low BLACKØUT with flashlight | 3.42 | 4.40 | 243.6 → 188.7 ms |

The powered Medium runs disagree about the direction of the change. The observed Low gains are promising. SwiftShader frame rates and their variability cannot establish a physical device frame-rate target.

Estimated geometry buffers fell from 8.30 to 6.39 MB in the powered fixtures and from 6.24 to 4.33 MB in the flashlight fixtures. Draw and triangle counts were identical for both fixed-camera Medium benchmarks and for both corresponding Low benchmarks. The powered, flashlight and doorway Medium screenshots were pixel-identical. The other captures show small pixel differences, with average absolute RGB-channel error under 0.71 on a 0–255 scale.

## Device check

Open `/realtime/benchmark.html?scene=vault` on the review build. Select **Low** or **Medium**, run **Quick**, then choose **Download report**. The focused benchmark covers NW power with three actors and BLACKØUT with one actor and a flashlight. It records resolution, graphics preset, frame timings and render counters. The wider headquarters benchmark remains available at `/realtime/benchmark.html`. The Realtime build and all 95 Realtime tests passed. A production-build Chromium session completed both focused stages and downloaded a valid report with zero browser shader or page errors.

Validate on a physical iPhone, a representative Android device and a desktop GPU before repeating the Vault rendering costs across HQ. Compare 95th-percentile frame time with the intended budget of 33.3 ms at 30 FPS or 16.7 ms at 60 FPS. If devices miss budget, test simpler geometry for small cabinet and door details and shadow-caster proxies before reducing the visual detail of the room.

The Vault and its thresholds remain the one-room review slice. The HQ-wide art rollout is pending approval.
