import { defineConfig } from 'vite';

const inspectionHost = process.env.LOCKDOWN_PREVIEW_HOST;
export default defineConfig({
  server: { allowedHosts: inspectionHost ? [inspectionHost] : [] },
  preview: { allowedHosts: inspectionHost ? [inspectionHost] : [] },
});
