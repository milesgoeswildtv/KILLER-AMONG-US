import * as T from 'three';
import { asset } from '../../src/assets.js';
import { HQ_STYLE } from './hq-style.js';
import { ROOMS } from '../shared/world.js';

const surfaceData={
  stone:[.82,.03,.69],marble:[.58,.05,.61],concrete:[.79,.02,.68],
  steel:[.55,.53,1.06],brass:[.48,.65,1.46],wood:[.63,.03,.78],
  leather:[.73,.01,1.30],tile:[.69,.03,.61],grating:[.74,.40,.45],
  felt:[.91,.01,1.31],jacquard:[.88,.01,.37],
};

export function headquartersMaterials({loader,sectorLight,maxAnisotropy}){
  const anisotropy=Math.min(4,maxAnisotropy??1);
  const families=new Map(), signatures=new WeakMap();
  function texture(name,size,kind){
    const map=loader.load(asset(`hq-materials/${name}-${size}-${kind}.webp`));
    tune(map,kind);
    return map;
  }
  function tune(map,kind){
    map.wrapS=map.wrapT=T.RepeatWrapping;
    if(kind==='base')map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=anisotropy;
  }
  const bake=loader.load(asset('hq-materials/fixture-pools.webp'));
  function familyFor(name){
    if(!families.has(name))families.set(name,{
      name,base:texture(name,512,'base'),materials:[],ticket:0,wanted:0,maps:null,pending:null,
    });
    return families.get(name);
  }
  function make(name,{color=0xffffff,floor=false,kind='surface',sheen=1,border}={}){
    const family=familyFor(name);
    const [roughness,metalness,repeat]=surfaceData[name];
    const material=new T.MeshStandardMaterial({color,map:family.base,roughness,metalness,normalScale:new T.Vector2(.67,.67)});
    signatures.set(material,family);
    sectorLight.material(material,{hq:bake,floor,beam:true,worldTiles:repeat,sheen,border});
    family.materials.push({material,roughness,metalness,kind,fallback:[family.base,null,null]});
    return material;
  }
  function adopt(material,name,kind='architecture'){
    const family=familyFor(name);
    signatures.set(material,family);
    family.materials.push({
      material,kind,roughness:material.roughness,metalness:material.metalness,
      fallback:[material.map,material.normalMap,material.roughnessMap],authored:true,
    });
    material.normalMap=material.roughnessMap=null;
  }
  function room(zone){
    const style=HQ_STYLE[zone];
    const service=zone==='workshop'||zone==='back'||zone==='control'||zone==='underbelly';
    const edge=['casino','after','high','office'].includes(zone)?ROOMS.find(r=>r.id===zone).rect:null;
    const border=edge?new T.Vector4(edge.x1,edge.z1,edge.x2,edge.z2):null;
    return {
      floor:make(style.floor,{floor:true,kind:'architecture',sheen:service?.72:1.15,border,
        color:zone==='control'?0xc4bcb0:zone==='kitchen'?0xddd7ca:0xffffff}),
      wall:make(style.wall,{kind:'architecture',color:zone==='after'?0x927981:zone==='kitchen'?0x929c95:0xc8bdb3,sheen:.54}),
      finish:make(style.finish,{color:zone==='office'?0xb49179:0xc3a7a1}),
    };
  }

  const rooms=Object.fromEntries(Object.keys(HQ_STYLE).map(id=>[id,room(id)]));
  let quality='low',epoch=0,lastSignature='',lastFloor=null;
  const limit={low:0,medium:5,high:5,ultra:4};
  const dispose=maps=>maps?.forEach(map=>map.dispose());
  function apply(family){
    const [base,normal,orm]=family.maps??[];
    for(const {material,roughness,metalness,fallback,authored} of family.materials){
      material.map=base??fallback[0];
      material.normalMap=normal??(quality==='low'?null:fallback[1]);
      material.roughnessMap=orm??(quality==='low'?null:fallback[2]);
      material.metalnessMap=authored?null:orm??null;
      material.roughness=orm?(authored?Math.min(1,roughness+.29):1):roughness;
      material.metalness=orm&&!authored?1:metalness;
      material.needsUpdate=true;
    }
    epoch++;
  }
  function target(family,tier){
    if(family.wanted===tier)return;
    family.wanted=tier;
    const ticket=++family.ticket;
    if(!tier){
      if(family.maps){
        const previous=family.maps;
        family.maps=null;
        apply(family);
        dispose(previous);
      }
      return;
    }
    const high=quality==='high'||quality==='ultra';
    const variants=[[tier,'base'],...(high?[[1024,'normal'],[1024,'orm']]:[])];
    family.pending=Promise.allSettled(variants.map(([size,kind])=>loader.loadAsync(asset(
      `hq-materials/${family.name}-${size}-${kind}.webp`,
    )).then(map=>{tune(map,kind);return map;}))).then(results=>{
      const maps=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
      if(ticket!==family.ticket||maps.length!==variants.length){dispose(maps);return;}
      const previous=family.maps;
      family.maps=maps;
      apply(family);
      dispose(previous);
    });
  }
  function prepare(regions){
    for(const entries of Object.values(regions))for(const region of entries.values()){
      const uses=new Map();
      region.group.traverse(item=>{
        if(!item.isMesh)return;
        for(const material of Array.isArray(item.material)?item.material:[item.material]){
          const family=signatures.get(material);
          if(!family)continue;
          const weight=family.materials.some(entry=>entry.material===material&&entry.kind==='architecture')?4:0;
          uses.set(family,Math.max(uses.get(family)??0,weight));
        }
      });
      region.hqMaterials=uses;
    }
  }
  function update(regions,floor,x,z){
    if(quality==='low')return;
    const signature=`${Math.floor(x/2)},${Math.floor(z/2)}:${regions.map(region=>region.group.id).join(',')}`;
    if(floor===lastFloor&&signature===lastSignature)return;
    lastFloor=floor;lastSignature=signature;
    const scores=new Map();
    for(const region of regions){
      const distance=region.bounds.distanceToPoint(sample.set(x,1,z));
      for(const [family,architecture] of region.hqMaterials){
        const score=12-distance+architecture+(family.wanted?1.4:0);
        scores.set(family,Math.max(scores.get(family)??-Infinity,score));
      }
    }
    const wanted=new Set([...scores].sort((a,b)=>b[1]-a[1]).slice(0,limit[quality]).map(([family])=>family));
    for(const family of families.values())target(family,wanted.has(family)?quality==='ultra'?2048:1024:0);
  }
  const sample=new T.Vector3();
  function release(){
    lastSignature='';
    for(const family of families.values())if(family.wanted)target(family,0);
  }
  function settings(options){
    if(quality===options.surfaces)return;
    quality=options.surfaces;
    release();
    for(const family of families.values()){
      if(family.materials.some(entry=>entry.authored))apply(family);
    }
  }
  function syncWalls(fading){
    for(const wall of fading){
      if(!wall.materials)continue;
      wall.base.forEach((base,i)=>{
        if(!signatures.has(base))return;
        const faded=wall.materials[i];
        for(const key of ['map','normalMap','roughnessMap','metalnessMap','roughness','metalness'])faded[key]=base[key];
        faded.needsUpdate=true;
      });
    }
  }

  return {make,adopt,rooms,prepare,update,settings,release,syncWalls,get epoch(){return epoch;},
    readiness:()=>Promise.all([...families.values()].filter(f=>f.wanted).map(f=>f.pending)),
  };
}
