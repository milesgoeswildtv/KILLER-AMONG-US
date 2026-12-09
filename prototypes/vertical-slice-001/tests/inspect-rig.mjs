import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { AnimationMixer, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const filename='public/assets/samoxic.glb';
const buffer=await readFile(filename);
const gltf=await new GLTFLoader().parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'');
const rig=gltf.scene;
const names=['root','hips','spine','chest','neck','head','clavicle_L','clavicle_R','upper_arm_L','upper_arm_R','forearm_L','forearm_R','hand_L','hand_R','fingers_L','fingers_R','thigh_L','thigh_R','shin_L','shin_R','foot_L','foot_R','toe_L','toe_R','equipment_L','equipment_R','flashlight_mount','lighter_mount','inventory','fx_head','fx_chest','fx_ground'];
const joints=Object.fromEntries(names.map(name=>[name,rig.getObjectByName(name)]));
assert.ok(Object.values(joints).every(node=>node?.isBone),'every named joint is exported as a bone');
const surfaces=[];
rig.traverse(node=>{if(node.isSkinnedMesh)surfaces.push(node);});
assert.equal(surfaces.length,5);
let vertices=0, triangles=0, maxWeightError=0;
for(const mesh of surfaces){
  const weights=mesh.geometry.attributes.skinWeight;
  vertices+=weights.count;
  triangles+=mesh.geometry.index.count/3;
  for(let i=0;i<weights.count;i++){
    const sum=weights.getX(i)+weights.getY(i)+weights.getZ(i)+weights.getW(i);
    maxWeightError=Math.max(maxWeightError,Math.abs(sum-1));
  }
}
assert.ok(maxWeightError<.0001);
const mixer=new AnimationMixer(rig), point=new Vector3();
const clips=[];
for(const clip of gltf.animations){
  mixer.stopAllAction();
  const action=mixer.clipAction(clip).reset().play();
  let minFoot=Infinity, maxFoot=-Infinity, minHand=Infinity, maxHand=-Infinity, maxHandReach=0;
  for(let i=0;i<40;i++){
    action.time=clip.duration*i/40;
    mixer.update(0);
    rig.updateMatrixWorld(true);
    const feet=['foot_L','foot_R','toe_L','toe_R'];
    const hands=['hand_L','hand_R'];
    for(const node of feet){
      const {y}=joints[node].getWorldPosition(point);
      minFoot=Math.min(minFoot,y);maxFoot=Math.max(maxFoot,y);
    }
    for(const node of hands){
      const {y,z}=joints[node].getWorldPosition(point);
      minHand=Math.min(minHand,y);maxHand=Math.max(maxHand,y);
      maxHandReach=Math.max(maxHandReach,z);
    }
  }
  const round=x=>Number(x.toFixed(3));
  clips.push({name:clip.name,seconds:round(clip.duration),footJointHeight:[round(minFoot),round(maxFoot)],handJointHeight:[round(minHand),round(maxHand)],maxHandForwardReach:round(maxHandReach)});
}
assert.equal(clips.length,17);
await writeFile('evidence/character-validation.json',JSON.stringify({
  meshPrimitives:surfaces.length,triangles,vertices,maximumWeightSumError:maxWeightError,
  bones:names,units:'meters',clips,
  scope:'Joint locations and normalized skin weights. Visual footage and physical contact inspection are separate.',
},null,2)+'\n');
console.log(`${triangles} triangles, ${names.length} named bones, ${clips.length} clips`);
