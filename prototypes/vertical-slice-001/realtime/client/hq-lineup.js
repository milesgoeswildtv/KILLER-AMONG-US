import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { appearanceFor } from '../shared/roster.js';
import { mediaURL } from './after-dark/archive.js';

function release(model){
  const resources=new Set();
  model.traverse(node=>{
    if(node.geometry)resources.add(node.geometry);
    if(node.skeleton)resources.add(node.skeleton);
    for(const mat of [node.material].flat().filter(Boolean)){
      resources.add(mat);
      for(const value of Object.values(mat))if(value?.isTexture)resources.add(value);
    }
  });
  for(const resource of resources)resource.dispose();
}

// Each visible seat gets its own viewport on a single transparent HQ canvas.
export function createLineup(stage,motion){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
  const canvas=renderer.domElement;
  canvas.className='hq-canvas';canvas.setAttribute('aria-hidden','true');stage.append(canvas);
  renderer.setClearColor(0,0);renderer.autoClear=false;renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  const loader=new GLTFLoader(), entries=new Map(), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const compact=matchMedia('(max-width: 700px)').matches;
  const camera=new T.OrthographicCamera(-1,1,1,-1,.02,25);
  camera.position.set(0,1,5);camera.lookAt(0,1,0);
  let visible=true,frame=0,last=0,disposed=false,dirty=true,width=0,height=0;
  function invalidate(){
    dirty=true;
    if(!disposed&&visible&&!document.hidden&&!frame)frame=requestAnimationFrame(draw);
  }
  async function load(entry,rig){
    const primary=(compact&&rig.masterMobile)||rig.master||rig.lods.high;
    let gltf;
    for(const path of new Set([primary,compact?rig.lods.lod2:rig.lods.high])){
      try{gltf=await loader.loadAsync(mediaURL(path));break;}catch{/* Try the character's roster LOD. */}
    }
    if(!gltf)return;
    const model=gltf.scene;
    if(disposed||entries.get(entry.key)!==entry){release(model);return;}
    entry.model=model;
    entry.scene=new T.Scene();
    entry.scene.add(new T.HemisphereLight(0xffebda,0x99828b,2));
    const key=new T.DirectionalLight(0xffe6ce,2.25);key.position.set(-2,4,3);
    const rim=new T.DirectionalLight(0xee526f,2);rim.position.set(2,2,-2);
    const group=new T.Group();group.add(model);entry.scene.add(key,rim,group);
    const idle=gltf.animations.find(clip=>clip.name.toLowerCase()==='idle');
    if(idle){
      entry.mixer=new T.AnimationMixer(model);
      entry.mixer.clipAction(idle).play();entry.mixer.update(.12);
    }
    group.updateMatrixWorld(true);
    const bounds=new T.Box3().setFromObject(model,true);
    const size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
    const scale=1.85/Math.max(size.y,.01);group.scale.setScalar(scale);
    group.position.set(-center.x,-bounds.min.y,-center.z).multiplyScalar(scale);
    entry.width=size.x*scale;invalidate();
  }
  function draw(now){
    frame=0;
    if(disposed||!visible||document.hidden)return;
    const animated=motion()&&!reduced.matches;
    if(dirty||now-last>=1000/20){
      const rect=stage.getBoundingClientRect();
      if(rect.width&&rect.height){
        const dt=Math.min(.1,(now-last)/1000);last=now;
        if(width!==Math.round(rect.width)||height!==Math.round(rect.height)){
          width=Math.round(rect.width);height=Math.round(rect.height);renderer.setSize(width,height,false);
        }
        renderer.setScissorTest(false);renderer.clear();renderer.setScissorTest(true);
        for(const entry of entries.values()){
          if(!entry.scene)continue;
          const box=entry.figure.getBoundingClientRect();if(!box.width||!box.height)continue;
          const x=box.left-rect.left,y=rect.bottom-box.bottom,aspect=box.width/box.height;
          const half=Math.max(1.05,entry.width*.54/aspect);
          camera.top=half;camera.bottom=-half;camera.left=-half*aspect;camera.right=half*aspect;camera.updateProjectionMatrix();
          renderer.setViewport(x,y,box.width,box.height);renderer.setScissor(x,y,box.width,box.height);
          if(animated)entry.mixer?.update(dt);
          renderer.render(entry.scene,camera);entry.figure.dataset.rendered='true';
        }
      }
      dirty=false;
    }
    if(animated&&[...entries.values()].some(entry=>entry.mixer))frame=requestAnimationFrame(draw);
  }
  function drop(entry){
    entry.mixer?.stopAllAction();if(entry.model)release(entry.model);delete entry.figure.dataset.rendered;
  }
  const resize=new ResizeObserver(invalidate);resize.observe(stage);
  const observer=new IntersectionObserver(([target])=>{visible=target.isIntersecting;if(visible)invalidate();});observer.observe(stage);
  document.addEventListener('visibilitychange',invalidate);reduced.addEventListener('change',invalidate);
  function lost(event){event.preventDefault();for(const entry of entries.values())delete entry.figure.dataset.rendered;visible=false;}
  function restored(){visible=true;invalidate();}
  canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',restored);
  return {
    update(){
      const wanted=new Set();
      for(const figure of stage.querySelectorAll('[data-character]')){
        const {character,variant,skin}=figure.dataset,key=character+'/'+variant+'/'+skin;
        wanted.add(key);
        const existing=entries.get(key);
        if(existing)existing.figure=figure;
        else{
          const entry={key,figure};entries.set(key,entry);
          const rig=appearanceFor(character,variant,skin)?.rig;
          if(rig)void load(entry,rig);
        }
      }
      for(const [key,entry] of entries)if(!wanted.has(key)){entries.delete(key);drop(entry);}
      invalidate();
    },
    dispose(){
      disposed=true;cancelAnimationFrame(frame);resize.disconnect();observer.disconnect();
      document.removeEventListener('visibilitychange',invalidate);reduced.removeEventListener('change',invalidate);
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored);
      for(const entry of entries.values())drop(entry);
      entries.clear();renderer.dispose();renderer.forceContextLoss();canvas.remove();
    },
  };
}
