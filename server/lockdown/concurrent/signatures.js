import { requireRule } from '../../lobby.js';
import { classRegistry } from '../classes.js';
import { canAct, downed, recover, standing } from '../health.js';
import { bearing, openRay } from '../visibility.js';
import { xy } from './geometry.js';
import { gap, roomOpen } from './network.js';

export const signature = player => classRegistry[player.character];

export function signatureTargets(state, player, config, reachable) {
  if (!config.healingSignatures || !standing(player) || player.signatureUsed || player.manual) return [];
  const id = signature(player)?.id;
  if (id === 'greatlegs') return state.players.filter(seat => downed(seat) && reachable(seat));
  if (id === 'squeaky' && player.ap === config.actions.general && !player.spentMovement && !player.route) {
    return state.players.filter(seat => standing(seat) && seat.hp < config.hp && reachable(seat));
  }
  return [];
}

export function applyHealing(state, player, target, config, reachable) {
  const recipient = signatureTargets(state, player, config, reachable).find(seat => seat.id === target);
  requireRule(recipient, 'Choose an eligible signature target.');
  recover(recipient, recipient.hp + 1);
  recipient.downUntil = null;
  recipient.downedByTrap = false;
  player.signatureUsed = true;
  recipient.feedback = signature(player).signature.name + ' restored one HP.';
  if (signature(player).id === 'squeaky') {
    player.mp = player.ap = 0;
    player.resting = true;
  }
}

export const canMark = (state, player, config) => standing(player) && config.remnant &&
  signature(player)?.id === 'highsmokezz' && state.cycle >= (player.markerAvailableAt ?? 0);

export function placeMarker(state, player, config) {
  requireRule(canMark(state, player, config), 'Surveillance marker is unavailable.');
  requireRule(player.ap > 0, 'No general AP remains this cycle.');
  player.ap--;
  player.remnant = { floor: player.floor, tile: player.position };
  player.markerAvailableAt = state.cycle + config.remnant.cooldown;
  player.feedback = 'Surveillance marker set.';
}

export function detectMarkers(state, mover, board, config) {
  if (!config.remnant) return;
  for (const owner of state.players) {
    const marker = owner.remnant;
    if (owner === mover || !canAct(owner) || marker?.floor !== mover.floor ||
      gap(marker.tile, mover.position) > config.remnant.range) continue;
    const edges = { neighbors: tile => board.neighbors(state, mover.floor, tile, room => roomOpen(state, room), { sight: true }) };
    if (!openRay(state, edges, xy(marker.tile), xy(mover.position))) continue;
    owner.remnant = null;
    owner.observations.push({ name: mover.character, direction: bearing(marker.tile, mover.position), cycle: state.cycle });
    if (owner.observations.length > config.privateNotices) owner.observations.shift();
  }
}
