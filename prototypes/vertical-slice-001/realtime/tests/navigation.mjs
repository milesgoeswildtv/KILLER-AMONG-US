import { RULES } from '../shared/config.js';
import { blocked, distance, GENERATORS, GATES, point } from '../shared/world.js';

export function surveyWorld({power=[],closed=[],contracted=false,outcome=null}={}){
  return {rules:RULES, contracted, outcome, gates:Object.fromEntries(GATES.map(g=>[g.id,{state:closed.includes(g.id)?'closed':'open'}])),
    generators:Object.fromEntries(Object.keys(GENERATORS).map(id=>[id,{progress:power.includes(id)?RULES.repair:0}]))};
}

export function route(world,start,goal,reach=.43){
  if(start.floor!==goal.floor)return null;
  const scale=2;
  const key=(x,z)=>x+z*141;
  const origin={x:Math.round(start.x*scale),z:Math.round(start.z*scale)};
  const nodes=[origin], distances=new Map([[key(origin.x,origin.z),0]]),parents=new Map();
  const end=(x,z)=>distance(point(x/scale,z/scale),goal)<=reach;
  const estimate=(x,z)=>distance(point(x/scale,z/scale),goal);
  const dirs=[[1,0],[0,1],[-1,0],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  while(nodes.length){
    let best=0;
    for(let i=1;i<nodes.length;i++)if(nodes[i].score<nodes[best].score)best=i;
    const [n]=nodes.splice(best,1), base=key(n.x,n.z), cost=distances.get(base);
    if(end(n.x,n.z)){
      const points=[point(n.x/scale,n.z/scale,start.floor)];
      for(let prev=parents.get(base);prev;prev=parents.get(key(prev.x,prev.z)))points.push(point(prev.x/scale,prev.z/scale,start.floor));
      return {distance:cost,path:points.reverse()};
    }
    if(n.cost>cost)continue;
    const p=point(n.x/scale,n.z/scale,start.floor);
    for(const [dx,dz] of dirs){
      const x=n.x+dx,z=n.z+dz,id=key(x,z);
      if(x<0||x>130||z<0||z>122)continue;
      const next=cost+Math.hypot(dx,dz)/scale;
      if(next>=(distances.get(id)??Infinity))continue;
      const px=x/scale,pz=z/scale;
      if(blocked(world,p,px,p.z)||blocked(world,{...p,x:px},px,pz))continue;
      distances.set(id,next);parents.set(id,n);nodes.push({x,z,cost:next,score:next+estimate(x,z)});
    }
  }
  return null;
}
