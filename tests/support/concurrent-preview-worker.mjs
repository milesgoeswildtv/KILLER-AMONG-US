// Test entry point only. Use the real Worker, assets, auth and Durable Objects
// with a shorter clock so a complete browser match fits in an automated run.
import worker, { GameIdentity, GameRoom, MatchLobby, RealtimeRoom } from '../../worker.js';
import { concurrentConfig } from '../../server/lockdown/concurrent/match.js';

Object.assign(concurrentConfig, { stepMs: 70, refreshMs: 12_000, graceMs: 90_000 });

export { GameIdentity, GameRoom, MatchLobby, RealtimeRoom };
export default worker;
