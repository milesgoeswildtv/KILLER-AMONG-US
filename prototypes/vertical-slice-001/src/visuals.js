import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
const nominalPace={walk:2.5,run:4,injured_walk:1.875,flashlight_walk:2.5,crawl:.625};
const front=new T.Vector3(), look=new T.Vector3(), beamAxis=new T.Vector3(), q=new T.Quaternion(), mountQ=new T.Quaternion(), aimQ=new T.Quaternion(), up=new T.Vector3(0,1,0);
export async function loadActors(scene, initialLOD=0) {
  const loader=new GLTFLoader();
  const gltf=await loader.loadAsync(initialLOD===1?'/assets/samoxic-lod1.glb':'/assets/samoxic.glb');
  let population=null;
  function populationAsset(){
    population??=loader.loadAsync('/assets/samoxic-lod2.glb').catch(()=>gltf);
    return population;
  }
  const library=new Map(gltf.animations.map(clip=>[clip.name,clip]));
  const list=[];
  const contactCanvas=document.createElement('canvas');
  contactCanvas.width=contactCanvas.height=32;
  const ctx=contactCanvas.getContext('2d'), shade=ctx.createRadialGradient(16,16,0,16,16,15);
  shade.addColorStop(0,'rgba(0,0,0,.8)');shade.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=shade;ctx.fillRect(0,0,32,32);
  const shadowMat=new T.MeshBasicMaterial({map:new T.CanvasTexture(contactCanvas),transparent:true,depthWrite:false,opacity:.74});
  const shadowGeo=new T.PlaneGeometry(1.01,.77);
  const propMat=new T.MeshStandardMaterial({color:0x292a24,metalness:.62,roughness:.38});
  const brass=new T.MeshStandardMaterial({color:0xc18f4d,metalness:.74,roughness:.38});
  const white=new T.MeshBasicMaterial({color:0xffefd0});
  function props(model) {
    const flashMount=model.getObjectByName('flashlight_mount');
    const flash=new T.Group();flashMount.add(flash);
    const lighterMount=model.getObjectByName('lighter_mount');
    const lighter=new T.Group();lighterMount.add(lighter);
    const flashBody=new T.Mesh(new T.CylinderGeometry(.025,.028,.135,9),propMat);
    flashBody.position.y=.046; flash.add(flashBody);
    const flashLens=new T.Mesh(new T.CylinderGeometry(.034,.027,.036,10),white);
    flashLens.position.y=.118; flash.add(flashLens);
    const lighterBody=new T.Mesh(new T.BoxGeometry(.034,.057,.014),brass);
    lighterBody.position.y=.021; lighter.add(lighterBody);
    const cap=new T.Mesh(new T.BoxGeometry(.036,.018,.015),propMat);
    cap.position.y=.051;lighter.add(cap);
    const lighterFlame=new T.Mesh(new T.SphereGeometry(.012,7,5),new T.MeshBasicMaterial({color:0xffa334}));
    lighterFlame.scale.set(.72,2.3,.69); lighterFlame.position.y=.080;lighter.add(lighterFlame);
    flash.visible=lighter.visible=false;
    return {flash,flashMount,flashLens,lighter,lighterMount,lighterFlame};
  }
  function add(asset=gltf) {
    const group=new T.Group(), model=clone(asset.scene);
    const shadow=new T.Mesh(shadowGeo,shadowMat);shadow.rotation.x=-Math.PI/2;shadow.position.y=.036;
    group.add(model,shadow);scene.add(group);
    model.traverse(child=>{if(child.isMesh){child.castShadow=true;child.receiveShadow=false;}});
    const actor={group,model,mixer:new T.AnimationMixer(model),active:null, name:'',props:props(model),motion:0};
    list.push(actor); return actor;
  }
  const hero=add();
  let count=1;
  let requested=1;
  async function setCount(next){
    requested=next;
    const asset=next>1?await populationAsset():gltf;
    if(requested!==next)return;
    count=next;
    while(list.length<count)add(asset);
    for(const [index,actor] of list.entries())actor.group.visible=index<count;
  }
  function animationFor(state,speed, previous){
    if(state.action && state.action.approachTime >= state.action.approach){
      return {repair:'repair',search:'search',switch:'switch',gate:'switch',ignite:'sam_burn_container',heal:'heal'}[state.action.kind];
    }
    if(state.health==='down')return 'crawl';
    if(state.health==='injured')return speed>.07?'injured_walk':'injured_idle';
    if(state.flashlight)return speed>.07?'flashlight_walk':'flashlight_hold';
    if(speed<.08)return previous==='walk'||previous==='run'?'stop':'idle';
    if(previous==='idle'||previous==='stop')return 'start';
    return speed>2.9?'run':'walk';
  }
  function play(actor,name,speed,dt){
    if(actor.name!==name){
      const clip=library.get(name)??library.get('idle');
      if(!clip)return;
      const next=actor.mixer.clipAction(clip);
      if(actor.active)actor.active.fadeOut(.16);
      next.reset().setEffectiveWeight(1).fadeIn(.16).play();
      actor.active=next;actor.name=name;
    }
    if(actor.active){
      const normal=nominalPace[name];
      actor.active.timeScale=normal?Math.max(name==='crawl'?0:.56,speed/normal):1;
      actor.mixer.update(dt);
    }
  }
  function update(state,dt,inspection,inspectionClip=null) {
    const speed=Math.hypot(state.vx,state.vz);
    hero.group.position.set(state.x,0,state.z);
    const delta=Math.atan2(Math.sin(state.facing-hero.group.rotation.y),Math.cos(state.facing-hero.group.rotation.y));
    hero.group.rotation.y+=delta*(1-Math.exp(-16*dt));
    const name=animationFor(state,speed,hero.name);
    if(inspection==='pose'){
      hero.mixer.stopAllAction();hero.name='';hero.active=null;
    }else{
      let clip=inspectionClip&&library.has(inspectionClip)?inspectionClip:name;
      if(hero.name==='start'&&speed>.08&&hero.active?.time<.20)clip='start';
      if(hero.name==='stop'&&speed<.08&&hero.active?.time<.15)clip='stop';
      if(name==='idle'&&Math.abs(delta)>.65)clip='turn';
      if(hero.name==='turn'&&name==='idle'&&hero.active?.time<.28)clip='turn';
      play(hero,clip,inspectionClip?(nominalPace[clip]??0):speed,dt);
    }
    const ignition=state.action?.kind==='ignite';
    hero.props.flash.visible=state.flashlight&&!ignition;
    hero.props.lighter.visible=ignition&&state.action.time>.23;
    hero.props.lighterFlame.visible=ignition&&state.action.time>.83;
    if(hero.props.flash.visible){
      hero.group.getWorldQuaternion(q);
      front.set(0,-.48,1).applyQuaternion(q).normalize();
      aimQ.setFromUnitVectors(up,front);
      hero.props.flashMount.getWorldQuaternion(mountQ);
      hero.props.flash.quaternion.copy(mountQ.invert()).multiply(aimQ);
    }
    if(hero.props.lighter.visible){
      hero.props.lighterMount.getWorldQuaternion(mountQ);
      hero.props.lighter.quaternion.copy(mountQ.invert());
    }
    for(let i=1;i<count;i++){
      const actor=list[i], t=state.elapsed*.61+i*1.3;
      const x=-5.72+i*1.37+Math.sin(t)*.32,z=-.45+Math.cos(t)*1.58;
      actor.group.position.set(x,0,z);
      actor.group.rotation.y=Math.atan2(Math.cos(t)*.32,-Math.sin(t)*1.58);
      play(actor,i%2?'walk':'injured_walk',1.9,dt);
    }
  }
  const spot=new T.SpotLight(0xffefcc,0,7.5,.31,.51,1.38);
  spot.castShadow=false;
  spot.shadow.mapSize.setScalar(512);spot.shadow.normalBias=.045;spot.shadow.bias=-.001;
  const volume=new T.Mesh(new T.ConeGeometry(1,1,12,1,true),new T.ShaderMaterial({
    transparent:true, depthWrite:false, side:T.FrontSide, blending:T.AdditiveBlending,
    vertexShader:`
      varying float along;
      varying vec3 n;
      varying vec3 viewDirection;
      void main(){
        along=.5-position.y;
        vec4 p=modelViewMatrix*vec4(position,1.);
        n=normalize(normalMatrix*normal);
        viewDirection=normalize(-p.xyz);
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:`
      varying float along;
      varying vec3 n;
      varying vec3 viewDirection;
      uniform float opacity;
      void main(){
        float depth=pow(max(0.,dot(normalize(n),normalize(viewDirection))),.6);
        float falloff=smoothstep(.015,.20,along)*(1.-smoothstep(.50,1.,along));
        gl_FragColor=vec4(1.,.76,.41,opacity*depth*falloff);
      }
    `,
    uniforms:{opacity:{value:.125}},
  }));
  volume.visible=false;volume.renderOrder=4;
  scene.add(spot,spot.target,volume);
  const lightMarker=new T.PointLight(0xff4338,0,2,1.7);
  scene.add(lightMarker);
  function updateFlashlight(state,walls,gateBounds,quality) {
    spot.visible=hero.props.flash.visible;
    spot.castShadow=spot.visible&&quality!=='low';
    spot.intensity=spot.visible?51:0;
    volume.visible=spot.visible;
    lightMarker.visible=hero.props.lighterFlame.visible;
    lightMarker.intensity=lightMarker.visible?1.25:0;
    if(lightMarker.intensity)hero.props.lighterFlame.getWorldPosition(lightMarker.position);
    if(!spot.intensity)return;
    hero.props.flashLens.getWorldPosition(spot.position);
    hero.group.getWorldQuaternion(q);
    front.set(0,-.48,1).applyQuaternion(q).normalize();
    look.copy(spot.position).addScaledVector(front,7.5);
    let distance=7.5;
    for(const wall of walls){
      const ux=front.x,uz=front.z;
      const x=spot.position.x,z=spot.position.z;
      const ax=(wall.minX-x)/(ux||.000001),bx=(wall.maxX-x)/(ux||.000001);
      const az=(wall.minZ-z)/(uz||.000001),bz=(wall.maxZ-z)/(uz||.000001);
      const a=Math.max(0,Math.min(ax,bx),Math.min(az,bz));
      const b=Math.min(Math.max(ax,bx),Math.max(az,bz));
      if(a<=b&&a<distance)distance=Math.max(.23,a+.08);
    }
    if(!state.gate){
      const t=(gateBounds.maxZ-spot.position.z)/(front.z||.000001);
      const x=spot.position.x+t*front.x;
      if(t>0&&t<distance&&x>gateBounds.minX&&x<gateBounds.maxX)distance=t;
    }
    spot.distance=distance;
    const beamLength=Math.min(distance,Math.max(1,spot.position.y / -front.y));
    const width=Math.tan(spot.angle)*beamLength;
    volume.position.copy(spot.position).addScaledVector(front,beamLength*.5);
    volume.quaternion.setFromUnitVectors(up,beamAxis.copy(front).negate());
    volume.scale.set(width,beamLength,width);
    volume.material.uniforms.opacity.value=state.lighting===3?.22:.084;
    spot.target.position.copy(look);
    spot.target.updateMatrixWorld();
  }
  return { hero, list, update, setCount, updateFlashlight, get count(){return count;} };
}
export function createEffects(scene) {
  const textureLoader=new T.TextureLoader();
  const light=new T.PointLight(0xff7736,0,6,1.8);
  light.position.set(-2.83,1.08,2.38);scene.add(light);
  const definitions=[
    {name:'fire',color:0xffdcaa,location:[-2.83,.63,2.38],count:5,rate:20},
    {name:'smoke',color:0x857b70,location:[-2.83,1.0,2.38],count:6,rate:13},
    {name:'sparks',color:0xffbb76,location:[-4.45,1.28,-3.35],count:3,rate:24},
  ];
  for(const def of definitions){
    def.texture=textureLoader.load(`/assets/fx/${def.name}.png`);
    def.texture.colorSpace=T.SRGBColorSpace;
    def.texture.repeat.set(.25,.25);
    def.sprites=Array.from({length:def.count},()=>{
      const material=new T.SpriteMaterial({
        map:def.texture,color:def.color,transparent:true,depthWrite:false,
        blending:def.name==='smoke'?T.NormalBlending:T.AdditiveBlending,
      });
      const sprite=new T.Sprite(material);
      sprite.center.set(.5,.20); sprite.visible=false; scene.add(sprite);return sprite;
    });
  }
  const embers=new T.BufferGeometry(), data=new Float32Array(30*3);
  embers.setAttribute('position',new T.BufferAttribute(data,3));
  const dots=new T.Points(embers,new T.PointsMaterial({size:.041,color:0xff9a44,transparent:true,opacity:.84,blending:T.AdditiveBlending,depthWrite:false}));
  dots.frustumCulled=false;scene.add(dots);
  let active=0, debug=0;
  function update(state,quality,dt) {
    debug=Math.max(0,debug-dt);
    const burning=state.crate==='burning'||debug>0;
    const time=state.elapsed;
    const strength=burning?Math.max(.25,Math.min(1,state.burnTime*2+.15,(13.1-state.burnTime)/2)):0;
    light.visible=burning;
    light.intensity=burning?(4.9+1.5*Math.sin(time*19)+.88*Math.sin(time*34))*strength:0;
    active=0;
    for(const def of definitions){
      const fire=def.name==='fire', sparks=def.name==='sparks';
      const visible=sparks?state.action?.kind==='repair'&&(time%1.3)<.30:burning;
      const count=Math.min(def.count,quality==='low'?2:quality==='high'?7:4);
      const frame=Math.floor(time*def.rate)%16;
      def.texture.offset.set(frame%4*.25,(3-Math.floor(frame/4))*.25);
      for(const [i,sprite] of def.sprites.entries()){
        sprite.visible=visible&&i<count;
        if(!sprite.visible)continue;
        active++;
        const cycle=(time*.5+i*.27)%1;
        let [x,y,z]=def.location;
        x+=(i-(count-1)/2)*(fire?.24:.16)+Math.sin(time*2+i)*.12;
        y+=fire?(i%2)*.17:sparks?i*.12:cycle*2.14;
        z+=Math.sin(i*2.5)*.18+(!fire&&!sparks?cycle*.46:0);
        sprite.position.set(x,y,z);
        const size=fire?(1.1+.3*Math.sin(time*6+i))*Math.max(.55,strength):sparks?.62:.54+cycle*1.05;
        sprite.scale.set(size,size*(fire?1.28:1),1);
        sprite.material.opacity=fire?.65*strength:sparks?.9:(1-cycle)*.67;
      }
    }
    dots.visible=burning; const count=quality==='low'?9:quality==='high'?30:18;
    if(burning){
      active++;
      embers.setDrawRange(0,count);
      for(let i=0;i<count;i++){
        const life=(time*(.31+i*.012)+i*.182)%1;
        data[i*3]=-2.83+Math.sin(i*77+life*2)*(.26+life*.42);
        data[i*3+1]=.64+life*2.24;
        data[i*3+2]=2.38+Math.cos(i*42-life*3)*(.22+life*.34);
      }
      embers.attributes.position.needsUpdate=true;
    }
  }
  return {update,preview(){debug=7;},get active(){return active;}};
}
