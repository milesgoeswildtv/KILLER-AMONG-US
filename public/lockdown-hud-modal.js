import { button, el } from './ui.js';
import { costText, itemDetails, primaryActions } from './hud-model.js';

const labels = { passive: 'Passive', signature: 'Signature', exclusive: 'Killer exclusive', attack: 'Attack' };
const abilityStates = { ready: 'Ready', cooldown: 'Cooldown', unavailable: 'Unavailable',
  locked: 'Locked', active: 'Active', 'no-target': 'No valid target' };

export function createHudModal({ getView, run, move, navigation }) {
  const title = el('h2', { id: 'lkd-dialog-title' });
  const body = el('div', { class: 'lkd-dialog-body' });
  const dismiss = button('×', () => dialog.close(), 'lkd-icon-button');
  dismiss.setAttribute('aria-label', 'Close panel');
  const dialog = el('dialog', { class: 'lkd-dialog', 'aria-labelledby': title.id },
    el('div', { class: 'lkd-dialog-head' }, title, dismiss), body);

  let session = null;
  let lastKey;
  let focusFrom;
  dialog.addEventListener('close', () => {
    session = null;
    lastKey = null;
    if (focusFrom?.isConnected) focusFrom.focus({ preventScroll: true });
  });

  const actionButton = (entry, name = entry.label, close = true) => button(el('span', {},
    el('b', {}, name), el('small', {}, costText(entry.cost))), async () => {
    if (await run(entry) && close && dialog.open) dialog.close();
  }, 'lkd-local-action');

  function open(kind, key) {
    const wasOpen = dialog.open;
    if (!wasOpen) focusFrom = document.activeElement;
    session = { kind, key };
    lastKey = null;
    update(true);
    if (!wasOpen) dialog.showModal();
  }

  function terminal(view, submissions) {
    if (view.me.submitted) {
      title.textContent = 'Submission received';
      return [];
    }
    title.textContent = 'Confidential identification';
    if (!submissions.length) return [el('p', {}, 'The terminal is unavailable from your current position or with your current resources.')];
    const select = el('select', { name: 'suspect', required: true, 'aria-label': 'Suspect' },
      el('option', { value: '' }, 'Select a suspect'),
      submissions.map(entry => el('option', { value: entry.target }, entry.label.replace(/^Submit /, ''))));
    const confirm = el('button', { type: 'submit', class: 'lkd-button is-primary' }, 'Submit identification');
    return [
      el('p', { class: 'lkd-terminal-meta' }, 'Back Office · 1 AP'),
      el('p', {}, 'You may submit once. Your selection is permanent.'),
      el('form', { class: 'lkd-form', onsubmit: async event => {
        event.preventDefault();
        const selected = getView().me.interactions.find(entry => entry.action === 'submit' && entry.target === select.value);
        if (!selected || !await run(selected)) return;
        if (dialog.open) {
          title.textContent = 'Submission received';
          body.replaceChildren();
          dismiss.focus();
        }
      } }, el('label', {}, 'Suspect', select), confirm),
    ];
  }

  function inventory(me, id) {
    const item = me.inventory.find(entry => entry.id === id);
    title.textContent = item?.label ?? 'Inventory';
    if (!item) return [el('p', {}, 'That item is no longer in your inventory.')];
    const definition = itemDetails[item.type];
    const actions = me.interactions.filter(entry => entry.item === id && (entry.action === 'use' || entry.action === 'revive'));
    const drop = me.interactions.find(entry => entry.action === 'drop' && entry.item === id);
    const status = item.type === 'flashlight' ? (me.hud.flashlight ? 'Beam on' : 'Beam off') : null;
    const jump = item.type === 'walkie' ? 'walkie' : item.type === 'notepad' ? 'notes' : null;
    return [
      status ? el('p', { class: 'lkd-terminal-meta' }, status) : null,
      el('p', {}, definition?.description ?? item.label),
      actions.map(entry => actionButton(entry)),
      ['healthPack', 'lockpick'].includes(item.type) && !actions.length ?
        el('p', {}, item.type === 'healthPack' && !me.resources.ap ? 'Requires 1 AP' : 'No eligible target nearby.') : null,
      jump ? button(jump === 'notes' ? 'Open notes' : 'Open Walkie', () => open(jump), 'lkd-button is-primary') : null,
      drop ? actionButton(drop, 'Drop item') : null,
    ];
  }

  function ability(me, key) {
    const data = me.hud.abilities[key];
    title.textContent = data?.name ?? labels[key];
    const summary = data && abilityStates[data.state];
    const detail = data?.description ?? ({
      passive: 'No passive ability is assigned to this character.',
      signature: 'This signature is unavailable in the current build or state.',
      exclusive: data?.state === 'locked' ? 'This slot unlocks for the Killer after Løckdøwn.' :
        'This exclusive ability is unavailable in the current build.',
      attack: 'Healthy Survivors cannot be directly attacked. The post-Løckdøwn skillshot and its cost are unavailable in this build.',
    })[key];
    return [
      el('p', { class: 'lkd-terminal-meta' }, summary),
      el('p', {}, detail),
      data?.reason ? el('p', {}, data.reason) : null,
      data?.state === 'cooldown' ? el('p', {}, 'Ready in ', el('time', { 'data-hud-until': data.readyAt })) : null,
      ...(key === 'signature' ? me.interactions.filter(entry => ['signature', 'marker'].includes(entry.action))
        .map(entry => actionButton(entry)) : []),
    ];
  }

  function messageForm(label, name, characters, cmd) {
    const input = el('textarea', { required: true, name, maxlength: characters, rows: 3 });
    return el('form', { class: 'lkd-form', onsubmit: async event => {
      event.preventDefault();
      if (await cmd(input.value)) input.value = '';
    } }, el('label', {}, label, input),
    el('button', { type: 'submit', class: 'lkd-button is-primary' }, name === 'note' ? 'Place note' : 'Transmit'));
  }

  function communications(me, kind) {
    const silenced = me.hud.effects.some(effect => effect.id === 'silenced');
    title.textContent = kind === 'walkie' ? 'Walkie' : 'Field notes';
    if (silenced) return [el('p', {}, 'Communications blocked · Silenced')];
    if (kind === 'walkie') return [
      me.radio?.length ? el('ul', { class: 'lkd-message-log', 'aria-label': 'Walkie messages' },
        me.radio.map(entry => el('li', {}, el('b', {}, entry.name), ' ', entry.text))) : el('p', {}, 'No transmissions yet.'),
      me.radio ? messageForm('Message', 'radio', 280, text => run({ action: 'radio', text })) :
        el('p', {}, 'An active Walkie is required.'),
    ];
    return [
      me.notes.length ? el('ul', { class: 'lkd-message-log', 'aria-label': 'Nearby notes' },
        me.notes.map(note => el('li', {}, note.text))) : el('p', {}, 'No notes nearby.'),
      me.canWriteNote ? [el('p', { class: 'lkd-terminal-meta' }, costText(me.noteCost)),
        messageForm('Leave a note here', 'note', 220, text => run({ action: 'note', text }))] :
        me.inventory.some(item => item.type === 'notepad') ? el('p', {}, 'Writing a note requires 1 AP.') : null,
    ];
  }

  function actions(view, submissions) {
    title.textContent = 'Nearby actions';
    const entries = view.me.interactions.filter(entry => entry.action !== 'submit' && entry.action !== 'drop' &&
      (!entry.item || entry.action === 'revive'));
    const sorted = entries.slice().sort((a, b) => {
      const order = action => primaryActions.indexOf(action) < 0 ? primaryActions.length : primaryActions.indexOf(action);
      return order(a.action) - order(b.action);
    });
    const destinations = Object.entries(view.me.destinations).sort(([, a], [, b]) => a - b);
    const select = el('select', { name: 'destination', required: true, 'aria-label': 'Destination' },
      el('option', { value: '' }, 'Select a destination'), destinations.map(([tile, mp]) =>
        el('option', { value: tile }, `${tile} · ${mp} MP`)));
    return [
      submissions.length ? button('Identification terminal · 1 AP', () => open('terminal'), 'lkd-button is-primary') : null,
      ...sorted.map(entry => actionButton(entry)),
      ...view.me.hud.blocked.map(entry => el('div', { class: 'lkd-blocked' }, el('b', {}, entry.label), el('small', {}, entry.reason))),
      destinations.length ? el('form', { class: 'lkd-form', onsubmit: async event => {
        event.preventDefault();
        if (Object.hasOwn(getView().me.destinations, select.value) && await move(select.value)) dialog.close();
      } }, el('label', {}, 'Destination', select),
      el('button', { type: 'submit', class: 'lkd-button' }, 'Move')) :
        (!entries.length && !submissions.length && !view.me.hud.blocked.length ? el('p', {}, 'No actions available here.') : null),
    ];
  }

  function update(force = false) {
    if (!session) return;
    const { kind, key } = session;
    const view = getView();
    const me = view.me;
    const submissions = me.interactions.filter(entry => entry.action === 'submit');
    const sections = {
      terminal: [me.submitted, submissions],
      item: [me.inventory, me.interactions, me.hud.flashlight, me.resources.ap],
      ability: [me.hud.abilities[key], me.interactions.filter(entry => ['signature', 'marker'].includes(entry.action))],
      actions: [me.interactions, me.destinations, me.hud.blocked],
      walkie: [me.radio, me.hud.effects],
      notes: [me.notes, me.canWriteNote, me.hud.effects, me.inventory],
      menu: [],
    };
    const stamp = JSON.stringify(sections[kind]);
    if (!force && lastKey === stamp) return;
    lastKey = stamp;
    const draft = new Map([...body.querySelectorAll('select, textarea')].map(node => [node.name, node.value]));
    const focused = body.contains(document.activeElement) ? document.activeElement : null;
    const render = {
      terminal: () => terminal(view, submissions),
      item: () => inventory(me, key),
      ability: () => ability(me, key),
      actions: () => actions(view, submissions),
      walkie: () => communications(me, kind),
      notes: () => communications(me, kind),
      menu: () => { title.textContent = 'Match menu'; return navigation; },
    };
    body.replaceChildren(...render[kind]().flat().filter(Boolean));
    // Keep drafts and keyboard focus through authoritative snapshot updates.
    for (const element of body.querySelectorAll('select, textarea')) {
      if (draft.has(element.name) && (element.tagName !== 'SELECT' ||
          [...element.options].some(option => option.value === draft.get(element.name)))) element.value = draft.get(element.name);
      if (focused?.name && focused.name === element.name) element.focus({ preventScroll: true });
    }
  }

  return { dialog, open, update, close: () => dialog.close() };
}
