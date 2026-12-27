import { suspects } from './characters.js';
import { button, el, roomNames, roleLabel, systemFeedback } from './ui.js';
import { costText, formatTime, healthDisplay, itemDetails, matchTime, phases, primaryActions, symbols } from './hud-model.js';
import { createHudModal } from './lockdown-hud-modal.js';

const stationLabels = { vault: 'NW', high: 'NE', workshop: 'SW', back: 'SE' };
const circuitLabels = { control: 'North', after: 'West', kitchen: 'East', office: 'South' };
const generatorStates = { offline: 'Offline', activating: 'Activating', online: 'Online', sabotaged: 'Sabotaged', protected: 'Protected' };
const abilityLabels = { passive: 'Passive', signature: 'Signature', exclusive: 'Exclusive', attack: 'Attack' };
const shortAbility = { signature: 'Sig.', exclusive: 'Killer' };
const shortItem = { tiltJuice: 'Juice', healthPack: 'Medkit', flashlight: 'Beam',
  lockpick: 'Pick', walkie: 'Radio', notepad: 'Notes' };
const icon = (kind, fallback) => el('span', { class: 'lkd-glyph', 'aria-hidden': 'true' }, symbols[kind] ?? fallback);
const field = (label, content) => el('div', { class: 'lkd-field' },
  el('span', { class: 'lkd-caption' }, label), content);
const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const replace = (node, ...children) => node.replaceChildren(...children.filter(Boolean));
const subsection = (symbol, label, ...content) => el('section', { class: 'lkd-objective-section' },
  el('h3', {}, icon(symbol), label), ...content);

function renderObjectives(view) {
  const { me } = view;
  const generators = Object.entries(view.generators).map(([id, status]) => el('li', { 'data-state': status.state },
    el('div', {}, el('b', {}, stationLabels[id]), el('span', {}, generatorStates[status.state] ?? status.state)),
    el('progress', { value: status.progress, max: status.required, 'aria-label': roomNames[id] + ' generator' }),
    el('small', {}, roomNames[id], ' · ', `${status.progress}/${status.required}`)));
  const circuits = Object.entries(circuitLabels).map(([room, label]) => el('li', {},
    el('span', {}, label, ' · ', roomNames[room]),
    el('b', { 'data-active': String(Boolean(view.doorStates[room])) },
      view.doorStates[room] ? 'Open' : view.shutdown ? 'Closed' : 'Locked')));
  const clues = [['after', 'Clue 01'], ['kitchen', 'Clue 02']].map(([room, label]) => {
    const clue = me.intelligence.find(item => item.id === room);
    return el('li', { class: 'lkd-clue' },
      el('span', {}, label), el('b', { 'data-active': String(Boolean(clue)) }, clue ? 'Known to you' : 'Unknown'),
      clue ? el('small', {}, clue.candidates.join(', ')) : null);
  });
  const identification = {
    locked: 'Back Office locked', ready: 'Submission available', unresolved: 'Unresolved',
    received: 'Submission received', closed: 'Submissions closed',
  }[me.hud.identification];
  const exits = Object.entries(view.exits).map(([name, exit]) => {
    const near = me.hud.extractionNearby.includes(name);
    return el('li', { class: 'lkd-exit' }, el('span', {}, 'Escape ' + name),
      el('b', { 'data-active': String(exit.open) }, exit.open ? 'Open' :
        !exit.eligible ? 'Locked' : exit.progress ? 'In progress' : 'Eligible'),
      near && exit.eligible ? el('small', {}, `${exit.progress}/${exit.required} contributions`) : null);
  });
  if (view.status === 'killer') exits.push(el('li', {}, el('span', {}, 'Escape B'), el('b', {}, 'Unavailable')));
  if (view.status === 'survivor' && !view.exits.B) exits.push(el('li', {},
    el('span', {}, 'Escape B'), el('b', {}, 'Awaiting full power')));
  return [
    subsection('power', 'Power grid', el('ul', { class: 'lkd-generators' }, generators)),
    subsection('lock', 'Room circuits', el('ul', { class: 'lkd-world-list' }, circuits)),
    subsection('clue', 'Intelligence', el('ul', { class: 'lkd-world-list' }, clues),
      el('p', { class: 'lkd-identification' }, icon('terminal'), identification),
      me.observations.length ? el('ul', { class: 'lkd-observations' }, me.observations.slice(-4).map(event =>
        el('li', {}, `Still Here · ${event.name} detected ${event.direction} of your marker`))) : null),
    subsection('extraction', 'Extraction', el('ul', { class: 'lkd-world-list' }, exits),
      el('p', { class: 'lkd-objective-hint' }, me.role === 'Killer' ?
        'Prevent Degen extraction.' : 'Restore all four generators to enable escape.')),
    me.floor === 'B1' ? subsection('tunnel', 'Underbelly', el('p', { class: 'lkd-objective-hint' },
      view.shutdown ? 'Shutdown in effect. Use emergency egress.' : 'Northern circuit online.'),
    view.gates.length ? el('ul', { class: 'lkd-world-list' }, view.gates.map(gate => el('li', {},
      el('span', {}, gate.id.replace('-', ' ')), el('b', {}, gate.state)))) : null) : null,
  ].filter(Boolean);
}

function setting() {
  const control = el('input', { type: 'checkbox' });
  try { control.checked = localStorage.getItem('kau-hud-sound') === 'on'; } catch { /* Storage can be unavailable. */ }
  control.addEventListener('change', () => {
    try { localStorage.setItem('kau-hud-sound', control.checked ? 'on' : 'off'); } catch { /* Keep this session's choice. */ }
  });
  return control;
}

export function createLockdownHUD(board, { send, navigation, returnHome }) {
  let current;
  let primaryInteraction;
  const sound = setting();
  const sustain = new Map();
  const run = ({ action, target, item, text }) => send(action, { target, item, text });
  const modal = createHudModal({ getView: () => current, run, move: target => send('move', { target }),
    navigation: [...navigation, el('label', { class: 'lkd-sound' }, sound, 'Lockdown alert sound')] });

  const phase = el('h1', { class: 'lkd-phase' });
  const matchClock = el('time', { class: 'lkd-match-number', 'aria-label': 'Match elapsed' });
  const secondaryLabel = el('span', { class: 'lkd-caption' });
  const secondaryClock = el('time', { class: 'lkd-match-number' });
  const secondary = el('div', { class: 'lkd-field lkd-secondary-clock', hidden: true }, secondaryLabel, secondaryClock);
  const warning = el('span', { class: 'lkd-warning', hidden: true }, 'Final minute');
  const revealed = el('span', { class: 'lkd-revealed', hidden: true });
  const menu = button('Menu', () => modal.open('menu'), 'lkd-button lkd-menu');
  const mainBar = el('header', { class: 'lkd-top' },
    el('div', { class: 'lkd-brand' }, icon('restricted'), el('span', {}, 'Full Tilt HQ')),
    el('div', { class: 'lkd-match', 'aria-label': 'Match state' }, el('div', { class: 'lkd-phase-wrap' }, phase, revealed, warning),
      field('Elapsed', matchClock), secondary), menu);

  const identity = el('div', { class: 'lkd-identity' });
  const mp = el('strong', { class: 'lkd-mp-number' });
  const ap = el('strong');
  const kap = el('strong');
  const restricted = field(el('span', {}, icon('restricted'), ' K-AP'), kap);
  restricted.classList.add('lkd-restricted');
  const refresh = el('time');
  const health = el('div', { class: 'lkd-health' });
  const statuses = el('div', { class: 'lkd-statuses', 'aria-label': 'Active statuses' });
  const player = el('section', { class: 'lkd-core', 'aria-label': 'Player status' },
    identity, health,
    el('div', { class: 'lkd-resources' }, field(el('span', {}, icon('mp'), ' MP'), mp),
      field(el('span', {}, icon('ap'), ' AP'), ap), restricted, field('Next refresh', refresh)), statuses);

  const abilities = el('div', { class: 'lkd-slots lkd-abilities', 'aria-label': 'Abilities' });
  const items = el('div', { class: 'lkd-slots lkd-items', 'aria-label': 'Inventory' });
  const inventory = el('section', { class: 'lkd-loadout', 'aria-label': 'Equipment and abilities' },
    abilities, items);
  const prompt = el('div', { class: 'lkd-prompt', 'aria-label': 'Contextual interaction' });
  const notes = button(el('span', {}, icon('clue'), ' Notes'), () => modal.open('notes'), 'lkd-button');
  const radio = button(el('span', {}, icon('communication'), ' Walkie'), () => {
    modal.open('walkie');
    radio.dataset.state = 'active';
  }, 'lkd-button');
  modal.dialog.addEventListener('close', () => { radio.dataset.state = 'idle'; });
  const actionsButton = button('Actions', () => modal.open('actions'), 'lkd-button lkd-actions-button');
  const controls = el('div', { class: 'lkd-controls', 'aria-label': 'Match controls' }, actionsButton, notes, radio);

  const count = el('span', { class: 'lkd-objective-count' });
  const details = el('div', { class: 'lkd-world-detail' });
  const objectives = el('details', { class: 'lkd-world' },
    el('summary', {}, el('span', {}, icon('power'), ' Objectives'), count), details);
  objectives.open = matchMedia('(min-width: 1180px) and (min-height: 700px)').matches;

  const announcement = el('div', { class: 'lkd-announcement', role: 'status', hidden: true });
  const feedback = el('p', { class: 'lkd-feedback', role: 'status', hidden: true });
  const root = el('div', { class: 'gameplay-shell lkd-shell' }, mainBar, board.root, objectives, announcement,
    el('footer', { class: 'lkd-bottom' }, feedback, prompt, player, inventory, controls), modal.dialog);
  let announceTimer;

  function changes(name, value, update) {
    const key = JSON.stringify(value);
    if (sustain.get(name) === key) return;
    sustain.set(name, key);
    update();
  }

  const activate = async entry => {
    if (entry.action === 'submit') modal.open('terminal');
    else if (entry.action === 'notes') modal.open('notes');
    else await run(entry);
  };

  function update(view) {
    const before = current;
    current = view;
    const { me } = view;
    const { hud } = me;
    const alive = view.phase === 'playing' && !me.escaped && !me.dead;
    root.dataset.role = view.revealedKiller === me.id ? 'revealed' : 'private';
    const publicKiller = view.players.find(seat => seat.id === view.revealedKiller);
    revealed.hidden = !publicKiller;
    set(revealed, publicKiller ? 'Killer · ' + publicKiller.character : '');
    const location = roomNames[hud.location] ?? hud.location;
    const account = view.players.find(seat => seat.id === me.id);
    const character = suspects.find(item => item.name === me.character);
    changes('identity', [me.character, account?.name, location, me.role], () => {
      replace(identity,
        character ? el('img', { src: character.cover, alt: '', class: 'lkd-portrait' }) : icon('restricted'),
        el('div', { class: 'lkd-identity-copy' }, el('strong', {}, me.character ?? account?.name),
          account?.name && account.name !== me.character ? el('span', { class: 'lkd-seat-name' }, account.name) : null,
          el('span', { class: 'lkd-location' }, location)),
        el('small', { class: 'lkd-role', title: 'Your private role' }, roleLabel(me.role)));
    });
    const hp = healthDisplay(me);
    changes('health', [hp, me.hp, me.maxHP, me.downUntil, hud.recovery?.endsAt], () => {
      health.dataset.tone = hp.tone;
      replace(health,icon('hp'), el('strong', {}, hp.label),
        el('span', { class: 'lkd-hp' }, `${me.hp}/${me.maxHP} HP`),
        me.downUntil && me.downed ? el('time', { 'data-hud-until': me.downUntil, 'aria-label': 'Recovery time left' }) :
          hud.recovery?.endsAt ? el('time', { 'data-hud-until': hud.recovery.endsAt, 'aria-label': 'Revival time left' }) : null);
      if (hp.detail) health.title = hp.detail;
      else health.removeAttribute('title');
    });
    set(mp, `${me.resources.mp} / ${me.resources.maxMP}`);
    mp.setAttribute('aria-label', `${me.resources.mp} of ${me.resources.maxMP} movement points`);
    set(ap, String(me.resources.ap));
    ap.setAttribute('aria-label', `${me.resources.ap} action points`);
    restricted.hidden = me.resources.restricted === undefined;
    set(kap, String(me.resources.restricted ?? ''));
    if (before && before.clock.cycle !== view.clock.cycle) {
      player.classList.remove('lkd-refreshed');
      requestAnimationFrame(() => player.classList.add('lkd-refreshed'));
    }

    changes('statuses', hud.effects, () => statuses.replaceChildren(...hud.effects.map(effect =>
      el('span', { class: 'lkd-status' }, icon(effect.id, symbols.status), effect.id,
        effect.untilRefresh ? el('small', {}, 'Until refresh') :
          el('time', { 'data-hud-until': effect.endsAt })))));
    changes('abilities', hud.abilities, () => abilities.replaceChildren(...Object.entries(hud.abilities).map(([key, ability]) => {
      const control = button(el('span', {}, icon(key),
        el('small', { class: shortAbility[key] ? 'lkd-slot-long' : '' }, abilityLabels[key]),
        shortAbility[key] ? el('small', { class: 'lkd-slot-short' }, shortAbility[key]) : null,
        el('span', { class: 'lkd-slot-state' }, ({ ready: 'Ready', cooldown: 'Wait', locked: 'Locked', 'no-target': 'No target',
          active: 'Active', unavailable: 'Off' })[ability.state])),
        () => modal.open('ability', key), 'lkd-slot');
      control.dataset.state = ability.state;
      control.title = ability.name ?? abilityLabels[key];
      control.setAttribute('aria-label', abilityLabels[key] + ' ability');
      return control;
    })));
    changes('items', [me.inventory, me.inventoryCapacity, hud.flashlight], () => {
      items.replaceChildren(...Array.from({ length: Math.max(4, me.inventoryCapacity) }, (_, index) => {
        const item = me.inventory[index];
        const locked = index >= me.inventoryCapacity;
        if (!item) return el('span', { class: 'lkd-slot lkd-empty', 'aria-label': locked ? 'Unavailable inventory slot' : 'Empty inventory slot',
          'data-state': locked ? 'locked' : 'empty', title: locked ? 'Unavailable slot' : 'Empty slot' }, locked ? icon('lock') : '—');
        const info = itemDetails[item.type];
        const control = button(el('span', {},
          el('span', { class: 'lkd-glyph', 'aria-hidden': 'true' }, info?.icon ?? '◇'),
          el('small', { class: shortItem[item.type] ? 'lkd-slot-long' : '' }, item.label),
          shortItem[item.type] ? el('small', { class: 'lkd-slot-short' }, shortItem[item.type]) : null),
        () => modal.open('item', item.id), 'lkd-slot lkd-equipped');
        control.title = item.label;
        control.setAttribute('aria-label', item.label);
        if (item.type === 'flashlight' && hud.flashlight) control.dataset.state = 'active';
        return control;
      }));
    });

    const entry = primaryActions.map(kind => me.interactions.find(action => action.action === kind)).find(Boolean);
    const filing = me.interactions.find(action => action.action === 'submit');
    const best = filing && !['cancel', 'escape', 'stop'].includes(entry?.action) ?
      { ...filing, label: 'Identification terminal' } :
      entry ?? (me.notes.length ? { action: 'notes', label: 'Read nearby notes', cost: { amount: 0 } } : null);
    primaryInteraction = alive ? best : null;
    const blocked = hud.blocked[0];
    const ongoing = hud.manual ?? hud.gateProgress;
    changes('prompt', [best, ongoing, hp.detail, me.evacuation, blocked, alive, view.phase], () => {
      replace(prompt,
        ongoing ? el('div', { class: 'lkd-progress' },
          el('strong', {}, ongoing.label),
          el('progress', { max: 100, value: 0, 'data-hold-progress': true, 'aria-label': ongoing.label + ' progress' }),
          el('time', { 'data-hud-until': ongoing.end }), ongoing.cost ? el('small', {}, costText(ongoing.cost)) : null) : null,
        alive && best ? button(el('span', {}, el('b', {}, best.label), el('small', {}, costText(best.cost))),
          () => primaryInteraction && activate(primaryInteraction), 'lkd-local-action is-primary') :
          alive && blocked ? el('div', { class: 'lkd-blocked' }, el('b', {}, blocked.label), el('small', {}, blocked.reason)) : null,
        me.evacuation ? el('p', { class: 'lkd-player-condition' }, 'Emergency egress · ', me.evacuation.direction) : null,
        hp.detail ? el('p', { class: 'lkd-player-condition' }, hp.detail) : null,
        view.phase === 'finished' ? button('Return to lobby menu', returnHome, 'lkd-button') : null);
      prompt.hidden = !prompt.childElementCount;
    });
    const silenced = hud.effects.some(effect => effect.id === 'silenced');
    notes.hidden = !alive || !me.notes.length && !me.inventory.some(item => item.type === 'notepad');
    radio.hidden = !alive || !me.inventory.some(item => item.type === 'walkie');
    actionsButton.disabled = !alive;
    notes.disabled = Boolean(silenced);
    radio.disabled = Boolean(silenced) || !me.radio;
    notes.title = silenced ? 'Communications blocked' : 'Field notes';
    radio.title = silenced ? 'Communications blocked' : me.radio ? 'Walkie available' : 'Walkie unavailable';
    const radioInUse = modal.dialog.open && modal.dialog.querySelector('textarea[name="radio"]') !== null;
    radio.dataset.state = radioInUse ? 'active' : 'idle';
    set(count, `${(view.lights?.powered ?? []).length}/4 online`);
    changes('world', [view.generators, view.doorStates, view.exits, view.status, view.shutdown, view.gates, me.floor, me.role,
      me.intelligence, hud.identification, hud.extractionNearby, me.observations],
    () => details.replaceChildren(...renderObjectives(view)));

    const message = me.feedback?.toLowerCase() === 'submission received.' ? '' : systemFeedback(me.feedback) ?? '';
    feedback.hidden = !message;
    set(feedback, message);
    if (before && before.status !== view.status && view.status !== 'pre' && view.phase === 'playing') {
      announcement.replaceChildren(el('strong', {}, phases[view.status].label),
        el('span', {}, publicKiller ? `Killer revealed · ${publicKiller.character}` : phases[view.status].message));
      announcement.hidden = false;
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => { announcement.hidden = true; }, 3600);
      if (sound.checked) {
        const alarm = new Audio();
        const format = alarm.canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'wav';
        alarm.src = `/fx/library/p12/${format}/lockdown_alarm.${format}`;
        alarm.volume = .2;
        alarm.play().catch(() => {});
      }
    }
    modal.update();
  }

  function tick(now) {
    if (!current) return;
    const { me, clock } = current;
    const { phase: display, secondary: timer, warning: urgent, main } = matchTime(current, now);
    root.dataset.phase = display.tone;
    root.dataset.urgent = String(urgent);
    set(phase, display.label);
    set(matchClock, main);
    warning.hidden = !urgent;
    secondary.hidden = !timer;
    if (timer) {
      set(secondaryLabel, timer[0]);
      set(secondaryClock, formatTime(timer[1] - now));
      secondaryClock.setAttribute('aria-label', timer[0] + ' remaining');
    }
    set(refresh, current.phase === 'finished' ? '—' : formatTime(clock.refreshAt - now));
    for (const time of root.querySelectorAll('[data-hud-until]')) set(time, formatTime(Number(time.dataset.hudUntil) - now));
    const progress = prompt.querySelector('[data-hold-progress]');
    const ongoing = me.hud.manual ?? me.hud.gateProgress;
    if (progress && ongoing) {
      const { start, end } = ongoing;
      progress.value = Math.max(0, Math.min(100, 100 * (now - start) / Math.max(1, end - start)));
    }
  }

  root.addEventListener('keydown', event => {
    if (!current || modal.dialog.open || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest('input,textarea,select')) return;
    const key = event.key.toLowerCase();
    if (key === 'e' && primaryInteraction) activate(primaryInteraction);
    else if (key === 'o') objectives.open = !objectives.open;
    else if (/^[1-4]$/.test(key) && current.me.inventory[Number(key) - 1]) {
      modal.open('item', current.me.inventory[Number(key) - 1].id);
    } else return;
    event.preventDefault();
  });
  mainBar.tabIndex = -1;
  // When focus starts on the document, route the same shortcuts through the shell.
  const keys = event => {
    if (root.isConnected && !root.contains(event.target) && ['e','o','1','2','3','4'].includes(event.key.toLowerCase()) &&
        !document.querySelector('dialog[open]')) {
      mainBar.focus({ preventScroll: true });
      mainBar.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, bubbles: true, altKey: event.altKey,
        ctrlKey: event.ctrlKey, metaKey: event.metaKey, repeat: event.repeat }));
    }
  };
  document.addEventListener('keydown', keys);
  return { root, update, tick, disconnect() {
    clearTimeout(announceTimer);
    modal.close();
    document.removeEventListener('keydown', keys);
  } };
}
