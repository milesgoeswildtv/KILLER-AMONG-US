import * as T from 'three';
import { ROOMS, lineClear } from '../shared/world.js';
import { BLACKOUT_RULES } from '../shared/config.js';
import { lightBounds } from './hq-style.js';

const doors=['control','after','kitchen','office'];
const sectors=['NW','NE','SW','SE'];
const areas=doors.map(id=>{
  const {x1,z1,x2,z2}=ROOMS.find(room=>room.id===id).rect;
  const bounds=[x1,z1,x2,z2].map(n=>n.toFixed(4)).join(',');
  return `if (insideSectorRoom(p, vec4(${bounds}))) open = uDoors[${doors.indexOf(id)}];`;
}).join('\n');

export function blackoutLighting(enabled){
  const active={value:0},surface={value:0},quarters={value:new T.Vector4()},rooms={value:new T.Vector4()};
  const tint={value:new T.Color(0xf4d8ac)};
  const reflection={value:1};
  const lamp={value:new T.Vector4()};
  const lampForward={value:new T.Vector2()};
  const lampLevel={value:0};
  const supply=new Float32Array(4);
  let match;
  const range={value:new Float32Array(17)};
  const limit=Math.acos(BLACKOUT_RULES.flashConeCos);
  const spread=Math.sin(limit);
  const target={};
  let lastAt=-Infinity,lastId,lastAim=-99,lastTopology,lastFloor;
  function lightSurface(source,world,at,direction,projected=false){
    lampLevel.value=projected?1:0;
    if(!source){lamp.value.w=0;lastId=null;return false;}
    const origin=lamp.value;
    if(source.id===lastId&&source.floor===lastFloor&&world.opticsTopology===lastTopology&&at-lastAt<145&&
       Math.hypot(source.x-origin.x,source.z-origin.y)<.075&&Math.abs(direction-lastAim)<.025)return false;
    lamp.value.set(source.x,source.z,0,1);
    lampForward.value.set(Math.sin(direction),Math.cos(direction));
    target.floor=source.floor;
    for(let i=0;i<range.value.length;i++){
      const angle=direction+Math.asin((i/8-1)*spread),dx=Math.sin(angle),dz=Math.cos(angle);
      let start=0,end=BLACKOUT_RULES.flashRange;
      for(let step=0;step<7;step++){
        const middle=(start+end)*.5;
        target.x=source.x+dx*middle;target.z=source.z+dz*middle;
        if(lineClear(world,source,target))start=middle;
        else end=middle;
      }
      range.value[i]=Math.max(0,start-.125);
    }
    lastAt=at;lastId=source.id;lastAim=direction;lastTopology=world.opticsTopology;lastFloor=source.floor;
    return true;
  }
  function sampleReach(offset){
    const spoke=8*(1+Math.sin(offset)/spread);
    return Math.min(range.value[Math.max(0,Math.floor(spoke))],range.value[Math.min(16,Math.ceil(spoke))]);
  }
  const signatures=new WeakMap();
  function material(meshMaterial,config={}){
    if(!enabled)return;
    const fixture=meshMaterial.isMeshBasicMaterial;
    const {bake,baked=0,floor=false,hero=false,beam=false,vaultBake=false,switched=false,
      finishAttributes=false,hq,worldTiles=0,sheen=1,border}=config;
    const reflectBeam=!fixture;
    // Vault materials are only assigned to surfaces in the NW quadrant.
    const powerAtSurface=vaultBake?'uQuarters.x * uSurface':'sectorLight(vSectorXZ)';
    signatures.set(meshMaterial,config);
    meshMaterial.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{uBlackout:active,uSurface:surface,uQuarters:quarters,uDoors:rooms,uPowerTint:tint});
      if(bake)shader.uniforms.uShopBake={value:bake};
      if(hq)Object.assign(shader.uniforms,{uHqBake:{value:hq},uHqSheen:{value:sheen},uHqReflection:reflection});
      if(worldTiles)shader.uniforms.uWorldTiles={value:worldTiles};
      if(border)shader.uniforms.uHqBorder={value:border};
      if(reflectBeam)Object.assign(shader.uniforms,{uSurfaceLamp:lamp,uLampForward:lampForward,uLampLevel:lampLevel,uLightReach:range});
      shader.vertexShader=`varying vec2 vSectorXZ; varying float vSectorY;\n`+shader.vertexShader.replace('#include <project_vertex>',`
        vec4 sectorPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sectorPos = instanceMatrix * sectorPos;
        #endif
        vec3 sectorWorld = (modelMatrix * sectorPos).xyz;
        vSectorXZ = sectorWorld.xz;
        vSectorY = sectorWorld.y;
        ${worldTiles?`
        vec3 projectionNormal = normal;
        #ifdef USE_INSTANCING
          projectionNormal = mat3(instanceMatrix) * projectionNormal;
        #endif
        projectionNormal = abs(mat3(modelMatrix)*projectionNormal);
        vec2 surfaceUv = (projectionNormal.y > .001 ? sectorWorld.xz :
          projectionNormal.x > projectionNormal.z ? sectorWorld.zy : sectorWorld.xy) * uWorldTiles;
        #ifdef USE_MAP
          vMapUv = surfaceUv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = surfaceUv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = surfaceUv;
        #endif
        #ifdef USE_METALNESSMAP
          vMetalnessMapUv = surfaceUv;
        #endif
        `:''}
        #include <project_vertex>
      `);
      if(worldTiles)shader.vertexShader='uniform float uWorldTiles;\n'+shader.vertexShader;
      shader.fragmentShader=`
        varying vec2 vSectorXZ;
        varying float vSectorY;
        uniform float uBlackout;
        uniform float uSurface;
        uniform vec4 uQuarters;
        uniform vec4 uDoors;
        uniform vec3 uPowerTint;
        ${bake?'uniform sampler2D uShopBake;':''}
        ${hq?'uniform sampler2D uHqBake; uniform float uHqSheen; uniform float uHqReflection;':''}
        ${border?'uniform vec4 uHqBorder;':''}
        ${reflectBeam?`uniform vec4 uSurfaceLamp;
        uniform vec2 uLampForward;
        uniform float uLampLevel;
        uniform float uLightReach[17];
        float beamFalloff() {
          if (uSurfaceLamp.w < .5) return 0.;
          vec2 gap = vSectorXZ - uSurfaceLamp.xy;
          float distanceToLamp = length(gap);
          if (distanceToLamp >= ${BLACKOUT_RULES.flashRange.toFixed(2)} || dot(gap,uLampForward) <= 0.) return 0.;
          float lateral = (gap.x*uLampForward.y-gap.y*uLampForward.x) / max(.01,distanceToLamp);
          float across = lateral / ${spread.toFixed(6)};
          if (abs(across) >= 1.) return 0.;
          float spoke = (across + 1.) * 8.;
          float stopAt = min(uLightReach[int(floor(spoke))],uLightReach[int(ceil(spoke))]);
          float visible = 1. - smoothstep(max(.001,stopAt-.33),max(.002,stopAt+.095),distanceToLamp);
          float core = 1. - smoothstep(.19,1.,abs(across));
          float reach = mix(8.2,${BLACKOUT_RULES.flashRange.toFixed(2)},uLampLevel);
          float decay = smoothstep(.12,.48,distanceToLamp) * (1.-smoothstep(.80,reach,distanceToLamp));
          float height = mix(1.-smoothstep(.13,1.55,vSectorY),1.-smoothstep(.8,2.1,vSectorY),uLampLevel);
          return visible * core * decay * height;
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
      if(finishAttributes){
        shader.vertexShader='attribute vec2 vaultFinish; varying vec2 vVaultFinish;\n'+shader.vertexShader
          .replace('#include <begin_vertex>','#include <begin_vertex>\nvVaultFinish = vaultFinish;');
        shader.fragmentShader='varying vec2 vVaultFinish;\n'+shader.fragmentShader
          .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor = min(1., roughnessFactor * vVaultFinish.x);')
          .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor = vVaultFinish.y;');
      }
      if(vaultBake||hq){
        // Three's direct-light loop can run the full BRDF for fragments outside a
        // point or spot volume. These contributions are already zero.
        const directLighting=T.ShaderChunk.lights_fragment_begin.replaceAll(
          'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
          'if (directLight.visible && dot(geometryNormal, directLight.direction) > 0.0) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
        );
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',directLighting);
      }
      if(bake){
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`
          #include <lights_fragment_end>
          if (uBlackout > .5) {
            reflectedLight.indirectSpecular *= ${powerAtSurface};
          }
        `);
      }
      if(floor)shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 linePosition=abs(fract(vSectorXZ/1.2+.5)-.5);
        float joints=smoothstep(.474,.497,max(linePosition.x,linePosition.y));
        diffuseColor.rgb*=1.-.22*joints;
        ${border?`
        vec2 edge = min(vSectorXZ-uHqBorder.xy, uHqBorder.zw-vSectorXZ);
        float borderDistance = min(edge.x,edge.y);
        float bands = 1.-smoothstep(.008,.023,min(abs(borderDistance-.41),abs(borderDistance-.55)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.31,.181,.071), bands);
        `:''}
      `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        if (uBlackout > 0.5) {
          float power = ${powerAtSurface};
          ${hero?'outgoingLight += vec3(.012,.014,.016) + diffuseColor.rgb * vec3(.18,.19,.20);':''}
          ${fixture?`float delay = fract(floor(vSectorXZ.x*.37)*.21 + floor(vSectorXZ.y*.31)*.13)*.38;
          outgoingLight *= ${switched?'0.':'0.025'} + smoothstep(delay,1.,power)*.73;`:bake?
      vaultBake?`if (power > 0.) {
          vec4 supply = texture2D(uShopBake, clamp((vSectorXZ-vec2(5.,5.))/vec2(12.,10.),0.,1.));
          vec2 direction = supply.ba * 2. - 1.;
          vec3 key = normalize(vec3(direction.x,.55,direction.y));
          vec3 surfaceNormal = inverseTransformDirection(normal,viewMatrix);
          vec3 halfVector = normalize(key + inverseTransformDirection(normalize(vViewPosition),viewMatrix));
          float facing = max(0.,dot(surfaceNormal,key));
          float glint = pow(max(0.,dot(surfaceNormal,halfVector)),mix(52.,5.,roughnessFactor));
          vec3 metalTint = mix(vec3(.042), diffuseColor.rgb, metalnessFactor);
          outgoingLight += power * (diffuseColor.rgb * vec3(1.,.75,.54)
            * (.12 + supply.r * ${baked.toFixed(3)} * (.52 + .48 * facing))
            + metalTint * vec3(1.,.74,.49) * supply.r * glint * (.20 + .55 * facing)
            ${floor?'+ vec3(.70,.39,.19) * supply.g * (.056 + diffuseColor.r * .14)':''});
          }`:
      `float volume = texture2D(uShopBake, clamp((vSectorXZ-vec2(5.,42.5))/vec2(17.,11.),0.,1.)).r;
          outgoingLight += diffuseColor.rgb * mix(vec3(.70,.83,.88),uPowerTint,volume) *
            power * (0.10 + volume * ${baked.toFixed(3)});`:
      hq?`if (power > 0.) {
          vec4 located = texture2D(uHqBake, clamp((vSectorXZ-vec2(${lightBounds.slice(0,2).map(n=>n.toFixed(1)).join(',')}))
            /vec2(${lightBounds.slice(2).map(n=>n.toFixed(1)).join(',')}), 0., 1.));
          vec3 wash = located.rgb;
          float gloss = 1. - roughnessFactor;
          outgoingLight += power * (diffuseColor.rgb * (.32 * uPowerTint + wash * (1.12 + uHqSheen * .55))
            + wash * wash * gloss * uHqSheen * uHqReflection * ${floor?'max(0.,located.a-.018)*gloss*.47':'.031'});
        }`:
      'outgoingLight += diffuseColor.rgb * uPowerTint * power * 0.49;'}
          ${reflectBeam?`if (${beam||bake?'true':'uLampLevel > .5'}) {
            float beamStrength = beamFalloff();
            outgoingLight += diffuseColor.rgb * vec3(.78,.66,.49) * beamStrength * mix(.66,1.75,uLampLevel);
            ${(vaultBake||hq)&&floor?`outgoingLight += vec3(.89,.76,.51) * beamStrength * beamStrength *
              (.14 + diffuseColor.r * .1) * (1. - roughnessFactor);`:''}
          }`:''}
        }
        #include <opaque_fragment>
      `);
    };
    meshMaterial.customProgramCacheKey=()=>fixture?'blackout-fixture:'+switched:`blackout-material:${Boolean(bake)}:${baked}:${floor}:${hero}:${beam}:${vaultBake}:${finishAttributes}:${!!hq}:${!!worldTiles}:${!!border}`;
  }
  function update(state,floor,dt=0){
    active.value=state?.blackout?1:0;
    surface.value=floor==='L0'?1:0;
    if(!active.value)return;
    const first=state.matchId!==match;
    match=state.matchId;
    for(let i=0;i<sectors.length;i++){
      const powered=state.quadrants?.[sectors[i]];
      supply[i]=!powered?0:first?1:Math.min(1,supply[i]+dt*1.85);
    }
    quarters.value.fromArray(supply);
    rooms.value.set(+!!state.rooms?.control,+!!state.rooms?.after,+!!state.rooms?.kitchen,+!!state.rooms?.office);
    tint.value.setHex(state.contracted?0xf09c81:0xf4d8ac);
  }
  return {material,update,lightSurface,sampleReach,
    reflections(mode){reflection.value=mode==='matte'?.15:mode==='high'?1.35:1;},
    clone(source,target){material(target,signatures.get(source));},
  };
}
