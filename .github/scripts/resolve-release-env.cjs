const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '../..');
const rootPkgPath = path.join(rootDir, 'package.json');
const pcPkgPath = path.join(rootDir, 'gestion-antiquite-pc', 'package.json');

const syncPc = process.argv.includes('--sync-pc');
const tagPrefix = (process.env.TAG_PREFIX || '').trim();

function extractSemver(raw) {
  const cleaned = String(raw || '').trim();
  const match = /(\d+\.\d+\.\d+)/.exec(cleaned);
  return match ? match[1] : '';
}

function appendKv(filePath, key, value) {
  if (!filePath) return;
  const line = `${key}=${String(value ?? '').replace(/\r?\n/g, ' ')}\n`;
  fs.appendFileSync(filePath, line, 'utf8');
}

function main() {
  const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
  const pkgVersion = extractSemver(rootPkg.version) || '1.0.0';

  let appVersion = extractSemver(process.env.APP_VERSION) || pkgVersion;
  if (appVersion === '0.0.0') {
    appVersion = '1.0.0';
  }

  const refType = (process.env.GITHUB_REF_TYPE || '').trim();
  const refName = (process.env.GITHUB_REF_NAME || '').trim();
  if (refType === 'tag' && refName) {
    let candidate = refName;
    if (tagPrefix && candidate.startsWith(tagPrefix)) {
      candidate = candidate.slice(tagPrefix.length);
    } else {
      candidate = candidate.replace(/^(pc-|mac-|iphone-|android-|web-)?v/i, '');
    }
    const tagSemver = extractSemver(candidate);
    if (tagSemver && tagSemver !== '0.0.0') {
      appVersion = tagSemver;
    }
  }

  const runNumberRaw = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '1', 10);
  const runNumber = Number.isFinite(runNumberRaw) && runNumberRaw > 0 ? runNumberRaw : 1;
  const androidVersionCode = String(1000 + runNumber);

  const repository = (process.env.GITHUB_REPOSITORY || 'joebachri/Gestion-alpha-').trim();
  const parts = repository.split('/').filter(Boolean);
  const owner = parts[0] || 'joebachri';
  const repoName = parts[1] || 'Gestion-alpha-';
  const ownerLower = owner.toLowerCase();

  const pagesBase = `/${repoName}/`;
  const pagesUrl = `https://${ownerLower}.github.io/${repoName}/`;

  const rawManifestUrl = (process.env.UPDATE_MANIFEST_URL || '').trim();
  const updateManifestUrl = /^https:\/\//i.test(rawManifestUrl)
    ? rawManifestUrl
    : `${pagesUrl}version.json`;

  if (syncPc && fs.existsSync(pcPkgPath)) {
    const pcPkg = JSON.parse(fs.readFileSync(pcPkgPath, 'utf8'));
    if (pcPkg.version !== appVersion) {
      pcPkg.version = appVersion;
      fs.writeFileSync(pcPkgPath, `${JSON.stringify(pcPkg, null, 2)}\n`, 'utf8');
    }
  }

  const envFile = process.env.GITHUB_ENV;
  appendKv(envFile, 'APP_VERSION', appVersion);
  appendKv(envFile, 'ANDROID_VERSION_CODE', androidVersionCode);
  appendKv(envFile, 'PAGES_BASE', pagesBase);
  appendKv(envFile, 'PAGES_URL', pagesUrl);
  appendKv(envFile, 'UPDATE_MANIFEST_URL', updateManifestUrl);

  const outputFile = process.env.GITHUB_OUTPUT;
  appendKv(outputFile, 'app_version', appVersion);
  appendKv(outputFile, 'android_version_code', androidVersionCode);
  appendKv(outputFile, 'pages_base', pagesBase);
  appendKv(outputFile, 'pages_url', pagesUrl);
  appendKv(outputFile, 'update_manifest_url', updateManifestUrl);

  console.log(
    `[resolve-release-env] APP_VERSION=${appVersion} ANDROID_VERSION_CODE=${androidVersionCode} UPDATE_MANIFEST_URL=${updateManifestUrl}`
  );
}

main();
