import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // Transpile ES2020+ syntax (?. / ?? / 1_000) so iOS 12.5 Safari parses the module cleanly
    // while keeping fast native ES modules for all modern devices
    target: ['es2017', 'safari12'],
    cssTarget: 'safari12'
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': 'http://localhost:3001',
      '/uploads': 'http://localhost:3001',
      '/screensavers': 'http://localhost:3001'
    }
  }
});
