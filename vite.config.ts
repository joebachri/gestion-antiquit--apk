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
    plugins: [react(), tailwindcss()],
    define: {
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
