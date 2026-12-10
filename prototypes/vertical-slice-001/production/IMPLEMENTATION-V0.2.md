# LØCKDØWN v0.2 implementation report

## Scope and recovery

v0.2 extends the same Three.js simulation and production directory used in v0.1. The experimental branch is `prototype/lockdown-v0.2`. Git tag `rollback/lockdown-v0.1` resolves to commit `b66b0f0`. The build has its own `/v0.2/` route. The authenticated original game and production Worker are outside this change.

## FULL TILT HQ and the Underbelly

The 65 × 61 plan keeps Vault and High Roller in the north, Afterhours, Casino Floor and Kitchen across the middle, and Workshop, Back Office and Back Room to the south. Control Room stays on the north circuit. The SW generator stays in the Workshop. The north circuit uses NW + NE for Control and B1. The remaining pairs are NW + SW for Afterhours, NE + SE for Kitchen, and SW + SE for Back Office. Extraction requires all four. The visual slice has a playable SW generator and a local preview of the emergency states. Competitive circuit enforcement stays in the original game.

The architecture plan marks vestibules, a perimeter alternative, private booths, equipment storage, service intersections, and two maintenance entrances. Reference construction covers the Workshop, the connected marble gallery and its east service return, and the B1 passage. The other eight primary areas are detailed in the blueprint and await playable construction.

| Route study | Planning units | Walk at 2.5 m/s |
| --- | ---: | ---: |
| Workshop to Back Office | 22 | 8.8 s |
| Workshop to Casino Floor | 43 | 17.2 s |
| Afterhours to Kitchen | 44 | 17.6 s |
| Workshop to High Roller | 80 | 32.0 s |
| Vault to Back Room | 81 | 32.4 s |

These values come from the axis-aligned planning raster in `render_blueprint.py`. Wall collision, room traversal and tactical delays will affect real journeys. The results keep the 65 × 61 study as the working envelope. An 81 × 81 plan remains untested.

B1 has a 3.1 m passage, low 2.28 m walls, a mechanical gate, a junction, and two functional exits. The gate prompt works from either side even when closed. A downed player can still operate the gate and floor transfers locally. Transfer positions are inside each landing, and player collision, observations, effects and sounds use the active floor.

The original Workshop geometry serves as an architectural reference. The new sector adds a service elbow, a storage recess, an upholstered seat, pressure gauges and cable runs. Antique brass is confined to trim and hardware. The corridor reuses the project's marble finish. The runtime batches static furnishings per material and culls distant architectural cells before normal Three.js frustum checks. The two baked WebP textures supply fixture bounce and contact response. The bake uses approximate irradiance and contact occlusion. The dynamic flashlight, color states and actor shadows are separate. The Blender scene places the B1 geometry 3.5 m below L0 for editing. The runtime keeps both level representations at the same local vertical origin and only renders the active floor.

## Camera and observation

The orthographic rig tracks at 30° and defaults to 1.65× the v0.1 magnification. Player velocity gives the camera a small look-ahead, and camera turns ease through quarter turns. The heading basis used by desktop and touch stays tied to the current camera angle. A body-height ray fades the front section needed to see the character.

The observation helper combines floor membership, solid-wall and closed-gate rays, local darkness range and a directional flashlight cone. World markers appear only within contextual range. Hidden actors and Workshop interaction effects are excluded from the corresponding local presentation even when the camera fades a wall. The shareable `projectFrame()` helper explicitly strips hidden actor records and can emit quantized visible light patches with no actor identity or source position. The current prototype is local. Multiplayer transport, packet-authentication and full integration into the original game's authority remain dependencies for a live hidden-information guarantee.

The projected flashlight starts at the animated lens. Mouse hold or touch drag takes temporary aim control, and the beam eases back to actor heading when released. A projected cookie, range rays, and a low-resolution shadow map limit leakage. Low uses a 256 px shadow map for the flashlight, while the upper presets also use the directional map. The volumetric cone is a small transparent mesh. MSAA is enabled at desktop startup and for touch sessions starting in Standard or High. Changing presets updates the remaining quality settings immediately.

## Sound and visual effects

The v0.1 audit covered the supplied twelve production VFX packs. v0.2 reuses the Fire, Atmosphere, and Electrical atlases, Workshop machinery, corridor air, metal and marble steps, generator sounds, and door sounds. The Underbelly adds the supplied ventilation, hum, alarm and distant-metal cues. Nearby source sounds attenuate and pan relative to camera orientation. Obstructed cues are damped, and the Underbelly has a short filtered echo. Its distant clank is an environmental cue. There is no remote-player audio transport.

Fire timing is driven by the ignition action, the lighter position and the container burn state. A short smoke tail and a generator completion pulse add feedback while floor and wall observation still gate their presentation. Green and crimson identify the Survivor and Killer advantage presentations through restrained fixture color and the phase HUD.

## Samoxic

The Blender file keeps the 32-bone armature and attachment points. The reference-informed sculpt adds a shaped hoodie opening, layered seams and chains, jacket surface variation, and facial proportion adjustments. Four locomotion clips use planted two-joint leg arcs tuned together with the fixed-step movement pace. Locomotion crossfades retain gait phase. Ignition reaches interpolate smoothly, and shorter interactions clamp at the end of their action. The complete 17-clip rig and three LOD exports remain editable. Bright runtime inspection renders show front, rear, profiles, three-quarter views, and rig pose.

The build marks the model as provisional. Approval-quality facial likeness, exact tattoo placement, skin and garment maps, footwear likeness, and final hand contact need artist work. Specific inputs are approved neutral front, profile, rear and three-quarter head reference, full-length clothing and footwear reference, and clear views of the tattoos and jewelry. The current artwork is a useful likeness and costume reference with partial coverage. A production pass also needs sculpt, retopology, texture painting and animation review against those masters. The model in the build is the refined Samoxic rig.

## Reproduction

```sh
python3 production/render_blueprint.py
python3 production/bake_indirect.py
for lod in 0 1 2; do
  blender -b --factory-startup -t 2 --python-exit-code 7 --python production/build_character.py -- "$lod"
done
node tests/export-environment.mjs
blender -b --factory-startup -t 2 --python-exit-code 7 --python production/export_environment.py
```

The environment GLB carries editable geometry and textures that glTF supports. The indirect floor maps remain separate runtime assets. See the [runtime evidence and performance report](../evidence/v0.2/README.md) for measurements and test coverage.
