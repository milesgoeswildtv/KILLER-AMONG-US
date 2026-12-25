import * as T from 'three';
import { asset } from '../../src/assets.js';
import { quadrantAt } from '../shared/world.js';
import { hqFixture } from './hq-style.js';

export function headquartersFinishes({loader,scheme,section,piece,mesh,cube,cylinder,hq}){
  const occlusion=loader.load(asset('overdrive/contact.webp'));
  const grate=hq.make('grating',{color:0xa49585,sheen:.65});
  const rug=hq.make('jacquard',{color:0xddaaa6,kind:'architecture'});
  const conduit={x:cylinder.clone().rotateZ(Math.PI/2),z:cylinder.clone().rotateX(Math.PI/2)};
  const staticContact=new T.MeshBasicMaterial({map:occlusion,transparent:true,depthWrite:false,opacity:.42});
  const contactPlane=new T.PlaneGeometry(1,1);
  contactPlane.rotateX(-Math.PI/2);
  const ventilation=[];
  const put=(material,x,y,z,w,h,d,shape=cube)=>piece('L0',material,x,y,z,w,h,d,shape,'finish');
  function prop(p){
    const {x,z,w,h,d,type,room}=p;
    piece('L0',staticContact,x,.014,z,w+.46,1,d+.43,contactPlane);
    if(['high','after','office'].includes(room)&&h<1.5)
      piece('L0',rug,x,.004,z,w+.64,1,d+.53,contactPlane);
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
  function wall(floor,wall,side){
    const alongX=wall.axis==='x',width=wall.to-wall.from;
    const {x,z,nx,nz,room}=side;
    const aligned=(span,depth)=>alongX?[span,depth]:[depth,span];
    const strip=(material,y,span,h,depth,inset=.09,shape=cube,detail='finish')=>{
      const [w,d]=aligned(span,depth);
      piece(floor,material,x+nx*inset,y,z+nz*inset,w,h,d,shape,detail);
    };
    if(floor==='B1'){
      strip(scheme.black,1.56,width-.08,.24,.216,0);
      for(const [y,diameter] of [[1.69,.112],[1.86,.073]]){
        strip(scheme.metal,y,width-.06,diameter,diameter,.137,conduit[wall.axis]);
      }
      strip(grate,.009,width-.17,.018,.22,.233,cube,false);
      return;
    }
    const service=room==='kitchen'||room==='back'||room==='control';
    strip(service?scheme.brushed:scheme.wood,.51,width-.10,.79,.066,.102);
    strip(service?scheme.black:scheme.trim,.925,width-.05,.045,.081,.106);
    strip(scheme.black,2.60,width-.09,.105,.071,.093);
    if(service&&width>2.15)strip(scheme.metal,2.28,width-.05,.083,.083,.135,conduit[wall.axis]);
    const fixture=hqFixture(wall);
    if(!fixture)return;
    const glass=room==='kitchen'||room==='control'?scheme.coolLamp:room==='after'?scheme.redLamp:scheme.warmLamp;
    strip(scheme.black,1.99,.26,.49,.18,.13,cube,false);
    strip(service?scheme.brushed:scheme.trim,1.99,.19,.42,.13,.206);
    strip(glass,1.99,.086,.30,.048,.284,cube,false);
  }
  function portal(group,frame){
    for(const x of [-1.07,1.07]){
      mesh(group,cube,frame,x,1.455,0,.13,2.91,.26);
      mesh(group,cube,scheme.trim,x,1.48,.145,.043,2.58,.031);
      mesh(group,cube,scheme.black,x,.25,0,.158,.42,.29);
    }
    mesh(group,cube,frame,0,2.85,0,2.26,.19,.26);
    mesh(group,cube,scheme.trim,0,2.743,.133,2.03,.026,.019);
    mesh(group,cube,scheme.black,1.15,1.14,.08,.24,.32,.20);
    mesh(group,cube,scheme.lamp,1.15,1.16,.185,.095,.14,.03);
  }
  function door(parent){
    const panel=new T.Group();
    parent.add(panel);
    const shell=mesh(panel,cube,scheme.black,0,1.19,0,1.94,2.37,.19);
    shell.castShadow=true;
    for(const facing of [-1,1]){
      mesh(panel,cube,scheme.metal,0,1.22,facing*.106,1.74,2.13,.041);
      mesh(panel,cube,scheme.black,0,1.42,facing*.133,.035,1.58,.022);
      mesh(panel,cube,scheme.trim,.64,1.01,facing*.135,.24,.19,.021);
      for(const y of [.40,1.97])mesh(panel,cube,scheme.black,0,y,facing*.133,1.68,.068,.022);
    }
    return panel;
  }
  function animate(state,time){
    for(const {fan,chunk,quadrant} of ventilation){
      if(fan.visible&&chunk.group.visible&&(!state?.blackout||state.quadrants?.[quadrant]))fan.rotation.z=time*7.9;
    }
  }
  return {prop,wall,portal,door,animate,occlusion};
}
