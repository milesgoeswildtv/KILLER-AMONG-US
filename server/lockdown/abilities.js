export const playerAbility = (config, player) => config.abilities[player.character]?.[player.role] ?? null;

export function movementAllowance(config, player, die) {
  if (!die || player.hp === 0) return die;
  const bonus = playerAbility(config, player)?.movement?.bonus ?? 0;
  return Math.max(1, die + bonus);
}
