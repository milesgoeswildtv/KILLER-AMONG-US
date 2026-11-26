import { build } from 'esbuild';

await build({
  entryPoints: ['client/room-scene.js'],
  outfile: 'public/generated/room-scene.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
});
