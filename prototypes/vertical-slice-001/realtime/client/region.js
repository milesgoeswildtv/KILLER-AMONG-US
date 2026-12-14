import * as T from 'three';
import { ROOMS, roomAt } from '../shared/world.js';

const SIZE=7;
const matrix=new T.Matrix4(), translation=new T.Vector3(), rotation=new T.Quaternion(), scale=new T.Vector3();
const vertical=new T.Vector3(0,1,0);

function place([x,y,z,w,h,d,yaw]){
  return matrix.compose(translation.set(x,y,z),rotation.setFromAxisAngle(vertical,yaw),scale.set(w,h,d));
}

function hierarchy(regions){
  if(!regions.length)return null;
  const bounds=new T.Box3();
  for(const region of regions)bounds.union(region.bounds);
  if(regions.length<=4)return {bounds,regions};
  const axis=bounds.max.x-bounds.min.x>=bounds.max.z-bounds.min.z?'x':'z';
  regions.sort((a,b)=>(a.bounds.min[axis]+a.bounds.max[axis])-(b.bounds.min[axis]+b.bounds.max[axis]));
  const split=Math.ceil(regions.length/2);
  return {bounds,left:hierarchy(regions.slice(0,split)),right:hierarchy(regions.slice(split))};
}

export function buildRegions(worlds){
  const floors={L0:new Map(),B1:new Map()};
  const roots={};
  const roomById=new Map(ROOMS.map(room=>[room.id,room]));
  function chunk(floor,x,z){
    const cx=Math.floor(x/SIZE),cz=Math.floor(z/SIZE);
    const room=roomAt(floor,x,z);
    const id=`${room??'corridor'}:${cx}:${cz}`;
    const entries=floors[floor];
    if(!entries.has(id)){
      const group=new T.Group();
      group.name=`${floor} ${id}`;
      worlds[floor].add(group);
      entries.set(id,{group,room,floor,cx,cz,detail:[],finishes:[],walls:[],batches:new Map(),faces:new Map(),bounds:new T.Box3()});
    }
    return entries.get(id);
  }
  function piece(region,material,geometry,transform,{detail=false,shadow=true,casts=false}={}){
    let shapes=region.batches.get(material);
    if(!shapes){shapes=new Map();region.batches.set(material,shapes);}
    const key=`${geometry.id}:${detail}:${+shadow}:${+casts}`;
    let batch=shapes.get(key);
    if(!batch){batch={geometry,transforms:[],detail,shadow,casts};shapes.set(key,batch);}
    batch.transforms.push(transform);
    return batch.transforms.length-1;
  }
  function slab(region,material,rect){
    let faces=region.faces.get(material);
    if(!faces){faces={positions:[],normals:[],uv:[],indices:[]};region.faces.set(material,faces);}
    const {x1,z1,x2,z2}=rect;
    const vertex=faces.positions.length/3;
    faces.positions.push(x1,0,z1,x1,0,z2,x2,0,z2,x2,0,z1);
    for(const [x,z] of [[x1,z1],[x1,z2],[x2,z2],[x2,z1]]){
      faces.normals.push(0,1,0);faces.uv.push(x*.72,z*.72);
    }
    faces.indices.push(vertex,vertex+1,vertex+2,vertex,vertex+2,vertex+3);
  }
  function finish(){
    for(const entries of Object.values(floors))for(const region of entries.values()){
      for(const [material,faces] of region.faces){
        const geometry=new T.BufferGeometry();
        geometry.setAttribute('position',new T.Float32BufferAttribute(faces.positions,3));
        geometry.setAttribute('normal',new T.Float32BufferAttribute(faces.normals,3));
        geometry.setAttribute('uv',new T.Float32BufferAttribute(faces.uv,2));
        geometry.setIndex(faces.indices);
        const mesh=new T.Mesh(geometry,material);
        mesh.receiveShadow=true;region.group.add(mesh);
      }
      for(const [material,shapes] of region.batches)for(const batch of shapes.values()){
        const {geometry,transforms,shadow,detail,casts}=batch;
        if(transforms.length===1){
          const node=new T.Mesh(geometry,material);
          place(transforms[0]).decompose(node.position,node.quaternion,node.scale);
          node.receiveShadow=shadow;node.castShadow=casts;region.group.add(node);
          if(detail==='finish')region.finishes.push(node);
          else if(detail)region.detail.push(node);
          continue;
        }
        const instances=new T.InstancedMesh(geometry,material,transforms.length);
        transforms.forEach((transform,i)=>instances.setMatrixAt(i,place(transform)));
        instances.receiveShadow=shadow;
        instances.castShadow=casts;
        instances.computeBoundingBox();
        region.group.add(instances);
        if(detail==='finish')region.finishes.push(instances);
        else if(detail)region.detail.push(instances);
      }
      region.faces.clear();region.batches.clear();
      region.bounds.setFromObject(region.group);
      if(region.bounds.isEmpty()){
        region.bounds.min.set(region.cx*SIZE,0,region.cz*SIZE);
        region.bounds.max.set((region.cx+1)*SIZE,3,(region.cz+1)*SIZE);
      }
      region.bounds.expandByScalar(.25);
      region.group.visible=false;
    }
    for(const [floor,entries] of Object.entries(floors))roots[floor]=hierarchy([...entries.values()]);
  }
  const cameraMatrix=new T.Matrix4(),frustum=new T.Frustum(),distanceToDoor=new T.Vector2();
  let active=[], previous=[],epoch=0,initialized=false;
  function gather(node){
    if(!node||!frustum.intersectsBox(node.bounds))return;
    if(node.regions){
      for(const region of node.regions){
        if(!frustum.intersectsBox(region.bounds))continue;
        region.epoch=epoch;
        region.group.visible=true;
        if(!region.group.parent)worlds[region.floor].add(region.group);
        active.push(region);
      }
    }else{
      gather(node.left);
      gather(node.right);
    }
  }
  function select(floor,camera,x,z,detail,surfaces='medium'){
    if(!initialized){
      for(const entries of Object.values(floors))for(const region of entries.values())region.group.removeFromParent();
      initialized=true;
    }
    cameraMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(cameraMatrix,camera.coordinateSystem);
    worlds.L0.visible=floor==='L0';worlds.B1.visible=floor==='B1';
    const scratch=previous;previous=active;active=scratch;
    active.length=0;
    epoch++;
    gather(roots[floor]);
    for(const region of previous){
      if(region.epoch===epoch)continue;
      region.group.visible=false;
      region.group.removeFromParent();
    }
    // Keep doorway neighborhoods ready for animated props and wall transitions. The raised
    // camera may see across room boundaries, so doorway distance never suppresses static surfaces.
    const location=roomAt(floor,x,z);
    for(const region of active){
      const entries=roomById.get(region.room)?.entries;
      const nearPortal=entries?.some(([px,pz])=>distanceToDoor.set(px-x,pz-z).lengthSq()<=54);
      const east=Math.max(region.bounds.min.x-x,0,x-region.bounds.max.x);
      const south=Math.max(region.bounds.min.z-z,0,z-region.bounds.max.z);
      const showDetail=detail!=='reduced'||region.room!==null&&region.room===location||nearPortal||east*east+south*south<=56;
      if(region.showDetail!==showDetail){
        region.showDetail=showDetail;
        for(const item of region.detail)item.visible=showDetail;
      }
      const showFinishes=showDetail&&surfaces!=='low';
      if(region.showFinishes!==showFinishes){
        region.showFinishes=showFinishes;
        for(const item of region.finishes)item.visible=showFinishes;
      }
    }
    return active;
  }
  return {chunk,piece,slab,finish,select,floors,frustum};
}

export function wallInstances(group,shape,material,walls,key){
  if(!walls.length)return;
  const node=new T.InstancedMesh(shape,material,walls.length);
  node.instanceMatrix.setUsage(T.DynamicDrawUsage);
  walls.forEach((wall,i)=>{
    const transform=place(wall[key]);
    node.setMatrixAt(i,transform);
    wall[key+'Matrix']=transform.clone();
  });
  node.computeBoundingBox();node.computeBoundingSphere();
  group.add(node);return node;
}
