import { suspects } from './characters.js';
import { button, el } from './ui.js';

const tabs = [['dossier', 'Dossier'], ['gold', 'Gold card'], ['killer', 'Killer card'], ['piece', 'Game piece']];

function artwork(url, alt, className) {
  return el('img', { src: url, alt, class: className, decoding: 'async' });
}

function artPanel(url, alt, className) {
  const image = artwork(url, alt, 'dossier-art');
  return el('figure', { class: 'dossier-figure ' + className }, image,
    el('figcaption', {}, el('a', { href: url, target: '_blank', rel: 'noopener', class: 'text-button',
      'aria-label': 'View full-size ' + alt }, 'View full size')));
}

export function mountSuspects() {
  const content = el('div', { class: 'suspects-content' });
  const dialog = el('dialog', { class: 'suspects-dialog', 'aria-labelledby': 'suspects-title' });
  const heading = el('h2', { id: 'suspects-title' }, 'Suspects');
  const subtitle = el('p', { class: 'suspects-subtitle' });
  const close = button('Close', () => dialog.close(), 'text-button');
  const header = el('header', { class: 'suspects-heading' }, el('div', {}, heading, subtitle), close);
  dialog.append(header, content);
  document.body.append(dialog);

  let selected = 0;
  let activeTab = 'dossier';
  let rosterScroll = 0;

  function showRoster(restoreFocus = false) {
    heading.textContent = 'Suspects';
    subtitle.textContent = suspects.length + ' profiles';
    const cards = suspects.map((suspect, index) => {
      const card = button('', () => {
        rosterScroll = content.scrollTop;
        selected = index;
        activeTab = 'dossier';
        showSuspect('back');
      }, 'suspect-gold');
      card.setAttribute('aria-label', suspect.name + ' · ' + suspect.title);
      const image = artwork(suspect.cover, '', 'suspect-cover');
      image.loading = index < 4 ? 'eager' : 'lazy';
      image.width = 360;
      image.height = 540;
      card.append(image);
      return card;
    });
    content.replaceChildren(el('div', { class: 'suspect-grid' }, cards));
    content.scrollTop = rosterScroll;
    if (restoreFocus) cards[selected].focus({ preventScroll: true });
  }

  function detailArt(suspect) {
    switch (activeTab) {
      case 'gold':
        return artPanel(suspect.goldCard, suspect.name + ' gold suspect card', 'card-art');
      case 'killer':
        return artPanel(suspect.killerCard, suspect.name + ' Killer variation', 'card-art killer-art');
      case 'piece':
        return el('div', { class: 'dossier-piece' }, artPanel(suspect.piece.file, suspect.title + ' game piece', 'piece-art'),
          el('p', { class: 'muted' }, 'Playable by its assigned CrashØut account. Have a code? Redeem it in Settings.'));
      default:
        return el('div', { class: 'dossier-overview' },
          artPanel(suspect.goldCard, suspect.name + ' gold suspect card', 'overview-card'),
          suspect.profile ? artPanel(suspect.profile, suspect.name + ' dossier infographic', 'profile-art')
            : el('div', { class: 'dossier-fallback' },
              el('h3', {}, suspect.title), el('p', { class: 'muted' }, 'An infographic is unavailable for this suspect.'),
              artPanel(suspect.piece.file, suspect.title + ' game piece', 'piece-art')));
    }
  }

  function showSuspect(focus) {
    const suspect = suspects[selected];
    heading.textContent = suspect.name;
    subtitle.textContent = suspect.title;
    const back = button('← All suspects', () => showRoster(true), 'text-button suspects-back');
    const step = direction => {
      selected = (selected + direction + suspects.length) % suspects.length;
      showSuspect(direction < 0 ? 'previous' : 'next');
    };
    const previous = button('‹', () => step(-1), 'icon-button');
    previous.setAttribute('aria-label', 'Previous suspect');
    const next = button('›', () => step(1), 'icon-button');
    next.setAttribute('aria-label', 'Next suspect');
    const controls = el('nav', { class: 'dossier-navigation', 'aria-label': 'Suspect navigation' }, back,
      el('div', { class: 'dossier-pager' }, previous, el('span', {}, (selected + 1) + ' / ' + suspects.length), next));
    const tabButtons = tabs.map(([id, label]) => {
      const tab = button(label, () => { activeTab = id; showSuspect(id); }, 'tab');
      tab.setAttribute('aria-pressed', activeTab === id);
      return tab;
    });
    content.replaceChildren(el('div', { class: 'dossier-controls' }, controls,
      el('div', { class: 'tabbar dossier-tabs', 'aria-label': 'Dossier sections' }, tabButtons)),
      el('div', { class: 'dossier-body' }, detailArt(suspect)));
    content.scrollTop = 0;
    const target = { back, previous, next }[focus] ?? tabButtons[tabs.findIndex(([id]) => id === focus)];
    target?.focus();
  }

  return button('Suspects', () => {
    rosterScroll = 0;
    showRoster();
    dialog.showModal();
  }, 'text-button suspects-trigger');
}
