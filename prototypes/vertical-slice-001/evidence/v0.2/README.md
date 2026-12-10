# LØCKDØWN v0.2 runtime evidence

## Gameplay

The [52-second gameplay trailer](gameplay-trailer.mp4) comes from a recorded Chromium playthrough with the real HUD and in-game audio. It includes container ignition, generator repair, green and crimson power states, a blackout with aimed flashlight, Workshop-to-corridor traversal, and the B1 gate and exit.

| Capture | Runtime state |
| --- | --- |
| [Workshop](workshop.jpg) and [Standard preset](workshop-standard.jpg) | 1.65× camera and reference Workshop |
| [Ignition](ignition.jpg) and [generator](generator.jpg) | Interaction effects and feedback |
| [Flashlight in blackout](blackout.jpg) | Pointer-directed beam from the prop |
| [Corridor](corridor.jpg) and [east return](service-return.jpg) | Same-floor traversal and hatch arrival |
| [Underbelly](underbelly.jpg) and [junction](underbelly-junction.jpg) | B1-only geometry and flashlight |
| [Landscape touch HUD](mobile-landscape.jpg) | Emulated Chromium touch viewport |

## Character validation

[Front](character-front.jpg) · [Rear](character-rear.jpg) · [Left profile](character-left.jpg) · [Right profile](character-right.jpg) · [Front three-quarter](character-three_front.jpg) · [Rear three-quarter](character-three_rear.jpg) · [Neutral rig pose](character-pose.jpg)

The rig check verified 32 joints, 17 clips, five mesh materials and normalized skin weights. The LOD meshes contain 15,546, 8,416 and 5,970 triangles respectively. The Blender file and footage show a reference-informed provisional model. Faithful identity approval and final hand/floor contact remain open. [Rig check data](../character-validation.json)

## Measured performance

Chromium rendered the Low preset on SwiftShader CPU WebGL. Each run captured about 18 seconds of animation-frame timestamps after warm-up. The camera stayed in the Workshop. All six models were visible during the six-actor samples.

| Viewport | Visible actors | Average FPS | 95th-percentile frame time | Drawing buffer | Triangles / draw calls at sample end |
| --- | ---: | ---: | ---: | --- | --- |
| Desktop 960 × 540 | 1 | 10.89 | 150 ms | 556 × 313 | 25,108 / 117 |
| Desktop 960 × 540 | 6 | 6.78 | 267 ms | 556 × 313 | 54,968 / 147 |
| Touch emulation 844 × 390 | 1 | 19.02 | 83 ms | 489 × 226 | 26,196 / 127 |
| Touch emulation 844 × 390 | 6 | 16.49 | 100 ms | 489 × 226 | 56,056 / 157 |

The two viewport sizes use different pixel budgets. These short software-rendered samples fall below the intended frame rates. Sustained hardware performance, iOS Safari and physical mobile touch remain unverified. The trailer uses a 30 fps delivery encode independent of the runtime measurement. [Timing and renderer samples](performance.json)

The simulation suite passed eight tests. Browser playback exercised both floor transfers, gate use, generator repair, ignition, lighting cycles, camera rotation, and mouse aim. A separate emulated touch check verified multitouch sprint, touch cancellation, and all graphics presets. Both editable Blender files reopened successfully. [Touch and graphics checks](presets-touch-check.json)
