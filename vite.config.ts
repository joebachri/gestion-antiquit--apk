import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const defaultPublicAppUrl = rawAppUrl
    ? rawAppUrl.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-')
    : '';

  const rawBasePath = (process.env.VITE_BASE_PATH || '/').trim();
  const base = rawBasePath.endsWith('/') ? rawBasePath : `${rawBasePath}/`;

  return {
    base,
    plugins: [react(), tailwindcss()],
    define: {
      __DEFAULT_PUBLIC_APP_URL__: JSON.stringify(defaultPublicAppUrl),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
