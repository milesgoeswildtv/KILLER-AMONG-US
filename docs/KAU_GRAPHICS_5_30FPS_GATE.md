# Graphics 5.0 Vault 30 FPS validation

30 FPS allows 33.3 ms per frame. The device benchmark reports average FPS and 95th- and 99th-percentile frame times. A scene meets the benchmark target when average FPS is at least 29.5, p95 is at most 35 ms and p99 is at most 50 ms. These practical thresholds allow a small scheduling margin around 30 FPS while rejecting runs with frequent or long stalls.

The Vault benchmark covers NW power, BLACKØUT with a flashlight, and six moving rigs with an active flashlight. It measures the Vault only. The existing wider benchmark exercises headquarters traversal, the Underbelly, LØCKDØWN and ability effects. The benchmark waits for the expected rigs before timing the Vault scenes. It marks aborted runs or stages with missing rigs as incomplete. Quick is for screening. Stability and a real multiplayer match are the release checks on each supported hardware class.

## Controlled settings sweep

Chromium with ANGLE SwiftShader, desktop Linux, 844 × 390 viewport, DPR cap 1. These are uncapped renderer runs at fixed internal resolution. Each timed sample ran for 7 seconds plus warmup, using the same camera and actor counts at each setting. All rows use the existing optimized Vault renderer.

| Setting | Internal resolution | Powered FPS / p95 | Flashlight FPS / p95 |
| --- | --- | --- | --- |
| Low, 72% scale, shadows off | 607 × 280 | 8.65 / 200.0 ms | 11.06 / 150.0 ms |
| Low, 60% scale, shadows off | 506 × 234 | 9.84 / 166.7 ms | 14.39 / 116.6 ms |
| Low, 50% scale, shadows off | 422 × 195 | 12.48 / 116.6 ms | 20.47 / 66.7 ms |
| Medium, 72% scale, shadows off | 607 × 280 | 4.48 / 283.3 ms | 6.89 / 266.7 ms |
| Medium, 72% scale, standard shadows | 607 × 280 | 4.50 / 400.1 ms | 5.17 / 316.6 ms |

In the Low powered run at 72%, median CPU submission was 2.9 ms and the median GPU timer on the software adapter was 103.2 ms. The controlled scale change helped both workloads and neither reached the target. Medium with shadows off helped the flashlight fixture. The powered fixture has no active flashlight shadow, and its average was effectively unchanged. Low and Medium differ in material detail, render options and antialiasing, so the preset comparison measures their combined effect.

## Shipped benchmark verification

The production build and 96 Realtime tests passed. The browser completed and exported all three Low stages with the expected three, one and six rigs. In that adaptive Low SwiftShader run, the six-character workload averaged 13.86 FPS with 100 ms p95 frame time. The benchmark correctly reported that the run missed the 30 FPS target.

## Work to reach a stable 30 FPS

1. Establish the first physical-device baseline using the slowest supported phone or tablet. Run the Vault Stability benchmark in landscape, then repeat in a live six-player match with power changes, doors, repairs, flashlights, and abilities. Compare frame pacing and visibility on the same device between versions.
2. Bring down GPU cost in the Low preset. Keep fixture pools and projected flashlight visibility. Bake decorative surface response into the wall and cabinet artwork, replace small standalone ornament meshes where a texture can preserve their appearance, and test simpler shadow casters for larger objects. Profile each change at fixed resolution before changing the adaptive resolution floor.
3. Validate sustained performance across the other workloads before copying the graphics treatment through HQ. Keep the camera, interactive geometry, character disclosure and BLACKØUT line of sight in the existing game systems.

The comparison used a software renderer. Physical iPhone, Android and desktop GPU frame rates still need measurement. The Vault and its two thresholds remain the current art review area. This pass adds performance validation without changing gameplay presets.

## Run

Open `/realtime/benchmark.html?scene=vault`, select **Low**, and use **Quick** or **Stability**. Use **Download report** to retain the three scene results and per-frame intervals. The standard headquarters test is at `/realtime/benchmark.html`.
