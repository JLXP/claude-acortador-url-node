import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The API already owns /dashboard and /:code, so the UI lives under /app.
  base: '/app/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/auth': 'http://localhost:3000' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.tsx'],
  },
});
