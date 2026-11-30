import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const byoCsp = (): Plugin => ({
  name: 'byo-csp',
  transformIndexHtml(html) {
    if (process.env.VITE_ENABLE_BYO === 'false') return html;
    // Opt-in build only: lets the user's chosen endpoint (their own key / Ollama / gateway) be reached. The default build keeps connect-src locked to Firebase.
    return html.replace("connect-src 'self'", "connect-src 'self' https: http://localhost:* http://127.0.0.1:*");
  },
});

export default defineConfig({
  plugins: [react(), byoCsp()],
  build: { target: 'es2022', sourcemap: false, rollupOptions: { input: { main: 'index.html', probe: 'probe.html', evalrun: 'eval.html' } } },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
