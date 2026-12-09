"""Create the editable reference scene from the slice's exported glTF and collisions."""
import bpy
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parent
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(ROOT/'workshop-corridor.glb'))
bpy.ops.file.pack_all()

collision=bpy.data.collections.new('Collision bounds')
bpy.context.scene.collection.children.link(collision)
with (ROOT/'navigation.json').open() as f:
    data=json.load(f)
for i,bounds in enumerate([*data['solids'],data['gateBound']]):
    a,c=bounds['minX'],bounds['maxX']
    b,d=bounds['minZ'],bounds['maxZ']
    bpy.ops.mesh.primitive_cube_add(size=1,location=((a+c)/2,-(b+d)/2,.4))
    obj=bpy.context.object
    obj.name='Gate collision' if i==len(data['solids']) else f'Solid {i+1:02}'
    obj.dimensions=(c-a,d-b,.8)
    obj.display_type='WIRE'
    obj.hide_render=True
    for coll in list(obj.users_collection):
        coll.objects.unlink(obj)
    collision.objects.link(obj)
collision.hide_viewport=True
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'workshop-corridor.blend'))
