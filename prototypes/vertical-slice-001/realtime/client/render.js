import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLOORS, ROOMS, PROPS, GATES, STATIC_TARGETS, HATCHES, roomAt, lineClear } from '../shared/world.js';
import { RULES } from '../shared/config.js';
import { asset } from '../../src/assets.js';

const palettes={
  vault:[0x33403f,0x485758],control:[0x29383b,0x416566],high:[0x302528,0x6e303a],
  after:[0x282432,0x5a3042],casino:[0x3b312b,0x59453c],kitchen:[0x364245,0x596a6c],
  workshop:[0x38403a,0x586059],office:[0x3a3029,0x61443b],back:[0x313735,0x4e5544],
};
const steps=['idle','walk','run','turn','start','stop','injured_idle','injured_walk','crawl','repair','search','switch','flashlight_hold','flashlight_walk','sam_burn_container','pickup','heal'];
const actionClip={repair:'repair',extract:'repair',loot:'search',clue:'search',switch:'switch',identify:'switch',field:'heal',secondary:'repair',
  hatch:'pickup',ignite:'sam_burn_container',heal:'heal',detect:'search',disarm:'repair',override:'repair',pickLock:'repair',sabotage:'repair'};
const angle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const material=(color,options={})=>new T.MeshPhongMaterial({color,shininess:18,...options});
const matrix=new T.Matrix4(),position=new T.Vector3(),scaling=new T.Vector3(),rotation=new T.Quaternion();
const unit=new T.BoxGeometry(1,1,1),cylinder=new T.CylinderGeometry(.5,.5,1,12);
const cap=T.MathUtils.clamp;

function textureSign(title,sub){
  const c=document.createElement('canvas');c.width=420;c.height=136;
  const g=c.getContext('2d');g.fillStyle='#171b1b';g.fillRect(0,0,420,136);
  g.strokeStyle='#8e7552';g.strokeRect(7,7,406,122);
  g.fillStyle='#d2c1a3';g.font='31px Georgia';g.textAlign='center';g.fillText(title,210,59,377);
  g.fillStyle='#a8a99a';g.font='18px sans-serif';g.fillText(sub,210,96,377);
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;return texture;
}

export async function renderer(element){
  const webgl=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  webgl.setClearColor(0x121719);
  webgl.outputColorSpace=T.SRGBColorSpace;
  webgl.toneMapping=T.ACESFilmicToneMapping;webgl.toneMappingExposure=1.12;
  webgl.shadowMap.enabled=true;webgl.shadowMap.type=T.PCFShadowMap;
  element.appendChild(webgl.domElement);
  const scene=new T.Scene(), camera=new T.OrthographicCamera();
  const floors={},wallParts=[];
  const loader=new T.TextureLoader();
  const marble=loader.load(asset('hq-marble.webp'));marble.wrapS=marble.wrapT=T.RepeatWrapping;marble.colorSpace=T.SRGBColorSpace;
  const scheme={
    floor:material(0x817c76,{map:marble,shininess:34,specular:0x282522}),
    below:material(0x454e4b,{map:marble,shininess:6}),
    wall:material(0x4b4844,{map:marble,shininess:9}),
    tunnelWall:material(0x666b62,{map:marble,shininess:5}),
    trim:material(0x685947,{shininess:24}),
    black:material(0x262b29,{shininess:12}),
    metal:material(0x727777,{shininess:56,specular:0x514e47}),
    wood:material(0x634237,{shininess:19}),
    velvet:material(0x54323b,{shininess:7}),
    felt:material(0x3e5748,{shininess:9}),
    lamp:new T.MeshBasicMaterial({color:0xe2b77e}),
    green:new T.MeshBasicMaterial({color:0x82c295}),
    red:new T.MeshBasicMaterial({color:0xcc6749}),
  };
  const roomPaint=Object.fromEntries(Object.entries(palettes).map(([id,[floor,finish]])=>[id,{
    floor:material(floor,{map:marble,shininess:31,specular:0x1b1b1b}),
    finish:material(finish,{shininess:17}),
  }]));
  const chunks={L0:new Map(),B1:new Map()};
  function chunk(floor,x,z){
    const cx=Math.floor(x/7),cz=Math.floor(z/7),id=cx+':'+cz;
    if(!chunks[floor].has(id)){
      const group=new T.Group();floors[floor].add(group);
      chunks[floor].set(id,{group,x:cx*7+3.5,z:cz*7+3.5,batches:new Map()});
    }
    return chunks[floor].get(id);
  }
  function mesh(group,geometry,mat,x,y,z,w,h,d,yaw=0){
    const item=new T.Mesh(geometry,mat);
    item.position.set(x,y,z);item.scale.set(w,h,d);item.rotation.y=yaw;group.add(item);return item;
  }
  function piece(floor,mat,x,y,z,w,h,d,shape=unit,uvWorld=false){
    const parent=chunk(floor,x,z);
    const result=shape.clone();
    matrix.compose(position.set(x,y,z),rotation.identity(),scaling.set(w,h,d));result.applyMatrix4(matrix);
    if(uvWorld){
      const p=result.attributes.position,uv=result.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setXY(i,p.getX(i)*.72,p.getZ(i)*.72);
    }
    const list=parent.batches.get(mat)??[];list.push(result);parent.batches.set(mat,list);
  }
  const staticDoors=[];
  const locationProps=[];
  for(const [floor,data] of Object.entries(FLOORS)){
    const group=floors[floor]=new T.Group();scene.add(group);
    for(const r of data.tiles){
      const x=(r.x1+r.x2)/2,z=(r.z1+r.z2)/2;
      const paint=floor==='B1'?scheme.below:roomPaint[roomAt(floor,x,z)]?.floor??scheme.floor;
      piece(floor,paint,x,-.13,z,r.x2-r.x1,.26,r.z2-r.z1,unit,true);
    }
    for(const wall of data.walls){
      const aligned=wall.axis==='x',length=wall.to-wall.from,center=(wall.from+wall.to)/2;
      const x=aligned?center:wall.at,z=aligned?wall.at:center,h=floor==='B1'?2.22:2.94;
      const w=aligned?length:.19,d=aligned?.19:length;
      const parent=chunk(floor,x,z);
      const edge=new T.Group();parent.group.add(edge);
      const wallMat=(floor==='B1'?scheme.tunnelWall:scheme.wall).clone();
      mesh(edge,unit,wallMat,x,h/2,z,w-.002,h,d-.002);
      const trim=scheme.trim.clone();
      mesh(edge,unit,trim,x,.34,z,w+.034,.08,d+.034);
      wallParts.push({edge,floor,materials:[wallMat,trim],alpha:1,box:new T.Box3(new T.Vector3(x-w/2,0,z-d/2),new T.Vector3(x+w/2,h,z+d/2))});
      if(length>1.4){
        const faceOffset=aligned?.13:0;
        piece(floor,floor==='B1'?scheme.metal:scheme.black,x,h-.35,z+faceOffset,aligned?length:.12,.075,aligned?.065:length);
        if(floor==='B1'){
          piece(floor,scheme.metal,x+(aligned?0:.09),1.73,z+faceOffset,aligned?length:.12,.095,aligned?.095:length);
        }else{
          const notchX=aligned?x-.17:x,notchZ=aligned?z:z-.17;
          piece(floor,scheme.black,notchX,1.74,notchZ,aligned?.34:.20,.44,aligned?.20:.34);
          piece(floor,scheme.lamp,notchX,1.74,notchZ,aligned?.045:.22,.29,aligned?.22:.045);
        }
      }
    }
  }
  for(const room of ROOMS){
    const b=room.rect;
    for(const [x,z] of room.entries){
      const sideX=Math.abs(x-b.x1)<.01||Math.abs(x-b.x2)<.01;
      const nearMin=sideX?x===b.x1:z===b.z1;
      const parent=chunk('L0',x,z).group;
      const door=new T.Group();door.position.set(x,0,z);door.rotation.y=sideX?Math.PI*.5:0;
      parent.add(door);
      for(const edge of [-1,1])mesh(door,unit,scheme.trim,edge*1.03,1.45,0,.13,2.9,.24);
      mesh(door,unit,scheme.trim,0,2.85,0,2.18,.17,.24);
      const plaque=mesh(door,new T.PlaneGeometry(2.25,.61),new T.MeshBasicMaterial({
        map:textureSign(room.name.toUpperCase(),room.generator?`${room.generator} · AUXILIARY`:'FULL TILT HQ'),side:T.DoubleSide,
      }),0,2.53,nearMin?-.135:.135,1,1,1);
      if(nearMin)plaque.rotation.y=Math.PI;
      const plate=mesh(door,unit,scheme.black,0,1.19,0,1.94,2.37,.19);
      plate.visible=false;staticDoors.push({id:room.id,plate});
    }
    locationProps.push({x:(b.x1+b.x2)/2,z:(b.z1+b.z2)/2,floor:'L0',color:palettes[room.id][1]});
  }
  for(const p of PROPS){
    const {x,z,w,h,d,type}=p,paint=roomPaint[p.room].finish;
    if(h>1.5){
      piece('L0',scheme.black,x,h/2,z,w,h,d);
      for(let j=0;j<4;j++){
        const y=.34+j*.41;
        piece('L0',paint,x,y,z+d*.49,w-.075,.35,.035);
        piece('L0',scheme.trim,x+.22,y,z+d*.53,.20,.025,.032);
      }
      piece('L0',scheme.trim,x,h+.02,z,w+.02,.044,d+.02);
    }else if(type.includes('booth')){
      piece('L0',paint,x,.31,z,w,.62,d);
      piece('L0',scheme.velvet,x,.66,z,w-.16,.21,d-.14);
      piece('L0',scheme.velvet,x,1.01,z-d*.33,w-.13,.69,d*.27);
    }else{
      const top=/gaming|poker|roulette/.test(type)?scheme.felt:/prep|machine|bench/.test(type)?scheme.metal:scheme.wood;
      piece('L0',top,x,h-.095,z,w,.19,d,type==='roulette'?cylinder:unit);
      piece('L0',scheme.trim,x,h-.194,z,w+.01,.035,d+.01,type==='roulette'?cylinder:unit);
      for(const i of [-1,1])for(const j of [-1,1])piece('L0',paint,x+i*w*.36,.45,z+j*d*.34,.13,.9,.14);
      if(type.includes('control')||type.includes('monitor')){
        for(const i of [-1,1]){
          piece('L0',scheme.black,x+i*.47,h+.23,z-.19,.66,.42,.13);
          piece('L0',paint,x+i*.47,h+.24,z-.115,.57,.32,.016);
        }
      }else if(type==='roulette'){
        piece('L0',scheme.trim,x,h+.044,z,.42,.072,.42,cylinder);
        piece('L0',scheme.velvet,x,h+.09,z,.25,.028,.25,cylinder);
      }else{
        for(const i of [-1,1])piece('L0',paint,x+i*.42,h+.07,z-.14,.28,.14,.19);
      }
    }
  }
  const objectNodes=new Map();
  for(const t of STATIC_TARGETS){
    if(t.kind==='gate')continue;
    const group=chunk(t.floor,t.x,t.z).group;
    const node=new T.Group();node.position.set(t.x,0,t.z);group.add(node);
    const small=(mat,x,y,z,w,h,d)=>mesh(node,unit,mat,x,y,z,w,h,d);
    let indicator=null;
    switch(t.kind){
      case 'repair':
        small(scheme.black,0,.27,0,1.18,.54,.83);
        small(scheme.metal,0,.65,0,1.23,.58,.87);
        small(scheme.black,0,.79,.445,1.11,.33,.026);
        for(let i=0;i<6;i++)small(scheme.metal,0,.665+i*.043,.468,.92,.014,.021);
        small(scheme.trim,-.29,1.01,-.08,.55,.17,.37);
        indicator=small(scheme.red,-.29,1.11,-.03,.31,.027,.16);
        mesh(node,cylinder,scheme.metal,.43,.5,-.31,.24,1.12,.26);
        break;
      case 'loot':
        small(scheme.wood,0,.20,0,.59,.40,.44);
        indicator=small(scheme.trim,0,.416,0,.62,.055,.47);
        small(scheme.metal,.03,.31,.23,.18,.061,.023);
        break;
      case 'clue':
        small(scheme.black,0,.35,0,.42,.70,.34);
        small(scheme.metal,0,.704,0,.43,.025,.34);
        break;
      case 'extract':
        small(t.id==='A'?scheme.metal:scheme.wood,0,.012,0,1.33,.046,1.14);
        small(scheme.trim,0,.044,0,1.37,.022,.037);
        indicator=small(scheme.red,.42,.057,-.43,.16,.016,.16);
        break;
      case 'hatch':
        small(scheme.black,0,.016,0,.88,.045,.97);
        for(let q=-3;q<4;q++)small(scheme.metal,q*.11,.043,0,.042,.02,.83);
        break;
      default:
        small(scheme.black,0,.58,0,.46,1.16,.35);
        indicator=small(t.kind==='switch'?scheme.lamp:scheme.green,0,1.17,0,.39,.058,.28);
    }
    objectNodes.set(t.floor+':'+t.kind+':'+t.id,{node,indicator,t});
  }
  const gateNodes=new Map();
  for(const gate of GATES){
    const parent=chunk('B1',gate.x,gate.z).group;
    const group=new T.Group();group.position.set(gate.x,0,gate.z);parent.add(group);
    if(gate.axis==='x')group.rotation.y=Math.PI/2;
    for(let i=-5;i<=5;i++)mesh(group,unit,scheme.metal,i*.20,1.04,0,.045,2.08,.07);
    for(const y of [.13,1.22,2.01])mesh(group,unit,scheme.black,0,y,0,2.39,.077,.14);
    const lamp=mesh(parent,unit,scheme.trim,gate.x,2.14,gate.z,.21,.09,.23);
    gateNodes.set(gate.id,{group,lamp});
  }
  for(const floor of ['L0','B1'])for(const bucket of chunks[floor].values()){
    for(const [mat,geos] of bucket.batches){
      const combined=mergeGeometries(geos);
      const mesh=new T.Mesh(combined,mat);mesh.receiveShadow=true;bucket.group.add(mesh);
      geos.forEach(g=>g.dispose());
    }
    bucket.batches.clear();
  }
  const ambience=new T.HemisphereLight(0xb9cacc,0x534439,.78), fill=new T.DirectionalLight(0xffe4bf,.57);
  fill.position.set(4,12,7);scene.add(ambience,fill);
  const stageLight=new T.PointLight(0xffbf86,29,10,1.35);scene.add(stageLight);
  const patchLight=new T.PointLight(0xe9ecc9,10,3.8,1.35);patchLight.visible=false;scene.add(patchLight);
  const flash=new T.SpotLight(0xfff2d4,72,11,.39,.6,1.25);flash.visible=false;scene.add(flash,flash.target);
  const avatar=new Map(),mover=new T.Group();scene.add(mover);
  const character=await new GLTFLoader().loadAsync(asset('samoxic-lod2.glb'));
  const library=new Map(character.animations.filter(c=>steps.includes(c.name)).map(c=>[c.name,c]));
  const strikeTimes=[0,.52,1.04,1.25,1.35,1.55];
  const strikeEuler=new T.Euler();
  const strikeOffsets={
    chest:[[0,0,0],[0,-.20,.07],[0,-.28,.10],[.06,-.13,.05],[.13,.37,-.06],[0,0,0]],
    upper_arm_R:[[0,0,0],[-.41,.24,.16],[-.66,.36,.21],[-.69,.14,.08],[-1.40,-.24,-.12],[0,0,0]],
    forearm_R:[[0,0,0],[-.70,-.12,.06],[-.91,-.16,.09],[-.78,0,0],[-.16,-.06,0],[0,0,0]],
  };
  const strikeTracks=Object.entries(strikeOffsets).map(([bone,poses])=>{
    const rest=character.scene.getObjectByName(bone)?.quaternion;
    if(!rest)return null;
    const keys=poses.flatMap(pose=>rest.clone().multiply(new T.Quaternion().setFromEuler(strikeEuler.set(...pose))).toArray());
    return new T.QuaternionKeyframeTrack(bone+'.quaternion',strikeTimes,keys);
  }).filter(Boolean);
  library.set('strike',new T.AnimationClip('strike',strikeTimes.at(-1),strikeTracks));
  const actorPalette=[0xa87e70,0x82a492,0x92a593,0xbd9982,0x929aae,0xa391a2,0xaaa073,0xa17b71,0x739b91,0xab8b76,0x93a0b0,0x8c9d7d];
  function actorNode(rec){
    let a=avatar.get(rec.id);
    if(!a){
      const group=new T.Group(),model=clone(character.scene);
      group.add(model);mover.add(group);
      model.traverse(m=>{
        if(m.isMesh){
          m.material=m.material.clone();
          if(/fabric|leather/i.test(m.material.name))m.material.color.lerp(new T.Color(actorPalette[Array.from(rec.character).reduce((sum,ch)=>sum+ch.charCodeAt(0),0)%actorPalette.length]),.57);
          m.castShadow=true;
        }
      });
      const lens=model.getObjectByName('flashlight_mount')??model;
      const device=mesh(lens,unit,scheme.black,0,.055,0,.044,.16,.049);
      device.visible=false;
      const shadow=new T.Mesh(new T.CircleGeometry(.43,16),new T.MeshBasicMaterial({color:0x000000,opacity:.27,transparent:true,depthWrite:false}));
      shadow.rotation.x=-Math.PI/2;shadow.position.y=.019;group.add(shadow);
      a={group,model,device,lens,shadow,mixer:new T.AnimationMixer(model),clip:null,action:null,lastFloor:rec.floor,active:false};
      avatar.set(rec.id,a);
    }
    return a;
  }
  const views=new T.Ray(),candidate=new T.Vector3(),cameraGoal=new T.Vector3(),follow=new T.Vector3();
  const aimRay=new T.Raycaster(),ground=new T.Plane(new T.Vector3(0,1,0),0),pointer=new T.Vector2();
  let yaw=.48,desired=.48,quality='low',scale=.73,brightness=1,floorSeen=null,frameStats=[],scaleAt=0;
  let aspect=16/9,matchId;
  const profiles={low:{dpr:1,min:.52},standard:{dpr:1.25,min:.67},high:{dpr:1.6,min:.83}};
  function resize(){
    aspect=innerWidth/Math.max(1,innerHeight);
    const h=Math.max(6.3,12/aspect);
    Object.assign(camera,{left:-h*aspect/2,right:h*aspect/2,top:h/2,bottom:-h/2,near:.1,far:65});
    camera.updateProjectionMatrix();
    webgl.setPixelRatio(Math.min(devicePixelRatio||1,profiles[quality].dpr)*scale);
    webgl.setSize(innerWidth,innerHeight,false);
  }
  window.addEventListener('resize',resize);resize();
  const sparks=new T.Group();scene.add(sparks);
  const motes=Array.from({length:24},()=>mesh(sparks,new T.SphereGeometry(1,5,4),scheme.lamp,0,0,0,.026,.026,.026));
  const fxLight=new T.PointLight(0xff8944,0,4.2,1.8);
  fxLight.visible=false;scene.add(fxLight);
  const picture=(name,tint,count,blending,rate)=>{
    const texture=loader.load(asset(`fx/${name}.png`));
    texture.colorSpace=T.SRGBColorSpace;
    texture.repeat.set(.25,.25);
    const sprites=Array.from({length:count},()=>{
      const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,color:tint,blending,depthWrite:false,opacity:0}));
      sprite.visible=false;scene.add(sprite);return sprite;
    });
    return {texture,sprites,rate};
  };
  const flameFx=picture('fire',0xffdfae,4,T.AdditiveBlending,19);
  const smokeFx=picture('smoke',0x897e70,4,T.NormalBlending,12);
  const sparkFx=picture('sparks',0xffc476,2,T.AdditiveBlending,24);
  const pickups=Array.from({length:12},()=>mesh(mover,unit,scheme.green,0,0,0,.24,.12,.20));
  const detected=Array.from({length:4},()=>mesh(mover,cylinder,scheme.red,0,0,0,.38,.038,.38));
  const warning=new T.Mesh(new T.PlaneGeometry(RULES.attackWidth*2,RULES.attackRange),new T.MeshBasicMaterial({color:0xb43c30,transparent:true,opacity:.32,depthWrite:false,side:T.DoubleSide}));
  warning.visible=false;scene.add(warning);
  function flashingActor(s,me){
    const lit=me.flash?me:s.actors.find(v=>v.flash&&Math.hypot(v.x-me.x,v.z-me.z)<7);
    flash.visible=!!lit;
    if(!lit)return;
    const actor=avatar.get(lit.id);
    if(!actor)return;
    actor.lens.getWorldPosition(flash.position);
    flash.position.y=Math.max(.36,flash.position.y);
    const yaw=lit.aim??lit.facing,dx=Math.sin(yaw),dz=Math.cos(yaw);
    let d=1.2;
    for(let run=1.4;run<=10;run+=.65){
      const point={x:lit.x+dx*run,z:lit.z+dz*run,floor:lit.floor};
      if(!lineClear({gates:Object.fromEntries(s.gates.map(g=>[g.id,g])),generators:Object.fromEntries(Object.entries(s.generators).map(([id,v])=>[id,{progress:v.online?1:0}])),rules:{repair:1},contracted:s.contracted,outcome:s.outcome},lit,point))break;
      d=run;
    }
    flash.distance=d+.45;
    flash.target.position.set(flash.position.x+dx*8,flash.position.y-2.6,flash.position.z+dz*8);
    flash.target.updateMatrixWorld();
    flash.castShadow=quality!=='low';
  }
  function render(s,position,dt){
    const start=performance.now();
    const me=s?.me&&Number.isFinite(s.me.x)?{...s.me,...position}:null;
    if(matchId!==s?.matchId){
      for(const a of avatar.values()){
        a.mixer.stopAllAction();a.mixer.uncacheRoot(a.model);
        a.model.traverse(object=>{if(object.isMesh)object.material.dispose();});
        a.shadow.geometry.dispose();a.shadow.material.dispose();mover.remove(a.group);
      }
      avatar.clear();matchId=s?.matchId;
    }
    yaw+=angle(desired,yaw)*(1-Math.exp(-8*dt));
    const currentFloor=me?.floor??'L0';
    const x=me?.x??35,z=me?.z??31;
    cameraGoal.set(x-Math.sin(yaw)*.76+(me?.vx??0)*.17,.95,z-Math.cos(yaw)*.76+(me?.vz??0)*.17);
    if(floorSeen!==currentFloor){follow.copy(cameraGoal);floorSeen=currentFloor;}
    follow.lerp(cameraGoal,1-Math.exp(-7*dt));
    camera.position.set(follow.x+Math.sin(yaw)*14,follow.y+14/Math.sqrt(3),follow.z+Math.cos(yaw)*14);
    camera.lookAt(follow);camera.updateMatrixWorld();
    for(const [id,world] of Object.entries(floors)){
      world.visible=id===currentFloor;
      if(world.visible)for(const bucket of chunks[id].values())bucket.group.visible=Math.hypot(bucket.x-x,bucket.z-z)<(quality==='low'?15:18);
    }
    candidate.set(x,.50,z);
    views.set(camera.position,candidate.clone().sub(camera.position).normalize());
    const length=candidate.distanceTo(camera.position);
    for(const wall of wallParts){
      if(wall.floor!==currentFloor||!wall.edge.parent.visible)continue;
      const hit=views.intersectBox(wall.box,cameraGoal);
      const goal=hit&&cameraGoal.distanceTo(camera.position)<length?.12:1;
      wall.alpha+=(goal-wall.alpha)*(1-Math.exp(-8*dt));if(Math.abs(wall.alpha-goal)<.024)wall.alpha=goal;
      for(const mat of wall.materials){mat.transparent=wall.alpha<.99;mat.opacity=wall.alpha;mat.depthWrite=wall.alpha>.96;}
    }
    const visible=new Set();
    if(me)for(const [index,rec] of [me,...s.actors].entries()){
      const a=actorNode(rec);
      visible.add(rec.id);a.group.visible=true;
      const lerp=index===0?1:1-Math.exp(-13*dt);
      if(a.lastFloor!==rec.floor||!a.active){a.group.position.set(rec.x,0,rec.z);a.lastFloor=rec.floor;}
      else a.group.position.lerp(candidate.set(rec.x,0,rec.z),lerp);
      a.active=true;a.group.rotation.y+=angle(rec.attack?.yaw??rec.facing,a.group.rotation.y)*(1-Math.exp(-15*dt));
      const speed=Math.hypot(rec.vx,rec.vz);
      const name=rec.health==='DOWN'?'crawl':rec.attack?'strike':rec.action?actionClip[rec.action.kind]??'idle':rec.flash?speed>.11?'flashlight_walk':'flashlight_hold':
        rec.health==='INJURED'?(speed>.11?'injured_walk':'injured_idle'):speed>2.82?'run':speed>.11?'walk':'idle';
      if(a.clip!==name){
        const animation=a.mixer.clipAction(library.get(name)??library.get('idle'));
        if(a.action&&a.action!==animation)a.action.fadeOut(.16);
        if(name==='strike')animation.setLoop(T.LoopOnce,1);
        animation.reset().fadeIn(.16).play();a.action=animation;a.clip=name;
      }
      a.action.timeScale=cap(name==='crawl'?speed/.62:name==='run'?speed/4:name==='walk'?speed/2.5:1,.25,1.4);
      a.mixer.update(dt);a.device.visible=rec.flash;
    }
    for(const [id,a] of avatar)if(!visible.has(id)){a.group.visible=false;a.active=false;}
    if(patchLight.visible||s?.beamPatches?.length){
      const patch=s?.beamPatches?.[0];patchLight.visible=!!patch;
      if(patch)patchLight.position.set(patch.x,.7,patch.z);
    }
    const mode=s?.lighting??0,hall=currentFloor==='B1';
    ambience.intensity=(mode===3?.22:hall?.84:1.16)*brightness;
    fill.intensity=(mode===3?.045:.52)*brightness;
    stageLight.color.setHex(mode===1?0x8ab39b:mode===2?0xe47865:hall?0xb3baa2:0xffbd7f);
    stageLight.intensity=(mode===3?0:hall?18:26)*brightness;
    const fixture=locationProps.find(p=>p.floor===currentFloor&&Math.hypot(p.x-x,p.z-z)<4.15);
    const interior=fixture&&mode===0;
    stageLight.position.set(interior?x*.6+fixture.x*.4:x-.75,hall?2.15:3,interior?z*.6+fixture.z*.4:z-1.3);
    for(const door of staticDoors)door.plate.visible=s?.rooms?.[door.id]===false;
    for(const {t,indicator,node} of objectNodes.values()){
      if(!s?.generators)break;
      if(t.kind==='repair')indicator.material=s.generators[t.id]?.online?scheme.green:scheme.red;
      if(t.kind==='extract'){indicator.material=s.exits[t.id]?.open?scheme.green:scheme.red;node.visible=t.id==='A'||s.exits.B.eligible;}
      if(t.kind==='loot'){
        const box=s.loot.find(v=>v.id===t.id);
        indicator.rotation.x=box?.searched?.48:0;
        indicator.material=box?.burn?scheme.black:scheme.trim;
      }
    }
    if(s?.gates)for(const g of s.gates){
      const entry=gateNodes.get(g.id);if(!entry)continue;
      const remaining=g.until?cap((g.until-s.now)/2,0,1):0;
      const up=g.state==='open'?1:g.state==='opening'?1-remaining:g.state==='closing'?remaining:0;
      entry.group.position.y=up*2.14;entry.lamp.material=g.state==='open'?scheme.green:g.state==='closed'?scheme.red:scheme.lamp;
    }
    if(me)flashingActor(s,me);else flash.visible=false;
    const telegraph=me?[me,...s.actors].find(a=>a.attack):null;
    warning.visible=!!telegraph;
    if(telegraph){
      const a=telegraph.attack;
      warning.position.set(a.x+Math.sin(a.yaw)*RULES.attackRange/2,.030,a.z+Math.cos(a.yaw)*RULES.attackRange/2);
      warning.rotation.set(-Math.PI/2,0,-a.yaw);
    }
    const fire=me&&s.loot.find(v=>v.burn&&s.now-v.burn<12);
    const origin=fire&&STATIC_TARGETS.find(t=>t.id===fire.id);
    sparks.visible=!!origin;
    if(origin){
      const count=quality==='low'?9:quality==='standard'?17:24;
      for(const [i,p] of motes.entries()){
        p.visible=i<count;
        const life=((s.now-fire.burn)*.83+i*.116)%1;
        p.position.set(origin.x+Math.sin(i*4.2+life)*.54,.45+life*1.43,origin.z+Math.cos(i*2.8)*.4);
      }
    }
    const working=me&&[me,...s.actors].find(a=>a.action?.kind==='repair'&&
      (s.now-a.action.start)%1.5<.25);
    const runFx=(effect,at,age,type)=>{
      const frame=Math.floor(age*effect.rate)%16;
      effect.texture.offset.set((frame%4)*.25,(3-Math.floor(frame/4))*.25);
      let count=0;
      for(const [index,sprite] of effect.sprites.entries()){
        sprite.visible=Boolean(at)&&(index<2||quality!=='low');
        if(!sprite.visible)continue;
        count++;
        const phase=(age*.65+index*.22)%1;
        const height=type==='smoke'?1.13+phase*1.55:type==='spark'?1.07:.60+index*.105;
        sprite.position.set(at.x+(index-1)*.25+phase*.16,height,at.z+Math.sin(index*3+age)*.17);
        const size=type==='flame'?.95+index*.09:type==='smoke'?.45+phase*.87:.48;
        sprite.scale.set(size,size*(type==='flame'?1.2:1),1);
        sprite.material.opacity=type==='smoke'?.46*(1-phase):type==='flame'?.70:.75;
      }
      return count;
    };
    const age=origin?s.now-fire.burn:0;
    fxLight.visible=!!origin;
    if(origin){fxLight.position.set(origin.x,1.2,origin.z);fxLight.intensity=8+Math.sin(age*21)*2.3;}
    const effects=runFx(flameFx,origin,age,'flame')+runFx(smokeFx,origin,age,'smoke')+
      runFx(sparkFx,working,working?s.now-working.action.start:0,'spark');
    for(const [i,node] of pickups.entries()){
      const item=me&&s.items?.[i];node.visible=!!item;
      if(item){node.position.set(item.x,.18,item.z);node.rotation.y=s.now*.85;}
    }
    for(const [i,node] of detected.entries()){
      const trap=me&&s.traps?.[i];node.visible=!!trap;
      if(trap)node.position.set(trap.x,.02,trap.z);
    }
    webgl.render(scene,camera);
    const cost=performance.now()-start;
    if(dt>0&&dt<.65){
      frameStats.push(dt*1000);
      if(frameStats.length>120)frameStats.shift();
    }
    if(start-scaleAt>2500&&frameStats.length>30){
      scaleAt=start;
      const average=frameStats.reduce((a,b)=>a+b,0)/frameStats.length;
      const next=cap(scale+(average>43?-.075:average<24?.04:0),profiles[quality].min,1);
      if(Math.abs(scale-next)>.004){scale=next;resize();}
    }
    return {calls:webgl.info.render.calls,triangles:webgl.info.render.triangles,textures:webgl.info.memory.textures,cost,
      actors:visible.size,effects,quality,frameTime:dt*1000,fps:frameStats.length*1000/(frameStats.reduce((a,b)=>a+b,0)||1),width:webgl.domElement.width,height:webgl.domElement.height};
  }
  return {
    render,get yaw(){return yaw;},rotate(side){desired+=side*Math.PI/2;},
    preset(next){if(profiles[next]){quality=next;scale=next==='low'?.73:1;resize();}},
    brightness(value){brightness=cap(Number(value)||1,.75,1.25);},
    aim(at,p){
      if(!at||!p)return null;
      pointer.set(at.x/innerWidth*2-1,1-at.y/innerHeight*2);
      aimRay.setFromCamera(pointer,camera);
      if(!aimRay.ray.intersectPlane(ground,candidate))return null;
      return Math.atan2(candidate.x-p.x,candidate.z-p.z);
    },
  };
}
