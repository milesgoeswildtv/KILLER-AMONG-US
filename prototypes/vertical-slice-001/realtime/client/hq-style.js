import { FLOORS, contains, roomAt } from '../shared/world.js';

// Surface profiles use the room IDs from the canonical gameplay blueprint.
export const HQ_STYLE={
  vault:{floor:'stone',wall:'steel',finish:'steel',light:[1,.72,.43]},
  control:{floor:'concrete',wall:'steel',finish:'steel',light:[.88,.83,.74]},
  high:{floor:'marble',wall:'wood',finish:'leather',light:[1,.59,.37]},
  after:{floor:'marble',wall:'wood',finish:'leather',light:[1,.49,.59]},
  casino:{floor:'marble',wall:'wood',finish:'felt',light:[1,.62,.44]},
  kitchen:{floor:'tile',wall:'tile',finish:'steel',light:[.84,.93,1]},
  workshop:{floor:'concrete',wall:'concrete',finish:'steel',light:[1,.73,.41]},
  office:{floor:'marble',wall:'wood',finish:'wood',light:[1,.67,.40]},
  back:{floor:'concrete',wall:'concrete',finish:'steel',light:[1,.76,.50]},
  gallery:{floor:'stone',wall:'concrete',finish:'steel',light:[.91,.77,.55]},
  underbelly:{floor:'concrete',wall:'concrete',finish:'steel',light:[0,0,0]},
};

export function wallSide(floor,wall) {
  const alongX=wall.axis==='x';
  const center=(wall.from+wall.to)*.5;
  const x=alongX?center:wall.at, z=alongX?wall.at:center;
  const nx=alongX?0:1, nz=alongX?1:0;
  const inside=FLOORS[floor].rectangles.some(r=>contains(r,x+nx*.18,z+nz*.18))?1:-1;
  const room=roomAt(floor,x+inside*nx*.18,z+inside*nz*.18)??(floor==='L0'?'gallery':'underbelly');
  return {x,z,nx:nx*inside,nz:nz*inside,room};
}

export const lightBounds=[0,0,78,73];
export function hqFixture(wall) {
  if(wall.to-wall.from<2.55)return null;
  const side=wallSide('L0',wall);
  // Vault and Workshop already have authored fixtures and independent bakes.
  if(side.room==='vault'||side.room==='workshop')return null;
  const {x,z,nx,nz,room}=side;
  return {x:x+nx*.17,z:z+nz*.17,nx,nz,room,color:HQ_STYLE[room].light};
}
