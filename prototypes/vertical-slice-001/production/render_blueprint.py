import json
from collections import deque
from pathlib import Path

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle

root = Path(__file__).resolve().parent
plan = json.loads((root / 'hq-blueprint.json').read_text())
width, depth = plan['footprint']
fig = plt.figure(figsize=(15, 10), facecolor='#11191d')
ax = fig.add_axes([.065, .10, .62, .75], facecolor='#142126')
panel = fig.add_axes([.72, .12, .24, .72], facecolor='#11191d')
panel.axis('off')
ax.set(xlim=(-1,width+1), ylim=(depth+1,-1), aspect='equal')
ax.set_xticks(range(0,66,5))
ax.set_yticks(range(0,62,5))
ax.tick_params(colors='#789195', labelsize=7, length=0)
for spine in ax.spines.values():
    spine.set_visible(False)
ax.grid(color='#213338', alpha=.5, linewidth=.5, zorder=0)
ax.add_patch(Rectangle((0,0),width,depth,fill=False,edgecolor='#88a6a5',linewidth=.8,zorder=1))
for route in plan['circulation']:
    x,z=zip(*route['line'])
    ax.plot(x,z,color='#2d4b51',linewidth=route['width']*4.7,solid_capstyle='round',solid_joinstyle='round')
    ax.plot(x,z,color='#6a9193',linewidth=.6,alpha=.72)
for a,b in plan['connections']:
    ax.plot((a[0],b[0]),(a[1],b[1]),color='#4d7075',linewidth=4.2,solid_capstyle='round')
for area in plan['areas']:
    x,z,x2,z2=area['bounds'];reference=area['id']=='workshop'
    ax.add_patch(Rectangle((x,z),x2-x,z2-z,facecolor='#534b38' if reference else '#243841',
                           edgecolor='#cfaf74' if reference else '#78999d',linewidth=1.25,zorder=3))
    for dx,dz in area['entries']:
        ax.scatter(dx,dz,marker='s',s=17,facecolor='#c2a977',edgecolor='#172327',linewidth=.5,zorder=5)
    ax.text((x+x2)/2,(z+z2)/2-.28,area['name'],ha='center',va='center',color='#f4e7c9',fontweight='bold',fontsize=8,zorder=7)
    zone=area.get('generator') or ' + '.join(area.get('needs',[]))
    if zone:
        ax.text((x+x2)/2,(z+z2)/2+1.09,zone,ha='center',color='#bdd3cf',fontsize=6.7,zorder=7)
for division in plan['subdivisions']:
    x,z,x2,z2=division['bounds']
    ax.add_patch(Rectangle((x,z),x2-x,z2-z,facecolor='#30464d',edgecolor='#749092',
                           linewidth=.55,alpha=.72,zorder=4,hatch='//'))
for key in ['corridor','eastReturn']:
    x,z,x2,z2=plan['referenceSector'][key]
    ax.add_patch(Rectangle((x,z),x2-x,z2-z,facecolor='#ab854622',edgecolor='#d6b379',linewidth=1,zorder=4))
for key in ['westHatch','eastHatch']:
    x,z=plan['referenceSector'][key]
    ax.scatter(x,z,marker='D',s=29,color='#a2d6bc',edgecolor='#203438',zorder=8)
ax.annotate('N',xy=(1.2,2),xytext=(1.2,5),ha='center',color='#e1d2ad',fontsize=8,
            arrowprops={'arrowstyle':'-|>','color':'#e1d2ad','lw':.7},zorder=8)

fig.text(.071,.927,'FULL TILT HQ',color='#f0e7d5',font='DejaVu Serif',fontsize=31)
fig.text(.072,.885,'L0 ARCHITECTURAL PROGRAM / 65 × 61 PLANNING UNITS',color='#c1a778',fontsize=10,weight='bold')
panel.text(0,1,'POWER TOPOLOGY',color='#e7d5ac',size=11,weight='bold')
for row,(area,circuits) in enumerate(plan['circuits'].items()):
    panel.text(0,.938-row*.056,area,color='#d2dedc',size=9)
    panel.text(.53,.938-row*.056,' + '.join(circuits),color='#a3c5be',size=7.5)
panel.text(0,.55,'B1 / UNDERBELLY REFERENCE',color='#e7d5ac',size=11,weight='bold')
b1=fig.add_axes([.708,.265,.245,.245],facecolor='#142126')
b1.set(xlim=(16,28.3),ylim=(42,27.2),aspect='equal')
b1.axis('off')
for key in ['stem','spur','gate']:
    x,z,x2,z2=plan['underbelly'][key]
    gate=key=='gate'
    b1.add_patch(Rectangle((x,z),x2-x,z2-z,facecolor='#9f734d' if gate else '#2b4b4a',
                           edgecolor='#e7ac73' if gate else '#8eb0ac',linewidth=1))
b1.scatter([18.75,26.82],[40.38,32.46],marker='D',s=40,color='#b3dfc2')
b1.text(20.8,36.0,'Manual gate',color='#d5a276',fontsize=8)
b1.text(19.1,41.7,'West re-entry',color='#b3dfc2',fontsize=7.5)
b1.text(22.3,30.1,'East re-entry',color='#b3dfc2',fontsize=7.5)
fig.text(.723,.198,'GOLD  /  BUILT REFERENCE',color='#e0c18a',fontsize=8)
fig.text(.723,.174,'TEAL  /  PLANNED AREA OR PATH',color='#90b7b8',fontsize=8)
fig.text(.723,.150,'DIAMOND  /  FLOOR TRANSFER',color='#a2d6bc',fontsize=8)
fig.text(.072,.052,'V0.2 STUDY   /   World origin = planning (14, 49)   /   Widths and routes are design targets until instrumented playtesting.',color='#8faaa9',fontsize=8)
for ext in ('png','pdf'):
    fig.savefig(root/f'hq-blueprint-v0.2.{ext}',dpi=155,facecolor=fig.get_facecolor())

# Compare routes on a one-unit planning raster. Distances here describe the
# layout study. The product checks exercise continuous collision separately.
def distance_to_segment(x,z,a,b):
    dx,dz=b[0]-a[0],b[1]-a[1]
    t=max(0,min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)))
    return ((x-a[0]-dx*t)**2+(z-a[1]-dz*t)**2)**.5

segments=[(a,b,route['width']/2) for route in plan['circulation'] for a,b in zip(route['line'],route['line'][1:])]
segments.extend((a,b,1.1) for a,b in plan['connections'])
def walkable(x,z):
    return any(a['bounds'][0]<=x<=a['bounds'][2] and a['bounds'][1]<=z<=a['bounds'][3] for a in plan['areas']) or any(
        distance_to_segment(x,z,a,b)<=half for a,b,half in segments)
cells={(x,z) for x in range(width+1) for z in range(depth+1) if walkable(x,z)}
def route_steps(start,end):
    queue=deque([(start,0)]);seen={start}
    while queue:
        (x,z),cost=queue.popleft()
        if (x,z)==end:
            return cost
        for dx,dz in [(1,0),(-1,0),(0,1),(0,-1)]:
            p=x+dx,z+dz
            if p in cells and p not in seen:
                seen.add(p);queue.append((p,cost+1))
    raise RuntimeError(f'Disconnected route {start} -> {end}')
points={a['id']:(round((a['bounds'][0]+a['bounds'][2])/2),round((a['bounds'][1]+a['bounds'][3])/2)) for a in plan['areas']}
for a,b in [('workshop','casino'),('workshop','high'),('vault','back'),('after','kitchen'),('workshop','office')]:
    distance=route_steps(points[a],points[b])
    print(f'{a:10} to {b:10} {distance:3} plan units, {distance/2.5:4.1f}s at walk pace')
