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
