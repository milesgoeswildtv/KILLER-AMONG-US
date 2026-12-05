import { canAct, downed, recover, standing } from '../health.js';
import { GATES, xy } from './geometry.js';
import { clearAbandoned, fullPower, roomCount, roomOpen } from './network.js';
import { detectMarkers } from './signatures.js';
import { held, releaseItem } from './items.js';

export const aliveSurvivors = state => state.players.filter(player => player.role === 'Survivor' && canAct(player));
export const maxMP = (state, player, config) => config.movement[state.lockdown][player.role];
export const nextRefresh = (state, config) => state.startedAt + (state.cycle + 1) * config.refreshMs;
export const shutdownAt = (state, config) => Math.min(state.startedAt + config.naturalMs,
  state.firstFullPowerAt === null ? Infinity : state.firstFullPowerAt + config.graceMs);

export function beginLockdown(state, outcome, now, config) {
  if (state.lockdown !== 'pre') return;
  const prior = state.lockdown;
  state.lockdown = outcome;
  state.lockdownAt = now;
  state.deadline = Math.min(state.startedAt + config.absoluteMs, now + config.allowance[outcome]);
  for (const player of state.players) if (standing(player)) {
    player.mp = Math.max(0, player.mp + config.movement[outcome][player.role] - config.movement[prior][player.role]);
  }
}

export function refresh(state, config) {
  for (const player of state.players) {
    player.mp = standing(player) ? maxMP(state, player, config) : downed(player) ? config.downedMovement : 0;
    player.ap = canAct(player) ? config.actions.general : 0;
    player.kap = standing(player) && player.role === 'Killer' ? config.actions.restricted : 0;
    player.signatureUsed = false;
    player.spentMovement = false;
    player.resting = false;
    player.yelled = false;
    player.crawled = false;
    if (player.statusEffects) player.statusEffects = player.statusEffects.filter(effect => !effect.untilRefresh);
    if (player.manual && player.ap < player.manual.cost) player.manual = null;
  }
}

export function eliminate(state, player, cause) {
  player.dead = true;
  player.deaths++;
  player.hp = player.mp = player.ap = player.kap = 0;
  player.route = player.manual = player.downUntil = null;
  player.feedback = cause === 'lockout' ? 'Lockout eliminated everyone still inside.' : 'You were eliminated.';
  for (const item of held(state, player)) releaseItem(state, player, item, 'dropped');
}

export function finish(state, now, config) {
  if (!aliveSurvivors(state).length || now >= state.deadline) {
    for (const player of aliveSurvivors(state)) eliminate(state, player, 'lockout');
    state.phase = 'finished';
    state.finishedAt = now;
    state.finishReason = now >= state.deadline ? 'lockout' : 'resolved';
  }
}

export function canEnter(state, board, config, player, next) {
  const from = board.roomAt(player.floor, player.position), to = board.roomAt(player.floor, next);
  return !to || to === 'casino' || from === to || roomCount(state, to, board) < config.roomMaximum;
}

export function step(state, player, next, timestamp, config, board) {
  if (!canAct(player) || player.mp < 1 || !board.neighbors(state, player.floor, player.position,
    room => roomOpen(state, room)).includes(next) || !canEnter(state, board, config, player, next)) {
    player.route = null;
    player.feedback = 'Route stopped. Choose another destination or wait for resources.';
    return;
  }
  const [x, y] = xy(player.position), [tx, ty] = xy(next);
  player.facing = tx > x ? 'E' : tx < x ? 'W' : ty > y ? 'S' : 'N';
  player.position = next;
  player.trace.push({ serial: ++player.stepSerial, tile: next });
  if (player.trace.length > 12) player.trace.shift();
  player.mp--;
  player.spentMovement = true;
  if (downed(player)) player.crawled = true;
  player.route.tiles.shift();
  if (player.route.tiles.length && player.mp) player.route.nextAt = timestamp + config.stepMs;
  else player.route = null;

  const trap = standing(player) && state.traps.find(entry => entry.floor === player.floor && entry.tile === next &&
    player.role === 'Survivor');
  if (trap) {
    state.traps = state.traps.filter(entry => entry !== trap);
    player.hp = Math.max(0, player.hp - config.trap.damage);
    player.feedback = player.hp ? 'A trap injured you.' : 'A trap put you down.';
    if (!player.hp) {
      player.route = player.manual = null;
      player.mp = Math.min(player.mp, config.downedMovement);
      player.downUntil = timestamp + config.downedMs;
      player.downedByTrap = true;
    }
  }
  detectMarkers(state, player, board, config);
  clearAbandoned(state, config, board);
}

export function revive(state, player, by, config) {
  recover(player, config.reviveHp);
  player.position = by.position;
  player.floor = by.floor;
  player.downedByTrap = false;
  player.downUntil = null;
  player.trace = [];
  player.feedback = 'You were revived at Afterhours. Your resources return at the next refresh.';
  player.radioSince = state.radio.next;
}

export function alarmAt(state, config) {
  if (state.phase !== 'playing') return undefined;
  const fixed = [state.deadline, nextRefresh(state, config)];
  if (!state.shutdown) fixed.push(shutdownAt(state, config));
  return Math.min(...fixed, ...Object.values(state.gates).map(gate => gate.until ?? Infinity),
    ...state.players.flatMap(player => [player.downUntil, player.manual?.end, player.route?.nextAt]
      .filter(value => value != null)));
}

export function advance(state, config, board, now) {
  let changed = false;
  let time;
  while ((time = alarmAt(state, config)) !== undefined && time <= now) {
    changed = true;
    if (time >= state.deadline) {
      finish(state, time, config);
      break;
    }
    // Expired deadlines precede requests at the same timestamp. Scheduled
    // movements at that timestamp resolve in stable roster order.
    if (!state.shutdown && time === shutdownAt(state, config)) {
      if (state.lockdown === 'pre') beginLockdown(state, 'killer', time, config);
      state.shutdown = true;
      for (const gate of Object.values(state.gates)) Object.assign(gate, { state: 'open', until: null });
      for (const player of state.players) player.manual = null;
    }
    if (time === nextRefresh(state, config)) {
      state.cycle++;
      refresh(state, config);
    }
    for (const gate of Object.values(state.gates)) if (time === gate.until) {
      gate.state = gate.state === 'closing' ? 'closed' : 'open';
      gate.until = null;
    }
    for (const player of state.players) {
      if (time === player.downUntil) {
        if (player.downedByTrap && player.role === 'Survivor' && !state.kills.includes(player.id)) state.kills.push(player.id);
        eliminate(state, player, 'injury');
        if (state.kills.length >= config.killThreshold) beginLockdown(state, 'killer', time, config);
        clearAbandoned(state, config, board);
      }
      if (time === player.manual?.end) {
        const job = player.manual;
        player.manual = null;
        if (!standing(player) || player.ap < job.cost) continue;
        player.ap -= job.cost;
        player.feedback = 'Emergency release complete.';
      }
      if (time === player.route?.nextAt) step(state, player, player.route.tiles[0], time, config, board);
    }
    finish(state, time, config);
  }
  return changed;
}

export function beginManual(state, player, gate, now, duration, cost) {
  Object.assign(gate, { state: 'manual override', since: now, until: now + duration });
  player.manual = { gate: gate.id, end: gate.until, cost };
}

export function cancelManual(state, player) {
  const gate = state.gates[player.manual.gate];
  if (gate.state === 'manual override') Object.assign(gate, { state: 'closed', until: null });
  player.manual = null;
}

export function updatePower(state, now) {
  if (fullPower(state) && state.firstFullPowerAt === null) state.firstFullPowerAt = now;
}

export const startingGates = () => Object.fromEntries(GATES.map(({ id }) => [id, { id, state: 'open', until: null }]));
