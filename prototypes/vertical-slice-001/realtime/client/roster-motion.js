import {AnimationClip,Euler,Quaternion,QuaternionKeyframeTrack,Vector3} from 'three';

const attacks={
  occultist:'ritualThrust',queenpin:'bladeSweep',hellbunny:'pawStrike',raven:'batonSwing',
  wildcard:'knuckleStrike',opportunist:'clockStrike',remnant:'launcherShot',toxicologist:'dartShot',
  delinquent:'batSwing',ghost:'cardThrow',firestarter:'flameSweep',disruptor:'toolStrike',
};
// Local joint rotations at preparation, contact and follow-through. The server determines contact time.
const poses={
  ritualThrust:{chest:[0,-.12,.18,.1],upper_arm_R:[-.42,-.26,-1.36,-.50],forearm_R:[-.4,-1.15,-.12,-.52]},
  bladeSweep:{chest:[0,-.27,.32,.14],upper_arm_R:[-.32,-.68,-1.30,-.65],forearm_R:[-.47,-.9,-.32,-.48],upper_arm_L:[-.18,-.58,-.96,-.38]},
  pawStrike:{chest:[0,-.19,.19,.20],upper_arm_R:[-.65,-1.08,-1.38,-.65],forearm_R:[-.5,-1.18,-.3,-.61],upper_arm_L:[-.45,-.85,-.66,-.39]},
  batonSwing:{chest:[0,-.24,.39,.22],upper_arm_R:[-.37,-1.57,-1.34,-.56],forearm_R:[-.61,-1.24,-.42,-.65]},
  knuckleStrike:{chest:[0,-.16,.30,.15],upper_arm_R:[-.45,-.20,-1.37,-.52],forearm_R:[-.7,-1.25,-.13,-.59],upper_arm_L:[-.35,-.57,-.43,-.32]},
  clockStrike:{chest:[0,-.04,.14,.08],upper_arm_R:[-.31,-.51,-.98,-.38],forearm_R:[-.43,-1.41,-.26,-.35]},
  launcherShot:{chest:[0,-.08,.17,.09],upper_arm_R:[-.50,-1.18,-1.10,-.71],forearm_R:[-.68,-.54,-.66,-.79],upper_arm_L:[-.32,-.87,-.92,-.44]},
  dartShot:{chest:[0,-.16,.16,.1],upper_arm_R:[-.53,-1.36,-1.23,-.51],forearm_R:[-.55,-1.36,-.24,-.55]},
  batSwing:{chest:[0,-.30,.45,.19],upper_arm_R:[-.33,-1.78,-1.43,-.61],forearm_R:[-.64,-1.32,-.19,-.48],upper_arm_L:[-.32,-.88,-1.11,-.63]},
  cardThrow:{chest:[0,-.23,.28,.13],upper_arm_R:[-.42,-.82,-1.50,-.46],forearm_R:[-.53,-1.41,-.14,-.42],hand_R:[-.10,-.39,.45,.10]},
  flameSweep:{chest:[0,-.14,.31,.13],upper_arm_R:[-.41,-.75,-1.24,-.65],forearm_R:[-.61,-.92,-.42,-.57],hand_R:[0,-.19,.25,.10]},
  toolStrike:{chest:[0,-.19,.24,.13],upper_arm_R:[-.37,-1.41,-1.43,-.64],forearm_R:[-.53,-.98,-.26,-.43]},
  crouch:{chest:[.48,.52,.48,.48],thigh_R:[-.52,-.57,-.52,-.52],thigh_L:[-.52,-.57,-.52,-.52],
    shin_R:[.84,.86,.84,.84],shin_L:[.84,.86,.84,.84]},
  leap:{chest:[.22,.46,-.14,.30],thigh_R:[-.47,-.79,-.28,-.53],thigh_L:[-.51,-.83,-.24,-.53],
    shin_R:[.82,.94,.28,.71],shin_L:[.82,.91,.33,.71],upper_arm_R:[-.44,-.78,-.96,-.41],upper_arm_L:[-.44,-.78,-.96,-.41]},
  carry:{chest:[.16,.20,.16,.16],upper_arm_R:[-.62,-.67,-.62,-.62],upper_arm_L:[-.71,-.75,-.71,-.71],
    forearm_R:[-.86,-.88,-.86,-.86],forearm_L:[-.76,-.79,-.76,-.76]},
  carried:{chest:[.60,.67,.60,.60],head:[.28,.30,.28,.28],thigh_R:[-.49,-.53,-.49,-.49],thigh_L:[-.49,-.53,-.49,-.49],
    shin_R:[.65,.68,.65,.65],shin_L:[.65,.68,.65,.65]},
  aim_throw:{chest:[.02,-.09,.20,.08],upper_arm_R:[-.32,-.91,-1.35,-.51],forearm_R:[-.46,-1.36,-.22,-.44]},
  mix_throw:{chest:[.12,.19,.28,.10],upper_arm_R:[-.54,-.69,-1.33,-.42],upper_arm_L:[-.56,-.68,-.58,-.28],
    forearm_R:[-.66,-1.23,-.16,-.41],forearm_L:[-.84,-.89,-.76,-.37]},
};

const survivorGestures={
  queenpin:{left:-.22,right:.24,elbow:-.10},
  hellbunny:{left:-.25,right:.20,elbow:-.15},
};

function refineSurvivorStance(scene,clips,style){
  scene.updateMatrixWorld(true);
  const roll=new Vector3(0,0,1),bend=new Vector3(1,0,0);
  const delta=new Quaternion(),rotation=new Quaternion();
  for(const name of ['idle','walk','flashlight_hold','flashlight_walk']){
    const base=clips.get(name);
    if(!base)continue;
    const moving=name.endsWith('walk');
    const flash=name.startsWith('flashlight');
    const copy=base.clone();
    const posture=[['upper_arm_L',roll,style.left],['upper_arm_R',roll,flash?.10:style.right],
      ['forearm_L',bend,style.elbow],['forearm_R',bend,flash?-.07:style.elbow]];
    for(const [joint,axis,angle] of posture){
      const bone=scene.getObjectByName(joint),track=copy.tracks.find(t=>t.name===joint+'.quaternion');
      if(!bone||!track)continue;
      const localAxis=axis.clone().applyQuaternion(bone.getWorldQuaternion(rotation).invert());
      delta.setFromAxisAngle(localAxis,angle*(moving?.77:1));
      for(let offset=0;offset<track.values.length;offset+=4){
        rotation.fromArray(track.values,offset).multiply(delta).normalize().toArray(track.values,offset);
      }
    }
    clips.set(name,copy);
  }
}

export function rosterClips(scene, shared, character, role){
  const clips=new Map(shared);
  const style=role==='survivor'&&survivorGestures[character];
  if(style)refineSurvivorStance(scene,clips,style);
  const angles=new Euler();
  for(const [name,bones] of Object.entries(poses)){
    const tracks=[];
    for(const [joint,keys] of Object.entries(bones)){
      const node=scene.getObjectByName(joint);
      if(!node)continue;
      const values=keys.flatMap((pitch,i)=>{
        const yaw=joint==='chest'&&name in attackNames?pitch*.8:0;
        return node.quaternion.clone().multiply(new Quaternion().setFromEuler(angles.set(joint==='chest'?pitch*.45:pitch,yaw,0))).toArray();
      });
      tracks.push(new QuaternionKeyframeTrack(joint+'.quaternion',[0,.32,.68,1],values));
    }
    clips.set(name,new AnimationClip(name,1,tracks));
  }
  return clips;
}
const attackNames=Object.fromEntries(Object.values(attacks).map(name=>[name,true]));
export const strikeMotion=(character,provided)=>provided&&provided!=='strike'?provided:attacks[character]??'strike';
