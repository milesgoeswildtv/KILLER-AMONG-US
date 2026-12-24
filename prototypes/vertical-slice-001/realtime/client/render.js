import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { FLOORS, ROOMS, PROPS, GATES, STATIC_TARGETS, HATCHES, roomAt, lineClear, distance } from '../shared/world.js';
import { BLACKOUT_RULES, RULES } from '../shared/config.js';
import { roleKey, rosterById } from '../shared/roster.js';
import { asset } from '../../src/assets.js';
import { adaptiveResolution, graphicsOptions } from './graphics.js';
import { frameMeter, webglTimers } from './diagnostics.js';
import { buildRegions, wallInstances } from './region.js';
import { CAMERA_ELEVATION, CAMERA_MAGNIFICATION, CAMERA_COMPARISONS, cameraBounds } from './camera.js';
import { blackoutLighting } from './blackout-light.js';
import { flashlightHaze, workshopArt, workshopDust, workshopSurface } from './workshop.js';
import { cinematicGrade } from './grade.js';
import { rosterClips, strikeMotion } from './roster-motion.js';
import { attackCue, kitMarkers } from './kit-visuals.js';
import { headquartersFinishes } from './hq-finishes.js';
import { casinoStudio } from './casino-studio.js';
import { vaultStudio } from './vault-studio.js';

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
const unit=new T.BoxGeometry(1,1,1),cylinder=new T.CylinderGeometry(.5,.5,1,12);
const cap=T.MathUtils.clamp;

function signAtlas(){
  const cellWidth=424,cellHeight=140,columns=3;
  const canvas=document.createElement('canvas');
  canvas.width=cellWidth*columns;
  canvas.height=cellHeight*Math.ceil(ROOMS.length/columns);
  const draw=canvas.getContext('2d');
  draw.fillStyle='#171b1b';draw.fillRect(0,0,canvas.width,canvas.height);
  draw.textAlign='center';
  const signs=new Map();
  for(const [index,room] of ROOMS.entries()){
    const left=(index%columns)*cellWidth+2,top=Math.floor(index/columns)*cellHeight+2;
    draw.strokeStyle='#8e7552';draw.strokeRect(left+7,top+7,406,122);
    draw.fillStyle='#d2c1a3';draw.font='31px Georgia';draw.fillText(room.name.toUpperCase(),left+210,top+59,377);
    draw.fillStyle='#a8a99a';draw.font='18px sans-serif';
    draw.fillText(room.generator?`${room.generator} · AUXILIARY`:'FULL TILT HQ',left+210,top+96,377);
    const geometry=new T.PlaneGeometry(2.25,.61);
    const uvs=geometry.getAttribute('uv');
    for(let i=0;i<uvs.count;i++){
      uvs.setXY(i,(left+uvs.getX(i)*420)/canvas.width,1-(top+(1-uvs.getY(i))*136)/canvas.height);
    }
    signs.set(room.id,geometry);
  }
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
  return {signs,material:new T.MeshBasicMaterial({map:texture,side:T.DoubleSide})};
}

export async function renderer(element,{benchmark=false,rosterModels=!benchmark,artStudio=true,initial={},onContextChange,createEngine,characterLod,flashBudget=1}={}){
  const portable=initial.preset==='low'||(!benchmark&&matchMedia('(pointer:coarse)').matches);
  const webgl=createEngine?await createEngine():new T.WebGLRenderer({antialias:!portable,powerPreference:portable?'default':'high-performance'});
  webgl.setClearColor(0x121719);
  webgl.outputColorSpace=T.SRGBColorSpace;
  webgl.toneMapping=T.ACESFilmicToneMapping;webgl.toneMappingExposure=1.12;
  webgl.shadowMap.enabled=true;webgl.shadowMap.type=T.PCFShadowMap;
  element.appendChild(webgl.domElement);
  const gl=webgl.isWebGLRenderer?webgl.getContext():null;
  const adapterInfo=gl?.getExtension('WEBGL_debug_renderer_info');
  const adapter=adapterInfo?gl.getParameter(adapterInfo.UNMASKED_RENDERER_WEBGL):webgl.backend?.device?.adapterInfo?.architecture??null;
  const api=gl?'WebGL 2':'WebGPU';
  const sectorLight=blackoutLighting(Boolean(gl));
  const gpuTimer=webglTimers(gl),meter=frameMeter(),adjustment=adaptiveResolution();
  const scene=new T.Scene(), camera=new T.OrthographicCamera();
  const floors={L0:new T.Group(),B1:new T.Group()};
  scene.add(floors.L0,floors.B1);
  const regionIndex=buildRegions(floors);
  const fading=new Set(),fadePool=new Map();
  const hiddenMatrix=new T.Matrix4().makeScale(0,0,0);
  let options=graphicsOptions(initial);
  let lost=false,resizeQueued=true;
  webgl.domElement.addEventListener('webglcontextlost',event=>{
    event.preventDefault();lost=true;meter.reset();gpuTimer.clear();onContextChange?.('lost');
  });
  webgl.domElement.addEventListener('webglcontextrestored',()=>{
    lost=false;resizeQueued=true;meter.reset();onContextChange?.('restored');
  });
  const loader=new T.TextureLoader(),grade=cinematicGrade(webgl);
  const marble=loader.load(asset('hq-marble.webp'));marble.wrapS=marble.wrapT=T.RepeatWrapping;marble.colorSpace=T.SRGBColorSpace;
  const scheme={
    floor:material(0x817c76,{map:marble,shininess:34,specular:0x282522}),
    below:material(0x4e5650,{shininess:6}),
    wall:material(0x5c5550,{shininess:12}),
    tunnelWall:material(0x777b70,{shininess:5}),
    trim:material(0x685947,{shininess:24}),
    black:material(0x262b29,{shininess:12}),
    metal:material(0x828888,{shininess:52,specular:0x514e47}),
    brushed:new T.MeshStandardMaterial({color:0x969f9e,roughness:.58,metalness:.31}),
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
  for(const mat of [...Object.values(scheme).filter(m=>!m.isMeshBasicMaterial),scheme.lamp,
    ...Object.values(roomPaint).flatMap(Object.values)])sectorLight.material(mat);
  for(const mat of [scheme.floor,scheme.below,...Object.values(roomPaint).map(paint=>paint.floor)])sectorLight.material(mat,{beam:true});
  const chunk=regionIndex.chunk;
  function mesh(group,geometry,mat,x,y,z,w,h,d,yaw=0){
    const item=new T.Mesh(geometry,mat);
    item.position.set(x,y,z);item.scale.set(w,h,d);item.rotation.y=yaw;group.add(item);return item;
  }
  function piece(floor,mat,x,y,z,w,h,d,shape=unit,detail=false,casts=false){
    regionIndex.piece(chunk(floor,x,z),mat,shape,[x,y,z,w,h,d,0],{detail,casts});
  }
  const finishes=headquartersFinishes({loader,scheme,section:chunk,piece,mesh,cube:unit,cylinder});
  const workshop=workshopArt({loader,sectorLight,regionIndex,mesh,webgl});
  const [casino,vault]=await Promise.all([
    artStudio?casinoStudio(sectorLight):null,
    gl?vaultStudio({loader,sectorLight,occlusion:finishes.occlusion}):null,
  ]);
  if(casino){
    const floor=roomPaint.casino.floor;
    floor.color.setHex(0xb6a8a0);
    floor.shininess=44;
    sectorLight.material(floor,{beam:true,floor:true});
  }
  const staticDoors=[];
  const locationProps=[];
  for(const [floor,data] of Object.entries(FLOORS)){
    for(const r of data.tiles){
      const x=(r.x1+r.x2)/2,z=(r.z1+r.z2)/2;
      const room=roomAt(floor,x,z);
      const paint=floor==='B1'?scheme.below:vault&&room==='vault'?vault.paint.floor:roomPaint[room]?.floor??scheme.floor;
      const ref=floor==='L0'&&workshopSurface(x,z);
      regionIndex.slab(chunk(floor,x,z),ref?workshop.paints[ref==='shop'?'floor':'link']:paint,r);
    }
    for(const wall of data.walls){
      const aligned=wall.axis==='x',length=wall.to-wall.from,center=(wall.from+wall.to)/2;
      const x=aligned?center:wall.at,z=aligned?wall.at:center,h=floor==='B1'?2.22:2.94;
      const w=aligned?length:.19,d=aligned?.19:length;
      const parent=chunk(floor,x,z);
      const edge=new T.Group();edge.visible=false;parent.group.add(edge);
      const style=floor==='L0'&&workshopSurface(x,z);
      const vaultWall=floor==='L0'&&vault?.containsWall(wall);
      const wallMat=vaultWall?vault.paint.wall:style?workshop.paints[style==='shop'?'wall':'linkWall']:floor==='B1'?scheme.tunnelWall:scheme.wall;
      const panelMesh=mesh(edge,unit,wallMat,x,h/2,z,w-.002,h,d-.002);
      const trimMesh=mesh(edge,unit,scheme.trim,x,.34,z,w+.034,.08,d+.034);
      const cladding=vaultWall?vault.wall(wall,parent.group):style?workshop.decorateWall(wall,edge,style):null;
      parent.walls.push({edge,cladding,meshes:[panelMesh,trimMesh],base:[wallMat,scheme.trim],alpha:1,parent,
        panel:[x,h/2,z,w-.002,h,d-.002,0],trim:[x,.34,z,w+.034,.08,d+.034,0],
        box:new T.Box3(new T.Vector3(x-w/2,0,z-d/2),new T.Vector3(x+w/2,h,z+d/2))});
      if(!vaultWall&&!style&&length>1.4){
        finishes.wall(floor,wall);
        const faceOffset=aligned?.13:0;
        piece(floor,floor==='B1'?scheme.metal:scheme.black,x,h-.35,z+faceOffset,aligned?length:.12,.075,aligned?.065:length,unit,true);
        if(floor==='B1'){
          piece(floor,scheme.metal,x+(aligned?0:.09),1.73,z+faceOffset,aligned?length:.12,.095,aligned?.095:length,unit,true);
        }else{
          const notchX=aligned?x-.17:x,notchZ=aligned?z:z-.17;
          piece(floor,scheme.black,notchX,1.74,notchZ,aligned?.34:.20,.44,aligned?.20:.34);
          piece(floor,scheme.lamp,notchX,1.74,notchZ,aligned?.045:.22,.29,aligned?.22:.045);
        }
      }
    }
  }
  const signage=signAtlas();
  sectorLight.material(signage.material);
  for(const room of ROOMS){
    const b=room.rect;
    for(const [x,z] of room.entries){
      const sideX=Math.abs(x-b.x1)<.01||Math.abs(x-b.x2)<.01;
      const nearMin=sideX?x===b.x1:z===b.z1;
      const region=chunk('L0',x,z);
      const parent=region.group;
      const door=new T.Group();door.position.set(x,0,z);door.rotation.y=sideX?Math.PI*.5:0;
      parent.add(door);
      const jamb=room.id==='workshop'?workshop.paints.steel:scheme.trim;
      if(vault&&room.id==='vault')vault.portal(door);
      else if(casino&&room.id==='casino')casino.portal(door);
      else {
        for(const edge of [-1,1]){
          mesh(door,unit,jamb,edge*1.03,1.45,0,.13,2.9,.24);
          if(room.id==='workshop')mesh(door,unit,workshop.paints.oxide,edge*1.03,.31,0,.17,.60,.27);
        }
        mesh(door,unit,jamb,0,2.85,0,2.18,.17,.24);
      }
      const plaque=mesh(door,signage.signs.get(room.id),signage.material,0,2.53,nearMin?-.135:.135,1,1,1);
      if(nearMin)plaque.rotation.y=Math.PI;
      let plate;
      if(vault&&room.id==='vault'){
        plate=new T.Group();
        door.add(plate);
        vault.panel(plate);
      }else plate=mesh(door,unit,scheme.black,0,1.19,0,1.94,2.37,.19);
      plate.visible=false;plate.castShadow=true;staticDoors.push({id:room.id,plate});
    }
    locationProps.push({x:(b.x1+b.x2)/2,z:(b.z1+b.z2)/2,floor:'L0',color:palettes[room.id][1]});
  }
  workshop.floorDetails();
  vault?.layout(chunk);
  for(const p of PROPS){
    if(vault&&p.room==='vault'){vault.furniture(p,chunk('L0',p.x,p.z).group);continue;}
    if(p.room==='workshop'){workshop.furniture(p);continue;}
    if(casino&&p.room==='casino'){casino.furniture(p,chunk('L0',p.x,p.z).group);continue;}
    finishes.prop(p);
    const {x,z,w,h,d,type}=p,paint=roomPaint[p.room].finish;
    if(h>1.5){
      piece('L0',scheme.black,x,h/2,z,w,h,d,unit,false,true);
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
  const objectNodes=[];
  for(const t of STATIC_TARGETS){
    if(t.kind==='gate')continue;
    const region=chunk(t.floor,t.x,t.z);
    const node=new T.Group();node.position.set(t.x,0,t.z);region.group.add(node);
    const dynamic=(mat,x,y,z,w,h,d)=>mesh(node,unit,mat,x,y,z,w,h,d);
    const small=(mat,x,y,z,w,h,d)=>t.kind==='extract'&&t.id==='B'?dynamic(mat,x,y,z,w,h,d):
      regionIndex.piece(region,mat,unit,[t.x+x,y,t.z+z,w,h,d,0],{shadow:false});
    let indicator=null;
    switch(t.kind){
      case 'repair':
        if(vault&&t.id==='NW'){indicator=vault.generator(node);break;}
        if(t.id==='SW'){
          indicator=workshop.generator(node);
          casino?.generator(node);
          break;
        }
        small(scheme.black,0,.27,0,1.18,.54,.83);
        small(scheme.metal,0,.65,0,1.23,.58,.87);
        small(scheme.black,0,.79,.445,1.11,.33,.026);
        for(let i=0;i<6;i++)small(scheme.metal,0,.665+i*.043,.468,.92,.014,.021);
        small(scheme.trim,-.29,1.01,-.08,.55,.17,.37);
        indicator=dynamic(scheme.red,-.29,1.11,-.03,.31,.027,.16);
        regionIndex.piece(region,scheme.metal,cylinder,[t.x+.43,.5,t.z-.31,.24,1.12,.26,0],{shadow:false});
        break;
      case 'loot':
        if(vault&&t.room==='vault'){indicator=vault.supplyCase(node);break;}
        if(t.room==='workshop'){
          indicator=workshop.supplyCase(node);
          break;
        }
        small(scheme.wood,0,.20,0,.59,.40,.44);
        indicator=dynamic(scheme.trim,0,.416,0,.62,.055,.47);
        small(scheme.metal,.03,.31,.23,.18,.061,.023);
        break;
      case 'clue':
        small(scheme.black,0,.35,0,.42,.70,.34);
        small(scheme.metal,0,.704,0,.43,.025,.34);
        break;
      case 'extract':
        small(t.id==='A'?scheme.metal:scheme.wood,0,.012,0,1.33,.046,1.14);
        small(scheme.trim,0,.044,0,1.37,.022,.037);
        indicator=dynamic(scheme.red,.42,.057,-.43,.16,.016,.16);
        break;
      case 'hatch':
        small(scheme.black,0,.016,0,.88,.045,.97);
        for(let q=-3;q<4;q++)small(scheme.metal,q*.11,.043,0,.042,.02,.83);
        indicator=dynamic(scheme.red,.35,.051,-.33,.12,.018,.12);
        break;
      default:
        small(scheme.black,0,.58,0,.46,1.16,.35);
        indicator=dynamic(t.kind==='switch'?scheme.lamp:scheme.green,0,1.17,0,.39,.058,.28);
    }
    if(t.kind==='loot')indicator.userData.moves=true;
    if(indicator)objectNodes.push({node,indicator,t});
  }
  const gateNodes=new Map(),gateShadow=new T.MeshBasicMaterial({colorWrite:false,depthWrite:false});
  for(const gate of GATES){
    const parent=chunk('B1',gate.x,gate.z).group;
    const group=new T.Group();group.position.set(gate.x,0,gate.z);group.userData.moves=true;parent.add(group);
    if(gate.axis==='x')group.rotation.y=Math.PI/2;
    for(let i=-5;i<=5;i++)mesh(group,unit,scheme.metal,i*.20,1.04,0,.045,2.08,.07);
    for(const y of [.13,1.22,2.01])mesh(group,unit,scheme.black,0,y,0,2.39,.077,.14);
    mesh(group,unit,gateShadow,0,1.04,0,2.39,2.08,.09);
    group.traverse(item=>{if(item.isMesh)item.castShadow=true;});
    const lamp=mesh(parent,unit,scheme.trim,gate.x,2.14,gate.z,.21,.09,.23);
    gateNodes.set(gate.id,{group,lamp});
  }
  for(const regions of Object.values(regionIndex.floors)){
    for(const region of regions.values()){
      const materials=new Map();
      for(const wall of region.walls){
        const key=wall.base[0];
        if(!materials.has(key))materials.set(key,[]);
        materials.get(key).push(wall);
      }
      for(const [finish,walls] of materials){
        const panels=wallInstances(region.group,unit,finish,walls,'panel');
        panels.castShadow=true;
        walls.forEach((wall,index)=>{
          wall.panelBatch=panels;wall.panelIndex=index;wall.meshes[0].castShadow=true;
        });
      }
      region.trim=wallInstances(region.group,unit,scheme.trim,region.walls,'trim');
    }
  }
  regionIndex.finish();
  function freezeStatic(object,animatedParent=false){
    const moves=object.userData.moves===true;
    const animated=animatedParent||moves;
    object.matrixAutoUpdate=moves;
    object.matrixWorldAutoUpdate=animated;
    for(const child of object.children)freezeStatic(child,animated);
  }
  for(const floor of Object.values(floors)){
    floor.updateMatrixWorld(true);
    freezeStatic(floor);
  }
  const ambience=new T.HemisphereLight(0xb9cacc,0x534439,.78), fill=new T.DirectionalLight(0xffe4bf,.57);
  fill.position.set(4,12,7);scene.add(ambience,fill);
  const stageLight=new T.PointLight(0xffbf86,29,10,1.35);scene.add(stageLight);
  const shopFixture=new T.PointLight(0xc6e4db,26,3.15,1.85);
  shopFixture.position.set(9.6,2.2,46.68);shopFixture.visible=false;scene.add(shopFixture);
  const patchLight=new T.PointLight(0xe9ecc9,10,3.8,1.35);patchLight.visible=false;scene.add(patchLight);
  const flash=new T.SpotLight(0xfff2d4,72,11,Math.acos(BLACKOUT_RULES.flashConeCos),.61,1.55);
  flash.visible=false;scene.add(flash,flash.target);
  flash.shadow.normalBias=.019;flash.shadow.bias=-.00016;flash.shadow.camera.near=.13;
  const haze=flashlightHaze(scene),workshopMotes=workshopDust(scene);
  const avatar=new Map(),mover=new T.Group();scene.add(mover);
  const characterAssets={high:'rig-preview.glb',lod1:'rig-preview-lod1.glb',lod2:'rig-preview-lod2.glb'};
  const modelFile=benchmark&&!rosterModels&&Object.hasOwn(characterAssets,characterLod)?characterAssets[characterLod]:characterAssets.lod2;
  const characterLoader=new GLTFLoader(),loadedRigs=new Map();
  const character=await characterLoader.loadAsync(asset(modelFile));
  const extraBeams=benchmark?Array.from({length:Math.max(0,Math.min(2,flashBudget-1))},()=>{
    const light=new T.SpotLight(0xfff2d4,52,9,.39,.6,1.25);
    light.visible=false;scene.add(light,light.target);return light;
  }):[];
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
  function removeActorModel(a){
    a.mixer.stopAllAction();
    a.mixer.uncacheRoot(a.model);
    a.model.traverse(node=>{if(node.isSkinnedMesh)node.skeleton.dispose();});
    for(const mat of a.materials)mat.dispose();
    a.group.remove(a.model);
  }
  function releaseMatch(){
    for(const a of avatar.values()){
      removeActorModel(a);
      mover.remove(a.group);
    }
    avatar.clear();
    for(const pending of loadedRigs.values())void pending.then(entry=>{
      if(!entry)return;
      const dispose=new Set();
      entry.gltf.scene.traverse(node=>{
        if(node.geometry)dispose.add(node.geometry);
        if(node.material){
          dispose.add(node.material);
          for(const value of Object.values(node.material))if(value?.isTexture)dispose.add(value);
        }
      });
      for(const resource of dispose)resource.dispose();
    });
    loadedRigs.clear();
    matchId=undefined;
  }
  const contactGeometry=new T.PlaneGeometry(.92,.92);
  const contactMaterial=new T.MeshBasicMaterial({map:finishes.occlusion,transparent:true,opacity:.48,depthWrite:false});
  function installRig(a,gltf,clips,mount,local,tint){
    if(a.model)removeActorModel(a);
    const model=clone(gltf.scene);
    a.group.add(model);
    const materials=new Map();
    model.traverse(m=>{
      if(!m.isMesh)return;
      const source=m.material;
      if(!materials.has(source)){
        const mat=source.clone();
        sectorLight.material(mat,{hero:local});
        if(tint&&/fabric|leather/i.test(mat.name))mat.color.lerp(tint,.57);
        materials.set(source,mat);
      }
      m.material=materials.get(source);
      m.castShadow=true;
    });
    const lens=model.getObjectByName(mount)??model;
    const device=mesh(lens,unit,scheme.black,0,.055,0,.044,.16,.049);
    device.visible=false;
    Object.assign(a,{model,device,lens,mixer:new T.AnimationMixer(model),materials:materials.values(),clips,clip:null,action:null,poseElapsed:0});
  }
  function selectRig(a,rec,local,pixels,range){
    const role=roleKey(rec.role??(rec.revealed?'Killer':'Survivor'));
    const rig=rosterModels&&rosterById.get(rec.character)?.variants[role]?.rig;
    if(!rig)return;
    const studio=artStudio&&['queenpin','hellbunny'].includes(rec.character);
    const high=studio?`graphics4/${rec.character}-${role}.glb`:rig.lods.high;
    const mobile=studio?`graphics4/${rec.character}-${role}-mobile.glb`:rig.lods.lod2;
    const wasReduced=a.rigTarget===mobile;
    const distant=!local&&(pixels<(wasReduced?146:114)||range>(wasReduced?5.4:6.4));
    const reduced=studio?distant||portable&&pixels<128||options.preset==='low':portable||options.preset==='low'||distant;
    const path=characterLod==='high'?high:characterLod==='lod2'||reduced?mobile:high;
    if(a.rigTarget===path)return;
    a.rigTarget=path;
    if(!loadedRigs.has(path)){
      const load=async file=>{
        const gltf=await characterLoader.loadAsync(asset(file));
        if(!['root','hips','head',rig.flashlightMount].every(name=>gltf.scene.getObjectByName(name)?.isBone))return null;
        const clips=rosterClips(gltf.scene,library,studio?rec.character:null,role);
        for(const clip of gltf.animations)clips.set(clip.name,clip);
        return {gltf,clips,file};
      };
      loadedRigs.set(path,load(path).catch(()=>null).then(entry=>{
        if(entry||!studio)return entry;
        return load(path===mobile?rig.lods.lod2:rig.lods.high).catch(()=>null);
      }));
    }
    void loadedRigs.get(path).then(entry=>{
      if(!entry||avatar.get(rec.id)!==a||a.rigTarget!==path||a.rigPath===entry.file)return;
      installRig(a,entry.gltf,entry.clips,rig.flashlightMount,local);
      a.rigPath=entry.file;
    });
  }
  function actorNode(rec,local){
    let a=avatar.get(rec.id);
    if(!a){
      const group=new T.Group();
      mover.add(group);
      const shadow=new T.Mesh(contactGeometry,contactMaterial);
      shadow.rotation.x=-Math.PI/2;shadow.position.y=.019;group.add(shadow);
      a={group,shadow,lastFloor:rec.floor,active:false};
      const tint=rosterById.get(rec.character)?.tint??actorPalette[String(rec.id).length%actorPalette.length];
      installRig(a,character,library,'flashlight_mount',local,new T.Color(tint));
      avatar.set(rec.id,a);
    }
    return a;
  }
  const views=new T.Ray(),candidate=new T.Vector3(),cameraGoal=new T.Vector3(),follow=new T.Vector3(),rayVector=new T.Vector3();
  const wallSamples=[[0,.30],[0,1.62],[-.24,1.18],[.24,1.18]];
  const aimRay=new T.Raycaster(),ground=new T.Plane(new T.Vector3(0,1,0),0),pointer=new T.Vector2();
  let yaw=.48,desired=.48,scale=options.scale,brightness=1,floorSeen=null,matchId;
  let magnification=CAMERA_MAGNIFICATION;
  const cameraRise=14*Math.tan(CAMERA_ELEVATION*Math.PI/180);
  let lastRenderAt=0,reportAt=0,adaptiveAt=0,lastStats={},detailed=benchmark;
  let textureTicket=0,textureTier='standard',textureFallback=false,ktxLoader;
  const reflectionMaterials=[scheme.floor,...Object.values(roomPaint).map(room=>room.floor)];
  const baseSpecular=reflectionMaterials.map(mat=>mat.specular.clone());
  function project(){
    Object.assign(camera,cameraBounds(innerWidth/Math.max(1,innerHeight),magnification),{near:.1,far:65});
    camera.updateProjectionMatrix();
  }
  function resize(){
    resizeQueued=false;
    project();
    webgl.setPixelRatio(Math.min(devicePixelRatio||1,options.dpr)*scale);
    webgl.setSize(innerWidth,innerHeight,false);
    grade.resize(options.grade==='cinema');
  }
  window.addEventListener('resize',()=>{resizeQueued=true;});
  const sparks=new T.Group();scene.add(sparks);
  const moteGeometry=new T.SphereGeometry(1,5,4);
  const motes=new T.InstancedMesh(moteGeometry,scheme.lamp,24);
  motes.frustumCulled=false;sparks.add(motes);
  const moteTransform=new T.Matrix4();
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
    return {name,texture,sprites,rate};
  };
  const flameFx=picture('fire',0xffdfae,4,T.AdditiveBlending,19);
  const smokeFx=picture('smoke',0x897e70,4,T.NormalBlending,12);
  const sparkFx=picture('sparks',0xffc476,2,T.AdditiveBlending,24);
  const pickups=Array.from({length:12},()=>mesh(mover,unit,scheme.green,0,0,0,.24,.12,.20));
  const detected=Array.from({length:4},()=>mesh(mover,cylinder,scheme.red,0,0,0,.38,.038,.38));
  const kitVisuals=kitMarkers(mover);
  const kitLights=Array.from({length:2},()=>{
    const light=new T.PointLight(0xffffff,0,3);light.visible=false;mover.add(light);return light;
  });
  const kitBox=new T.BoxGeometry(1,1,1);
  const kitBarriers=Array.from({length:6},()=>{
    const panel=new T.Mesh(kitBox,scheme.wood);panel.visible=false;mover.add(panel);return panel;
  });
  const warning=attackCue(scene,RULES.attackWidth*2,RULES.attackRange);
  let shadowAt=-Infinity,shadowX,shadowZ,shadowAim,shadowFloor,shadowId,shadowTopology;
  flash.shadow.autoUpdate=false;
  let sightSnapshot,sight,beam;
  function worldFor(s){
    if(sightSnapshot!==s){
      sightSnapshot=s;
      sight={gates:Object.fromEntries(s.gates.map(g=>[g.id,g])),
        generators:Object.fromEntries(Object.entries(s.generators).map(([id,v])=>[id,{progress:v.online?1:0}])),
        rules:{repair:1,blackout:s.blackout},now:s.now,contracted:s.contracted,outcome:s.outcome,afterOpen:s.afterOpen,kitWorld:s.worldLocks};
      sight.opticsTopology=JSON.stringify([s.gates.map(g=>g.state),s.quadrants,s.rooms,s.contracted,s.outcome,s.afterOpen,
        s.worldLocks?.cut,Object.keys(s.worldLocks?.locks??{}).sort(),Object.keys(s.worldLocks?.barricades??{}).sort()]);
    }
    return sight;
  }
  const beamEnd={};
  function flashingActor(s,me,at){
    const lit=me.flash?me:s.actors.find(v=>v.flash&&v.floor===me.floor&&Math.hypot(v.x-me.x,v.z-me.z)<7);
    flash.visible=false;
    if(!lit){haze.hide();sectorLight.lightSurface(null);return false;}
    const actor=avatar.get(lit.id);
    if(!actor){haze.hide();sectorLight.lightSurface(null);return false;}
    const projected=Boolean(gl&&s.blackout&&options.shadow==='off');
    flash.visible=!projected;
    actor.lens.getWorldPosition(flash.position);
    flash.position.y=Math.max(.36,flash.position.y);
    const yaw=lit.aim??lit.facing,dx=Math.sin(yaw),dz=Math.cos(yaw);
    if(!s.blackout&&(!beam||beam.snapshot!==s||beam.id!==lit.id||Math.abs(beam.x-lit.x)>.12||
      Math.abs(beam.z-lit.z)>.12||Math.abs(angle(yaw,beam.yaw))>.05)){
      let d=1.2;
      const world=worldFor(s);
      beamEnd.floor=lit.floor;
      for(let run=1.4;run<=10;run+=.65){
        beamEnd.x=lit.x+dx*run;beamEnd.z=lit.z+dz*run;
        if(!lineClear(world,lit,beamEnd))break;
        d=run;
      }
      beam={id:lit.id,snapshot:s,x:lit.x,z:lit.z,yaw,range:d+.45};
    }
    flash.distance=s.blackout?BLACKOUT_RULES.flashRange:beam.range;
    const stage=workshopSurface(lit.x,lit.z)&&lit.floor==='L0';
    flash.intensity=stage?114:72;
    flash.color.setHex(stage?0xffedca:0xfff2d4);
    flash.map=gl&&stage&&s.blackout&&options.surfaces!=='low'?workshop.optics:null;
    if(stage){
      beamEnd.floor=lit.floor;beamEnd.x=flash.position.x+dx*.17;beamEnd.z=flash.position.z+dz*.17;
      if(lineClear(worldFor(s),lit,beamEnd)){flash.position.x=beamEnd.x;flash.position.z=beamEnd.z;}
    }
    flash.target.position.set(flash.position.x+dx*8,flash.position.y-(s.blackout&&stage?3.15:2.6),flash.position.z+dz*8);
    flash.target.updateMatrixWorld();
    flash.castShadow=!projected&&(!!s.blackout||options.shadow!=='off');
    const world=worldFor(s);
    const traced=gl&&s.blackout?sectorLight.lightSurface(lit,world,at,yaw,projected):sectorLight.lightSurface(null);
    if(gl&&s.blackout&&options.haze!=='off')haze.update(flash.position,lit,yaw,sectorLight.sampleReach,at,options.haze,traced);
    else haze.hide();
    const cadence=options.shadow==='high'?33:66;
    if(flash.castShadow&&at-shadowAt>=cadence&&
      (shadowId!==lit.id||shadowFloor!==lit.floor||shadowTopology!==world.opticsTopology||at-shadowAt>350||Math.abs(lit.x-shadowX)>.02||
        Math.abs(lit.z-shadowZ)>.02||Math.abs(angle(yaw,shadowAim))>.02)){
      flash.shadow.needsUpdate=true;shadowAt=at;shadowX=lit.x;shadowZ=lit.z;shadowAim=yaw;shadowFloor=lit.floor;shadowId=lit.id;
      shadowTopology=world.opticsTopology;
    }
    return projected;
  }
  function otherFlashlights(s,me){
    if(!extraBeams.length)return 0;
    const nearby=me?s.actors.filter(rec=>rec.flash&&rec.floor===me.floor&&Math.hypot(rec.x-me.x,rec.z-me.z)<7).slice(me.flash?0:1):[];
    let active=0;
    for(const [index,light] of extraBeams.entries()){
      const rec=nearby[index];light.visible=!!rec;
      if(!rec)continue;
      active++;
      avatar.get(rec.id).lens.getWorldPosition(light.position);
      const direction=rec.aim??rec.facing,dx=Math.sin(direction),dz=Math.cos(direction);
      light.target.position.set(light.position.x+dx*8,light.position.y-2.6,light.position.z+dz*8);
      light.target.updateMatrixWorld();
      const world=worldFor(s);beamEnd.floor=rec.floor;
      let range=1.4;
      for(let step=1.6;step<=9;step+=.75){
        beamEnd.x=rec.x+dx*step;beamEnd.z=rec.z+dz*step;
        if(!lineClear(world,rec,beamEnd))break;
        range=step;
      }
      light.distance=range+.45;
    }
    return active;
  }
  const actorsShown=new Set();
  const actorExtent=new T.Sphere(new T.Vector3(),1.85);
  let appearanceSnapshot=undefined;
  function updateAppearance(s){
    if(appearanceSnapshot===s)return;
    appearanceSnapshot=s;
    for(const door of staticDoors)door.plate.visible=s?.rooms?.[door.id]===false||
      (door.id==='vault'&&!!s?.worldLocks?.locks?.vault);
    const loot=new Map(s?.loot?.map(item=>[item.id,item]));
    for(const {t,indicator,node} of objectNodes){
      if(t.kind==='repair'){
        const online=s?.generators?.[t.id]?.online;
        indicator.material=vault&&t.id==='NW'?(online?vault.poweredDisplay:vault.offlineDisplay):
          (online?scheme.green:scheme.red);
      }
      if(t.kind==='extract'){
        indicator.material=s?.exits?.[t.id]?.open?scheme.green:scheme.red;
        node.visible=t.id==='A'||s?.exits?.B?.eligible===true;
      }
      if(t.kind==='hatch'){
        indicator.visible=!!s?.blackout;
        indicator.material=t.egress?scheme.lamp:s?.tunnel?.state==='open'&&(!t.door||s.rooms?.[t.door])?scheme.green:scheme.red;
      }
      if(t.kind==='loot'){
        const box=loot.get(t.id);
        if(vault&&t.room==='vault'){
          indicator.rotation.x=box?.searched?-.72:0;
          indicator.visible=!box?.burn;
          continue;
        }
        indicator.rotation.x=box?.searched?.48:0;
        indicator.material=box?.burn?scheme.black:t.room==='workshop'?workshop.paints.casePaint:scheme.trim;
      }
    }
  }
  function updateWalls(regions,floor,x,z,dt){
    rayVector.subVectors(camera.position,follow).normalize();
    const fadespeed=1-Math.exp(-8*dt);
    for(const wall of fading)wall.goal=1;
    const rightX=Math.cos(yaw),rightZ=-Math.sin(yaw);
    for(const [offset,height] of wallSamples){
      candidate.set(x+rightX*offset,height,z+rightZ*offset);
      const length=rayVector.dot(cameraGoal.subVectors(camera.position,candidate));
      views.set(candidate,rayVector);
      for(const region of regions){
        if(!region.walls.length||!views.intersectsBox(region.bounds))continue;
        for(const wall of region.walls){
          if(wall.goal===.12)continue;
          const hit=views.intersectBox(wall.box,cameraGoal);
          if(hit&&cameraGoal.distanceToSquared(candidate)<length*length){wall.goal=.12;fading.add(wall);}
        }
      }
    }
    for(const wall of fading){
      const sameFloor=wall.parent.floor===floor;
      wall.alpha+=((sameFloor?wall.goal:1)-wall.alpha)*fadespeed;
      if(!sameFloor||Math.abs(wall.alpha-wall.goal)<.024)wall.alpha=sameFloor?wall.goal:1;
      const opaque=wall.alpha>=.99;
      if(wall.edge.visible===opaque){
        wall.edge.visible=!opaque;
        const {parent,index,panelBatch,panelIndex}=wall;
        panelBatch.setMatrixAt(panelIndex,opaque?wall.panelMatrix:hiddenMatrix);
        parent.trim.setMatrixAt(index,opaque?wall.trimMatrix:hiddenMatrix);
        panelBatch.instanceMatrix.needsUpdate=true;parent.trim.instanceMatrix.needsUpdate=true;
        if(wall.cladding)wall.cladding.visible=opaque;
      }
      if(opaque){
        if(wall.materials){
          wall.base.forEach((material,i)=>{
            let pool=fadePool.get(material);
            if(!pool){pool=[];fadePool.set(material,pool);}
            pool.push(wall.materials[i]);wall.meshes[i].material=material;
          });
          wall.materials=null;
        }
        if(wall.goal===1)fading.delete(wall);
        continue;
      }
      if(!wall.materials){
        wall.materials=wall.base.map((material,i)=>{
          const faded=fadePool.get(material)?.pop()?.copy(material)??material.clone();
          faded.map=material.map;
          sectorLight.clone(material,faded);
          wall.meshes[i].material=faded;
          return faded;
        });
      }
      for(const mat of wall.materials){mat.transparent=true;mat.opacity=wall.alpha;mat.depthWrite=wall.alpha>.96;}
    }
  }
  for(const regions of Object.values(regionIndex.floors))for(const region of regions.values()){
    region.walls.forEach((wall,index)=>wall.index=index);
  }
  function render(s,position,dt,poseDelta=dt){
    const start=performance.now();
    if(lost)return lastStats;
    // Resizing clears the drawing buffer. Apply the new size in the same frame
    // that paints the scene so a slow frame or a capped display cannot show a blank canvas.
    if(resizeQueued)resize();
    const elapsed=lastRenderAt?start-lastRenderAt:0;lastRenderAt=start;
    const sections={};
    let sectionStart=start;
    const split=label=>{
      if(detailed){const at=performance.now();sections[label]=at-sectionStart;sectionStart=at;}
    };
    const me=s?.me&&Number.isFinite(s.me.x)?{...s.me,...position}:null;
    if(matchId!==s?.matchId){
      releaseMatch();
      matchId=s?.matchId;
    }
    yaw+=angle(desired,yaw)*(1-Math.exp(-8*dt));
    const currentFloor=me?.floor??'L0';
    sectorLight.update(s,currentFloor,dt);
    const x=me?.x??35,z=me?.z??31;
    cameraGoal.set(x-Math.sin(yaw)*.76/magnification+(me?.vx??0)*.17/magnification,.95,
      z-Math.cos(yaw)*.76/magnification+(me?.vz??0)*.17/magnification);
    if(floorSeen!==currentFloor){follow.copy(cameraGoal);floorSeen=currentFloor;}
    follow.lerp(cameraGoal,1-Math.exp(-7*dt));
    camera.position.set(follow.x+Math.sin(yaw)*14,follow.y+cameraRise,follow.z+Math.cos(yaw)*14);
    camera.lookAt(follow);camera.updateMatrixWorld();
    const activeRegions=regionIndex.select(currentFloor,camera,x,z,options.detail,options.surfaces);
    updateWalls(activeRegions,currentFloor,x,z,dt);
    split('cameraAndRegions');
    const visible=actorsShown;visible.clear();
    let actorRigs=0,poseUpdates=0;
    const rosterSize=me?s.actors.length+1:0;
    // The orthographic projection gives the same upright screen height at every depth.
    const actorPixels=innerHeight*1.8*Math.cos(CAMERA_ELEVATION*Math.PI/180)/(camera.top-camera.bottom);
    for(let index=0;index<rosterSize;index++){
      const local=index===0,rec=local?me:s.actors[index-1];
      if(rec.floor!==currentFloor)continue;
      const a=actorNode(rec,local);
      visible.add(rec.id);a.group.visible=true;
      const lerp=local?1:1-Math.exp(-13*dt);
      if(a.lastFloor!==rec.floor||!a.active){a.group.position.set(rec.x,0,rec.z);a.lastFloor=rec.floor;}
      else a.group.position.lerp(candidate.set(rec.x,0,rec.z),lerp);
      const speed=Math.hypot(rec.vx,rec.vz);
      const focus=rec.flash&&speed<.28?rec.aim??rec.facing:rec.facing;
      a.active=true;a.group.rotation.y+=angle(rec.attack?.yaw??focus,a.group.rotation.y)*(1-Math.exp(-15*dt));
      actorExtent.center.copy(a.group.position);actorExtent.center.y=.95;
      const onCamera=local||regionIndex.frustum.intersectsSphere(actorExtent);
      const range=local?0:Math.hypot(rec.x-x,rec.z-z);
      if(onCamera)selectRig(a,rec,local,actorPixels,range);
      if(a.rigPath)actorRigs++;
      const strike=rec.attack&&strikeMotion(rec.character,rec.attack.animation);
      const motion=rec.leaping?'leap':rec.carried?'carried':rec.crouch?'crouch':rec.carrying?'carry':null;
      const name=motion&&a.clips.has(motion)?motion:rec.health==='DOWN'||rec.fakeDown?'crawl':rec.attack?(a.clips.has(strike)?strike:'strike'):
        rec.action?rec.action.motion??actionClip[rec.action.kind]??'idle':rec.flash?speed>.11?'flashlight_walk':'flashlight_hold':
        rec.health==='INJURED'?(speed>.11?'injured_walk':'injured_idle'):speed>2.82?'run':speed>.11?'walk':'idle';
      a.group.position.y=a.rigPath?(name==='carried'?.52:name==='crouch'?-.15:name==='leap'?.16:0):0;
      const transition=a.clip!==name;
      if(transition){
        const animation=a.mixer.clipAction(a.clips.get(name)??a.clips.get('idle'));
        if(a.action&&a.action!==animation)a.action.fadeOut(.16);
        const oneShot=Boolean(rec.attack||name==='leap');
        animation.setLoop(oneShot?T.LoopOnce:T.LoopRepeat,oneShot?1:Infinity);
        animation.clampWhenFinished=oneShot;
        animation.reset().fadeIn(.16).play();a.action=animation;a.clip=name;a.poseElapsed=0;
      }
      a.action.timeScale=rec.attack?a.action.getClip().duration/Math.max(.1,rec.attack.hitAt-rec.attack.at):
        cap(name==='crawl'?speed/.62:name==='run'?speed/4:name==='walk'?speed/2.5:1,.25,1.4);
      a.poseElapsed+=poseDelta;
      const detailedPose=local||rec.flash||rec.attack||rec.action||actorPixels>=128&&range<4.6&&onCamera;
      const interval=onCamera?1/30:1/8;
      if(transition||detailedPose||a.poseElapsed>=interval){
        a.mixer.update(a.poseElapsed);a.poseElapsed=0;poseUpdates++;
      }
      a.device.visible=rec.flash;
    }
    for(const [id,a] of avatar)if(!visible.has(id)){a.group.visible=false;a.active=false;}
    split('animation');
    if(patchLight.visible||s?.beamPatches?.length&&!s.blackout){
      const patch=!s?.blackout&&s?.beamPatches?.[0];patchLight.visible=!!patch;
      if(patch)patchLight.position.set(patch.x,.7,patch.z);
    }
    const mode=s?.lighting??0,hall=currentFloor==='B1';
    ambience.intensity=(s?.blackout?.045:mode===3?.22:hall?.84:1.16)*brightness;
    fill.intensity=(s?.blackout?.012:mode===3?.045:.52)*brightness;
    stageLight.color.setHex(mode===1?0x8ab39b:mode===2?0xe47865:hall?0xb3baa2:0xffbd7f);
    stageLight.intensity=(s?.blackout||mode===3?0:hall?18:26)*brightness;
    stageLight.visible=stageLight.intensity>0;
    const fixture=locationProps.find(p=>p.floor===currentFloor&&Math.hypot(p.x-x,p.z-z)<4.15);
    const interior=fixture&&mode===0;
    stageLight.position.set(interior?x*.6+fixture.x*.4:x-.75,hall?2.15:3,interior?z*.6+fixture.z*.4:z-1.3);
    updateAppearance(s);
    shopFixture.visible=me?.floor==='L0'&&Boolean(workshopSurface(x,z))&&Boolean(s.quadrants?.SW)&&options.surfaces!=='low';
    const vaultLights=vault?.update(s,currentFloor,x,z)??0;
    workshop.animate(s,dt);
    finishes.animate(s,start/1000);
    workshopMotes(s,me,start,options.haze);
    if(s?.gates)for(const g of s.gates){
      const entry=gateNodes.get(g.id);if(!entry||!entry.group.parent.visible)continue;
      const remaining=g.until?cap((g.until-s.now)/2,0,1):0;
      const up=g.state==='open'?1:g.state==='opening'?1-remaining:g.state==='closing'?remaining:0;
      entry.group.position.y=up*2.14;entry.lamp.material=g.state==='open'?scheme.green:g.state==='closed'?scheme.red:scheme.lamp;
    }
    const projectedBeam=me?flashingActor(s,me,start):false;
    if(!me){flash.visible=false;haze.hide();sectorLight.lightSurface(null);}
    const beamCount=otherFlashlights(s,me);
    split('lightingAndProps');
    const telegraph=me?.attack?me:me?s.actors.find(actor=>actor.attack&&actor.floor===currentFloor):null;
    warning.update(telegraph,s?.now??0,options.particles,rosterById.get(telegraph?.character)?.tint);
    const fire=me&&s.loot.find(v=>v.burn&&s.now-v.burn<12);
    const origin=fire&&STATIC_TARGETS.find(t=>t.id===fire.id);
    sparks.visible=!!origin;
    if(origin){
      const count=options.particles==='low'?9:options.particles==='standard'?17:24;
      motes.count=count;
      for(let i=0;i<count;i++){
        const life=((s.now-fire.burn)*.83+i*.116)%1;
        moteTransform.makeScale(.026,.026,.026);
        moteTransform.setPosition(origin.x+Math.sin(i*4.2+life)*.54,.45+life*1.43,origin.z+Math.cos(i*2.8)*.4);
        motes.setMatrixAt(i,moteTransform);
      }
      motes.instanceMatrix.needsUpdate=true;
    }
    const surge=me&&s.events?.findLast(e=>['overload','staticShock'].includes(e.type)&&e.place);
    const working=surge?.place??(me&&[me,...s.actors].find(a=>a.action?.kind==='repair'&&
      (s.now-a.action.start)%1.5<.25));
    const runFx=(effect,at,age,type)=>{
      const frame=Math.floor(age*effect.rate)%16;
      effect.texture.offset.set((frame%4)*.25,(3-Math.floor(frame/4))*.25);
      let count=0;
      for(const [index,sprite] of effect.sprites.entries()){
        sprite.visible=Boolean(at)&&(index<2||options.particles!=='low');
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
      runFx(sparkFx,working,working?(working.action?s.now-working.action.start:s.now%1):0,'spark');
    for(const [i,node] of pickups.entries()){
      const item=me&&s.items?.[i];node.visible=!!item;
      if(item){node.position.set(item.x,.18,item.z);node.rotation.y=s.now*.85;}
    }
    for(const [i,node] of detected.entries()){
      const trap=me&&s.traps?.[i];node.visible=!!trap;
      if(trap)node.position.set(trap.x,.02,trap.z);
    }
    let kitLight=0,kitBarrier=0;
    kitVisuals.update(me?s.kitObjects:undefined,currentFloor,start/1000,options.particles);
    if(me)for(const entry of s.kitObjects??[]){
      if(entry.floor&&entry.floor!==currentFloor)continue;
      if(entry.kind==='barricade'){
        const panel=kitBarriers[kitBarrier++];
        if(panel){
          const room=ROOMS.find(r=>r.id===entry.room)?.rect;
          const alongZ=room&&(Math.abs(entry.x-room.x1)<.01||Math.abs(entry.x-room.x2)<.01);
          panel.visible=true;panel.position.set(entry.x,.72,entry.z);panel.scale.set(alongZ?.18:2.06,1.44,alongZ?2.06:.18);
        }
        continue;
      }
      if(entry.kindFx==='light'&&distance(me,entry)<6){
        const light=kitLights[kitLight++];
        if(light){light.visible=true;light.position.set(entry.x,.52,entry.z);light.color.setHex(entry.color??0xb8a385);light.distance=entry.radius;light.intensity=7;}
      }
    }
    for(let i=kitLight;i<kitLights.length;i++)kitLights[i].visible=false;
    for(let i=kitBarrier;i<kitBarriers.length;i++)kitBarriers[i].visible=false;
    split('effects');
    if(detailed&&!benchmark)gpuTimer.begin();
    const shadowPasses=Number(flash.visible&&flash.castShadow&&flash.shadow.needsUpdate);
    const gradePasses=grade.paint(scene,camera);
    if(detailed&&!benchmark)gpuTimer.end();
    split('submission');
    const cost=performance.now()-start;
    meter.sample(elapsed,cost);
    if(options.adaptive&&!options.fixed&&start-adaptiveAt>=2500){
      adaptiveAt=start;
      const next=adjustment.update(start,meter.recent(96),options.fps,options.preset==='auto'?1:options.scale);
      if(Math.abs(scale-next)>.005){scale=next;resizeQueued=true;}
    }
    const refresh=start-reportAt>250;
    if(detailed||refresh){
      if(refresh)reportAt=start;
      const timing=refresh?meter.summary():{fps:lastStats.fps,average:lastStats.average,low:lastStats.low,cpu:lastStats.cpu,history:lastStats.history};
      lastStats={calls:webgl.info.render.calls??webgl.info.render.drawCalls,triangles:webgl.info.render.triangles,textures:webgl.info.memory.textures,
        geometries:webgl.info.memory.geometries,programs:webgl.info.programs?.length,cost,actors:visible.size,actorRigs,poseUpdates,effects:effects+kitVisuals.count,
        quality:options.preset,regions:activeRegions.length,activeLights:2+Number(stageLight.visible)+Number(shopFixture.visible)+Number(flash.visible)+Number(patchLight.visible)+Number(fxLight.visible)+vaultLights+beamCount+Math.min(kitLight,kitLights.length),
        shadowPasses,gradePasses,gradeBytes:grade.bytes,surfaces:options.surfaces,flashlights:Number(flash.visible||projectedBeam)+beamCount,modelFile:avatar.get(me?.id)?.rigPath??modelFile,textureTier,textureFallback,frameTime:elapsed,api,adapter,dpr:webgl.getPixelRatio(),
        gpu:gpuTimer.value,...timing,width:webgl.domElement.width,height:webgl.domElement.height};
    }
    if(benchmark)return {...lastStats,sections};
    return lastStats;
  }
  function settings(next){
    options=graphicsOptions(next);
    scale=adjustment.reset(performance.now(),options.scale);
    workshop.settings(options);
    vault?.settings(options);
    finishes.settings(options);
    for(const wall of fading){
      if(!wall.materials)continue;
      wall.materials[0].normalMap=wall.base[0].normalMap;
      wall.materials[0].needsUpdate=true;
    }
    const shadowSize=options.shadow==='high'?1024:options.shadow==='off'?256:512;
    if(flash.shadow.mapSize.x!==shadowSize){
      flash.shadow.mapSize.set(shadowSize,shadowSize);
      flash.shadow.map?.dispose();flash.shadow.map=null;flash.shadow.needsUpdate=true;
    }
    reflectionMaterials.forEach((material,i)=>{
      material.specular.copy(baseSpecular[i]).multiplyScalar(options.reflections==='matte'?.25:options.reflections==='high'?1.24:1);
      material.shininess=options.reflections==='matte'?10:options.reflections==='high'?46:(material===scheme.floor?34:31);
    });
    void switchTextures(options.textures);
    resizeQueued=true;
  }
  async function switchTextures(tier){
    const job=++textureTicket;
    textureFallback=false;
    if(tier===textureTier)return;
    const images=[flameFx,smokeFx,sparkFx];
    const names=['hq-marble.webp',...images.map(fx=>'fx/'+fx.name+'.png')];
    const release=results=>results.forEach(result=>{if(result.status==='fulfilled')result.value.dispose();});
    let loaded;
    if(tier==='compressed'&&gl){
      try{
        if(!ktxLoader){
          const {KTX2Loader}=await import('three/addons/loaders/KTX2Loader.js');
          if(job!==textureTicket)return;
          ktxLoader??=new KTX2Loader().setTranscoderPath(asset('basis/')).setWorkerLimit(2).detectSupport(webgl);
        }
        if(Object.values(ktxLoader.workerConfig).some(Boolean)){
          loaded=await Promise.allSettled(names.map(name=>ktxLoader.loadAsync(asset('compressed/'+name.replace(/\.(?:webp|png)$/i,'.ktx2')))));
        }
      }catch{ /* Optional compressed tier falls back to the source image formats. */ }
    }
    if(job!==textureTicket){release(loaded??[]);return;}
    if(tier==='compressed'&&(!loaded||loaded.some(result=>result.status==='rejected'||!result.value.isCompressedTexture))){
      release(loaded??[]);loaded=null;
      tier='standard';textureFallback=true;
      if(tier===textureTier)return;
    }
    loaded??=await Promise.allSettled(names.map(name=>loader.loadAsync(asset(tier==='reduced'?'reduced/'+name:name))));
    const maps=loaded.flatMap(item=>item.status==='fulfilled'?[item.value]:[]);
    if(job!==textureTicket||maps.length!==names.length){release(loaded);return;}
    const [floor,...effects]=maps;
    floor.wrapS=floor.wrapT=T.RepeatWrapping;floor.colorSpace=T.SRGBColorSpace;
    const floorMaterials=reflectionMaterials;
    const old=floorMaterials[0].map;
    for(const mat of floorMaterials)mat.map=floor;
    for(const regions of Object.values(regionIndex.floors))for(const region of regions.values()){
      for(const wall of region.walls)if(wall.materials&&floorMaterials.includes(wall.base[0]))wall.materials[0].map=floor;
    }
    old.dispose();
    for(const [i,fx] of images.entries()){
      const map=effects[i];map.repeat.set(.25,.25);map.colorSpace=T.SRGBColorSpace;
      fx.texture.dispose();fx.texture=map;
      for(const sprite of fx.sprites)sprite.material.map=map;
    }
    textureTier=tier;
  }
  function resourceBudget(){
    const activeMaterials=new Set(),textures=new Set(),geometry=new Set(),buffers=new Set();
    function bytes(node){
      const g=node.geometry;
      let size=0;
      for(const attr of [...Object.values(g.attributes),g.index,node.instanceMatrix]){
        if(!attr)continue;
        const data=attr.array??attr.data.array;
        if(!buffers.has(data)){buffers.add(data);size+=data.byteLength;}
      }
      return size;
    }
    let geometryBytes=0;
    const residentNodes=new Set();
    const account=node=>{
      if(residentNodes.has(node))return;
      residentNodes.add(node);
      if(!node.geometry&&!node.material)return;
      if(node.geometry){geometry.add(node.geometry);geometryBytes+=bytes(node);}
      for(const material of Array.isArray(node.material)?node.material:[node.material]){
        if(!material)continue;
        activeMaterials.add(material);
        for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
      }
    };
    scene.traverse(account);
    for(const entries of Object.values(regionIndex.floors))for(const region of entries.values())region.group.traverse(account);
    let estimatedTextureBytes=0;
    for(const t of textures){
      if(t.isCompressedTexture){
        estimatedTextureBytes+=t.mipmaps.reduce((total,level)=>total+(level.data?.byteLength??0),0);
      }else{
        const w=t.image?.width??0,h=t.image?.height??0;
        estimatedTextureBytes+=w*h*4*(t.generateMipmaps?4/3:1);
      }
    }
    const rooms={};
    for(const entries of Object.values(regionIndex.floors))for(const region of entries.values()){
      const name=region.room??(region.floor==='B1'?'underbelly':'corridors');
      const stats=rooms[name]??={regions:0,baseSubmissions:0,triangles:0};
      stats.regions++;
      region.group.traverse(node=>{
        if(!node.geometry||region.walls.some(wall=>node.parent===wall.edge))return;
        const geo=node.geometry;
        const tris=(geo.index?.count??geo.attributes.position.count)/3;
        stats.baseSubmissions++;stats.triangles+=tris*(node.count??1);
      });
    }
    return {geometryBytes,estimatedTextureBytes:Math.round(estimatedTextureBytes),geometry:geometry.size,
      residentMaterials:activeMaterials.size,residentTextures:textures.size,estimatedGradeBytes:grade.bytes,rooms};
  }
  settings(initial);
  return {
    render,resourceBudget,releaseMatch,prepare(){return webgl.compileAsync(scene,camera);},get yaw(){return yaw;},adapter,rotate(side){desired+=side*Math.PI/2;},
    preset(next){settings({preset:next});},settings,
    diagnostics(active){detailed=benchmark||active;if(!detailed)gpuTimer.clear();},
    resetTiming(){lastRenderAt=0;reportAt=0;adaptiveAt=performance.now();meter.reset();},
    brightness(value){brightness=cap(Number(value)||1,.75,1.25);},
    characterRig(id){return avatar.get(id)?.rigPath;},
    framing(value){if(CAMERA_COMPARISONS.includes(value)){magnification=value;project();}return magnification;},
    captureFrames(fps){return webgl.domElement.captureStream(fps);},
    screenPosition(at){
      candidate.set(at.x,.78,at.z).project(camera);
      return {x:(candidate.x+1)*innerWidth/2,y:(1-candidate.y)*innerHeight/2};
    },
    groundPosition(event){
      pointer.set(event.clientX/innerWidth*2-1,1-event.clientY/innerHeight*2);
      aimRay.setFromCamera(pointer,camera);
      return aimRay.ray.intersectPlane(ground,candidate)?{x:candidate.x,z:candidate.z}:null;
    },
    aim(at,p){
      if(!at||!p)return null;
      pointer.set(at.x/innerWidth*2-1,1-at.y/innerHeight*2);
      aimRay.setFromCamera(pointer,camera);
      if(!aimRay.ray.intersectPlane(ground,candidate))return null;
      return Math.atan2(candidate.x-p.x,candidate.z-p.z);
    },
  };
}
