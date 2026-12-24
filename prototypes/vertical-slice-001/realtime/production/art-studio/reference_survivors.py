"""Edited styling for the two Survivor variants, using the approved character masters."""
from math import atan2, cos, pi, sin, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from studio import Surface, pbr, smoothstep


def bezier(anchors, divisions):
    """Catmull–Rom sampling for hair, seams and small fittings."""
    points = [Vector(point) for point in anchors]
    result = []
    for i in range(len(points) - 1):
        a, b, c, d = (points[max(0, i-1)], points[i], points[i+1],
                      points[min(len(points)-1, i+2)])
        for j in range(divisions):
            t = j/divisions
            result.append(.5*(2*b + (c-a)*t + (2*a-5*b+4*c-d)*t*t
                               + (d-a+3*(b-c))*t*t*t))
    return [*result, points[-1]]


def ribbon(builder, guide, width, material, profile, offset=0):
    """Convex laid hair lock with root-to-tip UVs and smooth head/coat weighting."""
    rows = []
    for i, point in enumerate(guide):
        t = i/(len(guide)-1)
        tangent = (guide[min(i+1,len(guide)-1)]-guide[max(0,i-1)]).normalized()
        lateral = tangent.cross(Vector((0, 1, 0))).normalized()
        depth = tangent.cross(lateral).normalized()
        width_at = width*(.23+.90*sin(pi*t)**.65)*(1-.89*t**3)
        influence = .48*smoothstep(.17,.94,t) if point.z<1.60 else 0
        weight = {'head':1-influence,'chest':influence}
        row = []
        for col in range(5):
            across = (col-2)*.5
            point_at = point+lateral*(across*width_at+offset)
            point_at += depth*width_at*profile*(1-across*across)
            row.append(builder.point(point_at,(col*.22+.05,t),weight))
        rows.append(row)
    for a,b in zip(rows,rows[1:]):
        for i in range(4):
            builder.face((a[i],b[i],b[i+1],a[i+1]),material)


def reference_features(queen,rig,body,eyes,detail,tex):
    builder=Surface()
    base=pbr('Auburn root' if queen else 'Espresso root','30201d' if queen else '21191a',.53)
    subtle=pbr('Swept auburn lengths' if queen else 'Black-brown lengths','553228' if queen else '302327',
               .58,0,{'color':tex/('brown-hair.jpg' if queen else 'dark-hair.jpg')})
    glint=pbr('Fine copper strands' if queen else 'Chestnut strands','724738' if queen else '452d2b',.49)
    for material in (subtle,glint):
        material.use_backface_culling=False
    frame=pbr('Black acetate','161416',.27)
    lashes=pbr('Brows and lash lines','3c2523' if queen else '2e2426',.72)
    warm=pbr('Old gold jewelry','c19560',.34,.73)

    def scalp(level,u,_):
        a=2*pi*u
        front=smoothstep(0,.88,-cos(a))
        end=1.615+.127*front
        x=.087*sin(a)*sin(level)
        y=-.044+.105*cos(a)*sin(level)
        z=1.809+(end-1.809)*(1-cos(level))
        return ((x,y,z),(u,level/(pi*.5)),'head')
    builder.loft([1.56,1.34,1.10,.85,.60,.36,.19,.025],base,round(44*detail),scalp,False)
    # Continuous hair volume under the curved locks keeps the part, crown and
    # underside coherent from side and rear views.
    layers=[(1.355,.160,.114,.039,1.37),(1.460,.164,.131,.038,1.16),
            (1.580,.132,.122,.026,.91),(1.695,.112,.108,.003,.87),
            (1.774,.088,.087,-.015,.76),(1.822,.058,.059,.008,.43),(1.842,.020,.027,.021,.15)]
    def shell(item,u,v):
        z,rx,ry,depth,gap=item
        a=gap+u*(2*pi-2*gap)
        x=rx*sin(a)-(.018*sin(pi*v) if queen else 0)
        y=depth-ry*cos(a)
        z+=.007*cos(a*3+v*9)*sin(pi*v)
        influence=.47*(1-smoothstep(.28,.62,v))
        return (x,y,z),(u,v),{'head':1-influence,'chest':influence}
    shell_loft=builder.loft(layers,subtle,round(36*detail),shell,False)
    builder.face(shell_loft[-1][::-1],base)
    guides=[]
    for side in (-1,1):
        if queen:
            for i in range(17):
                f=i/16
                sweeping=side<0
                amplitude=.088 if sweeping else .036
                anchors=[
                    (side*(.002+.031*f),-.135+.104*f,1.765+.047*f),
                    (side*(.065+.026*f),-.127+.113*f,1.773+.043*f),
                    (side*(.084+.035*f),-.092+.151*f,1.683+.035*f),
                    (side*(.102+.077*f),-.092+.183*f,1.596+.026*f),
                    (side*(.117+.053*f),-.139+.230*f,1.487+.02*f),
                    (side*(.097+amplitude*f),-.157+.237*f,1.338+.080*f),
                ]
                guides.append((anchors,.010+.005*f))
            for i in range(10):
                f=i/9
                anchors=[(-.008+side*.019*f,.011+.026*f,1.805),
                         (-.025+side*.041*f,.039+.035*f,1.869-.018*f),
                         (side*(.062+.052*f),.055+.02*f,1.842-.04*f),
                         (side*(.102+.051*f),.076+.012*f,1.752-.03*f),
                         (side*(.125+.012*f),.063+.09*f,1.620-.05*f),
                         (side*(.149+.019*f),.047+.085*f,1.454-.043*f)]
                guides.append((anchors,.013+.004*f))
        else:
            for i in range(23):
                f=i/22
                anchors=[
                    (side*(.005+.023*f),-.134+.170*f,1.770+.037*sin(pi*f*.78)),
                    (side*(.048+.045*f),-.132+.204*f,1.781-.028*f),
                    (side*(.071+.059*f),-.108+.220*f,1.690-.044*f),
                    (side*(.092+.069*f),-.141+.259*f,1.585-.074*f),
                    (side*(.100+.072*f),-.183+.321*f,1.450-.076*f),
                    (side*(.071+.114*f),-.188+.326*f,1.235+.095*f),
                ]
                guides.append((anchors,.011+.004*f))
    stride=1 if detail==1 else 2
    for i,(anchors,width) in enumerate(guides[::stride]):
        points=bezier(anchors,5 if detail==1 else 4)
        for index,point in enumerate(points):
            t=index/(len(points)-1)
            point.x+=sin(t*(20 if queen else 15)+i*.81)*(.018 if queen else .012)*sin(pi*.87*t)
            point.y+=cos(t*18+i*.74)*.011*sin(pi*t)
        ribbon(builder,points,width*(1 if detail==1 else 1.38),subtle,.36)
        if detail==1 and i%3==0:
            ribbon(builder,[p+Vector((0,-.004,0)) for p in points],width*.13,glint,.22,width*.31)

    # Lay brows on the sculpt and keep the two rims in front of the eyes.
    skin=[tuple(p.vertices) for p in body.data.polygons
          if body.data.materials[p.material_index].name.startswith('Complexion')]
    tree=BVHTree.FromPolygons([p.co for p in body.data.vertices],skin)
    def face_y(x,z,offset=.0023):
        hit,_,_,_=tree.ray_cast((x,-.30,z),(0,1,0),.37)
        return (hit.y if hit else -.124)-offset
    eye_list=sorted(eyes.values(), key=lambda eye:eye.x)
    for eye in eye_list:
        cx,cy,cz=eye
        side=1 if cx>0 else -1
        pts=[]
        for i in range(7):
            t=i/6
            x=cx+side*(-.022+.048*t)
            z=cz+.021+.007*sin(pi*t)+(.001 if queen else .003)*t
            pts.append((x,face_y(x,z),z))
        brow=bezier(pts,2)
        builder.tube(brow,[.0008+.0014*sin(pi*j/(len(brow)-1)) for j in range(len(brow))],
                     lashes,'head',5,.34)
        if queen:
            rim=[]
            for index in range(28):
                a=index*pi/14
                x=.032*cos(a)
                z=.0195*sin(a)
                x=(abs(cos(a))**.64)*(.032 if x>=0 else -.032)
                z=(abs(sin(a))**.68)*(.0195 if z>=0 else -.0195)
                rim.append((cx+x,cy-.041+.009*side*x/.032,cz+z+.004))
            builder.tube(rim,[.0028]*len(rim),frame,'head',6,.85,loop=True)
            stem=[(cx+side*.029,cy-.031,cz+.011),(cx+side*.046,cy-.014,cz+.013),
                  (side*.082,-.065,cz+.010),(side*.078,-.036,cz+.004)]
            builder.tube(stem,[.0024,.0024,.0019,.0013],frame,'head',5)
        earring=[(side*.074,-.061,1.625),(side*.078,-.057,1.617),(side*.074,-.055,1.610),
                 (side*.070,-.058,1.617)]
        builder.tube(earring,[.00135]*4,warm,'head',5,loop=True)
    if queen and len(eye_list)==2:
        eye=eye_list[0]
        builder.tube([(-.008,eye.y-.044,eye.z+.010),(0,eye.y-.046,eye.z+.012),
                      (.008,eye.y-.044,eye.z+.010)],[.0024]*3,frame,'head',6,.80)
    depth=-.154 if queen else -.159
    chain=bezier([(-.057,-.08,1.548),(-.049,depth+.011,1.487),(0,depth,1.451),
                  (.051,depth+.012,1.491),(.056,-.08,1.548)],3)
    builder.tube(chain,[.0016]*len(chain),warm,'chest',5)
    # Polished spade pendant and the smaller hanging charm on the two necklaces.
    ox,oz=(.003,1.441) if queen else (-.004,1.442)
    border=[(0,.010),(-.010,.000),(-.009,-.005),(-.004,-.006),(-.001,-.003),
            (-.003,-.010),(.003,-.010),(.001,-.003),(.006,-.006),(.010,-.002)]
    vertices=[builder.point((ox+x,depth-.0008,oz+z),(0,0),'chest') for x,z in border]
    builder.face(tuple(reversed(vertices)),warm)
    return builder.object('Reference coiffure, brows, frames and jewelry',rig)


def reference_tailoring(queen,rig,tex,detail):
    trim=Surface()
    leather=pbr('Edge dyed leather','282022',.65)
    bronze=pbr('Tarnished fittings','998169',.36,.79)
    champagne=pbr('Champagne cuff facing','bba28c',.50,0,{'normal':tex/'cloth-normal.png'})
    rose=pbr('Dusty rose knit facing','a06872',.85,0,{'normal':tex/'cloth-normal.png'})
    black=pbr('Darkened link recess','281b1a',.56)
    thread=pbr('Raw denim weft','a58b78',.89)
    cream=pbr('Plush ivory charm','e3cabb',.92,0,{'normal':tex/'plush-normal.png'})
    skin=pbr('Wrist complexion','c9957c' if queen else 'c99580',.57)
    tattoo=pbr('Weathered botanical ink','644833',.73)
    for s,side in ((-1,'R'),(1,'L')):
        # A continuous skinned cuff-to-hand bridge replaces the split lower-arm
        # patch at the seam of the fitted anatomy and the game armature.
        rings=[(.900,.423,-.068,.026,.027),(.934,.414,-.057,.030,.030),
               (.960,.409,-.046,.032,.031),(.999,.397,-.035,.037,.037),
               (1.045,.386,-.026,.041,.038),(1.081,.373,-.013,.044,.040)]
        if not queen:
            rings=rings[:3]
        def wrist(item,u,v):
            z,x,y,rx,ry=item
            angle=u*2*pi
            forearm=smoothstep(.908,.977,z)
            return ((s*x+rx*sin(angle),y-ry*cos(angle),z),(u,v),
                    {f'forearm_{side}':forearm,f'hand_{side}':1-forearm})
        trim.loft(rings,skin,16 if detail==1 else 12,wrist)
        if queen and s==-1:
            stem=bezier([(-.391,-.077,.984),(-.391,-.073,1.006),(-.380,-.067,1.029)],3)
            trim.tube(stem,[.0014]*len(stem),tattoo,f'forearm_{side}',4)
            for i in range(4):
                x=-.389+i*.003
                z=.981+i*.013
                y=-.080+i*.003
                wing=-1 if i%2 else 1
                leaf=[(x,y,z),(x+wing*.011,y-.002,z+.006),(x+wing*.017,y+.001,z+.019),(x+wing*.004,y,z+.014)]
                trim.face([trim.point(p,(0,0),f'forearm_{side}') for p in leaf],tattoo)

    def piping(anchors,r,material,bone,divisions=2):
        coords=bezier(anchors,divisions)
        weights=[bone(p) for p in coords] if callable(bone) else bone
        trim.tube(coords,[r]*len(coords),material,weights,5)
    def patch(coords,material,bone):
        pts=[trim.point(p,(u%2,u//2),bone) for u,p in enumerate(coords)]
        trim.face(pts,material)


    if queen:
        for s,side in ((-1,'R'),(1,'L')):
            piping([(s*.080,-.137,1.51),(s*.141,-.166,1.409),(s*.128,-.178,1.274),
                    (s*.092,-.156,1.152),(s*.109,-.116,1.023)],.0019,leather,'chest')
            piping([(s*.167,-.122,1.085),(s*.158,-.142,1.132),(s*.199,-.118,1.149)],
                   .0032,leather,'spine')
            # Rolled sleeve facing and cuff edge.
            center=rig.data.bones[f'forearm_{side}'].head_local.lerp(rig.data.bones[f'forearm_{side}'].tail_local,.60)
            for i in range(3):
                z=center.z+.010+i*.009
                pts=[(center.x+.048*sin(a*pi/10),center.y-.053*cos(a*pi/10),z) for a in range(20)]
                trim.tube(pts,[.004]*20,champagne,f'forearm_{side}',5,loop=True)
            piping([(s*.116,-.115,.773),(s*.119,-.107,.517),(s*.120,-.115,.278),(s*.121,-.112,.115)],
                   .00145,leather,lambda p:{f'thigh_{side}':smoothstep(.43,.68,p.z),
                   f'shin_{side}':1-smoothstep(.43,.68,p.z)})
        patch([(.014,-.152,1.037),(.053,-.150,1.037),(.053,-.151,.979),(.014,-.153,.979)],
              leather,'hips')
        badge=[(-.061,-.158,.952),(-.022,-.158,.952),(-.022,-.165,.891),(-.061,-.165,.891)]
        patch(badge,leather,'hips')
        trim.tube(badge,[.0015]*4,bronze,'hips',5,loop=True)
        patch([(-.041,-.166,.936),(-.050,-.167,.920),(-.042,-.167,.915),(-.033,-.167,.920)],bronze,'hips')
        piping([(-.044,-.153,.986),(-.039,-.157,.963),(-.041,-.159,.951)],.0018,bronze,'hips')
    else:
        # The folded hood follows the neckline and upper back instead of replacing it.
        for s in (-1,1):
            piping([(s*.050,.051,1.536),(s*.124,.057,1.502),(s*.189,.015,1.471),
                    (s*.144,-.095,1.438),(s*.102,-.154,1.294),(s*.109,-.141,1.116)],
                   .012,rose,'chest',3)
            piping([(s*.120,-.156,1.433),(s*.122,-.168,1.312),(s*.128,-.154,1.148)],
                   .0017,bronze,'chest',4)
            sBone='L' if s>0 else 'R'
            for upper in (1.345,1.250):
                x=s*(.286+(1.345-upper)*.32)
                patch([(x-s*.046,-.112,upper+.018),(x+s*.038,-.100,upper+.039),
                       (x+s*.041,-.105,upper+.014),(x-s*.039,-.116,upper-.008)],rose,f'upper_arm_{sBone}')
            piping([(s*.156,-.112,.804),(s*.154,-.127,.738),(s*.170,-.118,.662)],.0034,leather,f'thigh_{sBone}')
            for i in range(4 if detail==1 else 2):
                j=(i-1.5)*.0065
                z=(.704 if s<0 else .511)+j
                width=.026-abs(j)*1.6
                center=s*(.114+j*.80)
                faceY=-.137 if s<0 else -.136
                piping([(center-width,faceY,z+.004),(center-.006,faceY-.006,z+.002),
                        (center+width,faceY,z-.005)],.0013,thread,f'thigh_{sBone}' if s<0 else f'shin_{sBone}')
        for i in range(10 if detail==1 else 6):
            t=i/(9 if detail==1 else 5)
            x=.073-.226*t
            y=-.161+.018*t
            z=.964-.090*sin(pi*t*.81)
            ring=[(x+.009*cos(a*pi/4),y+.004*sin(a*pi/4)*cos(i*pi/2),
                   z+.005*sin(a*pi/4)) for a in range(8)]
            trim.tube(ring,[.0015]*8,bronze,'hips',5,loop=True)
        # A soft two-ear charm over the existing belt attachment.
        trim.tube([(.139,-.174,.816),(.141,-.178,.790),(.139,-.179,.766)],
                  [.009,.026,.020],cream,'hips',9,.73)
        trim.tube([(.139,-.175,.782),(.134,-.172,.755),(.138,-.168,.730)],
                  [.013,.018,.011],cream,'hips',8,.75)
        for s in (-1,1):
            trim.tube([(.140+s*.013,-.179,.803),(.138+s*.018,-.178,.827),
                       (.138+s*.015,-.175,.852)],[.009,.008,.0025],cream,'hips',7,.55)
            piping([(.138+s*.008,-.197,.792),(.138+s*.013,-.198,.785)],.0016,black,'hips')
        pocket=[(.160,-.127,.907),(.254,-.095,.907),(.255,-.116,.777),(.167,-.148,.772)]
        patch(pocket,leather,'hips')
        trim.tube(pocket,[.003]*4,leather,'hips',6,loop=True)
        patch([(.197,-.143,.862),(.226,-.134,.862),(.225,-.137,.853),(.197,-.146,.853)],rose,'hips')
        patch([(.208,-.143,.874),(.217,-.140,.874),(.217,-.147,.840),(.208,-.149,.840)],rose,'hips')
    return trim.object('Reference tailoring and signature fittings',rig)
