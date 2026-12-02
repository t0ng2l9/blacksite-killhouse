import { defineConfig } from 'vite';

import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  server: {
    port: 5173,
    strictPort: false,
  },

  build: {
    target: 'es2022',
    sourcemap: false,
  },

  plugins: [cloudflare()]
});