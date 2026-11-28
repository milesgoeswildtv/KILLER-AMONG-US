import { STATIONS } from './config.js';

const inputs = {
  vault: ['vault'], high: ['high'], workshop: ['workshop'], back: ['back'],
  after: ['vault', 'workshop'], control: ['vault', 'high'], kitchen: ['high', 'back'],
  office: ['workshop', 'back'], casino: Object.keys(STATIONS),
};

export const createPower = () => ({ restored: [], disruptedUntil: {} });
export const stationRestored = (power, room) => power.restored.includes(room);

export function restoreStation(power, room) {
  if (!Object.hasOwn(STATIONS, room) || stationRestored(power, room)) return false;
  power.restored.push(room);
  return true;
}

export function roomPower(power, room) {
  const sources = inputs[room];
  return sources ? 100 * sources.filter(station => stationRestored(power, station)).length / sources.length : 0;
}

export function operational(power, room, turn) {
  return roomPower(power, room) === 100 && (power.disruptedUntil[room] ?? 0) <= turn;
}

export function viewPower(power, turn) {
  const rooms = Object.fromEntries(Object.keys(inputs).map(room => [room, {
    percent: roomPower(power, room), operational: operational(power, room, turn),
  }]));
  return { percent: rooms.casino.percent, rooms, quadrants: Object.fromEntries(Object.entries(STATIONS)
    .map(([room, quadrant]) => [quadrant, operational(power, room, turn)])) };
}

const circuits = ['after', 'control', 'kitchen', 'office'].map(room => inputs[room]);

export function stationSecured(power, room) {
  return circuits.some(pair => pair.includes(room) && pair.every(input => stationRestored(power, input)));
}

export function sabotageStation(power, room) {
  if (!stationRestored(power, room) || stationSecured(power, room)) return false;
  power.restored.splice(power.restored.indexOf(room), 1);
  return true;
}

export const createOperations = () => Object.fromEntries(Object.keys(STATIONS).map(room => [room, {
  progress: 0, operators: [], cycle: null,
}]));

export const hasOperatorSlot = (operation, config) => operation.operators.length < config.perCycle.length - 1;

export function startOperation(operation, playerId, config) {
  if (!hasOperatorSlot(operation, config) || operation.operators.includes(playerId)) return false;
  operation.operators.push(playerId);
  operation.cycle ??= { anchor: playerId, started: true, eligible: [playerId] };
  return true;
}

export function leaveOperation(operation, playerId) {
  if (!operation.operators.includes(playerId)) return;
  operation.operators = operation.operators.filter(id => id !== playerId);
  if (!operation.operators.length) {
    operation.progress = 0;
    operation.cycle = null;
  } else if (operation.cycle.anchor === playerId) {
    operation.cycle = { anchor: operation.operators[0], started: false, eligible: [] };
  } else {
    operation.cycle.eligible = operation.cycle.eligible.filter(id => id !== playerId);
  }
}

export function advanceOperations(state, playerId, generator) {
  for (const [room, operation] of Object.entries(state.operations)) {
    if (operation.cycle?.anchor !== playerId) continue;
    const { started, eligible } = operation.cycle;
    if (started) operation.progress += generator.perCycle[eligible.length];
    if (operation.progress >= generator.units) {
      restoreStation(state.power, room);
      Object.assign(operation, { progress: 0, operators: [], cycle: null });
    } else {
      operation.cycle = { anchor: playerId, started: true, eligible: [...operation.operators] };
    }
  }
}
