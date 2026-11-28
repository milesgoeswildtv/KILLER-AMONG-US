import { playerAbility } from './abilities.js';
import { damage, standing } from './health.js';
import { canSee } from './visibility.js';

export function canPlaceTrap(state, player, config) {
  return player.role === 'Killer' && player.trapStock > 0 && state.traps.length < config.trap.maxActive &&
    !state.traps.some(trap => trap.tile === player.position) &&
    (config.trap.allowedAtHatch || player.position !== config.hatchTile);
}

export function placeTrap(state, player, board, config) {
  const variation = playerAbility(config, player);
  state.traps.push({ owner: player.id, tile: player.position, damage: variation?.trap?.damage ?? config.trap.damage });
  player.trapStock--;
  player.feedback = 'Trap armed.';
  recordWitnesses(state, player, board, config, 'trapPlacement');
}

export function recordWitnesses(state, player, board, config, kind) {
  for (const witness of state.players) {
    if (witness === player || !canSee(state, witness, player.position, board, config)) continue;
    witness.observations.push({ kind, player: player.id, turn: state.completedTurns + 1 });
    if (witness.observations.length > config.privateNotices) witness.observations.shift();
  }
}

export function moveThroughTraps(state, player, path, config) {
  const traversed = [];
  for (const tile of path) {
    traversed.push(tile);
    player.position = tile;
    if (player.role !== 'Survivor' || !standing(player)) continue;
    const index = state.traps.findIndex(trap => trap.tile === tile);
    if (index < 0) continue;
    const [trap] = state.traps.splice(index, 1);
    damage(player, trap.damage, state.completedTurns, config);
    break;
  }
  return traversed;
}
