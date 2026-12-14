import * as T from 'three';
import { ROOMS, lineClear } from '../shared/world.js';
import { BLACKOUT_RULES } from '../shared/config.js';

const doors=['control','after','kitchen','office'];
const areas=doors.map(id=>{
  const {x1,z1,x2,z2}=ROOMS.find(room=>room.id===id).rect;
  const bounds=[x1,z1,x2,z2].map(n=>n.toFixed(4)).join(',');
  return `if (insideSectorRoom(p, vec4(${bounds}))) open = uDoors[${doors.indexOf(id)}];`;
}).join('\n');

export function blackoutLighting(enabled){
  const active={value:0},surface={value:0},quarters={value:new T.Vector4()},rooms={value:new T.Vector4()};
  const tint={value:new T.Color(0xf4d8ac)};
  const lamp={value:new T.Vector4()};
  const range={value:new Float32Array(17)};
  const limit=Math.acos(BLACKOUT_RULES.flashConeCos);
  const target={};
  let lastAt=-Infinity,lastId,lastAim=-99;
  function lightSurface(source,world,at,direction){
    if(!source){lamp.value.w=0;lastId=null;return;}
    const origin=lamp.value;
    if(source.id===lastId&&at-lastAt<145&&Math.hypot(source.x-origin.x,source.z-origin.y)<.075&&
       Math.abs(direction-lastAim)<.025)return;
    lamp.value.set(source.x,source.z,direction,1);
    target.floor=source.floor;
    for(let i=0;i<range.value.length;i++){
      const angle=direction+(i/8-1)*limit,dx=Math.sin(angle),dz=Math.cos(angle);
      let start=.075,end=Math.min(BLACKOUT_RULES.flashRange,8.5);
      for(let step=0;step<8;step++){
        const middle=(start+end)*.5;
        target.x=source.x+dx*middle;target.z=source.z+dz*middle;
        if(lineClear(world,source,target))start=middle;
        else end=middle;
      }
      range.value[i]=Math.max(0,start-.125);
    }
    lastAt=at;lastId=source.id;lastAim=direction;
  }
  const signatures=new WeakMap();
  function material(meshMaterial,config={}){
    if(!enabled)return;
    const fixture=meshMaterial.isMeshBasicMaterial;
    const {bake,baked=0,floor=false,hero=false,beam=false}=config;
    const reflectBeam=beam||Boolean(bake);
    signatures.set(meshMaterial,config);
    meshMaterial.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{uBlackout:active,uSurface:surface,uQuarters:quarters,uDoors:rooms,uPowerTint:tint});
      if(bake)shader.uniforms.uShopBake={value:bake};
      if(reflectBeam)Object.assign(shader.uniforms,{uSurfaceLamp:lamp,uLightReach:range});
      shader.vertexShader=`varying vec2 vSectorXZ; varying float vSectorY;\n`+shader.vertexShader.replace('#include <project_vertex>',`
        vec4 sectorPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sectorPos = instanceMatrix * sectorPos;
        #endif
        vec3 sectorWorld = (modelMatrix * sectorPos).xyz;
        vSectorXZ = sectorWorld.xz;
        vSectorY = sectorWorld.y;
        #include <project_vertex>
      `);
      shader.fragmentShader=`
        varying vec2 vSectorXZ;
        varying float vSectorY;
        uniform float uBlackout;
        uniform float uSurface;
        uniform vec4 uQuarters;
        uniform vec4 uDoors;
        uniform vec3 uPowerTint;
        ${bake?'uniform sampler2D uShopBake;':''}
        ${reflectBeam?`uniform vec4 uSurfaceLamp;
        uniform float uLightReach[17];
        float floorBounce() {
          if (uSurfaceLamp.w < .5) return 0.;
          vec2 gap = vSectorXZ - uSurfaceLamp.xy;
          float distanceToLamp = length(gap);
          float delta = atan(gap.x,gap.y) - uSurfaceLamp.z;
          delta = atan(sin(delta),cos(delta));
          float width = ${limit.toFixed(6)};
          if (abs(delta) >= width || distanceToLamp >= 8.5) return 0.;
          float spoke = (delta / width + 1.) * 8.;
          float stopAt = min(uLightReach[int(floor(spoke))],uLightReach[int(ceil(spoke))]);
          float visible = 1. - smoothstep(max(.001,stopAt-.32),max(.002,stopAt),distanceToLamp);
          float penumbra = 1. - smoothstep(width*.19,width,abs(delta));
          float decay = smoothstep(.12,.48,distanceToLamp) * (1.-smoothstep(.70,7.2,distanceToLamp));
          return visible * penumbra * decay * (1.-smoothstep(.18,2.1,vSectorY));
        }`:''}
        bool insideSectorRoom(vec2 p, vec4 bounds) {
          return all(greaterThanEqual(p, bounds.xy)) && all(lessThanEqual(p, bounds.zw));
        }
        float sectorLight(vec2 p) {
          float open = 1.0;
          ${areas}
          float quadrant = p.y < 30.5 ? (p.x < 32.5 ? uQuarters.x : uQuarters.y)
            : (p.x < 32.5 ? uQuarters.z : uQuarters.w);
          return quadrant * open * uSurface;
        }
      `+shader.fragmentShader;
      if(bake){
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`
          #include <lights_fragment_end>
          if (uBlackout > .5) {
            reflectedLight.indirectSpecular *= sectorLight(vSectorXZ);
          }
        `);
      }
      if(floor)shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 linePosition=abs(fract(vSectorXZ/1.2+.5)-.5);
        float joints=smoothstep(.474,.497,max(linePosition.x,linePosition.y));
        diffuseColor.rgb*=1.-.22*joints;
      `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        if (uBlackout > 0.5) {
          float power = sectorLight(vSectorXZ);
          ${hero?'outgoingLight += vec3(.012,.014,.016) + diffuseColor.rgb * vec3(.18,.19,.20);':''}
          ${fixture?'outgoingLight *= 0.025 + power * 0.73;':bake?
      `float volume = texture2D(uShopBake, clamp((vSectorXZ-vec2(5.,42.5))/vec2(17.,11.),0.,1.)).r;
          outgoingLight += diffuseColor.rgb * mix(vec3(.70,.83,.88),uPowerTint,volume) *
            power * (0.10 + volume * ${baked.toFixed(3)});`:
      'outgoingLight += diffuseColor.rgb * uPowerTint * power * 0.49;'}
          ${reflectBeam?`outgoingLight += diffuseColor.rgb * ${bake?'vec3(.61,.47,.28)':'vec3(.68,.55,.37)'} * floorBounce();`:''}
        }
        #include <opaque_fragment>
      `);
    };
    meshMaterial.customProgramCacheKey=()=>fixture?'blackout-fixture':`blackout-material:${Boolean(bake)}:${baked}:${floor}:${hero}:${beam}`;
  }
  function update(state,floor){
    active.value=state?.blackout?1:0;
    surface.value=floor==='L0'?1:0;
    if(!active.value)return;
    const power=state.quadrants??{};
    quarters.value.set(+!!power.NW,+!!power.NE,+!!power.SW,+!!power.SE);
    rooms.value.set(...doors.map(id=>+!!state.rooms?.[id]));
    tint.value.setHex(state.contracted?0xf09c81:0xf4d8ac);
  }
  return {material,update,lightSurface,clone(source,target){material(target,signatures.get(source));}};
}
