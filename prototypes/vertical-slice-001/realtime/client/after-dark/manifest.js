import { roster } from '../../shared/roster.js';

const photo = (id, name, category, options = {}) => ({
  id, name, category, type: 'image', src: 'after-dark/' + id + '.webp', duration: 11, weight: 1,
  animation: 'drift', transition: 'dissolve', ...options,
});

export const categoryWeights = { character: 3, cast: 4, cinematic: 6, surveillance: 1.3, blackout: 1.1 };

const video = (id, name, category, options = {}) => ({
  id: 'reel-' + id, name, category, type: 'video',
  src: 'behind-the-degens/' + id + '.mp4',
  poster: 'behind-the-degens/' + id + '.webp',
  duration: 8, transition: 'dissolve', ...options,
});

export const promotionalScenes = [
  video('control-room', 'Control Room', 'cinematic', {mobile: '62% 50%', duration: 9, opening: true}),
  video('corridor-chase', 'Corridor Chase', 'cinematic', {mobile: '65% 50%', duration: 9, opening: true}),
  video('tunnel-ritual', 'Tunnel Ritual', 'cinematic', {mobile: '48% 50%', duration: 5}),
  video('cast-montage', 'Cast Montage', 'cinematic'),
  ...[
    ...roster.map(({id, name}) => ({id, name, characters: [id]})),
    {id: 'prismite', name: 'PRISMITE'},
  ].map(({id, name, characters}) => video(id, name, 'cast', {
    characters, focal: '12% 50%', mobile: '32% 50%',
  })),
];

export function characterScene(person, role) {
  return photo(person.id + '-' + role, person.name, 'character', {
    src: person.variants[role].art, poster: person.variants[role].portrait, characters:[person.id],
    animation:'none', duration:10, transition:'dissolve', contain:true,
  });
}

export const scenes = [
  ...roster.flatMap(person => ['survivor','killer'].map(role => characterScene(person,role))),
  ...promotionalScenes,
];
