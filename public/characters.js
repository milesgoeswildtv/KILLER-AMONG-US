const roster = [
  ['sam', 'Sam', 'The Firestarter'],
  ['kass', 'Kass', 'The Queenpin'],
  ['3eys', '3EYS', 'The Renegade'],
  ['andu', 'aNDu', 'The Opportunist'],
  ['greatlegs', 'Greatlegs', 'The Riotress'],
  ['highsmokezz', 'Highsmokezz', 'The Remnant', false],
  ['john-wick', 'John Wick', 'The Hustler'],
  ['leda', 'Leda', 'The Hellcat'],
  ['noah-buddy', 'Noah Buddy', 'The Ghost'],
  ['squeaky', 'Squeaky', 'The Sleeper'],
  ['taytrash', 'Taytrash', 'The Delinquent'],
  ['wescoastin', 'Wescoastin', 'The Maverick'],
];

export const suspects = roster.map(([id, name, title, hasProfile = true]) => {
  const root = '/characters/' + id;
  return {
    id, name, title,
    cover: root + '/cover.webp',
    goldCard: root + '/suspect.webp',
    killerCard: root + '/killer.webp',
    profile: hasProfile ? root + '/profile.webp' : null,
    piece: { file: root + '/piece.webp', token: root + '/token.webp' },
  };
});

export const gamePieces = Object.fromEntries(suspects.map(s => [s.name, s.piece.token]));
