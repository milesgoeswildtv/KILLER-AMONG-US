export const canAct = player => !player.dead && !player.escaped;
export const standing = player => canAct(player) && player.hp > 0;
export const downed = player => canAct(player) && player.hp === 0;
export const revivable = player => player.dead && player.deaths === 1;

export function startingHealth(config) {
  return { hp: config.hp, downedRemaining: null, downedAt: null, deaths: 0, dead: false, escaped: false };
}

export function damage(player, amount, turn, config) {
  if (!standing(player)) return false;
  player.hp = Math.max(0, player.hp - amount);
  if (player.hp === 0) {
    player.downedRemaining = config.downedTurns;
    player.downedAt = turn;
    player.feedback = 'A trap put you down. You can yell or crawl on your next turn.';
  } else player.feedback = 'A trap injured you.';
  return true;
}

export function recover(player, hp) {
  player.hp = hp;
  player.dead = false;
  player.downedRemaining = null;
  player.downedAt = null;
}

export function expireDowned(state, current, config) {
  const candidates = config.downedClock === 'own' ? [current] : state.players;
  for (const player of candidates) {
    if (!downed(player) || player.downedAt >= state.completedTurns) continue;
    if (--player.downedRemaining > 0) continue;
    player.dead = true;
    player.deaths++;
    player.feedback = revivable(player) ? 'You died. A Survivor may revive you at powered Afterhours.' : 'Your second death is permanent.';
    player.distress = [];
    player.observations = [];
    player.radioSince = state.radio.nextId;
  }
}
