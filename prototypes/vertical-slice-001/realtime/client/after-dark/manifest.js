import { roster } from '../../shared/roster.js';

const photo = (id, name, category, options = {}) => ({
  id, name, category, type: 'image', src: 'after-dark/' + id + '.webp', duration: 11, weight: 1,
  animation: 'drift', transition: 'dissolve', ...options,
});

export const categoryWeights = { character: 3, cast: 2, surveillance: 1.3, blackout: 1.1 };
export const promotionalScenes = [];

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
