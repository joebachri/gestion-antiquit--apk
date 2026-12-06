import type { AppFullBackupPayload, ShopSettings } from '../types';
import {
  collectSyncSnapshotApi,
  fetchSettingsApi,
  mergeSyncSnapshotApi,
  saveSettingsApi,
} from './api';

export interface CloudSyncResult {
  ok: boolean;
  updatedAt?: string;
  lastDeviceName?: string;
  settings?: ShopSettings;
  error?: string;
}

function normalizeSyncServerUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function generateRandomSyncCredentials(): {
  workspaceId: string;
  workspaceSecret: string;
} {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return {
    workspaceId: `GA-${hex.slice(0, 6).toUpperCase()}-${hex.slice(6, 10).toUpperCase()}`,
    workspaceSecret: `SEC-${hex.slice(10, 26).toUpperCase()}`,
  };
}

let inFlightSync: Promise<CloudSyncResult> | null = null;

export async function performCloudSync(
  settingsOverride?: Partial<ShopSettings>,
  trigger: 'manual' | 'auto' = 'manual'
): Promise<CloudSyncResult> {
  if (inFlightSync) {
    return inFlightSync;
  }

  inFlightSync = (async (): Promise<CloudSyncResult> => {
    try {
      const currentSettings = await fetchSettingsApi();
      const effective: ShopSettings = {
        ...currentSettings,
        ...(settingsOverride || {}),
      };

      if (!effective.syncEnabled) {
        return { ok: false, error: 'SYNC_DISABLED' };
      }

      const serverUrl = normalizeSyncServerUrl(effective.syncServerUrl);
      const workspaceId = (effective.syncWorkspaceId || '').trim();
      const workspaceSecret = (effective.syncWorkspaceSecret || '').trim();

      if (!serverUrl || !workspaceId || !workspaceSecret) {
        return { ok: false, error: 'SYNC_CONFIG_INCOMPLETE' };
      }

      const deviceName =
        (effective.syncDeviceName || '').trim() ||
        (typeof navigator !== 'undefined'
          ? navigator.userAgent.includes('Android')
            ? 'Android'
            : navigator.userAgent.includes('iPhone') || navigator.userAgent.includes('iPad')
            ? 'iPhone / iPad'
            : 'PC / Web'
          : 'Appareil');

      const localSnapshot = await collectSyncSnapshotApi();

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      let pushRes: globalThis.Response;
      try {
        pushRes = await fetch(`${serverUrl}/api/sync/push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId,
            workspaceSecret,
            deviceName,
            trigger,
            snapshot: localSnapshot,
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!pushRes.ok) {
        const errData = (await pushRes.json().catch(() => null)) as { error?: string } | null;
        return {
          ok: false,
          error: errData?.error || `HTTP_${pushRes.status}`,
        };
      }

      const pushData = (await pushRes.json()) as {
        ok: boolean;
        snapshot?: AppFullBackupPayload;
        updatedAt?: string;
        lastDeviceName?: string;
      };

      let mergedSettings = effective;
      if (pushData.snapshot) {
        const merged = await mergeSyncSnapshotApi(pushData.snapshot);
        if (merged.settings) {
          mergedSettings = { ...merged.settings, ...effective };
        }
      }

      const syncedAt = pushData.updatedAt || new Date().toISOString();
      const savedSettings = await saveSettingsApi({
        ...currentSettings,
        ...mergedSettings,
        customLogo: mergedSettings.customLogo ?? currentSettings.customLogo ?? '',
        storeName: mergedSettings.storeName ?? currentSettings.storeName ?? '',
        currency: mergedSettings.currency || currentSettings.currency || 'MAD',
        syncEnabled: Boolean(effective.syncEnabled),
        syncServerUrl: serverUrl,
        syncWorkspaceId: workspaceId,
        syncWorkspaceSecret: workspaceSecret,
        syncDeviceName: deviceName,
        autoSyncEnabled: Boolean(effective.autoSyncEnabled),
        lastSyncAt: syncedAt,
      });

      return {
        ok: true,
        updatedAt: syncedAt,
        lastDeviceName: pushData.lastDeviceName || deviceName,
        settings: savedSettings,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'SYNC_NETWORK_ERROR',
      };
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}
