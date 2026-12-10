"""Build the provisional Samoxic mesh, deformation rig and in-place animation library.
Run with Blender 4.3: blender -b --factory-startup -t 2 --python production/build_character.py
"""
import bpy
import bmesh
from math import sin, cos, pi, radians, degrees, atan2, acos, hypot
from mathutils import Vector, Quaternion
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
LOD = int(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else 0
RESOLUTION = (.91, .63, .42)[LOD]
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

materials = {}
for name, color, roughness, metallic in [
    ('jacket',(.025,.023,.021,1),.60,.04), ('leather_trim',(.06,.052,.047,1),.50,.08),
    ('hood',(.016,.018,.018,1),.85,0), ('tee',(.032,.032,.031,1),.91,0),
    ('pants',(.033,.036,.036,1),.84,0), ('boot',(.018,.019,.018,1),.66,.05),
    ('sole',(.041,.040,.037,1),.88,0), ('skin',(.43,.235,.157,1),.70,0),
    ('skin_dark',(.245,.093,.068,1),.74,0), ('lips',(.205,.075,.065,1),.72,0),
    ('hair',(.248,.054,.064,1),.67,0), ('hair_tip',(.50,.144,.157,1),.58,0),
    ('cap',(.068,.059,.053,1),.81,0), ('red',(.34,.024,.031,1),.72,.04),
    ('metal',(.51,.44,.32,1),.36,.75), ('silver',(.41,.41,.37,1),.44,.65),
    ('lens',(.021,.023,.024,1),.26,.3), ('thread',(.34,.32,.27,1),.86,0),
    ('ink',(.075,.045,.043,1),.88,0), ('eye',(.44,.36,.30,1),.55,0)
]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    materials[name] = mat

arm = bpy.data.armatures.new('FTHQ Humanoid v002')
rig = bpy.data.objects.new('FTHQ_Humanoid', arm)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.show_in_front = True
bpy.ops.object.mode_set(mode='EDIT')

def joint(name, head, tail, parent=None, deform=True):
    bone = arm.edit_bones.new(name)
    bone.head, bone.tail = head, tail
    bone.use_deform = deform
    if parent:
        bone.parent = arm.edit_bones[parent]
    return bone

joint('root',(0,0,0),(0,0,.19),deform=False)
joint('hips',(0,0,.96),(0,0,1.10),'root')
joint('spine',(0,0,1.10),(0,0,1.32),'hips')
joint('chest',(0,0,1.32),(0,0,1.52),'spine')
joint('neck',(0,0,1.52),(0,-.012,1.63),'chest')
joint('head',(0,-.012,1.63),(0,-.016,1.85),'neck')
joint('fx_head',(0,-.05,1.83),(0,-.12,1.83),'head',False)
joint('fx_chest',(0,-.16,1.42),(0,-.27,1.42),'chest',False)
joint('fx_ground',(0,0,.03),(0,-.12,.03),'root',False)
joint('inventory',(0,.125,.99),(0,.23,.99),'hips',False)
for sign, suffix in [(1,'L'),(-1,'R')]:
    shoulder=(sign*.237,0,1.448)
    elbow=(sign*.355,.007,1.184)
    wrist=(sign*.405,-.012,.931)
    hand=(sign*.419,-.025,.845)
    hip=(sign*.108,.006,.971)
    knee=(sign*.116,-.021,.53)
    ankle=(sign*.119,.017,.108)
    joint('clavicle_'+suffix,(sign*.06,0,1.455),shoulder,'chest')
    joint('upper_arm_'+suffix,shoulder,elbow,'clavicle_'+suffix)
    joint('forearm_'+suffix,elbow,wrist,'upper_arm_'+suffix)
    joint('hand_'+suffix,wrist,hand,'forearm_'+suffix)
    joint('fingers_'+suffix,hand,(sign*.423,-.029,.803),'hand_'+suffix)
    joint('thigh_'+suffix,hip,knee,'hips')
    joint('shin_'+suffix,knee,ankle,'thigh_'+suffix)
    joint('foot_'+suffix,ankle,(sign*.12,-.12,.057),'shin_'+suffix)
    joint('toe_'+suffix,(sign*.12,-.12,.057),(sign*.12,-.205,.051),'foot_'+suffix)
    joint('equipment_'+suffix,(sign*.416,-.064,.866),(sign*.416,-.15,.866),'hand_'+suffix,False)
joint('flashlight_mount',(-.415,-.049,.881),(-.415,-.179,.881),'hand_R',False)
joint('lighter_mount',(-.415,-.052,.865),(-.415,-.14,.865),'hand_R',False)
bpy.ops.object.mode_set(mode='OBJECT')

# Geometry islands share one mesh and skin. Ring weights overlap the bending joints.
vertices, weights, faces, slots, uv = [], [], [], [], []
material_indices = {name:i for i,name in enumerate(materials)}

def face(indices, material):
    faces.append(tuple(indices)); slots.append(material_indices[material])

def ring_mesh(rings, count, mat):
    count=max(5,round(count*RESOLUTION))
    start=len(vertices)
    for row,(x,y,z,rx,ry,weight) in enumerate(rings):
        for j in range(count):
            a=2*pi*j/count
            vertices.append((x+rx*cos(a),y+ry*sin(a),z))
            uv.append((j/count,row/max(1,len(rings)-1)))
            weights.append({weight:1} if isinstance(weight,str) else weight)
    face(reversed(range(start,start+count)),mat)
    for i in range(len(rings)-1):
        a=start+i*count; b=a+count
        for j in range(count):
            n=(j+1)%count
            face((a+j,a+n,b+n,b+j),mat)
    face(range(start+(len(rings)-1)*count,start+len(rings)*count),mat)

def ellipsoid(center,sizes,mat,bone,n=16,m=9,angle=0):
    x,y,z=center; rx,ry,rz=sizes
    m=max(3,round(m*RESOLUTION))
    start=len(vertices)
    rings=[]
    for i in range(m+1):
        a=pi*i/m
        r=max(.001,sin(a))
        rings.append((x,y,z-rz*cos(a),rx*r,ry*r,bone))
    ring_mesh(rings,n,mat)
    if angle:
        for i in range(start,len(vertices)):
            a,b,c=vertices[i]
            vertices[i]=(x+(a-x)*cos(angle)+(c-z)*sin(angle),b,z-(a-x)*sin(angle)+(c-z)*cos(angle))

def tube(coords, radius, mat, bone, sides=6, closed=False):
    sides=max(4,round(sides*RESOLUTION))
    points=[Vector(c) for c in coords]
    start=len(vertices)
    for i, coord in enumerate(points):
        a=points[(i-1)%len(points)] if closed or i else coord
        b=points[(i+1)%len(points)] if closed or i<len(points)-1 else coord
        tangent=(b-a).normalized()
        across=tangent.cross(Vector((0,1,0))).normalized()
        if across.length < .001:
            across=tangent.cross(Vector((1,0,0))).normalized()
        up=tangent.cross(across).normalized()
        for j in range(sides):
            theta=2*pi*j/sides
            vertices.append(tuple(coord+radius*(cos(theta)*across+sin(theta)*up)))
            uv.append((j/sides,i/max(1,len(points)-1)))
            weights.append({bone:1})
    for i in range(len(points) if closed else len(points)-1):
        a=start+i*sides; b=start+((i+1)%len(points))*sides
        for j in range(sides):
            n=(j+1)%sides
            face((a+j,a+n,b+n,b+j),mat)

def open_hood():
    levels=[(1.49,.028,.150,.118,1.54,'chest'),(1.535,.020,.151,.136,1.83,'neck'),
            (1.61,.005,.131,.141,2.08,'neck'),(1.69,.013,.125,.131,2.01,'head'),
            (1.77,.020,.117,.128,2.38,'head'),(1.830,.020,.090,.107,2.38,'head'),
            (1.859,.021,.045,.073,2.20,'head'),(1.866,.023,.007,.026,1.7,'head')]
    count=max(8,round(23*RESOLUTION));start=len(vertices)
    for row,(z,y,rx,ry,aperture,bone) in enumerate(levels):
        for i in range(count):
            t=-aperture+2*aperture*i/(count-1)
            wave=.0035*sin(i*2.1+row*.73)
            vertices.append(((rx+wave)*sin(t),y+(ry+wave)*cos(t),z))
            weights.append({bone:1});uv.append((i/(count-1),row/(len(levels)-1)))
    for row in range(len(levels)-1):
        for i in range(count-1):
            j=start+row*count+i
            face((j,j+1,j+count+1,j+count),'hood')
    for side in (0,count-1):
        edge=[vertices[start+i*count+side] for i in range(len(levels))]
        tube(edge[:3],.006,'leather_trim','neck',5)
        tube(edge[2:],.005,'leather_trim','head',5)

def torso(mat, layers, count=24):
    ring_mesh([(0,y,z,rx,ry,b) for z,y,rx,ry,b in layers],count,mat)

torso('tee',[(.91,.001,.167,.103,'hips'),(1.04,0,.176,.115,{'hips':.5,'spine':.5}),(1.22,0,.197,.126,'spine'),(1.42,.008,.221,.134,'chest'),(1.49,.009,.134,.124,'chest')])
torso('hood',[(.954,.02,.18,.122,'hips'),(1.07,.015,.187,.122,'spine'),(1.36,.016,.219,.137,'chest'),(1.50,.017,.182,.129,'chest')])
# Sleeveless outer vest volume and the open leather panels.
torso('jacket',[(.96,.023,.184,.122,'hips'),(1.06,.023,.20,.128,{'hips':.45,'spine':.55}),(1.25,.022,.205,.14,{'spine':.62,'chest':.38}),(1.43,.027,.241,.145,'chest'),(1.50,.03,.188,.127,'chest'),(1.53,.03,.118,.103,'chest')])
ellipsoid((0,-.101,1.253),(.108,.039,.223),'tee','spine')
open_hood()
for side in (-1,1):
    tube([(side*.084,-.129,1.535),(side*.066,-.15,1.46),(side*.061,-.150,1.36)],.004,'thread','chest',5)
ellipsoid((0,-.003,1.562),(.076,.07,.11),'skin','neck')
torso('pants',[(.82,.016,.152,.112,'hips'),(.92,.018,.195,.133,'hips'),(1.02,.012,.181,.123,'hips')])
tube([(-.16,-.083,1.006),(-.11,-.126,1.006),(0,-.142,1.006),(.11,-.126,1.006),(.16,-.083,1.006)],.012,'boot','hips',8)
ellipsoid((0,-.153,1.005),(.034,.012,.019),'metal','hips',12,6)

torso('skin',[(1.592,-.025,.052,.050,'head'),(1.621,-.039,.067,.067,'head'),(1.66,-.027,.080,.080,'head'),(1.70,-.014,.093,.09,'head'),(1.749,-.005,.093,.093,'head'),(1.80,.004,.081,.084,'head'),(1.827,.013,.057,.063,'head'),(1.84,.014,.026,.035,'head')],26)
ellipsoid((0,-.113,1.701),(.018,.028,.036),'skin','head',14,8)
ellipsoid((0,-.135,1.681),(.017,.014,.010),'skin','head',14,8)
ellipsoid((0,-.111,1.642),(.029,.007,.004),'lips','head',14,6)
ellipsoid((0,-.103,1.610),(.031,.017,.013),'skin','head',12,7)
for s in [-1,1]:
    ellipsoid((s*.092,-.004,1.688),(.017,.025,.035),'skin','head',12,8)
    ellipsoid((s*.103,-.018,1.686),(.007,.011,.017),'skin_dark','head',10,5)
    ellipsoid((s*.040,-.106,1.721),(.026,.012,.009),'eye','head',14,6)
    ellipsoid((s*.041,-.117,1.721),(.011,.005,.009),'ink','head',10,6)
    ellipsoid((s*.039,-.117,1.72),(.038,.012,.020),'lens','head',16,8,angle=s*.15)
    tube([(s*.008,-.125,1.727),(s*.043,-.129,1.742),(s*.076,-.113,1.734),(s*.099,-.035,1.705)],.004,'cap','head',6)
tube([(-.016,-.126,1.728),(0,-.136,1.733),(.016,-.126,1.728)],.004,'cap','head')
ellipsoid((0,.013,1.791),(.100,.104,.060),'cap','head',24,11)
ellipsoid((0,.081,1.798),(.085,.079,.010),'cap','head',20,8)
tube([(-.076,-.035,1.800),(-.056,-.084,1.810),(0,-.094,1.816),(.055,-.084,1.812),(.08,-.038,1.800)],.010,'red','head',8)
for i in range(9):
    x=-.060+i*.014
    ellipsoid((x,-.083+.016*abs(i-4)/4,1.807+.007*sin(i)),(.013,.019,.026),'hair_tip' if i%3==0 else 'hair','head',9,5,angle=-.39)
for s in [-1,1]:
    ellipsoid((s*.084,-.005,1.756),(.017,.054,.046),'hair','head',10,7)
    tube([(s*.046,-.078,1.515),(s*.095,-.126,1.446),(s*.119,-.135,1.29),(s*.099,-.129,1.126)],.015,'leather_trim','chest',7)
    tube([(s*.069,-.133,1.417),(s*.072,-.155,1.349),(s*.075,-.127,1.306)],.004,'metal','chest',6)
    tube([(s*.068,-.131,1.421),(s*.053,-.152,1.366),(0,-.159,1.321)],.0034,'metal','chest',6)
    for i in range(4):
        ellipsoid((s*(.139+.017*i),-.128+i*.008,1.454),(.007,.007,.006),'silver','chest',7,5)
    for i in range(8):
        ellipsoid((s*.097,-.15+i*.002,1.325+i*.019),(.007,.004,.004),'silver','chest',7,5)
ellipsoid((0,-.160,1.299),(.012,.004,.026),'metal','chest',12,7)
for side in (-1,1):
    tube([(side*.143,-.075,1.46),(side*.113,-.129,1.411),(side*.126,-.132,1.334),(side*.152,-.107,1.236)],.0045,'silver','chest')
    for i in range(6 if LOD==0 else 3):
        y=-.135+abs(i-2)*.002
        position=(side*(.110+i*.006),y,1.413-i*.025)
        ellipsoid(position,(.008,.006,.006),'metal','chest',8,4)
    tube([(side*.155,-.106,1.104),(side*.218,.007,1.030),(side*.157,.114,.990)],.004,'leather_trim','hips',6)
    tube([(side*.079,-.128,1.342),(side*.101,-.133,1.314),(side*.082,-.131,1.279)],.004,'leather_trim','spine',5)
tube([(.144,-.119,1.343),(.119,-.133,1.337),(.109,-.138,1.304),(.130,-.131,1.290),(.155,-.115,1.307),(.144,-.119,1.343)],.0045,'red','chest',5)

# Back seams and embroidered sleeve motifs are geometric accents.
tube([(-.14,.130,1.40),(0,.169,1.36),(.14,.130,1.40)],.005,'thread','chest',6)
tube([(-.049,.179,1.310),(0,.184,1.376),(.045,.178,1.310),(-.049,.179,1.310)],.004,'thread','chest',5)

for s, side in [(1,'L'),(-1,'R')]:
    upper='upper_arm_'+side; fore='forearm_'+side; hand='hand_'+side
    thigh='thigh_'+side; shin='shin_'+side; foot='foot_'+side
    ring_mesh([(s*.396,-.01,.952,.06,.060,fore),(s*.391,-.008,1.002,.064,.065,fore),(s*.375,.003,1.114,.071,.068,fore),(s*.355,.007,1.183,.076,.073,{fore:.55,upper:.45}),(s*.332,.009,1.230,.079,.075,{fore:.1,upper:.9}),(s*.278,.012,1.374,.085,.083,upper),(s*.231,.011,1.456,.087,.081,upper),(s*.223,.010,1.492,.06,.059,upper)],18,'jacket')
    ellipsoid((s*.399,-.013,.947),(.059,.060,.028),'leather_trim',fore,14,7)
    ellipsoid((s*.415,-.020,.883),(.042,.029,.066),'skin',hand,15,8,angle=s*-.10)
    for i in range(4):
        ellipsoid((s*.416+(i-1.5)*.015,-.027,.844-abs(i-1.5)*.006),(.010,.012,.037),'skin','fingers_'+side,8,6)
    ellipsoid((s*.378,-.041,.876),(.012,.017,.036),'skin',hand,10,7,angle=s*.27)
    ellipsoid((s*.379,-.052,.876),(.006,.006,.008),'ink',hand,8,4)
    if side=='L':
        ring=[(.294+.028*cos(i*pi/7),-.071,1.375+.032*sin(i*pi/7)) for i in range(14)]
        tube(ring,.0034,'thread',upper,5,True)
        tube([(.279,-.074,1.350),(.292,-.076,1.403),(.314,-.074,1.351)],.0032,'thread',upper,5)
        tube([(.274,-.074,1.370),(.319,-.074,1.371)],.0027,'thread',upper,5)
    else:
        tube([(s*.25,-.067,1.427),(s*.294,-.069,1.397),(s*.314,-.061,1.355)],.005,'thread',upper)
    tube([(s*.362,-.058,1.11),(s*.391,-.070,1.078),(s*.370,-.063,1.065)],.004,'thread',fore,5)
    for i in range(3): ellipsoid((s*.385,-.065,1.040-i*.018),(.018,.004,.004),'thread',fore,8,5)
    ring_mesh([(s*.119,.017,.125,.067,.069,shin),(s*.119,.013,.228,.077,.076,shin),(s*.118,.012,.378,.077,.091,shin),(s*.115,-.020,.53,.083,.088,{thigh:.47,shin:.53}),(s*.114,-.012,.61,.089,.096,{thigh:.88,shin:.12}),(s*.111,.003,.757,.098,.106,thigh),(s*.107,.012,.915,.104,.121,{thigh:.8,'hips':.2}),(s*.103,.013,.987,.096,.111,{'hips':.55,thigh:.45})],20,'pants')
    tube([(s*.194,-.035,.865),(s*.196,-.056,.815),(s*.155,-.083,.763)],.004,'thread',thigh)
    for i in range(5):
        ellipsoid((s*(.157+.012*sin(i*.5)),-.117,.88-i*.025),(.006,.004,.012),'silver',thigh,8,5)
    ellipsoid((s*.120,-.052,.073),(.077,.148,.065),'boot',foot,18,9)
    ellipsoid((s*.120,-.059,.029),(.081,.151,.026),'sole',foot,20,7)
    ellipsoid((s*.120,.005,.103),(.072,.075,.063),'boot',foot,16,8)
    for i in range(3):
        tube([(s*.12-.03,-.085-i*.017,.110-i*.005),(s*.12+.029,-.089-i*.017,.109-i*.005)],.003,'thread',foot,5)

mesh = bpy.data.meshes.new('Samoxic provisional surface')
mesh.from_pydata(vertices, [], faces)
mesh.update()
surface_classes = [
    ('Fabric',.84,0,{'hood','tee','pants','sole','cap','red','thread','ink'}),
    ('Leather',.55,.05,{'jacket','leather_trim','boot','hair','hair_tip'}),
    ('Skin',.70,0,{'skin','skin_dark','lips','eye'}),
    ('Metals',.40,.66,{'metal','silver'}),
    ('Lenses',.25,.31,{'lens'}),
]
class_by_swatch={}
for index,(name,roughness,metallic,swatches) in enumerate(surface_classes):
    surface=bpy.data.materials.new(name)
    surface.use_nodes=True
    nodes=surface.node_tree.nodes
    shader=nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value=roughness
    shader.inputs['Metallic'].default_value=metallic
    tint=nodes.new('ShaderNodeVertexColor')
    tint.layer_name='Swatch'
    surface.node_tree.links.new(tint.outputs['Color'],shader.inputs['Base Color'])
    mesh.materials.append(surface)
    for swatch in swatches:
        class_by_swatch[swatch]=index
color_attribute=mesh.color_attributes.new(name='Swatch',type='BYTE_COLOR',domain='CORNER')
uv_map=mesh.uv_layers.new(name='Material UV')
swatch_names=list(materials)
for polygon,index in zip(mesh.polygons,slots):
    swatch=swatch_names[index]
    polygon.material_index=class_by_swatch[swatch]
    polygon.use_smooth=True
    tint=materials[swatch].diffuse_color
    for i in polygon.loop_indices:
        vertex=mesh.loops[i].vertex_index
        # Subtle material variation follows the surface rather than screen lighting.
        x,y,z=vertices[vertex]
        noise=1+.11*sin(z*96+x*23)*sin(y*79)+.065*sin(y*172+x*91)
        if swatch in ('jacket','pants','hood'):
            noise+=.15*sin(z*46+sin(x*38)*2.5)*cos(y*27)
        color_attribute.data[i].color=(*(channel*noise for channel in tint[:3]),1)
        uv_map.data[i].uv=uv[vertex]
bm=bmesh.new(); bm.from_mesh(mesh); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(mesh); bm.free()
model = bpy.data.objects.new('Samoxic v0.2 reference sculpt',mesh)
bpy.context.collection.objects.link(model)
model.parent = rig
for bone in arm.bones:
    if bone.use_deform:
        model.vertex_groups.new(name=bone.name)
for i, groups in enumerate(weights):
    for name, value in groups.items():
        model.vertex_groups[name].add([i],value,'REPLACE')
modifier=model.modifiers.new('FTHQ skin deformation','ARMATURE')
modifier.object=rig

def bone_rot(name, x=0, y=0, z=0):
    pb=rig.pose.bones[name]
    local=pb.bone.matrix_local.to_quaternion().inverted()
    pb.rotation_quaternion=Quaternion(local @ Vector((1,0,0)), radians(x)) @ Quaternion(local @ Vector((0,1,0)), radians(y)) @ Quaternion(local @ Vector((0,0,1)), radians(z))
def hips_offset(y,z):
    pb=rig.pose.bones['hips']
    pb.location=pb.bone.matrix_local.to_quaternion().inverted() @ Vector((0,y,z))
def planted_leg(side,phase,stance,travel,hip_z,bob,run=False):
    forward=travel*.5
    if phase<stance:
        p=phase/stance
        y=-forward+travel*p
        ankle=.110
        toe=-8*max(0,(p-.85)/.15)
    else:
        p=(phase-stance)/(1-stance)
        blend=p*p*(3-2*p)
        y=forward-travel*blend
        ankle=.110+(.208 if run else .103)*sin(pi*p)**1.25
        toe=13*sin(pi*p)
    upper,lower=.442,.425
    dz=.968+hip_z+bob-ankle
    distance=min(upper+lower-.003,max(.1,hypot(y,dz)))
    knee=acos(max(-1,min(1,(distance*distance-upper*upper-lower*lower)/(2*upper*lower))))
    thigh=atan2(y,dz)-atan2(lower*sin(knee),upper+lower*cos(knee))
    bone_rot('thigh_'+side,degrees(thigh)+2.4)
    bone_rot('shin_'+side,degrees(knee)-5.9)
    bone_rot('foot_'+side,toe-degrees(thigh+knee)+3.5)

def smooth(value):
    t=max(0,min(1,value))
    return t*t*(3-2*t)

def pose(name,u):
    theta=2*pi*u
    swing=sin(theta)
    stride = {'walk':32,'run':45,'injured_walk':22,'flashlight_walk':29,'start':24,'stop':24}.get(name,0)
    if name=='start': stride*=u
    if name=='stop': stride*=1-u
    if name in ['walk','run','injured_walk','flashlight_walk']:
        run=name=='run'
        stance=.46 if run else .57
        travel={'walk':.84,'run':.99,'injured_walk':.72,'flashlight_walk':.81}[name]
        hip_z=-.115 if run else -.086
        bob=(.046 if run else .023)*cos(theta*2)
        hips_offset(0,hip_z+bob)
        bone_rot('hips',1.2,0,3.2*swing)
        bone_rot('chest',8 if run else 3,2*swing,-4.5*swing)
        bone_rot('head',-2 if run else -1,0,swing)
        for side,d in [('L',1),('R',-1)]:
            planted_leg(side,(u+(0 if d==1 else .5))%1,stance,travel*(.84 if name=='injured_walk' and d==1 else 1),hip_z,bob,run)
            bone_rot('upper_arm_'+side,d*(29 if run else 20)*swing,0,-3*d)
            bone_rot('forearm_'+side,-27 if run else -12,0,0)
    elif stride:
        hips_offset(0,-.018+.025*(1-cos(theta*2)))
        bone_rot('chest',9 if name=='run' else 3,0,5*swing)
        for side,d in [('L',1),('R',-1)]:
            v=d*swing
            bone_rot('thigh_'+side,-stride*v,0,0)
            bone_rot('shin_'+side,max(0,cos(theta)*d)*stride*.88,0,0)
            bone_rot('foot_'+side,9*v,0,0)
            bone_rot('upper_arm_'+side,v*stride*.69,0,0)
            bone_rot('forearm_'+side,-18 if name=='run' else -9,0,0)
    else:
        hips_offset(0,.003*sin(theta))
        bone_rot('chest',1.3*sin(theta))
        bone_rot('head',1.2*cos(theta),0,2*sin(theta))
    if name in ['flashlight_hold','flashlight_walk']:
        bone_rot('upper_arm_R',-46,3,-4)
        bone_rot('forearm_R',-41)
        bone_rot('hand_R',3)
    if name.startswith('injured'):
        bone_rot('chest',12,8,-6)
        bone_rot('upper_arm_L',-51,0,7)
        bone_rot('forearm_L',-52,0,8)
    if name in ['search','repair','switch','pickup','heal','sam_burn_container']:
        value=smooth(min(u*7,(1-u)*7)) if name!='repair' else 1
        reach={'search':57,'repair':41,'switch':72,'pickup':61,'heal':58,'sam_burn_container':68}[name]
        bend={'search':24,'repair':14,'switch':3,'pickup':25,'heal':9,'sam_burn_container':16}[name]
        if name=='sam_burn_container':
            reach=21+22*smooth((u-.13)/.21)+25*smooth((u-.38)/.24)
            bend=5+16*smooth((u-.37)/.24)
        crouch={'search':33,'repair':17,'switch':1,'pickup':39,'heal':7,'sam_burn_container':32}[name]*value
        hips_offset(0,-.86*(1-cos(radians(crouch))))
        bone_rot('chest',bend*value)
        bone_rot('head',17*value)
        for side,d in [('L',1),('R',-1)]:
            active=side=='R' or name in ['search','repair','heal']
            bone_rot('thigh_'+side,-crouch)
            bone_rot('shin_'+side,2*crouch)
            bone_rot('foot_'+side,-crouch)
            if active:
                bone_rot('upper_arm_'+side,-(reach+swing*7*d)*value,0,-d*6*value)
                bone_rot('forearm_'+side,-(26+swing*11*d)*value)
                bone_rot('hand_'+side,-7*value)
    if name=='crawl':
        hips_offset(0,-.575+sin(theta*2)*.022)
        bone_rot('hips',25)
        bone_rot('spine',24)
        bone_rot('chest',23)
        bone_rot('head',-39)
        for side,d in [('L',1),('R',-1)]:
            v=swing*d
            bone_rot('thigh_'+side,-74+7*v)
            bone_rot('shin_'+side,154-7*v)
            bone_rot('foot_'+side,-75)
            bone_rot('upper_arm_'+side,-27+26*v)
            bone_rot('forearm_'+side,-27-19*v)
    if name=='turn':
        bone_rot('chest',0,0,14*swing)
        bone_rot('head',0,0,10*swing)

duration={'idle':2,'walk':.60,'run':.54,'start':.24,'stop':.20,'turn':.45,'injured_idle':2,'injured_walk':.75,'crawl':1.05,'search':1.8,'switch':.7,'repair':1.1,'pickup':.8,'heal':1.45,'flashlight_hold':1.6,'flashlight_walk':.60,'sam_burn_container':2.15}
rig.animation_data_create()
for name, seconds in duration.items():
    action=bpy.data.actions.new(name)
    action.use_fake_user=True
    rig.animation_data.action=action
    frames=round(seconds*30)
    for f in sorted(set(range(0,frames+1,2))|{frames}):
        for pb in rig.pose.bones:
            pb.rotation_mode='QUATERNION'
            pb.rotation_quaternion=(1,0,0,0)
            pb.location=(0,0,0)
        pose(name,f/frames)
        for pb in rig.pose.bones:
            if pb.bone.use_deform:
                pb.keyframe_insert(data_path='rotation_quaternion',frame=f+1,group=pb.name)
                if pb.name=='hips':
                    pb.keyframe_insert(data_path='location',frame=f+1,group=pb.name)
    rig.animation_data.action=None
    track=rig.animation_data.nla_tracks.new()
    track.name=name
    track.strips.new(name,1,action)
    track.mute=True

for pb in rig.pose.bones:
    pb.rotation_quaternion=(1,0,0,0); pb.location=(0,0,0)
bpy.context.scene.render.fps=30
bpy.context.scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True); model.select_set(True)
bpy.context.view_layer.objects.active=rig
if LOD == 0:
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'production/samoxic-provisional.blend'))
for track in rig.animation_data.nla_tracks:
    track.mute=False
filename = 'samoxic.glb' if LOD == 0 else f'samoxic-lod{LOD}.glb'
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/assets'/filename),export_format='GLB',
    use_selection=True,export_animation_mode='NLA_TRACKS',export_force_sampling=True,
    export_anim_slide_to_zero=True,export_skins=True,export_nla_strips=True)
mesh.calc_loop_triangles()
print('Hero surface triangle count',len(mesh.loop_triangles))
