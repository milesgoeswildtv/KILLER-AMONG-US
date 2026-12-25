import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { PROPS, ROOMS } from '../shared/world.js';
import { asset } from '../../src/assets.js';

const vault=ROOMS.find(room=>room.id==='vault').rect;
const table=PROPS.find(prop=>prop.room==='vault'&&prop.type==='security table');
const fixtures=[
  {x:6.98,z:5.31,r:2.75,level:.78},
  {x:9.73,z:5.31,r:2.55,level:.86},
  {x:13.10,z:5.31,r:3.20,level:1.05},
  {x:16.78,z:8.18,r:2.61,level:.84},
  {x:5.23,z:8.13,r:2.50,level:.68},
  {x:16.76,z:11,r:2.32,level:.67},
  {x:9,z:14.74,r:2.50,level:.85},
  {x:table.x-.50,z:table.z-.17,r:2.38,level:.99},
];

function bakeLights(){
  const width=96,height=80,bytes=new Uint8Array(width*height*4);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=vault.x1+(i+.5)/width*(vault.x2-vault.x1),z=vault.z1+(j+.5)/height*(vault.z2-vault.z1);
    let irradiance=0,reflection=0,lightX=0,lightZ=0;
    for(const light of fixtures){
      const dx=x-light.x,dz=z-light.z;
      const weight=light.level*Math.exp(-2.3*(dx*dx+dz*dz)/(light.r*light.r));
      irradiance+=weight;
      lightX-=weight*dx/light.r;
      lightZ-=weight*dz/light.r;
      const streakZ=dz-.34;
      reflection+=light.level*Math.exp(-8.3*dx*dx-1.55*streakZ*streakZ);
    }
    const offset=(j*width+i)*4;
    bytes[offset]=Math.min(255,Math.round(irradiance*239));
    bytes[offset+1]=Math.min(255,Math.round(reflection*231));
    const normalizer=Math.max(irradiance,.01);
    bytes[offset+2]=Math.round(T.MathUtils.clamp(.5+.5*lightX/normalizer,0,1)*255);
    bytes[offset+3]=Math.round(T.MathUtils.clamp(.5+.5*lightZ/normalizer,0,1)*255);
  }
  const texture=new T.DataTexture(bytes,width,height);
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

const box=new T.BoxGeometry(1,1,1);
const rounded=new RoundedBoxGeometry(1,1,1,1,.065);
const bevel=mergeVertices(rounded,1e-6);
rounded.dispose();
const pipe=new T.CylinderGeometry(.5,.5,1,16);
const disk=new T.CylinderGeometry(.5,.5,1,44).rotateX(Math.PI*.5);
const head=new T.CylinderGeometry(.5,.5,1,6).rotateX(Math.PI*.5);
const ring=new T.TorusGeometry(.5,.015,8,48);
const valve=new T.TorusGeometry(.5,.035,8,28);
const shade=new T.SphereGeometry(.5,20,8,0,Math.PI*2,0,Math.PI*.54);
const ground=new T.PlaneGeometry(1,1).rotateX(-Math.PI*.5);
const stamp=new T.PlaneGeometry(1,1);
const item=new T.Object3D();

// Merge by material per furniture, wall or doorway assembly. The containing region keeps
// its existing frustum bounds and the wall assembly follows the canonical cutaway.
function kit(group){
  const batches=new Map();
  function part(material,shape,x,y,z,w,h,d,{rz=0,rx=0,ry=0}={}){
    item.position.set(x,y,z);
    item.rotation.set(rx,ry,rz);
    item.scale.set(w,h,d);
    item.updateMatrix();
    const geometry=shape.clone().applyMatrix4(item.matrix);
    const batch=material.userData.batchMaterial??material;
    if(batch!==material){
      const count=geometry.getAttribute('position').count;
      const color=new Float32Array(count*3), finish=new Float32Array(count*2);
      const {r,g,b}=material.color;
      for(let i=0;i<count;i++){
        const shade=i*3, surface=i*2;
        color[shade]=r;color[shade+1]=g;color[shade+2]=b;
        finish[surface]=material.roughness;finish[surface+1]=material.metalness;
      }
      geometry.setAttribute('color',new T.BufferAttribute(color,3));
      geometry.setAttribute('vaultFinish',new T.BufferAttribute(finish,2));
    }
    if(!batches.has(batch))batches.set(batch,[]);
    batches.get(batch).push(geometry);
  }
  const block=(material,x,y,z,w,h,d,angle)=>part(material,box,x,y,z,w,h,d,angle);
  function finish(casts=false){
    for(const [material,shapes] of batches){
      const geometry=shapes.length===1?shapes[0]:mergeGeometries(shapes);
      if(shapes.length>1)for(const shape of shapes)shape.dispose();
      const mesh=new T.Mesh(geometry,material);
      mesh.receiveShadow=!!material.isMeshStandardMaterial;
      mesh.castShadow=casts&&mesh.receiveShadow&&!material.transparent;
      group.add(mesh);
    }
  }
  return {part,block,finish};
}

function labels(){
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=256;
  const context=canvas.getContext('2d');
  context.fillStyle='#28241d';context.fillRect(0,0,512,256);
  context.strokeStyle='#9b7445';context.lineWidth=4;context.strokeRect(8,8,496,240);
  context.textAlign='center';
  context.fillStyle='#c5ab79';context.font='45px Georgia';
  context.fillText('FULL TILT',256,84);
  context.fillStyle='#e9d0a1';context.font='bold 53px sans-serif';
  context.fillText('DEPOSITARY',256,154);
  context.fillStyle='#bd9d68';context.font='19px monospace';
  context.fillText('PRIVATE CUSTODY / VAULT',256,208);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

export async function vaultStudio({loader,sectorLight,occlusion,hq}){
  const doorAsset=new GLTFLoader().loadAsync(asset('vault/depositary-door.glb')).catch(()=>null);
  const bake=bakeLights();
  const texture=(name,srgb=false)=>{
    const map=loader.load(asset('vault/'+name+'.webp'));
    map.wrapS=map.wrapT=T.RepeatWrapping;
    if(srgb)map.colorSpace=T.SRGBColorSpace;
    return map;
  };
  const stone=texture('limestone',true),stoneNormal=texture('limestone-normal');
  const marble=texture('counter-marble',true),marbleNormal=texture('counter-marble-normal');
  const steel=texture('gunmetal',true),steelNormal=texture('gunmetal-normal');
  const finishes=[];
  function standard(color,roughness,metalness,map,normalMap,{floor=false,baked=1.55,vertexColors=false,roughnessMap=null}={}){
    const paint=new T.MeshStandardMaterial({color,roughness,metalness,map:map??null,normalMap:normalMap??null,roughnessMap,vertexColors,normalScale:new T.Vector2(.46,.46)});
    sectorLight.material(paint,{bake,baked,vaultBake:true,beam:true,floor,finishAttributes:vertexColors});
    finishes.push({paint,roughness,normalMap,roughnessMap});
    return paint;
  }
  const paint={
    floor:standard(0xd7d2c8,.57,.06,stone,stoneNormal,{floor:true,baked:2.72,roughnessMap:texture('limestone-rough')}),
    marble:standard(0xe5dccb,.49,.07,marble,marbleNormal,{baked:2.69,roughnessMap:texture('counter-marble-rough')}),
    wall:standard(0xa4a6a0,.72,.06,steel,steelNormal),
    iron:standard(0x91877c,.61,.23,steel,steelNormal),
    cabinet:standard(0xb7a18b,.57,.35,steel,steelNormal),
    face:standard(0xa89988,.45,.58,steel,steelNormal),
    steel:standard(0x817c72,.39,.51,steel,steelNormal,{baked:2.12}),
    brass:standard(0x6f5334,.43,.52),
    highlight:standard(0xa48455,.32,.57),
    copper:standard(0x733d2a,.52,.38),
    rubber:standard(0x272625,.97,.01),
    liner:standard(0x4a3830,.82,.03),
    enamel:standard(0x555044,.64,.16),
    black:standard(0x181818,.82,0),
    parchment:standard(0x908070,.89,0),
    safety:standard(0x9c762e,.72,.06),
    plaque:standard(0xe0c5a4,.71,.06,labels(),null,{baked:2.2}),
  };
  const metalBatch=standard(0xffffff,1,1,steel,steelNormal,{baked:1.57,vertexColors:true});
  const solidBatch=standard(0xffffff,1,1,null,null,{baked:.83,vertexColors:true});
  const streamed=new Set([paint.floor,paint.marble,paint.wall,metalBatch]);
  hq.adopt(paint.floor,'stone');
  hq.adopt(paint.marble,'marble','surface');
  hq.adopt(paint.wall,'steel');
  hq.adopt(metalBatch,'steel','surface');
  for(const key of ['iron','cabinet','face','steel'])paint[key].userData.batchMaterial=metalBatch;
  for(const key of ['brass','highlight','copper','rubber','liner','enamel','black','parchment','safety'])
    paint[key].userData.batchMaterial=solidBatch;
  const heroDoor=await doorAsset;
  const doorPaints=new Map([
    ['DoorPatina',standard(0x909289,.49,.68,steel,steelNormal,{baked:1.52})],
    ['DoorSteel',standard(0x9f9f93,.29,.75,steel,steelNormal,{baked:1.70})],
    ['DoorBronze',standard(0x684c32,.44,.69,steel,steelNormal,{baked:1.86})],
    ['DoorTrim',standard(0xb09268,.31,.72,steel,steelNormal,{baked:1.82})],
    ['DoorSeal',paint.rubber],
  ]);
  if(heroDoor)heroDoor.scene.traverse(node=>{
    if(!node.isMesh)return;
    node.material=doorPaints.get(node.material.name)??paint.iron;
    node.receiveShadow=true;
  });
  const fixture=new T.MeshBasicMaterial({color:0xffc074});
  // The appraisal lamp has a small pool inside the Vault, clear of both portals.
  // Low already represents it in the baked field. The dynamic pool is cosmetic.
  const deskLamp=new T.PointLight(0xffc090,7,2.42,2);
  deskLamp.position.set(-.50,1.305,-.17);
  deskLamp.visible=false;
  let dynamicDeskLamp=false;
  const display=new T.MeshBasicMaterial({color:0xa4bd7d});
  const offline=standard(0x5b4230,.71,.10);
  sectorLight.material(fixture,{switched:true});
  sectorLight.material(display,{switched:true});
  const contact=new T.MeshBasicMaterial({color:0x000000,map:occlusion,transparent:true,opacity:.57,depthWrite:false});

  function sconce(model,x,y,z){
    const {block,part}=model;
    part(paint.iron,bevel,x,y,z,.26,.51,.13);
    part(paint.brass,pipe,x,y,z+.14,.16,.42,.16);
    part(fixture,pipe,x,y,z+.15,.114,.315,.114);
    for(const dy of [-.18,.18])part(paint.highlight,pipe,x,y+dy,z+.15,.184,.042,.184);
    for(const dx of [-.058,.058])block(paint.iron,x+dx,y,z+.215,.018,.34,.025);
    block(paint.iron,x,y,z+.222,.018,.35,.019);
  }

  function deposit(model,x,y,z,columns,rows,w,h){
    const {block}=model;
    block(paint.iron,x,y,z,w+.08,h+.09,.082);
    const dx=w/columns,dy=h/rows;
    for(let col=0;col<columns;col++)for(let row=0;row<rows;row++){
      const a=x+(col-(columns-1)/2)*dx,b=y+(row-(rows-1)/2)*dy;
      block(paint.cabinet,a,b,z+.055,dx-.013,dy-.015,.032);
      block(paint.brass,a-.056,b+.015,z+.077,.079,.013,.018);
      block(paint.black,a+.055,b,z+.074,.021,.021,.012);
      if(row%2===0)block(paint.highlight,a+.055,b+.012,z+.081,.016,.009,.012);
    }
    block(paint.brass,x,y+h*.5+.022,z+.07,w+.035,.029,.055);
    block(paint.brass,x,y-h*.5-.022,z+.07,w+.035,.029,.055);
  }

  function bankDoor(model,x){
    const {part,block}=model,y=1.39;
    part(paint.black,disk,x,y,.011,2.55,2.55,.07);
    part(paint.iron,disk,x,y,.047,2.46,2.46,.068);
    part(paint.brass,ring,x,y,.088,2.39,2.39,1.65);
    part(paint.face,disk,x,y,.093,2.23,2.23,.047);
    part(paint.steel,ring,x,y,.122,2.09,2.09,1.6);
    part(paint.brass,ring,x,y,.14,1.98,1.98,1.3);
    for(let i=0;i<20;i++){
      const a=Math.PI*2*i/20;
      part(paint.highlight,head,x+1.169*Math.cos(a),y+1.169*Math.sin(a),.112,.063,.063,.041,{rz:a});
    }
    for(let i=0;i<8;i++){
      const a=Math.PI*i/4,dx=Math.cos(a),dy=Math.sin(a);
      block(paint.steel,x+dx*.60,y+dy*.60,.155,.72,.075,.07,{rz:a});
      block(paint.highlight,x+dx*.96,y+dy*.96,.171,.135,.113,.067,{rz:a});
      block(paint.brass,x+dx*.205,y+dy*.205,.217,.38,.032,.056,{rz:a});
    }
    part(paint.highlight,disk,x,y,.224,.26,.26,.12);
    part(paint.iron,disk,x,y,.282,.15,.15,.047);
    part(paint.brass,valve,x,y,.236,.63,.63,.95);
    for(const dy of [-.63,.63]){
      block(paint.iron,x+1.235,y+dy,.07,.23,.34,.136);
      part(paint.steel,pipe,x+1.211,y+dy,.143,.133,.38,.127);
      part(paint.highlight,pipe,x+1.211,y+dy+.19,.143,.158,.045,.151);
    }
  }

  function containsWall(wall){
    const {axis,at,from,to}=wall;
    if(axis==='x')return (at===vault.z1||at===vault.z2)&&from>=vault.x1&&to<=vault.x2;
    return (at===vault.x1||at===vault.x2)&&from>=vault.z1&&to<=vault.z2;
  }

  function wall(wallSpec,parent){
    const {axis,at,from,to}=wallSpec,span=to-from,mid=(from+to)/2;
    const north=axis==='x'&&at===vault.z1;
    const sign=north||axis==='z'&&at===vault.x1?1:-1;
    const group=new T.Group();
    group.position.set(axis==='x'?mid:at+sign*.101,0,axis==='x'?at+sign*.101:mid);
    group.rotation.y=axis==='x'?(sign===1?0:Math.PI):sign*Math.PI/2;
    parent.add(group);
    const model=kit(group),{block,part}=model;
    block(paint.iron,0,.38,-.009,span-.015,.71,.07);
    block(paint.brass,0,.73,.018,span-.02,.031,.048);
    block(paint.steel,0,.085,.016,span-.02,.09,.051);
    block(paint.iron,0,2.79,.015,span-.018,.225,.105);
    block(paint.brass,0,2.655,.04,span-.022,.026,.041);
    for(const edge of [-1,1]){
      const x=edge*(span*.5-.08);
      block(paint.iron,x,1.46,.020,.131,2.91,.09);
      block(paint.brass,x-edge*.036,1.50,.067,.021,2.52,.025);
    }
    if(north&&from===vault.x1){
      deposit(model,-.86,1.36,.013,7,6,3.64,2.02);
      sconce(model,1.75,2.16,.012);
      sconce(model,-1.0,2.52,.016);
      for(const x of [-1.18,.14]){
        block(paint.iron,x,2.43,.040,1.15,.09,.15);
        block(fixture,x,2.415,.124,1.07,.026,.029);
      }
    }else if(north&&span>3){
      if(heroDoor){
        heroDoor.scene.position.set(-.40,1.39,0);
        group.add(heroDoor.scene);
      }else bankDoor(model,-.40);
      part(paint.plaque,stamp,1.45,1.92,.040,1.02,.50,1);
      sconce(model,1.90,2.19,.018);
      block(paint.iron,-1.65,2.56,.073,1.39,.10,.16);
      block(fixture,-1.65,2.55,.157,1.27,.027,.024);
      for(const x of [1.30,1.46]){
        part(paint.copper,pipe,x,1.33,.12,.049,1.84,.05);
        part(paint.copper,pipe,x+.20,.43,.12,.051,.42,.051,{rz:Math.PI*.5});
        part(paint.brass,pipe,x,.93,.12,.079,.059,.081);
      }
    }else if(span>2.55){
      const bays=Math.floor(span/1.20),width=span/bays;
      for(let i=0;i<bays;i++){
        const x=(i-(bays-1)/2)*width;
        block(paint.cabinet,x,1.56,.016,width-.10,1.51,.045);
        block(paint.iron,x,1.56,.042,width-.16,1.43,.027);
        for(const edge of [-1,1]){
          block(paint.brass,x+edge*(width*.5-.063),1.55,.04,.015,1.51,.013);
          block(paint.brass,x,1.55+edge*.745,.043,width-.11,.013,.018);
        }
      }
      if(span>4){
        sconce(model,-.35,1.95,.02);
        for(const y of [.27,.39]){
          part(paint.copper,pipe,0,y,.073,.045,span-.35,.051,{rz:Math.PI*.5});
          for(const x of [-span*.31,span*.28])part(paint.brass,pipe,x,y,.073,.066,.049,.069,{rz:Math.PI*.5});
        }
      }
    }
    model.finish();
    return group;
  }

  function portal(group){
    const model=kit(group),{block,part}=model;
    for(const side of [-1,1]){
      for(const x of [1.026,1.091]){
        block(paint.iron,side*x,1.43,0,.13,2.86,.255);
        block(paint.brass,side*(x+.035),1.43,0,.025,2.74,.31);
      }
      block(paint.cabinet,side*1.057,.18,0,.19,.28,.30);
      for(const face of [-1,1]){
        for(const y of [.40,2.03])block(paint.highlight,side*1.053,y,face*.153,.06,.20,.059);
      }
    }
    block(paint.iron,0,2.85,0,2.26,.16,.30);
    block(paint.brass,0,2.92,0,2.26,.032,.322);
    for(const face of [-1,1]){
      block(paint.iron,0,2.66,face*.165,.75,.095,.067);
      block(fixture,0,2.651,face*.206,.57,.021,.026);
      block(paint.cabinet,1.23,1.30,face*.025,.22,.36,.122);
      block(paint.rubber,1.23,1.355,face*.095,.156,.17,.043);
      block(fixture,1.23,1.402,face*.123,.105,.023,.021);
      for(const x of [1.188,1.23,1.272])for(const y of [1.294,1.325,1.356])
        block(paint.brass,x,y,face*.123,.023,.014,.015);
    }
    block(paint.steel,0,.009,0,1.87,.018,.70);
    for(let i=-9;i<=9;i++)part(paint.black,box,i*.087,.021,0,.038,.006,.58);
    model.finish();
  }

  function panel(group){
    const model=kit(group),{block}=model;
    block(paint.iron,0,1.17,0,1.89,2.34,.18);
    for(const side of [-1,1]){
      block(paint.face,0,1.22,side*.101,1.68,1.89,.027);
      for(const y of [.29,1.98])block(paint.steel,0,y,side*.13,1.64,.052,.045);
      block(paint.brass,.71,1.15,side*.136,.07,.38,.057);
    }
    model.finish(true);
  }

  function shadow(model,w,d){
    model.part(contact,ground,0,.012,0,w,1,d);
  }

  function lamp(model,x,y,z){
    const {part}=model;
    part(paint.brass,pipe,x,y+.02,z,.24,.04,.24);
    part(paint.highlight,pipe,x,y+.178,z,.039,.32,.04);
    part(paint.brass,shade,x,y+.31,z,.352,.185,.352);
    part(paint.highlight,pipe,x,y+.302,z,.348,.018,.349);
    part(fixture,pipe,x,y+.303,z,.275,.013,.275);
    part(paint.brass,pipe,x,y+.423,z,.063,.049,.062);
  }

  function caseDetails(model,x,y,z,w,h,d){
    const {part,block}=model;
    part(paint.cabinet,bevel,x,y,z,w,h,d);
    for(const s of [-1,1]){
      block(paint.steel,x+s*(w*.5-.04),y,z,w*.08,h+.015,d+.012);
      block(paint.highlight,x+s*w*.27,y+.043,z+d*.5,.056,.075,.028);
    }
    block(paint.rubber,x,y,z+d*.5,.167,.04,.032);
  }

  function update(state,floor,x,z){
    deskLamp.visible=dynamicDeskLamp&&floor==='L0'&&state?.quadrants?.NW===true
      && Math.hypot(x-table.x,z-table.z)<6&&deskLamp.parent?.parent?.visible===true;
    return Number(deskLamp.visible);
  }

  function furniture(p,parent){
    const group=new T.Group();
    group.position.set(p.x,0,p.z);parent.add(group);
    const model=kit(group),{part,block}=model;
    const {w,h,d}=p;
    shadow(model,w+.36,d+.35);
    if(p.type==='safe bank'){
      part(paint.iron,bevel,0,h*.5,0,w,h,d);
      for(const side of [-1,1]){
        const front=new T.Group();
        front.position.z=side*d*.5;
        front.rotation.y=side===1?0:Math.PI;
        group.add(front);
        const drawers=kit(front);
        deposit(drawers,0,h*.51,-.086,4,5,w-.14,h-.18);
        drawers.finish();
      }
      block(paint.brass,0,h-.035,0,w,.031,d);
      block(paint.steel,0,.081,0,w,.114,d);
    }else if(p.type==='security table'){
      part(paint.rubber,bevel,0,.091,0,w-.03,.15,d-.04);
      part(paint.iron,bevel,0,.47,0,w-.055,.80,d-.06);
      part(paint.brass,bevel,0,.902,0,w,.047,d);
      part(paint.marble,bevel,0,.967,0,w,.097,d);
      for(const side of [-1,1])for(const x of [-.65,-.22,.22,.65]){
        block(paint.cabinet,x,.55,side*(d*.5-.039),.39,.57,.062);
        block(paint.brass,x,.673,side*(d*.5-.006),.115,.029,.043);
      }
      lamp(model,-.50,1.018,-.17);
      group.add(deskLamp);
      // Flush brass inlay and small inset edges sit inside the existing slab.
      for(const side of [-1,1]){
        block(paint.brass,0,1.017,side*(d*.5-.063),w-.12,.005,.011);
        block(paint.brass,side*(w*.5-.061),1.017,0,.011,.005,d-.12);
        block(paint.iron,side*(w*.5-.047),.460,0,.040,.55,d-.12);
      }
      for(const side of [-1,1])for(const x of [-.60,-.20,.20,.60]){
        block(paint.iron,x,.441,side*(d*.5-.005),.302,.011,.009);
        block(paint.iron,x,.537,side*(d*.5-.005),.302,.011,.009);
      }
      caseDetails(model,-.02,1.081,-.20,.34,.128,.24);
      caseDetails(model,.47,1.072,-.20,.388,.108,.28);
      part(paint.parchment,box,.43,1.026,.26,.35,.013,.21,{ry:.17});
      block(paint.brass,.60,1.039,.26,.15,.013,.015);
      for(const x of [-.17,-.33,-.49])part(paint.highlight,bevel,x,1.054,.28,.128,.068,.19,{ry:.08});
    }else{
      for(const y of [.19,.67]){
        block(paint.iron,0,y,0,w-.10,.059,d-.12);
        block(paint.brass,0,y+.035,.48,w-.10,.033,.04);
        block(paint.brass,0,y+.035,-.48,w-.10,.033,.04);
      }
      for(const x of [-.78,.78])for(const z of [-.44,.44]){
        block(paint.steel,x,.417,z,.053,.65,.058);
        part(paint.rubber,pipe,x,.09,z,.16,.074,.16,{rz:Math.PI*.5});
      }
      caseDetails(model,-.39,.38,0,.57,.319,.59);
      caseDetails(model,.37,.345,0,.64,.239,.55);
      caseDetails(model,.28,.824,.05,.63,.248,.57);
      caseDetails(model,-.45,.805,-.04,.48,.203,.54);
    }
    model.finish(true);
  }

  function generator(group){
    const model=kit(group),{part,block}=model;
    shadow(model,1.65,1.28);
    block(paint.black,0,.081,0,1.41,.14,.91);
    part(paint.iron,bevel,0,.40,0,1.25,.60,.81);
    part(paint.face,bevel,-.28,.73,-.012,.61,.63,.76);
    part(paint.steel,pipe,.27,.72,-.01,.63,.56,.64,{rz:Math.PI*.5});
    for(const x of [.05,.15,.25,.35,.45,.55])part(paint.iron,pipe,x,.72,-.01,.676,.030,.678,{rz:Math.PI*.5});
    for(const side of [-1,1]){
      block(paint.iron,0,.40,side*.424,1.13,.33,.040);
      for(let i=0;i<7;i++)block(paint.steel,.18,.274+i*.037,side*.454,.63,.013,.034);
      for(let i=-6;i<=6;i++)block(paint.safety,i*.094,.132,side*.464,.035,.062,.010,{rz:.28});
      for(const x of [-.57,.57]){
        block(paint.steel,x,.58,side*.407,.09,1.05,.081);
        part(paint.highlight,head,x,1.05,side*.465,.055,.055,.027);
      }
    }
    part(paint.iron,bevel,-.30,.82,.43,.38,.33,.115,{rx:-.13});
    block(paint.black,-.30,.875,.498,.30,.137,.025,{rx:-.12});
    for(const x of [-.414,-.31,-.207])part(paint.highlight,head,x,.766,.501,.041,.041,.023);
    for(const z of [-.22,.03]){
      part(paint.copper,pipe,.585,.50,z,.095,.81,.105);
      part(paint.brass,pipe,.585,.91,z,.129,.049,.132);
      part(paint.copper,pipe,.38,.91,z,.087,.41,.10,{rz:Math.PI*.5});
    }
    model.finish(true);
    const indicator=new T.Mesh(box,offline);
    indicator.position.set(-.30,.884,.517);
    indicator.scale.set(.223,.061,.014);
    group.add(indicator);
    return indicator;
  }

  function supplyCase(group){
    const base=kit(group),{block,part}=base;
    shadow(base,.96,.77);
    block(paint.black,0,.195,0,.539,.37,.39);
    caseDetails(base,0,.157,0,.59,.307,.44);
    part(paint.liner,bevel,0,.307,0,.484,.038,.346);
    base.finish(true);
    const hinge=new T.Group();
    group.add(hinge);hinge.position.set(0,.330,-.206);
    const lid=kit(hinge);
    lid.part(paint.cabinet,bevel,0,.027,.206,.607,.066,.448);
    for(const x of [-.253,.253])lid.block(paint.brass,x,.065,.206,.035,.018,.410);
    lid.finish();
    return hinge;
  }

  function layout(chunk){
    const group=new T.Group();
    // The sill plates and inlaid apron are flush with the canonical floor.
    chunk('L0',table.x,table.z).group.add(group);
    group.position.set(table.x,.004,table.z);
    const model=kit(group),{block}=model;
    for(let i=-14;i<=14;i++)for(const side of [-1,1]){
      block(paint.rubber,side*1.24,.001,i*.071,.20,.006,.033);
    }
    for(const side of [-1,1]){
      block(paint.brass,side*1.51,0,0,.026,.007,2.27);
      block(paint.brass,0,0,side*1.13,3.03,.007,.026);
      block(paint.steel,side*1.43,0,0,.018,.007,2.12);
      block(paint.steel,0,0,side*1.05,2.86,.007,.018);
    }
    model.finish();
  }

  function settings(options){
    const low=options.surfaces==='low';
    dynamicDeskLamp=options.surfaces==='high'||options.surfaces==='ultra';
    for(const {paint,roughness,normalMap,roughnessMap} of finishes){
      if(streamed.has(paint))continue;
      const next=low?null:normalMap??null;
      const nextRoughness=low?null:roughnessMap;
      if(paint.normalMap!==next||paint.roughnessMap!==nextRoughness){
        paint.normalMap=next;
        paint.roughnessMap=nextRoughness;
        paint.needsUpdate=true;
      }
      paint.roughness=Math.min(1,roughness+(options.reflections==='matte'?.16:options.reflections==='high'?-.05:0));
    }
  }

  return {paint,containsWall,wall,portal,panel,generator,furniture,supplyCase,layout,settings,update,
    poweredDisplay:display,offlineDisplay:offline};
}
