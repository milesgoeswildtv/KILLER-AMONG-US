# Software WebGL performance

Chromium 156.0.8078.79 ran for 15.00 minutes on SwiftShader at a 1920 × 1080 CSS viewport with the Low preset. The run exercised rotating views, flashlight state changes, and fire previews. One actor ran through the first five minutes, followed by six local animated actors. An additional browser validation process also ran during part of the session.

| Actors | Median FPS | Observed FPS range | Median ms/frame | Draw calls | Visible triangles | Textures | Geometries |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 2.5 | 2.2–3.1 | 397 | 147–155 | 25,474–25,570 | 22–22 | 151–151 |
| 6 | 3.7 | 2.1–4.4 | 273 | 177–180 | 52,474–52,562 | 47–47 | 156–156 |

Each entry summarizes rolling frame means sampled about every 15 seconds. The summary excludes the first 90 seconds and the first 45 seconds after the actor population changed. The benchmark uses renderer-side frame timestamps. Individual-frame percentiles are omitted because an earlier interval collector could count the same frame twice. The included test script fixes that collector.

The measured drawing buffer in the stable samples was 1113 × 626 for one actor and 1113 × 626 for six. The CPU software path falls below the intended frame rates. Physical mobile devices, iOS Safari, Android Chrome, and desktop GPUs remain unverified.

Chromium reported 0 uncaught page errors. Observed JavaScript heap ranges were 11.7–12.6 MiB and 14.5–15.5 MiB. These are browser heap samples rather than GPU memory measurements. The rendering run used local clones and did not measure network behavior or device thermals.

[Recorded samples](sustained-chromium.json)
