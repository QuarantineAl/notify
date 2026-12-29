import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// The icons are copied into our code, so Vite doesn't know of their license.
const iconLicense: Plugin = {
  name: 'icon-license',
  generateBundle() {
    const source = readFileSync(new URL('./src/components/tabler-license.txt', import.meta.url));
    this.emitFile({ type: 'asset', fileName: 'tabler-license.txt', source });
  },
};

export default defineConfig({
  plugins: [react(), iconLicense],
  build: {
    // Files, never data: or inline code: the page's Content-Security-Policy
    // allows only what comes from its own address (service/src/admin/page.ts).
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    // Of the packages in the built files, which must come with them.
    license: { fileName: 'license.md' },
  },
});
