"""Author metric-scale Casino furniture, West Gallery trim, and generator dressing."""
import math
from pathlib import Path
import sys
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parent))
from studio import Surface, pbr, export, save_source

textures,runtime,sources=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
wood=pbr('Smoked walnut', '50382a', .52, 0, {
    kind:textures/('walnut-'+file+'.jpg') for kind,file in [('color','diff'),('normal','normal'),('roughness','rough')]
})
rail=pbr('Burgundy saddle leather','512934',.48,0,{'normal':textures/'leather-normal.png'})
brass=pbr('Tarnished champagne brass','a98b61',.39,.76)
steel=pbr('Powder coated gunmetal','3b3b40',.57,.58)
felt=pbr('Printed wool baize','32614e',.95,0,{'color':textures/'casino-felt.jpg','normal':textures/'cloth-normal.png'})
scarlet=pbr('Oxblood clay','8e2b42',.76)
ivory=pbr('Parchment white','d5c0a4',.68)
black=pbr('Soft black composite','242328',.69)
rubber=pbr('Moulded rubber','2d282a',.96)
enamel=pbr('Work service enamel','4d595d',.72,.04)
glass=pbr('Smoked instrument glass','263940',.24,.18)


def profile(surface,center,levels,material,corners=24,power=1):
    x,y,z=center
    def shape(row,u,v):
        angle=u*math.tau
        dx,dy=math.cos(angle),math.sin(angle)
        radius_x,radius_y,height=row
        return ((x+math.copysign(abs(dx)**power,dx)*radius_x,
                 y+math.copysign(abs(dy)**power,dy)*radius_y,z+height),(u,v),'root')
    return surface.loft(levels,material,corners,shape)


def pad(surface,xy,rx,ry,z,material,points=32,power=.66):
    center=surface.point((*xy,z),(.5,.5),'root')
    ring=[]
    for i in range(points):
        angle=i*math.tau/points
        x=math.copysign(abs(math.cos(angle))**power,math.cos(angle))
        y=math.copysign(abs(math.sin(angle))**power,math.sin(angle))
        ring.append(surface.point((xy[0]+rx*x,xy[1]+ry*y,z),(x*.5+.5,y*.5+.5),'root'))
    for i in range(points):
        surface.face((center,ring[i],ring[(i+1)%points]),material)


def table(name,wheel=False,poker=False):
    s=Surface()
    depth=.354 if not wheel else .395
    # Turned hardwood pedestal and continuous upholstered rail.
    for x in ((0,) if wheel else (-.48,.48)):
        profile(s,(x,-.05,0),[(.18,.19,.015),(.22,.24,.044),(.22,.24,.068),(.16,.17,.13),
            (.108,.11,.24),(.115,.12,.57),(.195,.17,.80),(.21,.18,.85)],wood,16,.68)
        profile(s,(x,-.05,0),[(.178,.19,.067),(.178,.19,.088)],brass,16,.68)
    profile(s,(0,-.045,0),[(.81,depth-.054,.815),(.88,depth-.028,.85),(.913,depth,.908),(.892,depth,.941)],wood,32,.62)
    profile(s,(0,-.045,0),[(.904,depth+.006,.904),(.913,depth+.012,.926),(.895,depth+.008,.937)],brass,32,.62)
    profile(s,(0,-.045,0),[(.914,depth+.021,.932),(.922,depth+.027,.974),(.903,depth+.014,1.024),
                          (.836,depth-.039,1.018),(.815,depth-.052,.983)],rail,40,.64)
    pad(s,(0,-.045),.837,depth-.029,1.025,felt,40)
    if wheel:
        profile(s,(0,-.068,0),[(.255,.241,1.028),(.27,.255,1.047),(.266,.246,1.114),
            (.215,.203,1.121),(.192,.181,1.083)],wood,36)
        for j in range(24):
            left,right=j*math.tau/24,(j+1)*math.tau/24
            ids=[s.point((radius*math.cos(angle),-.068+radius*.93*math.sin(angle),1.083),(.2,.2),'root')
                 for radius,angle in ((.11,left),(.207,left),(.207,right),(.11,right))]
            s.face(ids,scarlet if j%2 else black)
        profile(s,(0,-.068,0),[(.107,.101,1.083),(.099,.094,1.109),(.023,.023,1.144)],brass,18)
    else:
        for j in range(5):
            for k in range(2+(j%3)):
                x=-.57+j*.18+(k%2)*.005
                profile(s,(x,.105,0),[(.034,.034,1.026+k*.011),(.033,.033,1.035+k*.011)],
                        ivory if (k+j)%3==1 else scarlet,12)
        for j in range(2):
            x=.36+j*.09
            pad(s,(x,-.043),.038,.059,1.027+j*.001,ivory,12,.28)
        if poker:
            profile(s,(.59,.096,0),[(.048,.048,1.027),(.047,.047,1.037)],brass,18)
    # Low upholstered dealer seat tucked under the existing obstacle footprint.
    x=.34 if not wheel else -.27
    y=.413
    profile(s,(x,y,0),[(.165,.116,.02),(.17,.12,.054),(.092,.076,.073),(.043,.043,.19),(.044,.044,.46)],steel,16)
    profile(s,(x,y,0),[(.168,.124,.434),(.187,.132,.488),(.167,.115,.525)],rail,18,.7)
    return s.object(name)


def door_trim():
    s=Surface()
    for sign in [-1,1]:
        x=sign*1.025
        profile(s,(x,0,0),[(.076,.124,0),(.084,.132,.075),(.067,.115,.16),(.067,.115,2.72),(.086,.14,2.82)],wood,12,.35)
        profile(s,(x,-.11,0),[(.024,.014,.16),(.024,.014,2.72)],brass,10,.39)
    s.tube([(-1.10,0,2.79),(0,0,2.79),(1.10,0,2.79)],[.106]*3,wood,'root',8,.64)
    s.tube([(-1.04,-.087,2.715),(0,-.087,2.715),(1.04,-.087,2.715)],[.017]*3,brass,'root',6,.64)
    return s.object('GalleryPortal')


def service_dressing():
    s=Surface()
    # Dressing only. The Workshop's authored interaction and indicator remain separate.
    for side in [-1,1]:
        profile(s,(side*.56,.30,0),[(.054,.055,.13),(.045,.045,.245),(.041,.041,.48),
            (.065,.066,.61),(.065,.066,.65)],rubber,12)
        s.tube([(side*.57,.27,.56),(side*.57,.32,.694),(side*.43,.42,.75)],[.027]*3,steel,'root',8)
    profile(s,(.22,-.302,0),[(.188,.078,.765),(.205,.089,.79),(.202,.085,.905)],enamel,16,.27)
    profile(s,(.22,-.326,0),[(.148,.048,.9),(.146,.049,.912)],glass,16,.28)
    for x in (.123,.207,.285):
        profile(s,(x,-.368,0),[(.025,.021,.912),(.025,.021,.924)],brass,12)
    return s.object('ServiceDressing')


objects=[table('Roulette',wheel=True),table('Blackjack'),table('Poker',poker=True),door_trim(),service_dressing()]
for o,x in zip(objects,[0,3,6,9,12]):
    o.location.x=x
export(runtime/'casino-studio.glb',objects)
save_source(sources/'Casino-Studio.blend')
