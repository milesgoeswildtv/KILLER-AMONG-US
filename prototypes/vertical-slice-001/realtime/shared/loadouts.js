import { roster, rosterById } from './roster.js';

export const loadoutRoles = Object.freeze(['survivor', 'killer']);
export const perkTiers = Object.freeze(['minor', 'major']);
export function skinOptions(character, role) {
  const variant = rosterById.get(character)?.variants[role];
  return variant ? [{ id: 'standard', name: 'Standard' }, ...(variant.skins ?? [])] : [];
}
export const standardLoadout = () => ({ skin: 'standard', minor: null, major: null });

// An entry is a reserved content slot until an approved definition is assigned.
export const perkSlots = Object.freeze(roster.flatMap(({ id: character }) =>
  perkTiers.flatMap(tier => Array.from({ length: tier === 'minor' ? 3 : 2 }, (_, index) =>
    Object.freeze({ id: `${character}:${tier}:${index + 1}`, character, tier }),
  )),
));

export function createPerkRegistry(definitions = []) {
  const slots = new Map(perkSlots.map(slot => [slot.id, slot]));
  const registry = new Map();
  for (const definition of definitions) {
    const slot = slots.get(definition.id);
    const { roles, name, description, icon, effects, cooldown, duration, charges, stacking } = definition;
    if (!slot || registry.has(definition.id) || !roles?.length || !roles.every(role => loadoutRoles.includes(role)) ||
      !name || !description || !icon || !effects || ![cooldown, duration].every(value => Number.isFinite(value) && value >= 0) ||
      !(charges === null || Number.isSafeInteger(charges) && charges > 0) ||
      !['refresh', 'exclusive', 'stack'].includes(stacking)) throw new Error('Invalid perk definition: ' + definition.id);
    registry.set(definition.id, Object.freeze({ ...definition, ...slot }));
  }
  return registry;
}

export const productionPerks = createPerkRegistry();

export function perkUnlocked(definition, progress = {}) {
  return (definition.unlock ?? []).every(({ metric, minimum }) =>
    Object.hasOwn(progress, metric) && Number.isFinite(progress[metric]) && progress[metric] >= minimum,
  );
}

export function profileCatalog(profile, registry = productionPerks) {
  return [...registry.values()].map(({ id, character, tier, roles, name, description, icon, unlock }) =>
    ({ id, character, tier, roles, name, description, icon, unlock, unlocked: perkUnlocked({ unlock }, profile.progress) }));
}

function defaultCharacter(subject, role) {
  let index = role === 'killer' ? 7 : 0;
  for (const letter of subject) index = (index * 31 + letter.codePointAt(0)) >>> 0;
  return roster[index % roster.length].id;
}

export function defaultProfile(subject) {
  return {
    revision: 0,
    equipped: Object.fromEntries(loadoutRoles.map(role => [role, defaultCharacter(subject, role)])),
    loadouts: Object.fromEntries(roster.map(({ id }) => [id,
      Object.fromEntries(loadoutRoles.map(role => [role, standardLoadout()])),
    ])),
    progress: {},
  };
}

export function checkedLoadout(character, role, value, progress, registry = productionPerks) {
  if (!loadoutRoles.includes(role) || !skinOptions(character, role).some(skin => skin.id === value?.skin)) return null;
  const loadout = { skin: value.skin };
  for (const tier of perkTiers) {
    const id = value[tier];
    if (id !== null) {
      const perk = registry.get(id);
      if (!perk || perk.character !== character || perk.tier !== tier || !perk.roles.includes(role) || !perkUnlocked(perk, progress)) return null;
    }
    loadout[tier] = id;
  }
  return loadout;
}

export function matchmakingLoadouts(profile) {
  const selection = {};
  for (const role of loadoutRoles) {
    const character = profile.equipped[role];
    const loadout = checkedLoadout(character, role, profile.loadouts[character]?.[role], profile.progress);
    if (!loadout) return null;
    selection[role] = { character, ...loadout };
  }
  return selection;
}
