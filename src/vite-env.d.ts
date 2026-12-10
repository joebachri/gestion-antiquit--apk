/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

export interface DesktopPcBridge {
  isDesktopPc: boolean;
  appName: string;
  platform: string;
  getAppVersion?: () => Promise<string>;
  openExternal?: (url: string) => Promise<boolean>;
}

declare global {
  const __APP_VERSION__: string;
  const __ANDROID_VERSION_CODE__: string;
  const __UPDATE_MANIFEST_URL__: string;
  const __DEFAULT_PUBLIC_APP_URL__: string;

  interface Window {
    desktopPc?: DesktopPcBridge;
  }
}

export {};
