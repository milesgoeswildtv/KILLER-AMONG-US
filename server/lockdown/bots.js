import { chooseDestination } from '../bot-navigation.js';
import { activePlayer, GameError } from '../lobby.js';
import { randomInt } from '../random.js';
import { STATIONS } from './config.js';
import { advanceLockdownClock, applyLockdownAction, viewLockdown } from './match.js';

export function lockdownAlarmAt(state, config) {
  if (state.phase === 'reveal') return state.deadline;
  if (state.phase !== 'turn') return null;
  return activePlayer(state).bot ? state.deadline - config.turnMs + config.botDelayMs : state.deadline;
}

export function advanceLockdown(state, config, board, now, rules = {}) {
  if (advanceLockdownClock(state, config, now)) return true;
  if (state.phase !== 'turn' || !activePlayer(state).bot || now < lockdownAlarmAt(state, config)) return false;
  const bot = activePlayer(state);
  const project = () => viewLockdown(state, bot, config, board);
  const act = (action, fields = {}) => {
    applyLockdownAction(state, bot.subject, { action, epoch: state.epoch, seq: bot.seq, ...fields }, config, board, now, rules);
    return project();
  };
  const room = option => act('room', { option });
  let view = project();
  if (view.me.status === 'downed') {
    room('yell');
    act('end');
    return true;
  }
  if (view.me.generator?.working) {
    act('end');
    return true;
  }
  view = act('roll');
  const stations = Object.keys(STATIONS).filter(id => !view.power.rooms[id].percent);
  if (!view.me.actions.some(action => ['activatePower', 'operateGenerator', 'escape'].includes(action))) {
    const canEscape = view.hatch && view.me.role === 'Survivor';
    const target = canEscape && Object.hasOwn(view.me.routes, view.hatch.tile) ? view.hatch.tile :
      chooseDestination(view, board, canEscape ? ['casino'] : stations, rules.random ?? randomInt);
    if (target) {
      try {
        view = act('move', { to: target });
      } catch (error) {
        // An unseen third occupant can legitimately block the attempt.
        if (!config.roomCapacity || !(error instanceof GameError) || error.status !== 409) throw error;
      }
    }
  }
  const actions = view.me.actions;
  if (actions.includes('escape')) {
    room('escape');
    return true;
  }
  if (actions.includes('activatePower')) room('activatePower');
  else if (actions.includes('operateGenerator')) room('operateGenerator');
  else if (actions.includes('heal')) room('heal');
  else if (actions.includes('kitchenHeal')) room('kitchenHeal');
  else if (actions.includes('rescue')) act('room', { option: 'rescue', target: view.me.rescueTargets[0] });
  else if (actions.includes('revive')) act('room', { option: 'revive', target: view.me.reviveTargets[0] });
  else if (actions.includes('placeTrap') && !view.players.some(p => p.id !== view.me.id && p.position)) room('placeTrap');
  else if (actions.includes('searchCache')) room('searchCache');
  else if (actions.includes('searchContainer')) {
    act('room', { option: 'searchContainer', target: view.me.containers.find(item => !item.searched).id });
  }
  act('end');
  return true;
}
