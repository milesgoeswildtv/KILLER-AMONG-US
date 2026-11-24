import { button, el } from './ui.js';

const tabs = [['evidence', 'Evidence'], ['hand', 'My hand'], ['deduction', 'Deduction'], ['public', 'Public case']];
const marks = ['Unknown', 'Cleared', 'Suspect'];
const categories = { who: 'Suspects', weapon: 'Weapons', room: 'Rooms' };

function cards(values) {
  if (!values.length) return el('p', { class: 'muted' }, 'No cards in this hand.');
  return el('ul', { class: 'case-cards' }, values.map(card => card ? el('li', {},
    el('small', {}, card.type), el('span', {}, card.name)) :
    el('li', { class: 'card-back', 'aria-label': 'Face-down card' }, '♠')));
}

export class Casebook {
  constructor() {
    this.tab = 'evidence';
    this.root = el('section', { class: 'panel casebook', 'aria-label': 'Casebook' });
  }

  update(view, label) {
    const data = { matchId: view.matchId, me: view.me.id, hand: view.me.hand, evidence: view.me.evidence,
      public: view.publicCase, pools: view.pools, tab: this.tab };
    const snapshot = JSON.stringify(data);
    if (snapshot === this.snapshot) return;
    this.snapshot = snapshot;
    const navigation = el('div', { class: 'tabbar', 'aria-label': 'Casebook sections' }, tabs.map(([id, title]) => {
      const tab = button(title, () => {
        this.tab = id;
        this.update(view, label);
        this.root.querySelector('[aria-pressed="true"]')?.focus();
      }, 'tab');
      tab.setAttribute('aria-pressed', this.tab === id);
      return tab;
    }));
    this.root.replaceChildren(el('header', { class: 'panel-heading' }, el('div', {},
      el('span', { class: 'kicker' }, this.tab === 'public' ? 'SHARED RECORD' : 'PRIVATE RECORD'),
      el('h2', {}, 'Casebook'))), navigation);
    const content = el('div', { class: 'case-content' });
    if (this.tab === 'hand') content.append(cards(data.hand));
    if (this.tab === 'evidence') {
      content.append(data.evidence.length ? el('ul', { class: 'notes' }, data.evidence.map(c => el('li', {}, c.text)))
        : el('p', { class: 'muted' }, 'Verified clues from successful searches appear here.'));
    }
    if (this.tab === 'public') {
      if (!data.public.testimony.length && !data.public.hands.length) {
        content.append(el('p', { class: 'muted' }, 'Public testimony and exposed hands appear here.'));
      }
      for (const entry of data.public.testimony) content.append(el('article', { class: 'note' },
        el('small', {}, label(entry.player)), el('p', {}, entry.text)));
      for (const entry of data.public.hands) content.append(el('article', { class: 'note' },
        el('small', {}, label(entry.player) + ' · exposed hand'), cards(entry.cards)));
    }
    if (this.tab === 'deduction') content.append(this.deduction(data));
    this.root.append(content);
  }

  deduction(data) {
    const key = `kau:deduction:${data.matchId}:${data.me}`;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { /* storage unavailable */ }
    return el('div', { class: 'deduction' }, Object.entries(categories).map(([category, title]) =>
      el('details', { open: category === 'who' }, el('summary', {}, title), data.pools[category].map(name => {
        const keyName = category + ':' + name;
        const select = el('select', {
          'aria-label': 'Mark ' + name,
          onchange: event => {
            saved[keyName] = event.currentTarget.value;
            try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* preference remains on this page */ }
          },
        }, marks.map(mark => el('option', {}, mark)));
        select.value = marks.includes(saved[keyName]) ? saved[keyName] : marks[0];
        return el('label', {}, name, select);
      }))));
  }
}
