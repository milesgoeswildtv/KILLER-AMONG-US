"""Author the 24 review meshes on the production humanoid skeleton.

Run with Blender 4.3, optionally passing the source delivery directory after --.
No image projection is used. Outfits, face forms and accessories are editable weighted geometry.
"""
import bpy
import bmesh
from math import cos, pi, sin
from mathutils import Vector
from pathlib import Path
import runpy
import sys

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent.parent
CAST = runpy.run_path(str(HERE / "roster-design.py"))["CAST"]
OUTPUT = PROJECT / "public/assets/roster-rigs"
OUTPUT.mkdir(parents=True, exist_ok=True)
SOURCE = Path(sys.argv[sys.argv.index("--") + 1]).resolve() if "--" in sys.argv else None
if SOURCE:
    SOURCE.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.open_mainfile(filepath=str(PROJECT / "production/samoxic-provisional.blend"))
rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
for obj in list(bpy.context.scene.objects):
    if obj != rig:
        bpy.data.objects.remove(obj, do_unlink=True)
for track in rig.animation_data.nla_tracks:
    track.mute = True
for bone in rig.pose.bones:
    bone.matrix_basis.identity()
bpy.context.scene.frame_set(1)
bpy.context.preferences.filepaths.save_version = 0

def srgb(code):
    def linear(channel):
        return channel / 12.92 if channel < .04045 else ((channel + .055) / 1.055) ** 2.4
    return tuple(linear(int(code[pos:pos+2], 16) / 255) for pos in (0, 2, 4))

class Surface:
    def __init__(self, palette, resolution):
        self.palette = {key: srgb(code) for key, code in palette.items()}
        self.resolution = resolution
        self.verts, self.weights, self.faces, self.colors = [], [], [], []

    def vertex(self, co, weight):
        self.verts.append(tuple(co))
        self.weights.append({weight: 1} if isinstance(weight, str) else weight)
        return len(self.verts) - 1

    def poly(self, corners, color):
        self.faces.append(tuple(corners))
        self.colors.append(color)

    def rings(self, levels, color, sides=14, folds=0, aperture=pi):
        sides=max(6,round(sides*self.resolution))
        rows = []
        closed = aperture >= pi
        for i, (x, y, z, rx, ry, weight) in enumerate(levels):
            row = []
            for j in range(sides):
                angle = -aperture + 2 * aperture * j / (sides if closed else sides - 1)
                fold = 1 + folds*(.65*sin(5*angle+i*1.65)+.35*cos(9*angle-i*.7))
                row.append(self.vertex((x+rx*sin(angle)*fold, y+ry*cos(angle)*fold, z), weight))
            rows.append(row)
        for lower, upper in zip(rows, rows[1:]):
            for j in range(sides if closed else sides-1):
                k = (j+1) % sides
                self.poly((lower[j],upper[j],upper[k],lower[k]), color)
        if closed:
            self.poly(reversed(rows[0]), color)
            self.poly(rows[-1], color)
        return rows

    def oval(self, center, radius, color, bone, sides=10, rows=6, tilt=0):
        x,y,z = center
        rx,ry,rz = radius
        levels=[]
        rows=max(4,round(rows*self.resolution))
        for i in range(rows+1):
            angle=pi*i/rows
            cross=max(.025,sin(angle))
            h=-rz*cos(angle)
            levels.append((x+h*sin(tilt),y,z+h*cos(tilt),rx*cross,ry*cross,bone))
        self.rings(levels,color,sides)

    def cord(self, points, radius, color, bone, sides=6, loop=False):
        sides=max(4,round(sides*self.resolution))
        points=list(map(Vector,points))
        rows=[]
        for i,p in enumerate(points):
            a=points[(i-1)%len(points)] if i or loop else p
            b=points[(i+1)%len(points)] if i+1<len(points) or loop else p
            forward=(b-a).normalized()
            across=forward.cross(Vector((0,1,0)))
            if across.length<.01:
                across=forward.cross(Vector((1,0,0)))
            across.normalize()
            other=forward.cross(across)
            rows.append([self.vertex(p+radius*(across*cos(j*2*pi/sides)+other*sin(j*2*pi/sides)),bone)
                         for j in range(sides)])
        span=len(rows) if loop else len(rows)-1
        for i in range(span):
            a,b=rows[i],rows[(i+1)%len(rows)]
            for j in range(sides):
                k=(j+1)%sides
                self.poly((a[j],a[k],b[k],b[j]),color)
        if not loop:
            self.poly(reversed(rows[0]),color)
            self.poly(rows[-1],color)

    def box(self, center, size, color, bone):
        x,y,z=center
        a,b,c=(value/2 for value in size)
        ids=[self.vertex((x+sx*a,y+sy*b,z+sz*c),bone)
             for sx,sy,sz in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
        for quad in ((0,3,2,1),(4,5,6,7),(0,1,5,4),(3,7,6,2),(0,4,7,3),(1,2,6,5)):
            self.poly([ids[i] for i in quad],color)

    def mesh(self, name):
        data=bpy.data.meshes.new(name)
        data.from_pydata(self.verts,[],self.faces)
        data.update()
        for mat in SURFACES:
            data.materials.append(mat)
        paint=data.color_attributes.new(name="Tailoring",type="BYTE_COLOR",domain="CORNER")
        for face,key in zip(data.polygons,self.colors):
            finish=2 if key=="steel" else 1 if key in {"skin","inner","lips"} else 0
            face.material_index=finish
            face.use_smooth=key not in {"steel","tag"}
            base=self.palette[key]
            for corner in face.loop_indices:
                x,y,z=self.verts[data.loops[corner].vertex_index]
                pattern=1+.13*sin(z*74+x*26)*cos(y*75)+.09*sin(z*39+sin(x*51))
                paint.data[corner].color=(*(min(1,c*pattern) for c in base),1)
        authored=bmesh.new()
        authored.from_mesh(data)
        bmesh.ops.recalc_face_normals(authored,faces=authored.faces)
        authored.to_mesh(data)
        authored.free()
        obj=bpy.data.objects.new(name,data)
        bpy.context.collection.objects.link(obj)
        obj.parent=rig
        groups={name:obj.vertex_groups.new(name=name) for name in sorted({group for weights in self.weights for group in weights})}
        for i,weights in enumerate(self.weights):
            for group,value in weights.items():
                groups[group].add([i],value,"REPLACE")
        mod=obj.modifiers.new("Humanoid skin","ARMATURE")
        mod.object=rig
        data.calc_loop_triangles()
        return obj

def material(name, rough, metal):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    nodes=mat.node_tree.nodes
    bsdf=nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value=rough
    bsdf.inputs["Metallic"].default_value=metal
    color=nodes.new("ShaderNodeVertexColor")
    color.layer_name="Tailoring"
    mat.node_tree.links.new(color.outputs["Color"],bsdf.inputs["Base Color"])
    return mat

SURFACES=[material("Costume",.64,.04),material("Complexion",.72,0),material("Fittings",.40,.66)]

def head(s, ident, look, coat):
    jaw=look["jaw"]
    s.rings([(0,-.025,1.592,.049*jaw,.044,"head"),(0,-.037,1.621,.066*jaw,.062,"head"),
             (0,-.024,1.66,.077*jaw,.075,"head"),(0,-.012,1.70,.087,.088,"head"),
             (0,0,1.747,.090,.09,"head"),(0,.008,1.793,.077,.084,"head"),
             (0,.014,1.829,.050,.059,"head"),(0,.017,1.84,.016,.030,"head")],"skin",20)
    s.oval((0,-.092,1.697),(.021*jaw,.023,.038),"skin","head",10,7)
    s.oval((0,-.113,1.678),(.017*jaw,.014,.010),"skin","head")
    s.oval((0,-.104,1.642),(.025*jaw,.007,.005),"lips","head")
    cut=look["cut"]
    for side in (-1,1):
        s.oval((side*.089,0,1.686),(.018,.024,.028),"skin","head")
        s.oval((side*.100,-.012,1.685),(.006,.013,.016),"inner","head")
        s.oval((side*.039,-.091,1.711),(.023,.010,.008),"ivory","head")
        s.oval((side*.039,-.101,1.710),(.009,.002,.007),"dark","head",8)
        s.cord([(side*.015,-.100,1.730),(side*.045,-.101,1.734),(side*.070,-.083,1.729)],.0035,"hair","head")
        if look.get("glasses"):
            shade=look["glasses"]=="shades"
            if shade:
                s.oval((side*.041,-.105,1.712),(.039,.008,.018),"lenses","head",12,5)
            else:
                rim=[(side*.041+.034*cos(i*pi/5),-.108,1.712+.017*sin(i*pi/5)) for i in range(10)]
                s.cord(rim,.0026,"steel","head",5,True)
            s.cord([(side*.008,-.110,1.717),(side*.045,-.109,1.725),(side*.082,-.094,1.723),
                    (side*.099,.009,1.703)],.0026,"steel","head",5)
    if look.get("beard"):
        style=look["beard"]
        s.oval((0,-.087,1.618),(.033 if style=="chin" else .052,.025,.014 if style=="trim" else .026),"hair","head",12,6)
        s.cord([(-.020,-.103,1.651),(0,-.115,1.653),(.020,-.103,1.651)],.0035,"hair","head")
        if style=="full":
            for side in (-1,1):
                s.oval((side*.051,-.068,1.640),(.029,.028,.035),"hair","head",9)
    if cut in {"wave","long","curl","shag"}:
        s.rings([(0,.032,1.53,.099,.046,"head"),(0,.032,1.63,.104,.078,"head"),
                 (0,.018,1.77,.105,.102,"head"),(0,.019,1.822,.085,.100,"head"),
                 (0,.025,1.848,.046,.060,"head")],"hair",18,.06,2.02)
        length={"wave":.27,"long":.29,"curl":.21,"shag":.19}[cut]
        for side in (-1,1):
            for i in range(7):
                x=side*(.050+i*.008)
                y=-.053+i*.019
                strand=[]
                for k in range(6):
                    t=k/5
                    strand.append((x+side*(.038*t+.008*sin(t*12+i)),y+.055*t,1.812-t*length-.020*sin(i)))
                s.cord(strand,.014 if cut=="curl" else .010,"hairlight" if i in (1,5) else "hair","head",5)
            if ident in {"queenpin","raven","toxicologist"}:
                s.oval((side*.098,-.015,1.658),(.008,.011,.017),"steel","head",8,5)
    elif cut!="mask":
        s.oval((0,.017,1.800),(.093,.096,.053 if cut=="swept" else .042),"hair","head",16,8)
        ridge={"swept":.071,"slick":.040,"fade":.037,"cap":.018}[cut]
        for i in range(8):
            x=(i-3.5)*.019
            s.oval((x-.015,-.053,1.818+ridge*.38-abs(x)*.17),(.025,.051,ridge*.47),
                   "hairlight" if i%3==0 else "hair","head",8,5,tilt=-.30)
        if cut=="cap":
            s.oval((0,.013,1.807),(.103,.104,.055),"coat","head",16,7)
            s.oval((.014,-.105,1.807),(.095,.069,.009),"dark","head",14,5)
            s.box((0,-.088,1.826),(.028,.008,.018),"tag","head")
    if cut=="mask" or coat=="onesie":
        hood="coat" if cut=="mask" else "lining"
        edges=s.rings([(0,.023,1.49,.144,.110,"chest"),(0,.025,1.59,.132,.117,"neck"),
                       (0,.016,1.68,.123,.143,"head"),(0,.005,1.78,.121,.129,"head"),
                       (0,-.004,1.851,.086,.105,"head"),(0,.010,1.89,.028,.066,"head")],
                      hood,18,.045,2.48)
        for edge in (0,-1):
            s.cord([s.verts[row[edge]] for row in edges[2:]],.006,"trim","head")
        if cut=="mask":
            s.rings([(0,-.035,1.600,.047,.067,"head"),(0,-.052,1.648,.073,.067,"head"),
                     (0,-.044,1.693,.078,.077,"head")],"dark",14,.035)
        else:
            for side in (-1,1):
                s.oval((side*.101,.022,1.895),(.042,.035,.062),"lining","head",15,8,tilt=side*.60)
                s.oval((side*.169,.006,1.846),(.041,.031,.126),"coat","head",15,8,tilt=-side*.65)
                s.oval((side*.179,-.020,1.851),(.025,.010,.096),"ivory","head",12,7,tilt=-side*.65)

def torso(s, ident, coat, bottom):
    feminine=ident in {"queenpin","hellbunny","raven","toxicologist"}
    base_z=1.09 if coat in {"crop","lab","harness","bolero"} else .962
    hip=.173 if feminine else .188
    waist=.132 if feminine else .168
    shoulder=.207 if feminine else .237
    shirt="ivory" if ident in {"queenpin","hellbunny","wildcard","disruptor"} else "dark"
    if coat=="onesie":
        shirt="lining"
        base_z=.919
    s.oval((0,0,1.547),(.064,.067,.092),"skin","neck")
    s.rings([(0,.008,.835,hip*.86,.103,"hips"),(0,.011,.937,hip,.119,"hips"),
             (0,.010,1.015,hip*.97,.116,"hips")],"pants",16,.035)
    skin_panel=coat in {"crop","harness","bolero"}
    s.rings([(0,.006,.952,hip*.92,.109,"hips"),(0,.003,1.110,waist*.95,.104,"spine"),
             (0,-.005,1.322,shoulder*.91,.126,"chest"),(0,.011,1.459,shoulder,.111,"chest"),
             (0,.016,1.509,.107,.081,"chest")],"skin" if skin_panel else shirt,20)
    if coat in {"crop","harness","bolero","lab"}:
        s.oval((0,-.059,1.290),(.154,.085,.109),shirt,"chest",16,8)
    sleeves=coat not in {"vest","harness"}
    opening=pi if coat in {"onesie","hoodie","shirt"} else 2.68
    panels=s.rings([(0,.024,base_z,hip+.021,.120,"hips" if base_z<1 else "spine"),
                    (0,.027,1.15,waist+.017,.123,{"hips":.18,"spine":.82}),
                    (0,.025,1.326,shoulder*.96,.149,{"spine":.18,"chest":.82}),
                    (0,.020,1.453,shoulder+.009,.129,"chest"),(0,.022,1.521,.114,.095,"chest")],
                  "coat",22,.08,opening)
    if opening != pi:
        for edge in (0,-1):
            s.cord([s.verts[row[edge]] for row in panels[2:]],.009,"trim","chest")
            s.cord([s.verts[row[edge]] for row in panels[:3]],.006,"dark","spine")
    else:
        s.cord([(0,-.107,base_z),(0,-.127,1.19),(0,-.132,1.38),(0,-.100,1.498)],.005,"trim","spine")
    if coat=="onesie":
        s.oval((0,-.103,1.165),(.119,.032,.228),"ivory","spine",18,9)
    elif coat!="harness":
        for side in (-1,1):
            s.cord([(side*.070,-.072,1.512),(side*.133,-.119,1.463),(side*.093,-.128,1.396),
                    (side*.118,-.137,1.367),(side*.078,-.140,1.280)],.007,"trim","chest")
            s.box((side*.124,-.128,1.208),(.072,.014,.040),"dark","spine")
            for j in range(3):
                s.oval((side*.071,-.144,1.374-j*.052),(.008,.004,.009),"steel","chest",7,4)
    if coat!="onesie":
        s.rings([(0,.008,.987,hip+.008,.122,"hips"),(0,.008,1.017,hip+.007,.121,"hips")],"dark",18)
        s.box((0,-.121,1.002),(.048,.020,.025),"steel","hips")
        s.cord([(-.078,-.066,1.507),(-.058,-.120,1.443),(0,-.132,1.405),(.061,-.115,1.442),(.081,-.064,1.504)],.003,"steel","chest")
        for side in (-1,1):
            s.cord([(side*.134,-.100,1.019),(side*.178,-.102,.954),(side*.188,-.069,.923),
                    (side*.191,.006,.968)],.004,"steel","hips")
    if bottom in {"drape","ritual","cape"} or coat=="trench":
        hem=.28 if bottom=="cape" else .44 if bottom=="ritual" else .64
        for side in (-1,1):
            # Split panels move with the corresponding leg instead of one rigid skirt cage.
            for lining in (False,True):
                offset=-.009 if lining else 0
                for i in range(5):
                    a=i*pi/4
                    b=(i+1)*pi/4
                    def panel(theta,z,spread,depth,w):
                        return s.vertex((side*(.032+spread*sin(theta)),offset+depth*cos(theta),z),w)
                    thigh="thigh_L" if side==1 else "thigh_R"
                    points=[panel(a,.986,.168,.127,"hips"),panel(b,.986,.168,.127,"hips"),
                            panel(b,.73,.209,.163,{"hips":.57,thigh:.43}),panel(a,.73,.209,.163,{"hips":.57,thigh:.43}),
                            panel(a,hem+.09*abs(cos(a)),.29,.20,thigh),panel(b,hem+.09*abs(cos(b)),.29,.20,thigh)]
                    s.poly(points[:4],"lining" if lining else "coat")
                    s.poly([points[i] for i in (3,2,5,4)],"lining" if lining else "coat")
    return sleeves

def limbs(s, ident, coat, bottom, sleeves):
    for sign, side in ((1,"L"),(-1,"R")):
        upper,fore,hand,fingers=(x+"_"+side for x in ("upper_arm","forearm","hand","fingers"))
        thigh,shin,foot=(x+"_"+side for x in ("thigh","shin","foot"))
        padded=coat=="onesie"
        thick=1.22 if padded else .81 if coat in {"bolero","harness","crop"} else 1
        arm_levels=[(.396,-.008,.949,.052,.052,fore),(.385,-.004,1.045,.061,.060,fore),
                    (.367,.005,1.139,.063,.061,fore),(.355,.007,1.185,.069,.064,{fore:.57,upper:.43}),
                    (.328,.006,1.245,.071,.071,upper),(.278,.004,1.374,.079,.079,upper),
                    (.234,.004,1.458,.081,.076,upper),(.222,.003,1.490,.057,.060,upper)]
        points=[(sign*x,y,z,rx*thick,ry*thick,w) for x,y,z,rx,ry,w in arm_levels]
        short=coat in {"shirt","vest","harness","bolero","moto","lab"}
        s.rings(points,"skin" if short else "coat",14,.09 if not short else .025)
        if sleeves and short:
            s.rings([(x,y,z,rx*1.09,ry*1.07,w) for x,y,z,rx,ry,w in points[2:]],"coat",14,.075)
        if coat=="varsity":
            s.rings([(x,y,z,rx*1.03,ry*1.03,w) for x,y,z,rx,ry,w in points],"trim",14,.04)
        if sleeves:
            s.cord([(sign*.238,-.071,1.449),(sign*.293,-.069,1.363),(sign*.337,-.066,1.247)],.006,"trim",upper)
            s.oval((sign*.391,-.01,.981),(.057*thick,.058*thick,.016),"trim",fore,10,5)
        glove=coat in {"onesie","corset","moto","trench"} or (ident=="raven" and bottom=="combat")
        s.oval((sign*.414,-.025,.880),(.057 if padded else .040,.044 if padded else .030,.064),"coat" if padded else "dark" if glove else "skin",hand,12,7)
        for j in range(4):
            s.oval((sign*.418+(j-1.5)*.015,-.033,.844-.004*abs(1.5-j)),
                   (.011,.012,.032),"coat" if padded else "dark" if glove else "skin",fingers,8,5)
            if padded:
                s.oval((sign*.418+(j-1.5)*.019,-.062,.870),(.008,.007,.010),"trim",hand,8,5)
        s.oval((sign*.376,-.040,.880),(.013,.017,.034),"coat" if padded else "skin",hand,9,6,tilt=sign*.24)
        width={"wide":1.28,"plush":1.26,"cargo":1.14,"ripped":1.06,"slack":1.07}.get(bottom,1)
        points=[(sign*.119,.014,.115,.067*width,.073*width,shin),
                (sign*.120,.015,.234,.076*width,.079*width,shin),
                (sign*.119,.010,.375,.078*width,.082*width,shin),
                (sign*.115,-.019,.531,.083*width,.092*width,{shin:.54,thigh:.46}),
                (sign*.113,-.012,.613,.088,.098,thigh),
                (sign*.111,.004,.742,.096,.108,thigh),
                (sign*.108,.013,.906,.102,.118,thigh),
                (sign*.105,.013,.986,.095,.111,{"hips":.53,thigh:.47})]
        bare=bottom in {"skirt","combat"}
        s.rings(points,"skin" if bare else "pants",16,.03 if bare else .105)
        if bare:
            s.rings(points[5:],"pants",16,.065)
            if bottom=="combat":
                s.rings(points[:4],"dark",14,.06)
            s.cord([(sign*.115,-.079,.566),(sign*.173,-.044,.566),(sign*.184,.053,.566)],.009,"trim",shin)
        if bottom=="skirt" and sign==1:
            s.rings([(0,.020,.769,.224,.139,"hips"),(0,.020,.853,.196,.124,"hips"),
                     (0,.019,.998,.173,.117,"hips")],"coat",20,.09)
        if bottom in {"cargo","ripped"}:
            s.box((sign*.188,-.077,.765),(.082,.065,.108),"coat",thigh)
            s.box((sign*.188,-.107,.800),(.081,.016,.021),"trim",thigh)
            s.box((sign*.204,-.114,.772),(.014,.012,.023),"steel",thigh)
            for j in range(3):
                s.cord([(sign*.125,-.098,.460+j*.035),(sign*.155,-.091,.469+j*.035),
                        (sign*.18,-.075,.485+j*.035)],.004,"trim",shin)
        footsize=.078 if ident!="hellbunny" else .082
        trainers=bottom=="wide" or ident in {"hellbunny","delinquent","opportunist","firestarter"}
        feet="coat" if padded else "dark"
        s.oval((sign*.120,-.054,.072),(footsize,.137,.069),feet,foot,15,8)
        s.oval((sign*.120,-.060,.028),(footsize+.006,.142,.023),"ivory" if trainers else "sole",foot,15,6)
        s.oval((sign*.120,-.007,.126),(.068,.076,.072),feet,foot,12,7)
        for j in range(3):
            s.cord([(sign*.120-.033,-.105+j*.015,.104+j*.007),(sign*.120+.033,-.106+j*.015,.104+j*.007)],
                   .0034,"trim" if trainers else "sole",foot,5)

def details(s, ident, role):
    right="equipment_R"; left="equipment_L"
    # Role equipment is mounted to hands; small flair follows the pelvis.
    if ident in {"raven","toxicologist","disruptor"}:
        for j in range(3):
            x=.137+j*.021
            s.cord([(x,-.097,.967),(x,-.098,.893)],.007,"trim","hips")
            s.box((x,-.096,.964),(.017,.019,.012),"steel","hips")
    if ident=="hellbunny" and role=="survivor":
        s.cord([(.179,-.099,.988),(.185,-.121,.932)],.003,"steel","hips")
        s.oval((.185,-.123,.911),(.018,.014,.023),"ivory","hips")
        s.oval((.176,-.123,.937),(.006,.006,.017),"trim","hips")
        s.oval((.192,-.123,.937),(.006,.006,.017),"trim","hips")
    if ident=="opportunist":
        s.cord([(.12,-.099,1.006),(.16,-.101,.940),(.20,-.083,.937)],.004,"steel","hips")
        if role=="survivor":
            s.oval((.202,-.081,.930),(.022,.008,.022),"steel","hips")
    if role!="killer":
        return
    x=-.415
    if ident in {"occultist","queenpin"}:
        for hand,bone in [(x,right)]+([(.415,left)] if ident=="queenpin" else []):
            s.cord([(hand,-.064,.850),(hand,-.140,.851)],.012,"dark",bone)
            s.box((hand,-.145,.851),(.057,.016,.019),"steel",bone)
            tip=s.vertex((hand,-.350,.840),bone)
            a=s.vertex((hand-.026,-.149,.851),bone)
            b=s.vertex((hand+.026,-.149,.851),bone)
            c=s.vertex((hand,-.149,.863),bone)
            for face in [(a,b,c),(a,tip,b),(a,c,tip),(c,b,tip)]:
                s.poly(face,"steel")
    elif ident in {"raven","delinquent","disruptor"}:
        length={"raven":.33,"delinquent":.63,"disruptor":.28}[ident]
        color={"raven":"trim","delinquent":"lining","disruptor":"steel"}[ident]
        s.cord([(x,-.07,.859),(x,-.15,.845)],.018,"dark",right)
        s.cord([(x,-.15,.845),(x,-length,.810)],.021 if ident!="delinquent" else .036,color,right,9)
        if ident=="disruptor":
            for drift in (-.022,.022):
                s.cord([(x+drift,-.245,.814),(x+drift,-.325,.811)],.009,"trim",right)
    elif ident in {"remnant","toxicologist"}:
        length=.29 if ident=="remnant" else .136
        s.box((x,-.109,.875),(.062,.101,.054),"dark",right)
        s.cord([(x,-.107,.891),(x,-length,.887)],.025 if ident=="remnant" else .012,
               "steel" if ident=="remnant" else "trim",right,9)
        s.box((x,-.144,.900),(.019,.023,.020),"trim",right)
    elif ident=="ghost":
        for offset in (-.012,0,.012):
            s.box((x+offset,-.101+.4*offset,.866),(.035,.049,.004),"sole",right)
    elif ident=="wildcard":
        s.cord([(x-.035,-.038,.872),(x-.030,-.061,.851),(x+.033,-.060,.851),
                (x+.035,-.033,.872)],.010,"steel",right)
    elif ident=="opportunist":
        s.oval((x,-.096,.870),(.028,.011,.028),"steel",right)
        s.oval((x,-.106,.870),(.017,.006,.017),"ivory",right)
    elif ident=="firestarter":
        s.box((x,-.070,.887),(.026,.025,.060),"steel",right)
        s.box((x,-.070,.919),(.025,.023,.012),"trim",right)

def build_variant(ident,role,look,mobile=False):
    coat,pants,trim,outer,bottom=look[role]
    hair=look["hair"]
    palette=dict(coat=coat,pants=pants,trim=trim,lining=trim,
                 hair=hair,hairlight="724247" if ident=="occultist" else "52413b",
                 skin=look["skin"],inner="98624c",lips="8c4e4d",ivory="d7c3b0",
                 dark="242229",sole="48434a",steel="987d65",tag=trim,lenses="212125")
    if ident=="queenpin" and role=="killer":
        palette["lining"]="9b2339"
    if ident=="hellbunny" and role=="killer":
        palette["ivory"]="efb7bd"
    surface=Surface(palette,.64 if mobile else 1)
    head(surface,ident,look,outer)
    sleeves=torso(surface,ident,outer,bottom)
    limbs(surface,ident,outer,bottom,sleeves)
    details(surface,ident,role)
    name=f"{ident}-{role}"+("-mobile" if mobile else "")
    rig.scale=look["scale"]
    obj=surface.mesh(name)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active=rig
    if SOURCE and not mobile:
        bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE / f"{name}.blend"),compress=True)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT / f"{name}.glb"),export_format="GLB",
        use_selection=True,export_animations=False,export_skins=True,export_vertex_color="MATERIAL")
    print(f"ROSTER {name} {len(obj.data.loop_triangles)} triangles",flush=True)
    mesh=obj.data
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.meshes.remove(mesh)

for ident,look in CAST.items():
    for role in ("survivor","killer"):
        build_variant(ident,role,look)
        build_variant(ident,role,look,mobile=True)
