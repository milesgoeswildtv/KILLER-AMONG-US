# Character production review

The four benchmark variants have populated UVs, original sewn garment surfaces, baked complexion maps and reused game armatures. QUEENPIN uses distinct formal tailoring and acetate frames in her Survivor look. Her Killer draft has fitted hardware, dark thigh panels, wine coat lining and wrist blades. HELLBUNNY has a cropped top, rose-lined jacket, cargo trouser details and a bunny accessory. The Killer draft has a separate plush suit silhouette, floppy ears, paws, ivory lining, claws and pink shoes.

| Variant | Standard triangles | Reduced triangles | Materials | Embedded maps |
| --- | ---: | ---: | ---: | ---: |
| QUEENPIN Survivor | 24,610 | 20,772 | 14 | 8 |
| QUEENPIN Killer | 26,172 | 21,832 | 17 | 8 |
| HELLBUNNY Survivor | 24,716 | 21,122 | 15 | 10 |
| HELLBUNNY Killer | 18,796 | 14,966 | 14 | 10 |

All four variants use the existing 32-joint armature. The game resolves shared clips and sockets through the existing model loader. Neutral and moving diagnostic images supplement browser captures. Garment coverage, seam closure, shoulder and hand deformation, hair, facial likeness and outfit-specific textures still need manual art review. Rear details are conservative inferences from the single-view masters. The generated skin color map establishes the UV and baking pipeline. Authored likeness and tattoo maps are outstanding.

The next art input, where production must move outside this toolchain, is an edited high-resolution Blender model for each of these four variants, with the shared FTHQ armature, unchanged sockets and named vertex groups. Supply the head, garments, hair, footwear and equipment with separately editable topology. Supply linear normal and packed roughness, metalness and occlusion maps plus sRGB base color and a hair mask where applicable. Use the approved master as reference and deliver a front, three-quarter, side and rear turntable and movement pass. Standard GLBs must maintain skinning and attachment compatibility and their reduced tiers require screen-space review. Production budgets depend on real-device tests.

Further variants remain at the current production checkpoint for owner review.
