import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // Files, never data: or inline code: the page's Content-Security-Policy
    // allows only what comes from its own address (service/src/admin/page.ts).
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
