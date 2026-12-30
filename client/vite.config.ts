import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Any request to /api/... on the Vite dev server (port 5173)
    // is forwarded to our Express server (port 3001).
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
