import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { asset } from '../../src/assets.js';

const propNames={roulette:'Roulette','gaming table':'Blackjack','poker table':'Poker'};
const pieceNames=[...Object.values(propNames),'GalleryPortal','ServiceDressing'];

export async function casinoStudio(sectorLight) {
  const gltf=await new GLTFLoader().loadAsync(asset('graphics4/casino-studio.glb')).catch(()=>null);
  if(!gltf)return null;
  const templates=new Map(pieceNames.map(name=>[name,gltf.scene.getObjectByName(name)]));
  if(pieceNames.some(name=>!templates.get(name)))return null;
  const materials=new Set();
  gltf.scene.traverse(node=>{
    if(!node.isMesh)return;
    node.castShadow=true;node.receiveShadow=true;
    for(const mat of Array.isArray(node.material)?node.material:[node.material]){
      if(materials.has(mat))continue;
      materials.add(mat);sectorLight.material(mat);
    }
  });
  function place(name,parent,x=0,z=0){
    const node=templates.get(name).clone();
    node.position.set(x,0,z);
    parent.add(node);
  }
  return {
    furniture(prop,parent){place(propNames[prop.type],parent,prop.x,prop.z);},
    portal(parent){place('GalleryPortal',parent);},
    generator(parent){place('ServiceDressing',parent);},
  };
}
