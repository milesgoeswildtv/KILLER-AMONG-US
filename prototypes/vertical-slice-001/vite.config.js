import { defineConfig } from 'vite';

const inspectionHost = process.env.LOCKDOWN_PREVIEW_HOST;
export default defineConfig({
  base: '/v0.2/',
  server: { allowedHosts: inspectionHost ? [inspectionHost] : [] },
  preview: { allowedHosts: inspectionHost ? [inspectionHost] : [] },
});
