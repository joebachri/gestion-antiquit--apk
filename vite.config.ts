import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  const rootPkgPath = path.resolve(__dirname, 'package.json');
  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8')) as {version?: string};

  const appVersion = (process.env.APP_VERSION || rootPkg.version || '1.0.0').trim() || '1.0.0';
  const androidVersionCode = String(
    Math.max(0, Number.parseInt(process.env.ANDROID_VERSION_CODE || '0', 10) || 0)
  );
  const updateManifestUrl = (process.env.UPDATE_MANIFEST_URL || '').trim();

  const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const defaultPublicAppUrl = rawAppUrl
    ? rawAppUrl.replace(/^(https?:\/\/)ais-dev-/i, '$1ais-pre-').replace(/\/+$/, '')
    : '';

  const rawBasePath = (process.env.VITE_BASE_PATH || '/').trim();
  const base = rawBasePath.endsWith('/') ? rawBasePath : `${rawBasePath}/`;

  const defaultVendorPubKey = (
    process.env.VENDOR_RECOVERY_PUBLIC_KEY ||
    process.env.VITE_VENDOR_RECOVERY_PUBLIC_KEY ||
    ''
  ).trim();
  const defaultAppEdition = (
    process.env.APP_EDITION_LABEL ||
    process.env.VITE_APP_EDITION_LABEL ||
    'ALPHA'
  ).trim();
  const defaultTrialDays = String(
    Math.max(1, Math.min(365, Number.parseInt(process.env.LICENSE_TRIAL_DAYS || '7', 10) || 7))
  );
  const defaultLicenseRemoteUrl = (
    process.env.LICENSE_REMOTE_URL ||
    process.env.VITE_LICENSE_REMOTE_URL ||
    ''
  ).trim();

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        manifest: false,
        includeAssets: ['app-icon.svg', 'app-icon-192.png'],
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,json}'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//, /^\/guide-utilisateur\//],
          cleanupOutdatedCaches: true,
        },
      }),
      {
        name: 'copy-guide-utilisateur-assets',
        closeBundle() {
          const srcGuideDir = path.resolve(__dirname, 'docs', 'guide-utilisateur');
          const outGuideDir = path.resolve(__dirname, 'dist', 'guide-utilisateur');
          if (fs.existsSync(srcGuideDir)) {
            fs.cpSync(srcGuideDir, outGuideDir, { recursive: true });
          }
        },
      },
    ],
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __ANDROID_VERSION_CODE__: JSON.stringify(androidVersionCode),
      __UPDATE_MANIFEST_URL__: JSON.stringify(updateManifestUrl),
      __DEFAULT_PUBLIC_APP_URL__: JSON.stringify(defaultPublicAppUrl),
      __DEFAULT_VENDOR_RECOVERY_PUBLIC_KEY__: JSON.stringify(defaultVendorPubKey),
      __VENDOR_RECOVERY_PUBLIC_KEY__: JSON.stringify(defaultVendorPubKey),
      __DEFAULT_APP_EDITION__: JSON.stringify(defaultAppEdition),
      __DEFAULT_TRIAL_DAYS__: JSON.stringify(defaultTrialDays),
      __DEFAULT_LICENSE_REMOTE_URL__: JSON.stringify(defaultLicenseRemoteUrl),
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
