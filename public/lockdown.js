import { suspects } from './characters.js';
import { movementDie } from './die.js';
import { button, el, labeledSelect, roomNames, submit, roleLabel, systemFeedback } from './ui.js';

const labels = {
  activatePower: 'Activate power', operateGenerator: 'Operate generator',
  setRemnantMarker: 'Place surveillance marker', leaveGenerator: 'Leave generator', sabotageGenerator: 'Sabotage generator', passages: 'Toggle secret passages', searchCache: 'Search room cache',
  placeTrap: 'Arm trap here', heal: 'Use Health Pack', kitchenHeal: 'Use Kitchen medical supplies',
  yell: 'Yell for help', crawl: 'Crawl', escape: 'Escape through the hatch',
};
const stationRooms = ['vault', 'high', 'workshop', 'back'];

function targetForm(title, option, targets, displayedUser, send, type = 'room') {
  return el('form', { class: 'form-stack', onsubmit: event => {
    event.preventDefault();
    send(type, { option, target: new FormData(event.currentTarget).get(option) });
  } }, labeledSelect(title, option, targets.map(id => [id, displayedUser(id)])), submit(title));
}

function messageForm(label, name, length, onSend) {
  return el('form', { class: 'chat-form', onsubmit: async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const scope = form.closest('.controls');
    if (await onSend(form.elements[name].value)) {
      const input = scope?.querySelector(`input[name="${name}"]`);
      if (input) input.value = '';
    }
  } }, el('label', { class: 'field' }, label,
    el('input', { name, maxlength: length, autocomplete: 'off', required: true })), submit('Send'));
}

function privateCard(me) {
  const suspect = suspects.find(p => p.name === me.character);
  const health = me.status === 'escaped' ? 'Escaped' : me.status === 'dead' ? 'Dead' :
    me.status === 'downed' ? `Downed · ${me.downedRemaining} turns left` :
      `${me.status === 'injured' ? 'Injured' : 'Healthy'} · ${me.hp} of ${me.maxHp} HP`;
  return el('div', { class: 'lockdown-identity' },
    el('div', { class: 'role-strip' }, el('span', { class: 'role ' + me.role.toLowerCase() }, roleLabel(me.role)), el('strong', {}, health)),
    el('details', {}, el('summary', {}, `${me.character} · Private card`),
      suspect ? el('img', { src: me.role === 'Killer' ? suspect.killerCard : suspect.goldCard,
        alt: `${me.character} ${roleLabel(me.role)} card`, loading: 'lazy' }) : null,
      me.characterClass ? [
        el('p', {}, el('b', {}, me.characterClass.signature.name), ' · ' + me.characterClass.signature.description,
          me.characterClass.signatureReady ? '' : ' · Design preview'),
        me.characterClass.exclusive ? el('p', {}, el('b', {}, me.characterClass.exclusive.name),
          ' · ' + me.characterClass.exclusive.description, ' · Design preview') : null,
      ] : me.ability ? el('p', {}, el('b', {}, me.ability.name), ' · ' + me.ability.description) :
        el('p', { class: 'muted' }, 'Character specialization pending.')));
}

export function lockdownControls(view, { send, displayedUser, roomAt, movementForm, heading, returnHome, effect }) {
  const { me } = view;
  if (view.phase === 'finished') return [heading('PLAYTEST COMPLETE', 'Lockdown ended', false), privateCard(me),
    el('p', {}, `${view.result.escaped} escaped · ${view.result.dead} died`),
    el('div', { class: 'actions' }, me.host ? button('Reopen lobby', () => send('rematch'), 'button primary') : null,
      button('Return home', returnHome, 'button'))];
  if (view.phase === 'reveal') {
    return [heading('LOCKDOWN PROTOCOL', 'The Reveal Ceremony'),
      el('p', { class: 'note' }, `${displayedUser(me.reveal.killer)} is the Killer.`), privateCard(me)];
  }
  const active = view.active === me.id;
  const waiting = me.status === 'escaped' ? 'You escaped' : me.deaths > 1 ? 'Permanently dead' : 'Awaiting recovery';
  const title = active ? 'Your turn' : view.active ? `${displayedUser(view.active)}’s turn` : waiting;
  const output = [heading(view.rulesVersion === 2 ? 'LOCKDOWN PROTOCOL · V2 PLAYTEST' : 'LOCKDOWN PLAYTEST',
    title, Boolean(view.active)), privateCard(me)];
  if (me.generator) {
    const { progress, total, working, secured, online } = me.generator;
    output.push(el('div', { class: 'generator-status', role: 'status' }, secured ? 'Generator secured by a live circuit.' :
      online ? 'Generator online.' : working ? `On generator duty · ${progress}/${total} progress` :
        `Generator progress · ${progress}/${total}`));
  }
  if (active) {
    const destinations = Object.entries(me.routes);
    output.push(el('div', { class: 'turn-actions' }, el('p', { class: 'muted' }, roomAt(me.position) ?? 'Corridor'),
      me.canRoll ? button('Roll movement die', () => send('roll'), 'button primary') : null,
      me.die ? me.status === 'downed' ? el('p', {}, `Crawl allowance · ${me.die}`) : movementDie(me.die, effect === 'roll') : null,
      Number.isInteger(me.remaining) ? el('p', { class: 'muted' }, `Movement remaining · ${me.remaining}`) : null,
      me.allowance > me.die ? el('p', { class: 'muted' }, `Movement allowance · ${me.allowance}`) : null,
      destinations.length ? movementForm(destinations) : null,
      ...me.actions.filter(option => Object.hasOwn(labels, option)).map(option =>
        el('button', { type: 'button', class: option === 'escape' ? 'button primary' : 'button',
          'data-command': option, onclick: () => send('room', { option }) }, labels[option])),
      me.actions.includes('searchContainer') ? targetForm('Search container', 'searchContainer',
        me.containers.filter(item => !item.searched).map(item => item.id),
        id => me.containers.find(item => item.id === id).label, send) : null,
      me.actions.includes('submitIdentity') ? targetForm('Seal identity guess', 'submitIdentity',
        view.players.filter(player => player.id !== me.id).map(player => player.id), displayedUser, send) : null,
      me.signatureTargets?.length ? targetForm(me.characterClass.signature.name, 'healingSignature',
        me.signatureTargets, displayedUser, send, 'healingSignature') : null,
      me.actions.includes('rescue') ? targetForm('Rescue Degen', 'rescue', me.rescueTargets, displayedUser, send) : null,
      me.actions.includes('revive') ? targetForm('Revive Degen', 'revive', me.reviveTargets, displayedUser, send) : null,
      me.actions.includes('leaveNote') ? messageForm('Leave a note on this tile', 'note', me.noteLength,
        text => send('room', { option: 'leaveNote', text })) : null,
      me.actions.includes('flashlight') ? el('form', { class: 'form-stack', onsubmit: event => {
        event.preventDefault();
        send('room', { option: 'flashlight', facing: new FormData(event.currentTarget).get('facing') });
      } }, labeledSelect('Flashlight', 'facing', [['N','North'],['E','East'],['S','South'],['W','West'],['off','Turn off']]),
      submit('Set flashlight')) : null,
      button('End turn', () => send('end'), 'button')));
  }
  if (me.reveal) output.push(el('p', { class: 'note' }, `Killer revealed · ${displayedUser(me.reveal.killer)}`,
    me.reveal.region ? el('small', { class: 'muted' }, ' · Killer area: ' + me.reveal.region) : null));
  if (me.feedback) output.push(el('p', { class: 'private-feedback', role: 'status' }, systemFeedback(me.feedback)));
  if (typeof me.trapStock === 'number' && view.active) output.push(el('p', { class: 'muted' },
    `${me.trapStock} traps in reserve · ${me.traps.length} armed`));
  if (view.kitchenSupply !== null) output.push(el('p', { class: 'muted' }, `${view.kitchenSupply} Kitchen treatments remaining`));
  if (me.inventory.length && view.active) output.push(el('p', { class: 'lockdown-inventory' },
    el('b', {}, `Inventory ${me.inventory.length}/${me.inventoryCapacity}`), ' · ', me.inventory.map(item => item.id === 'lockpick' ? `${item.label} (rules pending)` : item.label).join(', ')));
  if (me.distress.length) output.push(el('section', { class: 'lockdown-notices' }, el('h3', {}, 'Distress calls'),
    el('ul', {}, me.distress.slice(-3).map(call => el('li', {}, `Turn ${call.turn} · Call from ${call.direction}`)))));
  if (me.observations.length) output.push(el('section', { class: 'lockdown-notices' }, el('h3', {}, 'Verified observations'),
    el('ul', {}, me.observations.slice(-3).map(item => el('li', {}, item.kind === 'remnant'
      ? `Turn ${item.turn} · Marker detected ${displayedUser(item.player)} near ${item.region}.`
      : `Turn ${item.turn} · You saw ${displayedUser(item.player)} ${item.kind === 'sabotage' ? 'sabotage a generator' : 'arm a trap'}.`)))));
  if (me.notes.length) output.push(el('section', { class: 'lockdown-notices' }, el('h3', {}, 'Nearby notes'),
    el('ul', {}, me.notes.map(note => el('li', {}, note.text)))));
  if (me.radio) output.push(el('section', { class: 'lockdown-radio' }, el('h3', {}, 'Walkie channel'),
    me.radio.length ? el('ul', { class: 'chat', 'aria-label': 'Walkie messages' },
      me.radio.map(message => el('li', {}, el('b', {}, displayedUser(message.player)), ' ' + message.text))) : null,
    messageForm('Radio message', 'radio', me.radioLength, text => send('radio', { text }))));
  if (me.canFinish) output.push(button('End playtest', () => send('finishPlaytest'), 'text-button'));
  return output;
}

export function updatePowerPanel(panel, view) {
  const { power, hatch } = view;
  panel.hidden = !power;
  const key = JSON.stringify([power, hatch]);
  if (key === panel.dataset.state) return;
  panel.dataset.state = key;
  if (!power) return;
  const ordered = [...stationRooms, ...Object.keys(power.rooms).filter(room => !stationRooms.includes(room))];
  panel.replaceChildren(el('h2', {}, `HQ power · ${power.percent}%`),
    el('progress', { value: power.percent, max: 100, 'aria-label': 'HQ electrical restoration' }),
    el('p', { class: 'muted' }, hatch ? `Hatch ready · Casino Floor (${hatch.tile})` : 'Restore all four stations to make the Casino hatch operational.'),
    el('dl', { class: 'lockdown-power-list' }, ordered.map(room => el('div', {},
      el('dt', {}, (stationRooms.includes(room) ? '⚡ ' : '') + roomNames[room]),
      el('dd', {}, power.rooms[room].operational ? 'Online' : `${power.rooms[room].percent}%`)))));
}
