import { el } from './ui.js';

const patterns = [
  [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9],
];

export function movementDie(value, animated) {
  return el('span', {
    class: animated ? 'movement-die throwing' : 'movement-die',
    role: 'img', 'aria-label': `Movement roll: ${value}`,
  }, el('span', { class: 'die-perspective', 'aria-hidden': 'true' },
    el('span', { class: 'die-cube', 'data-value': value },
      patterns.map((positions, index) => el('span', { class: 'die-face face-' + (index + 1) },
        positions.map(position => el('i', { class: 'pip-' + position })))))),
  el('strong', { class: 'die-number', 'aria-hidden': 'true' }, String(value)));
}
