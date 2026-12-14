# Graphics 4.0 asset audit

The source checkpoint is `c3432d9`. The art branch is `development/graphics-4-art-slice`. The game renderer, world collision, V6 kits, role logic, account integration and simulation remain on their existing entry points.

- The 24 approved character master illustrations and the accompanying master implementation prompt were available. The source archive used for derivative production is `KAU_24_Characters_Approved_Source.zip`. The standalone `KAU_Character_Production_Bible_V6.pdf` and a separate `KAU_CODEX_FULL_HANDOFF.zip` were unavailable.
- Existing rig exports have 32 joints and two to three materials. Their appearance is driven mostly by flat material colors. They contain no embedded image maps. The existing runtime ships the shared clip library separately. This is the principal source-art limitation for the roster.
- The HQ is partitioned by corridor and room. Bounds, doors, furniture footprints, generator nodes and objective placement are shared with the authoritative simulation. Casino Studio replaces the furniture presentation within existing anchors. Workshop remains the nearby canonical generator site.
- WebGL 2, adaptive render scale, per-region culling, restricted flashlight patches, shared animation and resource release remain part of the renderer. Graphics quality never enables a different server visibility rule.
- Derivative artwork production leaves approved files intact. The review archive contains packed editable character and environment Blender sources, texture images, full-size transparent cutouts, affected runtime crops and comparison sheets.

## CLEAN SLATE II

All 24 mattes were reviewed in contact sheets against black, white, mid gray and the dark game HUD. Magnified inspection identified additional enclosed neutral backdrop around HELLBUNNY hair and plush, RAVEN hair, TØXICØLØGIST hair and equipment, FIRESTARTER clothing and DISRUPTØR hair. The new manually verified component seeds regenerate both web crops for eight identities and roles. Other crops retain their existing derivation. Original PNG alpha remains preserved where supplied. The review archive includes the full-size RGBA cutouts, the previous eight mattes and composite comparisons. Fine fringe and silhouette polish still benefit from artist review at full resolution.

To reproduce with Pillow, NumPy and SciPy, pass the approved source archive to `realtime/production/prepare-characters.py` and provide `--png-output` for the private full-size derivatives. The companion `realtime/production/art-studio/inspect-alpha.py` produces the four-background review sheets from that archive and the full-size derivatives.

Keep raw references and editable Blender assets in the private production library. The preview uses runtime GLBs, existing gameplay data and optimized artwork.
