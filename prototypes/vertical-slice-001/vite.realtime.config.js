import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
const here=relative=>fileURLToPath(new URL(relative,import.meta.url));
export default defineConfig({
  root:here('./realtime'),
  base:'/realtime/',
  publicDir:here('./public'),
  build:{outDir:here('./dist-realtime'),emptyOutDir:true},
});
