import { Board } from './board.js';
import { concurrentControls, formatTime, renderNetwork } from './concurrent-lockdown.js';
import { gameplayShell, layoutGameActions, updateGameplayShell } from './gameplay-shell.js';
import { Casebook } from './casebook.js';
import { movementDie } from './die.js';
import { lockdownControls, updatePowerPanel } from './lockdown.js';
import { mountSuspects } from './suspects.js';
import { mountSettings } from './settings.js';
import { $, button, el, labeledSelect, submit } from './ui.js';

const app = $('#app');
const notice = $('#notice');
const account = $('#account');
const suspectsButton = mountSuspects();
$('#suspects').append(suspectsButton);
const settingsButton = mountSettings(request);
const messages = {
  expired: 'That sign-in link expired. Start a new sign-in.',
  cancelled: 'Network sign-in was cancelled.',
  failed: 'CrashØut Network could not verify your sign-in. Try again.',
};
const phaseNames = { discussion: 'Discussion', voting: 'Voting', testimony: 'Testimony' };
const actionLabels = {
  search: 'Search room', routing: 'Flip switch · doors', passages: 'Flip switch · passages',
};
let session;
let view;
let desk;
let board;
let casebook;
let currentCode = new URL(location.href).searchParams.get('lobby')?.toUpperCase() ?? '';
let pending = false;
let viewGeneration = 0;
let noticeTimer;
let controlsKey = '';
const displayedUser = id => {
  const found = view?.players.find(p => p.id === id);
  return found?.character ?? found?.name ?? 'Player';
};

async function request(path, body) {
  const options = { cache: 'no-store' };
  if (body !== undefined) Object.assign(options, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });
  const response = await fetch(path, options);
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { status: response.status });
  return data;
}

function notify(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, 5500);
}

function clearBoard() {
  board?.disconnect();
  if (desk?.shell) {
    document.body.classList.remove('in-match');
    $('#suspects').append(suspectsButton);
    if (session?.player) renderAccount();
  }
  board = null;
  casebook = null;
  desk = null;
}

function setCode(code) {
  currentCode = code;
  const url = new URL(location.href);
  url.searchParams.delete('network');
  if (code) url.searchParams.set('lobby', code);
  else url.searchParams.delete('lobby');
  history.replaceState(null, '', url);
}

function returnHome(keepCode = false) {
  viewGeneration++;
  view = null;
  if (!keepCode) setCode('');
  clearBoard();
  home();
}

function renderAccount() {
  account.replaceChildren(session?.player ? el('div', { class: 'account' },
    el('span', { class: 'account-name' }, session.player.name || 'Network player'),
    settingsButton,
    button('Sign out', signOut, 'text-button')) : el('span', { class: 'network-label' }, 'CRASHØUT NETWORK'));
}

async function signOut() {
  try {
    await request('/api/auth/logout', {});
    session.player = null;
    renderAccount();
    returnHome(true);
  } catch (error) { notify(error.message); }
}

function home() {
  const localNotice = session?.provisional ? el('p', { class: 'local-notice' },
    session.mode === 'lockdown' ? (session.rulesVersion === 3 ? (session.local ? 'Local concurrent Lockdown playtest.' : 'Hosted concurrent Lockdown playtest.') : session.rulesVersion === 2 ? 'Local Lockdown Protocol v2 playtest.' :
      'Local Lockdown playtest · provisional survival rules.') :
      session.local ? 'Local playtest · provisional layout and filing rules.' : 'Hosted playtest · provisional layout and filing rules.') : null;
  let actions;
  if (!session) {
    actions = el('div', { class: 'entry-actions' }, button('Retry connection', initialize, 'button primary'));
  } else if (!session.player) {
    const login = session.networkAvailable
      ? el('a', { class: 'button primary', href: '/api/auth/network/start' + (currentCode ? '?lobby=' + encodeURIComponent(currentCode) : '') }, 'Log in with CrashØut Network')
      : el('button', { class: 'button primary', disabled: true }, 'Log in with CrashØut Network');
    actions = el('div', { class: 'entry-actions' }, login,
      !session.networkAvailable ? el('span', { class: 'muted' }, 'Network sign-in is unavailable on this origin.') : null,
      session.local ? button('Enter local playtest', async () => {
        try {
          await request('/api/auth/local', {});
          await initialize();
        } catch (error) { notify(error.message); }
      }) : null);
  } else if (!session.playable) {
    actions = el('p', { class: 'local-notice' }, 'Signed in. Release matches are awaiting approved game data.');
  } else {
    const input = el('input', { name: 'lobby', value: currentCode, required: true, minlength: 6, maxlength: 6,
      pattern: '[A-HJ-NP-Za-hj-np-z2-9]{6}', placeholder: 'Lobby code', autocomplete: 'off', spellcheck: 'false' });
    actions = el('div', { class: 'entry-actions' },
      button('Create lobby', () => enter(''), 'button primary'),
      el('form', { class: 'join', onsubmit: event => {
        event.preventDefault();
        enter(input.value.trim().toUpperCase());
      } }, el('label', { class: 'sr-only', for: 'lobby-code' }, 'Lobby code'), input, submit('Join lobby')));
    input.id = 'lobby-code';
  }
  app.replaceChildren(el('div', { class: 'opening' },
    el('div', { class: 'opening-copy' },
      el('div', { class: 'kicker' }, el('span', { class: 'rule' }), 'FULL TILT PRESENTS'),
      el('h1', {}, 'KILLER', el('br'), el('em', {}, 'AMONG US')),
      el('p', { class: 'intro' }, session?.mode === 'lockdown' ? 'Restore the power. Trust nobody. Get out alive.' :
        'Search the headquarters, build your case, and expose the killer before they cover their tracks.'),
      actions, localNotice,
      el('div', { class: 'opening-meta' }, el('span', {}, session?.rulesVersion === 3 ? '6 PLAYERS' : '6–8 PLAYERS'), el('span', {}, 'ONE HIDDEN KILLER'))),
    el('div', { class: 'opening-art', 'aria-hidden': 'true' })));
}

async function enter(code) {
  if (pending) return;
  pending = true;
  try {
    const next = await request(code ? `/api/lobbies/${code}/join` : '/api/lobbies', {});
    setCode(next.code);
    accept(next);
  } catch (error) { processError(error); }
  finally { pending = false; }
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    notify('Lobby code copied.');
  } catch { notify('Lobby code · ' + code); }
}

function roster(players) {
  return el('div', { class: 'roster' }, players.map(player => {
    const active = view.active === player.id;
    const name = player.character || player.name;
    return el('div', { class: 'person' + (active ? ' active' : '') },
      el('span', { class: 'avatar', 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase()),
      el('div', {}, el('b', {}, name + (player.id === view.me.id ? ' · You' : player.bot && player.character ? ' · Bot' : '')),
        el('small', {}, view.phase === 'lobby'
          ? [player.host ? 'Host' : null, player.ready ? 'Ready' : 'Waiting'].filter(Boolean).join(' · ')
          : active ? 'Active turn' : player.name)));
  }));
}

function renderLobby() {
  clearBoard();
  const ready = view.players.find(player => player.id === view.me.id).ready;
  const capacity = view.capacity ?? 8;
  const readyToStart = view.players.length >= 6 && view.players.every(p => p.ready);
  app.replaceChildren(el('div', { class: 'lobby-layout' },
    el('section', { class: 'panel lobby' },
      el('span', { class: 'kicker' }, view.preview ? 'PLAYTEST' : 'FULL TILT HEADQUARTERS'),
      el('h1', {}, view.mode === 'lockdown' ? 'Lockdown lobby' : 'Case lobby'),
      el('div', { class: 'lobby-code' }, el('div', {}, el('span', { class: 'kicker' }, 'LOBBY CODE'),
        el('strong', {}, view.code)), button('Copy code', () => copyCode(view.code))),
      el('h2', {}, 'Players ', el('small', {}, view.players.length + ' / ' + capacity)),
      roster(view.players),
      el('p', { class: 'muted' }, view.rulesVersion === 3 ? 'Invite players or fill empty seats with bots. All six seats must be ready.' :
        'Share the lobby code. The host can start once six to eight players are ready.'),
      el('div', { class: 'actions' }, button(ready ? 'Unready' : 'Ready up', () => send('ready', { ready: !ready }), 'button'),
        view.me.host ? button('Start match', () => send('start'), 'button primary', !readyToStart) : null,
        button('Leave lobby', () => send('leave'), 'text-button')),
      view.me.host && view.bots ? el('div', { class: 'actions bot-actions' },
        view.players.length < (view.capacity ?? 6) ? button('Fill with bots', () => send('fillBots')) : null,
        view.players.some(p => p.bot) ? button('Remove bots', () => send('removeBots'), 'text-button') : null) : null),
    el('div', { class: 'lobby-art', 'aria-hidden': 'true' })));
}

function setupDesk() {
  clearBoard();
  board = new Board(view, to => send('move', view.rulesVersion === 3 ? { target: to } : { to }), { presentationPreview: session?.presentationPreview === true });
  const isLockdown = view.mode === 'lockdown';
  if (!isLockdown) casebook = new Casebook();
  desk = {
    matchId: view.matchId,
    floor: view.me.floor,
    controls: el('section', { class: 'controls game-actions', 'aria-label': 'Match actions' }),
    power: isLockdown ? el('section', { class: 'panel lockdown-power', 'aria-label': 'Headquarters power' }) : null,
  };
  const navigation = [
    suspectsButton, settingsButton,
    ...(board.presentationAudio ? [board.presentationAudio] : []),
    button('Copy lobby code', () => copyCode(view.code)),
    button('Return home', () => returnHome(true)),
    button('Sign out', signOut),
  ];
  desk.shell = gameplayShell(board, desk.power ?? casebook.root, desk.controls, navigation);
  controlsKey = '';
  document.body.classList.add('in-match');
  app.replaceChildren(desk.shell.root);
}

function renderDesk(effect) {
  if (desk?.matchId !== view.matchId || desk?.floor !== view.me.floor) {
    const orientation = desk?.matchId === view.matchId ? board.camera.heading : null;
    setupDesk();
    if (orientation !== null) board.camera.heading = board.camera.angle = orientation;
  }
  updateGameplayShell(desk.shell, view, displayedUser, board.roomAt(view.me.position));
  board.update(view);
  if (view.rulesVersion === 3) renderNetwork(desk.power, view);
  else if (desk.power) updatePowerPanel(desk.power, view);
  else casebook.update(view, displayedUser);
  renderControls(effect);
  updateTimer();
}

function heading(kicker, title, timer = true) {
  return el('header', { class: 'panel-heading' }, el('div', {},
    el('span', { class: 'kicker' }, kicker), el('h2', {}, title)),
  timer ? el('time', { class: 'timer', 'data-countdown': true }) : null);
}

function privateFeedback(effect) {
  if (!view.me.feedback) return null;
  const check = view.me.roomCheck;
  const tone = check ? (check.success ? ' confirmed' : ' missed') : '';
  return el('p', { class: 'private-feedback' + tone + (effect === 'room' ? ' action-confirmation' : '') },
    view.me.feedback);
}

function turnControls(effect) {
  const mine = view.active === view.me.id;
  const room = board.roomAt(view.me.position);
  const output = [heading('TURN IN PROGRESS', mine ? 'Your turn' : displayedUser(view.active) + '’s turn'),
    el('div', { class: 'role-strip' }, el('span', { class: 'role ' + view.me.role.toLowerCase() }, view.me.role),
      el('span', { class: room && effect === 'move' ? 'entry-cue' : '' }, room ?? 'Corridor'))];
  if (mine) {
    const destinations = Object.entries(view.me.routes);
    const die = view.me.die;
    const wings = view.me.actions.filter(option => option === 'WEST' || option === 'EAST');
    output.push(el('div', { class: 'turn-actions' },
      die ? el('div', { class: 'die-result' }, movementDie(die, effect === 'roll'),
        destinations.length ? 'Tap a highlighted tile or choose any legal destination below.' : 'Movement roll')
        : button('Roll movement die', () => send('roll'), 'button primary'),
      destinations.length ? movementForm(destinations) : null,
      ...view.me.actions.filter(option => Object.hasOwn(actionLabels, option))
        .map(option => button(actionLabels[option], () => send('room', { option }), 'button')),
      wings.length ? el('fieldset', { class: 'flood-controls' }, el('legend', {}, 'Flood Lights'),
        el('p', { class: 'muted' }, 'Roll 1 or 6 to light a wing for one player cycle.'),
        el('div', { class: 'flood-options' }, wings.map((option) =>
          button(option === 'WEST' ? 'West Wing' : 'East Wing', () => send('room', { option }))))) : null,
      button('End turn', () => send('end'), 'button')));
  } else {
    output.push(el('p', { class: 'muted' }, 'Review your casebook while you wait for your turn.'));
  }
  output.push(privateFeedback(effect));
  return output;
}

function movementForm(destinations) {
  const options = destinations.map(([key, path]) =>
    [key, (board.roomAt(key) ?? 'Corridor') + ' · ' + key + ' · ' + path.length + ' spaces']);
  return el('form', { class: 'move-form', onsubmit: event => {
    event.preventDefault();
    send('move', { to: new FormData(event.currentTarget).get('to') });
  } }, labeledSelect('Destination', 'to', options), submit('Move'));
}

function conferenceControls(effect) {
  const context = view.conference;
  const output = [heading('CASE CONFERENCE', phaseNames[view.phase])];
  if (context.chat.length) output.push(el('ul', { class: 'chat', 'aria-label': 'Conference messages' },
    context.chat.map(message => el('li', {}, el('b', {}, displayedUser(message.player)), ' ' + message.text))));
  if (view.phase === 'discussion') output.push(el('form', { class: 'chat-form', onsubmit: async event => {
    event.preventDefault();
    const input = event.currentTarget.elements.message;
    if (await send('chat', { text: input.value })) {
      const currentInput = desk?.controls.querySelector('[name=message]');
      if (currentInput) currentInput.value = '';
    }
  } }, el('label', { class: 'field' }, 'Message',
    el('input', { name: 'message', maxlength: 500, required: true, autocomplete: 'off' })), submit('Send')));
  if (view.phase === 'voting') {
    output.push(context.voted ? el('p', { class: 'muted' }, 'Your vote is recorded.') :
      el('form', { class: 'form-stack', onsubmit: event => {
        event.preventDefault();
        send('vote', { target: new FormData(event.currentTarget).get('target') });
      } }, labeledSelect('Witness', 'target', view.players.map(p => [p.id, displayedUser(p.id)])),
      submit('Cast vote')));
  }
  if (view.phase === 'testimony') {
    output.push(el('p', {}, displayedUser(context.witness) + ' was selected to testify.'));
    if (context.witness === view.me.id) {
      output.push(view.me.testimonyChoices.length
        ? el('div', { class: 'form-stack' }, view.me.testimonyChoices.map(clue =>
          button(clue.text, () => send('testify', { text: clue.text }))))
        : button('No evidence to give', () => send('testify'), 'button'));
    }
  } else if (view.me.canAccuse) output.push(accusationForm());
  else if (view.me.filed) output.push(el('p', {
    class: 'private-feedback confirmed' + (effect === 'accuse' ? ' action-confirmation' : ''),
  }, 'Your sealed filing was recorded.'));
  else output.push(el('p', { class: 'muted' }, 'To file a first accusation, be on the Casino Floor with three verified clues.'));
  output.push(privateFeedback(effect));
  return output;
}

function accusationForm() {
  const killer = view.me.role === 'Killer';
  const options = values => values.map(value => [value, value]);
  return el('form', { class: 'form-stack accusation', onsubmit: event => {
    event.preventDefault();
    send('accuse', Object.fromEntries(new FormData(event.currentTarget)));
  } }, el('h3', {}, killer ? 'Cover your tracks' : 'Secure filing'),
  killer ? el('p', {}, 'Suspect locked to ' + displayedUser(view.me.id)) :
    labeledSelect('Suspect', 'who', options(view.pools.who)),
  labeledSelect('Weapon', 'weapon', options(view.pools.weapon)),
  labeledSelect('Room', 'room', options(view.pools.room)),
  submit(killer ? 'Cover your tracks' : 'File accusation'));
}

function resultControls() {
  const { result } = view;
  return [heading('CASE CLOSED', result.player === view.me.id ? 'You won' : displayedUser(result.player) + ' wins', false),
    el('p', { class: 'muted' }, result.role === 'Killer' ? 'The Killer covered their tracks.' : 'An Investigator solved the case.'),
    el('dl', { class: 'solution' }, ['who', 'weapon', 'room'].map((key, index) =>
      el('div', {}, el('dt', {}, ['Killer', 'Weapon', 'Murder room'][index]), el('dd', {}, result.solution[key])))),
    el('div', { class: 'actions' }, view.me.host ? button('Reopen lobby', () => send('rematch'), 'button primary') : null,
      button('Return home', () => returnHome(), 'button'))];
}

function renderControls(effect) {
  const next = JSON.stringify([view.epoch, view.me, view.conference, view.result, view.kitchenSupply]);
  if (next === controlsKey) return;
  controlsKey = next;
  const current = document.activeElement;
  const restore = desk.controls.contains(current) && current.name;
  const draft = Object.fromEntries([...desk.controls.querySelectorAll('input[name], select[name]')].map(node => [node.name, node.value]));
  const content = view.rulesVersion === 3 ? concurrentControls(view, { send, roomAt: key => board.roomAt(key), heading,
    returnHome: () => returnHome() }) : view.mode === 'lockdown' ? lockdownControls(view, { send, displayedUser,
    roomAt: key => board.roomAt(key), movementForm, heading, returnHome, effect }) :
    view.phase === 'turn' ? turnControls(effect) : view.phase === 'finished' ? resultControls() : conferenceControls(effect);
  const previous = desk.controls.querySelector('.game-context');
  desk.controls.replaceChildren(...layoutGameActions(content.filter(Boolean), previous).filter(Boolean));
  for (const node of desk.controls.querySelectorAll('input[name], select[name]')) {
    if (Object.hasOwn(draft, node.name) && (node.tagName !== 'SELECT' ||
      [...node.options].some(option => option.value === draft[node.name]))) node.value = draft[node.name];
    if (restore === node.name) node.focus();
  }
  const chat = desk.controls.querySelector('.chat');
  if (chat) chat.scrollTop = chat.scrollHeight;
}

function updateTimer() {
  const timer = $('[data-countdown]');
  if (timer && view?.clock) {
    const clock = view.clock;
    const now = clock.now + performance.now() - clockAcceptedAt;
    timer.textContent = view.phase === 'finished' ? 'Ended' :
      `AP/MP ${formatTime(clock.refreshAt - now)}` + (clock.lockoutAt ? ` · Exit ${formatTime(clock.lockoutAt - now)}` : '');
    timer.title = [
      'Match ' + formatTime(now - clock.startedAt),
      clock.graceAt && 'Identification ' + formatTime(clock.graceAt - now),
      !clock.lockoutAt && 'Natural Lockdown ' + formatTime(clock.naturalAt - now),
      'Shutdown ' + formatTime(clock.shutdownAt - now),
      'Absolute Lockout ' + formatTime(clock.absoluteAt - now),
    ].filter(Boolean).join(' · ');
    const deadlines = $('[data-concurrent-deadlines]');
    if (deadlines) deadlines.textContent = timer.title;
    const downed = $('[data-concurrent-downed]');
    if (downed && view.me.downUntil) downed.textContent = 'Downed · ' + formatTime(view.me.downUntil - now);
    return;
  }
  if (timer && view?.deadline) {
    const seconds = Math.max(0, Math.ceil((view.deadline - Date.now()) / 1000));
    timer.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
}

let clockAcceptedAt = 0;
function accept(next, effect) {
  if (next.clock) {
    if (view?.matchId === next.matchId && view.clock?.now > next.clock.now) return;
    clockAcceptedAt = performance.now();
    const { clock, ...incoming } = next;
    const { clock: previousClock, ...previous } = view ?? {};
    if (JSON.stringify(incoming) === JSON.stringify(previous)) {
      view.clock = clock;
      return;
    }
  }
  if (view && next.fxObservedAt !== undefined) {
    if (view.matchId === next.matchId && view.fxObservedAt > next.fxObservedAt) return;
    const { fxObservedAt, ...incoming } = next;
    const { fxObservedAt: previousObservation, ...previous } = view;
    if (JSON.stringify(incoming) === JSON.stringify(previous)) {
      // Keep the ordering watermark without rebuilding the HUD for an unchanged poll.
      view.fxObservedAt = Math.max(previousObservation ?? 0, fxObservedAt);
      return;
    }
  } else if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  if (view.phase === 'lobby') renderLobby();
  else renderDesk(effect);
}

function clearUnconfirmedLocations() {
  if (!view?.matchId || (!view.lights && !view.players.some(p => p.id !== view.me.id && p.position))) return;
  accept({ ...view, lights: null, players: view.players.map(({ position, piece, ...player }) =>
    player.id === view.me.id ? { ...player, position, ...(piece && { piece }) } : player) });
}

window.addEventListener('offline', clearUnconfirmedLocations);

function processError(error) {
  if (error.status === 401 && session?.player) {
    session.player = null;
    renderAccount();
    returnHome(true);
    notify('Your session expired. Sign in to recover your seat.');
  } else {
    if (!error.status || error.status >= 500) clearUnconfirmedLocations();
    notify(error.message || 'The connection was interrupted.');
  }
}

async function send(action, params = {}) {
  if (!view || pending) return false;
  pending = true;
  const generation = ++viewGeneration;
  try {
    const next = await request(`/api/lobbies/${currentCode}/action`, { ...params, action, epoch: view.epoch, seq: view.me.seq });
    if (viewGeneration !== generation) return false;
    if (next.left) returnHome();
    else {
      const travel = action === 'move' && next.rulesVersion !== 3 ? board.animate(next.me.travel) : null;
      accept(next, action);
      await travel;
    }
    return true;
  } catch (error) {
    processError(error);
    return false;
  } finally { pending = false; }
}

async function poll() {
  try {
    if (session?.player && currentCode && view && !pending) {
      const generation = viewGeneration;
      const next = await request(`/api/lobbies/${currentCode}`);
      if (generation === viewGeneration) accept(next);
    }
  } catch (error) { processError(error); }
  finally { setTimeout(poll, view?.rulesVersion === 3 && view.phase === 'playing' ? 350 : 1100); }
}

async function initialize() {
  try {
    session = await request('/api/auth/session');
    renderAccount();
    home();
    const error = messages[new URL(location.href).searchParams.get('network')];
    if (error) {
      notify(error);
      setCode(currentCode);
    }
    if (session.player && currentCode && session.playable) await enter(currentCode);
  } catch (error) {
    home();
    notify('Could not connect to Headquarters. Try again.');
  } finally { app.setAttribute('aria-busy', 'false'); }
}

await initialize();
setInterval(updateTimer, 250);
setTimeout(poll, 1100);
