"""UV-mapped surface construction and Blender GLB export for the approval slice."""
from pathlib import Path
from math import sin, cos, pi
import bpy
import bmesh
from mathutils import Vector


def rgb(code):
    raw = bytes.fromhex(code.strip('#'))
    def linear(channel):
        value=channel/255
        return value/12.92 if value<.04045 else ((value+.055)/1.055)**2.4
    return tuple(linear(c) for c in raw)


def pbr(name, color, roughness=.62, metallic=0, maps=None):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*rgb(color),1)
    mat.use_nodes=True
    nodes,links=mat.node_tree.nodes,mat.node_tree.links
    bsdf=nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=mat.diffuse_color
    bsdf.inputs['Roughness'].default_value=roughness
    bsdf.inputs['Metallic'].default_value=metallic
    for kind, path in (maps or {}).items():
        image=bpy.data.images.load(str(path),check_existing=True)
        if kind!='color':
            image.colorspace_settings.name='Non-Color'
        node=nodes.new('ShaderNodeTexImage');node.image=image
        if kind=='color':
            links.new(node.outputs['Color'],bsdf.inputs['Base Color'])
        elif kind=='normal':
            normal=nodes.new('ShaderNodeNormalMap')
            normal.inputs['Strength'].default_value=.6
            links.new(node.outputs['Color'],normal.inputs['Color'])
            links.new(normal.outputs[0],bsdf.inputs['Normal'])
        else:
            links.new(node.outputs['Color'],bsdf.inputs['Roughness'])
    return mat


def active(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active=obj


def smoothstep(a,b,value):
    t=min(1,max(0,(value-a)/(b-a)))
    return t*t*(3-2*t)


class Surface:
    def __init__(self):
        self.points=[]
        self.faces=[]
        self.uvs=[]
        self.weights=[]
        self.materials=[]

    def point(self,co,uv,weight):
        self.points.append(co)
        self.uvs.append(uv)
        self.weights.append({weight:1} if isinstance(weight,str) else weight)
        return len(self.points)-1

    def face(self,ids,material):
        self.faces.append(tuple(ids))
        self.materials.append(material)

    def loft(self,levels,material,segments,form,closed=True):
        """Cut a panel from a set of garment cross sections."""
        rows=[]
        for row,level in enumerate(levels):
            v=row/(len(levels)-1)
            rows.append([self.point(*form(level,j/segments,v)) for j in range(segments+1)])
        for low,high in zip(rows,rows[1:]):
            for i in range(segments):
                self.face((low[i],low[i+1],high[i+1],high[i]),material)
        if closed:
            self.face(rows[-1][:-1],material)
            self.face(reversed(rows[0][:-1]),material)
        return rows

    def tube(self,points,radii,material,weights,sides=7,flat=1,loop=False):
        points=list(map(Vector,points))
        rows=[]
        for i,origin in enumerate(points):
            previous=points[(i-1)%len(points)] if loop or i else points[0]
            following=points[(i+1)%len(points)] if loop or i+1<len(points) else points[-1]
            direction=(following-previous).normalized()
            tangent=direction.cross(Vector((0,1,0)))
            if tangent.length<.01:
                tangent=direction.cross(Vector((1,0,0)))
            tangent.normalize()
            normal=direction.cross(tangent)
            weight=weights[i] if isinstance(weights,list) else weights
            rows.append([self.point(origin + radii[i]*(tangent*cos(u*2*pi/sides)+normal*flat*sin(u*2*pi/sides)),
                         (u/sides,i/max(len(points)-1,1)),weight) for u in range(sides+1)])
        pairs=list(zip(rows,rows[1:]))
        if loop:
            pairs.append((rows[-1],rows[0]))
        for before,after in pairs:
            for j in range(sides):
                self.face((before[j],before[j+1],after[j+1],after[j]),material)
        if not loop:
            self.face(reversed(rows[0][:-1]),material)
            self.face(rows[-1][:-1],material)

    def object(self,name,rig=None):
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.points,[],self.faces)
        mesh.update()
        slots=list(dict.fromkeys(self.materials))
        for mat in slots:
            mesh.materials.append(mat)
        uv=mesh.uv_layers.new(name='SurfaceUV')
        for poly,mat in zip(mesh.polygons,self.materials):
            poly.material_index=slots.index(mat)
            poly.use_smooth=len(poly.vertices)==4
            for loop in poly.loop_indices:
                uv.data[loop].uv=self.uvs[mesh.loops[loop].vertex_index]
        if rig is None:
            edit=bmesh.new();edit.from_mesh(mesh)
            bmesh.ops.remove_doubles(edit,verts=list(edit.verts),dist=.000003)
            bmesh.ops.recalc_face_normals(edit,faces=list(edit.faces))
            edit.to_mesh(mesh)
            edit.free()
        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
        if rig:
            groups={bone:obj.vertex_groups.new(name=bone) for bone in sorted({g for w in self.weights for g in w})}
            for index,weights in enumerate(self.weights):
                for group,value in weights.items():
                    groups[group].add([index],value,'REPLACE')
            obj.parent=rig
            modifier=obj.modifiers.new('Shared game rig','ARMATURE')
            modifier.object=rig
        return obj


def export(path,objects,animations=False):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True,
                             export_animations=animations, export_image_format='JPEG', export_jpeg_quality=88)


def save_source(path):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True)
