import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { notifyPwaUpdateReady, setPwaUpdateRunner } from './utils/appUpdater';

const isNativeApp = Capacitor.isNativePlatform();
const isElectronDesktop = Boolean(typeof window !== 'undefined' && window.desktopPc?.isDesktopPc);

if (!isNativeApp && !isElectronDesktop) {
  let swRegistration: ServiceWorkerRegistration | undefined;

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      notifyPwaUpdateReady();
    },
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration;
    },
  });

  setPwaUpdateRunner(updateSW);

  const checkServiceWorkerUpdate = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine && swRegistration) {
      void swRegistration.update().catch(() => {
        // silent background check
      });
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkServiceWorkerUpdate();
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', checkServiceWorkerUpdate);
  }
}

createRoot(document.getElementById('root')!).render(<App />);
