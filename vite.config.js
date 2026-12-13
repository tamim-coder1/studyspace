import { defineConfig } from 'vite';

const previewHostAllowlist = ['.e2b.app'];

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: previewHostAllowlist,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: true,
    allowedHosts: previewHostAllowlist,
  },
});
