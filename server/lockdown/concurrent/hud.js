import { canAct, revivable, standing } from '../health.js';
import { GATES, xy } from './geometry.js';
import { exitEligible, gap, online, roomOpen } from './network.js';
import { signature } from './signatures.js';

const generalActions = new Set(['generator', 'gate', 'intel', 'search', 'submit', 'extract', 'yell', 'marker']);
const statuses = new Set(['stunned', 'crippled', 'exhausted', 'tracked', 'blinded', 'silenced', 'protected']);

export function activeStatuses(player, now) {
  return (player.statusEffects ?? []).filter(effect => statuses.has(effect.id) &&
    (effect.untilRefresh || Number.isFinite(effect.endsAt) && effect.endsAt > now));
}

export function interactionCost(action, item, player, config) {
  if (generalActions.has(action)) return { amount: 1, resource: 'AP' };
  if (action === 'manual') return { amount: 1, resource: 'AP', timing: 'on completion' };
  if (action === 'trap' || action === 'sabotage') return { amount: 1, resource: 'K-AP' };
  if (action === 'transition') return { amount: config.transitionMP, resource: 'MP' };
  if (action === 'signature' && signature(player)?.id === 'squeaky') return { description: 'Uses the rest of this resource cycle' };
  if (action === 'note' || action === 'revive') {
    return { amount: config.itemCost[action === 'revive' ? 'healthPack' : 'notepad'], resource: 'AP' };
  }
  return { amount: action === 'use' && item ? config.itemCost[item.type] ?? 0 : 0, resource: 'AP' };
}

function area(player, config, board) {
  const [x,y] = xy(player.position);
  if (player.floor === 'B1') {
    const rail = y < 8 ? 'North' : y > 13 ? 'South' : 'Central';
    return `Underbelly · ${rail} ${[4,5,12,13,22,23].includes(x) ? 'Fork' : 'Rail'}`;
  }
  const room = board.roomAt(player.floor, player.position);
  if (room) return room;
  const { width, height } = config.map;
  const heading = x < width / 3 ? 'West' : x > width * 2 / 3 ? 'East' :
    y < height / 3 ? 'North' : y > height * 2 / 3 ? 'South' : 'Central';
  return heading + ' Hall';
}

function personalAbility(player, state, config, actions, observing) {
  const authored = signature(player);
  const choice = actions.find(action => action.action === 'signature' || action.action === 'marker');
  const costs = {
    greatlegs: 'Free. Adjacent Downed Survivor.',
    squeaky: 'One HP to you or an adjacent injured player. Uses your current resource cycle.',
    highsmokezz: '1 AP. Your marker privately reports its first nearby detection.',
  };
  const implemented = authored?.id === 'highsmokezz' ? config.remnant :
    config.healingSignatures && ['greatlegs', 'squeaky'].includes(authored?.id);
  const untilCycle = player.markerAvailableAt > state.cycle ? player.markerAvailableAt :
    player.signatureUsed ? state.cycle + 1 : null;
  const exclusive = player.role === 'Killer' && state.lockdown !== 'pre';
  const reason = !implemented || choice || untilCycle || !standing(player) ? null :
    authored.id === 'highsmokezz' && !player.ap ? 'Requires 1 AP.' :
      authored.id === 'squeaky' && (player.spentMovement || player.ap < config.actions.general) ?
        'Requires your unused resource cycle.' :
        authored.id === 'greatlegs' ? 'Reach an adjacent Downed Survivor.' : null;
  return {
    passive: { state: 'unavailable' },
    signature: {
      name: authored?.signature.name,
      description: implemented ? costs[authored?.id] : null, reason,
      state: !observing || !implemented || !standing(player) ? 'unavailable' :
        choice ? 'ready' : untilCycle ? 'cooldown' : player.remnant ? 'active' : 'no-target',
      ...(untilCycle && { readyAt: state.startedAt + untilCycle * config.refreshMs }),
    },
    exclusive: { state: exclusive ? 'unavailable' : 'locked',
      ...(exclusive && { name: authored?.exclusive.name }) },
    ...(exclusive && { attack: { state: 'unavailable' } }),
  };
}

export function privateHud(state, player, config, board, actions, observing, now) {
  const effects = observing ? activeStatuses(player, now).map(({ id, untilRefresh, endsAt }) => ({ id, untilRefresh, endsAt })) : [];
  if (observing && standing(player) && !player.mp && !effects.some(effect => effect.id === 'exhausted')) {
    effects.push({ id: 'exhausted', untilRefresh: true });
  }
  const afterhours = roomOpen(state, 'after');
  const canRecover = state.phase === 'playing' && revivable(player) && (!state.shutdown || afterhours);
  const recovery = player.dead ? {
    state: !canRecover ? 'dead' : afterhours ? 'revivable' : 'knocked-out',
    afterhours: afterhours ? 'powered' : state.shutdown ? 'closed' : 'unpowered',
  } : null;
  const manual = player.manual && observing ? {
    label: 'Emergency release', end: player.manual.end,
    start: state.gates[player.manual.gate].since,
    cost: { amount: player.manual.cost, resource: 'AP', timing: 'on completion' },
  } : null;
  const switchGate = observing && player.floor === 'B1' &&
    GATES.find(gate => gate.switches.includes(player.position) &&
      ['opening', 'closing'].includes(state.gates[gate.id]?.state));
  const motor = switchGate ? state.gates[switchGate.id] : null;
  const gateProgress = motor ? {
    label: motor.state === 'opening' ? 'Gate opening' : 'Gate closing', start: motor.since, end: motor.until,
  } : null;
  const blocked = [];
  const room = board.roomAt(player.floor, player.position);
  const near = tile => player.floor === 'L0' && gap(player.position, tile) <= 1;
  if (observing && standing(player) && !manual) {
    if (room === 'office' && near(config.terminalTile) && !player.submitted &&
        !actions.some(action => action.action === 'submit')) {
      blocked.push({ label: 'Identification terminal', reason: state.lockdown !== 'pre' ?
        'Identification closed' : !roomOpen(state, room) ? 'Room not powered' : 'Requires 1 AP' });
    }
    if (state.generators[room] && !online(state.generators[room]) && near(config.stationTiles[room]) && !player.ap) {
      blocked.push({ label: 'Contribute to generator', reason: 'Requires 1 AP' });
    }
    if (player.role === 'Survivor' && near(config.exitTiles.A) && !state.exits.A.open &&
        !actions.some(action => action.action === 'extract' && action.target === 'A')) {
      blocked.push({ label: 'Escape A hatch', reason: exitEligible(state, 'A') ? 'Requires 1 AP' : 'Requires all four generators' });
    }
    if (player.floor === 'B1' && !gateProgress && !state.shutdown && !player.ap && GATES.some(gate => gate.switches.includes(player.position))) {
      blocked.push({ label: 'Operate gate', reason: 'Requires 1 AP' });
    }
  }
  return {
    location: area(player, config, board), effects, recovery, manual, gateProgress, blocked,
    ...(observing && { lastChance: player.deaths > 0 && player.hp > 0, flashlight: Boolean(player.flashlight) }),
    abilities: personalAbility(player, state, config, actions, observing),
    identification: state.lockdown !== 'pre' || state.phase !== 'playing' ? 'closed' :
      player.submitted ? 'received' : !roomOpen(state, 'office') ? 'locked' :
        actions.some(action => action.action === 'submit') ? 'ready' : 'unresolved',
    extractionNearby: observing && player.floor === 'L0' ? Object.keys(state.exits).filter(id =>
      exitEligible(state, id) && (player.role === 'Survivor' || state.lockdown !== 'pre') &&
      gap(player.position, config.exitTiles[id]) <= 2) : [],
  };
}
