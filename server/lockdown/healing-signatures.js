import { requireRule } from '../lobby.js';
import { classRegistry } from './classes.js';
import { downed, recover, standing } from './health.js';
import { adjacent, canSee } from './visibility.js';

export function signatureTargets(state, player, board, config) {
  if (!config.healingSignatures || !standing(player) || player.signatureUsed) return [];
  const id = classRegistry[player.character]?.id;
  const reachable = other => adjacent(state, board, player.position, other.position) &&
    canSee(state, player, other.position, board, config);
  if (id === 'greatlegs') return state.players.filter(other => other.role === 'Survivor' && downed(other) && reachable(other));
  if (id === 'squeaky' && !state.acted && !state.movementSpent) {
    return state.players.filter(other => standing(other) && other.hp < config.hp &&
      (other === player || reachable(other)));
  }
  return [];
}

export function useHealingSignature(state, player, target, board, config) {
  const recipient = signatureTargets(state, player, board, config).find(other => other.id === target);
  requireRule(recipient, 'Choose an eligible target for your signature ability.');
  recover(recipient, recipient.hp + 1);
  player.signatureUsed = true;
  const recovered = classRegistry[player.character].id === 'greatlegs';
  recipient.feedback = recovered ? 'Party’s Not Over restored you to 1 HP.' : 'Rest Assured restored one HP.';
  return !recovered;
}
