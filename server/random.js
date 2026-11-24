export function randomInt(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 2 ** 32) throw new RangeError('Invalid range');
  const sample = new Uint32Array(1);
  const ceiling = Math.floor(2 ** 32 / limit) * limit;
  do { crypto.getRandomValues(sample); } while (sample[0] >= ceiling);
  return sample[0] % limit;
}

export const rollDie = () => 1 + randomInt(6);

export function shuffle(values, random = randomInt) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
