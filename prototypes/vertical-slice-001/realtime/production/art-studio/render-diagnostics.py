"""Render controlled source and deformation inspection views."""
from math import radians
from pathlib import Path
import sys
import bpy
from mathutils import Vector

source=Path(sys.argv[sys.argv.index('--')+1])
out=Path(sys.argv[sys.argv.index('--')+2]);out.mkdir(parents=True,exist_ok=True)
requested=sys.argv[sys.argv.index('--')+3:]
variants=requested or ('queenpin-survivor','queenpin-killer','hellbunny-survivor','hellbunny-killer')

for variant in variants:
    bpy.ops.wm.open_mainfile(filepath=str(source/(variant+'.blend')))
    scene=bpy.context.scene
    scene.render.engine='BLENDER_WORKBENCH'
    scene.render.resolution_x=415
    scene.render.resolution_y=530
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    scene.render.film_transparent=False
    shade=scene.display.shading
    shade.light='STUDIO'
    shade.color_type='TEXTURE'
    shade.show_shadows=True
    shade.show_cavity=True
    scene.display.render_aa='5'
    shade.cavity_type='BOTH'
    shade.show_specular_highlight=True
    shade.background_type='WORLD'
    scene.world.color=(.08,.09,.11)
    camera=bpy.data.objects.new('Diagnostic camera',bpy.data.cameras.new('Orthographic diagnostic'))
    scene.collection.objects.link(camera)
    camera.data.type='ORTHO'
    scene.camera=camera
    rig=next(o for o in scene.objects if o.type=='ARMATURE')
    rig.data.pose_position='REST'
    def capture(name,point,target,scale):
        camera.location=point
        camera.rotation_euler=(Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler()
        camera.data.ortho_scale=scale
        scene.render.filepath=str(out/f'{variant}-{name}.png')
        bpy.ops.render.render(write_still=True)
    capture('front',(0,-5,.98),(0,0,.98),2.17)
    capture('three-quarter',(2.6,-4.2,1.36),(0,0,1.00),2.19)
    capture('side',(5,0,.98),(0,0,.98),2.17)
    capture('rear',(0,5,.98),(0,0,.98),2.17)
    capture('face',(.09,-5,1.71),(0,-.01,1.693),.44)
    capture('camera',(3,-3,3.45),(0,0,.87),2.47)
    for obj in scene.objects:
        if obj.type=='MESH':
            mod=obj.modifiers.new('Diagnostic topology','WIREFRAME')
            mod.thickness=.0018
    shade.color_type='SINGLE'
    shade.single_color=(.7,.74,.75)
    capture('wire',(2,-4,1.30),(0,0,1),2.14)
    for obj in scene.objects:
        if obj.type=='MESH':
            for mod in list(obj.modifiers):
                if mod.type=='WIREFRAME':
                    obj.modifiers.remove(mod)
    shade.color_type='TEXTURE'
    rig.data.pose_position='POSE'
    for track in rig.animation_data.nla_tracks:
        track.mute=True
    action=next((a for a in bpy.data.actions if a.name=='walk'),None)
    if action:
        rig.animation_data.action=action
        if getattr(action,'slots',None):
            rig.animation_data.action_slot=action.slots[0]
        start,end=action.frame_range
        for frame_index in range(4):
            scene.frame_set(round(start+(end-start)*frame_index/4))
            capture(f'walk-{frame_index+1}',(2,-4,1.33),(0,0,.98),2.16)
