const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const pcDir = __dirname;
const rootDir = path.resolve(pcDir, '..');
const appOutDir = path.join(pcDir, 'app');
const skipWebBuild = process.argv.includes('--skip-web-build');

function loadEsbuild() {
  try {
    return require('esbuild');
  } catch {
    return require(path.join(rootDir, 'node_modules', 'esbuild'));
  }
}

async function main() {
  const rootDistDir = path.join(rootDir, 'dist');
  const rootDistIndex = path.join(rootDistDir, 'index.html');

  if (!skipWebBuild || !fs.existsSync(rootDistIndex)) {
    console.log('[gestion antiquite PC] Building web frontend...');
    execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });
  }

  if (!fs.existsSync(rootDistIndex)) {
    throw new Error(`Missing built frontend at ${rootDistDir}`);
  }

  fs.rmSync(appOutDir, { recursive: true, force: true });
  fs.mkdirSync(appOutDir, { recursive: true });

  console.log('[gestion antiquite PC] Copying built frontend assets...');
  fs.cpSync(rootDistDir, path.join(appOutDir, 'dist'), { recursive: true });

  const rootImagesDir = path.join(rootDir, 'src', 'assets', 'images');
  if (fs.existsSync(rootImagesDir)) {
    fs.cpSync(rootImagesDir, path.join(appOutDir, 'src', 'assets', 'images'), {
      recursive: true,
    });
  }

  const rootGuideDir = path.join(rootDir, 'docs', 'guide-utilisateur');
  if (fs.existsSync(rootGuideDir)) {
    fs.cpSync(rootGuideDir, path.join(appOutDir, 'docs', 'guide-utilisateur'), {
      recursive: true,
    });
  }

  console.log('[gestion antiquite PC] Bundling Express + SQLite backend...');
  const esbuild = loadEsbuild();
  const defaultVendorPubKey = (
    process.env.VENDOR_RECOVERY_PUBLIC_KEY ||
    process.env.VITE_VENDOR_RECOVERY_PUBLIC_KEY ||
    ''
  ).trim();
  const defaultAppEdition = (process.env.APP_EDITION_LABEL || 'ALPHA').trim() || 'ALPHA';
  const defaultTrialDays = String(
    Math.max(1, Math.min(365, Number.parseInt(process.env.LICENSE_TRIAL_DAYS || '7', 10) || 7))
  );
  const defaultLicenseRemoteUrl = (
    process.env.LICENSE_REMOTE_URL ||
    process.env.VITE_LICENSE_REMOTE_URL ||
    ''
  ).trim();

  await esbuild.build({
    entryPoints: [path.join(rootDir, 'server.ts')],
    outfile: path.join(appOutDir, 'server.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    sourcemap: false,
    define: {
      __DEFAULT_VENDOR_RECOVERY_PUBLIC_KEY__: JSON.stringify(defaultVendorPubKey),
      __VENDOR_RECOVERY_PUBLIC_KEY__: JSON.stringify(defaultVendorPubKey),
      __DEFAULT_APP_EDITION__: JSON.stringify(defaultAppEdition),
      __DEFAULT_TRIAL_DAYS__: JSON.stringify(defaultTrialDays),
      __DEFAULT_LICENSE_REMOTE_URL__: JSON.stringify(defaultLicenseRemoteUrl),
    },
    external: [
      'better-sqlite3',
      'express',
      'xlsx',
      'dotenv',
      'vite',
    ],
    banner: {
      js: [
        "import { createRequire as __createRequire } from 'node:module';",
        'const require = __createRequire(import.meta.url);',
      ].join('\n'),
    },
  });

  console.log('[gestion antiquite PC] Desktop assets prepared at', appOutDir);
}

main().catch((err) => {
  console.error('[gestion antiquite PC] Failed to prepare assets:', err);
  process.exit(1);
});
