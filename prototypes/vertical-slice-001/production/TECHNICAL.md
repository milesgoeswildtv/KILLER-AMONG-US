# Vertical Slice 001 production notes

## Baseline audit

The original game is `milesgoeswildtv/KILLER-AMONG-US`. The slice targets main commit `bf4c952527a1ae59cdd7f7a0419589372eec1f14`. The Dropbox environment handoff cites prior architectural commit `7180de0762d413b274147b117dbc5e67ddab7e38`. The experimental branch keeps the slice in `prototypes/vertical-slice-001/` with its own dependencies and preview entry point. [Original game](https://github.com/milesgoeswildtv/KILLER-AMONG-US)

| Area | Existing production system | Slice use |
| --- | --- | --- |
| Rendering | `client/headquarters-scene.js`, `client/room-scene.js`, and `public/board-scene.js` use Three.js, GLBs, irradiance assets, instanced circulation, and a fallback board view | Independent WebGL 2 scene and game camera on Three.js |
| Blender | `scripts/art/export-authored-room.py` and `pack-environment.py` use room geometry JSON, UV0 atlases, irradiance maps, and authored Blender sources | Editable generated Blender sources for this slice and GLB exports. The original nine-room Blender source archive and `workshop.blend` were not present in the repository or found by exact Dropbox search |
| Workshop and corridor | `public/tabletop/environment/workshop.glb`, `public/tabletop/headquarters/workshop-lod0.glb`, `workshop-lod1.glb`, and source irradiance assets. Room models are contiguous batches in a 6 × 5 U footprint with a maximum wall height of 0.869 U | New human-scale walls, doors and collision follow the footprint proportions and east opening. The original single-batch walls lacked independent occlusion sections and were sized for the board view. The corridor reuses `public/tabletop/marble.webp` from the original game |
| Navigation and visibility | `server/maps.js`, `server/lockdown/concurrent/geometry.js`, and `public/board-architecture.js` use tile adjacency, circuit apertures, and floor masks. Match projections gate hidden information | Separate fixed-step continuous collision and local wall line-of-sight. No visible navigation grid. Workshop power remains assigned to SW |
| Camera and lighting | `public/board-camera.js` uses an orthographic 30° view with 90° turns. `public/board-lighting.js` applies emergency light and visibility. Room scenes use irradiance maps | Fixed 30° elevation, 90° eased yaw, local tracking, per-wall fading, normal/green/crimson/blackout, and a hand-attached flashlight |
| Character and animation | `public/characters/sam/` includes art, cards and token images. Dropbox holds `SAM GRAPHIC.PNG` and `SAMOXIC_SURVIVOR_CARD.png`. VFX packs 08–10 include a technical reference rig, animations and the signature timeline | Approved Survivor art crop for portrait. Reference-informed 3D reconstruction. Bone names inherited where possible. New A-pose bind and mannequin-to-hero adaptations require retargeting |
| VFX and audio | `public/fx/library` includes production packs 01–12 and a lab harness | Used approved fire, smoke, spark atlases and production audio. AAC copies cover browsers that cannot decode the source Ogg clips. The new lighter cue and floor-light pools are generated in the slice |
| HUD and controls | `public/lockdown-hud.js`, `lockdown-hud.css`, and the concurrent HUD use dedicated inventory, identity, power, and context regions. Board input supports keyboard actions, mouse, and touch picking | Kept layout hierarchy and established visual language. Added WASD and a touch joystick with a shared input object |
| Multiplayer and deploy | `worker.js` and `wrangler.toml` use Cloudflare Workers, Durable Object state, browser player snapshots, authenticated lobbies and versioned Lockdown rules | Isolated local simulation and Cloud HTTP preview. No game lobby, Worker, default rules or hosted route changes |

The Dropbox handoff consists of the three `FULL_TILT_HQ_HANDOFF_PART_*_OF_3.zip` archives, `ROOM RENDERS 2.zip`, and `BASE FLOOR.zip`. The VFX audit covered 01 Fire, 02 Atmosphere, 03 Electrical, 04 Destruction, 05 Lighting, 06 Status, 07 Objects, 08 Rigs, 09 Animations, 10 Signature, 11 Audio and 12 Gameplay. Pack 09 supplied idle/walk, turn, repair and search references. It does not supply the final Samoxic mesh, sprint or Down locomotion. Pack 10 includes a mannequin-targeted `sam_burn_container` and timing guidance. Slice timings are provisional and leave the existing game economy intact.

## Character and rig

The model is a genuinely three-dimensional, editable mesh with overlapping rings, deform weights, a head, individual fingers, clothes, sunglasses, cap, hair volume, chain and accessories. It uses the Survivor variant for pose and costume references. A generator script builds and weights the mesh in Blender, creates an A-pose armature and exports independently named actions. Vertex colors and UVs are editable. Runtime materials use five classes for fabric, leather, skin, metal and lenses.

| Export | Triangles | Deployment |
| --- | ---: | --- |
| `samoxic.glb` | 14,370 | Standard/High startup and bright inspection |
| `samoxic-lod1.glb` | 7,858 | Low startup |
| `samoxic-lod2.glb` | 5,398 | Lazy-loaded local stress-test actors |

LOD2 exceeds the target of 1,500–3,000 triangles. GLB uses uncompressed skin and animation buffers. The character has UVs and a vertex-color palette. Painted skin, tattoo, fabric, and accessory textures are still production tasks.

The hierarchy uses `root → hips → spine → chest → neck → head`. Two clavicle branches carry upper arm, forearm, hand and grouped finger joints. Each hip branch carries thigh, shin, foot and toe. Suffix `_L` or `_R` follows the anatomical side. Blender exports meters, +Y up and +Z forward in glTF. The `equipment_L`, `equipment_R`, `flashlight_mount`, `lighter_mount`, `inventory`, `fx_ground`, `fx_chest`, and `fx_head` children provide application attachments. The older pack 08 names can be mapped directly where shared. Rest-frame rotations differ and must be converted before reusing existing clip data.

The seventeen lowercase snake-case clips are `idle`, `walk`, `run`, `start`, `stop`, `turn`, `injured_idle`, `injured_walk`, `crawl`, `search`, `switch`, `repair`, `pickup`, `heal`, `flashlight_hold`, `flashlight_walk`, and `sam_burn_container`. `turn` is an upper-body transition with controller-driven yaw. `pickup` exists in the library and the crate's item transfer currently occurs at the end of the search. Retrieve, strike, reach and return are beats within the signature clip. Motion uses pose crossfades and speed-scaled in-place gait.

### Likeness and deformation review

The images in the evidence folder show the reconstruction in neutral lighting from all requested sides. The approved survivor reference shows a textured asymmetric leather jacket, detailed metalwork, a loose hoodie and distressed trousers. The provisional model carries the cap, sunglasses, dark silhouette, red hair accent, pendant and sleeve motif. The face is generalized and the jaw, nose and hairline require a sculpt against the likeness reference. The hair is simplified. Sleeve lettering, several patches, tattoos and layered chains are absent or reduced. The boots and rear details are provisional interpretations where the card provides limited coverage. Stylized garment volumes, individual hand articulation, finger grip, foot lock, and the knee and shoulder corrections need further manual work. The skeleton and exported rig can support this pass. A sampled clip audit verified normalized skin weights and the 32 named joints. Hands and feet still need contact-locked animation cleanup.

Use the original art before approving likeness. The canonical card remains a depiction reference with limited coverage for the rear, footwear and tattoos. A human artist with additional approved likeness views should finalize the face, garment tailoring, retopology, UV material bake and animation cleanup. The visual acceptance gate remains open. [Samoxic graphic master](https://www.dropbox.com/preview/CRASH%C3%98UT%20STUDI%C3%98/03%20%E2%80%94%20KILLE%D0%AF%20AM%C3%98NG%20US/Character%20Library/Suspect%20Graphics/SAM%20GRAPHIC.PNG)

## Runtime

- `src/input.js` samples keyboard and analog touch into the same normalized movement vector. Pointer capture keeps joystick and sprint identities independent. Release, cancellation, visibility changes, and blur clear held state. Touch buttons dispatch case-specific actions independently of the movement pointer. The settings menu exposes joystick placement and dead zone.
- `src/simulation.js` holds serializable state, validates interactions against local range and wall line-of-sight, and advances at 60 Hz. Walk is 2.5 m/s and sprint 4 m/s. Injury and Down multiply the speed by 0.75 and 0.25. Movement circles are conservatively checked against structural and furnishing bounds, with axis sliding.
- The camera is orthographic so scale stays stable through turns and across the room. Azimuth eases to exact quarter turns while forward input projects into the current camera axes. There is no gameplay zoom. Camera rays fade foreground sections and retain the absolute collision and targeting boundaries. Local simulated characters use same-room line-of-sight. Future online clients must receive only server-authorized data.
- An interaction can move Samoxic within reach to its marker at walking speed. The controller holds the player during the clip and cancels on movement intent or E. A single state machine owns repair, loot, the generator response, the emergency switch, gate, injury recovery, and the fire lifecycle. Debug health states and provisional loot and timing exist for this isolated scenario.
- The generator has a progress prompt, repair pose, timed sparks, motor audio, and powered indicator. The case can open and yield a Health Pack. The signature attaches a lighter to the hand, then transitions the case through fire, smoke and char. The flashlight follows heading from the hand mount. Standard/High use a shadowed spotlight, while Low limits the light by the center ray and can show small edge leakage at oblique walls.
- Timed animations are downstream of authoritative positions and interactions. A future transport can send sequenced input samples and validated interaction commands, run the same fixed-step model server-side, reconcile snapshots, and interpolate remote samples in presentation. This slice has no prediction, reconciliation, replication, or live matchmaking implementation.

## Environment and rendering

The runtime environment source lives in `src/environment.js`. Static geometry is consolidated by material in each architectural group. Door frames, props and light fixtures use metric dimensions. Room and object light pools and contact marks are static surface approximations. Standard and High use environment reflections and a limited directional shadow map. Shadows and fixture intensity change with the emergency state. The standalone environment GLB and Blender scene record the prototype geometry and materials for inspection and editing. Collision proxies are in a hidden Blender collection and `navigation.json`. The editable Blender export is a snapshot of the runtime stage, with dynamic controls still defined in JavaScript.

| Preset | Shading and resolution | Effects |
| --- | --- | --- |
| Low | Lightweight Phong materials, capped DPR 1, projected contact shading, initial LOD1 hero | Reduced sprites and embers, distance-limited spotlight |
| Standard | PBR materials, reflection intensity 0.47, capped DPR 1.35, 1024 directional-shadow map | Balanced effect count and shadowed flashlight |
| High | PBR materials, reflection intensity 0.66, capped DPR 1.75, 1536 directional-shadow map | Expanded effect count and shadowed flashlight |

Frame-time feedback lowers render resolution within each preset. Layout and simulation remain consistent across presets. The narrow world scope naturally limits scene size and normal Three.js frustum culling applies. The benchmark loads distant technical copies at LOD2 on demand. Full-scene lightmap baking, environment geometry compression, KTX2, taller-furniture fading, switching the hero model after startup, and per-room streaming are deferred.

## Rebuild editable assets

```sh
for lod in 0 1 2; do
  blender -b --factory-startup -t 2 --python production/build_character.py -- "$lod"
done
node tests/export-environment.mjs
blender -b --factory-startup -t 2 --python production/export_environment.py
```

Run the preview server before environment export. The Blender source is generated with Blender 4.3.2.

## Validation

See the [browser evidence index](../evidence/README.md) for screenshots and captures and the [15-minute software-rendering report](../evidence/PERFORMANCE.md) for measured performance. Chromium checks cover keyboard movement, interruption, all switch states, flashlight, fire, camera-relative turns, the corridor doorway, the gate and emulated two-finger input. A software-rendered browser run cannot establish capable-desktop 1080p targets or sustained iOS Safari and Android Chrome targets. No physical phone or GPU was available in the Cloud instance. The simulated actor run measures rendering cost only. A second roster character and the maintenance tunnel are outside the delivered slice.
