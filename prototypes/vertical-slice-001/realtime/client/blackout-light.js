import * as T from 'three';
import { ROOMS } from '../shared/world.js';

const doors=['control','after','kitchen','office'];
const areas=doors.map(id=>{
  const {x1,z1,x2,z2}=ROOMS.find(room=>room.id===id).rect;
  const bounds=[x1,z1,x2,z2].map(n=>n.toFixed(4)).join(',');
  return `if (insideSectorRoom(p, vec4(${bounds}))) open = uDoors[${doors.indexOf(id)}];`;
}).join('\n');

export function blackoutLighting(enabled){
  const active={value:0},surface={value:0},quarters={value:new T.Vector4()},rooms={value:new T.Vector4()};
  const tint={value:new T.Color(0xf4d8ac)};
  function material(meshMaterial){
    if(!enabled)return;
    const fixture=meshMaterial.isMeshBasicMaterial;
    meshMaterial.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{uBlackout:active,uSurface:surface,uQuarters:quarters,uDoors:rooms,uPowerTint:tint});
      shader.vertexShader=`varying vec2 vSectorXZ;\n`+shader.vertexShader.replace('#include <project_vertex>',`
        vec4 sectorPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sectorPos = instanceMatrix * sectorPos;
        #endif
        vSectorXZ = (modelMatrix * sectorPos).xz;
        #include <project_vertex>
      `);
      shader.fragmentShader=`
        varying vec2 vSectorXZ;
        uniform float uBlackout;
        uniform float uSurface;
        uniform vec4 uQuarters;
        uniform vec4 uDoors;
        uniform vec3 uPowerTint;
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
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        if (uBlackout > 0.5) {
          float power = sectorLight(vSectorXZ);
          ${fixture?'outgoingLight *= 0.04 + power * 0.75;':
      'outgoingLight += diffuseColor.rgb * uPowerTint * power * 0.49;'}
        }
        #include <opaque_fragment>
      `);
    };
    meshMaterial.customProgramCacheKey=()=>fixture?'blackout-fixture':'blackout-material';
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
  return {material,update};
}
