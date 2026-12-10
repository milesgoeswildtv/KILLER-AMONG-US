import { SURFACE_REGIONS, TUNNEL_REGIONS, SURFACE_GATE, HATCHES, floorGate, gateIsOpen } from './layout.js';

export const TUNING = Object.freeze({
  walk: 2.5, sprint: 4, injured: .75, down: .25, radius: .29,
  step: 1 / 60, acceleration: 16, repair: 4.4, search: 1.8, ignition: 2.15, burn: 13, reach: 1.43,
});
export const TARGETS = [
  { id: 'generator', label: 'Generator SW', x: -4.4, z: -3.8, useX: -4.4, useZ: -2.93, height: 1.93 },
  { id: 'crate', label: 'Supply case', x: -2.83, z: 2.38, useX: -2.83, useZ: 1.61, height: 1.15 },
  { id: 'switch', label: 'Power switch', x: 1.76, z: -2.65, useX: 1.12, useZ: -2.65, height: 1.75 },
  { id: 'gate', label: 'Security gate', x: 4.75, z: -5.15, useX: 4.75, useZ: -4.22, height: 2.15 },
];
const gateBound=SURFACE_GATE;
for(const [hatch, positions] of Object.entries(HATCHES)){
  for(const [floor,position] of Object.entries(positions)){
    TARGETS.push({id:'hatch',hatch,floor,...position,label:floor==='surface'?'Maintenance hatch':'Return to headquarters',height:.55});
  }
}
TARGETS.push({id:'tunnelGate',floor:'underbelly',label:'Service gate',x:4.75,z:-14,useX:4.75,useZ:-13.12,height:1.4});
export const LIGHTING = ['NORMAL POWER', 'SURVIVOR ADVANTAGE', 'KILLER ADVANTAGE', 'BLACKOUT'];
export function createState() {
  return {
    floor:'surface', tunnelGate:false, aim:null, x: -1.67, z: .95, vx: 0, vz: 0, facing: -.4, health: 'healthy', elapsed: 0, lighting: 0,
    flashlight: false, generator: false, gate: false, crate: 'closed', searched: false,
    burnTime: 0, selected: 0, inventory: ['Flashlight', 'Lighter', null, null], action: null, ready: true,
  };
}
export function inside(x, z, b, radius = 0) {
  return x > b.minX - radius && x < b.maxX + radius && z > b.minZ - radius && z < b.maxZ + radius;
}
function positionAllowed(x,z,state) {
  const regions=state.floor==='underbelly'?TUNNEL_REGIONS:SURFACE_REGIONS;
  return regions.some(region=>inside(x,z,region));
}
function blocked(x, z, state, solids) {
  return !positionAllowed(x,z,state) || solids.some(b => inside(x, z, b, TUNING.radius)) ||
    (!gateIsOpen(state) && inside(x,z,floorGate(state),TUNING.radius));
}
export function worldAxes(x, y, yaw) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return [x * cos - y * sin, -x * sin - y * cos];
}
export function segmentHits(x, z, toX, toZ, b) {
  let near = 0, far = 1;
  for (const [p, d, min, max] of [[x, toX - x, b.minX, b.maxX], [z, toZ - z, b.minZ, b.maxZ]]) {
    if (Math.abs(d) < .00001) {
      if (p < min || p > max) return false;
      continue;
    }
    const a = (min - p) / d, c = (max - p) / d;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (near > far) return false;
  }
  return true;
}
export function lineClear(x, z, toX, toZ, walls, gate, gateWall=gateBound) {
  if (!gate && gateWall && segmentHits(x,z,toX,toZ,gateWall)) return false;
  return !walls.some(b => segmentHits(x, z, toX, toZ, b));
}
export function nearest(state, walls) {
  let best = null, distance = TUNING.reach;
  const gate=floorGate(state);
  for(const item of TARGETS) {
    if((item.floor??'surface')!==state.floor)continue;
    const target=(item.id==='gate'||item.id==='tunnelGate')&&state.z<gate.minZ
      ? {...item,useZ:gate.minZ-.84}
      : item;
    const d = Math.hypot(state.x - target.useX, state.z - target.useZ);
    if (d >= distance || !lineClear(state.x, state.z, target.useX,target.useZ,walls,gateIsOpen(state),gate)) continue;
    best = target;
    distance = d;
  }
  return best;
}
export function promptFor(state, target) {
  if (!target) return '';
  switch (target.id) {
    case 'generator': return state.generator ? 'Generator online' : 'Repair generator';
    case 'crate': return state.crate === 'burned' ? 'Supply case burned' : state.crate === 'burning' ? 'Supply case burning' : state.searched ? 'Supply case searched' : 'Search supply case';
    case 'switch': return 'Cycle emergency lighting';
    case 'gate': return state.gate ? 'Close security gate' : 'Open security gate';
    case 'tunnelGate': return state.tunnelGate ? 'Close service gate' : 'Open service gate';
    case 'hatch': return state.floor==='surface'?'Descend into the Underbelly':'Climb to headquarters';
  }
}
function begin(state, kind, duration, target = null) {
  const travel = target ? Math.hypot(state.x - target.useX, state.z - target.useZ) : 0;
  const approach = travel > .065 ? travel / TUNING.walk : 0;
  state.action = { kind, duration, time: 0, target, approach, approachTime: 0, startX: state.x, startZ: state.z };
  if (target && approach === 0) state.facing = Math.atan2(target.x - target.useX, target.z - target.useZ);
  state.vx = state.vz = 0;
}
export function command(state, name, walls, emit = () => {}) {
  if (name === 'flash') {
    state.flashlight = !state.flashlight;
    emit('flash');
    return;
  }
  if (name === 'moveIntent') {
    if (state.action) { state.action = null; emit('Interrupted'); }
    return;
  }
  if (state.health === 'down' && name!=='interact') return;
  if (name.startsWith('slot')) {
    state.selected = Number(name.at(-1));
    if (state.inventory[state.selected] === 'Health Pack' && state.health === 'injured' && !state.action) {
      begin(state, 'heal', 1.45);
    }
    return;
  }
  if (state.action) {
    if (name === 'interact') { state.action = null; emit('Interrupted'); }
    return;
  }
  const target = nearest(state, walls);
  if (!target) {
    if (name === 'ability') emit('Approach the supply case to ignite it.');
    return;
  }
  if (name === 'ability') {
    if (target.id === 'crate' && (state.crate === 'closed' || state.crate === 'open')) {
      begin(state, 'ignite', TUNING.ignition, target);
      emit('lighter');
    } else emit('No eligible supply case in reach.');
    return;
  }
  if (name !== 'interact'||state.health==='down'&&!['hatch','gate','tunnelGate'].includes(target.id))return;
  switch (target.id) {
    case 'generator': if (!state.generator) { begin(state, 'repair', TUNING.repair, target); emit('repair'); } break;
    case 'crate': if (state.crate === 'closed') { begin(state, 'search', TUNING.search, target); emit('search'); } break;
    case 'switch': begin(state, 'switch', .62, target); break;
    case 'gate': begin(state, 'gate', .7, target); break;
    case 'tunnelGate': begin(state,'tunnelGate',.82,target); break;
    case 'hatch': begin(state,'hatch',.72,target); break;
  }
}
export function step(state, input, yaw, seconds, solids, emit = () => {}) {
  state.elapsed += seconds;
  if (state.crate === 'burning') {
    state.burnTime += seconds;
    if (state.burnTime >= TUNING.burn) state.crate = 'burned';
  }
  const active = state.action;
  if (active && Math.hypot(input.x, input.y) > .1) {
    state.action = null;
    emit('Interrupted');
  }
  if (state.action) {
    if (active.target && active.approachTime < active.approach) {
      active.approachTime = Math.min(active.approach, active.approachTime + seconds);
      const t = active.approachTime / active.approach;
      const x = active.startX + (active.target.useX - active.startX) * t;
      const z = active.startZ + (active.target.useZ - active.startZ) * t;
      if (blocked(x, z, state, solids)) {
        state.action = null;
        state.vx = state.vz = 0;
        emit('Move closer to the interaction point.');
        return;
      }
      state.vx = (x - state.x) / seconds;
      state.vz = (z - state.z) / seconds;
      state.facing = Math.atan2(state.vx,state.vz);
      state.x = x;
      state.z = z;
      if (t === 1) {
        state.vx = state.vz = 0;
        state.facing = Math.atan2(active.target.x - active.target.useX, active.target.z - active.target.useZ);
      }
      return;
    }
    active.time += seconds;
    if (active.kind === 'ignite' && active.time >= .83 && !active.lit) {
      active.lit = true;
      emit('light-lighter');
    }
    if (active.time < active.duration) return;
    state.action = null;
    switch (active.kind) {
      case 'repair': state.generator = true; emit('powered'); break;
      case 'search':
        state.crate = 'open';
        state.searched = true;
        state.inventory[2] = 'Health Pack';
        emit('loot');
        break;
      case 'ignite': state.crate = 'burning'; state.burnTime = 0; emit('ignited'); break;
      case 'switch': state.lighting = (state.lighting + 1) % LIGHTING.length; emit('switch'); break;
      case 'gate': state.gate = !state.gate; emit('gate'); break;
      case 'tunnelGate': state.tunnelGate=!state.tunnelGate;emit('tunnelGate');break;
      case 'hatch': {
        state.floor=state.floor==='surface'?'underbelly':'surface';
        const arrival=HATCHES[active.target.hatch][state.floor];
        state.x=arrival.useX;state.z=arrival.useZ;state.aim=null;
        emit('hatch');
        break;
      }
      case 'heal': state.health = 'healthy'; state.inventory[2] = null; emit('heal'); break;
    }
    return;
  }
  const magnitude = Math.hypot(input.x, input.y);
  const scale = (state.health === 'down' ? TUNING.down : state.health === 'injured' ? TUNING.injured : 1) * (input.sprint && state.health !== 'down' ? TUNING.sprint : TUNING.walk);
  const [x, z] = worldAxes(input.x / Math.max(1, magnitude), input.y / Math.max(1, magnitude), yaw);
  const response = 1 - Math.exp(-TUNING.acceleration * seconds);
  state.vx += (x * scale - state.vx) * response;
  state.vz += (z * scale - state.vz) * response;
  if(!magnitude&&Math.hypot(state.vx,state.vz)<.10){state.vx=0;state.vz=0;}
  const nextX = state.x + state.vx * seconds;
  if (!blocked(nextX, state.z, state, solids)) state.x = nextX;
  else state.vx = 0;
  const nextZ = state.z + state.vz * seconds;
  if (!blocked(state.x, nextZ, state, solids)) state.z = nextZ;
  else state.vz = 0;
  if (magnitude > .04) state.facing = Math.atan2(x, z);
}
