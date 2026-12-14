import * as T from 'three';
import { asset } from '../../src/assets.js';
import { quadrantAt } from '../shared/world.js';

export function headquartersFinishes({loader,scheme,section,piece,mesh,cube,cylinder}){
  const textures=new Map();
  const texture=(name,color=false)=>{
    if(!textures.has(name)){
      const image=loader.load(asset('overdrive/'+name+'.webp'));
      image.wrapS=image.wrapT=T.RepeatWrapping;
      if(color)image.colorSpace=T.SRGBColorSpace;
      textures.set(name,image);
    }
    return textures.get(name);
  };
  const concrete=texture('concrete',true);
  for(const material of [scheme.wall,scheme.tunnelWall,scheme.below])material.map=concrete;
  scheme.brushed.map=scheme.metal.map=texture('steel',true);
  scheme.wood.map=texture('walnut',true);
  scheme.velvet.map=scheme.felt.map=texture('fabric',true);
  const occlusion=texture('contact');
  const staticContact=new T.MeshBasicMaterial({map:occlusion,transparent:true,depthWrite:false,opacity:.42});
  const contactPlane=new T.PlaneGeometry(1,1);
  contactPlane.rotateX(-Math.PI/2);
  const ventilation=[];
  const put=(material,x,y,z,w,h,d,shape=cube)=>piece('L0',material,x,y,z,w,h,d,shape,'finish');
  function prop(p){
    const {x,z,w,h,d,type,room}=p;
    piece('L0',staticContact,x,.004,z,w+.46,1,d+.43,contactPlane);
    if(/safe|server rack|refrigerator|documents cabinet|records cabinet|supply rack/.test(type)){
      const safe=type.includes('safe'),servers=type.includes('server');
      const panel=z+d*.495;
      put(scheme.black,x,h*.51,panel,w*.76,h*.79,.02);
      for(let row=0;row<5;row++){
        const py=.34+row*.25;
        put(safe?scheme.trim:scheme.brushed,x,py,panel+.016,w*.65,servers?.044:.028,.028);
        if(safe||servers)put(scheme.black,x+w*.225,py+.081,panel+.025,.18,.059,.034);
      }
      if(safe){
        put(scheme.metal,x-w*.14,h*.57,panel+.031,.14,.036,.15,cylinder);
        put(scheme.trim,x-w*.14,h*.57,panel+.075,.042,.025,.09);
      }
      if(room==='kitchen'||servers){
        const chunk=section('L0',x,z);
        const fan=new T.Group();
        fan.position.set(x+w*.23,h*.76,panel+.035);
        fan.userData.moves=true;
        chunk.group.add(fan);
        chunk.finishes.push(fan);
        for(let i=0;i<4;i++){
          const blade=mesh(fan,cube,scheme.brushed,0,0,0,.22,.034,.032);
          blade.rotation.z=i*Math.PI/4;
        }
        ventilation.push({fan,chunk,quadrant:quadrantAt(x,z)});
      }
    }else if(/poker|gaming|roulette/.test(type)){
      for(let i=0;i<5;i++){
        const px=x-w*.34+i*w*.17;
        const chip=i%2?scheme.trim:scheme.velvet;
        put(chip,px,h+.01,z-d*.22,.083,.033,.083,cylinder);
        put(scheme.black,px+.074,h+.014,z-d*.14,.045,.025,.045,cylinder);
      }
      put(scheme.metal,x,h+.026,z+d*.24,.59,.035,.055);
    }else if(type.includes('booth')){
      for(let i=-2;i<=2;i++)put(scheme.wood,x+i*w*.145,1.20,z-d*.21,.016,.25,.025);
      put(scheme.trim,x,.43,z+d*.50,w*.81,.027,.017);
    }else if(type.includes('desk')||type==='bar'){
      put(scheme.black,x-.21,h+.009,z+d*.1,.65,.018,.33);
      put(scheme.wood,x+.47,h+.037,z-.26,.32,.067,.23);
      put(scheme.trim,x+.47,h+.069,z-.26,.28,.012,.18);
      put(scheme.metal,x-w*.32,h+.044,z-d*.30,.08,.088,.08,cylinder);
    }else{
      put(scheme.black,x,h+.009,z,.61,.018,.41);
      put(scheme.metal,x-w*.28,h+.032,z+.13,.38,.058,.11);
      put(scheme.metal,x+w*.31,h+.045,z-.12,.095,.077,.095,cylinder);
    }
  }
  function wall(floor,wall){
    const alongX=wall.axis==='x',width=wall.to-wall.from;
    if(width<2.3)return;
    const center=(wall.from+wall.to)*.5;
    const horizontal=floor==='B1'?.78:.48;
    const rail=floor==='B1'?scheme.metal:scheme.wood;
    const thickness=floor==='B1'?.041:.027;
    piece(floor,rail,alongX?center:wall.at,horizontal,alongX?wall.at:center,
      alongX?width-.14:.231,thickness,alongX?.231:width-.14,cube,'finish');
  }
  let detailed;
  function settings(options){
    const next=options.surfaces==='high'||options.surfaces==='ultra';
    if(next===detailed)return;
    detailed=next;
    for(const material of [scheme.wall,scheme.tunnelWall,scheme.below,scheme.wood,scheme.metal,scheme.brushed]){
      const surface=material===scheme.wood?'walnut':material===scheme.metal||material===scheme.brushed?'steel':'concrete';
      material.normalMap=next?texture(surface+'-normal'):null;
      material.normalScale.set(.32,.32);
      if(material.isMeshStandardMaterial){
        material.roughnessMap=next?texture('steel-finish'):null;
        material.metalnessMap=material.roughnessMap;
      }
      material.needsUpdate=true;
    }
  }
  function animate(state,time){
    for(const {fan,chunk,quadrant} of ventilation){
      if(fan.visible&&chunk.group.visible&&(!state?.blackout||state.quadrants?.[quadrant]))fan.rotation.z=time*7.9;
    }
  }
  return {prop,wall,settings,animate,occlusion};
}
