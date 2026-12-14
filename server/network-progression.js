const source = 'killer-among-us';
const subject = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const outboxPrefix = 'netw-progress:';
export const retryMs = 30_000;

// Project only terminal facts from the server's BLACKOUT match state.
export function progressionEvents(state) {
  if (state.phase !== 'finished' || !state.rules.blackout ||
      !['Survivors', 'Killer'].includes(state.winner) ||
      !Number.isFinite(state.endedAt) || !Number.isFinite(state.startedAt) ||
      state.endedAt - state.startedAt < 90) return [];
  const humans = state.players.filter(player => !player.bot && subject.test(player.subject)
    && Number.isFinite(player.seenAt) && player.seenAt >= state.endedAt - state.rules.reconnect);
  if (humans.length < 3) return [];

  return humans.flatMap(player => {
    const won = player.role === 'Killer' ? state.winner === 'Killer' : state.winner === 'Survivors';
    const outcomes = ['match_completed', won ? 'match_won' : 'match_lost'];
    if (won) outcomes.push(player.role === 'Killer' ? 'killer_victory' : 'survivor_victory');
    if (player.role === 'Survivor' && player.health === 'ESCAPED') outcomes.push('survivor_escaped');
    return outcomes.map(outcome => event(state.matchId, player.subject, outcome, state.endedAt * 1000, 'blackout'));
  });
}

function event(match, player, outcome, occurredAt, mode) {
  return {
    version: 1, source, type: source + '.' + outcome,
    id: match + ':' + player + ':' + outcome, match, player,
    occurred_at: new Date(Math.round(occurredAt)).toISOString(), metadata: { mode },
  };
}

export function lockdownProgressionEvents(state, seen) {
  if (state.phase !== 'finished' || !['lockout', 'resolved'].includes(state.finishReason) ||
      !Number.isFinite(state.finishedAt) || !Number.isFinite(state.startedAt) ||
      !subject.test(state.matchId) || state.finishedAt - state.startedAt < 90_000) return [];
  const participants = state.players.filter(player => !player.bot && subject.test(player.subject)
    && seen.get(player.subject) >= state.finishedAt - 45_000);
  return participants.length < 3 ? [] : participants.map(player =>
    event(state.matchId, player.subject, 'match_completed', state.finishedAt, 'lockdown-v3'));
}

export function progressionEndpoint(env, mode) {
  if (env.NETWORK_PROGRESSION_ENABLED !== 'true' || !env.NETWORK_PROGRESSION_ADAPTER_KEY) return null;
  if (env.NETWORK_PROGRESSION_MODE && env.NETWORK_PROGRESSION_MODE !== mode) return null;
  try {
    const url = new URL(env.NETWORK_PROGRESSION_URL);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) return url;
  } catch { /* missing or invalid configuration */ }
  return null;
}

export async function deliverProgressionEvent(endpoint, key, entry, send = fetch) {
  if (Date.now() - Date.parse(entry.occurred_at) >= 10 * 60_000) return 'expired';
  try {
    const response = await send(endpoint, {
      // Workers supports manual redirects. Keeping redirects manual protects the adapter key.
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
      headers: {
        'content-type': 'application/json',
        'x-crashout-destination': source,
        'x-crashout-adapter-key': key,
      },
      body: JSON.stringify(entry),
    });
    if (response.ok) return 'delivered';
    if (response.status === 429 || response.status >= 500) return 'retry';
    return 'rejected:' + response.status;
  } catch { return 'retry'; }
}
