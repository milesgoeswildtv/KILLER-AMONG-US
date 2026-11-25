import { CLUE_THRESHOLD, CONFERENCE, DOMAINS, TURN_MS } from './config.js';
import { inferObservedCase } from './evidence.js';
import { advanceClock, applyAction, viewMatch } from './match.js';
import { randomInt } from './random.js';

const BOT_DELAY_MS = 800;

export function nextBotAt(state) {
  if (state.phase === 'turn' && state.players[state.turn].bot) return state.deadline - TURN_MS + BOT_DELAY_MS;
  if (state.phase === 'voting' && state.players.some(p => p.bot && !state.conference.votes[p.id])) {
    return state.deadline - CONFERENCE.voting + BOT_DELAY_MS;
  }
  if (state.phase === 'testimony' && state.players.some(p => p.bot && p.id === state.conference.witness)) {
    return state.deadline - CONFERENCE.testimony + BOT_DELAY_MS;
  }
  return null;
}

function chooseDestination(view, board, targets, random) {
  if (!targets.length) return null;
  const distance = board.distancesToRooms(targets, view.routing, view.passageOpen);
  let bestDistance = distance.get(view.me.position) ?? Infinity;
  const choices = [];
  for (const to of Object.keys(view.me.routes)) {
    const cost = distance.get(to) ?? Infinity;
    if (cost > bestDistance || !Number.isFinite(cost)) continue;
    if (cost < bestDistance) {
      bestDistance = cost;
      choices.length = 0;
    }
    choices.push(to);
  }
  return choices.length ? choices[random(choices.length)] : null;
}

function chooseWitness(view, random) {
  const candidates = view.players.filter(player => player.id !== view.me.id);
  const counts = new Map();
  for (const entry of view.publicCase.testimony) counts.set(entry.player, (counts.get(entry.player) ?? 0) + 1);
  const fewest = Math.min(...candidates.map(player => counts.get(player.id) ?? 0));
  const leastHeard = candidates.filter(player => (counts.get(player.id) ?? 0) === fewest);
  return leastHeard[random(leastHeard.length)].id;
}

// Strategy gets the same projected view as a human plus the rooms it personally searched.
function takeTurn(view, searchedRooms, board, act, random) {
  view = act('roll');
  const knowsCase = view.me.evidence.length >= CLUE_THRESHOLD && inferObservedCase(view);
  if (knowsCase || !view.me.actions.includes('search')) {
    const targets = knowsCase ? ['casino'] : DOMAINS.filter(room => !searchedRooms.includes(room));
    if (!targets.includes(board.roomAt(view.me.position))) {
      const to = chooseDestination(view, board, targets, random);
      if (to) view = act('move', { to });
    }
  }
  if (view.me.actions.includes('search')) act('room', { option: 'search' });
  act('end');
}

export function advanceMatch(state, config, board, now, rules = {}) {
  if (advanceClock(state, now, rules)) return true;
  const next = nextBotAt(state);
  if (next === null || now < next) return false;
  const random = rules.random ?? randomInt;
  const project = bot => viewMatch(state, bot, config, board, now);
  const act = (bot, action, fields = {}) => {
    applyAction(state, bot.subject, { action, seq: bot.seq, epoch: state.epoch, ...fields }, config, board, now, rules);
    return project(bot);
  };
  if (state.phase === 'turn') {
    const bot = state.players[state.turn];
    takeTurn(project(bot), Object.keys(bot.found), board, (action, fields) => act(bot, action, fields), random);
  } else if (state.phase === 'voting') {
    for (const bot of state.players.filter(p => p.bot && !state.conference.votes[p.id])) {
      const view = project(bot);
      const theory = view.me.canAccuse && inferObservedCase(view);
      if (theory) act(bot, 'accuse', theory);
      act(bot, 'vote', { target: chooseWitness(view, random) });
    }
  } else {
    const bot = state.players.find(p => p.id === state.conference.witness);
    const { testimonyChoices } = project(bot).me;
    act(bot, 'testify', { text: testimonyChoices[0]?.text });
  }
  return true;
}

export function matchAlarmAt(state) {
  return nextBotAt(state) ?? state.deadline;
}
