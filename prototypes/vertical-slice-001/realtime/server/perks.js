import { productionPerks, perkTiers } from '../shared/loadouts.js';
import { perkChannels, perkMatches } from '../shared/perk-effects.js';
import { roleKey } from '../shared/roster.js';

const operations = new Set(['add', 'multiply']);

export function initializePerks(player, registry = productionPerks) {
  delete player.perkRuntime;
  const role = roleKey(player.role);
  for (const tier of perkTiers) {
    const perk = registry.get(player.loadout?.[tier]);
    if (!perk || perk.tier !== tier || perk.character !== player.character || !perk.roles.includes(role)) continue;
    const { passive = [], triggered = [] } = perk.effects[role] ?? {};
    const balance = modifiers => modifiers.map(({ parameter, ...modifier }) => {
      const value = parameter === undefined ? modifier.value : perk.balance?.[parameter];
      if (!Object.hasOwn(perkChannels, modifier.channel) || !operations.has(modifier.operation) || !Number.isFinite(value)) {
        throw new Error('Invalid modifier for perk ' + perk.id);
      }
      return { ...modifier, value };
    });
    (player.perkRuntime ??= []).push({
      id: perk.id, cooldown: perk.cooldown, duration: perk.duration, charges: perk.charges,
      stacking: perk.stacking, maxStacks: perk.maxStacks ?? 1, activation: perk.activation?.[role],
      passive: balance(passive), triggered: balance(triggered), activations: [], count: 0, readyAt: 0,
    });
  }
}

export function emitPerkEvent(state, player, event, context) {
  if (!player?.perkRuntime) return;
  for (const entry of player.perkRuntime) {
    if (entry.activation?.event !== event || entry.readyAt > state.now ||
      entry.charges !== null && entry.count >= entry.charges ||
      !perkMatches(state,player,entry.activation.when,context)) continue;
    entry.activations = entry.activations.filter(until => until > state.now);
    if (entry.stacking === 'exclusive' && entry.activations.length ||
      entry.stacking === 'stack' && entry.activations.length >= entry.maxStacks) continue;
    const until = state.now + entry.duration;
    if (entry.stacking === 'stack') entry.activations.push(until);
    else entry.activations = [until];
    entry.count++;
    entry.readyAt = state.now + entry.cooldown;
  }
}
