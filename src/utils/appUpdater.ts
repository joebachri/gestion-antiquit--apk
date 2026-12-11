import { Capacitor } from '@capacitor/core';

export type AppRuntimePlatform =
  | 'windows_pc'
  | 'mac_desktop'
  | 'android_apk'
  | 'ios_pwa'
  | 'web';

export type AppUpdateStatus =
  | 'available'
  | 'up_to_date'
  | 'offline'
  | 'not_configured'
  | 'error';

export interface RemotePlatformReleaseInfo {
  version: string;
  downloadUrl?: string;
  secondaryDownloadUrl?: string;
  secondaryLabel?: string;
  releasePageUrl?: string;
  versionCode?: number;
  notesFr?: string;
  notesAr?: string;
  notesEn?: string;
  mandatory?: boolean;
  publishedAt?: string;
}

export interface RemoteUpdateManifest {
  schemaVersion: number;
  generatedAt?: string;
  releasePageUrl?: string;
  latestVersion?: string;
  notesFr?: string;
  notesAr?: string;
  notesEn?: string;
  mandatory?: boolean;
  platforms?: {
    windows_pc?: RemotePlatformReleaseInfo;
    mac_desktop?: RemotePlatformReleaseInfo;
    android_apk?: RemotePlatformReleaseInfo;
    ios_pwa?: RemotePlatformReleaseInfo;
    web?: RemotePlatformReleaseInfo;
  };
}

export interface AppUpdateCheckResult {
  status: AppUpdateStatus;
  platform: AppRuntimePlatform;
  currentVersion: string;
  currentVersionCode: number;
  latestVersion: string;
  latestVersionCode?: number;
  downloadUrl?: string;
  secondaryDownloadUrl?: string;
  secondaryLabel?: string;
  releasePageUrl?: string;
  notesFr?: string;
  notesAr?: string;
  notesEn?: string;
  mandatory?: boolean;
  publishedAt?: string;
  manifestUrl?: string;
  pwaWaitingRefresh?: boolean;
  errorMessage?: string;
}

const SESSION_DISMISS_KEY = 'ga_update_dismissed_version_v1';

let pwaUpdateRunner: ((reloadPage?: boolean) => Promise<void>) | null = null;
let pwaUpdateWaiting = false;

export function setPwaUpdateRunner(runner: ((reloadPage?: boolean) => Promise<void>) | null): void {
  pwaUpdateRunner = runner;
}

export function notifyPwaUpdateReady(): void {
  pwaUpdateWaiting = true;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app-pwa-update-ready'));
  }
}

export function isPwaUpdateWaiting(): boolean {
  return pwaUpdateWaiting;
}

export async function applyPwaUpdateNow(): Promise<boolean> {
  if (pwaUpdateRunner) {
    await pwaUpdateRunner(true);
    return true;
  }
  return false;
}

export function isSafeHttpsUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isPreviewOrLocalHost(hostname?: string | null): boolean {
  const host = (hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local')
  ) {
    return true;
  }
  if (/^ais-(dev|pre)-/i.test(host)) {
    return true;
  }
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
    return true;
  }
  return false;
}

function normalizeSemverSegments(raw?: string | null): [number, number, number] {
  const cleaned = (raw || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .trim();
  if (!cleaned) return [0, 0, 0];
  const parts = cleaned.split('.').map((part) => {
    const digits = /^\d+/.exec(part.trim())?.[0];
    return digits ? Number.parseInt(digits, 10) : 0;
  });
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function compareSemver(a: string, b: string): number {
  const pa = normalizeSemverSegments(a);
  const pb = normalizeSemverSegments(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export function detectRuntimePlatform(): AppRuntimePlatform {
  if (typeof window !== 'undefined' && window.desktopPc?.isDesktopPc) {
    return window.desktopPc.platform === 'darwin' ? 'mac_desktop' : 'windows_pc';
  }

  try {
    const capPlatform = Capacitor.getPlatform();
    if (Capacitor.isNativePlatform()) {
      if (capPlatform === 'android') return 'android_apk';
      if (capPlatform === 'ios') return 'ios_pwa';
    }
  } catch {
    // ignore Capacitor detection errors in browser
  }

  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || '';
    const isAppleMobile =
      /iPhone|iPad|iPod/i.test(ua) ||
      (/Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1);
    if (isAppleMobile) {
      return 'ios_pwa';
    }
  }

  return 'web';
}

export async function getLocalAppVersion(): Promise<string> {
  if (typeof window !== 'undefined' && typeof window.desktopPc?.getAppVersion === 'function') {
    try {
      const desktopVer = (await window.desktopPc.getAppVersion())?.trim();
      if (desktopVer) {
        return desktopVer.replace(/^v/i, '');
      }
    } catch {
      // fallback to build constant
    }
  }

  const injected =
    typeof __APP_VERSION__ !== 'undefined' && typeof __APP_VERSION__ === 'string'
      ? __APP_VERSION__.trim()
      : '';
  return injected.replace(/^v/i, '') || '1.0.0';
}

function getLocalAndroidVersionCode(): number {
  const raw =
    typeof __ANDROID_VERSION_CODE__ !== 'undefined' && typeof __ANDROID_VERSION_CODE__ === 'string'
      ? __ANDROID_VERSION_CODE__
      : '0';
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function buildManifestUrlFromBase(baseUrl: string): string {
  if (!isSafeHttpsUrl(baseUrl)) return '';
  try {
    const parsed = new URL(baseUrl.trim());
    if (isPreviewOrLocalHost(parsed.hostname)) return '';
    if (parsed.pathname.endsWith('/version.json') || parsed.pathname.endsWith('version.json')) {
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    }
    const cleanPath = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`;
    parsed.pathname = `${cleanPath}version.json`;
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function getUpdateManifestUrl(shopPublicAppUrl?: string): string {
  const buildManifestUrl =
    typeof __UPDATE_MANIFEST_URL__ !== 'undefined' && typeof __UPDATE_MANIFEST_URL__ === 'string'
      ? __UPDATE_MANIFEST_URL__.trim()
      : '';
  if (isSafeHttpsUrl(buildManifestUrl)) {
    try {
      const parsed = new URL(buildManifestUrl);
      if (!isPreviewOrLocalHost(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // continue to fallbacks
    }
  }

  const envManifest =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as unknown as { env?: Record<string, unknown> }).env?.VITE_UPDATE_MANIFEST_URL === 'string'
      ? ((import.meta as unknown as { env: Record<string, string> }).env.VITE_UPDATE_MANIFEST_URL || '').trim()
      : '';
  if (isSafeHttpsUrl(envManifest)) {
    try {
      const parsed = new URL(envManifest);
      if (!isPreviewOrLocalHost(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      // continue to fallbacks
    }
  }

  if (shopPublicAppUrl) {
    const fromShop = buildManifestUrlFromBase(shopPublicAppUrl);
    if (fromShop) return fromShop;
  }

  const defaultPublicUrl =
    typeof __DEFAULT_PUBLIC_APP_URL__ !== 'undefined' && typeof __DEFAULT_PUBLIC_APP_URL__ === 'string'
      ? __DEFAULT_PUBLIC_APP_URL__.trim()
      : '';
  if (defaultPublicUrl) {
    const fromDefault = buildManifestUrlFromBase(defaultPublicUrl);
    if (fromDefault) return fromDefault;
  }

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, origin } = window.location;
    if (protocol === 'https:' && !isPreviewOrLocalHost(hostname)) {
      const basePath =
        typeof import.meta !== 'undefined' &&
        typeof (import.meta as unknown as { env?: Record<string, unknown> }).env?.BASE_URL === 'string'
          ? (import.meta as unknown as { env: Record<string, string> }).env.BASE_URL
          : '/';
      const normalizedBase = basePath.startsWith('/') ? basePath : `/${basePath}`;
      const fromWindow = buildManifestUrlFromBase(`${origin}${normalizedBase}`);
      if (fromWindow) return fromWindow;
    }
  }

  return '';
}

export function dismissUpdateVersionForSession(version: string): void {
  if (typeof window === 'undefined') return;
  const clean = (version || '').trim().replace(/^v/i, '');
  if (!clean) return;
  try {
    window.sessionStorage.setItem(SESSION_DISMISS_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function isUpdateVersionDismissed(version: string): boolean {
  if (typeof window === 'undefined') return false;
  const clean = (version || '').trim().replace(/^v/i, '');
  if (!clean) return false;
  try {
    const saved = (window.sessionStorage.getItem(SESSION_DISMISS_KEY) || '').trim().replace(/^v/i, '');
    return Boolean(saved && saved === clean);
  } catch {
    return false;
  }
}

export async function openSafeUpdateUrl(url: string): Promise<boolean> {
  if (!isSafeHttpsUrl(url)) return false;
  const safeUrl = new URL(url.trim()).toString();

  if (typeof window !== 'undefined' && typeof window.desktopPc?.openExternal === 'function') {
    try {
      return Boolean(await window.desktopPc.openExternal(safeUrl));
    } catch {
      return false;
    }
  }

  if (typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = safeUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  }

  return false;
}

export async function checkForAppUpdate(options?: {
  force?: boolean;
  shopPublicAppUrl?: string;
  signal?: AbortSignal;
}): Promise<AppUpdateCheckResult> {
  const platform = detectRuntimePlatform();
  const currentVersion = await getLocalAppVersion();
  const currentVersionCode = getLocalAndroidVersionCode();
  const waitingRefresh = (platform === 'web' || platform === 'ios_pwa') && pwaUpdateWaiting;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      platform,
      currentVersion,
      currentVersionCode,
      latestVersion: currentVersion,
      pwaWaitingRefresh: waitingRefresh,
    };
  }

  const manifestUrl = getUpdateManifestUrl(options?.shopPublicAppUrl);
  if (!manifestUrl) {
    if (waitingRefresh) {
      return {
        status: 'available',
        platform,
        currentVersion,
        currentVersionCode,
        latestVersion: currentVersion,
        pwaWaitingRefresh: true,
      };
    }
    return {
      status: 'not_configured',
      platform,
      currentVersion,
      currentVersionCode,
      latestVersion: currentVersion,
      pwaWaitingRefresh: false,
    };
  }

  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), 9000);
  const externalSignal = options?.signal;
  const onExternalAbort = () => timeoutController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      return {
        status: 'error',
        platform,
        currentVersion,
        currentVersionCode,
        latestVersion: currentVersion,
        manifestUrl,
        pwaWaitingRefresh: waitingRefresh,
        errorMessage: 'Request aborted',
      };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const sep = manifestUrl.includes('?') ? '&' : '?';
    const requestUrl = `${manifestUrl}${sep}t=${Date.now()}`;
    const response = await fetch(requestUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      signal: timeoutController.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const manifest = (await response.json()) as RemoteUpdateManifest;
    if (!manifest || typeof manifest !== 'object') {
      throw new Error('Invalid update manifest');
    }

    const platformRelease = manifest.platforms?.[platform] || (platform === 'ios_pwa' ? manifest.platforms?.web : undefined);
    const latestVersion = (platformRelease?.version || manifest.latestVersion || currentVersion)
      .trim()
      .replace(/^v/i, '');
    const latestVersionCode =
      typeof platformRelease?.versionCode === 'number' && Number.isFinite(platformRelease.versionCode)
        ? platformRelease.versionCode
        : undefined;

    const semverNewer = compareSemver(latestVersion, currentVersion) > 0;
    const androidCodeNewer =
      platform === 'android_apk' &&
      typeof latestVersionCode === 'number' &&
      currentVersionCode > 0 &&
      latestVersionCode > currentVersionCode;

    const isUpdateAvailable = semverNewer || androidCodeNewer || waitingRefresh;

    const downloadUrl = isSafeHttpsUrl(platformRelease?.downloadUrl)
      ? new URL(platformRelease!.downloadUrl!.trim()).toString()
      : undefined;
    const secondaryDownloadUrl = isSafeHttpsUrl(platformRelease?.secondaryDownloadUrl)
      ? new URL(platformRelease!.secondaryDownloadUrl!.trim()).toString()
      : undefined;
    const releasePageUrl = isSafeHttpsUrl(platformRelease?.releasePageUrl)
      ? new URL(platformRelease!.releasePageUrl!.trim()).toString()
      : isSafeHttpsUrl(manifest.releasePageUrl)
      ? new URL(manifest.releasePageUrl!.trim()).toString()
      : undefined;

    return {
      status: isUpdateAvailable ? 'available' : 'up_to_date',
      platform,
      currentVersion,
      currentVersionCode,
      latestVersion: latestVersion || currentVersion,
      latestVersionCode,
      downloadUrl,
      secondaryDownloadUrl,
      secondaryLabel: platformRelease?.secondaryLabel?.trim() || undefined,
      releasePageUrl,
      notesFr: (platformRelease?.notesFr || manifest.notesFr || '').trim() || undefined,
      notesAr: (platformRelease?.notesAr || manifest.notesAr || '').trim() || undefined,
      notesEn: (platformRelease?.notesEn || manifest.notesEn || '').trim() || undefined,
      mandatory: Boolean(platformRelease?.mandatory ?? manifest.mandatory),
      publishedAt: (platformRelease?.publishedAt || manifest.generatedAt || '').trim() || undefined,
      manifestUrl,
      pwaWaitingRefresh: waitingRefresh,
    };
  } catch (err) {
    if (waitingRefresh) {
      return {
        status: 'available',
        platform,
        currentVersion,
        currentVersionCode,
        latestVersion: currentVersion,
        manifestUrl,
        pwaWaitingRefresh: true,
      };
    }
    return {
      status: 'error',
      platform,
      currentVersion,
      currentVersionCode,
      latestVersion: currentVersion,
      manifestUrl,
      pwaWaitingRefresh: false,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
