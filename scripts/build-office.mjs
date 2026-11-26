import { build } from 'esbuild';

await build({
  entryPoints: ['client/office-scene.js'],
  outfile: 'public/generated/office-scene.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
});
