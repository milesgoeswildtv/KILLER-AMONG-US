"""Export the validated authoring collection instead of the stripped game LOD.

Usage: blender -b ROOM.blend -P this_file -- ROOM_GEOMETRY.json OUT_DIR
"""
from pathlib import Path
import json
import math
import sys

import bpy

spec_path, destination = [Path(arg) for arg in sys.argv[sys.argv.index('--') + 1:]]
spec = json.loads(spec_path.read_text())
room = spec_path.stem.removesuffix('-geometry')
destination.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
studio = next(collection for collection in scene.collection.children if collection.name.startswith('01'))
objects = [obj for obj in studio.all_objects if obj.type == 'MESH']
for collection in scene.collection.children:
    is_studio = collection == studio
    collection.hide_render = collection.hide_viewport = not is_studio
    for obj in tuple(collection.all_objects):
        if obj is None:
            continue
        if obj.type == 'LIGHT' and obj.get('bake_static'):
            collection.hide_render = collection.hide_viewport = False
            obj.hide_render = obj.hide_viewport = False
        elif not is_studio:
            obj.hide_render = True
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')

# The sculpted silhouettes, atlas UVs, hardware and decorative assemblies are
# retained. Microscopic edge bevels have no appreciable footprint at play scale.
for obj in objects:
    obj.hide_set(False)
    if room == 'casino' and obj.get('category') == 'foundation':
        # The damask is the visible floor. Set its substrate below the
        # finish to prevent competing coplanar triangles at grazing angles.
        for vertex in obj.data.vertices:
            if vertex.co.z > -.015:
                vertex.co.z = -.015
    bpy.context.view_layer.objects.active = obj
    for modifier in list(obj.modifiers):
        if modifier.type == 'BEVEL':
            size = sorted(obj.dimensions)
            if size[-1] >= .28 and size[0] >= .045:
                modifier.segments = 1
                bpy.ops.object.modifier_apply(modifier=modifier.name)
            else:
                obj.modifiers.remove(modifier)
        elif modifier.type == 'WEIGHTED_NORMAL':
            bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(True)

bpy.context.view_layer.objects.active = objects[0]
bpy.ops.object.join()
model = bpy.context.object
model.name = f'{room} / authored architectural asset'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
local = [v.co for v in model.data.vertices]
size = spec['footprint']
low, high = [[fn(v[i] for v in local) for i in range(3)] for fn in (min, max)]
assert low[0] > -.002 and low[1] >= -size['height'] - .002
assert high[0] <= size['width'] + .002 and high[1] < .002
assert high[2] <= max(v for k, v in spec['limits'].items() if k in ('wallHeight', 'accentHeight', 'furnitureHeight')) + .002
model.data.calc_loop_triangles()
triangles = len(model.data.loop_triangles)
model.data.uv_layers.new(name='UV1')
model.data.uv_layers.active_index = 1
model.data.uv_layers['UV1'].active_render = True
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(64), island_margin=.002)
bpy.ops.object.mode_set(mode='OBJECT')

materials = list(model.data.materials)
material_ids = [face.material_index for face in model.data.polygons]
receiver = bpy.data.materials.new('Static ambient bake receiver')
receiver.use_nodes = True
nodes = receiver.node_tree.nodes
nodes.get('Principled BSDF').inputs['Base Color'].default_value = (.8, .8, .8, 1)
nodes.get('Principled BSDF').inputs['Specular IOR Level'].default_value = 0
image = bpy.data.images.new(f'{room} / UV1 irradiance', 768, 768, alpha=False)
image.colorspace_settings.name = 'sRGB'
target = nodes.new('ShaderNodeTexImage')
target.image = image
nodes.active = target
for i in range(len(materials)):
    model.data.materials[i] = receiver
for face in model.data.polygons:
    face.material_index = 0

scene.world.node_tree.nodes['Background'].inputs[1].default_value = .27
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 8
scene.cycles.max_bounces = 4
scene.render.bake.margin = 3
scene.render.bake.use_pass_direct = scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = False
bpy.ops.object.bake(type='DIFFUSE', uv_layer='UV1')
image.filepath_raw = str(destination / f'{room}-irradiance.png')
image.file_format = 'PNG'
image.save()
for i, material in enumerate(materials):
    model.data.materials[i] = material
for face, index in zip(model.data.polygons, material_ids):
    face.material_index = index

processed = set()
for material in materials:
    for node in material.node_tree.nodes:
        texture = getattr(node, 'image', None)
        if not texture or texture.name in processed:
            continue
        processed.add(texture.name)
        limit = 1536 if node.label == 'ALBEDO' or 'albedo' in texture.name else 768
        if texture.size[0] > limit:
            texture.scale(limit, limit)
            texture.pack()
model['roomId'] = room
model['lightmapTexCoord'] = 1
model['authoredSource'] = Path(bpy.data.filepath).name
model.data.uv_layers.active_index = 0
model.data.uv_layers['UV0'].active_render = True
bpy.ops.export_scene.gltf(filepath=str(destination / f'{room}.glb'), export_format='GLB',
    use_selection=True, export_texcoords=True, export_normals=True, export_tangents=True, export_extras=True)
(destination / f'{room}-export.json').write_text(json.dumps({
    'room': room, 'baseObjects': len(objects), 'triangles': triangles, 'materials': len(materials),
    'boundsBlender': [low, high], 'anchor': spec['world']['gltfAnchor'],
}, indent=2) + '\n')
