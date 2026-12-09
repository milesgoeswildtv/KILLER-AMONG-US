import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeEnvironment } from './environment.js';
import { createState, step, command, nearest, promptFor, lineClear, TUNING, TARGETS, LIGHTING } from './simulation.js';
import { createEffects, loadActors } from './visuals.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';
import './style.css';

const $ = selector => document.querySelector(selector);
const platformTouch=matchMedia('(pointer: coarse)');
const params=new URLSearchParams(location.search);
const development=import.meta.env.DEV||params.get('dev')==='1';
const inspection=development?params.get('inspect'):null;
const presets={
  low:{dpr:1, minimum:.58, shadow:512, reflections:.32},
  standard:{dpr:1.35, minimum:.69, shadow:1024, reflections:.47},
  high:{dpr:1.75, minimum:.81, shadow:1536, reflections:.66},
};
const defaults={quality:platformTouch.matches?'low':'standard',touch:'auto',side:'left',deadzone:.13};
function preferences() {
  try { return {...defaults,...JSON.parse(localStorage.getItem('lockdown-preferences')||'{}')}; }
  catch { return {...defaults}; }
}
const settings=preferences();
let hasSavedPreset=false;
try { hasSavedPreset=!!localStorage.getItem('lockdown-preferences'); } catch {/* storage optional */}
if(!Object.hasOwn(presets,settings.quality))settings.quality=defaults.quality;
if(development&&Object.hasOwn(presets,params.get('quality')))settings.quality=params.get('quality');
if(params.get('touch')==='1')settings.touch='on';
const save=()=>{try{localStorage.setItem('lockdown-preferences',JSON.stringify(settings));}catch{/* storage optional */}};
let renderer;
try {
  renderer=new T.WebGLRenderer({antialias:!platformTouch.matches&&!params.has('touch'), alpha:false,powerPreference:'high-performance'});
} catch {
  $('#loading').innerHTML='<strong>Unable to open the sector</strong><span>A browser with WebGL 2 enabled is required.</span>';
  throw Error('WebGL 2 context unavailable');
}
$('#world').append(renderer.domElement);
const gl=renderer.getContext();
const driver=gl.getExtension('WEBGL_debug_renderer_info');
const software=driver&&/swiftshader|llvmpipe|software/i.test(gl.getParameter(driver.UNMASKED_RENDERER_WEBGL));
if(software&&!hasSavedPreset&&!(development&&params.has('quality')))settings.quality='low';
renderer.setClearColor(0x101514);
renderer.outputColorSpace=T.SRGBColorSpace;
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.24;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFShadowMap;
renderer.setTransparentSort(null);
const scene=new T.Scene();
scene.environmentIntensity=.47;
let reflection=null;
function reflectionMap() {
  if(!reflection){
    const pmrem=new T.PMREMGenerator(renderer), room=new RoomEnvironment();
    reflection=pmrem.fromScene(room,.035,.1,40);
    room.dispose();pmrem.dispose();
  }
  return reflection.texture;
}
const env=makeEnvironment(scene), effects=createEffects(scene), audio=makeAudio();
const state=createState();
let actors;
try {
  actors=await loadActors(scene,settings.quality==='low'&&!inspection?1:0);
} catch(error) {
  $('#loading').innerHTML='<strong>Unable to enter the sector</strong><span>The character asset failed to load. Reload to retry.</span>';
  throw error;
}
const inspectionViews={front:0,rear:Math.PI,left:Math.PI/2,right:-Math.PI/2,three_front:Math.PI/4,three_rear:Math.PI*3/4,pose:0};
const viewMode=inspection&&Object.hasOwn(inspectionViews,inspection);
if(viewMode){
  for(const child of scene.children)child.visible=false;
  actors.hero.group.visible=true;
  scene.add(new T.HemisphereLight(0xf0eee6,0x919090,2.25));
  const key=new T.DirectionalLight(0xffe0c0,2.2);
  key.position.set(-3,5,4);scene.add(key);
  const rim=new T.DirectionalLight(0x9ab8dc,1.25);
  rim.position.set(4,3,-4);scene.add(rim);
  renderer.setClearColor(0x262b2b);
  $('#app').classList.add('inspection');
  for(const selector of ['.top','.mission','.generators','.hud','.controls','#touch','.vignette','#context','#notice','#world-labels'])$(selector).hidden=true;
}
if(!development)$('#diag-toggle').hidden=true;
const camera=new T.OrthographicCamera(-9,9,5,-5,.1,75);
const elevation=T.MathUtils.degToRad(30), orbital=24;
let yaw=viewMode?inspectionViews[inspection]:.17, desiredYaw=yaw, scale=1, perfClock=0, accumulated=0, warmup=0, paused=false;
const focus=new T.Vector3(state.x, .62, state.z);
const occlusionCenter=new T.Vector3(), lastProjection=new T.Vector3();
const portrait=$('#portrait');
portrait.style.backgroundImage='url("/assets/samoxic-portrait.webp")';
portrait.classList.add('has-art');
const slotElements=Array.from({length:4},(_,index)=>{
  const button=document.createElement('button');
  button.className='slot';button.dataset.act='slot'+index;
  button.innerHTML='<kbd>'+(index+1)+'</kbd><span></span>';
  $('#slots').append(button);return button;
});
const worldLabels=new Map(TARGETS.map(target=>{
  const label=document.createElement('div');
  label.className='world-marker';
  label.innerHTML='<b>'+{generator:'ϟ',crate:'◇',switch:'⌁',gate:'▤'}[target.id]+'</b>'+target.label.toUpperCase();
  $('#world-labels').append(label);
  return [target.id,label];
}));
let noticeFor=0, stepDistance=0, foot=0;
const frameTimes=new Float32Array(180);
let frameIndex=0, frameCount=0, updatedAt=0;
const history=$('#history').getContext('2d');
const metrics={ fps:0, ms:0, triangles:0, calls:0, textures:0, geometries:0 };
function notify(message) { $('#notice').textContent=message;noticeFor=3.3; }
const audioSource=(id)=>TARGETS.find(item=>item.id===id);
function event(kind) {
  switch(kind){
    case 'flash': audio.tick();break;
    case 'lighter': audio.tick();break;
    case 'light-lighter': audio.play('fire_ignite',.42,audioSource('crate'));break;
    case 'ignited': audio.play('fire_ignite',.72,audioSource('crate'));notify('Supply case burning');break;
    case 'repair': audio.play('electrical_discharge',.55,audioSource('generator'));break;
    case 'search': audio.play('container_search',.65,audioSource('crate'));break;
    case 'loot': audio.play('container_open',.52,audioSource('crate')); audio.play('item_pickup',.36);notify('Health Pack added to slot 3');break;
    case 'heal': audio.play('heal',.62);notify('Health restored');break;
    case 'powered': audio.play('generator_start',.78,audioSource('generator'));notify('Auxiliary power restored');break;
    case 'switch': audio.play('electrical_discharge',.44,audioSource('switch'));break;
    case 'gate': audio.play(state.gate?'door_open':'door_close',.53,audioSource('gate'));break;
    default:notify(kind);
  }
}
function settingsOpen(open) {
  paused=open;
  $('#settings-panel').hidden=!open;
  input.clear();
  if(open)$('#resume').focus();else $('#settings').focus();
}
function toggleDiagnostics(){
  if(!development||viewMode)return;
  $('#diagnostics').hidden=!$('#diagnostics').hidden;
}
function dispatch(action){
  void audio.unlock();
  if(action==='settings'){settingsOpen(!paused);return;}
  if(action==='diagnostics'){toggleDiagnostics();return;}
  if(paused||viewMode)return;
  if(action==='moveIntent'&&!state.action)return;
  if(action==='left'||action==='right'){desiredYaw+=(action==='left'?-1:1)*Math.PI/2;return;}
  if(action==='killer')return;
  command(state,action,env.walls,event);
}
const input=makeInput(dispatch);
function touchLayout(){
  const enabled=settings.touch==='on'||(settings.touch==='auto'&&platformTouch.matches);
  $('#app').classList.toggle('touch',enabled);
  $('#app').classList.toggle('left-handed',settings.side==='right');
  input.analog.deadzone=Math.min(.35,Math.max(.04,Number(settings.deadzone)||.13));
  $('#touch-mode').value=settings.touch;$('#touch-side').value=settings.side;$('#deadzone').value=settings.deadzone;
}
const sceneWidth=new T.Vector2(), inexpensive=new WeakMap(), originalMaterial=new WeakMap();
function applyMaterials(root, isLow) {
  root.traverse(object=>{
    if(!object.isMesh)return;
    if(!originalMaterial.has(object))originalMaterial.set(object,object.material);
    const original=originalMaterial.get(object);
    if(Array.isArray(original)||!original.isMeshStandardMaterial)return;
    if(isLow&&!inexpensive.has(original)){
      const mat=new T.MeshPhongMaterial({
        color:original.color, map:original.map, emissive:original.emissive,
        emissiveMap:original.emissiveMap, emissiveIntensity:original.emissiveIntensity,
        specular:original.metalness>.17?0x443d33:0x161615,
        shininess:Math.max(8,78*(1-original.roughness)),
        vertexColors:original.vertexColors, side:original.side,
      });
      mat.color=original.color;
      mat.emissive=original.emissive;
      inexpensive.set(original,mat);
    }
    object.material=isLow?inexpensive.get(original):original;
  });
}
function syncMaterialVariants(){
  if(settings.quality!=='low')return;
  scene.traverse(object=>{
    const from=originalMaterial.get(object);
    const mat=inexpensive.get(from);
    if(mat&&object.material===mat)mat.emissiveIntensity=from.emissiveIntensity;
  });
}
function resize(){
  const width=window.innerWidth,height=window.innerHeight,ratio=width/Math.max(1,height);
  const wide=ratio>1.53;
  const vertical=viewMode?2.36:wide?Math.max(9.85,17.5/ratio):Math.max(10,14.8/ratio);
  camera.left=-vertical*ratio/2;camera.right=-camera.left;
  camera.top=vertical/2;camera.bottom=-camera.top;camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,presets[settings.quality].dpr)*scale);
  renderer.setSize(width,height,false);
}
function quality(next){
  if(!Object.hasOwn(presets,next))return;
  settings.quality=next;scale=software&&next==='low'&&!viewMode?.65:1;perfClock=0;warmup=0;
  scene.environment=next==='low'?null:reflectionMap();
  scene.environmentIntensity=presets[next].reflections;
  renderer.shadowMap.enabled=next!=='low';
  applyMaterials(scene,next==='low');
  scene.traverse(object=>{
    if(object.isDirectionalLight&&object.castShadow){
      object.shadow.mapSize.setScalar(presets[next].shadow);
      if(object.shadow.map){object.shadow.map.dispose();object.shadow.map=null;}
    }
  });
  $('#quality').value=next;$('#debug-quality').value=next;
  resize();
}
touchLayout();quality(settings.quality);
platformTouch.addEventListener('change',touchLayout);
window.addEventListener('resize',resize);
$('#context-action').onclick=()=>dispatch('interact');
$('#settings').onclick=()=>settingsOpen(true);
$('#resume').onclick=()=>settingsOpen(false);
$('#sound').onclick=()=>{const muted=audio.mute();void audio.unlock();$('#sound').textContent=muted?'♪̸':'♪';$('#sound').setAttribute('aria-label',muted?'Unmute audio':'Mute audio');};
$('#diag-toggle').onclick=$('#diag-close').onclick=toggleDiagnostics;
$('#quality').onchange=$('#debug-quality').onchange=e=>{quality(e.target.value);save();};
$('#touch-mode').onchange=e=>{settings.touch=e.target.value;touchLayout();save();};
$('#touch-side').onchange=e=>{settings.side=e.target.value;touchLayout();save();};
$('#deadzone').oninput=e=>{settings.deadzone=Number(e.target.value);touchLayout();save();};
if(development){
  const diagnosticsInSettings=$('#settings-diagnostics');
  diagnosticsInSettings.hidden=false;
  diagnosticsInSettings.onclick=()=>{settingsOpen(false);$('#diagnostics').hidden=false;};
  if(params.get('diagnostics')==='1'&&!viewMode)$('#diagnostics').hidden=false;
  $('#debug-fire').onclick=()=>effects.preview();
  $('#debug-light').onchange=e=>state.lighting=Number(e.target.value);
  $('#debug-health').onchange=e=>{state.health=e.target.value;state.action=null;};
  $('#debug-actors').onchange=async e=>{await actors.setCount(Number(e.target.value));applyMaterials(scene,settings.quality==='low');};
  $('#debug-touch').onclick=()=>{settings.touch=$('#app').classList.contains('touch')?'off':'on';touchLayout();};
}
function positionCamera(dt) {
  yaw=T.MathUtils.lerp(yaw,desiredYaw,1-Math.exp(-8.8*dt));
  if(Math.abs(yaw-desiredYaw)<.001)yaw=desiredYaw;
  const centerX=viewMode?state.x:T.MathUtils.clamp((state.x+.7)*.70,-4.2,3.7);
  const centerZ=viewMode?state.z:T.MathUtils.clamp((state.z-1.61)*.72,-4.4,1.3);
  focus.lerp(occlusionCenter.set(centerX,viewMode?.93:.64,centerZ),1-Math.exp(-6*dt));
  const viewElevation=viewMode?(inspection.startsWith('three_')?.12:0):elevation;
  const distance=orbital*Math.cos(viewElevation);
  camera.position.set(focus.x+Math.sin(yaw)*distance,focus.y+orbital*Math.sin(viewElevation),focus.z+Math.cos(yaw)*distance);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  occlusionCenter.set(state.x,.93,state.z);
  if(!viewMode)env.occlude(camera,occlusionCenter,dt);
}
let hudUpdateAt=-100;
function updateHud(now){
  if (now-hudUpdateAt<80) return;
  hudUpdateAt=now;
  const seconds=Math.floor(state.elapsed);
  $('#timer').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  $('#lighting-state').textContent=LIGHTING[state.lighting];
  $('#room').textContent=state.x<2?'THE WORKSHOP':'HQ CORRIDOR';
  $('#objective').textContent=state.generator?'Auxiliary power restored':'Restore auxiliary power';
  $('#gen-count').textContent=state.generator?'1 / 4':'0 / 4';
  $('#sw').classList.toggle('powered',state.generator);
  $('#hearts').textContent=state.health==='healthy'?'♥ ♥':state.health==='injured'?'♥ ♡':'♡ ♡';
  $('#health-status').textContent=state.health.toUpperCase();
  $('#debug-light').value=String(state.lighting);
  for(const [i,slot] of slotElements.entries()){
    const item=state.inventory[i];
    slot.setAttribute('aria-label',item??`Empty slot ${i+1}`);
    slot.setAttribute('aria-pressed',String(i===state.selected));
    slot.querySelector('span').textContent={Flashlight:'◉',Lighter:'♨','Health Pack':'✚'}[item]??'·';
  }
  const target=nearest(state,env.walls), running=state.action;
  $('#context').hidden=(!target&&!running)||paused||state.health==='down';
  const messages={repair:'Repairing generator',search:'Searching supply case',ignite:'Igniting supply case',switch:'Operating switch',gate:'Operating gate',heal:'Using Health Pack'};
  $('#context-text').textContent=running?messages[running.kind]:promptFor(state,target);
  $('#context-secondary').textContent=running?'Move or press E to interrupt':(target?.id==='crate'&&!['burned','burning'].includes(state.crate)?($('#app').classList.contains('touch')?'IGNITE AVAILABLE':'Q  ·  IGNITE SUPPLY CASE'):'');
  $('#progress').hidden=!running;
  if(running)$('#progress i').style.width=Math.floor(running.time/running.duration*100)+'%';
  for(const button of document.querySelectorAll('[data-act="flash"]'))button.classList.toggle('on',state.flashlight);
  for(const item of TARGETS){
    const element=worldLabels.get(item.id);
    const close=Math.hypot(state.x-item.useX,state.z-item.useZ)<7.1;
    const canSee=close&&lineClear(state.x,state.z,item.useX,item.useZ,env.walls,state.gate);
    if(!canSee||paused){element.hidden=true;continue;}
    lastProjection.set(item.x,item.height,item.z).project(camera);
    const x=(lastProjection.x+1)*innerWidth*.5,y=(1-lastProjection.y)*innerHeight*.5;
    element.hidden=x<52||x>innerWidth-52||y<innerHeight*.20||y>innerHeight*.78;
    element.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`;
    element.classList.toggle('active',target?.id===item.id);
  }
}
function currentMetrics(now){
  updatedAt=now;
  let sum=0;
  for(let i=0;i<frameCount;i++)sum+=frameTimes[i];
  metrics.ms=frameCount?sum/frameCount:0;metrics.fps=metrics.ms?1000/metrics.ms:0;
  Object.assign(metrics,{triangles:renderer.info.render.triangles,calls:renderer.info.render.calls,textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries});
  if($('#diagnostics').hidden)return;
  renderer.getDrawingBufferSize(sceneWidth);
  $('#metrics').textContent=[
    `${metrics.fps.toFixed(1)} FPS   ${metrics.ms.toFixed(1)} ms/frame`,
    `${metrics.triangles.toLocaleString()} triangles   ${metrics.calls} draw calls`,
    `${metrics.textures} textures · ${metrics.geometries} geometries`,
    `${actors.count} animated actors (local simulation)`,
    `${effects.active} active effects · ${sceneWidth.x} × ${sceneWidth.y}`,
    `${settings.quality.toUpperCase()} · ${Math.round(scale*100)}% scale · Local`,
  ].join('\n');
  history.clearRect(0,0,260,34);
  history.fillStyle='#242821';history.fillRect(0,0,260,34);
  history.fillStyle='#6a614c';history.fillRect(0,23,260,1);
  for(let i=0;i<frameCount;i++){
    const ms=frameTimes[(frameIndex-frameCount+i+frameTimes.length)%frameTimes.length];
    history.fillStyle=ms>34?'#cb8160':'#afac71';
    const height=Math.min(34,ms*.33);
    history.fillRect(i*260/frameTimes.length,34-height,1.2,height);
  }
}
if(development){
  window.lockdown={
    async exportEnvironment(){
      const { GLTFExporter }=await import('three/addons/exporters/GLTFExporter.js');
      const copy=env.architecture.clone(true);
      const sourceMaterials=[];
      env.architecture.traverse(object=>{if(object.isMesh)sourceMaterials.push(originalMaterial.get(object)??object.material);});
      let index=0;
      copy.traverse(object=>{
        if(object.isMesh){
          const source=sourceMaterials[index++];
          object.material=new T.MeshStandardMaterial({
            color:source.color,map:source.map,roughness:source.roughness??.63,
            metalness:source.metalness??.05,emissive:source.emissive,emissiveMap:source.emissiveMap,
            emissiveIntensity:source.emissiveIntensity??0,transparent:!!source.map?.image&&source.isMeshBasicMaterial,
            depthWrite:!source.isMeshBasicMaterial,opacity:source.isMeshBasicMaterial?source.opacity:1,
          });
        }
      });
      const bytes=await new GLTFExporter().parseAsync(copy,{binary:true,onlyVisible:false,maxTextureSize:512});
      const glb=await new Promise(resolve=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(new Blob([bytes],{type:'model/gltf-binary'}));
      });
      return {glb,navigation:{units:'meters',solids:env.solids,walls:env.walls,gateBound:env.gateBound,targets:TARGETS}};
    },
    get snapshot(){
      renderer.getDrawingBufferSize(sceneWidth);
      return {...structuredClone(state),yaw,scale,metrics:{...metrics},width:sceneWidth.x,height:sceneWidth.y,
        quality:settings.quality, actors:actors.count, effects:effects.active,
        clips:actors.hero.model.getObjectByName('hips')?.isBone ? actors.hero.name : null,
      };
    },
  };
}
let previous;
function frame(ms){
  const raw=previous===undefined?16.7:ms-previous;previous=ms;
  const dt=Math.min(.25,raw/1000);
  if(raw<30000 && !document.hidden && !paused){frameTimes[frameIndex]=raw;frameIndex=(frameIndex+1)%frameTimes.length;frameCount=Math.min(frameCount+1,frameTimes.length);}
  if(!paused&&!viewMode){
    accumulated=Math.min(accumulated+dt,.25);
    const movement=input.sample();
    const x=state.x,z=state.z;
    while(accumulated>=TUNING.step){
      step(state,movement,yaw,TUNING.step,env.solids,event);accumulated-=TUNING.step;
    }
    const travel=Math.hypot(state.x-x,state.z-z);
    if(travel<.18)stepDistance+=travel;
    const speed=Math.hypot(state.vx,state.vz);
    if(stepDistance>=.62&&speed>.08){
      stepDistance%=.62;foot=1-foot;
      audio.play(`step_${state.x<2?'metal':'marble'}_0${foot+1}`,state.health==='down'?.11:speed>3?.55:.34,null,speed>3?1.16:1);
    }
    positionCamera(dt);
    env.update(state,dt,settings.quality);
    effects.update(state,settings.quality,dt);
    audio.update(state);
    actors.update(state,dt,inspection);
    for(let i=1;i<actors.count;i++){
      const remote=actors.list[i].group.position;
      actors.list[i].group.visible=(remote.x<2)===(state.x<2)&&lineClear(state.x,state.z,remote.x,remote.z,env.walls,state.gate);
    }
    actors.updateFlashlight(state,env.walls,env.gateBound,settings.quality);
    if(noticeFor>0&&(noticeFor-=dt)<=0)$('#notice').textContent='';
    updateHud(ms);
    syncMaterialVariants();
  }else if(viewMode){
    state.facing=0;state.elapsed+=dt;
    const clip=params.get('clip');
    state.flashlight=clip==='flashlight_walk'||clip==='flashlight_hold';
    if(clip==='sam_burn_container')state.action={kind:'ignite',time:state.elapsed%2.15,approachTime:0,approach:0};
    actors.update(state,dt,inspection,clip);
    positionCamera(dt);
  }
  renderer.render(scene,camera);
  if(frameCount&&ms-updatedAt>235)currentMetrics(ms);
  if(!paused&&!viewMode){
    warmup+=raw/1000;perfClock+=raw/1000;
    if(perfClock>3.5 && warmup>5 && frameCount>5){
      perfClock=0;
      const preset=presets[settings.quality];
      const budget=platformTouch.matches||settings.touch==='on'?33.3:20;
      const next=metrics.ms>budget*1.18?Math.max(preset.minimum,scale-.10):metrics.ms<budget*.84?Math.min(1,scale+.06):scale;
      if(Math.abs(next-scale)>.001){scale=next;resize();}
    }
  }
  requestAnimationFrame(frame);
}
$('#loading').hidden=true;
positionCamera(1);
requestAnimationFrame(frame);
