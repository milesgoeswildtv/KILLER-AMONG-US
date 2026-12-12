import { suspects } from '../../../../../public/characters.js';

const portrait = id => 'portrait-' + id + '.webp';
export const artwork = Object.fromEntries(suspects.map(person => [person.id, { portrait: portrait(person.id) }]));

// Add optional role-specific stills, idle loops, equipment, or approved cosmetic media here by canonical roster ID.
export const profileMedia = {};

const photo = (id, name, category, options = {}) => ({
  id, name, category, type: 'image', src: id + '.webp', duration: 11, weight: 1,
  animation: 'drift', transition: 'dissolve', ...options,
});

export const categoryWeights = { character: 4, cast: .8, surveillance: 1.3, blackout: 1.1, detail: 1.3 };

export const scenes = [
  ...suspects.map(({ id, name }, i) => photo('portrait-' + id, id === 'sam' ? 'Samoxic' : name, 'character', {
    characters: [id], animation: i % 2 ? 'push' : 'drift', transition: i % 3 ? 'dissolve' : 'shutter',
    focal: '50% 14%', mobile: '52% 12%', duration: 10 + i % 5,
  })),
  ...[
    ['sam', 'kass', 'andu'], ['greatlegs', 'leda', 'squeaky'],
    ['john-wick', 'highsmokezz', 'wescoastin'], ['taytrash', 'noah-buddy', '3eys'],
  ].map((characters, i) => photo('cast-' + (i + 1), 'Suspect contact sheet', 'cast', {
    characters, animation: 'parallax', transition: i % 2 ? 'exposure' : 'burn',
  })),
  ...[
    ['hq-vault', 'The Vault'], ['hq-workshop', 'Workshop'],
    ['hq-high-roller', 'High Roller'], ['hq-casino', 'Casino Floor'],
  ].map(([id, name], i) => photo(id, name, 'surveillance', {
    animation: i % 2 ? 'handheld' : 'push', transition: i % 2 ? 'switch' : 'signal',
    effects: i % 2 ? ['scanlines', 'interference'] : ['scanlines', 'haze'], mobile: '63% 40%', audio: 'ventilation',
  })),
  ...[
    ['blackout-gate', 'Security gate'], ['blackout-tunnels', 'The Underbelly'],
    ['blackout-flashlight', 'Unpowered HQ'], ['blackout-control', 'Control Room'],
  ].map(([id, name], i) => photo(id, name, 'blackout', {
    animation: 'breathe', transition: i % 2 ? 'dark' : 'cut', duration: 9,
    effects: i % 2 ? ['shadow', 'pulse'] : ['shadow', 'flashlight'], focal: '64% 44%', mobile: '65% 32%', audio: 'electrical_hum',
  })),
  ...['sam', 'kass', 'greatlegs', 'leda', 'john-wick', 'andu'].map((id, i) =>
    photo('detail-' + id, id === 'sam' ? 'Samoxic' : suspects.find(person => person.id === id).name, 'detail', {
      characters: [id], focal: '50% 30%', mobile: '52% 26%', animation: 'pull', transition: i % 2 ? 'interrupted' : 'corrupt',
    })),
];
