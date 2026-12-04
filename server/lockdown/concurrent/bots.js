import { canAct } from '../health.js';
import { paths } from './geometry.js';
import { advance, alarmAt, nextRefresh } from './lifecycle.js';
import { gap } from './network.js';
import { apply, view } from './match.js';

const dueAt = (state, bot, config, index) => bot.botAt ?? state.startedAt + config.botDelayMs * (index + 1);
const activeBots = (state, config) => config.bots ? state.players.filter(player => player.bot && canAct(player)) : [];

export function botMatchAlarmAt(state, config) {
  if (state.phase !== 'playing') return undefined;
  return Math.min(alarmAt(state, config), ...activeBots(state, config).map(
    (bot, index) => dueAt(state, bot, config, index)));
}

function chooseAction(snapshot, bot, index, config, board) {
  const { me, players, generators, exits, doorStates } = snapshot;
  const { interactions, destinations, position } = me;
  const action = kind => interactions.find(option => option.action === kind);
  if (me.downed) return action('yell');

  const stations = Object.keys(config.stationTiles);
  const missing = stations.filter(id => generators[id].progress < generators[id].required);
  const ownStation = stations[index % stations.length];
  const finished = !missing.length;
  const loot = item => me.inventory.find(held => held.id === item);
  const heal = interactions.find(option => option.action === 'use' && loot(option.item)?.type === 'healthPack');
  const power = id => interactions.find(option => option.action === 'generator' && option.target === id);

  const immediate = action('escape') || action('extract') || power(ownStation) || action('generator') || heal || action('revive');
  if (immediate) return immediate;

  if (me.role === 'Killer' && !bot.botSabotaged && action('sabotage')) return action('sabotage');
  if (me.role === 'Killer' && (finished || players.some(seat => seat.id !== me.id && seat.position)) &&
      action('trap') && board.roomAt(me.floor, position) !== 'casino') return action('trap');

  // Maintain incomplete progress while waiting on AP. Moving elsewhere would
  // reset it if this bot is the last participant in the area.
  const currentRoom = board.roomAt(me.floor, position);
  if (!me.resources.ap && (missing.includes(currentRoom) && generators[currentRoom].progress ||
      finished && me.role === 'Survivor' && currentRoom === 'casino' && gap(position, config.exitTiles.A) <= 2)) return null;
  if (!me.resources.mp) {
    return interactions.find(option => option.action === 'use' && loot(option.item)?.type === 'tiltJuice') ||
      action('pickup') || action('search');
  }

  const routes = paths(position, snapshot.map.width * snapshot.map.height, tile =>
    board.neighbors({ gates: {} }, me.floor, tile, room => doorStates[room]));
  const distance = tile => tile === position ? 0 : routes.get(tile)?.length ?? Infinity;
  let goal;
  if (finished) {
    // Keep the team together for the central hatch. Use an already opened
    // alternate hatch when it is the closer escape.
    const [exit] = Object.keys(exits).filter(id => exits[id].eligible && (id === 'A' || exits[id].open))
      .sort((a, b) => distance(config.exitTiles[a]) - distance(config.exitTiles[b]));
    if (exit && me.role === 'Survivor') goal = config.exitTiles[exit];
    if (me.role === 'Killer') {
      // Patrol the central approaches once extraction is possible.
      const approach = Object.values(config.map.doors.casino).flat().map(([, , x, y]) => `${x},${y}`);
      goal = approach[index % approach.length];
    }
  } else {
    const objectives = missing.filter(id => bot.botAvoid?.cycle !== snapshot.clock.cycle || bot.botAvoid.room !== id);
    const [station] = objectives.sort((a, b) => {
      const objectiveCost = id => distance(config.stationTiles[id]) - (id === ownStation ? snapshot.map.width : 0);
      return objectiveCost(a) - objectiveCost(b);
    });
    goal = config.stationTiles[station];
  }

  const route = routes.get(goal) ?? [];
  const target = route.slice(0, me.resources.mp).findLast(tile => Object.hasOwn(destinations, tile));
  if (target) return { action: 'move', target, goalRoom: board.roomAt(me.floor, goal) };
  return action('pickup') || (finished ? action('search') : null);
}

function actBot(state, bot, index, config, board, time) {
  if (bot.route || bot.manual) {
    bot.botAt = (bot.manual?.end ?? bot.route.nextAt) + config.botDelayMs;
    return;
  }
  if (bot.botGoalRoom && bot.feedback?.startsWith('Route stopped.')) {
    bot.botAvoid = { room: bot.botGoalRoom, cycle: state.cycle };
  }
  const snapshot = view(state, bot, config, board, time);
  const command = chooseAction(snapshot, bot, index, config, board);
  if (!command) {
    bot.botAt = nextRefresh(state, config) + config.botDelayMs;
    return;
  }
  const { goalRoom, ...input } = command;
  apply(state, bot.subject, { ...input, epoch: state.epoch, seq: bot.seq }, config, board, time);
  if (input.action === 'sabotage') bot.botSabotaged = true;
  bot.botGoalRoom = goalRoom;
  const walkMs = (bot.route?.tiles.length ?? 0) * config.stepMs;
  bot.botAt = time + walkMs + config.botDelayMs;
}

export function advanceWithBots(state, config, board, now) {
  if (!activeBots(state, config).length) return advance(state, config, board, now);
  let changed = false;
  let time;
  while ((time = botMatchAlarmAt(state, config)) !== undefined && time <= now) {
    changed = advance(state, config, board, time) || changed;
    if (state.phase !== 'playing') break;
    for (const [index, bot] of activeBots(state, config).entries()) {
      if (state.phase !== 'playing') break;
      if (dueAt(state, bot, config, index) <= time) {
        actBot(state, bot, index, config, board, time);
        changed = true;
      }
    }
  }
  return changed;
}
