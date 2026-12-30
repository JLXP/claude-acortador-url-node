import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const API = 'http://localhost:3000';

export default defineConfig({
  // The API already owns /dashboard and /:code, so the UI lives under /app.
  base: '/app/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/auth': API,
      // changeOrigin: the API builds short links from the Host header, and only
      // the API (not this dev server) can resolve them.
      '/urls': { target: API, changeOrigin: true },
      '/dashboard': { target: API, changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.tsx'],
  },
});
