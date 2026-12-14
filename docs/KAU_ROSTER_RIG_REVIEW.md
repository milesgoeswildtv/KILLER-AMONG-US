# V6 roster rig review

The review build contains a distinct Survivor and Killer mesh for each of the 12 archetypes. Each variant has an editable Blender source, a standard GLB and a lower-detail mobile GLB. The 24 approved art masters supplied the outfit silhouettes, palettes and accessory references. The sculpts are interpreted 3D review assets. Likeness, surface detail, individual proportions, hands, and costume deformation need art review against the masters.

## Runtime integration

Each variant is registered in realtime/shared/roster.js. The match renderer lazy-loads only the assigned role mesh for the local player and permitted visible remote actors. Mobile requests the smaller LOD. Both exports share the humanoid bone hierarchy, skin weights, flashlight mount, equipment sockets and VFX sockets. The existing locomotion, repair, search, injury and flashlight clips drive the new skinned meshes. Additional poses cover archetype basic attacks and common ability motions such as mixing, throws, crouching, hopping and carrying. Gameplay controls, visibility and damage remain authoritative on the server.

The authored attack poses and shared locomotion support playtesting. Artist-authored, frame-by-frame signature animation polish and fit checks are still needed. Individual kit behavior remains tracked in [the V6 handoff](KAU_V6_HANDOFF.md).

## Source and verification

- The build script is prototypes/vertical-slice-001/realtime/production/build-roster.py. The design data is roster-design.py. Both depend on the existing Blender 4.3 humanoid skeleton and animation source.
- The script generates its meshes from sculpt profiles, clothing panels and weighted accessories. It creates 48 GLBs in the realtime asset directory and optionally saves 24 compressed Blender source files to a directory outside the public asset tree.
- The realtime rig tests parse every GLB, verify weighted skinning and standardized equipment bones, sample movement, repair, flashlight and attack poses, and check triangle and material budgets. Typical standard models have about 8,000–9,700 triangles and mobile models about 4,400–5,700. An individual actor uses at most three skin materials.
- The render package includes front and rear review sheets and separately identified screenshots captured from the running game. A physical-device performance pass remains pending.

## Runtime checks

- The realtime suite passed 93 tests and the repository suite passed 12 tests. The Vite gameplay build completed.
- A six-seat local multiplayer match verified role assignment and reconnect. Two Chromium sessions verified that the actual match renderer loaded the assigned Survivor and Killer models. The Killer exercised the basic attack through the gameplay controls.
- WebKit with an emulated iPhone 13 viewport loaded the HELLBUNNY Survivor mobile rig and exercised the in-game flashlight. Physical iPhone performance and a six-character simultaneous rendering budget remain unmeasured.

The archive contains editable meshes and review renders. The included gameplay captures were taken during BLACKØUT and reflect actual visibility. The neutral Blender contact sheets are intended for closer costume, silhouette, and rig review.

~~~sh
blender -b --factory-startup -t 2 --python prototypes/vertical-slice-001/realtime/production/build-roster.py -- /path/to/editable-rigs
npm --prefix prototypes/vertical-slice-001 run test:realtime
npm --prefix prototypes/vertical-slice-001 run build:realtime
~~~
