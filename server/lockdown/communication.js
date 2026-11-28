import { requireRule } from '../lobby.js';
import { canAct, standing } from './health.js';
import { hasItem } from './inventory.js';
import { bearing, canSee, distressArea } from './visibility.js';

function checkedText(value, limit) {
  const text = typeof value === 'string' ? value.trim() : '';
  requireRule(text.length > 0 && text.length <= limit, `Enter up to ${limit} characters.`, 400);
  return text;
}

export const radioEligible = player => canAct(player) && hasItem(player, 'walkie');

export function sendRadio(state, player, message, config, now) {
  requireRule(radioEligible(player), 'A Walkie is required for this channel.', 403);
  requireRule(player.lastRadio === null || now - player.lastRadio >= config.radio.cooldownMs, 'Wait before sending another message.', 429);
  const text = checkedText(message, config.radio.length);
  state.radio.messages.push({ id: state.radio.nextId++, player: player.id, text });
  if (state.radio.messages.length > config.radio.keep) state.radio.messages.shift();
  player.lastRadio = now;
}

export function leaveNote(state, player, message, config) {
  const text = checkedText(message, config.note.length);
  state.notes.push({ id: state.notes.length + 1, tile: player.position, text });
  player.notesWritten++;
  player.feedback = 'You left a note here.';
}

export function yell(state, player, board, config) {
  const area = distressArea(state, player.position, board, config.distressRange);
  for (const recipient of state.players) {
    if (recipient === player || !standing(recipient) || !area.has(recipient.position)) continue;
    recipient.distress.push({ direction: bearing(recipient.position, player.position), turn: state.completedTurns + 1 });
    if (recipient.distress.length > config.privateNotices) recipient.distress.shift();
  }
  player.feedback = 'You called for help.';
}

export function communicationView(state, player, board, config) {
  return {
    radio: radioEligible(player) ? state.radio.messages.filter(message => message.id >= player.radioSince) : null,
    notes: state.notes.filter(note => canSee(state, player, note.tile, board, config, config.note.range)),
    distress: canAct(player) ? player.distress : [],
  };
}
