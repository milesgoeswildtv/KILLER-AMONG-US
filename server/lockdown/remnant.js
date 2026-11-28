import { regionAt } from './ceremony.js';
import { classRegistry } from './classes.js';
import { canAct } from './health.js';
import { coords, openRay } from './visibility.js';

export function canPlaceMarker(player, config) {
  return Boolean(config.remnant && classRegistry[player.character]?.id === 'highsmokezz' &&
    (player.markerAvailableAt ?? 0) <= player.ownTurns);
}

export function placeMarker(player, config) {
  player.remnantMarker = player.position;
  player.markerAvailableAt = player.ownTurns + config.remnant.cooldown;
  player.feedback = 'Surveillance marker set.';
}

export function detectMarkers(state, mover, path, board, config) {
  if (!config.remnant) return;
  for (const owner of state.players) {
    if (owner === mover || !canAct(owner) || !owner.remnantMarker) continue;
    const marker = owner.remnantMarker;
    const [x, y] = coords(marker);
    if (!path.some(tile => {
      const [tx, ty] = coords(tile);
      return Math.abs(tx - x) + Math.abs(ty - y) <= config.remnant.range &&
        openRay(state, board, [x, y], [tx, ty]);
    })) continue;
    owner.remnantMarker = null;
    owner.observations.push({ kind: 'remnant', player: mover.id, region: regionAt(marker, board),
      turn: state.completedTurns + 1 });
    if (owner.observations.length > config.privateNotices) owner.observations.shift();
  }
}
