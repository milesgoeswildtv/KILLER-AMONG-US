import { suspects } from '../public/characters.js';
import { json } from './network-oauth.js';
import { randomInt } from './random.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const format = /^KMA0-(?:[A-HJ-NP-Z2-9]{4}-){2}[A-HJ-NP-Z2-9]{4}$/;
const playerIdFormat = /^KAU-[0-9A-F]{32}$/;
const windowMs = 15 * 60 * 1000;
const maxAttempts = 8;
const encoder = new TextEncoder();

async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

export async function piecePlayerId(subject) {
  return 'KAU-' + (await digest('kau:piece-owner:' + subject)).slice(0, 32).toUpperCase();
}

export function pieceRegistry(env, local) {
  return env.IDENTITY.getByName(local ? 'kau:local-piece-locker' : 'kau:piece-locker');
}

function newCode() {
  return ['KMA0', ...Array.from({ length: 3 },
    () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join(''))].join('-');
}

const success = data => ({ status: 200, data });
const failure = (error, status = 400) => ({ status, data: { error } });

export class PieceRegistry {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS piece_codes (piece TEXT PRIMARY KEY, player TEXT NOT NULL UNIQUE, digest TEXT NOT NULL UNIQUE)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS piece_owners (piece TEXT PRIMARY KEY, player TEXT NOT NULL UNIQUE, equipped INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS piece_attempts (player TEXT PRIMARY KEY, expires INTEGER NOT NULL, count INTEGER NOT NULL)');
  }

  get(player) {
    const grant = this.sql.exec('SELECT piece, equipped FROM piece_owners WHERE player = ?', player).toArray()[0];
    return grant ? { piece: grant.piece, equipped: Boolean(grant.equipped) } : null;
  }

  equipped(players) {
    return players.flatMap(player => {
      const grant = this.get(player);
      return grant?.equipped ? [{ player, piece: grant.piece }] : [];
    });
  }

  async issue(player, piece) {
    const code = newCode();
    const hash = await digest(code);
    return this.storage.transactionSync(() => {
      if (this.sql.exec('SELECT 1 FROM piece_owners WHERE player = ? OR piece = ?', player, piece).toArray().length) {
        return failure('This player or piece already has a redeemed assignment.', 409);
      }
      const pending = this.sql.exec('SELECT piece FROM piece_codes WHERE player = ?', player).toArray()[0];
      if (pending && pending.piece !== piece) return failure('This player already has a code for another piece.', 409);
      this.sql.exec('INSERT INTO piece_codes VALUES (?, ?, ?) ON CONFLICT(piece) DO UPDATE SET player = excluded.player, digest = excluded.digest',
        piece, player, hash);
      return success({ code });
    });
  }

  async redeem(player, input) {
    const code = typeof input === 'string' ? input.trim().toUpperCase() : '';
    if (!format.test(code)) return failure('Enter a code in KMA0-XXXX-XXXX-XXXX format.');
    const hash = await digest(code);
    const now = Date.now();
    return this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM piece_attempts WHERE expires <= ?', now);
      const previous = this.sql.exec('SELECT count FROM piece_attempts WHERE player = ?', player).toArray()[0];
      if (previous?.count >= maxAttempts) return failure('Too many attempts. Try again in 15 minutes.', 429);
      this.sql.exec('INSERT INTO piece_attempts VALUES (?, ?, 1) ON CONFLICT(player) DO UPDATE SET count = count + 1',
        player, now + windowMs);
      const offer = this.sql.exec('SELECT piece FROM piece_codes WHERE player = ? AND digest = ?', player, hash).toArray()[0];
      if (!offer) return failure('This code is invalid, already used, or assigned to another account.');
      if (this.get(player)) return failure('This account already owns a game piece.', 409);
      this.sql.exec('INSERT INTO piece_owners VALUES (?, ?, 1)', offer.piece, player);
      this.sql.exec('DELETE FROM piece_codes WHERE piece = ?', offer.piece);
      this.sql.exec('DELETE FROM piece_attempts WHERE player = ?', player);
      return success({ piece: offer.piece, equipped: true });
    });
  }

  equip(player, equipped) {
    const grant = this.get(player);
    if (!grant) return failure('Redeem your game piece first.', 403);
    this.sql.exec('UPDATE piece_owners SET equipped = ? WHERE player = ?', equipped ? 1 : 0, player);
    return success({ piece: grant.piece, equipped });
  }
}

export async function handlePieceSettings(req, env, identity, local, path, readBody) {
  const player = await piecePlayerId(identity.subject);
  const canIssue = local || player === env.PIECE_ADMIN_PLAYER_ID;
  const registry = pieceRegistry(env, local);
  if (path === '/api/settings' && req.method === 'GET') {
    return json({ player, grant: await registry.getPiece(player), canIssue });
  }
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  let result;
  if (path === '/api/settings/redeem') {
    const body = await readBody(req);
    result = await registry.redeemPiece(player, body?.code);
  } else if (path === '/api/settings/equip') {
    const body = await readBody(req);
    if (typeof body?.equipped !== 'boolean') return json({ error: 'Select an equip preference.' }, 400);
    result = await registry.equipPiece(player, body.equipped);
  } else if (path === '/api/settings/issue') {
    if (!canIssue) return json({ error: 'Only the piece administrator can issue codes.' }, 403);
    const body = await readBody(req);
    const target = typeof body?.player === 'string' ? body.player.trim().toUpperCase() : '';
    if (!playerIdFormat.test(target) || !suspects.some(s => s.id === body?.piece && s.piece)) {
      return json({ error: 'Enter the recipient’s Player ID and select a game piece.' }, 400);
    }
    result = await registry.issuePiece(target, body.piece);
  } else return json({ error: 'Unknown route.' }, 404);
  return json(result.data, result.status);
}
