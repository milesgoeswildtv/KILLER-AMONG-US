# BLACKØUT — Graphics 2.0

The playable reference area covers the Workshop, its east service entrance and the adjacent gallery connection on L0. The 30-degree orthographic camera, room boundaries, movement grid, collision shapes, door permissions, objectives and character identities come from the existing game. The reference uses the current WebGL match client, including its authoritative server view. The comparison baseline is the production build at ff3a57c.

## Audit

| System | Finding |
| --- | --- |
| Rendering | The deployed realtime module pins Three.js 0.180.0, uses WebGL 2 with forward lighting and ACES filmic tone mapping, and loads on match entry. The repo also contains a separate WebGPU benchmark path and a legacy board renderer. Neither is required for this build. |
| Architecture | Floor and room region partitioning, frustum selection, instanced materials and foreground cutaways already exist. These accommodate more detailed environment art without replacing the game engine. A close, fixed orthographic view favors readable silhouettes, wall details and highly legible material contrast. |
| Source art | Inspected the Workshop Blender 4.3.2 scene and GLB. The smaller scene contains 338 mesh objects, 10 lights and 20 packed images. The exported GLB has 27,680 triangles and 294 material slots. The realtime headquarters occupies a larger coordinate system and uses its own canonical plan and renderer. |
| Materials | The baseline reused one marble texture for floors and walls, with Phong parameters and solid-color box props. The visual gap was primarily material authoring, object construction and lighting variation. |
| Lighting | The old offline production irradiance maps refer to a smaller environment. The baseline realtime shader adds uniform quadrant fill after power restoration. The reference uses a world-space irradiance and contact bake aligned with canonical footprints, plus a power-gated practical light confined to the room. |
| Visibility | The server supplies authorized actors, events, loot and item markers. Client wall fading applies to the image. The spotlight depth pass still runs in BLACKØUT at every preset. The surface bounce and haze use canonical ray queries and floor identifiers. |
| Characters | The current GLB has 5 materials, 17 clips and a skinned rig. Runtime LOD2 has 5,970 triangles and is 744,560 bytes. LOD1 is 8,416 triangles and the source hero is 15,546. Final face, clothing and accessory art remains a roster production dependency. |
| Effects | Existing generator feedback uses shared animated flipbooks and authoritative action events. Graphics 2.0 adds a generator rotor, powered dust motes, flashlight optics and occluded atmospheric haze. |
| Post | The baseline uses engine tone mapping and UI vignetting. Ultra adds one optional half-float resolve for grading, a restrained highlight spread and a vignette. Unsupported WebGL configurations keep the ordinary forward path. |
| Limits | Forward PBR, spot shadow visibility, overdraw from the camera cutaway, render resolution and material variants drive frame cost. There is no physical desktop or phone GPU exposed in this workspace. |

## Reference implementation

- Source geometry uses metric dimensions and the existing prop and generator coordinates. It adds beveled work surfaces, enamel cabinets, rollaway drawers, fasteners, tools, conduit, steel ducts, plates, service markings, drain grates and detailed supply cases. The SW generator uses a revised enclosure and moving impeller.
- Wall art is grouped by material per wall section and follows the existing foreground cutaway. Floor slabs and repeated fixtures use the realtime region partition and instancing. Surfaces use PBR material families instead of a full-scene model load.
- The asset generator produces cement, steel, tangent normal and roughness maps, a decal atlas, a linear irradiance/contact bake, a flashlight gobo and a small reflection environment. The diffuse bake models local fixture pools and furniture contact occlusion analytically. It does not simulate multi-bounce transport.
- The spotlight originates at the character equipment socket. BLACKØUT retains the same authoritative cone angle, range and shadow requirement. High and Ultra add a short clipped haze volume. An occlusion-aware surface term fills the near beam only on reference materials. It uses 17 sampled azimuths, a conservative minimum between adjacent samples and per-floor canonical line checks. Decorative light receives no hidden player data.
- The renderer shows a faint local-character fill so the player can locate their own avatar in darkness. Remote models still enter the scene only through the server’s filtered actor list.
- The generator rotor runs during local repair and when SW is online. The original repair animations, electrical events, interaction progress and skill checks remain in use. Quadrant-dependent environment lights follow authoritative power state.
- High-resolution Workshop surfaces load on demand when High or Ultra is selected. All existing compressed asset and PWA package preparation behavior remains supported. The new authored maps use WebP for transfer, with smaller cement and normal maps for Low and Medium.

| Preset | Display and lighting |
| --- | --- |
| Low | 0.72 scale, adaptive to 0.50, 1× device pixel ratio ceiling, 30 FPS cap, reduced texture tier, reduced decoration, 256 px mandatory BLACKØUT shadow map |
| Medium | 0.90 scale, 1× ceiling, display-refresh pacing, smaller normal and base maps, 512 px flashlight shadow |
| High | Native scale, 1.25× ceiling, full PBR surface maps and reflection rig, lightweight clipped flashlight haze |
| Ultra | Native scale, up to 2× device pixel ratio, higher material precision, full haze and particles, 1024 px flashlight shadow, optional half-float grade |
| Auto | Starts at 0.86 scale with medium scene features and adjusts render resolution from frame timing |
| Custom | Independent controls for resolution, refresh cap, shadows, reflections, particles, textures, Workshop surfaces, haze and grading |

Legacy Compatibility, Performance, Balanced and Standard selections migrate to current preset names. A graphics setting changes rendering only. Collisions, mechanics and available match information remain server-controlled.

## Assets and reproduction

Runtime art lives in `prototypes/vertical-slice-001/public/assets/graphics2/`. Art and treatments are authored for the game. The existing audio, character rig and geometry remain in use. `production/build-workshop-surfaces.py` regenerates the WebP textures using Python, Pillow, NumPy and DejaVu fonts. The authorable procedural environment geometry is in `client/workshop.js`. Shader integrations are in `client/blackout-light.js` and `client/grade.js`.

From the repository root, build and run an isolated game.

```sh
npm ci
npm run build
LOCKDOWN_APP_DIST="$PWD/public/realtime" npm --prefix prototypes/vertical-slice-001 run serve:realtime
```

Open `http://localhost:3000/realtime/`, create a lobby, choose a character, fill the empty seats with bots and start. The Workshop is in the southwest. Restore Generator SW to see its powered lighting. Choose the desired graphics tier under Settings.

The capture harness creates six seats on the real standalone server and uses valid movement inputs to walk a Survivor into the Workshop and corridor. It uses an eight-second repair duration for the capture session. GPU features and visibility are evaluated from normal game state. With the baseline passed, one build substitution intercepts only static asset fetches. Both builds use the same live match server and player, location and camera.

```sh
GRAPHICS_BUILD=/path/to/current/realtime-dist \
GRAPHICS_BASELINE=/path/to/baseline/realtime-dist \
GRAPHICS_EVIDENCE=/path/to/evidence \
node prototypes/vertical-slice-001/realtime/performance/workshop-playtest.mjs
```

## Performance

Chromium 156 used ANGLE Vulkan on SwiftShader with five virtual AMD EPYC 9V74 CPU cores. The desktop viewport was 1280 × 720 at 1×. The touch viewport was 844 × 390 at an emulated 2× device pixel ratio. Each warmed sample ran for approximately 7.6 seconds. The desktop flashlight rows use the same live seat and Workshop position. The touch row uses the powered corridor.

| Scenario | Render size | Rendered frames | Mean FPS | Mean / p95 frame ms | Reported draws / triangles | GPU texture objects | Estimated material texture MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline · Ultra flashlight | 1280 × 720 | 37 | 4.8 | 208.7 / 266.7 | 111 / 9,092 | 8 | 19.2 |
| Low · Flashlight | 640 × 360 | 53 | 6.9 | 145.6 / 353.8 | 158 / 13,400 | 19 | 9.1 |
| Medium · Flashlight | 1152 × 648 | 16 | 2.0 | 489.6 / 1093.4 | 166 / 15,020 | 20 | 22.2 |
| High · Flashlight | 1280 × 720 | 10 | 1.2 | 806.4 / 888.7 | 167 / 15,040 | 20 | 30.4 |
| Ultra · Flashlight | 1280 × 720 | 10 | 1.3 | 785.6 / 895.9 | 181 / 19,002 | 21 | 21.0 |
| Ultra · Powered | 1280 × 720 | 12 | 1.5 | 649.7 / 747.0 | 168 / 15,202 | 22 | 21.0 |
| Low · Powered, touch viewport | 422 × 195 | 128 | 16.4 | 61.0 / 110.5 | 138 / 11,886 | 10 | 9.1 |

- Cold navigation to the first rendered match frame took 2.0 seconds for the baseline, 4.7 seconds for Graphics 2.0 on desktop, and 2.2 seconds in the touch viewport. These are single local runs.
- The most recent timer query during the desktop flashlight samples reported 138 ms for the baseline and 125 ms, 412 ms, 733 ms and 712 ms for Low through Ultra in the software graphics queue. The timed draws include shader work in the software adapter. High and Ultra each yielded ten samples, so tail values are indicative.
- Ultra's 1280 × 720 resolve reserved an estimated 10.5 MiB of color and depth storage. The Workshop's uniform-bound 512 × 384 irradiance bake adds approximately 1.0 MiB including RGBA8 mips. It is outside the material-map estimate. Test output includes raw performance diagnostics, scene-region budgets, geometry buffer estimates and render settings.
- The ten new runtime graphics assets total 334,674 bytes on disk. The mobile source textures and shared low-tier art account for about 88 KiB before later high-tier loads. The packaged renderer is approximately 637 KiB minified before compression and remains deferred until match loading.
- The Low preset scaled down to 640 × 360 in the desktop flashlight run. Its frame rate reflects the smaller buffer. High and Ultra at 1280 × 720 demonstrate how much more the new surfaces and optical effects cost on SwiftShader. Render counters are final sampled frames. Ultra can include the resolve and an updated shadow pass.
- The software environment did not reach the 30/60 FPS performance targets. Physical mobile, hardware-accelerated desktop and installed PWA measurements are still needed to set launch budgets.


Framebuffer and texture bytes are documented estimates, not hardware VRAM counters. Texture estimates include the renderer's resident maps and mip chains and do not include driver caches or all internal PMREM targets. Short cold startup is separated from warmed frame sampling. The software renderer cannot establish physical-device frame targets or thermal behavior.

## Rollout strategy

1. Lock the Workshop composition and materials in a review with the real gameplay camera. Record the same powered, unpowered and directional flashlight shots for each room.
2. Show a patterned flooring, painted metal, wood and corridor trim kit first. Share atlases and material families by floor. Keep doorway trims, walls and collision footprints independently auditable.
3. Author each remaining room as a visual pack keyed to canonical region IDs, with explicit room material budgets. Share UVs for local power bakes, fuse static opaque trim and use only local authored emitters. Validate silhouettes at 30 degrees and after quarter-turns.
4. Measure capable desktop GPUs and physical iPhone and Android hardware before setting performance gates. A stable 60 FPS needs a 16.7 ms total frame budget and a stable 30 FPS needs 33.3 ms. Compare resident memory, GPU zone timings and sustained thermal behavior in live matches.
5. Profile shadow masks, high-tier texture transcodes, Program compilation and handheld rendering. Evaluate larger map art in small packs before upgrading the whole headquarters.

## Remaining production requirements

- Approved final head, wardrobe, attachments, UVs and material sets for the roster. The existing shared body remains a gameplay stand-in.
- Production-quality scan sources or commissioned texture sets for each HQ material family, a validated second-UV pipeline and preferred physically traced static lightmaps for future rooms. The reference maps and furniture do not depend on those assets.
- Hardware testing for iOS Safari, Android Chrome, installed PWA startup and sustained desktop GPU load. Reflections use an environment rig with material roughness. Real-time screen-space reflections, physically traced volumetrics and global illumination remain separate evaluations.

## Verification

The production build and Cloudflare dry run completed. All 98 root tests and 39 realtime tests passed. The BLACKØUT Chromium regression used six seats and verified shared reveal, desktop and touch skill checks, and a single overload after concurrent cancellations. The Workshop scenario used real match inputs, reached the corridor, completed Generator SW, verified only the southwest quadrant was powered, and confirmed dark actors remained filtered on both Low and Ultra.
