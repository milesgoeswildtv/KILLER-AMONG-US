import { button, el, labeledSelect, roomNames, submit } from './ui.js';

export function formatTime(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function renderNetwork(panel, view) {
  const key = JSON.stringify([view.generators, view.doorStates, view.exits, view.shutdown, view.me.floor, view.gates]);
  if (key === panel.dataset.network) return;
  panel.dataset.network = key;
  const row = (title, detail) => el('li', {}, el('b', {}, title), ' · ' + detail);
  panel.replaceChildren(el('h2', {}, 'Electrical network'),
    el('p', { class: 'muted', 'data-concurrent-deadlines': true }),
    el('ul', {}, Object.entries(view.generators).map(([id, value]) => row(roomNames[id],
      `${value.state} · ${value.progress}/${value.required}`))),
    el('h3', {}, 'Cardinal circuits'),
    el('ul', {}, ['control', 'after', 'kitchen', 'office'].map(id => row(roomNames[id],
      view.doorStates[id] ? 'Accessible' : view.shutdown ? 'Exit only' : 'Sealed'))),
    el('h3', {}, 'Extraction'),
    el('ul', {}, Object.entries(view.exits).map(([id, exit]) => row('Escape ' + id,
      exit.open ? 'Open' : exit.eligible ? `${exit.progress}/${exit.required} contributions` : 'Requires full power'))),
    view.me.floor === 'B1' ? el('p', {}, view.shutdown ? 'Underbelly shut down. Use emergency egress.' : 'Underbelly circuit online.') : null,
    view.gates.length ? el('ul', {}, view.gates.map(gate => row(gate.id.replace('-', ' '), gate.state))) : null);
}

function textAction(label, action, length, send) {
  return el('form', { class: 'chat-form', onsubmit: async event => {
    event.preventDefault();
    const input = event.currentTarget.elements[action];
    if (await send(action, { text: input.value })) {
      for (const replacement of document.querySelectorAll(`input[name="${action}"]`)) replacement.value = '';
    }
  } }, el('input', { name: action, 'aria-label': label, placeholder: label, maxlength: length, required: true }), submit(label));
}

export function concurrentControls(view, { send, roomAt, heading, returnHome }) {
  const me = view.me;
  const sendInteraction = ({ action, target, item }) => send(action, { target, item });
  const texts = [];
  if (view.phase === 'finished' || me.dead || me.escaped) {
    texts.push(el('p', {}, me.escaped ? 'You escaped Full Tilt HQ.' : me.dead ? 'You were eliminated.' : 'The match has ended.'));
    if (view.phase === 'finished') texts.push(button('Return home', returnHome));
  }
  const options = Object.entries(me.destinations).sort(([, a], [, b]) => a - b).map(([tile, distance]) =>
    [tile, `${roomAt(tile) ?? (me.floor === 'B1' ? 'Tunnel' : 'Corridor')} · ${tile} · ${distance} MP`]);
  const submissions = me.interactions.filter(entry => entry.action === 'submit');
  const priority = ['stop', 'cancel', 'escape', 'transition', 'generator', 'extract', 'manual', 'yell'];
  const quick = me.interactions.filter(entry => priority.includes(entry.action))
    .sort((a,b) => priority.indexOf(a.action) - priority.indexOf(b.action));
  const rest = me.interactions.filter(entry => entry.action !== 'submit' && !quick.includes(entry));
  return [
    heading('PLAYER ACTIONS', me.dead ? 'Eliminated' : me.escaped ? 'Escaped' : me.downed ? 'Downed' : me.floor === 'L0' ? 'Full Tilt HQ' : 'The Underbelly', false),
    el('div', { class: 'turn-actions' },
      ...quick.slice(0, 1).map(entry => {
        const control = button(entry.label, () => sendInteraction(entry), 'button primary');
        control.dataset.command = entry.action;
        return control;
      }),
      el('p', { class: 'resource-summary' }, `${me.resources.mp}/${me.resources.maxMP} MP · ${me.resources.ap} AP` +
        (me.resources.restricted === undefined ? '' : ` · ${me.resources.restricted} Killer AP`))),
    ...texts,
    me.evacuation ? el('p', {}, `Emergency egress · ${me.evacuation.direction} · ${me.evacuation.tile}`) : null,
    options.length ? el('form', { class: 'move-form', onsubmit: event => {
      event.preventDefault();
      send('move', { target: new FormData(event.currentTarget).get('destination') });
    } }, labeledSelect('Destination', 'destination', options), submit('Move')) : null,
    rest.length || quick.length > 1 ? el('div', { class: 'actions' },
      [...quick.slice(1), ...rest].map(entry => button(entry.label, () => sendInteraction(entry)))) : null,
    submissions.length ? el('form', { class: 'form-stack', onsubmit: event => {
      event.preventDefault();
      const target = new FormData(event.currentTarget).get('suspect');
      sendInteraction(submissions.find(entry => entry.target === target));
    } }, labeledSelect('Confidential identification', 'suspect', submissions.map(entry => [entry.target, entry.label.replace('Submit ', '')])),
    submit('Submit identification')) : null,
    me.inventory.length ? el('p', {}, `Inventory ${me.inventory.length}/${me.inventoryCapacity} · ${me.inventory.map(entry => entry.label).join(', ')}`) : null,
    me.inventory.some(entry => entry.type === 'tiltJuice') ? el('p', { class: 'muted' }, 'Tilt Juice · Bad decisions require energy.') : null,
    ...me.intelligence.map(clue => el('p', {}, el('b', {}, clue.label), ' · ' + clue.candidates.join(', '))),
    me.submitted ? el('p', { class: 'muted' }, 'Submission received.') : null,
    ...me.observations.map(event => el('p', {}, `Still Here · ${event.name} detected ${event.direction} of your marker`)),
    ...me.notes.map(note => el('p', {}, 'Note · ' + note.text)),
    me.canWriteNote ? textAction('Leave note', 'note', 220, send) : null,
    me.radio ? el('section', {}, el('h3', {}, 'Walkie'),
      el('ul', { class: 'chat' }, me.radio.map(message => el('li', {}, el('b', {}, message.name), ' ' + message.text))),
      textAction('Send radio message', 'radio', 280, send)) : null,
    me.feedback ? el('p', { class: 'private-feedback', role: 'status' }, me.feedback) : null,
  ];
}
