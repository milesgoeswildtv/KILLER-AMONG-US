const playerId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function economyEnabled(env) {
  if (env.NETWORK_ECONOMY_ENABLED !== 'true' ||
      typeof env.NETWORK_ECONOMY_KEY !== 'string' || env.NETWORK_ECONOMY_KEY.length < 32) return false;
  try {
    const url = new URL(env.NETWORK_ECONOMY_URL);
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.pathname.endsWith('/functions/v1/economy-gateway') && !url.search && !url.hash;
  } catch { return false; }
}

export async function economyRequest(env, player, action, payload = {}, fetcher = fetch) {
  if (!economyEnabled(env) || !playerId.test(player)) return { status: 503, data: { error: 'Network economy unavailable.' } };
  try {
    const response = await fetcher(env.NETWORK_ECONOMY_URL, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4500),
      headers: { 'content-type': 'application/json', 'x-crashout-economy-key': env.NETWORK_ECONOMY_KEY },
      body: JSON.stringify({ ...payload, experience: 'killer-among-us', player, action }),
    });
    return { status: response.status, data: await response.json() };
  } catch {
    return { status: 503, data: { error: 'Network economy unavailable.' } };
  }
}

export function completedEvents(record, now) {
  const { state, mode = 'deduction', local } = record;
  if (local || state.phase !== 'finished' || !playerId.test(state.matchId)) return [];
  const occurred_at = new Date(Number.isFinite(state.finishedAt) ? state.finishedAt : now).toISOString();
  return state.players.flatMap(player => {
    if (player.bot || !playerId.test(player.subject)) return [];
    const outcome = player.escaped ? 'escaped' : player.dead ? 'eliminated' :
      state.result?.player ? (state.result.player === player.id ? 'win' : 'loss') : 'completed';
    const make = code => ({ player: player.subject, event: {
      code, reference: state.matchId, occurred_at, context: { match_id: state.matchId, outcome, mode },
    } });
    return player.escaped && mode === 'lockdown-v3' ?
      [make('match_completed'), make('survivor_escaped')] : [make('match_completed')];
  });
}

// The game commits its result and enqueue together. Network availability cannot block gameplay.
export class NetworkEconomyOutbox {
  constructor(storage, env) {
    this.storage = storage;
    this.sql = storage.sql;
    this.env = env;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS economy_outbox (
      reference TEXT NOT NULL, player TEXT NOT NULL, code TEXT NOT NULL, body TEXT NOT NULL,
      next_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL DEFAULT 'pending',
      PRIMARY KEY(reference,player,code)
    )`);
  }

  enqueue(record, now) {
    for (const { player, event } of completedEvents(record, now)) {
      this.sql.exec('INSERT OR IGNORE INTO economy_outbox (reference,player,code,body,next_at,expires_at) VALUES (?,?,?,?,?,?)',
        event.reference, player, event.code, JSON.stringify(event), now, now+23*60*60*1000);
    }
  }

  nextAlarm() {
    return this.sql.exec("SELECT MIN(next_at) AS next FROM economy_outbox WHERE state='pending'").one().next;
  }

  async flush(now = Date.now()) {
    const batch = this.storage.transactionSync(() => {
      this.sql.exec("UPDATE economy_outbox SET state='review' WHERE state='pending' AND expires_at<=?", now);
      const ready = this.sql.exec("SELECT * FROM economy_outbox WHERE state='pending' AND next_at<=? ORDER BY next_at,reference,player,code LIMIT 12", now).toArray();
      for (const row of ready) this.sql.exec('UPDATE economy_outbox SET attempts=attempts+1,next_at=? WHERE reference=? AND player=? AND code=?',
        now+30_000, row.reference, row.player, row.code);
      return ready;
    });
    await Promise.all(batch.map(async row => {
      const result = await economyRequest(this.env, row.player, 'event', { event: JSON.parse(row.body) });
      if (result.status === 200 && result.data.ok === true) {
        this.sql.exec("UPDATE economy_outbox SET state='sent' WHERE reference=? AND player=? AND code=?",
          row.reference,row.player,row.code);
      } else if (result.status < 500 && ![404,429].includes(result.status)) {
        this.sql.exec("UPDATE economy_outbox SET state='review' WHERE reference=? AND player=? AND code=?",
          row.reference,row.player,row.code);
      } else {
        const retryAt = Math.min(row.expires_at, Date.now()+Math.min(300_000, 2000*2**Math.min(row.attempts, 8)));
        this.sql.exec('UPDATE economy_outbox SET next_at=? WHERE reference=? AND player=? AND code=?',
          retryAt,row.reference,row.player,row.code);
      }
    }));
  }
}
