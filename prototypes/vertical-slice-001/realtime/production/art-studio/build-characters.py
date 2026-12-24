"""Reconstruct four reference variants on MPFB anatomy and the existing game armature."""
from collections import defaultdict
from math import atan2, sin, cos, pi, exp
from pathlib import Path
import sys
import bpy
from mathutils import Vector

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from studio import Surface, active, export, pbr, rgb, save_source, smoothstep
from reference_survivors import reference_features, reference_tailoring

PROJECT=HERE.parents[2]
TEX,OUT,SOURCE=map(Path,sys.argv[sys.argv.index('--')+1:sys.argv.index('--')+4])
ROLES=('queenpin-survivor','queenpin-killer','hellbunny-survivor','hellbunny-killer')
requested=sys.argv[sys.argv.index('--')+4:]
reference='--reference-survivors' in requested
only=[value for value in requested if value!='--reference-survivors']
if reference and (not only or any(not key.endswith('-survivor') for key in only)):
    raise ValueError('Select the Survivor roles explicitly for --reference-survivors')
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

MAP={'Root':'root','pelvis':'hips','spine_01':'spine','spine_02':'spine','spine_03':'chest',
     'neck_01':'neck','head':'head'}
for side in ('l','r'):
    for source,target in [('clavicle','clavicle'),('upperarm','upper_arm'),('lowerarm','forearm'),('hand','hand'),
                          ('thigh','thigh'),('calf','shin'),('foot','foot'),('ball','toe')]:
        MAP[f'{source}_{side}']=f'{target}_{side.upper()}'


def joints(name):
    if name in MAP:
        return name, MAP[name]
    if name.rsplit('_',1)[0].startswith(('thumb','index','middle','ring','pinky')):
        return 'hand_'+name[-1], 'fingers_'+name[-1].upper()
    return None


def convert_anatomy(queen,killer,rig):
    details=TargetService.get_default_macro_info_dict()
    details.update(gender=.02,age=.50 if queen else .42,muscle=.42 if queen else .32,
                   weight=.44 if queen else .35,proportions=.53 if queen else .68,height=.56 if queen else .41)
    body=HumanService.create_human(mask_helpers=False,macro_detail_dict=details)
    target_root=Path(LocationService.get_mpfb_data('targets'))
    shape={
        'head/head-scale-horiz-decr':.24 if queen else .04,
        'nose/nose-scale-depth-incr':.18 if queen else .01,
        'chin/chin-triangle':(.06 if queen else .39) if reference else (.10 if queen else .30),
        'mouth/mouth-scale-horiz-incr':(.11 if queen else .26) if reference else (.08 if queen else .21),
        'head/head-scale-vert-incr':.12 if queen else .02,
        **({'nose/nose-scale-horiz-decr':.16 if queen else .08,
            'mouth/mouth-lowerlip-incr':.09 if queen else .20} if reference else {}),
    }
    for key,amount in shape.items():
        path=target_root/(key+'.target.gz')
        if path.is_file():
            TargetService.load_target(body,str(path),weight=amount)
    cast=HumanService.add_builtin_rig(body,'game_engine')
    source=body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    lookup={}
    for bone in cast.data.bones:
        rule=joints(bone.name)
        if not rule:
            continue
        source_name,game_name=rule
        origin=cast.data.bones[source_name]
        goal=rig.data.bones[MAP[source_name]]
        source_axis=origin.vector.normalized()
        target_axis=goal.vector.normalized()
        rotation=source_axis.rotation_difference(target_axis)
        fit=goal.length/max(.001,origin.length)
        if source_name=='head':
            goal_head=goal.head_local+Vector((0,-.016,.004 if queen else -.01))
            fit=1.17 if queen else 1.10
        else:
            goal_head=goal.head_local
        if source_name.startswith('hand'):
            fit=.99
        if source_name=='spine_02':
            goal_head=Vector((0,0,1.207))
            fit=1.20
        lookup[bone.name]=(game_name,origin.head_local.copy(),goal_head.copy(),source_axis,rotation,min(fit,1.36))
    group_ids={g.name:g.index for g in body.vertex_groups}
    body_ids={group_ids[x] for x in ('body','helper-l-eye','helper-r-eye')}
    eye_ids={group_ids[x] for x in ('helper-l-eye','helper-r-eye')}
    fitted={}
    tags={}
    for vert in source.vertices:
        memberships={g.group for g in vert.groups}
        if not memberships.intersection(body_ids):
            continue
        mapped=[];weights=defaultdict(float)
        for entry in vert.groups:
            info=lookup.get(body.vertex_groups[entry.group].name)
            if info is None or entry.weight<.0001:
                continue
            bone,old,new,axis,rotation,longitudinal=info
            delta=vert.co-old
            along=axis*delta.dot(axis)
            radial=1.12 if bone=='head' and queen else 1.07 if bone=='head' else 1.06
            value=new+rotation@(along*longitudinal+(delta-along)*radial)
            mapped.append((value,entry.weight))
            weights[bone]+=entry.weight
        if not mapped:
            info=lookup['head']
            bone,old,new,axis,rotation,longitudinal=info
            d=vert.co-old
            mapped=[(new+rotation@d*1.09,1)]
            weights['head']=1
        total=sum(w for _,w in mapped)
        position=sum((p*w for p,w in mapped),Vector())/total
        if reference:
            face=smoothstep(.040,.130,-position.y)*smoothstep(1.54,1.619,position.z)
            mask=face*(1-smoothstep(1.651,1.790,position.z))
            position.z+=mask*(.029 if queen else .037)
            position.x*=1+mask*(.029 if queen else -.024)
        if abs(position.x)<.19 and 1.25<position.z<1.585:
            # Bring the torso beneath the sewn neckline without moving head or arm anatomy.
            blend=smoothstep(1.25,1.39,position.z)*(1-smoothstep(1.47,1.585,position.z))
            position.y+=max(0,-.092-position.y)*blend*.78
        top=sorted(weights.items(),key=lambda b:-b[1])[:4]
        norm=sum(w for _,w in top)
        fitted[vert.index]=(position,{b:w/norm for b,w in top})
        if memberships.intersection(eye_ids):
            tags[vert.index]=next(i for i in eye_ids if i in memberships)
    eyes={}
    for key in eye_ids:
        points=[fitted[i][0] for i in tags if tags[i]==key]
        if not points:
            continue
        eyes[key]=sum(points,Vector())/len(points)
    skin=Surface()
    skin_mat=pbr('Complexion · baked color','bd8c77' if queen else 'ba8e7d',.54 if reference else .62)
    white=pbr('Sclera','d1b9a7' if reference else 'd7c6bc',.34 if reference else .29)
    iris=pbr('Iris',('564439' if queen else '69493a') if reference else ('3c2829' if queen else '51332b'),.30)
    pupil=pbr('Pupil','151015',.22)
    glove=pbr('Glove leather','252129',.46,0,{'normal':TEX/'leather-normal.png'})
    uv=source.uv_layers.active.data
    links={}
    color_data={}
    for poly in source.polygons:
        indices=list(poly.vertices)
        if any(i not in fitted for i in indices):
            continue
        center=sum((fitted[i][0] for i in indices),Vector())/len(indices)
        tagged=tags.get(indices[0])
        cutoff=.949 if reference else 1.16
        hand=abs(center.x)>.32 and center.z<cutoff and center.z>.78 and not (killer and not queen)
        neckline=(1.397<center.z<1.63 and abs(center.x)<.127 if reference else
                  1.425<center.z<1.63 and abs(center.x)<.096)
        stomach=not queen and not killer and 1.0<center.z<1.17 and abs(center.x)<.18
        if tagged is None and not(hand or neckline or stomach or center.z>=1.58):
            continue
        material=glove if killer and hand else skin_mat
        if tagged in eyes:
            c=eyes[tagged];radius=(center-c).length
            material=(pupil if abs(center.x-c.x)<.0045 and abs(center.z-c.z)<.0044 else iris) if center.y<c.y-radius*.80 else white
        loop=[]
        for i,j in zip(indices,poly.loop_indices):
            co,weights=fitted[i]
            key=(i,*uv[j].uv)
            if key not in links:
                idx=skin.point(co,tuple(uv[j].uv),weights)
                links[key]=idx
                color_data[idx]=co
            loop.append(links[key])
        skin.face(loop,material)
    skin_obj=skin.object('MPFB anatomy · fitted to FTHQ',rig)
    if reference:
        # Preserve smooth shading across UV seams and retain authored eye materials.
        mesh=skin_obj.data
        for poly in mesh.polygons:
            poly.use_smooth=True
        mesh.update()
        seam_normals=defaultdict(Vector)
        coords=[tuple(round(value,6) for value in v.co) for v in mesh.vertices]
        for key,v in zip(coords,mesh.vertices):
            if key not in seam_normals:
                seam_normals[key]=Vector((0,0,0))
            seam_normals[key]+=v.normal
        mesh.normals_split_custom_set_from_vertices([tuple(seam_normals[key].normalized()) for key in coords])
    # The texture is baked from original complexion paints over the MPFB UVs.
    atlas_size=1024 if reference else 512
    atlas=bpy.data.images.new('Complexion evidence',width=atlas_size,height=atlas_size,alpha=False)
    atlas.colorspace_settings.name='sRGB'
    paint=skin_obj.data.color_attributes.new(name='Complexion paint',type='FLOAT_COLOR',domain='POINT')
    skin_tint=rgb(('c9957a' if queen else 'c99580') if reference else ('be8c76' if queen else 'be927f'))
    eye_height=sum(v.z for v in eyes.values())/max(1,len(eyes))
    ink=rgb('49342c')
    lip=rgb('74323f' if queen and killer else 'a16064')
    cheek=rgb('c47572')
    for index,co in color_data.items():
        x,y,z=co
        front=smoothstep(.076,.134,-y)*smoothstep(1.60,1.64,z)
        mouth=exp(-((z-1.653)/.0075)**2-(x/.028)**4)*front
        blush=exp(-((z-1.69)/.022)**2-((abs(x)-.049)/.028)**2)*front*.21
        eye=exp(-((z-1.725)/.009)**2-((abs(x)-.037)/.029)**2)*front*.20
        if reference:
            front=smoothstep(.068,.128,-y)*smoothstep(1.555,1.573,z)
            mouth=exp(-((z-(eye_height-.063)-.0013*cos(x*87))/.0063)**2-(x/(.026 if queen else .029))**4)*front
            blush=exp(-((z-(eye_height-.030))/.028)**2-((abs(x)-.049)/.031)**2)*front*.23
            eye=exp(-((z-eye_height-.007)/.008)**2-((abs(x)-.034)/.024)**2)*front*.23
        hue=tuple((skin_tint[k]*(1-mouth*.69-blush)+lip[k]*mouth*.69+cheek[k]*blush)*(1-eye) for k in range(3))
        if reference:
            skin_variation=.975+.052*exp(-((z-eye_height-.036)/.15)**2)+.014*sin(x*490+z*263)*cos(z*377-y*193)
            hue=tuple(channel*skin_variation for channel in hue)
            if queen and -.467<x<-.340 and .956<z<1.088:
                t=(z-.956)/.132
                angle=atan2(y+.011,x+.395)
                petal=abs(sin(angle*3+sin(t*16)*.76)+.51*cos(t*24))
                band=smoothstep(.00,.16,t)*(1-smoothstep(.86,1.,t))
                coverage=band*(1-smoothstep(.08,.43,petal))*.56
                hue=tuple(channel*(1-coverage)+ink[k]*coverage for k,channel in enumerate(hue))
        paint.data[index].color=(*hue,1)
    active(skin_obj)
    orig_slots=[p.material_index for p in skin_obj.data.polygons]
    for p in skin_obj.data.polygons:
        p.material_index=skin_obj.data.materials.find(skin_mat.name)
    n=skin_mat.node_tree.nodes;l=skin_mat.node_tree.links
    color=n.new('ShaderNodeVertexColor');color.layer_name=paint.name
    emission=n.new('ShaderNodeEmission');l.new(color.outputs[0],emission.inputs[0])
    output=n.get('Material Output');l.new(emission.outputs[0],output.inputs['Surface'])
    texture=n.new('ShaderNodeTexImage');texture.image=atlas;n.active=texture
    bpy.context.scene.render.engine='CYCLES'
    bpy.context.scene.cycles.samples=1
    try:
        bpy.ops.object.bake(type='EMIT',margin=8)
        atlas.pack()
        l.new(texture.outputs['Color'],n.get('Principled BSDF').inputs['Base Color'])
    finally:
        l.new(n.get('Principled BSDF').outputs[0],output.inputs['Surface'])
        n.remove(emission)
        n.remove(color)
        for p,slot in zip(skin_obj.data.polygons,orig_slots):
            p.material_index=slot
    bpy.data.objects.remove(body,do_unlink=True)
    bpy.data.objects.remove(cast,do_unlink=True)
    return skin_obj, eyes


def costume(queen,killer,rig,detail):
    plush=killer and not queen
    def cloth(name,file,rough,normal='cloth'):
        return pbr(name,'776f74',rough,0,{'color':TEX/(file+'.jpg'),'normal':TEX/(normal+'-normal.png')})
    outer=cloth('Plush shell' if plush else 'Cut jacket', 'rose-plush' if plush else 'black-leather' if killer else 'tailored', .92 if plush else .50,'plush' if plush else 'leather' if killer else 'cloth')
    inner=cloth('Ivory stomach lining' if plush else 'Ivory jersey','ivory-plush' if plush else 'ivory-knit',.91,'plush' if plush else 'cloth')
    bottom=cloth('Tailored trouser' if queen else 'Cargo denim','tailored' if queen else 'charcoal-denim',.70)
    if reference:
        swatch='champagne-cowl' if queen else 'ribbed-ivory'
        inner=pbr('Draped silk cowl' if queen else 'Ribbed ivory crop','d9c5af',.39 if queen else .77,0,
                  {'color':TEX/(swatch+'.jpg'),'roughness':TEX/(swatch+'-rough.png')})
        if not queen:
            bottom=pbr('Faded cargo denim','544944',.76,0,{
                'color':TEX/'charcoal-worn-denim.jpg','roughness':TEX/'charcoal-worn-denim-rough.png',
                'normal':TEX/'cloth-normal.png'})
            outer=cloth('Washed black bomber','black-leather',.69,'cloth')
    dark=cloth('Boot / hardware binding','black-leather',.51,'leather')
    blush=cloth('Contrast piping','rose-plush',.83,'cloth')
    satin=cloth('Wine lining','oxblood-satin',.43)
    mesh=cloth('Stocking knit','fishnet',.78)
    brass=pbr('Warm metal fasteners','a78960',.38,.65)
    metal=pbr('Costume blade finish','899299',.31,.73)
    sole=pbr('Sole rubber','b9a38e' if reference and not queen else '53464a',.91)
    toe_rubber=pbr('Ivory toe bumper','c7b6a0',.61) if reference and not queen else None
    blush_band=pbr('Pink knit tape','8c5269',.89)
    s=Surface()
    def main_bone(z):
        t=smoothstep(1.19,1.43,z)
        if z<1.17:
            return {'hips':1-smoothstep(.99,1.17,z),'spine':smoothstep(.99,1.17,z)}
        return {'spine':1-t,'chest':t}
    def torso(rows,mat,front=0,flutes=0,sector=(-1,1),closed=True):
        def shape(item,u,v):
            z,rx,ry,depth=item
            theta=front+u*(2*pi-2*front)
            if sector!=(-1,1):
                theta=sector[0]+u*(sector[1]-sector[0])
            folds=1+flutes*(.62*sin(theta*7+z*38)+.37*cos(theta*13-z*33))
            if reference and mat==inner:
                # Scoop and cowl necklines curve down over the front instead of closing at the throat.
                face=max(0,cos(theta))
                z-=v**3 * (.138 if queen else .103)*face**2
                ry+=(.008*sin(theta*3+v*20)+.004*sin(v*31))*(face**1.8) if queen else .003*sin(v*25)*face
            return ((rx*sin(theta)*folds,-ry*cos(theta)*folds+depth,z),(u*1.6,v*1.7),main_bone(z))
        return s.loft(rows,mat,round(32*detail),shape,closed and front==0 and sector==(-1,1))
    def limb(rows,mat,side,arm=False,flutes=0):
        sx='L' if side>0 else 'R'
        def shape(item,u,v):
            z,x,y,rx,ry=item
            angle=u*2*pi
            fold=1+flutes*(.56*sin(angle*6+z*43)+.40*cos(angle*11-z*22))
            if arm:
                t=smoothstep(1.11,1.25,z)
                w={f'forearm_{sx}':1-t,f'upper_arm_{sx}':t}
            else:
                t=smoothstep(.43,.68,z)
                w={f'shin_{sx}':1-t,f'thigh_{sx}':t}
            return ((side*x+rx*sin(angle)*fold,y-ry*cos(angle)*fold,z),(u*1.6,v*1.8),w)
        return s.loft(rows,mat,round(20*detail),shape)
    if plush:
        torso([(.88,.248,.164,0),(.99,.261,.18,0),(1.08,.222,.185,-.005),(1.17,.216,.167,-.013),
               (1.27,.226,.146,-.014),(1.4,.253,.132,-.015),(1.47,.227,.12,-.01),(1.51,.125,.086,-.003)],outer,flutes=.065)
        torso([(.96,.134,.168,-.019),(1.02,.160,.190,-.019),(1.13,.155,.176,-.013),
               (1.26,.137,.145,-.022),(1.39,.111,.127,-.021),(1.45,.070,.112,-.022)],inner,sector=(-.74,.74),closed=False)
    else:
        if queen and killer:
            torso([(.94,.199,.128,-.014),(1.045,.164,.13,-.01),(1.13,.168,.133,-.018),(1.26,.203,.15,-.017),
                   (1.38,.193,.138,-.014),(1.424,.166,.106,-.023)],outer,flutes=.03)
        else:
            torso([((.99 if queen else 1.15),.172,.12,-.010),(1.22,.184,.136,-.024),
                   (1.34,.201,.141,-.02),(1.40,.171,.115,-.006),(1.45,.116,.089,-.005)],inner,flutes=.015)
        torso([(.92 if queen else 1.06,.23,.142,.006),(1.04 if queen else 1.12,.206,.137,.003),
               (1.20,.199,.132,-.014),(1.32,.229,.143,-.013),(1.42,.247,.125,-.008),(1.49,.225,.101,0),
               (1.523,.125,.083,.005)],outer,.52 if queen else .66,.044,closed=False)
        for side in [-1,1]:
            sign=side
            # Lapels are folded strips with separate outer and facing seams.
            path=[(sign*.080,-.13,1.50),(sign*.140,-.143,1.425),(sign*.128,-.158,1.30),
                  (sign*.075,-.150,1.205)]
            points=[]
            for i,p in enumerate(path):
                points.append([s.point((p[0]+sign*w,p[1]+d,p[2]),(j,i/3),'chest')
                               for j,(w,d) in enumerate([(0,0),(.026,-.016),(.060,.006)])])
            for a,b in zip(points,points[1:]):
                s.face((a[0],a[1],b[1],b[0]),dark if queen else blush)
                s.face((a[1],a[2],b[2],b[1]),satin if queen and killer else outer)
    for side in [-1,1]:
        sx='L' if side>0 else 'R'
        if plush:
            arm=[(.93,.405,.0,.069,.064),(.99,.402,0,.085,.083),(1.06,.382,.003,.105,.098),
                 (1.13,.365,0,.096,.093),(1.23,.324,-.004,.097,.093),(1.36,.277,-.006,.094,.091),(1.46,.23,-.007,.089,.082)]
        elif queen:
            wrist=1.048 if reference else (.925 if killer else .951)
            arm=[(wrist,.401,-.018,.042,.049),(1.105,.375,-.009,.051,.053),
                 (1.173,.355,.004,.056,.060),(1.235,.328,.003,.069,.063),
                 (1.36,.277,-.004,.078,.070),(1.445,.226,-.003,.077,.080),(1.49,.188,.002,.061,.068)]
        else:
            arm=[(.935,.403,-.007,.057,.058),(1.015,.389,0,.082,.069),(1.115,.365,.006,.091,.078),
                 (1.235,.328,.004,.091,.092),(1.36,.277,0,.105,.093),(1.445,.237,0,.094,.086),
                 (1.492,.183,0,.074,.080)]
        if reference:
            arm=list(arm)
            arm[0]=(arm[0][0],(.375 if queen else .403),arm[0][2],arm[0][3]*1.12,arm[0][4]*1.13)
        limb(arm,outer,side,True,.102 if reference and not queen else .074 if not plush else .11)
        z,x,y,rx,ry=arm[0]
        limb([(z-.018,x,y,rx*.96,ry*.94),(z+.028,x,y,rx*1.08,ry*1.04)],
             (inner if plush or queen and not killer else blush_band),side,True,.03)
        if plush:
            legs=[(.12,.111,-.02,.093,.088),(.19,.12,-.006,.106,.113),(.28,.133,-.007,.118,.116),
                  (.39,.123,-.008,.103,.127),(.53,.141,-.019,.130,.125),(.64,.139,-.006,.130,.134),
                  (.76,.12,-.008,.128,.131),(.89,.112,-.008,.128,.132),(.97,.112,-.008,.122,.122)]
        elif queen and killer:
            legs=[(.10,.118,-.005,.061,.066),(.19,.118,.006,.066,.077),(.36,.117,.014,.068,.082),
                  (.55,.114,-.015,.079,.081),(.68,.115,-.003,.088,.091),(.82,.105,0,.103,.106),(.97,.100,0,.104,.110)]
        elif queen:
            legs=[(.087,.115,-.004,.106,.089),(.20,.118,.0,.099,.086),(.33,.115,.001,.086,.083),
                  (.53,.116,-.014,.086,.088),(.72,.105,-.004,.107,.104),(.90,.101,-.008,.112,.119),(.99,.099,-.01,.106,.11)]
        else:
            legs=[(.10,.116,-.02,.097,.079),(.17,.120,.001,.101,.103),(.25,.124,.002,.110,.10),
                  (.42,.121,.012,.104,.107),(.53,.119,-.02,.098,.108),(.68,.111,-.008,.112,.104),
                  (.85,.105,-.006,.119,.118),(.99,.104,-.009,.108,.112)]
        if reference:
            legs=[(z,x,y,rx*(1.10 if queen else 1.07),ry*1.04) for z,x,y,rx,ry in legs]
        limb(legs,outer if plush else mesh if queen and killer else bottom,side,False,.093 if plush or not queen else .042)
        if queen and killer:
            limb([(.085,.116,-.001,.065,.076),(.15,.115,.005,.07,.079),(.33,.113,.010,.075,.084),
                  (.52,.115,-.013,.085,.090),(.64,.112,-.006,.091,.094),(.71,.111,-.003,.094,.101)],dark,side,False,.07)
            for z in [.56,.66]:
                limb([(z-.015,.114,-.006,.094,.097),(z+.015,.114,-.006,.096,.10)],outer,side)
        elif not plush and not queen:
            # Bellows pockets and contrasting taped seam in each cargo leg.
            patch=[(.62,.177,-.035,.059,.083),(.66,.181,-.044,.066,.087),
                   (.78,.183,-.044,.067,.088),(.80,.177,-.043,.055,.086)]
            limb(patch,bottom,side,False,.028)
            limb([(.773,.181,-.045,.066,.087),(.798,.181,-.043,.066,.088)],blush_band,side)
        def shoe(row,u,v):
            z,length,width=row
            angle=u*pi*2
            toe=max(0,cos(angle))
            pointed=.022*toe**6 if reference and queen else 0
            co=(side*.118+width*sin(angle),-.065-length*cos(angle)-pointed,z+.016*sin(angle)*cos(angle))
            w={f'foot_{sx}':1-smoothstep(.08,.34,v)*.20,f'toe_{sx}':smoothstep(.08,.34,v)*.20}
            return co,(u,v),w
        sneaker=plush or not queen
        s.loft([(.011,.128,.064),(.027,.136,.067),(.050,.132,.067)],sole,round(20*detail),shoe)
        s.loft([(.047,.127,.065),(.078,.125,.065),(.114,.104,.059),(.146,.081,.048)],blush if sneaker else dark,round(20*detail),shoe)
        if reference and not queen:
            def cap_form(row,u,v):
                co,uv,weight=shoe(row,.5+(u-.5)*.27+.5,v)
                return co,uv,weight
            s.loft([(.046,.133,.067),(.063,.132,.067),(.080,.125,.063)],toe_rubber,
                   round(14*detail),cap_form,False)
        if sneaker:
            for index in range(4):
                depth=-.108-index*.014
                s.tube([(side*.118-.028,depth,.111),(side*.118,depth-.007,.118),(side*.118+.028,depth-.012,.111)],
                       [.0038]*3,inner,f'foot_{sx}',5)
        if queen and killer:
            # Paired costume wrist fittings and angular blade-shaped ornaments.
            s.tube([(side*.397,-.038,1.014),(side*.405,-.048,.965),(side*.418,-.049,.928)],[.036,.042,.031],dark,f'forearm_{sx}',7,.75)
            outward=-.069 if side>0 else .043
            start=(side*.409,outward,.949)
            verts=[s.point(p,(0,0),f'hand_{sx}') for p in [start,(side*.440,outward,.931),(side*.417,outward-.027,.79),(side*.396,outward-.036,.763),(side*.397,outward,.896)]]
            s.face(verts,metal);s.face(reversed(verts),metal)
        if plush:
            paws=[(.825,.419,-.027,.061,.050),(.844,.421,-.022,.078,.068),(.884,.412,-.025,.081,.071),(.939,.401,-.019,.057,.055)]
            def paw(row,u,v):
                z,x,y,rx,ry=row
                theta=pi*2*u
                groove=1+.075*cos(theta*4)
                return ((side*x+rx*sin(theta)*groove,y-ry*cos(theta),z),(u,v),f'hand_{sx}')
            s.loft(paws,inner,round(20*detail),paw)
            for j in range(3):
                x=side*.418 + (j-1)*.031
                s.tube([(x,-.079,.849),(x,-.10,.822),(x+side*.011,-.105,.788)],
                       [.014,.010,.0024],dark,f'hand_{sx}',6,.79)
    if queen and killer:
        # Two separately cut coat panels with a burgundy reverse and a high front slit.
        for side in [-1,1]:
            start,end=(.53,pi-.02) if side>0 else (pi+.02,2*pi-.53)
            rows=[(.15,.372,.223,.076),(.33,.364,.213,.070),(.51,.306,.200,.050),
                  (.73,.270,.179,.040),(.86,.224,.152,.017),(1.005,.197,.132,.005)]
            for layer,mat in [(0,satin),(.008,outer)]:
                def cape(row,u,v):
                    z,rx,ry,d=row
                    theta=start+u*(end-start)
                    hem=.16*max(0,cos(theta))*(1-v)
                    wave=.019*sin(u*17+v*6)*(1-v)
                    assign={'hips':.58+.38*v, 'thigh_L' if side>0 else 'thigh_R':.42-.38*v}
                    return (((rx+layer+wave)*sin(theta),d-(ry+layer+wave)*cos(theta),z+hem),(u,v),assign)
                s.loft(rows,mat,round(14*detail),cape,False)
    if plush:
        # Open hood with a shaped cutaway around the existing head.
        hood=[(1.51,.125,.104,.010),(1.59,.145,.125,.010),(1.70,.152,.136,.004),
              (1.80,.140,.133,.003),(1.884,.102,.092,-.008),(1.919,.046,.045,-.012)]
        def hood_panel(layer):
            def shape(row,u,v):
                z,rx,ry,d=row
                collar=(1.05-.84*v)
                theta=collar+(2*pi-2*collar)*u
                return (((rx+layer)*sin(theta),d-(ry+layer)*cos(theta),z),(u,v),'head')
            return shape
        s.loft(hood,outer,round(30*detail),hood_panel(.012),False)
        s.loft(hood,inner,round(28*detail),hood_panel(.002),False)
        for side in [-1,1]:
            sx=side
            stem=[(sx*.065,.01,1.881),(sx*.122,-.021,1.902),(sx*.184,-.027,1.862),
                  (sx*.207,-.037,1.788),(sx*.225,-.048,1.698),(sx*.225,-.041,1.660)]
            widths=[.041,.045,.047,.043,.034,.007]
            s.tube(stem,widths,outer,'head',round(12*detail),.43)
            s.tube([(x,y-.013,z+.004) for x,y,z in stem[1:-1]], [r*.67 for r in widths[1:-1]],inner,'head',8,.28)
            s.tube([(0,-.086,1.918),(sx*.042,-.104,1.944),(sx*.070,-.091,1.929)],
                   [.016,.029,.013],satin,'head',8,.44)
        s.tube([(0,-.185,.987),(0,-.206,1.10),(0,-.195,1.24),(0,-.160,1.37),(0,-.117,1.46)],
               [.006]*5,blush_band,'chest',5)
    else:
        torso([(.957,.205,.129,-.009),(.978,.212,.137,-.012),(1.007,.212,.135,-.012)],dark)
        if queen:
            for dz in ([0,.092,.166] if killer else [0]):
                p=[(-.037,-.160,1.014+dz),(.037,-.160,1.014+dz),(.037,-.161,.980+dz),(-.037,-.161,.980+dz)]
                s.tube(p,[.006]*4,brass,'hips' if not dz else 'spine',5,loop=True)
        elif not killer:
            s.tube([(.107,-.146,.963),(.161,-.148,.91),(.131,-.153,.841)],[.006]*3,brass,'hips',6)
            s.tube([(.131,-.151,.84),(.114,-.156,.80),(.135,-.158,.773),(.116,-.153,.738)],[.015,.023,.022,.010],blush,'hips',7,.73)
            for side in [-1,1]:
                s.tube([(.135,-.154,.79),(.135+side*.019,-.157,.821),(.135+side*.025,-.153,.837)],[.010,.009,.003],blush,'hips',5)
    return s.object('Tailoring · separate garment and hardware surfaces',rig)


def hair_and_face(queen,killer,rig,eyes,detail):
    s=Surface()
    hair=pbr('Layered auburn hair' if queen else 'Layered dark waves','47303a',.45,0,{'color':TEX/(('brown-hair' if queen else 'dark-hair')+'.jpg'), 'normal':TEX/'hair-normal.png'})
    brow=pbr('Lash and brow','38232c' if queen else '2b202a',.52)
    horn=pbr('Acetate spectacle frame','2c242d',.32)
    gold=pbr('Fine jewelry','bfa080',.35,.74)
    if eyes:
        crown=1.823 if queen else 1.808
        def scalp(level,u,v):
            theta=2*pi*u
            width=sin(level)*(.100 if queen else .094)
            y=-.055+sin(level)*.126*cos(theta)
            forehead=smoothstep(.32,.98,-cos(theta))
            end=crown-.152+.056*forehead
            height=crown+(end-crown)*(1-cos(level))+.012*sin(theta)*sin(level)
            return ((width*sin(theta)-.013*sin(level),y,height),(u,v),'head')
        s.loft([1.53,1.30,1.05,.83,.62,.43,.25,.08],hair,round(38*detail),scalp,False)
    count=round((29 if queen else 25)*detail)
    for i in range(count):
        theta=i*2*pi/count
        sx=sin(theta);sy=cos(theta)
        radius=.085+.008*sin(i*2.82)
        front=sy<-.28
        bottom=1.23+.067*sin(i*3.1) if front else 1.26+.082*sin(i*.89)
        if killer and not queen:
            bottom+=.085
        sweep=(-.060 if queen else -.028)*(1+.33*sx)
        path=[]
        for k in range(14):
            t=k/13
            z=1.828-.145*t-(1.828-.145-bottom)*t**1.92
            extension=.40+.70*sin(min(1,t*1.42)*pi/2)
            x=radius*sx*extension+sweep*(1-t)*t*4+.017*sin(t*13+i*.68)*t
            y=.025-.063*(1-smoothstep(0,.69,t))+radius*sy*extension+.012*cos(t*10+i*.72)
            if front:
                x+=(.020+.047*smoothstep(.31,.91,t))*(1 if sx>.01 else -1)
                y-=.047*smoothstep(.31,.89,t)
            else:
                x+=sx*.082*smoothstep(.40,.94,t)
                y+=.048*smoothstep(.32,.88,t)
            path.append((x,y,z))
        radii=[.010+.012*sin(k*pi/13)+.006*max(0,sin(i*3.3)) for k in range(13)]+[.0019]
        s.tube(path,radii,hair,[{'head':1-.33*smoothstep(0,.9,k/13),'chest':.33*smoothstep(0,.9,k/13)} for k in range(14)],round(6*detail),.61)
    for _,eye in eyes.items():
        sign=1 if eye.x>0 else -1
        cx,cy,cz=eye
        # Acetate rims follow the eye sockets and stop at the ears.
        if queen:
            rim=[]
            for index in range(18):
                a=index*pi/9
                rim.append((cx+.030*cos(a),cy-.029+.021*abs(cos(a)),cz+.018*sin(a)))
            s.tube(rim,[.0025]*len(rim),horn,'head',5,.83,loop=True)
            s.tube([(cx+sign*.025,cy-.011,cz+.008),(cx+sign*.044,cy+.027,cz+.012),
                    (cx+sign*.053,cy+.077,cz+.010)],[.0027,.0024,.0019],horn,'head',5)
        s.tube([(cx-sign*.019,cy-.015,cz+.021),(cx,cy-.018,cz+.026),(cx+sign*.019,cy+.004,cz+.022)],
               [.0029,.0033,.0017],brow,'head',5,.67)
    if queen:
        eye_list=sorted(eyes.values(),key=lambda p:p.x)
        if len(eye_list)==2:
            ey=eye_list[0]
            s.tube([(-.013,ey.y-.034,ey.z+.006),(0,ey.y-.040,ey.z+.010),(.013,ey.y-.034,ey.z+.006)],[.0028]*3,horn,'head',5)
    depth=-.117
    s.tube([(-.062,depth+.03,1.527),(-.034,depth-.015,1.460),(0,depth-.026,1.449),
            (.034,depth-.015,1.460),(.062,depth+.03,1.527)],[.0021]*5,gold,'chest',5)
    return s.object('Hair · fitted waves, frames and jewelry',rig)


for key in only or ROLES:
    if key not in ROLES:
        raise ValueError(key)
    queen=key.startswith('queenpin')
    killer=key.endswith('killer')
    bpy.ops.wm.open_mainfile(filepath=str(PROJECT/'production/samoxic-provisional.blend'))
    rig=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    for o in list(bpy.context.scene.objects):
        if o!=rig:
            bpy.data.objects.remove(o,do_unlink=True)
    rig.data.pose_position='REST'
    bpy.context.view_layer.update()
    anatomy,eyes=convert_anatomy(queen,killer,rig)
    for quality,suffix in [(1,''),(.67,'-mobile')]:
        outfit=costume(queen,killer,rig,quality)
        features=reference_features(queen,rig,anatomy,eyes,quality,TEX) if reference else hair_and_face(queen,killer,rig,eyes,quality)
        details=[reference_tailoring(queen,rig,TEX,quality)] if reference else []
        export(OUT/(key+suffix+'.glb'),[rig,anatomy,outfit,features,*details])
        if not suffix:
            # Preserve the editable reference rig's actions and the baked texture.
            save_source(SOURCE/(key+'.blend'))
        for obj in details:
            bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.objects.remove(outfit,do_unlink=True)
        bpy.data.objects.remove(features,do_unlink=True)
