import { suspects } from './characters.js';
import { button, el, labeledSelect, submit } from './ui.js';

export function mountSettings(request) {
  const body = el('div', { class: 'suspects-content settings-content' });
  const status = el('p', { class: 'settings-status', role: 'status' });
  const dialog = el('dialog', { class: 'suspects-dialog settings-dialog', 'aria-labelledby': 'settings-title' });
  const heading = el('h2', { id: 'settings-title' }, 'Settings');
  dialog.append(el('header', { class: 'suspects-heading' }, heading,
    button('Close', () => dialog.close(), 'text-button')), status, body);
  document.body.append(dialog);
  let settings;
  let opening = 0;

  async function copy(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = label + ' copied.';
    } catch {
      status.textContent = 'Select the value to copy it.';
    }
  }

  async function post(form, route, data, done) {
    const control = form.querySelector('button[type=submit]');
    if (control.disabled) return;
    control.disabled = true;
    status.textContent = '';
    const generation = opening;
    try {
      const result = await request(route, data);
      if (dialog.open && generation === opening) done(result);
    } catch (error) {
      if (dialog.open && generation === opening) status.textContent = error.message;
    } finally { control.disabled = false; }
  }

  function redeemForm() {
    return el('form', { class: 'form-stack', onsubmit: event => {
      event.preventDefault();
      const form = event.currentTarget;
      post(form, '/api/settings/redeem', { code: form.elements.code.value }, grant => {
        settings.grant = grant;
        render();
        status.textContent = 'Game piece unlocked and equipped for new matches.';
      });
    } }, el('label', { class: 'field' }, 'Redeem code',
      el('input', { name: 'code', required: true, maxlength: 19, placeholder: 'KMA0-XXXX-XXXX-XXXX',
        autocomplete: 'off', spellcheck: 'false', class: 'redeem-input', autocapitalize: 'characters' })),
    submit('Redeem game piece'));
  }

  function equipForm(grant) {
    const suspect = suspects.find(s => s.id === grant.piece);
    return el('form', { class: 'settings-grant', onsubmit: event => {
      event.preventDefault();
      const form = event.currentTarget;
      post(form, '/api/settings/equip', { equipped: !grant.equipped }, changed => {
        settings.grant = changed;
        render();
        status.textContent = changed.equipped ? 'Game piece equipped for new matches.' : 'Standard marker selected.';
      });
    } },
    suspect ? el('img', { src: suspect.piece.file, alt: suspect.title + ' game piece' }) : null,
    el('div', { class: 'form-stack' },
      el('h3', {}, suspect?.title ?? grant.piece),
      el('p', { class: 'muted' }, grant.equipped ? 'Equipped for new matches' : 'Standard marker selected'),
      submit(grant.equipped ? 'Use standard marker' : 'Equip game piece')));
  }

  function issueForm() {
    const generated = el('div', { class: 'issued-code' });
    return el('section', { class: 'settings-block' }, el('h3', {}, 'Issue a piece code'),
      el('p', { class: 'muted' }, 'Ask the recipient to copy their Player ID from Settings. Only that account can redeem the code.'),
      el('form', { class: 'form-stack', onsubmit: event => {
        event.preventDefault();
        const form = event.currentTarget;
        generated.replaceChildren();
        post(form, '/api/settings/issue', { player: form.elements.player.value, piece: form.elements.piece.value },
          ({ code }) => {
            generated.replaceChildren(el('code', {}, code), button('Copy code', () => copy(code, 'Code')));
            status.textContent = 'Code generated. Share it with its intended player.';
          });
      } },
      el('label', { class: 'field' }, 'Recipient Player ID',
        el('input', { name: 'player', required: true, maxlength: 36, autocomplete: 'off', spellcheck: 'false' })),
      labeledSelect('Game piece', 'piece', suspects.map(s => [s.id, s.name + ' · ' + s.title])),
      submit('Generate code')),
      generated);
  }

  function render() {
    body.replaceChildren(el('section', { class: 'settings-block' }, el('h3', {}, 'Player ID'),
      el('p', { class: 'muted' }, 'Share this ID with the person assigning your game piece.'),
      el('div', { class: 'player-id' }, el('code', {}, settings.player),
        button('Copy Player ID', () => copy(settings.player, 'Player ID')))),
    el('section', { class: 'settings-block' }, el('h3', {}, 'Your game piece'),
      settings.grant ? equipForm(settings.grant) : redeemForm()),
    settings.canIssue ? issueForm() : null);
  }

  dialog.addEventListener('close', () => {
    opening++;
    settings = null;
    status.textContent = '';
    body.replaceChildren();
  });

  const trigger = button('Settings', async () => {
    const generation = ++opening;
    body.replaceChildren(el('p', { class: 'muted' }, 'Loading settings…'));
    dialog.showModal();
    try {
      const resolved = await request('/api/settings');
      if (!dialog.open || generation !== opening) return;
      settings = resolved;
      render();
    } catch (error) {
      if (!dialog.open || generation !== opening) return;
      body.replaceChildren(el('p', { role: 'alert' }, error.message));
    }
  }, 'text-button settings-trigger');
  const icon = el('span', { class: 'settings-icon', 'aria-hidden': 'true' }, '⚙');
  trigger.replaceChildren(icon, el('span', { class: 'settings-label' }, 'Settings'));
  trigger.setAttribute('aria-label', 'Settings');
  return trigger;
}
