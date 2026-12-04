import { build } from 'esbuild';

await build({
  entryPoints: ['client/room-scene.js', 'client/headquarters-scene.js', 'client/fx-lab.js'],
  outdir: 'public/generated',
  splitting: true,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
});
