import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {AnimationMixer, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {roster} from '../shared/roster.js';
import {rosterClips,strikeMotion} from '../client/roster-motion.js';

const assets=new URL('../../public/assets/',import.meta.url);
const loader=new GLTFLoader();
async function model(path){
  const data=await readFile(new URL(path,assets));
  return loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
}
const shared=model('samoxic-lod2.glb').then(gltf=>new Map(gltf.animations.map(clip=>[clip.name,clip])));
const joints=['root','hips','spine','chest','neck','head','upper_arm_L','upper_arm_R','forearm_L','forearm_R',
  'hand_L','hand_R','fingers_L','fingers_R','thigh_L','thigh_R','shin_L','shin_R','foot_L','foot_R','toe_L','toe_R',
  'equipment_L','equipment_R','flashlight_mount','lighter_mount','inventory','fx_chest','fx_head','fx_ground'];
const common=['idle','walk','run','injured_walk','crawl','search','repair','switch','pickup','heal','flashlight_hold','flashlight_walk',
  'sam_burn_container','crouch','leap','carry','carried','aim_throw','mix_throw'];

function inspectWeights(mesh){
  let worst=0;
  const weights=mesh.geometry.attributes.skinWeight;
  for(let i=0;i<weights.count;i++){
    const sum=weights.getX(i)+weights.getY(i)+weights.getZ(i)+weights.getW(i);
    worst=Math.max(worst,Math.abs(sum-1));
  }
  assert.ok(worst<.0002,'all vertices must have normalized deformation weights');
}

for(const character of roster.filter(c=>c.id!=='prismite'))for(const [role,variant] of Object.entries(character.variants)){
  test(character.name+' '+role+' has a weighted rig and both playable asset tiers',async()=>{
    const {rig}=variant;
    assert.ok(rig.review);
    const sets=await Promise.all([model(rig.lods.high),model(rig.lods.lod2)]);
    const counts=[];
    for(const {scene} of sets){
      const bones=Object.fromEntries(joints.map(name=>[name,scene.getObjectByName(name)]));
      assert.ok(Object.values(bones).every(node=>node?.isBone),'common bones and equipment sockets must exist');
      const skin=[];
      scene.traverse(node=>{if(node.isSkinnedMesh)skin.push(node);});
      assert.ok(skin.length>0&&skin.length<=3,'at most three pooled surface materials per actor');
      skin.forEach(inspectWeights);
      const triangles=skin.reduce((total,mesh)=>total+mesh.geometry.index.count/3,0);
      counts.push(triangles);
      const clips=rosterClips(scene,await shared);
      assert.ok(common.every(name=>clips.get(name)?.duration>0));
      const strike=strikeMotion(character.id,'strike');
      const mixer=new AnimationMixer(scene);
      for(const [name,bone] of [['walk','foot_R'],['repair','hand_R'],['flashlight_hold','flashlight_mount'],[strike,'equipment_R']]){
        mixer.stopAllAction();scene.updateMatrixWorld(true);
        const rest=bones[bone].getWorldPosition(new Vector3());
        const clip=clips.get(name);
        const animation=mixer.clipAction(clip).reset().play();
        mixer.update(clip.duration*.52);
        scene.updateMatrixWorld(true);
        const moved=bones[bone].getWorldPosition(new Vector3());
        assert.ok(moved.distanceTo(rest)>.01,name+' must move '+bone);
        assert.ok(moved.length()<4,name+' remains in the actor coordinate envelope');
        animation.stop();
      }
    }
    assert.ok(counts[0]<12000,'standard tier triangle budget');
    assert.ok(counts[1]<7000&&counts[1]<counts[0]*.77,'mobile tier triangle budget and reduction');
  });
}

for(const role of ['survivor','killer']){
  test('PRISMITE '+role+' uses the approved skinned master with embedded animation',async()=>{
    const variant=roster.find(c=>c.id==='prismite').variants[role];
    const bytes=await readFile(new URL(variant.rig.master,assets));
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    const model=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    assert.ok(model.skins[0].joints.length);
    for(const name of ['root','hips','head','flashlight_mount']) assert.ok(model.nodes.some(n=>n.name===name),name);
    for(const name of ['idle','walk','repair','flashlight_hold']) assert.ok(model.animations.some(a=>a.name===name),name);
  });
}
