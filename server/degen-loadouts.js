import { GameError } from './lobby.js';
import { rosterById } from '../prototypes/vertical-slice-001/realtime/shared/roster.js';
import {
  checkedLoadout, defaultProfile, loadoutRoles, matchmakingLoadouts, profileCatalog,
} from '../prototypes/vertical-slice-001/realtime/shared/loadouts.js';

export function loadoutAccount(env, identity, local) {
  return env.IDENTITY.getByName(`dkc:loadouts:${local ? 'local' : 'network'}:${identity.subject}`);
}

export function readProfile(storage, subject) {
  const defaults = defaultProfile(subject);
  const row = storage.sql.exec('SELECT data FROM degen_profile WHERE id = 1').toArray()[0];
  if (!row) return defaults;
  const stored = JSON.parse(row.data);
  for (const [character, roles] of Object.entries(stored.loadouts ?? {})) {
    if (rosterById.has(character)) Object.assign(defaults.loadouts[character], roles);
  }
  return { ...defaults, revision: stored.revision ?? 0, equipped: { ...defaults.equipped, ...stored.equipped }, progress: stored.progress ?? {} };
}

export function editLoadout(profile, data) {
  const { character, role, action } = data;
  if (profile.revision !== data.revision) throw new GameError('Your loadouts changed. Reload and try again.', 409);
  if (!rosterById.has(character) || !loadoutRoles.includes(role)) throw new GameError('Select a valid Degen and role.', 400);
  if (action === 'save') {
    const loadout = checkedLoadout(character, role, data.loadout, profile.progress);
    if (!loadout) throw new GameError('This skin or perk is unavailable for that loadout.', 400);
    profile.loadouts[character][role] = loadout;
  } else if (action === 'equip') {
    if (!checkedLoadout(character, role, profile.loadouts[character][role], profile.progress)) {
      throw new GameError('Save a valid loadout before equipping this Degen.', 409);
    }
    profile.equipped[role] = character;
  } else throw new GameError('Unknown loadout action.', 400);
  profile.revision++;
  return profile;
}

export function updateProfile(storage, subject, data) {
  return storage.transactionSync(() => {
    const profile = editLoadout(readProfile(storage, subject), data);
    storage.sql.exec('INSERT OR REPLACE INTO degen_profile VALUES (1, ?)', JSON.stringify(profile));
    return profile;
  });
}

// Internal milestone ingestion. No HTTP route allows clients to call this.
export function recordPerkProgress(storage, subject, eventId, increments) {
  if (typeof eventId !== 'string' || !eventId || eventId.length > 160 ||
    !Object.entries(increments).every(([metric, value]) => /^[a-z][a-z0-9_.-]{0,47}$/.test(metric) &&
      Number.isSafeInteger(value) && value > 0)) throw new GameError('Invalid progress event.', 400);
  return storage.transactionSync(() => {
    const profile = readProfile(storage, subject);
    storage.sql.exec('CREATE TABLE IF NOT EXISTS degen_progress_events (id TEXT PRIMARY KEY)');
    if (storage.sql.exec('SELECT 1 FROM degen_progress_events WHERE id = ?', eventId).toArray().length) return profile;
    for (const [metric, amount] of Object.entries(increments)) {
      const previous = Object.hasOwn(profile.progress, metric) ? profile.progress[metric] : 0;
      profile.progress[metric] = Math.min(Number.MAX_SAFE_INTEGER, previous + amount);
    }
    profile.revision++;
    storage.sql.exec('INSERT INTO degen_progress_events VALUES (?)', eventId);
    storage.sql.exec('INSERT OR REPLACE INTO degen_profile VALUES (1, ?)', JSON.stringify(profile));
    return profile;
  });
}

export const profileView = profile => ({
  revision: profile.revision, equipped: profile.equipped, loadouts: profile.loadouts, perks: profileCatalog(profile),
});
export const queueSelection = (storage, subject) => matchmakingLoadouts(readProfile(storage, subject));
