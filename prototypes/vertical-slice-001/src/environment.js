import { HATCHES, TUNNEL_WALLS } from './layout.js';
import { asset } from './assets.js';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const unitBox = new T.BoxGeometry();
const cylinders = new Map();
const palette = {};
let seed = 94621;
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function canvasTexture(w, h, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  paint(canvas.getContext('2d'), w, h);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
const fractional = value => value - Math.floor(value);
function lattice(x,y) {
  return fractional(Math.sin(x*127.1+y*311.7)*43758.5453);
}
function noise(x,y) {
  const i=Math.floor(x), j=Math.floor(y), dx=x-i, dy=y-j;
  const u=dx*dx*(3-2*dx), v=dy*dy*(3-2*dy);
  return T.MathUtils.lerp(T.MathUtils.lerp(lattice(i,j),lattice(i+1,j),u),
    T.MathUtils.lerp(lattice(i,j+1),lattice(i+1,j+1),u),v);
}
function surface(kind) {
  const texture = canvasTexture(256, 256, (ctx, w, h) => {
    const base = { iron: [67, 64, 58], stone: [65, 63, 59], wood: [62, 37, 30] }[kind];
    const data = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const grain = (rand() - .5) * (kind==='stone'?15:8);
      const ox=x*.011, oy=y*.011;
      const cloud=noise(ox+2.1,oy+3.6)*.61+noise(ox*3.1+13,oy*3.1)*.27+noise(ox*8,oy*8+2.4)*.12;
      const blur=(cloud-.5)*18;
      const grainPattern=kind==='wood'?Math.sin(y*.6+Math.sin(x*.019)*2)*6:0;
      for(let c=0;c<3;c++)data.data[i+c]=base[c]+grain+blur+grainPattern;
      data.data[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
  });
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  return texture;
}
const standard = (color, roughness, metalness = 0, options = {}) => new T.MeshStandardMaterial({ color, roughness, metalness, ...options });
function materials() {
  const marble=new T.TextureLoader().load(asset('hq-marble.webp'));
  marble.colorSpace=T.SRGBColorSpace;
  marble.wrapS=marble.wrapT=T.RepeatWrapping;
  const stone=surface('stone'), iron=surface('iron'), wood=surface('wood');
  Object.assign(palette, {
    marble: standard(0xaaa4a4, .25, .22, { map: marble }),
    concrete: standard(0xb9ad9d, .79, .1, { map: stone }),
    wall: standard(0xc0ab94, .75, .09, { map: iron }),
    charcoal: standard(0x272824, .61, .29),
    mahogany: standard(0xe1b2a0, .54, .04, { map: wood }),
    brass: standard(0x806446, .41, .66),
    darkBrass: standard(0x4c4135, .54, .49),
    black: standard(0x171b1b, .56, .28),
    tunnel: standard(0x9aaab0,.89,.05,{map:stone}),
    pipe: standard(0x474e50,.44,.58,{map:iron}),
    enamel: standard(0x43534a,.39,.51),
    oxidized: standard(0x584039,.65,.38,{map:iron}),
    steel: standard(0x828782, .42, .57),
    tool: standard(0xbbb09c, .39, .53),
    oxblood: standard(0x511d19, .62, .12),
    rubber: standard(0x171918, .92),
    goldPaint: standard(0x9b733f, .78),
    paper: standard(0x9e9576, .81),
    green: standard(0x354b30, .85),
    jade: standard(0x263831, .8),
    amber: standard(0xd9ad65, .35, .19, { emissive: 0xffb74e, emissiveIntensity: 1.65 }),
    white: standard(0xf1e9ce, .35, .1, { emissive: 0xffecb9, emissiveIntensity: 1.24 }),
    cyan: standard(0x337d84, .45, .05, { emissive: 0x297c98, emissiveIntensity: .85 }),
    warn: standard(0x8b2b16, .45, .05, { emissive: 0xe73513, emissiveIntensity: .82 }),
  });
}
function box(parent, material, x, y, z, w, h, d, tilt = 0) {
  const mesh = new T.Mesh(unitBox, palette[material] ?? material);
  mesh.position.set(x, y, z); mesh.scale.set(w, h, d); mesh.rotation.y = tilt;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function cylinder(parent, material, x, y, z, r, length, axis = 'y', sides = 12) {
  if (!cylinders.has(sides)) cylinders.set(sides, new T.CylinderGeometry(1, 1, 1, sides));
  const mesh = new T.Mesh(cylinders.get(sides), palette[material] ?? material);
  mesh.position.set(x, y, z); mesh.scale.set(r, length, r);
  if (axis === 'x') mesh.rotation.z = Math.PI / 2;
  if (axis === 'z') mesh.rotation.x = Math.PI / 2;
  parent.add(mesh);
  return mesh;
}
function combine(root) {
  root.updateWorldMatrix(true, true);
  const transform = root.matrixWorld.clone().invert();
  const materials = new Map();
  root.traverse(mesh => {
    if (!mesh.isMesh || mesh.userData.keep) return;
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(new T.Matrix4().multiplyMatrices(transform, mesh.matrixWorld));
    const list = materials.get(mesh.material) ?? [];
    list.push({ mesh, geo });
    materials.set(mesh.material, list);
  });
  for (const [material, list] of materials) {
    const geo = mergeGeometries(list.map(entry => entry.geo));
    for(const entry of list){entry.mesh.removeFromParent();entry.geo.dispose();if(entry.mesh.userData.disposeAfterBatch)entry.mesh.geometry.dispose();}
    const mesh = new T.Mesh(geo, material);
    mesh.receiveShadow = true; root.add(mesh);
  }
}
function flat(parent, material, x, y, z, w, d, baseY = -Math.PI / 2) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w, d), material);
  mesh.position.set(x, y, z); mesh.rotation.x = baseY;
  mesh.receiveShadow = true; parent.add(mesh);
  return mesh;
}
function sign(parent, heading, detail, x, y, z, w, h, rotation = 0, accent = '#d7ae72') {
  const texture = canvasTexture(512, 192, (ctx, width, height) => {
    ctx.fillStyle = '#181918'; ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#795b38'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, width - 16, height - 16);
    ctx.fillStyle = accent; ctx.textAlign = 'center'; ctx.font = '56px Georgia'; ctx.fillText(heading, width / 2, 92);
    ctx.font = '24px sans-serif'; ctx.fillStyle = '#c4b79f'; ctx.fillText(detail, width / 2, 138);
  });
  const mat = standard(0xffffff, .65, .1, { map: texture, emissive: 0x3e3126, emissiveMap: texture, emissiveIntensity: .45 });
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z); mesh.rotation.y = rotation; parent.add(mesh); return mesh;
}
function makeGlow(color, opacity = 1) {
  const texture = canvasTexture(128, 128, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
    gradient.addColorStop(0,'rgba(255,255,255,.9)'); gradient.addColorStop(.22,'rgba(255,255,255,.45)');
    gradient.addColorStop(.68,'rgba(255,255,255,.10)'); gradient.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle=gradient; ctx.fillRect(0,0,w,h);
  });
  return new T.MeshBasicMaterial({ color, map: texture, transparent: true, depthWrite: false, opacity, blending: opacity === 1 ? T.AdditiveBlending : T.NormalBlending });
}
export function makeEnvironment(scene) {
  seed = 94621; materials();
  const shell = new T.Group(), workshop = new T.Group(), corridor = new T.Group();
  const architecture=new T.Group(), surfaceRoot=new T.Group(), underbelly=new T.Group();
  architecture.name='FULL TILT HQ — L0 and Underbelly';
  surfaceRoot.name='L0 Headquarters';underbelly.name='B1 Underbelly';
  scene.add(architecture);
  architecture.add(surfaceRoot,underbelly);
  surfaceRoot.add(shell,workshop,corridor);
  shell.name='Structural details';
  workshop.name='Workshop furnishings and surfaces';
  corridor.name='Corridor furnishings and surfaces';
  const solids = [], walls = [], tunnelSolids=[], tunnelWalls=[], occluders = [];
  const cellGroups=[];
  const bakedMaps={
    l0:{range:[-9,-18.2,15.55,4.16],texture:new T.TextureLoader().load(asset('lighting/l0-indirect.webp'))},
    b1:{range:[3.1,-20.6,13.5,-7.9],texture:new T.TextureLoader().load(asset('lighting/b1-indirect.webp'))},
  };
  for(const map of Object.values(bakedMaps)){map.texture.colorSpace=T.SRGBColorSpace;map.texture.channel=1;}
  const floorMaterials=new Map();
  function floorTile(parent,material,x,y,z,w,h,d,tilt=0,floor='l0'){
    const key=floor+material,map=bakedMaps[floor];
    if(!floorMaterials.has(key)){
      const mat=palette[material].clone();
      mat.lightMap=map.texture;mat.lightMapIntensity=.68;
      floorMaterials.set(key,mat);
    }
    const tile=box(parent,floorMaterials.get(key),x,y,z,w,h,d,tilt);
    tile.geometry=unitBox.clone();
    const position=tile.geometry.attributes.position;
    const uv=new Float32Array(position.count*2);
    const [left,back,right,front]=map.range;
    for(let i=0;i<position.count;i++){
      const xx=position.getX(i)*w,zz=position.getZ(i)*d;
      uv[i*2]=(x+Math.cos(tilt)*xx+Math.sin(tilt)*zz-left)/(right-left);
      uv[i*2+1]=1-(z-Math.sin(tilt)*xx+Math.cos(tilt)*zz-back)/(front-back);
    }
    tile.geometry.setAttribute('uv1',new T.BufferAttribute(uv,2));
    tile.userData.disposeAfterBatch=true;
    return tile;
  }

  const constraint = (x,z,w,d) => ({minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2});
  const obstacle = (x,z,w,d) => solids.push(constraint(x,z,w,d));
  const warm = makeGlow(0xd27732), pale = makeGlow(0xdcaa6b), halo = makeGlow(0xe38b46);
  halo.opacity=.22;
  const shadow = makeGlow(0x000000, .60);
  function pool(x,z,w,d,inCorridor=false,parent=surfaceRoot){
    const point=flat(parent,inCorridor?pale:warm,x,.017,z,w,d);
    point.renderOrder = 1;
  }
  function contact(x,z,w,d) { flat(surfaceRoot, shadow, x,.013,z,w,d); }
  const ambient = new T.HemisphereLight(0xc7d8e7, 0x78523a, 1.15);
  const fill = new T.DirectionalLight(0xffdfae, 1.12);
  fill.position.set(-3,10,5); fill.target.position.set(-1,0,0);
  fill.castShadow = true;
  fill.userData.keyShadow=true;
  Object.assign(fill.shadow.camera,{left:-11,right:11,top:9,bottom:-9,near:.2,far:25});
  fill.shadow.bias = -.00011; fill.shadow.normalBias = .025;
  architecture.add(ambient, fill, fill.target);
  const lamps = [];
  function light(x,y,z,color,power,distance,zone) {
    const light = new T.PointLight(color,power,distance,1.65);
    light.position.set(x,y,z); architecture.add(light);
    lamps.push({light,color:new T.Color(color),power,zone});
    return light;
  }
  function panel(x,z,l,vertical,style='shop',height=2.76) {
    const g = new T.Group(); g.position.set(x,0,z); if (vertical) g.rotation.y = Math.PI/2;
    const below=style==='tunnel';
    const owner=below?underbelly:surfaceRoot;
    owner.add(g);
    const luxury=style==='hq';
    box(g,below?'tunnel':luxury?'mahogany':'wall',0,height/2,0,l,height,.20);
    if(below){
      box(g,'charcoal',0,.26,0,l,.47,.25);
      box(g,'pipe',0,height-.23,0,l,.15,.27);
    }
    for(const side of (below?[]:[-1,1])){
      box(g,'charcoal',0,.48,side*.125,l,.91,.10);
      box(g,'darkBrass',0,.93,side*.177,l,.018,.018);
      box(g,'darkBrass',0,.13,side*.179,l,.035,.025);
      box(g,'black',0,height-.17,side*.123,l,.07,.072);
      for(let a=-l/2+.32;a<l/2-.09;a+=luxury?.78:1.03){
        const width=Math.min(l/2-a,.68);
        box(g,luxury?'charcoal':'black',a+width/2,1.68,side*.102,width,1.18,.025);
        box(g,'darkBrass',a,1.68,side*.136,.018,1.24,.023);
        box(g,'charcoal',a+width/2,2.30,side*.125,width,.022,.022);
        box(g,'charcoal',a+width/2,1.06,side*.125,width,.022,.022);
      }
    }
    box(g,'black',0,height+.025,0,l+.014,.09,.24);
    if(!below)box(g,'charcoal',0,height+.072,0,l+.018,.019,.23);
    combine(g);
    const mats = [];
    for(const child of g.children) {
      child.material = child.material.clone(); mats.push(child);
      child.castShadow=true;
    }
    const b = constraint(x,z,vertical?.20:l,vertical?l:.20);
    (below?tunnelWalls:walls).push(b); (below?tunnelSolids:solids).push(b);
    occluders.push({floor:below?'underbelly':'surface',group:g, bounds:new T.Box3(new T.Vector3(b.minX,0,b.minZ),new T.Vector3(b.maxX,height+.1,b.maxZ)), mats, opacity:1, desired:1 });
  }
  function post(parent,x,z,h=2.75) {
    box(parent,'charcoal',x,h/2,z,.34,h,.34); box(parent,'darkBrass',x,.14,z,.38,.10,.37);
    box(parent,'darkBrass',x,h-.14,z,.36,.037,.37); box(parent,'darkBrass',x,h/2,z,.018,h-.37,.36);
  }
  function sconce(parent,x,z,direction=0,tall=.66) {
    const g=new T.Group(); g.position.set(x,1.64,z); g.rotation.y=direction; parent.add(g);
    box(g,'black',0,0,0,.29,tall+.17,.11); box(g,'darkBrass',0,0,.068,.23,tall+.07,.09);
    box(g,'amber',0,0,.125,.06,tall-.09,.032);
    box(g,'brass',0,tall/2,.13,.25,.044,.07); box(g,'brass',0,-tall/2,.13,.25,.044,.07);
    const glow=flat(g,halo,0,0,.166,.97,tall+.62,0);
    glow.userData.keep=true;glow.renderOrder=3;
  }

  box(shell,'black',-.72,-.21,-.91,16.75,.4,10.03);
  box(shell,'black',4.75,-.21,-6.79,5.67,.4,2.74);
  box(shell,'darkBrass',-.72,-.2,4.07,16.76,.045,.055);
  box(shell,'darkBrass',7.63,-.2,-1.99,.055,.045,12.17);
  // Surface seams are architectural material joints, independent of navigation.
  for (let i=0;i<7;i++) for(let j=0;j<6;j++){
    floorTile(workshop,'concrete',-8.9+(i+.5)*1.56,-.045,-5.58+(j+.5)*1.6,1.55,.09,1.59,((i+j)%2)*Math.PI);
  }
  for (let j=0;j<8;j++) for(let i=0;i<3;i++){
    floorTile(corridor,'marble',2.06+(i+.5)*1.82,-.045,-8.03+(j+.5)*1.51,1.811,.09,1.501,((i+2*j)%4)*Math.PI);
  }
  for(const x of [2.43,2.48,7.1,7.15]) box(corridor,'darkBrass',x,.003,-1.98,.018,.008,12.05);
  box(corridor,'mahogany',4.82,.006,.94,1.42,.014,5.85);
  for(const x of [4.12,5.52])box(corridor,'brass',x,.015,.94,.016,.008,5.83);

  // Workshop plan follows the handoff's 6 x 5 proportions and east doorway placement.
  panel(-6.24,-5.53,5.45,false); panel(-1.63,-5.53,3.65,false);
  panel(-8.91,-3.12,4.82,true); panel(-8.91,1.68,4.78,true);
  panel(-6.23,4.02,5.35,false); panel(-.79,4.02,5.52,false);
  panel(2,-3.65,3.76,true); panel(2,2.08,3.89,true,'hq');
  panel(7.55,-5.04,5.98,true,'hq'); panel(7.55,.98,6.11,true,'hq');
  panel(2,-6.77,2.49,true,'hq'); panel(4.76,4.02,5.52,false,'hq');

  for(const [x,z] of [[-8.83,-5.45],[-3.42,-5.43],[-1.83,-5.43],[1.92,-5.45],[1.99,-1.77],[1.99,.17],[7.5,-8],[7.5,4.0]]) post(shell,x,z);
  box(shell,'brass',2,2.68,-.81,.28,.19,1.95);
  box(shell,'brass',2,.02,-.81,.37,.04,1.88);
  box(shell,'black',-2.58,1.27,-5.48,1.55,2.54,.16);
  box(shell,'mahogany',-2.58,1.28,-5.38,1.37,2.22,.064);
  box(shell,'brass',-2.09,1.10,-5.32,.05,.27,.055);
  sign(workshop,'THE WORKSHOP','MAINTENANCE  •  B2',-5.9,2.12,-5.40,2.55,.66);
  sign(corridor,'SERVICE GALLERY','MAINTENANCE ACCESS',2.13,1.89,-6.45,1.36,.42,Math.PI/2);
  sign(workshop,'PWR','SERVICE ONLY',1.87,2.13,-2.65,.79,.30,-Math.PI/2);
  sign(corridor,'WORKSHOP','←  SERVICE',2.13,2.03,1.31,.91,.42,Math.PI/2);
  sign(corridor,'02','HEADQUARTERS',7.42,2.01,-.25,1.05,.48,-Math.PI/2);
  for(const x of [-7.9,-4.45,.75]){sconce(workshop,x,-5.28); pool(x,-4.41,3.35,3.15);}
  for(const z of [-3.85,-.4,2.58]){sconce(corridor,7.28,z,-Math.PI/2, .8); pool(6.71,z,4.25,3.32,true);}
  sconce(workshop,-8.69,-.7,Math.PI/2); pool(-7.65,-.7,3.5,3.6);
  sconce(workshop,1.74,-2.9,-Math.PI/2); pool(1.31,-2.9,2.05,3);
  light(-6.3,2.30,-4.59,0xffaf63,13,8,'shop');
  light(-1.27,2.13,.70,0xfab879,10,7,'shop');
  light(6.06,2.44,-.98,0xffc58b,15,8,'hq');

  // Back workbench, perforated pegboard, hand tools and inspection lamp.
  box(workshop,'black',-6.57,.52,-4.65,2.93,1.04,.98);
  box(workshop,'mahogany',-6.57,1.07,-4.64,3.05,.15,1.07);
  box(workshop,'darkBrass',-6.57,1.11,-4.084,3.05,.048,.035);
  box(workshop,'black',-6.57,1.60,-5.28,2.99,.93,.095);
  for(let i=0;i<11;i++){
    const x=-7.92+i*.27;
    for(let j=0;j<5;j++)box(workshop,'charcoal',x,1.23+j*.16,-5.224,.035,.035,.024);
    const len=.15+rand()*.30, y=1.75-rand()*.14;
    box(workshop,i%3?'tool':'oxblood',x,y,-5.196,.035,len,.036);
    if(i%2===0)cylinder(workshop,'tool',x,y+len/2,-5.18,.041,.019,'z',8);
  }
  for(const x of [-7.58,-5.57])for(let j=0;j<4;j++){
    box(workshop,'charcoal',x,.25+j*.19,-4.143,.65,.152,.04);
    box(workshop,'tool',x,.27+j*.19,-4.109,.30,.025,.035);
  }
  box(workshop,'jade',-6.60,1.151,-4.54,.99,.013,.54);
  for(let i=0;i<6;i++)box(workshop,'darkBrass',-6.99+i*.155,1.164,-4.55,.051,.008,.31);
  box(workshop,'oxblood',-5.43,1.25,-4.53,.33,.17,.38);
  box(workshop,'tool',-5.43,1.35,-4.62,.3,.055,.076);
  box(workshop,'white',-6.56,2.32,-5.125,1.81,.065,.12);
  cylinder(workshop,'darkBrass',-7.58,1.27,-4.72,.028,.27);
  box(workshop,'brass',-7.45,1.39,-4.72,.29,.033,.035);
  cylinder(workshop,'amber',-7.30,1.34,-4.72,.125,.07);
  cylinder(workshop,'steel',-6.72,.43,-3.65,.065,.76);
  cylinder(workshop,'oxblood',-6.72,.81,-3.65,.29,.09);
  cylinder(workshop,'darkBrass',-6.72,.06,-3.65,.28,.055);
  obstacle(-6.57,-4.65,3.05,1.08); obstacle(-6.72,-3.65,.38,.38); contact(-6.58,-4.4,3.9,2);
  function caseProp(parent,x,y,z,w,h,d,body='charcoal') {
    box(parent,body,x,y+h/2,z,w,h,d);
    for(const s of [-1,1]){
      box(parent,'darkBrass',x+s*w*.40,y+h/2,z,w*.09,h+.02,d+.02);
      box(parent,'brass',x+s*w*.21,y+h*.65,z+d*.52,w*.075,h*.32,.038);
    }
    box(parent,'black',x,y+.28*h,z+d*.52,w*.32,h*.23,.034);
  }
  for(const [x,z] of [[-8.25,-1.66],[-.53,-4.75],[.76,-4.75]]){
    const gx=x, gz=z;
    for(const s of [-1,1])for(const k of [-1,1])box(workshop,'steel',gx+s*.55,1.05,gz+k*.35,.057,2.05,.057);
    for(let j=0;j<4;j++){
      const y=.19+j*.55; box(workshop,'charcoal',gx,y,gz,1.17,.065,.79);
      const n=2+(j%2);
      for(let k=0;k<n;k++)caseProp(workshop,gx-.37+k*.37,y+.034,gz,.30,.16+rand()*.22,.44,k%2?'darkBrass':'jade');
    }
    obstacle(gx,gz,1.17,.81); contact(gx,gz,1.5,1.25);
  }
  for(let i=0;i<4;i++){
    const x=-7.9+i*.52;
    cylinder(workshop,i%2?'darkBrass':'steel',x,.63,2.8,.16,.95);
    cylinder(workshop,'brass',x,1.12,2.8,.072,.14);
    box(workshop,'black',x,1.2,2.8,.21,.026,.06);
  }
  for(const x of [-8.35,-6.96,-5.57]){
    box(workshop,'brass',x,.005,2.2,.27,.009,.041,.71);
    box(workshop,'brass',x+.22,.005,2.2,.27,.009,.041,.71);
  }
  box(workshop,'rubber',-7.60,.021,.49,1.72,.03,.73);
  for(let i=0;i<15;i++)box(workshop,'black',-8.34+i*.105,.041,.49,.024,.014,.61);
  box(workshop,'charcoal',-8.36,.58,-.74,.68,1.15,.52);
  box(workshop,'oxblood',-8.32,.58,-.455,.55,1.02,.058);
  box(workshop,'steel',-8.14,.68,-.417,.04,.12,.03);
  sign(workshop,'02','TOOLS',-8.32,.96,-.416,.33,.15);
  obstacle(-8.36,-.74,.68,.52);
  box(workshop,'black',-7.12,.32,2.8,2.18,.16,.58);
  box(workshop,'darkBrass',-7.12,.8,3.08,2.15,.05,.07);
  obstacle(-7.12,2.8,2.2,.58);
  box(workshop,'steel',-5.81,2.56,-5.29,5.59,.072,.07);
  box(workshop,'darkBrass',-5.81,2.45,-5.30,5.59,.033,.04);
  for(const x of [-7.64,-4.85,-1.08]){
    box(workshop,'brass',x,1.92,-5.29,.044,1.05,.04);
    box(workshop,'black',x,1.46,-5.24,.17,.19,.13);
  }
  for(let i=0;i<13;i++) box(workshop,'goldPaint',.57+i*.096,.005,-.77,.065,.009,.17,.63);
  for(let j=0;j<6;j++)for(const x of [-5.72,-3.13])box(workshop,'goldPaint',x,.004,-3.9+j*.18,.064,.01,.11,-.54);
  for(let j=0;j<7;j++)box(workshop,'goldPaint',-5.55+j*.35,.004,-2.82,.22,.012,.044);
  for(let i=0;i<8;i++)box(workshop,'black',-1.29+i*.096,.012,3.39,.048,.017,.42);
  function plant(x,z) {
    cylinder(corridor,'darkBrass',x,.28,z,.235,.56);
    cylinder(corridor,'black',x,.58,z,.21,.035);
    for(let i=0;i<16;i++){
      const a=rand()*Math.PI*2, r=.12+rand()*.24;
      const leaf=box(corridor,i%3?'green':'jade',x+Math.cos(a)*r,.64+rand()*.4,z+Math.sin(a)*r,.10,.013,.26,a);
      leaf.rotation.x=.37+rand()*.74; leaf.rotation.z=.32;
    }
    obstacle(x,z,.51,.51);
  }
  plant(6.87,2.99); plant(6.87,-3.52);
  box(corridor,'mahogany',6.87,.29,1.37,1.02,.4,1.59);
  box(corridor,'oxblood',6.87,.51,1.37,.90,.18,1.51);
  box(corridor,'brass',6.87,.08,1.37,1.04,.077,1.62);
  obstacle(6.87,1.37,1.05,1.65); contact(6.87,1.37,1.6,2.2);
  for(const z of [-1.71,2.17]){
    box(corridor,'black',7.41,1.27,z,.13,2.51,1.48);
    box(corridor,'mahogany',7.32,1.24,z,.052,2.25,1.23);
    for(const zOffset of [-.56,.56])box(corridor,'darkBrass',7.28,1.22,z+zOffset,.035,2.15,.027);
    box(corridor,'brass',7.26,1.05,z-.39,.055,.044,.20);
  }

  const gen=new T.Group(); gen.name='Generator SW'; gen.position.set(-4.4,0,-3.8); surfaceRoot.add(gen);
  box(gen,'black',0,.16,0,1.81,.32,1.04);
  box(gen,'darkBrass',0,.36,0,1.81,.12,.99);
  box(gen,'jade',0,.75,-.02,1.62,.81,.87);
  box(gen,'black',.19,.79,.44,1.07,.60,.10);
  box(gen,'steel',.19,1.063,.508,.95,.1,.03);
  for(let i=0;i<10;i++)box(gen,'steel',.19,.58+i*.035,.496,.75,.012,.025);
  for(const s of [-1,1]){cylinder(gen,'darkBrass',s*.61,.85,-.08,.24,.81,'z');box(gen,'brass',s*.78,.65,0,.045,.61,.95);}
  cylinder(gen,'black',.53,1.27,-.2,.096,.34);
  cylinder(gen,'darkBrass',.53,1.42,-.2,.12,.08);
  box(gen,'darkBrass',-.31,1.17,.16,.72,.11,.44);
  box(gen,'black',-.32,1.232,.15,.65,.021,.34);
  const indicatorMat=palette.warn.clone();
  const indicator=box(gen,indicatorMat,-.42,1.248,.13,.18,.018,.11);
  indicator.userData.keep=true;
  for(let i=0;i<3;i++)box(gen,'tool',-.17,1.25,.06+i*.078,.046,.023,.034);
  obstacle(-4.4,-3.8,1.84,1.05); contact(-4.4,-3.8,2.72,1.64);
  const poweredLight=light(-4.5,1.4,-3.51,0x97db97,0,3,'powered');

  const crate=new T.Group(), lid=new T.Group(); crate.position.set(-2.83,0,2.38); lid.position.set(0,.62,.37);
  crate.name='Supply case';lid.name='Supply case lid';crate.add(lid); surfaceRoot.add(crate);
  const caseMat=palette.mahogany.clone(), lidMat=palette.mahogany.clone();
  box(crate,caseMat,0,.31,0,1.41,.62,.75);
  box(crate,'black',0,.626,0,1.21,.018,.63);
  for(const s of [-1,1]){
    box(crate,'brass',s*.51,.31,0,.072,.59,.782);
    box(crate,'brass',s*.53,.26,-.394,.18,.10,.042);
    box(lid,'brass',s*.51,.084,-.37,.075,.083,.81);
  }
  box(crate,'darkBrass',0,.07,0,1.46,.074,.79);
  box(lid,lidMat,0,.065,-.37,1.45,.121,.78);
  box(lid,'darkBrass',0,.10,-.77,.19,.10,.055);
  box(lid,'paper',.14,.131,-.38,.22,.007,.24,.21);
  obstacle(-2.83,2.38,1.48,.82); contact(-2.83,2.38,2.2,1.5);

  box(workshop,'darkBrass',1.84,1.28,-2.65,.12,.52,.48);
  box(workshop,'black',1.764,1.28,-2.65,.043,.42,.37);
  const switchLever=box(surfaceRoot,'tool',1.704,1.33,-2.65,.064,.22,.052);
  switchLever.name='Emergency switch lever';
  box(workshop,'amber',1.728,1.15,-2.65,.017,.035,.16);

  const gate=new T.Group(); gate.name='Security gate'; gate.position.set(4.75,0,-5.17); surfaceRoot.add(gate);
  for(let i=0;i<22;i++)box(gate,i%4===0?'darkBrass':'steel',-2.5+i*.234,1.15,0,.044,2.28,.055);
  for(const y of [.07,1.1,2.25])box(gate,'black',0,y,0,5.3,.075,.12);
  for(const x of [2.21,7.33])post(shell,x,-5.15);
  box(shell,'brass',4.76,2.60,-5.15,5.46,.18,.23);

  // Service gallery and elbow use the same scale as the workshop.
  const gallery=new T.Group(), returnBay=new T.Group(), tunnelStem=new T.Group(), tunnelSpur=new T.Group();
  gallery.name='North gallery'; returnBay.name='East service return';
  tunnelStem.name='B1 maintenance passage';tunnelSpur.name='B1 intersection and return';
  surfaceRoot.add(gallery,returnBay);underbelly.add(tunnelStem,tunnelSpur);
  cellGroups.push([gallery,4.75,-12],[returnBay,11.6,-16.3],[tunnelStem,4.75,-14],[tunnelSpur,9.8,-16.5]);
  for(const z of [-8.9,-10.7,-12.5,-14.3,-16.1,-17.35]){
    for(const x of [2.94,4.75,6.56])floorTile(gallery,'marble',x,-.05,z,1.80,.10,z===-17.35?1.27:1.79);
  }
  for(const x of [8.53,10.45,12.37,14.29]){
    for(const z of [-17.035,-15.16])floorTile(returnBay,'marble',x,-.055,z,1.91,.10,1.85);
  }
  for(const [x,z,length,vertical] of [
    [2,-10.42,4.81,true],[2,-15.44,5.18,true],[4.75,-18.02,5.51,false],
    [7.55,-11.1,6.16,true],[9.8,-18.02,4.5,false],[13.7,-18.02,3.42,false],
    [9.52,-14.15,3.94,false],[13.48,-14.15,3.98,false],[15.46,-16.08,3.88,true],
  ])panel(x,z,length,vertical,'hq',2.84);
  for(const [x,z] of [[2.25,-10.7],[2.25,-15.5],[7.32,-11.72],[10.6,-17.78],[14.2,-17.78]]){
    const parent=x<8?gallery:returnBay;
    sconce(parent,x,z,x<3?Math.PI/2:x<8?-Math.PI/2:0, .88);
    pool(x+(x<3?1:-.65),z,3.5,3.3,true,parent);
  }
  sign(returnBay,'SERVICE RETURN','B1  /  MAINTENANCE',12.2,1.90,-17.85,1.55,.47);
  sign(gallery,'B1','MECHANICAL ACCESS',2.15,1.97,-12.3,1.08,.40,Math.PI/2);
  box(returnBay,'mahogany',10.1,.43,-17.36,2.1,.84,.82);
  box(returnBay,'oxblood',10.1,.89,-17.36,1.96,.12,.69);
  box(returnBay,'charcoal',10.1,1.11,-17.70,2.06,.47,.16);
  obstacle(10.1,-17.36,2.10,.82);
  box(gallery,'black',6.75,1.07,-13.33,.87,2.14,.85);
  box(gallery,'mahogany',6.24,1.07,-13.33,.14,2.0,.79);
  for(const y of [.6,.68,.76,.84,1.5,1.58,1.66])box(gallery,'charcoal',6.15,y,-13.33,.026,.035,.62);
  obstacle(6.75,-13.33,1.14,.9);
  light(4.9,2.21,-12.45,0xefd5aa,13,6,'gallery');
  light(11.4,2.32,-16.35,0xf1ba87,13,6,'gallery');

  // Refined machinery, exposed services and calibrated human-scale details.
  for(const z of [-3.10,-2.65,-2.2]){
    cylinder(workshop,'pipe',-8.56,2.34,z,.075,2.84,'z',12);
    cylinder(workshop,'oxidized',-8.56,2.34,z,.098,.10,'z',12);
  }
  for(let i=0;i<11;i++)box(workshop,'charcoal',-7.94+i*.22,.007,-3.77,.14,.009,.24);
  for(let i=0;i<6;i++){
    box(gen,'pipe',.36,1.17,-.34+i*.095,.69,.054,.038);
    box(gen,'darkBrass',-.14,1.10,-.34+i*.095,.045,.09,.045);
  }
  for(const [x,y,angle] of [[-.43,.94,-.38],[-.16,.94,.43]]){
    const meter=canvasTexture(96,96,(ctx,w,h)=>{
      ctx.fillStyle='#292b24';ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#babea8';ctx.beginPath();ctx.arc(48,48,40,0,Math.PI*2);ctx.fill();
      ctx.lineWidth=2;ctx.strokeStyle='#333d36';
      for(let i=0;i<11;i++){
        const a=-Math.PI*(1.18-i*.136),u=Math.cos(a),v=Math.sin(a);
        ctx.beginPath();ctx.moveTo(48+u*28,48+v*28);ctx.lineTo(48+u*35,48+v*35);ctx.stroke();
      }
      ctx.strokeStyle='#9e2822';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(48,48);ctx.lineTo(48+25*Math.cos(angle-1.55),48+25*Math.sin(angle-1.55));ctx.stroke();
    });
    cylinder(gen,'pipe',x,y,.575,.106,.048,'z',16);
    flat(gen,standard(0xf4dec5,.57,.08,{map:meter}),x,y,.605,.187,.187,0);
  }
  for(const x of [-.72,.72]){
    cylinder(gen,'steel',x,.18,.38,.084,.05,'z',12);
    cylinder(gen,'black',x,.18,.414,.032,.021,'z',10);
  }
  box(gen,'enamel',-.30,.92,.537,.56,.30,.043);
  for(const y of [.14,.23]){
    const cable=new T.CatmullRomCurve3([new T.Vector3(-.65,y,-.38),new T.Vector3(-.94,y,-.28),new T.Vector3(-.96,y,.24),new T.Vector3(-.62,y+.21,.39)]);
    const geometry=new T.TubeGeometry(cable,12,.021,6,false);
    const mesh=new T.Mesh(geometry,palette.rubber);mesh.userData.disposeAfterBatch=true;gen.add(mesh);
  }
  for(const x of [-.53,-.41,-.29])cylinder(gen,'tool',x,.91,.533,.025,.018,'z',8);

  for(const [x,z,l,vertical] of TUNNEL_WALLS)panel(x,z,l,vertical,'tunnel',2.28);
  floorTile(tunnelStem,'concrete',4.75,-.115,-14.25,3.12,.22,12.55,0,'b1');
  floorTile(tunnelSpur,'tunnel',9.855,-.119,-16.525,7.09,.22,3.05,0,'b1');
  for(let i=0;i<24;i++)box(tunnelStem,'pipe',5.72,.008,-8.3-i*.49,.47,.017,.065);
  for(const z of [-9.7,-12.55,-15.12,-18.72]){
    box(tunnelStem,'oxidized',3.39,1.09,z,.18,2.20,.20);
    cylinder(tunnelStem,'pipe',3.45,1.85,z,.105,3.25,'z',12);
    cylinder(tunnelStem,'oxidized',3.45,1.85,z,.143,.13,'z',12);
    sconce(tunnelStem,6.13,z,-Math.PI/2,.36);
    pool(5.35,z,2.4,2.8,true,tunnelStem);
  }
  for(const x of [7.6,9.7,11.95]){
    cylinder(tunnelSpur,'pipe',x,1.97,-17.85,.09,2.38,'x',12);
    cylinder(tunnelSpur,'oxidized',x,1.97,-17.85,.12,.12,'x',12);
    box(tunnelSpur,'charcoal',x,.58,-17.82,.40,.79,.29);
  }
  sconce(tunnelSpur,11.1,-17.88,0,.39);
  pool(11,-17.0,3.7,2.45,true,tunnelSpur);
  sign(tunnelStem,'B1','MECHANICAL SERVICES',4.78,1.72,-20.37,1.32,.40);
  sign(tunnelSpur,'L0 ↑','SERVICE RETURN',12.9,1.48,-17.91,.75,.34);
  light(5.35,1.81,-10.55,0x9fbfb0,10,5.5,'underbelly');
  light(4.8,1.91,-16.4,0xb2bda2,11,5.2,'underbelly');
  light(11.1,1.9,-16.4,0xc0bb8f,10,5.4,'underbelly');

  for(const ports of Object.values(HATCHES)){
    for(const [floor,point] of Object.entries(ports)){
      const p=floor==='underbelly'?underbelly:surfaceRoot;
      box(p,'black',point.x,.016,point.z,1.02,.075,1.14);
      box(p,'pipe',point.x,.055,point.z,.93,.025,1.04);
      for(let i=0;i<6;i++)box(p,'charcoal',point.x-.35+i*.14,.070,point.z,.043,.008,.86);
      box(p,'tool',point.x,.093,point.z-.33,.20,.029,.037);
      box(p,'amber',point.x+.43,.071,point.z-.36,.025,.022,.17);
    }
  }
  const tunnelGate=new T.Group();tunnelGate.name='B1 service gate';tunnelGate.position.set(4.75,0,-14);underbelly.add(tunnelGate);
  for(let i=0;i<10;i++)box(tunnelGate,'pipe',-1.36+i*.30,1.06,0,.062,2.15,.078);
  for(const y of [.08,1.12,2.10])box(tunnelGate,'oxidized',0,y,0,2.98,.09,.14);
  for(const x of [3.32,6.18])box(tunnelStem,'black',x,1.14,-14,.18,2.28,.33);
  sconce(tunnelStem,6.13,-13.31,-Math.PI/2,.27);

  for(const g of [shell,workshop,corridor,gen,gate,gallery,returnBay,tunnelStem,tunnelSpur,tunnelGate])combine(g);
  crate.remove(lid); combine(crate); crate.add(lid); combine(lid);
  for(const group of [gate,tunnelGate])group.traverse(child=>{if(child.isMesh)child.castShadow=true;});
  const tint = new T.Color();
  const lightLevels=[.86,.48,.42,.103], ambientColors=[0xc7d8e7,0x739d8c,0xa8757e,0x778a98], emergency=[0xffbb71,0x7cc592,0xe06464,0x9fafbf];
  function update(state,dt,quality,observer) {
    const below=state.floor==='underbelly';
    surfaceRoot.visible=!below;underbelly.visible=below;
    for(const [group,x,z] of cellGroups)group.visible=Math.hypot(x-state.x,z-state.z)<13.8;
    const blend=1-Math.exp(-3.7*dt),mode=state.lighting,level=lightLevels[mode]*(below?.54:1);
    ambient.intensity=T.MathUtils.lerp(ambient.intensity,(quality==='low'?1.58:1.2)*level,blend);
    ambient.color.lerp(tint.setHex(ambientColors[mode]),blend);
    for(const material of floorMaterials.values())material.lightMapIntensity=T.MathUtils.lerp(material.lightMapIntensity,mode===3?.09:mode===0?.82:.39,blend);
    fill.position.set(state.x-3,10,state.z+5);fill.target.position.set(state.x,0,state.z);
    fill.intensity=T.MathUtils.lerp(fill.intensity,(quality==='low'?1.42:1.1)*level,blend);
    const sourceFloor=below?'underbelly':'surface';
    const activeLamps=lamps.filter(entry=>entry.zone!=='powered'&&(entry.zone==='underbelly'?'underbelly':'surface')===sourceFloor)
      .sort((a,b)=>a.light.position.distanceToSquared({x:state.x,y:1.2,z:state.z})-b.light.position.distanceToSquared({x:state.x,y:1.2,z:state.z}));
    const available=mode===3?0:quality==='low'?2:3;
    for(const entry of lamps){
      if(entry.zone==='powered')continue;
      entry.light.visible=activeLamps.indexOf(entry)>=0&&activeLamps.indexOf(entry)<available;
      entry.light.intensity=T.MathUtils.lerp(entry.light.intensity,entry.power*(mode===3?0:mode===0?1:.70),blend);
      entry.light.color.lerp(mode===0?entry.color:tint.setHex(emergency[mode]),blend);
    }
    poweredLight.visible=!below&&state.generator&&mode!==3&&Math.hypot(state.x+4.5,state.z+3.5)<6;
    poweredLight.intensity=T.MathUtils.lerp(poweredLight.intensity,state.generator&&mode!==3?6:0,blend);
    indicatorMat.emissive.setHex(state.generator&&observer.generator?0x52db83:0xdc3412);
    indicatorMat.emissiveIntensity=mode===3?.08:1.05;
    indicatorMat.color.setHex(state.generator&&observer.generator?0x3ab56d:0x8b2b16);
    const luminous=mode===3?.022:mode===0?1.4:.78;
    palette.amber.emissiveIntensity=T.MathUtils.lerp(palette.amber.emissiveIntensity,luminous,blend);
    palette.amber.emissive.lerp(tint.setHex(emergency[mode]),blend);
    palette.white.emissiveIntensity=T.MathUtils.lerp(palette.white.emissiveIntensity,mode===0?1.5:mode===3?0:.17,blend);
    palette.cyan.emissiveIntensity=mode===3?.012:.8;
    warm.opacity=T.MathUtils.lerp(warm.opacity,mode===3?0:mode===0?.30:.14,blend);
    halo.opacity=T.MathUtils.lerp(halo.opacity,mode===3?0:mode===0?.27:.15,blend);
    pale.opacity=T.MathUtils.lerp(pale.opacity,mode===3?0:mode===0?.35:.14,blend);
    warm.color.lerp(tint.setHex(mode===0?0xd27732:emergency[mode]),blend);
    pale.color.lerp(tint.setHex(mode===0?0xdcaa6b:emergency[mode]),blend);
    halo.color.lerp(tint.setHex(mode===0?0xe38b46:emergency[mode]),blend);
    tunnelGate.position.y=T.MathUtils.lerp(tunnelGate.position.y,state.tunnelGate?2.31:0,Math.min(1,dt*3.7));
    gate.position.y=T.MathUtils.lerp(gate.position.y,state.gate?2.65:0,Math.min(1,dt*5.5));
    lid.rotation.x=T.MathUtils.lerp(lid.rotation.x,observer.crate&&(state.crate==='open'||state.crate==='burning'&&state.searched)?-1.22:0,Math.min(1,dt*7));
    caseMat.color.setHex(observer.crate&&state.crate==='burned'?0x292523:0xe1b2a0); lidMat.color.copy(caseMat.color);
    switchLever.rotation.x=T.MathUtils.lerp(switchLever.rotation.x,mode*.19,blend);
  }
  const ray = new T.Ray(), direction = new T.Vector3(), hit=new T.Vector3();
  function occlude(camera,focus,dt,floor) {
    direction.subVectors(focus,camera.position); const distance=direction.length(); direction.normalize();
    ray.set(camera.position,direction);
    for(const entry of occluders){
      if(entry.floor!==floor)continue;
      entry.group.visible=entry.bounds.distanceToPoint(focus)<15;
      if(!entry.group.visible)continue;
      const obstructed=ray.intersectBox(entry.bounds,hit)&&hit.distanceTo(camera.position)<distance;
      const foreground=entry.bounds.distanceToPoint(focus)<2.55&&
        entry.bounds.getCenter(hit).sub(focus).dot(direction)<-.28;
      entry.desired=obstructed?.10:foreground?.33:1;
      entry.opacity=T.MathUtils.lerp(entry.opacity,entry.desired,1-Math.exp(-8*dt));
      if(Math.abs(entry.opacity-entry.desired)<.015)entry.opacity=entry.desired;
      for(const mesh of entry.mats){
        const material=mesh.material;
        const faded=entry.opacity<.98;
        material.transparent=faded;
        material.depthWrite=!faded;
        material.opacity=faded?entry.opacity:1;
      }
      entry.group.renderOrder=entry.opacity<.98?2:0;
    }
  }
  return {architecture,solids,walls,tunnelSolids,tunnelWalls,update,occlude};
}
