// Gameplay supplies context and base values. Only the server installs effects.
export const perkChannels = Object.freeze({
  movement: [0, 4], damage: [0, 2], healing: [0, 2], reviveHP: [1, 2],
  cooldown: [0, 3600], statusDuration: [0, 3600], interactionSpeed: [.05, 10],
  itemCharges: [1, 10], generatorSpeed: [.05, 10], doorDuration: [0, 3600],
  tunnelDuration: [0, 3600], flashlightRange: [0, 40], detectionRange: [0, 40],
  noise: [0, 3], abilityDuration: [0, 3600], downDuration: [0, 3600],
});

export function perkMatches(state, player, conditions = {}, context = {}) {
  const phase = state.outcome ? 'lockdown' : state.rules.blackout ? 'blackout' : state.phase;
  const actual = { ...context, phase, role: player.role, health: player.health, floor: player.floor };
  return Object.entries(conditions).every(([name, expected]) =>
    Array.isArray(expected) ? expected.includes(actual[name]) : actual[name] === expected,
  );
}

export function perkValue(state, player, channel, base, context) {
  if (!player?.perkRuntime?.length) return base;
  let value = base, changed = false;
  for (const entry of player.perkRuntime) {
    const groups = [entry.passive, ...entry.activations.filter(until => until > state.now).map(() => entry.triggered)];
    for (const group of groups) for (const effect of group) {
      if (effect.channel !== channel || !perkMatches(state, player, effect.when, context)) continue;
      value = effect.operation === 'add' ? value + effect.value : value * effect.value;
      changed = true;
    }
  }
  if (!changed) return base;
  const [min,max] = perkChannels[channel];
  return Math.min(max, Math.max(min, value));
}
