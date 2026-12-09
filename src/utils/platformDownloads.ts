import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { copyTextWithFallback, isIosDevice } from './download';

export type DownloadPlatformId = 'android' | 'ios' | 'windows' | 'mac';

export interface PlatformDownloadLink {
  labelKey:
    | 'downloadActionApk'
    | 'downloadActionIphoneSafari'
    | 'downloadActionIphoneProfile'
    | 'downloadActionWinSetup'
    | 'downloadActionWinPortable'
    | 'downloadActionMacArm'
    | 'downloadActionMacIntel';
  url: string;
  filename?: string;
  isPrimary?: boolean;
}

export interface PlatformDownloadEntry {
  id: DownloadPlatformId;
  titleKey:
    | 'downloadPlatformAndroidTitle'
    | 'downloadPlatformIosTitle'
    | 'downloadPlatformWindowsTitle'
    | 'downloadPlatformMacTitle';
  subtitleKey:
    | 'downloadPlatformAndroidSubtitle'
    | 'downloadPlatformIosSubtitle'
    | 'downloadPlatformWindowsSubtitle'
    | 'downloadPlatformMacSubtitle';
  hintKey:
    | 'downloadPlatformAndroidHint'
    | 'downloadPlatformIosHint'
    | 'downloadPlatformWindowsHint'
    | 'downloadPlatformMacHint';
  badgeFormat: string;
  shareUrl: string;
  links: PlatformDownloadLink[];
}

const DEFAULT_GITHUB_REPO = 'joebachri/Gestion-alpha-';
const DEFAULT_PAGES_URL = 'https://joebachri.github.io/Gestion-alpha-/';

function getRepoSlug(): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
  const raw = typeof metaEnv?.VITE_GITHUB_REPO === 'string' ? metaEnv.VITE_GITHUB_REPO.trim() : '';
  return raw || DEFAULT_GITHUB_REPO;
}

function getPagesUrl(repoSlug: string): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
  const custom =
    typeof metaEnv?.VITE_IPHONE_PAGES_URL === 'string' ? metaEnv.VITE_IPHONE_PAGES_URL.trim() : '';
  if (custom) return custom;
  if (repoSlug === DEFAULT_GITHUB_REPO) return DEFAULT_PAGES_URL;
  const [owner, repo] = repoSlug.split('/');
  if (owner && repo) {
    return `https://${owner.toLowerCase()}.github.io/${repo}/`;
  }
  return DEFAULT_PAGES_URL;
}

export function getPlatformDownloads(): PlatformDownloadEntry[] {
  const repoSlug = getRepoSlug();
  const baseRelease = `https://github.com/${repoSlug}/releases/download`;
  const iphoneSafariUrl = getPagesUrl(repoSlug);

  return [
    {
      id: 'android',
      titleKey: 'downloadPlatformAndroidTitle',
      subtitleKey: 'downloadPlatformAndroidSubtitle',
      hintKey: 'downloadPlatformAndroidHint',
      badgeFormat: 'APK',
      shareUrl: `${baseRelease}/latest/gestion-antiquites-debug.apk`,
      links: [
        {
          labelKey: 'downloadActionApk',
          url: `${baseRelease}/latest/gestion-antiquites-debug.apk`,
          filename: 'gestion-antiquites-debug.apk',
          isPrimary: true,
        },
      ],
    },
    {
      id: 'ios',
      titleKey: 'downloadPlatformIosTitle',
      subtitleKey: 'downloadPlatformIosSubtitle',
      hintKey: 'downloadPlatformIosHint',
      badgeFormat: 'Safari · .mobileconfig',
      shareUrl: iphoneSafariUrl,
      links: [
        {
          labelKey: 'downloadActionIphoneSafari',
          url: iphoneSafariUrl,
          isPrimary: true,
        },
        {
          labelKey: 'downloadActionIphoneProfile',
          url: `${baseRelease}/iphone-latest/Gestion-Antiquites-iPhone.mobileconfig`,
          filename: 'Gestion-Antiquites-iPhone.mobileconfig',
        },
      ],
    },
    {
      id: 'windows',
      titleKey: 'downloadPlatformWindowsTitle',
      subtitleKey: 'downloadPlatformWindowsSubtitle',
      hintKey: 'downloadPlatformWindowsHint',
      badgeFormat: 'EXE (64-bit)',
      shareUrl: `${baseRelease}/pc-latest/gestion-antiquite-PC-Setup-1.0.0.exe`,
      links: [
        {
          labelKey: 'downloadActionWinSetup',
          url: `${baseRelease}/pc-latest/gestion-antiquite-PC-Setup-1.0.0.exe`,
          filename: 'gestion-antiquite-PC-Setup-1.0.0.exe',
          isPrimary: true,
        },
        {
          labelKey: 'downloadActionWinPortable',
          url: `${baseRelease}/pc-latest/gestion-antiquite-PC-Portable-1.0.0.exe`,
          filename: 'gestion-antiquite-PC-Portable-1.0.0.exe',
        },
      ],
    },
    {
      id: 'mac',
      titleKey: 'downloadPlatformMacTitle',
      subtitleKey: 'downloadPlatformMacSubtitle',
      hintKey: 'downloadPlatformMacHint',
      badgeFormat: 'DMG (M1–M4 / Intel)',
      shareUrl: `${baseRelease}/mac-latest/gestion-antiquite-Mac-1.0.0-arm64.dmg`,
      links: [
        {
          labelKey: 'downloadActionMacArm',
          url: `${baseRelease}/mac-latest/gestion-antiquite-Mac-1.0.0-arm64.dmg`,
          filename: 'gestion-antiquite-Mac-1.0.0-arm64.dmg',
          isPrimary: true,
        },
        {
          labelKey: 'downloadActionMacIntel',
          url: `${baseRelease}/mac-latest/gestion-antiquite-Mac-1.0.0-x64.dmg`,
          filename: 'gestion-antiquite-Mac-1.0.0-x64.dmg',
        },
      ],
    },
  ];
}

export function detectCurrentPlatform(): DownloadPlatformId | 'web' {
  const cap = Capacitor.getPlatform();
  if (cap === 'android') return 'android';
  if (cap === 'ios') return 'ios';

  if (typeof navigator === 'undefined') return 'web';
  if (isIosDevice()) return 'ios';

  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  if (/Windows|Win32|Win64/i.test(ua)) return 'windows';
  return 'web';
}

export async function sharePlatformDownloadUrl(
  url: string,
  title: string,
  text: string
): Promise<'shared' | 'copied' | 'canceled'> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({
        title,
        text: `${text}\n${url}`,
        url,
        dialogTitle: title,
      });
      return 'shared';
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('cancel') || msg.includes('abort')) {
        return 'canceled';
      }
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'canceled';
      }
    }
  }

  const ok = await copyTextWithFallback(url);
  return ok ? 'copied' : 'canceled';
}
