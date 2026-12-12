import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOMS } from '../shared/world.js';
import { asset } from '../../src/assets.js';

const bounds=ROOMS.find(room=>room.id==='workshop').rect;
const xEast=21.6;
export function workshopSurface(x,z){
  if(x>=bounds.x1-.01 && x<=bounds.x2+.01 && z>=bounds.z1-.01 && z<=bounds.z2+.01)return 'shop';
  if(x>=bounds.x2-.01&&x<=xEast+.01&&z>=47.23&&z<=49.16)return 'link';
  if(x>=18.39&&x<=xEast+.01&&z>=46.55&&z<=50.17)return 'link';
  return null;
}
const cube=new T.BoxGeometry(1,1,1);
const bevel=new RoundedBoxGeometry(1,1,1,1,.038);
const pipe=new T.CylinderGeometry(.5,.5,1,12);
const wheel=new T.CylinderGeometry(.5,.5,1,18);

export function workshopArt({loader,sectorLight,regionIndex,mesh,webgl}){
  const assets=path=>asset('graphics2/'+path+'.webp');
  function tex(name,{color=false,repeat=false}={}){
    const value=loader.load(assets(name));
    if(color)value.colorSpace=T.SRGBColorSpace;
    if(repeat)value.wrapS=value.wrapT=T.RepeatWrapping;
    value.anisotropy=Math.min(8,webgl.capabilities?.getMaxAnisotropy?.()??1);
    return value;
  }
  const mobileCement=tex('cement-mobile',{color:true,repeat:true});
  const mobileNormal=tex('normal-mobile',{repeat:true});
  const bake=tex('workshop-irradiance');
  const labels=tex('decals',{color:true});
  const optics=tex('flash-cookie',{color:true});
  let cement,normal,steel,roughness,env,pending=false,mode='low';
  const fine=new Set(),showcase=new Set();
  const cementUsers=new Set(),metalUsers=new Set(),reflections=new Set();
  const pbr=(color,config={},baked=.48)=>{
    const mat=new T.MeshStandardMaterial({color,roughness:.61,...config});
    sectorLight.material(mat,{bake,baked});
    return mat;
  };
  const stone=(color,rough,baked,floor=false)=>{
    const material=pbr(color,{map:mobileCement,roughness:rough,normalMap:mobileNormal,normalScale:new T.Vector2(.26,.26)},baked);
    if(floor)sectorLight.material(material,{bake,baked,floor});
    cementUsers.add(material);return material;
  };
  const metal=(color,amount=.43,rough=.49)=>{
    const material=pbr(color,{metalness:amount,roughness:rough},.59);
    metalUsers.add(material);reflections.add(material);return material;
  };
  const paints={
    floor:stone(0x968b7b,.87,1.24,true),
    link:stone(0x7a8b8a,.83,1.12,true),
    wall:stone(0x9b9a88,.88,.62),
    linkWall:stone(0x8a9894,.87,.76),
    steel:metal(0x97aaa9,.45,.42),rubber:pbr(0x262d29,{roughness:.94},.42),
    enamel:metal(0x748474,.14,.57),safety:metal(0x966734,.15,.58),
    brass:metal(0xc0a572,.59,.36),oxide:metal(0x834f3e,.18,.69),
    generatorPaint:metal(0xb48b51,.21,.48),casePaint:metal(0x565047,.17,.63),
    offWhite:pbr(0xb1a58b,{roughness:.8},.72),
    light:new T.MeshBasicMaterial({color:0xb4c7bb}),
    red:new T.MeshBasicMaterial({color:0x8e2a1c}),
  };
  sectorLight.material(paints.light);
  sectorLight.material(paints.red);
  reflections.add(paints.floor);reflections.add(paints.link);
  const cladding=pbr(0xffffff,{vertexColors:true,metalness:.14,roughness:.70},.60);
  metalUsers.add(cladding);
  const decal=pbr(0xffffff,{map:labels,transparent:true,alphaTest:.16,roughness:.84,
    depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2},.89);
  const regions=regionIndex.chunk;
  function geometry(x,y,w,h){
    const shape=new T.PlaneGeometry(1,1);
    const uv=shape.getAttribute('uv');
    for(let i=0;i<uv.count;i++)uv.setXY(i,(x+w*uv.getX(i))/768,1-(y+h*(1-uv.getY(i)))/384);
    return shape;
  }
  const bay=geometry(10,10,364,165),door=geometry(395,15,364,161),
    voltage=geometry(12,210,360,143),stripe=geometry(398,216,360,142);
  function piece(mat,x,y,z,w,h,d,options={}){
    const {shape=cube,yaw=0,level,casts=false}=options;
    const region=regions('L0',x,z);
    regionIndex.piece(region,mat,shape,[x,y,z,w,h,d,yaw],{detail:!!level,casts});
  }
  function loose(mat,shape,x,y,z,w,h,d,axis,yaw=0,parent=regions('L0',x,z).group){
    const node=mesh(parent,shape,mat,x,y,z,w,h,d,yaw);
    node.receiveShadow=true;
    if(axis==='floor')node.rotation.x=-Math.PI/2;
    if(axis==='pipeX')node.rotation.z=Math.PI/2;
    if(axis==='pipeZ')node.rotation.x=Math.PI/2;
    return node;
  }
  const plane=(shape,x,y,z,w,h,axis,yaw=0,parent)=>loose(decal,shape,x,y,z,w,h,1,axis,yaw,parent);
  function batchAssembly(parent,combinePaint=false){
    const groups=new Map();
    for(const item of parent.children){
      if(!item.isMesh||item.userData.moves||item.material===decal)continue;
      const tier=showcase.has(item)?showcase:fine.has(item)?fine:null;
      const material=combinePaint&&item.material.isMeshStandardMaterial?cladding:item.material;
      const key=material.id+':'+(tier===showcase?2:tier?1:0)+':'+Number(item.castShadow);
      if(!groups.has(key))groups.set(key,{material,tier,items:[]});
      groups.get(key).items.push(item);
    }
    for(const {material,tier,items} of groups.values()){
      if(items.length<2&&material!==cladding)continue;
      const parts=items.map(item=>{
        item.updateMatrix();
        const geo=(item.geometry.index?item.geometry.toNonIndexed():item.geometry.clone()).applyMatrix4(item.matrix);
        if(material===cladding){
          const tint=item.material.color;
          const attr=new Float32Array(geo.getAttribute('position').count*3);
          for(let i=0;i<attr.length;i+=3){attr[i]=tint.r;attr[i+1]=tint.g;attr[i+2]=tint.b;}
          geo.setAttribute('color',new T.BufferAttribute(attr,3));
        }
        return geo;
      });
      const merged=mergeGeometries(parts);
      for(const part of parts)part.dispose();
      if(!merged)continue;
      const batch=new T.Mesh(merged,material);
      batch.castShadow=items[0].castShadow;batch.receiveShadow=true;parent.add(batch);
      for(const item of items){tier?.delete(item);parent.remove(item);}
      tier?.add(batch);
    }
  }
  function decorateWall(wall,edge,style){
    const along=wall.axis==='x', span=wall.to-wall.from;
    if(span<.9)return null;
    const center=(wall.from+wall.to)/2;
    const polarity=along?(wall.at>=49.13&&wall.at>bounds.z1?-1:1):(wall.at>10.6?-1:1);
    const x=along?center:wall.at+polarity*.115,z=along?wall.at+polarity*.115:center;
    const assembly=new T.Group();
    assembly.position.set(x,0,z);
    assembly.rotation.y=along?(polarity===1?0:Math.PI):(polarity===1?Math.PI/2:-Math.PI/2);
    // Wall finish disappears with its own cutaway, including the attached fixtures.
    edge.parent.add(assembly);
    const add=(mat,geo,a,b,c,w,h,d,axis)=>loose(mat,geo,a,b,c,w,h,d,axis,0,assembly);
    const rail=add(paints.enamel,cube,0,.56,.004,span-.06,1.04,.055);
    rail.receiveShadow=true;
    add(paints.steel,cube,0,1.075,.034,span-.04,.035,.055);
    add(paints.rubber,cube,0,.08,.036,span-.04,.13,.056);
    for(const [height,tint] of [[2.35,paints.oxide],[2.49,paints.steel]]){
      add(tint,pipe,0,height,.097,.077,span-.07,.077,'pipeX');
      for(const a of [-.26,.27])fine.add(add(paints.brass,pipe,span*a,height,.097,.114,.055,.114,'pipeX'));
    }
    if(span>2.1){
      const xLight=Math.min(span*.2,.55);
      add(paints.rubber,cube,xLight,1.93,.084,.79,.28,.14);
      add(paints.light,cube,xLight,1.93,.166,.64,.13,.024);
      if(style==='link'){
        plane(door,-span*.26,1.54,.042,1.05,.47,null,0,assembly);
        fine.add(add(paints.safety,cube,span*.38,1.22,.11,.19,.42,.16));
      }else{
        for(let i=-1;i<=1;i++)fine.add(add(paints.steel,cube,-span*.29,1.47+i*.074,.051,.39,.034,.032));
      }
    }
    batchAssembly(assembly,true);
    return assembly;
  }
  function furniture(p){
    const {x,z,w,d,h,type}=p;
    const place=(mat,a,y,b,width,height,depth,options)=>piece(mat,x+a,y,z+b,width,height,depth,options);
    if(type==='tool cabinet'){
      place(paints.rubber,0,h*.48,0,w,h*.96,d-.035,{casts:true});
      place(paints.enamel,0,h-.055,0,w,.11,d);
      place(paints.enamel,-w*.48,h*.50,0,.046,h,d);
      place(paints.enamel,w*.48,h*.50,0,.046,h,d);
      for(let i=0;i<6;i++){
        const y=.24+i*.271;
        place(i===0?paints.oxide:paints.enamel,0,y,d*.48,w-.11,.242,.035,{shape:bevel});
        place(paints.steel,0,y+.032,d*.512,.32,.032,.030);
      }
      plane(voltage,x+.33,1.66,z+d*.52,.43,.16);
      return;
    }
    const machine=type==='machine bay';
    place(paints.steel,0,h-.035,0,w,.07,d,{shape:bevel,casts:true});
    place(paints.enamel,0,h-.13,d*.47,w,.15,.053);
    place(paints.steel,0,.23,0,w*.86,.075,d*.87);
    for(const a of [-1,1])for(const b of [-1,1]){
      place(paints.enamel,a*w*.43,.47,b*d*.40,.10,.94,.10,{casts:true});
      place(paints.rubber,a*w*.43,.034,b*d*.40,.17,.066,.17);
    }
    if(machine){
      place(paints.rubber,-.32,h+.03,-.05,.63,.055,.48);
      place(paints.oxide,-.32,h+.18,-.05,.63,.27,.46);
      place(paints.steel,-.34,h+.34,-.05,.67,.055,.50);
      place(paints.safety,.48,h+.13,.04,.48,.26,.58);
      for(let i=0;i<6;i++)place(paints.rubber,-.54+i*.092,h+.19,.198,.046,.16,.019,{level:'high'});
      return;
    }
    place(paints.oxide,-.36,.65,0,w*.39,.52,d*.79);
    for(let i=0;i<3;i++)place(paints.steel,-.36,.49+i*.155,d*.408,.24,.026,.039);
    place(paints.rubber,-.39,h+.11,-.21,.55,.22,.34);
    place(paints.safety,-.39,h+.24,-.21,.55,.061,.35);
    place(paints.offWhite,.41,h+.014,.18,.42,.024,.25,{yaw:.26});
    place(paints.steel,.64,h+.045,-.29,.12,.09,.12,{shape:pipe,level:'high'});
    place(paints.oxide,.16,h+.056,-.20,.44,.055,.085,{yaw:.43,level:'high'});
    place(paints.steel,.42,h+.046,-.10,.35,.042,.038,{yaw:-.25,level:'high'});
  }
  function floorDetails(){
    // Paint and recessed drain surfaces remain within the connected walkable floor.
    plane(bay,11.4,.009,47.28,2.48,1.05,'floor');
    plane(stripe,16.11,.007,48.19,.62,1.73,'floor');
    plane(stripe,11.42,.009,43.59,1.68,.37,'floor');
    for(const x of [16.9,19.2]){
      for(const z of [47.39,48.99])piece(paints.enamel,x,.003,z,1.05,.009,.038);
    }
    for(const [x,z,w,d] of [[7.94,48.88,1.35,.23],[17.2,48.62,.62,.32],[12.1,51.14,1.08,.22]]){
      piece(paints.rubber,x,.003,z,w,.008,d);
      for(let i=0;i<11;i++)piece(paints.steel,x-w*.43+i*w*.086,.009,z,w*.029,.012,d*.81,{level:'high'});
    }
    for(const [x,z,w,d] of [[6.9,46.7,2.45,.034],[13.3,50.03,2.6,.034],[10.1,49,.034,2.1]]){
      piece(paints.safety,x,.005,z,w,.012,d);
    }
  }
  let device;
  function generator(node){
    const add=(mat,g,x,y,z,w,h,d,axis)=>loose(mat,g,x,y,z,w,h,d,axis,0,node);
    const box=(mat,x,y,z,w,h,d)=>add(mat,cube,x,y,z,w,h,d);
    box(paints.rubber,0,.12,0,1.23,.23,.87);
    box(paints.steel,0,.251,0,1.21,.062,.87);
    add(paints.generatorPaint,bevel,-.13,.57,0,.92,.59,.79).castShadow=true;
    box(paints.rubber,.42,.52,0,.33,.45,.77);
    add(paints.generatorPaint,bevel,-.12,.88,-.07,.91,.097,.58);
    box(paints.rubber,-.15,.941,-.085,.61,.027,.33);
    for(let i=0;i<6;i++)box(paints.steel,-.37+.088*i,.958,-.091,.035,.024,.228);
    box(paints.rubber,-.13,.63,.41,.83,.4,.045);
    for(let i=0;i<7;i++)box(paints.steel,-.13,.455+i*.052,.433,.73,.023,.040);
    for(const x of [-.52,.55])for(const z of [-.41,.41]){
      add(paints.steel,pipe,x,.55,z,.058,.60,.058);
      box(paints.safety,x,.28,z,.13,.078,.095);
    }
    add(paints.steel,pipe,.44,.66,-.24,.10,1.13,.10);
    add(paints.rubber,pipe,.44,1.22,-.24,.16,.10,.16);
    add(paints.brass,pipe,-.42,.974,-.19,.18,.093,.18);
    box(paints.rubber,.39,.81,.18,.30,.16,.33);
    box(paints.steel,.39,.905,-.025,.22,.022,.097);
    box(paints.oxide,.51,.921,-.03,.031,.029,.075);
    const indicator=box(paints.red,.40,.896,.18,.16,.019,.13);
    indicator.userData.moves=true;
    add(paints.steel,wheel,.417,.573,.402,.28,.042,.28,'pipeZ');
    // The spokes rotate together about the generator housing's existing axis.
    const hub=new T.Group();hub.position.set(.417,.573,.425);hub.userData.moves=true;node.add(hub);
    for(const a of [0,1,2]){
      const spoke=mesh(hub,cube,paints.rubber,0,0,0,.238,.022,.025);
      spoke.rotation.z=a*Math.PI/3;
    }
    showCase(node);
    batchAssembly(node);
    device={hub};
    return indicator;
  }
  function supplyCase(node){
    loose(paints.casePaint,bevel,0,.185,0,.57,.36,.44,null,0,node);
    for(const x of [-.22,.22]){
      loose(paints.rubber,cube,x,.18,0,.035,.36,.46,null,0,node);
      loose(paints.steel,cube,x,.27,.23,.079,.12,.021,null,0,node);
    }
    loose(paints.steel,cube,0,.14,.23,.20,.041,.04,null,0,node);
    const cover=loose(paints.casePaint,bevel,0,.377,0,.60,.075,.46,null,0,node);
    cover.userData.moves=true;
    batchAssembly(node);
    return cover;
  }
  function showCase(node){
    const plate=plane(voltage,-.16,.83,.411,.46,.15,null,0,node);
    plate.position.z=.419;
    for(const x of [-.43,.18])for(const y of [.47,.78]){
      showcase.add(loose(paints.brass,pipe,x,y,.462,.034,.021,.034,'pipeZ',0,node));
    }
  }
  function prepareFull(){
    if(pending)return;
    pending=true;
    cement=tex('cement',{color:true,repeat:true});normal=tex('normal',{repeat:true});
    steel=tex('steel',{color:true,repeat:true});roughness=tex('roughness',{repeat:true});
    env=tex('strip-reflections',{color:true});env.mapping=T.EquirectangularReflectionMapping;
  }
  function settings(quality){
    mode=quality.surfaces;
    if(mode==='high'||mode==='ultra')prepareFull();
    const full=mode==='high'||mode==='ultra';
    for(const material of cementUsers){
      material.map=full?cement:mobileCement;material.normalMap=mode==='low'?null:full?normal:mobileNormal;
      material.roughnessMap=mode==='ultra'?roughness:null;material.needsUpdate=true;
    }
    for(const material of metalUsers){material.map=full?steel:null;material.needsUpdate=true;}
    for(const material of reflections){
      material.envMap=full&&quality.reflections!=='matte'?env:null;
      material.envMapIntensity=mode==='ultra'?.68:.30;
      material.needsUpdate=true;
    }
    for(const item of fine)item.visible=mode!=='low';
    for(const item of showcase)item.visible=mode==='ultra';
  }
  function animate(s,dt){
    if(!device)return;
    const state=s?.generators?.SW;
    const runs=state?.online||s?.me?.action?.kind==='repair'&&s.me.action.id==='SW';
    if(runs)device.hub.rotation.z+=dt*(state.online?9:2.2);
  }
  return {paints,optics,furniture,floorDetails,decorateWall,generator,supplyCase,settings,animate};
}

export function flashlightHaze(scene,lineClear){
  const rays=10,vertices=new Float32Array(rays*18),falloff=new Float32Array(rays*6);
  for(let i=0;i<rays;i++)falloff.set([0,1,1,0,1,1],i*6);
  const across=new Float32Array(rays*6);
  for(let i=0;i<rays;i++){
    const a=2*i/rays-1,b=2*(i+1)/rays-1;
    across.set([0,a,b,0,a,b],i*6);
  }
  const geometry=new T.BufferGeometry();
  const positions=new T.BufferAttribute(vertices,3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',positions);
  geometry.setAttribute('vDistance',new T.BufferAttribute(falloff,1));
  geometry.setAttribute('vAcross',new T.BufferAttribute(across,1));
  const material=new T.ShaderMaterial({
    uniforms:{alpha:{value:.145},phase:{value:0}},
    vertexShader:`attribute float vDistance; attribute float vAcross; varying float fDist; varying float fAcross; varying vec3 vPoint;
      void main(){fDist=vDistance;fAcross=vAcross;vPoint=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform float alpha; uniform float phase; varying float fDist; varying float fAcross; varying vec3 vPoint;
      void main(){float drift=0.8+0.2*sin(vPoint.x*2.5+vPoint.z*1.9+phase);
        float horizontal=smoothstep(.03,.64,1.-abs(fAcross)/max(fDist,.001));
        gl_FragColor=vec4(.69,.73,.62,alpha*horizontal*pow(1.-fDist,1.75)*smoothstep(.015,.24,fDist)*drift);
        #include <colorspace_fragment>
      }`,
    transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
  });
  const haze=new T.Mesh(geometry,material);haze.visible=false;haze.frustumCulled=false;scene.add(haze);
  let previousX=-100,previousZ=-100,previousAngle=-100,previousAt=0,previousFloor,previousId;
  const target={};
  const tips=new Float32Array((rays+1)*4);
  function update(flash,source,yaw,world,at,mode){
    haze.visible=flash.visible&&mode!=='off';
    if(!haze.visible)return;
    material.uniforms.alpha.value=mode==='full'?.070:.040;
    material.uniforms.phase.value=at*.0009;
    if(source.id===previousId&&source.floor===previousFloor&&at-previousAt<145&&
       Math.abs(previousX-source.x)<.065&&Math.abs(previousZ-source.z)<.065&&Math.abs(previousAngle-yaw)<.034)return;
    const {x,y,z}=flash.position;
    Object.assign(target,{floor:source.floor});
    for(let i=0;i<=rays;i++){
      const a=yaw+(i/rays-.5)*.66,dx=Math.sin(a),dz=Math.cos(a);
      let hi=Math.min(9,flash.distance),lo=.24;
      for(let j=0;j<7;j++){
        const step=(hi+lo)*.5;
        target.x=source.x+dx*step;target.z=source.z+dz*step;
        if(lineClear(world,source,target))lo=step;
        else hi=step;
      }
      const d=Math.max(.08,lo-.14);
      tips.set([source.x+dx*d,source.z+dz*d,Math.max(.16,y-d*.145),Math.min(1.60,y+d*.045)],i*4);
    }
    for(let i=0;i<rays;i++){
      const a=i*4,b=a+4;
      vertices.set([x,y,z,tips[a],tips[a+2],tips[a+1],tips[b],tips[b+2],tips[b+1],
        x,y,z,tips[a],tips[a+3],tips[a+1],tips[b],tips[b+3],tips[b+1]],i*18);
    }
    positions.needsUpdate=true;
    previousX=source.x;previousZ=source.z;previousAngle=yaw;previousAt=at;previousFloor=source.floor;previousId=source.id;
  }
  return {update,hide(){haze.visible=false;}};
}

// Ambient particles span only the authored air volume. Establish their positions
// once and animate in the vertex shader to avoid scene traversal and per-mote draws.
export function workshopDust(scene){
  const positions=[];
  const phase=[];
  for(let i=0;i<42;i++){
    positions.push(6.1+((i*37)%97)/11,.38+((i*43)%103)/70,44.2+((i*71)%107)/13);
    phase.push((i*37%101)/11);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('phase',new T.Float32BufferAttribute(phase,1));
  const material=new T.ShaderMaterial({
    uniforms:{clock:{value:0},density:{value:0}},
    vertexShader:`uniform float clock; attribute float phase; varying float coverage;
      void main(){
        vec3 p=position+vec3(sin(clock*.58+phase)*.13,cos(clock*.41+phase)*.19,sin(clock*.36+phase)*.10);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=2.15+sin(phase)*.55;
        coverage=.42+.58*sin(clock*.4+phase)*sin(clock*.4+phase);
      }`,
    fragmentShader:`uniform float density; varying float coverage;
      void main(){
        float mask=max(0.,1.-length(gl_PointCoord-.5)*2.);
        gl_FragColor=vec4(.68,.74,.64,mask*mask*coverage*density);
        #include <colorspace_fragment>
      }`,
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  });
  const points=new T.Points(geometry,material);points.visible=false;scene.add(points);
  return (s,me,at,quality)=>{
    points.visible=Boolean(me?.floor==='L0'&&workshopSurface(me.x,me.z)&&s.quadrants?.SW&&quality!=='off');
    if(points.visible){material.uniforms.clock.value=at/1000;material.uniforms.density.value=quality==='full'?.23:.12;}
  };
}
