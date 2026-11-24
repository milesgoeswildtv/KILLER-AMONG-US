import { gamePieceUrl, suspects, unassignedPieces } from './characters.js';
import { button, el } from './ui.js';

function artwork(url, alt, className) {
  return el('img', { src: url, alt, class: className, decoding: 'async', loading: 'lazy' });
}

function pieceFigure(piece) {
  return el('figure', { class: 'gallery-piece' },
    artwork(gamePieceUrl(piece.file), piece.name + ' game piece', 'gallery-piece-image'),
    el('figcaption', {}, piece.name));
}

export function mountSuspects() {
  const content = el('div', { class: 'suspects-content' });
  const dialog = el('dialog', { class: 'suspects-dialog', 'aria-labelledby': 'suspects-title' });
  const heading = el('h2', { id: 'suspects-title' }, 'Suspects');
  const close = button('Close', () => dialog.close(), 'text-button');
  let selected;
  const back = button('← All suspects', () => showRoster(selected?.name), 'text-button suspects-back');
  dialog.append(el('header', { class: 'suspects-heading' }, heading, close), content);
  document.body.append(dialog);

  function showRoster(focusName) {
    heading.textContent = 'Suspects';
    const cards = suspects.map(suspect => {
      const card = button('', () => showSuspect(suspect), 'suspect-gold');
      card.dataset.suspect = suspect.name;
      if (suspect.goldCard) card.append(artwork(suspect.goldCard, '', 'suspect-card-art'));
      card.append(el('span', { class: 'suspect-card-name' }, suspect.name));
      return card;
    });
    content.replaceChildren(
      el('div', { class: 'suspect-grid' }, cards),
      el('details', { class: 'unassigned-pieces' },
        el('summary', {}, 'Game pieces awaiting a suspect match'),
        el('div', { class: 'gallery-piece-grid' }, unassignedPieces.map(pieceFigure))));
    if (focusName) cards.find(card => card.dataset.suspect === focusName)?.focus();
    selected = null;
  }

  function showSuspect(suspect) {
    selected = suspect;
    heading.textContent = suspect.name;
    const detail = el('div', { class: 'suspect-detail' },
      el('section', { class: 'suspect-variation' },
        el('h3', {}, 'Killer variation'),
        suspect.killerCard
          ? artwork(suspect.killerCard, suspect.name + ' Killer card', 'suspect-card-art')
          : el('p', { class: 'muted' }, 'Killer card artwork unavailable.')),
      el('section', { class: 'suspect-variation' },
        el('h3', {}, 'Game piece'),
        suspect.piece ? pieceFigure(suspect.piece)
          : el('p', { class: 'muted' }, 'Game piece assignment unavailable.')));
    content.replaceChildren(back, detail);
    content.scrollTop = 0;
    back.focus();
  }

  return button('Suspects', () => {
    showRoster();
    dialog.showModal();
  }, 'text-button suspects-trigger');
}
