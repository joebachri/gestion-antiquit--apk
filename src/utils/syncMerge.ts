import type {
  AppFullBackupPayload,
  AppUserBackupRecord,
  Customer,
  CustomerCreditTransaction,
  CustomerGalleryImage,
  CustomerPurchase,
  ShopSettings,
  Supplier,
  SupplierGalleryImage,
  SupplierPurchase,
  SyncDeletionTombstone,
  SyncMergeStats,
} from '../types';
import { createBackupManifest } from './backup.ts';

export const TOMBSTONE_RETENTION_DAYS = 90;
export const TOMBSTONE_RETENTION_MS = TOMBSTONE_RETENTION_DAYS * 86_400_000;
export const MAX_TOMBSTONES = 5000;

export const LOCAL_DEVICE_ONLY_SETTING_KEYS: readonly string[] = [
  'printerMode',
  'printerPaper',
  'printerName',
  'printerLinked',
  'savedPrinters',
  'activePrinterId',
  'printer_mode',
  'printer_paper',
  'printer_name',
  'printer_linked',
  'saved_printers_json',
  'active_printer_id',
  'admin_*',
  'security_policy*',
  'vendor_install_id',
  'vendor_*',
  'license_*',
  'seed*',
  'seeded',
  'server_last_auto_backup_at',
  'lan_sync_enabled',
  'lan_sync_port',
  'lan_sync_token',
  'sync_tombstones_json',
  'sync_config_json',
  'syncEnabled',
  'syncServerUrl',
  'syncWorkspaceId',
  'syncWorkspaceSecret',
  'syncDeviceName',
  'lastSyncAt',
  'autoSyncEnabled',
  'sync_enabled',
  'sync_server_url',
  'sync_workspace_id',
  'sync_workspace_secret',
  'sync_device_name',
  'last_sync_at',
  'auto_sync_enabled',
];

export function isLocalDeviceOnlySettingKey(key: string): boolean {
  const clean = (key || '').trim();
  if (!clean) return false;
  for (const rule of LOCAL_DEVICE_ONLY_SETTING_KEYS) {
    if (rule.endsWith('*')) {
      const prefix = rule.slice(0, -1);
      if (clean.startsWith(prefix)) return true;
    } else if (clean === rule) {
      return true;
    }
  }
  return false;
}

function parseTimestampMs(raw: unknown): number {
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function getRecordTimestampMs(rec: unknown): number {
  if (!rec || typeof rec !== 'object') return 0;
  const r = rec as Record<string, unknown>;
  const candidates = [
    r.updatedAt,
    r.printedAt,
    r.deliveredAt,
    r.createdAt,
    r.addedDate,
  ];
  let best = 0;
  for (const cand of candidates) {
    const ms = parseTimestampMs(cand);
    if (ms > best) best = ms;
  }
  return best;
}

export function pruneAndMergeTombstones(
  localList: SyncDeletionTombstone[] = [],
  remoteList: SyncDeletionTombstone[] = [],
  nowMs = Date.now()
): SyncDeletionTombstone[] {
  const minMs = nowMs - TOMBSTONE_RETENTION_MS;
  const byKey = new Map<string, { entity: string; id: string; deletedAt: string; ms: number }>();

  const ingest = (entry: SyncDeletionTombstone) => {
    if (!entry || typeof entry !== 'object') return;
    const entity = typeof entry.entity === 'string' ? entry.entity.trim() : '';
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const deletedAt = typeof entry.deletedAt === 'string' ? entry.deletedAt.trim() : '';
    if (!entity || !id || !deletedAt) return;
    const ms = parseTimestampMs(deletedAt);
    if (!ms || ms < minMs) return;
    const key = `${entity}:${id}`;
    const existing = byKey.get(key);
    if (!existing || ms > existing.ms) {
      byKey.set(key, { entity, id, deletedAt: new Date(ms).toISOString(), ms });
    }
  };

  for (const t of localList || []) ingest(t);
  for (const t of remoteList || []) ingest(t);

  return Array.from(byKey.values())
    .sort((a, b) => b.ms - a.ms)
    .slice(0, MAX_TOMBSTONES)
    .map(({ entity, id, deletedAt }) => ({ entity, id, deletedAt }));
}

function buildTombstoneMap(tombstones: SyncDeletionTombstone[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of tombstones) {
    const ms = parseTimestampMs(t.deletedAt);
    if (!ms) continue;
    const key = `${t.entity}:${t.id}`;
    const prev = map.get(key) || 0;
    if (ms > prev) map.set(key, ms);
  }
  return map;
}

function mergeSubListById<T extends { id: string }>(
  subEntity: string,
  localItems: T[] | undefined,
  remoteItems: T[] | undefined,
  tombstoneMap: Map<string, number>
): { items: T[]; changedFromLocal: boolean } {
  const localArr = Array.isArray(localItems) ? localItems : [];
  const remoteArr = Array.isArray(remoteItems) ? remoteItems : [];
  const localMap = new Map<string, T>();
  const remoteMap = new Map<string, T>();
  for (const it of localArr) {
    if (it && typeof it.id === 'string' && it.id) localMap.set(it.id, it);
  }
  for (const it of remoteArr) {
    if (it && typeof it.id === 'string' && it.id) remoteMap.set(it.id, it);
  }
  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const out: T[] = [];
  let changedFromLocal = false;

  for (const id of allIds) {
    const loc = localMap.get(id);
    const rem = remoteMap.get(id);
    const locTs = loc ? getRecordTimestampMs(loc) : 0;
    const remTs = rem ? getRecordTimestampMs(rem) : 0;
    const delMs = tombstoneMap.get(`${subEntity}:${id}`) || 0;
    const maxItemTs = Math.max(locTs, remTs);

    if (delMs > maxItemTs) {
      if (loc) changedFromLocal = true;
      continue;
    }
    if (!loc && rem) {
      out.push(rem);
      changedFromLocal = true;
    } else if (loc && !rem) {
      out.push(loc);
    } else if (loc && rem) {
      if (remTs > locTs) {
        out.push(rem);
        changedFromLocal = true;
      } else {
        out.push(loc);
      }
    }
  }

  return { items: out, changedFromLocal };
}

function mergeCustomerConflict(
  localCustomer: Customer,
  remoteCustomer: Customer,
  tombstoneMap: Map<string, number>
): { merged: Customer; changedFromLocal: boolean } {
  const localTs = getRecordTimestampMs(localCustomer);
  const remoteTs = getRecordTimestampMs(remoteCustomer);
  const remoteWinner = remoteTs > localTs;
  const base = remoteWinner ? remoteCustomer : localCustomer;

  const purchasesMerge = mergeSubListById<CustomerPurchase>(
    'customer_purchases',
    localCustomer.purchases,
    remoteCustomer.purchases,
    tombstoneMap
  );
  const creditMerge = mergeSubListById<CustomerCreditTransaction>(
    'customer_credit_transactions',
    localCustomer.creditTransactions,
    remoteCustomer.creditTransactions,
    tombstoneMap
  );
  const galleryMerge = mergeSubListById<CustomerGalleryImage>(
    'customer_gallery',
    localCustomer.gallery,
    remoteCustomer.gallery,
    tombstoneMap
  );

  const merged: Customer = {
    ...base,
    purchases: purchasesMerge.items,
    creditTransactions: creditMerge.items,
    gallery: galleryMerge.items,
  };

  const changedFromLocal =
    remoteWinner ||
    purchasesMerge.changedFromLocal ||
    creditMerge.changedFromLocal ||
    galleryMerge.changedFromLocal;

  return { merged, changedFromLocal };
}

function mergeSupplierConflict(
  localSupplier: Supplier,
  remoteSupplier: Supplier,
  tombstoneMap: Map<string, number>
): { merged: Supplier; changedFromLocal: boolean } {
  const localTs = getRecordTimestampMs(localSupplier);
  const remoteTs = getRecordTimestampMs(remoteSupplier);
  const remoteWinner = remoteTs > localTs;
  const base = remoteWinner ? remoteSupplier : localSupplier;

  const purchasesMerge = mergeSubListById<SupplierPurchase>(
    'supplier_purchases',
    localSupplier.purchases,
    remoteSupplier.purchases,
    tombstoneMap
  );
  const galleryMerge = mergeSubListById<SupplierGalleryImage>(
    'supplier_gallery',
    localSupplier.gallery,
    remoteSupplier.gallery,
    tombstoneMap
  );

  const merged: Supplier = {
    ...base,
    purchases: purchasesMerge.items,
    gallery: galleryMerge.items,
  };

  const changedFromLocal =
    remoteWinner || purchasesMerge.changedFromLocal || galleryMerge.changedFromLocal;

  return { merged, changedFromLocal };
}

function mergeEntityArray<T extends { id: string }>(
  entity: string,
  localList: T[] | undefined,
  remoteList: T[] | undefined,
  tombstoneMap: Map<string, number>,
  stats: SyncMergeStats,
  conflictResolver?: (loc: T, rem: T) => { merged: T; changedFromLocal: boolean }
): T[] {
  const localArr = Array.isArray(localList) ? localList : [];
  const remoteArr = Array.isArray(remoteList) ? remoteList : [];

  const localMap = new Map<string, T>();
  const remoteMap = new Map<string, T>();
  for (const item of localArr) {
    if (item && typeof item.id === 'string' && item.id) {
      localMap.set(item.id, item);
    }
  }
  for (const item of remoteArr) {
    if (item && typeof item.id === 'string' && item.id) {
      remoteMap.set(item.id, item);
    }
  }

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const result: T[] = [];

  for (const id of allIds) {
    const loc = localMap.get(id);
    const rem = remoteMap.get(id);
    const locTs = loc ? getRecordTimestampMs(loc) : 0;
    const remTs = rem ? getRecordTimestampMs(rem) : 0;
    const latestTs = Math.max(locTs, remTs);
    const deletedMs = tombstoneMap.get(`${entity}:${id}`) || 0;

    if (deletedMs > latestTs) {
      if (loc) stats.deleted += 1;
      continue;
    }

    if (!loc && rem) {
      result.push(rem);
      stats.added += 1;
    } else if (loc && !rem) {
      result.push(loc);
    } else if (loc && rem) {
      if (conflictResolver) {
        const { merged, changedFromLocal } = conflictResolver(loc, rem);
        result.push(merged);
        if (changedFromLocal) stats.updated += 1;
      } else if (remTs > locTs) {
        result.push(rem);
        stats.updated += 1;
      } else {
        result.push(loc);
      }
    }
  }

  return result;
}

function hasValidScryptCredentials(user: AppUserBackupRecord): boolean {
  const h = typeof user.passwordHash === 'string' ? user.passwordHash.trim() : '';
  const s = typeof user.passwordSalt === 'string' ? user.passwordSalt.trim() : '';
  return /^[0-9a-f]{64,}$/i.test(h) && /^[0-9a-f]{16,}$/i.test(s);
}

export function dedupeUsersByUsername(
  users: AppUserBackupRecord[],
  localUserIds: Set<string>,
  stats: SyncMergeStats
): AppUserBackupRecord[] {
  const byUsername = new Map<string, AppUserBackupRecord>();
  const nameless: AppUserBackupRecord[] = [];

  for (const user of users) {
    const uname = (user.username || '').trim().toLowerCase();
    if (!uname) {
      nameless.push(user);
      continue;
    }
    const existing = byUsername.get(uname);
    if (!existing) {
      byUsername.set(uname, user);
      continue;
    }
    const existingValid = hasValidScryptCredentials(existing);
    const incomingValid = hasValidScryptCredentials(user);

    let winner = existing;
    let loser = user;
    if (incomingValid !== existingValid) {
      if (incomingValid) {
        winner = user;
        loser = existing;
      }
    } else {
      const existingTs = getRecordTimestampMs(existing);
      const incomingTs = getRecordTimestampMs(user);
      if (incomingTs > existingTs) {
        winner = user;
        loser = existing;
      }
    }
    if (localUserIds.has(loser.id)) {
      stats.deleted += 1;
    }
    byUsername.set(uname, winner);
  }

  return [...Array.from(byUsername.values()), ...nameless];
}

function mergeSettingsPreservingLocalDevice(
  localSettings: ShopSettings,
  remoteSettings: ShopSettings | undefined
): ShopSettings {
  if (!remoteSettings) return { ...localSettings };

  const merged: Record<string, unknown> = { ...localSettings };
  const localRec = localSettings as unknown as Record<string, unknown>;
  const remoteRec = remoteSettings as unknown as Record<string, unknown>;

  for (const [key, remoteVal] of Object.entries(remoteRec)) {
    if (isLocalDeviceOnlySettingKey(key)) continue;
    const localVal = localRec[key];
    // Preserve non-empty local values; fill blanks from remote
    const localEmpty =
      localVal === undefined ||
      localVal === null ||
      (typeof localVal === 'string' && localVal.trim() === '');
    if (localEmpty && remoteVal !== undefined && remoteVal !== null) {
      merged[key] = remoteVal;
    }
  }

  // Strictly enforce local device-only keys from localSettings
  for (const [key, val] of Object.entries(localRec)) {
    if (isLocalDeviceOnlySettingKey(key)) {
      merged[key] = val;
    }
  }

  return merged as unknown as ShopSettings;
}

function mergeRawShopSettingsPreservingLocal(
  localRaw: Array<{ key: string; value: string }> | undefined,
  remoteRaw: Array<{ key: string; value: string }> | undefined
): Array<{ key: string; value: string }> {
  const map = new Map<string, string>();
  for (const entry of remoteRaw || []) {
    if (!entry || typeof entry.key !== 'string') continue;
    const key = entry.key.trim();
    if (!key || isLocalDeviceOnlySettingKey(key)) continue;
    map.set(key, String(entry.value ?? ''));
  }
  for (const entry of localRaw || []) {
    if (!entry || typeof entry.key !== 'string') continue;
    const key = entry.key.trim();
    if (!key) continue;
    if (isLocalDeviceOnlySettingKey(key) || !map.has(key) || String(entry.value ?? '').trim() !== '') {
      map.set(key, String(entry.value ?? ''));
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({ key, value }));
}

export function countPayloadRecords(payload: AppFullBackupPayload): number {
  return (
    (payload.products?.length || 0) +
    (payload.productHistory?.length || 0) +
    (payload.warehouses?.length || 0) +
    (payload.branches?.length || 0) +
    (payload.users?.length || 0) +
    (payload.suppliers?.length || 0) +
    (payload.customers?.length || 0) +
    (payload.salesInvoices?.length || 0) +
    (payload.paymentInstruments?.length || 0) +
    (payload.inventoryAdjustments?.length || 0) +
    (payload.purchaseOrders?.length || 0) +
    (payload.entrySlips?.length || 0) +
    (payload.exitSlips?.length || 0) +
    (payload.cashVouchers?.length || 0) +
    (payload.creditSlips?.length || 0) +
    (payload.salesQuotes?.length || 0) +
    (payload.returnSlips?.length || 0) +
    (payload.shippingSlips?.length || 0)
  );
}

export function mergeAppPayloadsBidirectional(
  local: AppFullBackupPayload,
  remote: AppFullBackupPayload,
  localTombstones: SyncDeletionTombstone[] = [],
  remoteTombstones: SyncDeletionTombstone[] = [],
  options?: { nowIso?: string }
): {
  mergedPayload: AppFullBackupPayload;
  tombstones: SyncDeletionTombstone[];
  stats: SyncMergeStats;
} {
  const nowIso = options?.nowIso || new Date().toISOString();
  const nowMs = parseTimestampMs(nowIso) || Date.now();
  const tombstones = pruneAndMergeTombstones(localTombstones, remoteTombstones, nowMs);
  const tombstoneMap = buildTombstoneMap(tombstones);

  const stats: SyncMergeStats = {
    added: 0,
    updated: 0,
    deleted: 0,
    totalRecords: 0,
  };

  const localUserIds = new Set(
    (local.users || []).map((u) => u?.id).filter((id): id is string => Boolean(id))
  );

  const mergedUsersRaw = mergeEntityArray(
    'users',
    local.users || [],
    remote.users || [],
    tombstoneMap,
    stats
  );
  const users = dedupeUsersByUsername(mergedUsersRaw, localUserIds, stats);

  const baseData: Omit<AppFullBackupPayload, 'manifest'> = {
    products: mergeEntityArray(
      'products',
      local.products || [],
      remote.products || [],
      tombstoneMap,
      stats
    ),
    productHistory: mergeEntityArray(
      'productHistory',
      local.productHistory || [],
      remote.productHistory || [],
      tombstoneMap,
      stats
    ),
    warehouses: mergeEntityArray(
      'warehouses',
      local.warehouses || [],
      remote.warehouses || [],
      tombstoneMap,
      stats
    ),
    branches: mergeEntityArray(
      'branches',
      local.branches || [],
      remote.branches || [],
      tombstoneMap,
      stats
    ),
    users,
    adminSecurity: local.adminSecurity || remote.adminSecurity,
    suppliers: mergeEntityArray(
      'suppliers',
      local.suppliers || [],
      remote.suppliers || [],
      tombstoneMap,
      stats,
      (loc, rem) => mergeSupplierConflict(loc, rem, tombstoneMap)
    ),
    customers: mergeEntityArray(
      'customers',
      local.customers || [],
      remote.customers || [],
      tombstoneMap,
      stats,
      (loc, rem) => mergeCustomerConflict(loc, rem, tombstoneMap)
    ),
    salesInvoices: mergeEntityArray(
      'salesInvoices',
      local.salesInvoices || [],
      remote.salesInvoices || [],
      tombstoneMap,
      stats
    ),
    paymentInstruments: mergeEntityArray(
      'paymentInstruments',
      local.paymentInstruments || [],
      remote.paymentInstruments || [],
      tombstoneMap,
      stats
    ),
    inventoryAdjustments: mergeEntityArray(
      'inventoryAdjustments',
      local.inventoryAdjustments || [],
      remote.inventoryAdjustments || [],
      tombstoneMap,
      stats
    ),
    purchaseOrders: mergeEntityArray(
      'purchaseOrders',
      local.purchaseOrders || [],
      remote.purchaseOrders || [],
      tombstoneMap,
      stats
    ),
    entrySlips: mergeEntityArray(
      'entrySlips',
      local.entrySlips || [],
      remote.entrySlips || [],
      tombstoneMap,
      stats
    ),
    exitSlips: mergeEntityArray(
      'exitSlips',
      local.exitSlips || [],
      remote.exitSlips || [],
      tombstoneMap,
      stats
    ),
    cashVouchers: mergeEntityArray(
      'cashVouchers',
      local.cashVouchers || [],
      remote.cashVouchers || [],
      tombstoneMap,
      stats
    ),
    creditSlips: mergeEntityArray(
      'creditSlips',
      local.creditSlips || [],
      remote.creditSlips || [],
      tombstoneMap,
      stats
    ),
    salesQuotes: mergeEntityArray(
      'salesQuotes',
      local.salesQuotes || [],
      remote.salesQuotes || [],
      tombstoneMap,
      stats
    ),
    returnSlips: mergeEntityArray(
      'returnSlips',
      local.returnSlips || [],
      remote.returnSlips || [],
      tombstoneMap,
      stats
    ),
    shippingSlips: mergeEntityArray(
      'shippingSlips',
      local.shippingSlips || [],
      remote.shippingSlips || [],
      tombstoneMap,
      stats
    ),
    settings: mergeSettingsPreservingLocalDevice(local.settings, remote.settings),
    rawShopSettings: mergeRawShopSettingsPreservingLocal(
      local.rawShopSettings,
      remote.rawShopSettings
    ),
    metaConnections:
      local.metaConnections && local.metaConnections.length > 0
        ? local.metaConnections
        : remote.metaConnections,
    uiPreferences: local.uiPreferences || remote.uiPreferences,
  };

  const mergedPayload: AppFullBackupPayload = {
    manifest: createBackupManifest(baseData, nowIso),
    ...baseData,
  };
  stats.totalRecords = countPayloadRecords(mergedPayload);

  return {
    mergedPayload,
    tombstones,
    stats,
  };
}
