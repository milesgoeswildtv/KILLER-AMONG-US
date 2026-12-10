"""Build editable collision-aligned shell collections and a small GLB architecture export.

Run inside Blender with the JSON produced by export-plan.mjs and an output directory.
"""
import json
from pathlib import Path
import sys
import bpy

source, destination = sys.argv[sys.argv.index("--") + 1:]
data = json.loads(Path(source).read_text())
output = Path(destination)
output.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"

def collection(name):
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    return group

def finish_material(name, color, metallic=0.0, roughness=0.7):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat

def batch(name, boxes, mat, group):
    vertices, faces = [], []
    quads = ((0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
    for lo_x, lo_y, lo_z, hi_x, hi_y, hi_z in boxes:
        base = len(vertices)
        vertices += [(lo_x,lo_y,lo_z),(hi_x,lo_y,lo_z),(hi_x,hi_y,lo_z),(lo_x,hi_y,lo_z),
            (lo_x,lo_y,hi_z),(hi_x,lo_y,hi_z),(hi_x,hi_y,hi_z),(lo_x,hi_y,hi_z)]
        faces += [tuple(base+i for i in quad) for quad in quads]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    group.objects.link(obj)
    obj.data.materials.append(mat)

def marker(name, record, group, floor="L0"):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "CIRCLE"
    obj.empty_display_size = .31
    obj.location = (record["x"], -record["z"], -4 if floor == "B1" else 0)
    obj["logical_floor"] = floor
    group.objects.link(obj)

for floor, geom in data["floors"].items():
    group = collection(floor + " / architecture")
    height = -4 if floor == "B1" else 0
    concrete = floor == "B1"
    slab_material = finish_material(floor+" surface", (.095,.12,.11) if concrete else (.045,.047,.048), .13, .42)
    wall_material = finish_material(floor+" wall", (.15,.17,.15) if concrete else (.10,.093,.082))
    floors = [(r["x1"],-r["z2"],height-.21,r["x2"],-r["z1"],height) for r in geom["tiles"]]
    walls = []
    for w in geom["walls"]:
        a,b,c = w["at"],w["from"],w["to"]
        top = height + (2.22 if concrete else 2.94)
        walls.append((b,-a-.095,height,c,-a+.095,top) if w["axis"]=="x"
            else (a-.095,-c,height,a+.095,-b,top))
    batch(floor+" floor shell", floors, slab_material, group)
    batch(floor+" wall shell", walls, wall_material, group)
    guides = collection(floor + " / gameplay guides")
    for p in data["hatches"]:
        marker("Access / "+p["id"],p,guides,floor)
    if concrete:
        for p in data["gates"]:
            marker("Gate / "+p["id"],p,guides,floor)
    else:
        for key in ("generators","extraction"):
            for name,p in data[key].items():
                marker(key+" / "+name,p,guides)
        for key in ("spawns","loot","intelligence"):
            for i,p in enumerate(data[key]):
                marker(key+" / "+str(p.get("id",i+1)),p,guides)
        for key in ("terminal","panel","recovery"):
            marker(key,data[key],guides)

bpy.ops.wm.save_as_mainfile(filepath=str(output/"full-tilt-hq-shell.blend"))
for obj in scene.objects:
    obj.select_set(obj.type=="MESH")
bpy.ops.export_scene.gltf(filepath=str(output/"full-tilt-hq-shell.glb"),export_format="GLB",use_selection=True)
