import { readFile, writeFile } from 'node:fs/promises';
import { roster } from '../shared/roster.js';

const root=new URL('../../public/assets/',import.meta.url);
const entries=[];
for(const {id,variants} of roster){
  for(const [role,{rig}] of Object.entries(variants)){
    for(const [lod,path] of Object.entries(rig.lods)){
      const buffer=await readFile(new URL(path,root));
      if(buffer.toString('ascii',0,4)!=='glTF')throw Error('Invalid GLB '+path);
      const gltf=JSON.parse(buffer.toString('utf8',20,20+buffer.readUInt32LE(12)));
      const primitives=gltf.meshes.flatMap(mesh=>mesh.primitives);
      const positions=new Set(primitives.map(primitive=>primitive.attributes.POSITION));
      const vertices=[...positions].reduce((total,index)=>total+gltf.accessors[index].count,0);
      const triangles=primitives.reduce((total,primitive)=>{
        const accessor=primitive.indices??primitive.attributes.POSITION;
        return total+gltf.accessors[accessor].count/3;
      },0);
      entries.push({id,role,lod,path,bytes:buffer.length,vertices,triangles,
        bones:Math.max(...gltf.skins.map(skin=>skin.joints.length)),
        materials:gltf.materials?.length??0,primitives:primitives.length,images:gltf.images?.length??0,
        clips:gltf.animations?.length??0,extensions:gltf.extensionsUsed??[]});
    }
  }
}
const reference=await readFile(new URL('samoxic-lod2.glb',root));
const referenceGLTF=JSON.parse(reference.toString('utf8',20,20+reference.readUInt32LE(12)));
const report={entries,shared:{file:'rig-preview-lod2.glb',bytes:reference.length,
  clips:referenceGLTF.animations?.map(clip=>clip.name)??[]}};
const output=JSON.stringify(report,null,2);
if(process.argv[2])await writeFile(process.argv[2],output);
else console.log(output);
