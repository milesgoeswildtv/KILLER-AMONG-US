import { HQ_FOOTPRINT, blocked, distance, lineClear, point } from '../shared/world.js';

const scale=2;
const maxX=HQ_FOOTPRINT[0]*scale,maxZ=HQ_FOOTPRINT[1]*scale;
const key=(x,z)=>x+z*(maxX+1);
const directions=[[1,0],[0,1],[-1,0],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];

function clearStep(world,p,x,z){
  return !blocked(world,p,x,p.z)&&!blocked(world,{...p,x},x,z)&&
    !blocked(world,p,p.x,z)&&!blocked(world,{...p,z},x,z);
}

export function route(world,start,goal,reach=.43,{interaction=false}={}){
  if(start.floor!==goal.floor)return null;
  const nodes=[],distances=new Map(),parents=new Map();
  const estimate=(x,z)=>Math.max(0,Math.hypot(x/scale-goal.x,z/scale-goal.z)-reach);
  for(const x of new Set([Math.floor(start.x*scale),Math.ceil(start.x*scale)])){
    for(const z of new Set([Math.floor(start.z*scale),Math.ceil(start.z*scale)])){
      if(!clearStep(world,start,x/scale,z/scale))continue;
      const cost=distance(start,point(x/scale,z/scale));
      distances.set(key(x,z),cost);
      nodes.push({x,z,cost,score:cost+estimate(x,z)});
    }
  }
  while(nodes.length){
    let best=0;
    for(let i=1;i<nodes.length;i++)if(nodes[i].score<nodes[best].score)best=i;
    const [n]=nodes.splice(best,1), id=key(n.x,n.z);
    if(n.cost>distances.get(id))continue;
    const p=point(n.x/scale,n.z/scale,start.floor);
    if(distance(p,goal)<=reach&&(!interaction||lineClear(world,p,goal))){
      const path=[p];
      for(let prev=parents.get(id);prev;prev=parents.get(key(prev.x,prev.z))){
        path.push(point(prev.x/scale,prev.z/scale,start.floor));
      }
      return {distance:n.cost,path:path.reverse()};
    }
    for(const [dx,dz] of directions){
      const x=n.x+dx,z=n.z+dz,nextId=key(x,z);
      if(x<0||x>maxX||z<0||z>maxZ)continue;
      const cost=n.cost+Math.hypot(dx,dz)/scale;
      if(cost>=(distances.get(nextId)??Infinity)||!clearStep(world,p,x/scale,z/scale))continue;
      distances.set(nextId,cost);parents.set(nextId,n);nodes.push({x,z,cost,score:cost+estimate(x,z)});
    }
  }
  return null;
}
