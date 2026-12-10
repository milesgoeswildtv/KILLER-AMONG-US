import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const prototype = new URL('../prototypes/vertical-slice-001/', import.meta.url);
const vite = fileURLToPath(new URL('node_modules/vite/bin/vite.js', prototype));
execFileSync(process.execPath, [vite, 'build', '--config', 'vite.realtime.config.js'], {
  cwd: fileURLToPath(prototype),
  stdio: 'inherit',
  env: {
    ...process.env,
    LOCKDOWN_APP_BASE: '/realtime/',
    LOCKDOWN_APP_DIST: fileURLToPath(new URL('../public/realtime/', import.meta.url)),
    VITE_LOCKDOWN_API_BASE: '',
  },
});
