import { ROOMS } from '../config.js';
import { requireRule } from '../lobby.js';
import { canAct, revivable } from './health.js';

export function regionAt(tile, board) {
  const room = board.roomAt(tile);
  if (room) return ROOMS[room];
  const [x, y] = tile.split(',').map(Number);
  const side = x <= 12 ? 'West' : x >= 24 ? 'East' : 'Central';
  const section = y <= 11 ? 'north' : y >= 23 ? 'south' : 'mid-level';
  return `${side} hall · ${section}`;
}

export function submitIdentity(state, player, target) {
  requireRule(!state.ceremony.revealed && !Object.hasOwn(state.ceremony.submissions, player.id) &&
    state.players.some(candidate => candidate.id === target && candidate !== player), 'Choose an eligible player.');
  state.ceremony.submissions[player.id] = target;
  player.feedback = 'Your submission is sealed.';
}

export function beginReveal(state, config, now) {
  const ceremony = state.ceremony;
  if (!ceremony || ceremony.revealed) return false;
  const required = state.players.filter(player => player.role === 'Survivor' && (canAct(player) || revivable(player)));
  if (!required.length || !required.every(player => Object.hasOwn(ceremony.submissions, player.id))) return false;
  const killer = state.players.find(player => player.role === 'Killer');
  ceremony.correct = required.filter(player => ceremony.submissions[player.id] === killer.id).map(player => player.id);
  ceremony.revealed = killer.id;
  ceremony.remaining = Math.max(0, state.deadline - now);
  state.phase = 'reveal';
  state.deadline = now + config.ceremony.pauseMs;
  state.epoch++;
  return true;
}

export function resumeAfterReveal(state, now) {
  state.phase = 'turn';
  state.deadline = now + state.ceremony.remaining;
  state.ceremony.remaining = null;
  state.epoch++;
}

export function viewReveal(state, me, board) {
  const ceremony = state.ceremony;
  if (!ceremony?.revealed) return null;
  const killer = state.players.find(player => player.id === ceremony.revealed);
  const region = canAct(me) && ceremony.correct.includes(me.id) ? regionAt(killer.position, board) : null;
  return { killer: killer.id, region };
}
