const pieces = [
  'The Firestarter', 'The Ghost', 'The Hustler', 'The Maverick',
  'The Opportunist', 'The Queenpin', 'The Renegade',
].map(name => ({
  name,
  file: name.toUpperCase() + '.PNG',
}));

export const suspects = [
  { name: 'Sam', piece: pieces[0] },
  { name: 'Kass' },
  { name: 'Michael' },
  { name: 'Ruby' },
  { name: 'Seal' },
  { name: 'Kate' },
  { name: 'REM' },
  { name: 'Tweeky' },
];

export const gamePieces = Object.fromEntries(suspects.filter(s => s.piece).map(s => [s.name, s.piece.file]));
const mapped = new Set(Object.values(gamePieces));
export const unassignedPieces = pieces.filter(piece => !mapped.has(piece.file));
export const gamePieceUrl = file => '/Game-Pieces/' + encodeURIComponent(file);
