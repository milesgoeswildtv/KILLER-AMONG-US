"""Create the editable L0 and B1 reference scene from glTF and navigation bounds."""
import bpy
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parent
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(ROOT/'workshop-corridor.glb'))
bpy.ops.file.pack_all()
lower=bpy.data.objects.get('B1 Underbelly')
if lower:
    lower.location.z=-3.5
with (ROOT/'navigation.json').open() as f:
    data=json.load(f)
for floor,key,elevation in [('surface','L0',0),('underbelly','B1',-3.5)]:
    collision=bpy.data.collections.new(f'{key} collision bounds')
    bpy.context.scene.collection.children.link(collision)
    for i,bounds in enumerate(data[floor]['solids']):
        a,c=bounds['minX'],bounds['maxX']
        b,d=bounds['minZ'],bounds['maxZ']
        bpy.ops.mesh.primitive_cube_add(size=1,location=((a+c)/2,-(b+d)/2,elevation+.4))
        obj=bpy.context.object
        obj.name=f'{key} solid {i+1:02}'
        obj.dimensions=(c-a,d-b,.8)
        obj.display_type='WIRE'
        obj.hide_render=True
        for coll in list(obj.users_collection):
            coll.objects.unlink(obj)
        collision.objects.link(obj)
    collision.hide_viewport=True
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'workshop-corridor.blend'))
