"""Author and export the Vault's fixed architectural vault face.

Run with Blender 4.3:
    blender -b -t 2 -P production/build-vault-door.py -- OUTPUT.glb [SOURCE.blend]

The origin is the center of the wheel. In the game, the front faces positive Z.
The GLB contains finish groups. Vault Studio binds these to its room materials.
"""
from math import cos, pi, sin
from pathlib import Path
import sys

import bpy
from mathutils import Matrix

args = sys.argv[sys.argv.index("--") + 1:]
output = Path(args[0]).resolve()
output.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

finishes = {}
for name, rgb, metal, rough in [
    ("DoorPatina", (.10, .085, .070), .62, .46),
    ("DoorSteel", (.23, .215, .195), .78, .29),
    ("DoorBronze", (.24, .14, .062), .76, .36),
    ("DoorTrim", (.44, .28, .117), .78, .30),
    ("DoorSeal", (.022, .024, .023), .02, .85),
]:
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*rgb, 1)
    material.use_nodes = True
    surface = material.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*rgb, 1)
    surface.inputs["Metallic"].default_value = metal
    surface.inputs["Roughness"].default_value = rough
    finishes[name] = material

def to_blender(x, y, z):
    return (x, -z, y)

def surface(name, finish, points, faces, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(*p) for p in points], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(finishes[finish])
    uv = mesh.uv_layers.new(name="Finish")
    for polygon in mesh.polygons:
        polygon.use_smooth = smooth
        for loop in polygon.loop_indices:
            x, y, z = points[mesh.loops[loop].vertex_index]
            uv.data[loop].uv = (.5 + x * .67 + z * .28, .5 + y * .67 + z * .31)
    return obj

def turning(name, finish, profile, segments=48, center=(0, 0, 0), angle=None):
    points = []
    for r, height in profile:
        for i in range(segments):
            step = 2 * pi * i / segments
            a, b = r * cos(step), r * sin(step)
            if angle is None:
                point = (a, b, height)
            else:
                point = (height * cos(angle) - a * sin(angle), height * sin(angle) + a * cos(angle), b)
            points.append(tuple(p + c for p, c in zip(point, center)))
    faces = []
    for group in range(len(profile)):
        outer = (group + 1) % len(profile) * segments
        inner = group * segments
        for side in range(segments):
            next_side = (side + 1) % segments
            faces.append((inner + side, inner + next_side, outer + next_side, outer + side))
    return surface(name, finish, points, faces, smooth=True)

def plate(name, finish, center, dimensions, angle=0, bevel=.012):
    bpy.ops.mesh.primitive_cube_add(size=1, location=to_blender(*center))
    obj = bpy.context.object
    obj.name = name
    w, h, d = dimensions
    obj.scale = (w, d, h)
    obj.rotation_euler.y = -angle
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(finishes[finish])
    edge = obj.modifiers.new("Machined corners", "BEVEL")
    edge.width = bevel
    edge.segments = 1 if bevel < .015 else 2
    edge = obj.modifiers.new("Weighted highlights", "WEIGHTED_NORMAL")
    edge.keep_sharp = True
    return obj

turning("Recessed steel jamb", "DoorPatina", [
    (1.008, -.016), (1.274, -.016), (1.284, .021), (1.268, .053),
    (1.248, .072), (1.142, .073), (1.108, .060), (1.016, .030),
], 64)
turning("Jamb milled lip", "DoorSteel", [
    (1.208, .067), (1.236, .068), (1.238, .078), (1.232, .091),
    (1.214, .091), (1.207, .082),
], 64)
turning("Dark compression seal", "DoorSeal", [
    (1.075, .042), (1.128, .043), (1.134, .066), (1.122, .083), (1.077, .082),
], 64)
turning("Convex plate", "DoorPatina", [
    (.004, .037), (1.071, .037), (1.079, .066), (1.063, .112),
    (1.036, .133), (.94, .142), (.34, .145), (.004, .146),
], 64)
turning("Recessed bronze bead", "DoorBronze", [
    (1.006, .121), (1.043, .119), (1.050, .130), (1.039, .145),
    (1.027, .147), (1.008, .140),
], 64)

for i in range(24):
    angle = i * pi / 12
    center = (1.167 * cos(angle), 1.167 * sin(angle), 0)
    turning("Jamb screw %02d" % i, "DoorBronze", [
        (.002, .065), (.041, .065), (.042, .074), (.032, .084),
        (.028, .095), (.022, .103), (.002, .103),
    ], 8, center)
    slot = [
        (center[0] + u*cos(angle) - v*sin(angle), center[1] + u*sin(angle) + v*cos(angle), .1035)
        for u, v in [(-.016, -.003), (.016, -.003), (.016, .003), (-.016, .003)]
    ]
    surface("Tool slot %02d" % i, "DoorSeal", slot, [(0, 1, 2, 3)])

for arm in range(8):
    angle = arm * pi / 4
    dx, dy = cos(angle), sin(angle)
    plate("Lock guide %02d" % arm, "DoorPatina", (.846*dx, .846*dy, .155), (.274, .128, .076), angle, .018)
    turning("Machined locking rod %02d" % arm, "DoorSteel", [
        (.001, .232), (.044, .232), (.059, .263), (.059, .327), (.042, .348),
        (.042, .748), (.060, .774), (.060, .945), (.044, .963), (.001, .963),
    ], 12, (0, 0, .218), angle)
    turning("Tarnished rod collar %02d" % arm, "DoorBronze", [
        (.047, .616), (.057, .615), (.065, .632), (.065, .688), (.053, .705), (.045, .700),
    ], 12, (0, 0, .218), angle)
    plate("Lock end keeper %02d" % arm, "DoorBronze", (.944*dx, .944*dy, .178), (.142, .147, .102), angle, .016)

turning("Wheel bearing housing", "DoorPatina", [
    (.004, .145), (.258, .145), (.270, .170), (.259, .216), (.241, .236),
    (.192, .244), (.167, .220), (.004, .220),
], 48)
turning("Wheel hub", "DoorSteel", [
    (.006, .222), (.144, .222), (.146, .259), (.131, .280), (.096, .299), (.006, .299),
], 40)
turning("Hand wheel with eased edge", "DoorBronze", [
    (.277, .266), (.298, .254), (.330, .258), (.354, .276),
    (.355, .295), (.340, .312), (.315, .318), (.289, .307), (.276, .291),
], 48)
turning("Circumferential wear bead", "DoorTrim", [
    (.311, .309), (.336, .306), (.345, .311), (.331, .317), (.313, .320),
], 48)
for i in range(6):
    angle = i * pi / 3
    plate("Wheel arm %02d" % i, "DoorBronze", (.212*cos(angle), .212*sin(angle), .276), (.196, .043, .041), angle, .013)

for z_hinge in (-.66, .66):
    suffix = "upper" if z_hinge > 0 else "lower"
    plate("Hinge mounting leaf "+suffix, "DoorPatina", (1.189,z_hinge,.058), (.228,.323,.137), bevel=.021)
    turning("Hinge pin "+suffix, "DoorSteel", [
        (.001,-.205),(.053,-.205),(.068,-.179),(.069,.162),(.052,.182),(.001,.182),
    ], 16, (1.229,z_hinge,.158), pi/2)
    for top in (-.173,.169):
        turning("Hinge journal "+suffix, "DoorBronze", [
            (.042,top-.032),(.064,top-.033),(.077,top-.015),(.077,top+.018),(.061,top+.030),(.042,top+.028),
        ], 16, (1.229,z_hinge,.158), pi/2)

# Keep the editable source parts and use grouped meshes in the runtime export.
if len(args) > 1:
    blend = Path(args[1]).resolve()
    blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))

for name, mat in finishes.items():
    objects = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data.materials[0] == mat]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        for modifier in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    part = bpy.context.object
    part.data.transform(part.matrix_world)
    part.matrix_world = Matrix.Identity(4)
    part.name = name
    part.data.name = name

bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB", export_materials="EXPORT")
triangles = 0
for obj in bpy.context.scene.objects:
    obj.data.calc_loop_triangles()
    triangles += len(obj.data.loop_triangles)
print(f"{output.name}: {triangles} triangles in {len(bpy.context.scene.objects)} finish groups")
