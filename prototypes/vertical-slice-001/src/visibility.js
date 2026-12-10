import { floorGate, gateIsOpen } from './layout.js';
import { lineClear, segmentHits } from './simulation.js';

export function unobstructed(observer,x,z,walls){
  return lineClear(observer.x,observer.z,x,z,walls,gateIsOpen(observer),floorGate(observer));
}

export function canSee(observer,subject,walls){
  if(observer.floor!==subject.floor)return false;
  const x=subject.x-observer.x,z=subject.z-observer.z;
  const distance=Math.hypot(x,z);
  const awareness=observer.lighting===3?2.15:observer.floor==='underbelly'?4.4:6.6;
  if(distance>awareness){
    const facing=observer.aim??observer.facing;
    if(!observer.flashlight||distance>8||x*Math.sin(facing)+z*Math.cos(facing)<.89*distance)return false;
  }
  return unobstructed(observer,subject.x,subject.z,walls);
}

export function audible(observer,source,walls){
  if(source.floor!==observer.floor)return 0;
  const distance=Math.hypot(observer.x-source.x,observer.z-source.z);
  if(distance>11)return 0;
  return Math.max(0,1-distance/11)*(unobstructed(observer,source.x,source.z,walls)?1:.12);
}

export function rayDistance(x,z,dx,dz,walls,limit){
  let distance=limit;
  for(const wall of walls){
    if(!segmentHits(x,z,x+dx*distance,z+dz*distance,wall))continue;
    const ax=(wall.minX-x)/(dx||.000001),bx=(wall.maxX-x)/(dx||.000001);
    const az=(wall.minZ-z)/(dz||.000001),bz=(wall.maxZ-z)/(dz||.000001);
    distance=Math.max(0,Math.min(distance,Math.max(Math.min(ax,bx),Math.min(az,bz))));
  }
  return distance;
}

// Call on the authority before serializing entities. Raw positions stay on the authority.
export function projectFrame(observer,subjects,walls){
  const visible=[], beamPatches=[];
  for(const subject of subjects){
    if(observer.floor!==subject.floor)continue;
    if(canSee(observer,subject,walls)){
      const {id,x,z,facing,flashlight}=subject;
      visible.push({id,x,z,facing,flashlight});
    }else if(subject.flashlight){
      const yaw=subject.aim??subject.facing;
      const dx=Math.sin(yaw),dz=Math.cos(yaw);
      const barriers=gateIsOpen(subject)?walls:[...walls,floorGate(subject)];
      const distance=rayDistance(subject.x,subject.z,dx,dz,barriers,7.5);
      if(distance<2)continue;
      const x=subject.x+dx*(distance-.18),z=subject.z+dz*(distance-.18);
      // Coarsen the lit patch and omit holder identity, origin and ray direction.
      const patch={x:Math.round(x*2)/2,z:Math.round(z*2)/2,floor:subject.floor};
      if(canSee(observer,patch,walls))beamPatches.push({x:patch.x,z:patch.z});
    }
  }
  return {visible,beamPatches};
}
