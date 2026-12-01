import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built files are served by Sanic from /static/station/
export default defineConfig({
  plugins: [react()],
  base: '/static/station/',
  build: { outDir: '../app/static/station', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8000' } },
});
