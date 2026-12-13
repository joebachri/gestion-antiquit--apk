import type {
  AdjustmentType,
  AdminSecurityBackupRecord,
  AppFullBackupManifest,
  AppFullBackupPayload,
  AppUser,
  AppUserBackupRecord,
  AppUserPayload,
  AuthSessionInfo,
  Branch,
  BranchPayload,
  CashVoucher,
  CashVoucherPayload,
  CreditSlip,
  CreditSlipPayload,
  Customer,
  CustomerCategory,
  CustomerCreditTransaction,
  CustomerCreditTransactionPayload,
  CustomerGalleryImage,
  CustomerGalleryPayload,
  CustomerImageSource,
  CustomerPayload,
  CustomerPurchase,
  CustomerPurchasePayload,
  CustomerSummary,
  EntrySlip,
  EntrySlipPayload,
  ExcelImportMode,
  ExcelImportResult,
  ExitSlip,
  ExitSlipPayload,
  InventoryAdjustment,
  InventoryAdjustmentPayload,
  InventorySummary,
  Language,
  LicenseInfo,
  LicensePlanKind,
  LicenseStatusKind,
  PaymentInstrument,
  PaymentInstrumentDirection,
  PaymentInstrumentPartyRole,
  PaymentInstrumentPayload,
  PaymentInstrumentSourceType,
  PaymentInstrumentStatus,
  PaymentInstrumentType,
  PaymentPortfolioSummary,
  PaymentTransferDetails,
  PosInvoice,
  PosInvoiceItem,
  PosPaymentSplit,
  PosSaleInstrumentInput,
  PosSalePayload,
  PosSummary,
  Product,
  ProductDigitalFile,
  ProductHistoryEvent,
  ProductHistoryEventType,
  ProductPayload,
  ProductPhoto,
  PurchaseOrder,
  PurchaseOrderPayload,
  PurchasePaymentMethod,
  ReturnSlip,
  ReturnSlipPayload,
  ReturnSlipType,
  SalesQuote,
  SalesQuotePayload,
  SavedPrinterProfile,
  SecurityOverview,
  SecurityPolicy,
  ShippingSlip,
  ShippingSlipPayload,
  ShopSettings,
  Supplier,
  SupplierCategory,
  SupplierGalleryImage,
  SupplierGalleryPayload,
  SupplierPayload,
  SupplierPurchase,
  SupplierPurchasePayload,
  SupplierSummary,
  SyncDeletionTombstone,
  SyncMergeStats,
  TpeProviderKind,
  UserGender,
  UserPermissions,
  Warehouse,
  WarehousePayload,
} from '../types';
import {
  buildBackupFilename,
  createBackupManifest,
  generateBackupZipBlob,
  normalizeBackupTime,
  parseBackupZip,
} from './backup';
import { isCardPaymentComplete, sanitizeCardDetails } from './cardPayment';
import {
  extractSeqFromMonthlyNumber,
  generateMonthlyDocNumber,
  getYYMM,
} from './docNumbers';
import { extractPrefixLetter } from './image';
import {
  computePaymentPortfolioSummary as computeSharedPortfolioSummary,
  inferInstrumentDirection,
  inferInstrumentPartyRole,
  normalizePaymentInstrument,
} from './portfolio';
import {
  isLocalDeviceOnlySettingKey,
  mergeAppPayloadsBidirectional,
  pruneAndMergeTombstones,
} from './syncMerge';
import {
  clampTrialDays,
  createVendorRecoveryChallenge,
  generateInstallId,
  generateOfflineRecoveryKey,
  getEnvEditionLabel,
  getEnvRemoteLicenseUrl,
  getEnvTrialDays,
  getPinnedVendorPublicKeyRaw,
  normalizeOfflineRecoveryKey,
  normalizeRecoveryAnswer,
  parseAndNormalizeVendorPublicKey,
  sanitizeEditionLabel,
  sanitizeInstallId,
  stripInvisibleChars,
  verifyVendorLicenseCodeWeb,
  verifyVendorUnlockCode,
} from './vendorRecoveryCrypto';
import { createFullPermissions, normalizeUserPermissions } from './permissions';
import { populateBilingualProductFields } from './productTranslation';
import lanternImg from '../assets/images/antique_copper_lantern_1794787509666.jpg';
import chestImg from '../assets/images/antique_berber_chest_1794787509355.jpg';
import ceramicImg from '../assets/images/antique_fez_ceramic_1794787509914.jpg';
import teaServiceImg from '../assets/images/antique_silver_tea_service_1794787510384.jpg';

const DB_NAME = 'gestion_antiquites_db';
const DB_VERSION = 8;
const STORE_PRODUCTS = 'products';
const STORE_SETTINGS = 'settings';
const STORE_CUSTOMERS = 'customers';
const STORE_INVOICES = 'sales_invoices';
const STORE_HISTORY = 'product_history';
const STORE_WAREHOUSES = 'warehouses';
const STORE_SUPPLIERS = 'suppliers';
const STORE_ADJUSTMENTS = 'inventory_adjustments';
const STORE_PAYMENT_INSTRUMENTS = 'payment_instruments';
const STORE_PURCHASE_ORDERS = 'purchase_orders';
const STORE_ENTRY_SLIPS = 'entry_slips';
const STORE_EXIT_SLIPS = 'exit_slips';
const STORE_CASH_VOUCHERS = 'cash_vouchers';
const STORE_CREDIT_SLIPS = 'credit_slips';
const STORE_SALES_QUOTES = 'sales_quotes';
const STORE_RETURN_SLIPS = 'return_slips';
const STORE_SHIPMENTS = 'shipping_slips';
const STORE_BRANCHES = 'branches';
const STORE_USERS = 'users';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_CUSTOMERS)) {
        db.createObjectStore(STORE_CUSTOMERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_INVOICES)) {
        db.createObjectStore(STORE_INVOICES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_WAREHOUSES)) {
        db.createObjectStore(STORE_WAREHOUSES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SUPPLIERS)) {
        db.createObjectStore(STORE_SUPPLIERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ADJUSTMENTS)) {
        db.createObjectStore(STORE_ADJUSTMENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PAYMENT_INSTRUMENTS)) {
        db.createObjectStore(STORE_PAYMENT_INSTRUMENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PURCHASE_ORDERS)) {
        db.createObjectStore(STORE_PURCHASE_ORDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ENTRY_SLIPS)) {
        db.createObjectStore(STORE_ENTRY_SLIPS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_EXIT_SLIPS)) {
        db.createObjectStore(STORE_EXIT_SLIPS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CASH_VOUCHERS)) {
        db.createObjectStore(STORE_CASH_VOUCHERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CREDIT_SLIPS)) {
        db.createObjectStore(STORE_CREDIT_SLIPS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SALES_QUOTES)) {
        db.createObjectStore(STORE_SALES_QUOTES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_RETURN_SLIPS)) {
        db.createObjectStore(STORE_RETURN_SLIPS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SHIPMENTS)) {
        db.createObjectStore(STORE_SHIPMENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BRANCHES)) {
        db.createObjectStore(STORE_BRANCHES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_USERS)) {
        db.createObjectStore(STORE_USERS, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result || []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

function getFromStore<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

let storageMutationMuteDepth = 0;

export function setStorageMutationMuted(muted: boolean): void {
  if (muted) {
    storageMutationMuteDepth += 1;
  } else {
    storageMutationMuteDepth = Math.max(0, storageMutationMuteDepth - 1);
  }
}

export function isStorageMutationMuted(): boolean {
  return storageMutationMuteDepth > 0;
}

export function emitStorageDataMutated(): void {
  if (storageMutationMuteDepth > 0) return;
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('ga-data-mutated'));
  }
}

function putInStore<T>(db: IDBDatabase, storeName: string, value: T): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => {
      if (storeName !== STORE_SETTINGS) {
        emitStorageDataMutated();
      }
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

function deleteFromStore(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => {
      if (storeName !== STORE_SETTINGS) {
        emitStorageDataMutated();
      }
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

const SYNC_TOMBSTONES_LOCAL_KEY = 'babsaida_sync_tombstones_v1';

async function readLocalTombstonesFromDb(db: IDBDatabase): Promise<SyncDeletionTombstone[]> {
  let dbList: SyncDeletionTombstone[] = [];
  let lsList: SyncDeletionTombstone[] = [];
  try {
    const rec = await getFromStore<{ key: string; value: string }>(
      db,
      STORE_SETTINGS,
      'sync_tombstones_json'
    );
    if (rec?.value) {
      const parsed = JSON.parse(rec.value);
      if (Array.isArray(parsed)) dbList = parsed as SyncDeletionTombstone[];
    }
  } catch {
    // ignore malformed json
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SYNC_TOMBSTONES_LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) lsList = parsed as SyncDeletionTombstone[];
      }
    }
  } catch {
    // ignore
  }
  return pruneAndMergeTombstones(dbList, lsList);
}

async function saveLocalTombstonesToDb(
  db: IDBDatabase,
  tombstones: SyncDeletionTombstone[]
): Promise<SyncDeletionTombstone[]> {
  const pruned = pruneAndMergeTombstones(tombstones, []);
  const serialized = JSON.stringify(pruned);
  await putInStore(db, STORE_SETTINGS, { key: 'sync_tombstones_json', value: serialized });
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SYNC_TOMBSTONES_LOCAL_KEY, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
  return pruned;
}

async function appendLocalTombstone(
  db: IDBDatabase,
  entity: string,
  id: string
): Promise<void> {
  const cleanId = (id || '').trim();
  if (!cleanId) return;
  const current = await readLocalTombstonesFromDb(db);
  await saveLocalTombstonesToDb(db, [
    ...current,
    { entity, id: cleanId, deletedAt: new Date().toISOString() },
  ]);
}

export async function localGetSyncTombstones(): Promise<SyncDeletionTombstone[]> {
  const db = await openDb();
  return readLocalTombstonesFromDb(db);
}

const LOCAL_LICENSE_ANCHOR_KEY = 'ga_lic_anchor_v1';
const LOCAL_LICENSE_MIRROR_KEY = 'ga_license_mirror_v1';

interface LocalLicenseMirror {
  installId?: string;
  trialStartedAt?: string;
  lastSeenAt?: string;
  trialDays?: number;
  offlineToken?: string;
  activatedAt?: string;
  publicKeyB64?: string;
  remoteUrl?: string;
  remoteStatus?: string;
  remotePlan?: string;
  remoteExpiresAt?: string;
  remoteTrialDays?: string;
  remoteMessage?: string;
  remoteLastCheckedAt?: string;
}

function readLocalLicenseMirror(): LocalLicenseMirror {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(LOCAL_LICENSE_MIRROR_KEY);
    if (raw) {
      return JSON.parse(raw) as LocalLicenseMirror;
    }
    const legacyRaw = window.localStorage.getItem(LOCAL_LICENSE_ANCHOR_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, unknown>;
      return {
        trialStartedAt: typeof legacy.trialStartedAt === 'string' ? legacy.trialStartedAt : undefined,
        lastSeenAt: typeof legacy.lastSeenAt === 'string' ? legacy.lastSeenAt : undefined,
        trialDays: typeof legacy.trialDays === 'number' ? legacy.trialDays : undefined,
        offlineToken:
          typeof legacy.activationToken === 'string' ? legacy.activationToken : undefined,
        activatedAt: typeof legacy.activatedAt === 'string' ? legacy.activatedAt : undefined,
        publicKeyB64: typeof legacy.publicKeyB64 === 'string' ? legacy.publicKeyB64 : undefined,
      };
    }
    return {};
  } catch {
    return {};
  }
}

function writeLocalLicenseMirror(mirror: LocalLicenseMirror): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LOCAL_LICENSE_MIRROR_KEY, JSON.stringify(mirror));
  } catch {
    // ignore storage quota errors
  }
}

function pickEarliestIso(a: string, b: string, fallback: string): string {
  const ma = a ? Date.parse(a) : NaN;
  const mb = b ? Date.parse(b) : NaN;
  if (Number.isFinite(ma) && Number.isFinite(mb)) {
    return ma <= mb ? new Date(ma).toISOString() : new Date(mb).toISOString();
  }
  if (Number.isFinite(ma)) return new Date(ma).toISOString();
  if (Number.isFinite(mb)) return new Date(mb).toISOString();
  return fallback;
}

function pickLatestIso(a: string, b: string, fallback: string): string {
  const ma = a ? Date.parse(a) : NaN;
  const mb = b ? Date.parse(b) : NaN;
  if (Number.isFinite(ma) && Number.isFinite(mb)) {
    return ma >= mb ? new Date(ma).toISOString() : new Date(mb).toISOString();
  }
  if (Number.isFinite(ma)) return new Date(ma).toISOString();
  if (Number.isFinite(mb)) return new Date(mb).toISOString();
  return fallback;
}

async function getSettingVal(db: IDBDatabase, key: string): Promise<string> {
  const row = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, key);
  return String(row?.value ?? '').trim();
}

async function setSettingVal(db: IDBDatabase, key: string, value: string): Promise<void> {
  await putInStore(db, STORE_SETTINGS, { key, value });
}

function validateClientRemoteLicenseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim().slice(0, 500);
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('INVALID_REMOTE_LICENSE_URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('INVALID_REMOTE_LICENSE_URL');
  }
  return parsed.toString();
}

async function getEffectiveLocalRemoteUrlInfo(db: IDBDatabase): Promise<{
  url: string;
  pinnedByEnv: boolean;
}> {
  const envUrl = getEnvRemoteLicenseUrl();
  if (envUrl) {
    return { url: envUrl, pinnedByEnv: true };
  }
  const savedUrl = await getSettingVal(db, 'license_remote_url');
  if (savedUrl) {
    return { url: savedUrl, pinnedByEnv: false };
  }
  const mirror = readLocalLicenseMirror();
  return { url: String(mirror.remoteUrl || '').trim(), pinnedByEnv: false };
}

async function getOrCreateLocalVendorContext(db: IDBDatabase): Promise<{
  installId: string;
  edition: string;
  gapub: string;
  fingerprint: string;
  pinnedByEnv: boolean;
  supportWhatsapp: string;
}> {
  const mirror = readLocalLicenseMirror();
  const [savedInstallRaw, savedEditionRaw, savedPubRaw, legacyLicPubRaw, savedWaRaw] =
    await Promise.all([
      getSettingVal(db, 'vendor_install_id'),
      getSettingVal(db, 'vendor_edition'),
      getSettingVal(db, 'vendor_recovery_public_key'),
      getSettingVal(db, 'license_public_key'),
      getSettingVal(db, 'vendor_support_whatsapp'),
    ]);

  let installId =
    sanitizeInstallId(savedInstallRaw) || sanitizeInstallId(mirror.installId || '');
  if (!installId) {
    installId = generateInstallId();
  }
  if (savedInstallRaw !== installId) {
    await setSettingVal(db, 'vendor_install_id', installId);
  }
  if (mirror.installId !== installId) {
    writeLocalLicenseMirror({ ...mirror, installId });
  }

  const edition = savedEditionRaw.trim()
    ? sanitizeEditionLabel(savedEditionRaw)
    : getEnvEditionLabel();

  let gapub = '';
  let fingerprint = '';
  let pinnedByEnv = false;

  const pinnedRaw = getPinnedVendorPublicKeyRaw();
  if (pinnedRaw) {
    const parsedPinned = await parseAndNormalizeVendorPublicKey(pinnedRaw);
    if (parsedPinned) {
      gapub = parsedPinned.gapub;
      fingerprint = parsedPinned.fingerprint;
      pinnedByEnv = true;
    }
  }
  const candidateSavedPub =
    savedPubRaw.trim() || legacyLicPubRaw.trim() || String(mirror.publicKeyB64 || '').trim();
  if (!gapub && candidateSavedPub) {
    const parsedSaved = await parseAndNormalizeVendorPublicKey(candidateSavedPub);
    if (parsedSaved) {
      gapub = parsedSaved.gapub;
      fingerprint = parsedSaved.fingerprint;
      if (savedPubRaw !== parsedSaved.gapub) {
        await setSettingVal(db, 'vendor_recovery_public_key', parsedSaved.gapub);
      }
    }
  }

  return {
    installId,
    edition,
    gapub,
    fingerprint,
    pinnedByEnv,
    supportWhatsapp: savedWaRaw.trim(),
  };
}

async function evaluateLocalLicenseState(db: IDBDatabase): Promise<LicenseInfo> {
  const [vendorCtx, remoteInfo] = await Promise.all([
    getOrCreateLocalVendorContext(db),
    getEffectiveLocalRemoteUrlInfo(db),
  ]);
  const publicKeyConfigured = Boolean(vendorCtx.gapub);
  const enforcementActive = Boolean(publicKeyConfigured || remoteInfo.url);

  const wallNowMs = Date.now();
  const wallNowIso = new Date(wallNowMs).toISOString();
  const mirror = readLocalLicenseMirror();

  const [
    startDb,
    lastSeenDb,
    legacyLastSeenDb,
    trialDaysDb,
    offlineTokenDb,
    activationTokenDb,
    activatedAtDb,
    remoteStatusDb,
    remotePlanDb,
    remoteExpiresDb,
    remoteTrialDaysDb,
    remoteMsgDb,
    remoteCheckedDb,
  ] = await Promise.all([
    getSettingVal(db, 'license_trial_started_at'),
    getSettingVal(db, 'license_trial_last_seen_at'),
    getSettingVal(db, 'license_last_seen_at'),
    getSettingVal(db, 'license_trial_days'),
    getSettingVal(db, 'license_offline_token'),
    getSettingVal(db, 'license_activation_token'),
    getSettingVal(db, 'license_activated_at'),
    getSettingVal(db, 'license_remote_status'),
    getSettingVal(db, 'license_remote_plan'),
    getSettingVal(db, 'license_remote_expires_at'),
    getSettingVal(db, 'license_remote_trial_days'),
    getSettingVal(db, 'license_remote_message'),
    getSettingVal(db, 'license_remote_last_checked_at'),
  ]);

  const trialStartedAt = pickEarliestIso(startDb, String(mirror.trialStartedAt || '').trim(), wallNowIso);
  const trialStartedMs = Date.parse(trialStartedAt);
  const prevLastSeenAt = pickLatestIso(
    lastSeenDb || legacyLastSeenDb,
    String(mirror.lastSeenAt || '').trim(),
    trialStartedAt
  );
  const parsedLastSeenMs = Date.parse(prevLastSeenAt);
  const lastSeenMs = Number.isFinite(parsedLastSeenMs) ? parsedLastSeenMs : trialStartedMs;

  const clockTampered = wallNowMs < lastSeenMs - 3_600_000;
  const effectiveNowMs = Math.max(wallNowMs, lastSeenMs, trialStartedMs);
  const effectiveNowUnix = Math.floor(effectiveNowMs / 1000);
  const nextLastSeenAt =
    !clockTampered && wallNowMs > lastSeenMs ? wallNowIso : new Date(lastSeenMs).toISOString();

  const remoteStatusRaw = (remoteStatusDb || String(mirror.remoteStatus || '')).trim().toLowerCase();
  const remoteStatus: LicenseInfo['remoteStatus'] = (
    ['active', 'trial', 'suspended', 'expired', 'unreachable'].includes(remoteStatusRaw)
      ? remoteStatusRaw
      : ''
  ) as LicenseInfo['remoteStatus'];
  const remotePlanRaw = (remotePlanDb || String(mirror.remotePlan || '')).trim().toUpperCase();
  const remoteExpiresAt = (remoteExpiresDb || String(mirror.remoteExpiresAt || '')).trim();
  const remoteTrialDaysRaw = (remoteTrialDaysDb || String(mirror.remoteTrialDays || '')).trim();
  const remoteMessage = (remoteMsgDb || String(mirror.remoteMessage || '')).trim();
  const remoteLastCheckedAt = (remoteCheckedDb || String(mirror.remoteLastCheckedAt || '')).trim();
  const activatedAt = (activatedAtDb || String(mirror.activatedAt || '')).trim();

  const savedTrialDays = Number(trialDaysDb || mirror.trialDays);
  const trialDays = clampTrialDays(
    remoteTrialDaysRaw ||
      (Number.isFinite(savedTrialDays) && savedTrialDays >= 1 ? savedTrialDays : getEnvTrialDays()),
    7
  );

  const rawOfflineCode = (
    offlineTokenDb ||
    activationTokenDb ||
    String(mirror.offlineToken || '')
  ).trim();

  const writes: Promise<void>[] = [];
  if (startDb !== trialStartedAt) {
    writes.push(setSettingVal(db, 'license_trial_started_at', trialStartedAt));
  }
  if (lastSeenDb !== nextLastSeenAt) {
    writes.push(setSettingVal(db, 'license_trial_last_seen_at', nextLastSeenAt));
  }
  if (!trialDaysDb) {
    writes.push(setSettingVal(db, 'license_trial_days', String(getEnvTrialDays())));
  }
  if (rawOfflineCode && offlineTokenDb !== rawOfflineCode) {
    writes.push(setSettingVal(db, 'license_offline_token', rawOfflineCode));
  }
  if (activatedAt && activatedAtDb !== activatedAt) {
    writes.push(setSettingVal(db, 'license_activated_at', activatedAt));
  }
  if (writes.length > 0) {
    await Promise.all(writes);
  }

  writeLocalLicenseMirror({
    installId: vendorCtx.installId,
    trialStartedAt,
    lastSeenAt: nextLastSeenAt,
    trialDays,
    offlineToken: rawOfflineCode,
    activatedAt,
    publicKeyB64: vendorCtx.gapub || mirror.publicKeyB64 || '',
    remoteUrl: remoteInfo.pinnedByEnv ? '' : remoteInfo.url,
    remoteStatus,
    remotePlan: remotePlanRaw,
    remoteExpiresAt,
    remoteTrialDays: remoteTrialDaysRaw,
    remoteMessage,
    remoteLastCheckedAt,
  });

  const baseTrialEndsMs = trialStartedMs + trialDays * 86_400_000;
  const offlineCheck =
    rawOfflineCode && publicKeyConfigured
      ? await verifyVendorLicenseCodeWeb({
          rawCode: rawOfflineCode,
          publicKeyInput: vendorCtx.gapub,
          currentInstallId: vendorCtx.installId,
          currentEdition: vendorCtx.edition,
          nowUnix: effectiveNowUnix,
        })
      : null;

  if (!enforcementActive) {
    const remMs = baseTrialEndsMs - effectiveNowMs;
    return {
      enforcementActive: false,
      status: 'unconfigured',
      plan: 'TRIAL',
      mode: 'none',
      installId: vendorCtx.installId,
      edition: vendorCtx.edition,
      trialDays,
      trialStartedAt,
      trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
      daysRemaining: Math.max(0, Math.ceil(remMs / 86_400_000)),
      hoursRemaining: Math.max(0, Math.ceil(remMs / 3_600_000)),
      expiresAt: new Date(baseTrialEndsMs).toISOString(),
      activatedAt,
      remoteUrl: remoteInfo.url,
      remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
      remoteStatus,
      remoteMessage,
      remoteLastCheckedAt,
      clockTampered,
      supportWhatsapp: vendorCtx.supportWhatsapp,
      publicKeyConfigured,
    };
  }

  if (remoteStatus === 'suspended') {
    return {
      enforcementActive: true,
      status: 'suspended',
      plan: (['TRIAL', 'TRIAL_EXT', 'FULL', 'SUB'].includes(remotePlanRaw)
        ? remotePlanRaw
        : 'TRIAL') as LicensePlanKind,
      mode: remoteInfo.url ? 'online_remote' : 'trial',
      installId: vendorCtx.installId,
      edition: vendorCtx.edition,
      trialDays,
      trialStartedAt,
      trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
      daysRemaining: 0,
      hoursRemaining: 0,
      expiresAt: remoteExpiresAt,
      activatedAt,
      licenseNonce: offlineCheck?.ok ? offlineCheck.nonce : undefined,
      remoteUrl: remoteInfo.url,
      remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
      remoteStatus,
      remoteMessage,
      remoteLastCheckedAt,
      clockTampered,
      supportWhatsapp: vendorCtx.supportWhatsapp,
      publicKeyConfigured,
    };
  }

  if (offlineCheck?.ok && (offlineCheck.plan === 'FULL' || offlineCheck.plan === 'SUB')) {
    const isLifetime = offlineCheck.plan === 'FULL' && offlineCheck.exp === 0;
    const expMs = offlineCheck.exp > 0 ? offlineCheck.exp * 1000 : 0;
    const remMs = isLifetime ? 0 : Math.max(0, expMs - effectiveNowMs);
    const status: LicenseStatusKind =
      offlineCheck.plan === 'FULL' ? 'licensed_full' : 'licensed_sub';
    return {
      enforcementActive: true,
      status,
      plan: offlineCheck.plan,
      mode: remoteInfo.url && remoteStatus === 'active' ? 'combined' : 'offline_code',
      installId: vendorCtx.installId,
      edition: vendorCtx.edition,
      trialDays,
      trialStartedAt,
      trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
      daysRemaining: isLifetime ? 9999 : Math.max(1, Math.ceil(remMs / 86_400_000)),
      hoursRemaining: isLifetime ? 9999 * 24 : Math.max(1, Math.ceil(remMs / 3_600_000)),
      expiresAt: offlineCheck.expiresAt,
      activatedAt: activatedAt || offlineCheck.issuedAt,
      licenseNonce: offlineCheck.nonce,
      remoteUrl: remoteInfo.url,
      remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
      remoteStatus,
      remoteMessage,
      remoteLastCheckedAt,
      clockTampered,
      supportWhatsapp: vendorCtx.supportWhatsapp,
      publicKeyConfigured,
    };
  }

  const remoteCheckedMs = remoteLastCheckedAt ? Date.parse(remoteLastCheckedAt) : NaN;
  const remoteWithinGrace =
    Boolean(remoteInfo.url) &&
    Number.isFinite(remoteCheckedMs) &&
    effectiveNowMs - remoteCheckedMs <= 7 * 86_400_000;
  const remoteExpMs = remoteExpiresAt ? Date.parse(remoteExpiresAt) : NaN;
  const remoteNotExpired =
    !remoteExpiresAt || (Number.isFinite(remoteExpMs) && remoteExpMs > effectiveNowMs);

  if (remoteInfo.url && remoteStatus === 'active' && remoteWithinGrace && remoteNotExpired) {
    const resolvedPlan: LicensePlanKind = remotePlanRaw === 'SUB' ? 'SUB' : 'FULL';
    const isLifetimeRemote = resolvedPlan === 'FULL' && !remoteExpiresAt;
    const remMs =
      !isLifetimeRemote && Number.isFinite(remoteExpMs)
        ? Math.max(0, remoteExpMs - effectiveNowMs)
        : 0;
    return {
      enforcementActive: true,
      status: resolvedPlan === 'SUB' ? 'licensed_sub' : 'licensed_full',
      plan: resolvedPlan,
      mode: 'online_remote',
      installId: vendorCtx.installId,
      edition: vendorCtx.edition,
      trialDays,
      trialStartedAt,
      trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
      daysRemaining:
        isLifetimeRemote || !Number.isFinite(remoteExpMs)
          ? 9999
          : Math.max(1, Math.ceil(remMs / 86_400_000)),
      hoursRemaining:
        isLifetimeRemote || !Number.isFinite(remoteExpMs)
          ? 9999 * 24
          : Math.max(1, Math.ceil(remMs / 3_600_000)),
      expiresAt: remoteExpiresAt,
      activatedAt: activatedAt || remoteLastCheckedAt,
      remoteUrl: remoteInfo.url,
      remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
      remoteStatus,
      remoteMessage,
      remoteLastCheckedAt,
      clockTampered,
      supportWhatsapp: vendorCtx.supportWhatsapp,
      publicKeyConfigured,
    };
  }

  const extMs = offlineCheck?.ok && offlineCheck.plan === 'TRIAL_EXT' ? offlineCheck.exp * 1000 : 0;
  const effectiveTrialEndsMs = Math.max(baseTrialEndsMs, extMs);
  const hasTrialExt = extMs > baseTrialEndsMs;
  const remMs = effectiveTrialEndsMs - effectiveNowMs;
  const trialExpired = remoteStatus === 'expired' || clockTampered || remMs <= 0;

  return {
    enforcementActive: true,
    status: trialExpired ? 'expired' : 'trial',
    plan: hasTrialExt ? 'TRIAL_EXT' : 'TRIAL',
    mode: remoteInfo.url
      ? hasTrialExt
        ? 'combined'
        : 'trial'
      : hasTrialExt
        ? 'offline_code'
        : 'trial',
    installId: vendorCtx.installId,
    edition: vendorCtx.edition,
    trialDays,
    trialStartedAt,
    trialEndsAt: new Date(effectiveTrialEndsMs).toISOString(),
    daysRemaining: trialExpired ? 0 : Math.max(1, Math.ceil(remMs / 86_400_000)),
    hoursRemaining: trialExpired ? 0 : Math.max(1, Math.ceil(remMs / 3_600_000)),
    expiresAt: new Date(effectiveTrialEndsMs).toISOString(),
    activatedAt: hasTrialExt ? activatedAt || (offlineCheck?.ok ? offlineCheck.issuedAt : '') || '' : activatedAt,
    licenseNonce: offlineCheck?.ok ? offlineCheck.nonce : undefined,
    remoteUrl: remoteInfo.url,
    remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
    remoteStatus,
    remoteMessage,
    remoteLastCheckedAt,
    clockTampered,
    supportWhatsapp: vendorCtx.supportWhatsapp,
    publicKeyConfigured,
  };
}

async function assertLocalLicenseWritable(db: IDBDatabase): Promise<void> {
  const license = await evaluateLocalLicenseState(db);
  if (license.enforcementActive && (license.status === 'expired' || license.status === 'suspended')) {
    const code = license.status === 'suspended' ? 'LICENSE_SUSPENDED' : 'LICENSE_EXPIRED';
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('ga-license-expired', { detail: { code, license } })
      );
    }
    throw new Error(code);
  }
}

async function openWritableDb(): Promise<IDBDatabase> {
  const db = await openDb();
  await assertLocalLicenseWritable(db);
  return db;
}

export async function localGetLicenseStatus(): Promise<LicenseInfo> {
  const db = await openDb();
  return evaluateLocalLicenseState(db);
}

export async function localSyncRemoteLicense(): Promise<LicenseInfo> {
  const db = await openDb();
  const [vendorCtx, remoteInfo] = await Promise.all([
    getOrCreateLocalVendorContext(db),
    getEffectiveLocalRemoteUrlInfo(db),
  ]);
  if (!remoteInfo.url) {
    return evaluateLocalLicenseState(db);
  }

  const nowIso = new Date().toISOString();
  try {
    const targetUrl = new URL(validateClientRemoteLicenseUrl(remoteInfo.url));
    if (!targetUrl.pathname.toLowerCase().endsWith('.json')) {
      targetUrl.searchParams.set('installId', vendorCtx.installId);
      targetUrl.searchParams.set('edition', vendorCtx.edition);
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
    let res: globalThis.Response;
    try {
      res = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller?.signal,
      });
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }

    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`);
    }
    const rawText = await res.text();
    if (rawText.length > 512_000) {
      throw new Error('REMOTE_PAYLOAD_TOO_LARGE');
    }
    const json = JSON.parse(rawText) as Record<string, unknown>;

    let entry: Record<string, unknown> = json;
    const defaultTrialDays = json.defaultTrialDays;

    if (json.clients && typeof json.clients === 'object' && !Array.isArray(json.clients)) {
      const clientsMap = json.clients as Record<string, unknown>;
      const matched = (clientsMap[vendorCtx.installId] ||
        clientsMap['*'] ||
        clientsMap['ALL'] ||
        {}) as Record<string, unknown>;
      entry = matched;
    } else if (Array.isArray(json.licenses)) {
      const arr = json.licenses as Array<Record<string, unknown>>;
      const matched =
        arr.find(
          (r) => String(r?.installId || r?.id || '').trim().toUpperCase() === vendorCtx.installId
        ) || arr.find((r) => String(r?.installId || r?.id || '').trim() === '*');
      entry = matched || {};
    }

    const serverTimeRaw =
      (typeof entry.serverTime === 'string' && entry.serverTime) ||
      (typeof json.serverTime === 'string' && json.serverTime) ||
      res.headers.get('date') ||
      '';
    if (serverTimeRaw) {
      const srvMs = Date.parse(serverTimeRaw);
      const curLastSeen = Date.parse(
        (await getSettingVal(db, 'license_trial_last_seen_at')) ||
          (await getSettingVal(db, 'license_trial_started_at')) ||
          '0'
      );
      if (Number.isFinite(srvMs) && (!Number.isFinite(curLastSeen) || srvMs > curLastSeen)) {
        await setSettingVal(db, 'license_trial_last_seen_at', new Date(srvMs).toISOString());
      }
    }

    const nextStatusRaw = String(entry.status || 'trial').trim().toLowerCase();
    const nextStatus = ['active', 'trial', 'suspended', 'expired'].includes(nextStatusRaw)
      ? nextStatusRaw
      : 'trial';
    const nextPlan = String(entry.plan || 'TRIAL').trim().toUpperCase().slice(0, 24);
    const nextExpiresAt =
      typeof entry.expiresAt === 'string' ? entry.expiresAt.trim().slice(0, 48) : '';
    const nextTrialDaysVal = entry.trialDays ?? defaultTrialDays;
    const nextTrialDays =
      nextTrialDaysVal !== undefined && nextTrialDaysVal !== null && String(nextTrialDaysVal).trim()
        ? String(clampTrialDays(nextTrialDaysVal, 7))
        : '';
    const nextMessage =
      typeof entry.message === 'string' ? entry.message.trim().slice(0, 240) : '';

    const remoteCode =
      typeof entry.licenseCode === 'string'
        ? entry.licenseCode
        : typeof entry.token === 'string'
          ? entry.token
          : '';
    if (remoteCode.trim() && vendorCtx.gapub) {
      const check = await verifyVendorLicenseCodeWeb({
        rawCode: remoteCode,
        publicKeyInput: vendorCtx.gapub,
        currentInstallId: vendorCtx.installId,
        currentEdition: vendorCtx.edition,
      });
      if (check.ok) {
        await Promise.all([
          setSettingVal(db, 'license_offline_token', check.normalizedToken),
          setSettingVal(db, 'license_activation_token', check.normalizedToken),
          setSettingVal(db, 'license_activated_at', nowIso),
        ]);
      }
    }

    await Promise.all([
      setSettingVal(db, 'license_remote_status', nextStatus),
      setSettingVal(db, 'license_remote_plan', nextPlan),
      setSettingVal(db, 'license_remote_expires_at', nextExpiresAt),
      setSettingVal(db, 'license_remote_trial_days', nextTrialDays),
      setSettingVal(db, 'license_remote_message', nextMessage),
      setSettingVal(db, 'license_remote_last_checked_at', nowIso),
      setSettingVal(db, 'license_remote_fail_count', '0'),
    ]);
  } catch (err) {
    const failCount = Number((await getSettingVal(db, 'license_remote_fail_count')) || '0') + 1;
    const errMsg = err instanceof Error ? err.message : 'UNREACHABLE';
    await Promise.all([
      setSettingVal(db, 'license_remote_status', 'unreachable'),
      setSettingVal(db, 'license_remote_message', errMsg.slice(0, 180)),
      setSettingVal(db, 'license_remote_fail_count', String(failCount)),
    ]);
  }

  return evaluateLocalLicenseState(db);
}

export async function localSaveLicensePublicKey(
  publicKeyB64: string
): Promise<{ ok: true; publicKeyB64: string }> {
  const parsed = await parseAndNormalizeVendorPublicKey(publicKeyB64);
  if (!parsed) {
    throw new Error('INVALID_PUBLIC_KEY');
  }
  const db = await openDb();
  const vendorCtx = await getOrCreateLocalVendorContext(db);
  if (vendorCtx.pinnedByEnv) {
    throw new Error('PUBLIC_KEY_LOCKED_BY_ENV');
  }
  if (vendorCtx.gapub && vendorCtx.gapub !== parsed.gapub) {
    throw new Error('PUBLIC_KEY_ALREADY_SET');
  }
  await setSettingVal(db, 'vendor_recovery_public_key', parsed.gapub);
  const mirror = readLocalLicenseMirror();
  writeLocalLicenseMirror({ ...mirror, publicKeyB64: parsed.gapub });
  return { ok: true, publicKeyB64: parsed.gapub };
}

export async function localActivateLicense(
  rawCode: string,
  optionalPublicKeyB64?: string
): Promise<{ ok: true; license: LicenseInfo }> {
  assertLocalRecoverNotLocked();
  const db = await openDb();
  const policy = await readLocalSecurityPolicy(db);

  const cleanedCode = stripInvisibleChars(rawCode);
  if (!cleanedCode) {
    recordLocalRecoverFailure(policy);
    throw new Error('LICENSE_INVALID_FORMAT');
  }

  const vendorCtx = await getOrCreateLocalVendorContext(db);
  const candidatePub = vendorCtx.gapub || String(optionalPublicKeyB64 || '').trim();
  if (!candidatePub) {
    throw new Error('VENDOR_RECOVERY_NOT_CONFIGURED');
  }

  const lastSeenRaw =
    (await getSettingVal(db, 'license_trial_last_seen_at')) ||
    (await getSettingVal(db, 'license_trial_started_at'));
  const lastSeenMs = lastSeenRaw ? Date.parse(lastSeenRaw) : NaN;
  const nowMs = Date.now();
  const effectiveNowUnix = Math.floor(
    Math.max(nowMs, Number.isFinite(lastSeenMs) ? lastSeenMs : nowMs) / 1000
  );

  const verification = await verifyVendorLicenseCodeWeb({
    rawCode: cleanedCode,
    publicKeyInput: candidatePub,
    currentInstallId: vendorCtx.installId,
    currentEdition: vendorCtx.edition,
    nowUnix: effectiveNowUnix,
  });

  if (verification.ok === false) {
    recordLocalRecoverFailure(policy);
    throw new Error(verification.apiError);
  }

  clearLocalRecoverFailures();
  const nowIso = new Date(nowMs).toISOString();
  const parsedCandidate = !vendorCtx.gapub
    ? await parseAndNormalizeVendorPublicKey(candidatePub)
    : null;
  const remoteStatus = (await getSettingVal(db, 'license_remote_status')).toLowerCase();

  await Promise.all([
    setSettingVal(db, 'license_offline_token', verification.normalizedToken),
    setSettingVal(db, 'license_activation_token', verification.normalizedToken),
    setSettingVal(db, 'license_activated_at', nowIso),
    ...(parsedCandidate
      ? [setSettingVal(db, 'vendor_recovery_public_key', parsedCandidate.gapub)]
      : []),
    ...(remoteStatus === 'expired' &&
    (verification.plan === 'FULL' || verification.plan === 'SUB')
      ? [setSettingVal(db, 'license_remote_status', '')]
      : []),
  ]);

  const license = await evaluateLocalLicenseState(db);
  return { ok: true, license };
}

function buildPhotoCode(productCode: string, index: number): string {
  return index === 0 ? productCode : `${productCode}-${index + 1}`;
}

function computeNextCode(products: Product[], name: string, excludeId?: string): string {
  const prefix = extractPrefixLetter(name);
  let maxNum = 0;
  for (const item of products) {
    if (excludeId && item.id === excludeId) continue;
    if (!item.code.startsWith(prefix)) continue;
    const suffix = item.code.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      const n = Number.parseInt(suffix, 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
}

function computeSummary(products: Product[]): InventorySummary {
  let activeReferences = 0;
  let totalUnits = 0;
  let totalSellingValue = 0;
  let totalReferenceCost = 0;

  for (const item of products) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty > 0) activeReferences += 1;
    totalUnits += qty;
    totalSellingValue += qty * (Number(item.sellingPrice) || 0);
    totalReferenceCost += qty * ((Number(item.referencePrice) || 0) + (Number(item.expenses) || 0));
  }

  return {
    totalReferences: activeReferences,
    totalUnits,
    totalSellingValue,
    totalReferenceCost,
  };
}

let localAuthState = {
  authenticated: false,
  userId: '',
  userName: '',
  isAdmin: false,
  adminUnlocked: false,
  branchId: '',
  branchName: '',
};

function getLocalAuditStamp(): {
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
} {
  if (
    !localAuthState.userId &&
    !localAuthState.userName &&
    !localAuthState.branchId &&
    !localAuthState.branchName
  ) {
    return {};
  }
  return {
    createdByUserId: localAuthState.userId || undefined,
    createdByUserName: localAuthState.userName || undefined,
    branchId: localAuthState.branchId || undefined,
    branchName: localAuthState.branchName || undefined,
  };
}

async function appendHistoryEvent(
  db: IDBDatabase,
  event: Omit<ProductHistoryEvent, 'id'>
): Promise<void> {
  const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  await putInStore<ProductHistoryEvent>(db, STORE_HISTORY, {
    id,
    ...getLocalAuditStamp(),
    ...event,
  });
}

function normalizeProductRecord(p: Product): Product {
  const needsBilingual =
    !p.nameFr ||
    !p.nameAr ||
    (Boolean(p.description) && (!p.descriptionFr || !p.descriptionAr)) ||
    (Boolean(p.category) && (!p.categoryFr || !p.categoryAr)) ||
    (Boolean(p.color) && (!p.colorFr || !p.colorAr));

  const bilingual = needsBilingual
    ? populateBilingualProductFields({
        name: p.name || '',
        nameFr: p.nameFr || '',
        nameAr: p.nameAr || '',
        description: p.description || '',
        descriptionFr: p.descriptionFr || '',
        descriptionAr: p.descriptionAr || '',
        category: p.category || '',
        categoryFr: p.categoryFr || '',
        categoryAr: p.categoryAr || '',
        color: p.color || '',
        colorFr: p.colorFr || '',
        colorAr: p.colorAr || '',
        sellingPrice: p.sellingPrice || 0,
      })
    : p;

  return {
    ...p,
    qrToken: p.qrToken || `GA-QR-${p.code}`,
    nameFr: bilingual.nameFr || p.nameFr || '',
    nameAr: bilingual.nameAr || p.nameAr || '',
    descriptionFr: bilingual.descriptionFr || p.descriptionFr || '',
    descriptionAr: bilingual.descriptionAr || p.descriptionAr || '',
    category: p.category || '',
    categoryFr: bilingual.categoryFr || p.categoryFr || '',
    categoryAr: bilingual.categoryAr || p.categoryAr || '',
    color: p.color || '',
    colorFr: bilingual.colorFr || p.colorFr || '',
    colorAr: bilingual.colorAr || p.colorAr || '',
    warehouseId: p.warehouseId || '',
    warehouseName: p.warehouseName || '',
    supplierId: p.supplierId || '',
    supplier: p.supplier || '',
  };
}

async function ensureDefaultLocalWarehouse(db: IDBDatabase): Promise<Warehouse> {
  const all = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const def = all.find((w) => w.isDefault) || all[0];
  if (def) return def;
  const now = new Date().toISOString();
  const created: Warehouse = {
    id: crypto.randomUUID ? crypto.randomUUID() : `wh-${Date.now()}`,
    code: 'WH0001',
    name: 'Magasin Principal',
    location: 'Fès',
    address: '',
    phone: '',
    managerName: '',
    notes: '',
    isDefault: true,
    createdAt: now,
    updatedAt: now,
  };
  await putInStore(db, STORE_WAREHOUSES, created);
  return created;
}

async function ensureSeeded(db: IDBDatabase): Promise<void> {
  const seeded = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'seeded');
  if (seeded?.value === '1') return;

  const existing = await getAllFromStore<Product>(db, STORE_PRODUCTS);
  if (existing.length > 0) {
    await putInStore(db, STORE_SETTINGS, { key: 'seeded', value: '1' });
    return;
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const seeds: Array<{
    name: string;
    description: string;
    supplier: string;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    thicknessCm: number;
    piecesCount: number;
    quantity: number;
    referencePrice: number;
    expenses: number;
    sellingPrice: number;
    image: string;
  }> = [
    {
      name: 'Lanterne Fassi en Cuivre Cisélé',
      description:
        "Lanterne octogonale ancienne en laiton et cuivre ajouré à motifs géométriques traditionnels de Fès, patine authentique d'époque.",
      supplier: 'Atelier Dinanderie Fès',
      lengthCm: 28,
      widthCm: 28,
      heightCm: 62,
      thicknessCm: 0.4,
      piecesCount: 1,
      quantity: 2,
      referencePrice: 1800,
      expenses: 250,
      sellingPrice: 3200,
      image: lanternImg,
    },
    {
      name: 'Coffre Berbère en Bois de Cèdre Sculpté',
      description:
        'Coffre de mariage ancien du Moyen-Atlas en bois de cèdre massif sculpté à la main, ferrures et moraillon en laiton oxydé.',
      supplier: 'Artisanat Moyen-Atlas',
      lengthCm: 94,
      widthCm: 48,
      heightCm: 52,
      thicknessCm: 2.5,
      piecesCount: 1,
      quantity: 1,
      referencePrice: 4500,
      expenses: 600,
      sellingPrice: 7800,
      image: chestImg,
    },
    {
      name: 'Plat Ancien en Céramique de Fès',
      description:
        'Grand plat décoratif ancien de Fès émaillé vert émeraude et bleu de cobalt, motif floral étoilé peint à la main.',
      supplier: 'Poterie Traditionnelle Fès',
      lengthCm: 42,
      widthCm: 42,
      heightCm: 8,
      thicknessCm: 1.2,
      piecesCount: 1,
      quantity: 3,
      referencePrice: 950,
      expenses: 120,
      sellingPrice: 1750,
      image: ceramicImg,
    },
    {
      name: 'Service à Thé Royal en Argent Ciselé',
      description:
        "Théière ancienne gravée à la main sur plateau circulaire ciselé en maillechort argenté, accompagnée de son sucrier d'époque.",
      supplier: 'Orfèvrerie Bab Guissa',
      lengthCm: 46,
      widthCm: 46,
      heightCm: 29,
      thicknessCm: 0.3,
      piecesCount: 3,
      quantity: 1,
      referencePrice: 2600,
      expenses: 300,
      sellingPrice: 4600,
      image: teaServiceImg,
    },
  ];

  const defWh = await ensureDefaultLocalWarehouse(db);
  const createdList: Product[] = [];
  for (const s of seeds) {
    const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    const code = computeNextCode(createdList, s.name);
    const product: Product = {
      id,
      code,
      qrToken: `GA-QR-${code}`,
      name: s.name,
      description: s.description,
      category: '',
      color: '',
      warehouseId: defWh.id,
      warehouseName: defWh.name,
      supplierId: '',
      supplier: s.supplier,
      lengthCm: s.lengthCm,
      widthCm: s.widthCm,
      heightCm: s.heightCm,
      thicknessCm: s.thicknessCm,
      piecesCount: s.piecesCount,
      quantity: s.quantity,
      referencePrice: s.referencePrice,
      expenses: s.expenses,
      sellingPrice: s.sellingPrice,
      addedDate: today,
      createdAt: now,
      updatedAt: now,
      photos: [
        {
          id: crypto.randomUUID ? crypto.randomUUID() : `${id}-p0`,
          productId: id,
          photoCode: buildPhotoCode(code, 0),
          imageData: s.image,
          sortOrder: 0,
          createdAt: now,
        },
      ],
    };
    createdList.push(product);
    await putInStore(db, STORE_PRODUCTS, product);
    await appendHistoryEvent(db, {
      productId: id,
      eventType: 'created',
      summary: `${code}`,
      details: s.supplier || '',
      quantityDelta: s.quantity,
      quantityAfter: s.quantity,
      createdAt: now,
    });
  }

  await putInStore(db, STORE_SETTINGS, { key: 'seeded', value: '1' });
  await putInStore(db, STORE_SETTINGS, { key: 'currency', value: 'MAD' });
  await putInStore(db, STORE_SETTINGS, { key: 'customLogo', value: '' });
  await putInStore(db, STORE_SETTINGS, { key: 'storeName', value: '' });
  await putInStore(db, STORE_SETTINGS, { key: 'whatsappPhone', value: '' });
}

export async function localListProducts(
  query: string
): Promise<{ products: Product[]; summary: InventorySummary }> {
  const db = await openDb();
  await ensureSeeded(db);
  const all = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const q = query.trim().toLowerCase();
  const filtered = q
    ? all.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.nameFr || '').toLowerCase().includes(q) ||
          (p.nameAr || '').toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.supplier || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          (p.categoryFr || '').toLowerCase().includes(q) ||
          (p.categoryAr || '').toLowerCase().includes(q) ||
          (p.color || '').toLowerCase().includes(q) ||
          (p.colorFr || '').toLowerCase().includes(q) ||
          (p.colorAr || '').toLowerCase().includes(q) ||
          (p.warehouseName || '').toLowerCase().includes(q) ||
          (p.qrToken || '').toLowerCase().includes(q) ||
          p.photos.some((ph) => ph.photoCode.toLowerCase().includes(q))
      )
    : all;

  return {
    products: filtered,
    summary: computeSummary(all),
  };
}

export async function localNextCode(name: string, excludeId?: string): Promise<string> {
  const db = await openDb();
  await ensureSeeded(db);
  const all = await getAllFromStore<Product>(db, STORE_PRODUCTS);
  return computeNextCode(all, name, excludeId);
}

function sanitizeCustomCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9\-_/.]/g, '')
    .slice(0, 32);
}

function ensureUniqueCustomCode(
  all: Product[],
  candidate: string,
  excludeId?: string
): string {
  const base = sanitizeCustomCode(candidate);
  if (!base) return '';
  let next = base;
  let suffix = 2;
  while (
    all.some((p) => p.id !== excludeId && p.code.toUpperCase() === next.toUpperCase())
  ) {
    next = `${base}-${suffix}`;
    suffix += 1;
  }
  return next;
}

export async function localCreateProduct(payload: ProductPayload): Promise<Product> {
  const db = await openWritableDb();
  await ensureSeeded(db);
  const all = await getAllFromStore<Product>(db, STORE_PRODUCTS);
  const defWh = await ensureDefaultLocalWarehouse(db);
  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const suppliers = await getAllFromStore<Supplier>(db, STORE_SUPPLIERS);

  const now = new Date().toISOString();
  const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const customCode = payload.code ? ensureUniqueCustomCode(all, payload.code) : '';
  const code = customCode || computeNextCode(all, payload.name);

  let supplierId = (payload.supplierId || '').trim();
  let supplier = (payload.supplier || '').trim();
  if (supplierId) {
    const matchedSup = suppliers.find((s) => s.id === supplierId);
    if (matchedSup && !supplier) supplier = matchedSup.name;
  }

  let warehouseId = (payload.warehouseId || '').trim() || defWh.id;
  const matchedWh = warehouses.find((w) => w.id === warehouseId);
  const warehouseName = matchedWh?.name || (payload.warehouseName || '').trim() || defWh.name;
  const initialQty = Math.max(0, payload.quantity ?? 1);

  const photos: ProductPhoto[] = (payload.photos || []).map((p, idx) => ({
    id: p.id || (crypto.randomUUID ? crypto.randomUUID() : `${id}-p${idx}`),
    productId: id,
    photoCode: buildPhotoCode(code, idx),
    imageData: p.imageData,
    sortOrder: idx,
    createdAt: now,
  }));

  const bilingual = populateBilingualProductFields(payload);

  const product: Product = {
    id,
    code,
    qrToken: `GA-QR-${code}`,
    name: bilingual.name.trim(),
    nameFr: bilingual.nameFr || '',
    nameAr: bilingual.nameAr || '',
    description: bilingual.description.trim(),
    descriptionFr: bilingual.descriptionFr || '',
    descriptionAr: bilingual.descriptionAr || '',
    category: (bilingual.category || '').trim(),
    categoryFr: bilingual.categoryFr || '',
    categoryAr: bilingual.categoryAr || '',
    color: (bilingual.color || '').trim(),
    colorFr: bilingual.colorFr || '',
    colorAr: bilingual.colorAr || '',
    warehouseId,
    warehouseName,
    supplierId,
    supplier,
    lengthCm: payload.lengthCm || 0,
    widthCm: payload.widthCm || 0,
    heightCm: payload.heightCm || 0,
    thicknessCm: payload.thicknessCm || 0,
    piecesCount: Math.max(1, payload.piecesCount || 1),
    quantity: initialQty,
    referencePrice: payload.referencePrice || 0,
    expenses: payload.expenses || 0,
    sellingPrice: payload.sellingPrice || 0,
    addedDate: payload.addedDate || now.slice(0, 10),
    createdAt: now,
    updatedAt: now,
    ...getLocalAuditStamp(),
    photos,
  };

  await putInStore(db, STORE_PRODUCTS, product);
  await appendHistoryEvent(db, {
    productId: id,
    eventType: 'created',
    summary: `${code}`,
    details: [warehouseName, supplier, product.color].filter(Boolean).join(' · '),
    quantityDelta: initialQty,
    quantityAfter: initialQty,
    createdAt: now,
  });

  if (
    payload.createEntrySlip ||
    payload.entryBeNumber ||
    payload.entryBcNumber ||
    payload.entryDevisNumber ||
    payload.entryDate
  ) {
    const existingBe = await getAllFromStore<EntrySlip>(db, STORE_ENTRY_SLIPS);
    const entryDate = (payload.entryDate || product.addedDate || now.slice(0, 10)).trim();
    let beNumber = (payload.entryBeNumber || '').trim().toUpperCase();
    if (!beNumber || existingBe.some((e) => e.beNumber === beNumber)) {
      beNumber = generateMonthlyDocNumber(
        'BE',
        existingBe.map((e) => e.beNumber),
        entryDate
      );
    }
    const unitCost = Math.round(((payload.referencePrice || 0) + (payload.expenses || 0)) * 100) / 100;
    const slip: EntrySlip = {
      id: crypto.randomUUID ? crypto.randomUUID() : `be-${Date.now()}`,
      beNumber,
      entryDate,
      supplierId,
      supplierName: supplier,
      devisNumber: (payload.entryDevisNumber || '').trim(),
      bcNumber: (payload.entryBcNumber || '').trim(),
      warehouseId,
      warehouseName,
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      quantity: initialQty,
      unitCost,
      totalCost: Math.round(unitCost * initialQty * 100) / 100,
      notes: '',
      createdAt: now,
    };
    await putInStore(db, STORE_ENTRY_SLIPS, slip);
  }
  return product;
}

export async function localUpdateProduct(id: string, payload: ProductPayload): Promise<Product> {
  const db = await openWritableDb();
  await ensureSeeded(db);
  const all = await getAllFromStore<Product>(db, STORE_PRODUCTS);
  const existing = all.find((p) => p.id === id);
  if (!existing) throw new Error('Product not found');

  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const suppliers = await getAllFromStore<Supplier>(db, STORE_SUPPLIERS);
  const defWh = await ensureDefaultLocalWarehouse(db);

  const now = new Date().toISOString();
  const explicitCode = payload.code ? sanitizeCustomCode(payload.code) : '';
  const isAutoFormatCode = /^[A-Z]\d{4}$/.test(existing.code);
  const shouldRegen =
    Boolean(payload.regenerateCode) ||
    (isAutoFormatCode && extractPrefixLetter(payload.name) !== extractPrefixLetter(existing.name));
  const code =
    explicitCode && explicitCode !== existing.code
      ? ensureUniqueCustomCode(all, explicitCode, id)
      : shouldRegen
        ? computeNextCode(all, payload.name, id)
        : existing.code;
  const qrToken = code !== existing.code ? `GA-QR-${code}` : existing.qrToken || `GA-QR-${code}`;

  const supplierId = (payload.supplierId ?? existing.supplierId ?? '').trim();
  let supplier = (payload.supplier ?? existing.supplier ?? '').trim();
  if (supplierId) {
    const matchedSup = suppliers.find((s) => s.id === supplierId);
    if (matchedSup && !supplier) supplier = matchedSup.name;
  }

  const warehouseId = (payload.warehouseId ?? existing.warehouseId ?? '').trim() || defWh.id;
  const matchedWh = warehouses.find((w) => w.id === warehouseId);
  const warehouseName =
    matchedWh?.name || (payload.warehouseName ?? existing.warehouseName ?? '').trim() || defWh.name;

  const nextQty = Math.max(0, payload.quantity ?? 1);
  const qtyDelta = nextQty - (Number(existing.quantity) || 0);

  const photos: ProductPhoto[] = (payload.photos || []).map((p, idx) => ({
    id: p.id || (crypto.randomUUID ? crypto.randomUUID() : `${id}-p${idx}`),
    productId: id,
    photoCode: buildPhotoCode(code, idx),
    imageData: p.imageData,
    sortOrder: idx,
    createdAt: now,
  }));

  const bilingual = populateBilingualProductFields({
    ...payload,
    category: payload.category ?? existing.category ?? '',
    color: payload.color ?? existing.color ?? '',
  });

  const updated: Product = {
    ...existing,
    code,
    qrToken,
    name: bilingual.name.trim(),
    nameFr: bilingual.nameFr || '',
    nameAr: bilingual.nameAr || '',
    description: bilingual.description.trim(),
    descriptionFr: bilingual.descriptionFr || '',
    descriptionAr: bilingual.descriptionAr || '',
    category: (bilingual.category ?? existing.category ?? '').trim(),
    categoryFr: bilingual.categoryFr || '',
    categoryAr: bilingual.categoryAr || '',
    color: (bilingual.color ?? existing.color ?? '').trim(),
    colorFr: bilingual.colorFr || '',
    colorAr: bilingual.colorAr || '',
    warehouseId,
    warehouseName,
    supplierId,
    supplier,
    lengthCm: payload.lengthCm || 0,
    widthCm: payload.widthCm || 0,
    heightCm: payload.heightCm || 0,
    thicknessCm: payload.thicknessCm || 0,
    piecesCount: Math.max(1, payload.piecesCount || 1),
    quantity: nextQty,
    referencePrice: payload.referencePrice || 0,
    expenses: payload.expenses || 0,
    sellingPrice: payload.sellingPrice || 0,
    addedDate: payload.addedDate || existing.addedDate,
    updatedAt: now,
    photos,
  };

  await putInStore(db, STORE_PRODUCTS, updated);
  await appendHistoryEvent(db, {
    productId: id,
    eventType: qtyDelta > 0 ? 'restocked' : 'updated',
    summary: qtyDelta > 0 ? `+${qtyDelta}` : `${code}`,
    details: qtyDelta !== 0 ? `${existing.quantity} → ${nextQty}` : '',
    quantityDelta: qtyDelta,
    quantityAfter: nextQty,
    createdAt: now,
  });
  return updated;
}

export async function localImportProducts(
  items: ProductPayload[],
  mode: ExcelImportMode = 'skip'
): Promise<ExcelImportResult> {
  const db = await openWritableDb();
  await ensureSeeded(db);
  const all = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const defWh = await ensureDefaultLocalWarehouse(db);
  const now = new Date().toISOString();

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const rawItem of items) {
    const cleanCode = sanitizeCustomCode(rawItem.code || '');
    const cleanName = (rawItem.name || '').trim() || cleanCode;
    if (!cleanName) {
      skippedCount += 1;
      continue;
    }

    const rawWhName = (rawItem.warehouseName || '').trim();
    const matchedWh = rawWhName
      ? warehouses.find((w) => w.name.toLowerCase() === rawWhName.toLowerCase())
      : undefined;
    const resolvedWhId = matchedWh?.id || rawItem.warehouseId || defWh.id;
    const resolvedWhName = matchedWh?.name || rawWhName || defWh.name;

    const existing = cleanCode
      ? all.find((p) => p.code.toUpperCase() === cleanCode.toUpperCase())
      : undefined;

    if (existing) {
      if (mode === 'skip') {
        skippedCount += 1;
        continue;
      }

      const nextQty = Math.max(0, Math.floor(Number(rawItem.quantity ?? existing.quantity) || 0));
      const qtyDelta = nextQty - (Number(existing.quantity) || 0);
      const bilingual = populateBilingualProductFields({
        ...rawItem,
        name: cleanName,
        description: (rawItem.description ?? existing.description ?? '').trim(),
        category: (rawItem.category ?? existing.category ?? '').trim(),
        color: (rawItem.color ?? existing.color ?? '').trim(),
      });
      const updated: Product = {
        ...existing,
        name: bilingual.name,
        nameFr: bilingual.nameFr || '',
        nameAr: bilingual.nameAr || '',
        description: bilingual.description,
        descriptionFr: bilingual.descriptionFr || '',
        descriptionAr: bilingual.descriptionAr || '',
        category: (bilingual.category || '').trim(),
        categoryFr: bilingual.categoryFr || '',
        categoryAr: bilingual.categoryAr || '',
        color: (bilingual.color || '').trim(),
        colorFr: bilingual.colorFr || '',
        colorAr: bilingual.colorAr || '',
        warehouseId: resolvedWhId || existing.warehouseId,
        warehouseName: resolvedWhName || existing.warehouseName,
        supplier: (rawItem.supplier ?? existing.supplier ?? '').trim(),
        lengthCm: rawItem.lengthCm ?? existing.lengthCm,
        widthCm: rawItem.widthCm ?? existing.widthCm,
        heightCm: rawItem.heightCm ?? existing.heightCm,
        thicknessCm: rawItem.thicknessCm ?? existing.thicknessCm,
        piecesCount: Math.max(1, rawItem.piecesCount ?? existing.piecesCount),
        quantity: nextQty,
        referencePrice: rawItem.referencePrice ?? existing.referencePrice,
        expenses: rawItem.expenses ?? existing.expenses,
        sellingPrice: rawItem.sellingPrice ?? existing.sellingPrice,
        addedDate: rawItem.addedDate || existing.addedDate,
        updatedAt: now,
      };
      await putInStore(db, STORE_PRODUCTS, updated);
      const idx = all.findIndex((p) => p.id === existing.id);
      if (idx >= 0) all[idx] = updated;
      await appendHistoryEvent(db, {
        productId: existing.id,
        eventType: qtyDelta > 0 ? 'restocked' : 'updated',
        summary: `Excel (${existing.code})`,
        details: qtyDelta !== 0 ? `${existing.quantity} → ${nextQty}` : '',
        quantityDelta: qtyDelta,
        quantityAfter: nextQty,
        createdAt: now,
      });
      updatedCount += 1;
      continue;
    }

    const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    const finalCode = cleanCode || computeNextCode(all, cleanName);
    const initialQty = Math.max(0, Math.floor(Number(rawItem.quantity ?? 1) || 0));
    const supplier = (rawItem.supplier || '').trim();
    const bilingualCreated = populateBilingualProductFields({
      ...rawItem,
      name: cleanName,
      description: (rawItem.description || '').trim(),
      category: (rawItem.category || '').trim(),
      color: (rawItem.color || '').trim(),
    });
    const created: Product = {
      id,
      code: finalCode,
      qrToken: `GA-QR-${finalCode}`,
      name: bilingualCreated.name,
      nameFr: bilingualCreated.nameFr || '',
      nameAr: bilingualCreated.nameAr || '',
      description: bilingualCreated.description,
      descriptionFr: bilingualCreated.descriptionFr || '',
      descriptionAr: bilingualCreated.descriptionAr || '',
      category: (bilingualCreated.category || '').trim(),
      categoryFr: bilingualCreated.categoryFr || '',
      categoryAr: bilingualCreated.categoryAr || '',
      color: (bilingualCreated.color || '').trim(),
      colorFr: bilingualCreated.colorFr || '',
      colorAr: bilingualCreated.colorAr || '',
      warehouseId: resolvedWhId,
      warehouseName: resolvedWhName,
      supplierId: '',
      supplier,
      lengthCm: rawItem.lengthCm || 0,
      widthCm: rawItem.widthCm || 0,
      heightCm: rawItem.heightCm || 0,
      thicknessCm: rawItem.thicknessCm || 0,
      piecesCount: Math.max(1, rawItem.piecesCount || 1),
      quantity: initialQty,
      referencePrice: rawItem.referencePrice || 0,
      expenses: rawItem.expenses || 0,
      sellingPrice: rawItem.sellingPrice || 0,
      addedDate: rawItem.addedDate || now.slice(0, 10),
      createdAt: now,
      updatedAt: now,
      photos: [],
    };
    await putInStore(db, STORE_PRODUCTS, created);
    all.unshift(created);
    await appendHistoryEvent(db, {
      productId: id,
      eventType: 'created',
      summary: `Excel (${finalCode})`,
      details: supplier || resolvedWhName || '',
      quantityDelta: initialQty,
      quantityAfter: initialQty,
      createdAt: now,
    });
    addedCount += 1;
  }

  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    addedCount,
    updatedCount,
    skippedCount,
    products: all,
    summary: computeSummary(all),
  };
}

export async function localDeleteProduct(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_PRODUCTS, id);
  await appendLocalTombstone(db, 'products', id);
}

export async function localGetSettings(): Promise<ShopSettings> {
  const db = await openDb();
  await ensureSeeded(db);
  const logo = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'customLogo');
  const storeName = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'storeName'
  );
  const currency = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'currency'
  );
  const facebookHandle = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'facebookHandle'
  );
  const instagramHandle = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'instagramHandle'
  );
  const whatsappPhone = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'whatsappPhone'
  );
  const companyAddress = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyAddress'
  );
  const companyMobile = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyMobile'
  );
  const companyPhone = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyPhone'
  );
  const companyWebsite = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyWebsite'
  );
  const companyRc = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyRc'
  );
  const companyIce = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyIce'
  );
  const companyIf = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyIf'
  );
  const companyCnss = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'companyCnss'
  );
  const printerMode = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'printerMode'
  );
  const printerPaper = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'printerPaper'
  );
  const printerName = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'printerName'
  );
  const printerLinked = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'printerLinked'
  );
  const publicAppUrl = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'publicAppUrl'
  );
  const savedPrintersRaw = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'savedPrinters'
  );
  const activePrinterId = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'activePrinterId'
  );
  const autoBackupEnabled = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'autoBackupEnabled'
  );
  const autoBackupTime = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'autoBackupTime'
  );
  const lastAutoBackupAt = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'lastAutoBackupAt'
  );
  const scannerEnabled = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerEnabled'
  );
  const scannerMode = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerMode'
  );
  const scannerDeviceName = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerDeviceName'
  );
  const scannerSuffixKey = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerSuffixKey'
  );
  const scannerAzertyFix = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerAzertyFix'
  );
  const scannerInterKeyMs = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerInterKeyMs'
  );
  const scannerMinLength = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerMinLength'
  );
  const scannerPrefixStrip = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerPrefixStrip'
  );
  const scannerSuffixStrip = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerSuffixStrip'
  );
  const scannerSoundBeep = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerSoundBeep'
  );
  const scannerContinuousScan = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerContinuousScan'
  );
  const scannerSerialBaudRate = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'scannerSerialBaudRate'
  );
  const syncEnabled = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'syncEnabled');
  const syncServerUrl = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'syncServerUrl');
  const syncWorkspaceId = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'syncWorkspaceId');
  const syncWorkspaceSecret = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'syncWorkspaceSecret');
  const syncDeviceName = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'syncDeviceName');
  const lastSyncAt = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'lastSyncAt');
  const autoSyncEnabled = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'autoSyncEnabled');
  const tpeProvider = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'tpeProvider');
  const tpeReaderId = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'tpeReaderId');
  const tpeReaderLabel = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'tpeReaderLabel');
  const tpeCurrency = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'tpeCurrency');
  const tpeSerialBaudRate = await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'tpeSerialBaudRate');
  let savedPrinters: SavedPrinterProfile[] = [];
  if (savedPrintersRaw?.value) {
    try {
      const parsed = JSON.parse(savedPrintersRaw.value);
      if (Array.isArray(parsed)) savedPrinters = parsed;
    } catch {
      savedPrinters = [];
    }
  }
  return {
    customLogo: logo?.value ?? '',
    storeName: storeName?.value ?? '',
    currency: currency?.value || 'MAD',
    facebookHandle: facebookHandle?.value ?? '',
    instagramHandle: instagramHandle?.value ?? '',
    whatsappPhone: whatsappPhone?.value ?? '',
    companyAddress: companyAddress?.value ?? '',
    companyMobile: companyMobile?.value ?? '',
    companyPhone: companyPhone?.value ?? '',
    companyWebsite: companyWebsite?.value ?? '',
    companyRc: companyRc?.value ?? '',
    companyIce: companyIce?.value ?? '',
    companyIf: companyIf?.value ?? '',
    companyCnss: companyCnss?.value ?? '',
    printerMode: (printerMode?.value as ShopSettings['printerMode']) || 'pdf_system',
    printerPaper: (printerPaper?.value as ShopSettings['printerPaper']) || 'a4',
    printerName: printerName?.value ?? '',
    printerLinked: printerLinked?.value === '1',
    savedPrinters,
    activePrinterId: activePrinterId?.value ?? '',
    publicAppUrl: publicAppUrl?.value ?? '',
    autoBackupEnabled: autoBackupEnabled?.value !== '0',
    autoBackupTime: normalizeBackupTime(autoBackupTime?.value),
    lastAutoBackupAt: lastAutoBackupAt?.value ?? '',
    scannerEnabled: scannerEnabled?.value !== '0',
    scannerMode: (['hybrid', 'hid_keyboard', 'usb_serial', 'camera_only'].includes(
      scannerMode?.value || ''
    )
      ? scannerMode?.value
      : 'hybrid') as ShopSettings['scannerMode'],
    scannerDeviceName: scannerDeviceName?.value ?? '',
    scannerSuffixKey: (['enter', 'tab', 'none'].includes(scannerSuffixKey?.value || '')
      ? scannerSuffixKey?.value
      : 'enter') as ShopSettings['scannerSuffixKey'],
    scannerAzertyFix: scannerAzertyFix?.value === '1',
    scannerInterKeyMs: Math.min(300, Math.max(20, Number(scannerInterKeyMs?.value) || 80)),
    scannerMinLength: Math.min(32, Math.max(2, Number(scannerMinLength?.value) || 3)),
    scannerPrefixStrip: scannerPrefixStrip?.value ?? '',
    scannerSuffixStrip: scannerSuffixStrip?.value ?? '',
    scannerSoundBeep: scannerSoundBeep?.value !== '0',
    scannerContinuousScan: scannerContinuousScan?.value !== '0',
    scannerSerialBaudRate: [4800, 9600, 19200, 38400, 57600, 115200].includes(
      Number(scannerSerialBaudRate?.value)
    )
      ? Number(scannerSerialBaudRate?.value)
      : 9600,
    syncEnabled: syncEnabled?.value === '1',
    syncServerUrl: syncServerUrl?.value ?? '',
    syncWorkspaceId: syncWorkspaceId?.value ?? '',
    syncWorkspaceSecret: syncWorkspaceSecret?.value ?? '',
    syncDeviceName: syncDeviceName?.value ?? '',
    lastSyncAt: lastSyncAt?.value ?? '',
    autoSyncEnabled: autoSyncEnabled?.value === '1',
    tpeProvider: ([
      'manual_tpe',
      'stripe_terminal',
      'sumup_cloud',
      'square_terminal',
      'concert_serial',
      'concert_local',
    ].includes(tpeProvider?.value || '')
      ? tpeProvider?.value
      : 'manual_tpe') as TpeProviderKind,
    tpeReaderId: tpeReaderId?.value ?? '',
    tpeReaderLabel: tpeReaderLabel?.value ?? '',
    tpeCurrency: (tpeCurrency?.value || currency?.value || 'MAD').toUpperCase(),
    tpeSerialBaudRate: Number(tpeSerialBaudRate?.value) === 115200 ? 115200 : 9600,
  };
}

export async function localSaveSettings(settings: ShopSettings): Promise<ShopSettings> {
  const db = await openWritableDb();
  await putInStore(db, STORE_SETTINGS, { key: 'customLogo', value: settings.customLogo ?? '' });
  if (typeof settings.storeName === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'storeName',
      value: settings.storeName.trim().slice(0, 80),
    });
  }
  await putInStore(db, STORE_SETTINGS, { key: 'currency', value: settings.currency || 'MAD' });
  if (typeof settings.facebookHandle === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'facebookHandle',
      value: settings.facebookHandle.trim(),
    });
  }
  if (typeof settings.instagramHandle === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'instagramHandle',
      value: settings.instagramHandle.trim(),
    });
  }
  if (typeof settings.whatsappPhone === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'whatsappPhone',
      value: settings.whatsappPhone.trim().slice(0, 40),
    });
  }
  if (typeof settings.companyAddress === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyAddress',
      value: settings.companyAddress.trim().slice(0, 240),
    });
  }
  if (typeof settings.companyMobile === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyMobile',
      value: settings.companyMobile.trim().slice(0, 40),
    });
  }
  if (typeof settings.companyPhone === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyPhone',
      value: settings.companyPhone.trim().slice(0, 40),
    });
  }
  if (typeof settings.companyWebsite === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyWebsite',
      value: settings.companyWebsite.trim().slice(0, 240),
    });
  }
  if (typeof settings.companyRc === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyRc',
      value: settings.companyRc.trim().slice(0, 60),
    });
  }
  if (typeof settings.companyIce === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyIce',
      value: settings.companyIce.trim().slice(0, 60),
    });
  }
  if (typeof settings.companyIf === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyIf',
      value: settings.companyIf.trim().slice(0, 60),
    });
  }
  if (typeof settings.companyCnss === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'companyCnss',
      value: settings.companyCnss.trim().slice(0, 60),
    });
  }
  if (settings.printerMode) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'printerMode',
      value: settings.printerMode,
    });
  }
  if (settings.printerPaper) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'printerPaper',
      value: settings.printerPaper,
    });
  }
  if (typeof settings.printerName === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'printerName',
      value: settings.printerName.trim().slice(0, 80),
    });
  }
  if (typeof settings.printerLinked === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'printerLinked',
      value: settings.printerLinked ? '1' : '0',
    });
  }
  if (Array.isArray(settings.savedPrinters)) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'savedPrinters',
      value: JSON.stringify(settings.savedPrinters),
    });
  }
  if (typeof settings.activePrinterId === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'activePrinterId',
      value: settings.activePrinterId.trim().slice(0, 64),
    });
  }
  if (typeof settings.publicAppUrl === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'publicAppUrl',
      value: settings.publicAppUrl.trim().replace(/\/+$/, '').slice(0, 240),
    });
  }
  if (typeof settings.autoBackupEnabled === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'autoBackupEnabled',
      value: settings.autoBackupEnabled ? '1' : '0',
    });
  }
  if (typeof settings.autoBackupTime === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'autoBackupTime',
      value: normalizeBackupTime(settings.autoBackupTime),
    });
  }
  if (typeof settings.lastAutoBackupAt === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'lastAutoBackupAt',
      value: settings.lastAutoBackupAt.trim().slice(0, 64),
    });
  }
  if (typeof settings.scannerEnabled === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerEnabled',
      value: settings.scannerEnabled ? '1' : '0',
    });
  }
  if (
    settings.scannerMode &&
    ['hybrid', 'hid_keyboard', 'usb_serial', 'camera_only'].includes(settings.scannerMode)
  ) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerMode',
      value: settings.scannerMode,
    });
  }
  if (typeof settings.scannerDeviceName === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerDeviceName',
      value: settings.scannerDeviceName.trim().slice(0, 80),
    });
  }
  if (settings.scannerSuffixKey && ['enter', 'tab', 'none'].includes(settings.scannerSuffixKey)) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerSuffixKey',
      value: settings.scannerSuffixKey,
    });
  }
  if (typeof settings.scannerAzertyFix === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerAzertyFix',
      value: settings.scannerAzertyFix ? '1' : '0',
    });
  }
  if (typeof settings.scannerInterKeyMs === 'number' && Number.isFinite(settings.scannerInterKeyMs)) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerInterKeyMs',
      value: String(Math.min(300, Math.max(20, Math.round(settings.scannerInterKeyMs)))),
    });
  }
  if (typeof settings.scannerMinLength === 'number' && Number.isFinite(settings.scannerMinLength)) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerMinLength',
      value: String(Math.min(32, Math.max(2, Math.round(settings.scannerMinLength)))),
    });
  }
  if (typeof settings.scannerPrefixStrip === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerPrefixStrip',
      value: settings.scannerPrefixStrip.slice(0, 24),
    });
  }
  if (typeof settings.scannerSuffixStrip === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerSuffixStrip',
      value: settings.scannerSuffixStrip.slice(0, 24),
    });
  }
  if (typeof settings.scannerSoundBeep === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerSoundBeep',
      value: settings.scannerSoundBeep ? '1' : '0',
    });
  }
  if (typeof settings.scannerContinuousScan === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerContinuousScan',
      value: settings.scannerContinuousScan ? '1' : '0',
    });
  }
  if (
    typeof settings.scannerSerialBaudRate === 'number' &&
    [4800, 9600, 19200, 38400, 57600, 115200].includes(settings.scannerSerialBaudRate)
  ) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'scannerSerialBaudRate',
      value: String(settings.scannerSerialBaudRate),
    });
  }
  if (typeof settings.syncEnabled === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'syncEnabled',
      value: settings.syncEnabled ? '1' : '0',
    });
  }
  if (typeof settings.syncServerUrl === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'syncServerUrl',
      value: settings.syncServerUrl.trim().replace(/\/+$/, '').slice(0, 240),
    });
  }
  if (typeof settings.syncWorkspaceId === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'syncWorkspaceId',
      value: settings.syncWorkspaceId.trim().slice(0, 80),
    });
  }
  if (typeof settings.syncWorkspaceSecret === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'syncWorkspaceSecret',
      value: settings.syncWorkspaceSecret.trim().slice(0, 120),
    });
  }
  if (typeof settings.syncDeviceName === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'syncDeviceName',
      value: settings.syncDeviceName.trim().slice(0, 80),
    });
  }
  if (typeof settings.lastSyncAt === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'lastSyncAt',
      value: settings.lastSyncAt.trim().slice(0, 64),
    });
  }
  if (typeof settings.autoSyncEnabled === 'boolean') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'autoSyncEnabled',
      value: settings.autoSyncEnabled ? '1' : '0',
    });
  }
  if (
    settings.tpeProvider &&
    [
      'manual_tpe',
      'stripe_terminal',
      'sumup_cloud',
      'square_terminal',
      'concert_serial',
      'concert_local',
    ].includes(settings.tpeProvider)
  ) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'tpeProvider',
      value: settings.tpeProvider,
    });
  }
  if (typeof settings.tpeReaderId === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'tpeReaderId',
      value: settings.tpeReaderId.trim().slice(0, 120),
    });
  }
  if (typeof settings.tpeReaderLabel === 'string') {
    await putInStore(db, STORE_SETTINGS, {
      key: 'tpeReaderLabel',
      value: settings.tpeReaderLabel.trim().slice(0, 120),
    });
  }
  if (typeof settings.tpeCurrency === 'string' && settings.tpeCurrency.trim()) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'tpeCurrency',
      value: settings.tpeCurrency.trim().toUpperCase().slice(0, 8),
    });
  }
  if (typeof settings.tpeSerialBaudRate === 'number' && [9600, 115200].includes(settings.tpeSerialBaudRate)) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'tpeSerialBaudRate',
      value: String(settings.tpeSerialBaudRate),
    });
  }
  return localGetSettings();
}

function computeNextCustomerCode(customers: Customer[]): string {
  let maxNum = 0;
  for (const c of customers) {
    if (c.code.startsWith('CL')) {
      const suffix = c.code.slice(2);
      if (/^\d+$/.test(suffix)) {
        const n = Number.parseInt(suffix, 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }
  return `CL${String(maxNum + 1).padStart(4, '0')}`;
}

function computeCustomerSummary(customers: Customer[]): CustomerSummary {
  let totalPurchases = 0;
  let totalRevenueMad = 0;
  for (const cust of customers) {
    const purchases = cust.purchases || [];
    totalPurchases += purchases.length;
    for (const p of purchases) {
      totalRevenueMad += Number(p.totalPrice) || 0;
    }
  }
  return {
    totalCustomers: customers.length,
    totalPurchases,
    totalRevenueMad,
  };
}

export async function localListCustomers(
  query: string,
  category?: string
): Promise<{ customers: Customer[]; summary: CustomerSummary }> {
  const db = await openDb();
  const all = await getAllFromStore<Customer>(db, STORE_CUSTOMERS);
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const q = query.trim().toLowerCase();
  const cat = (category || '').trim().toLowerCase();

  const filtered = all.filter((c) => {
    if (cat && cat !== 'all' && c.category !== cat) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.city.toLowerCase().includes(q) ||
      c.address.toLowerCase().includes(q) ||
      (c.facebookUrl || '').toLowerCase().includes(q) ||
      (c.instagramUrl || '').toLowerCase().includes(q) ||
      (c.websiteUrl || '').toLowerCase().includes(q) ||
      (c.purchases || []).some(
        (p) => p.productName.toLowerCase().includes(q) || p.productCode.toLowerCase().includes(q)
      )
    );
  });

  return {
    customers: filtered.map((c) => ({
      ...c,
      gallery: c.gallery || [],
      creditTransactions: c.creditTransactions || [],
    })),
    summary: computeCustomerSummary(all),
  };
}

export async function localCreateCustomer(payload: CustomerPayload): Promise<Customer> {
  const db = await openWritableDb();
  const all = await getAllFromStore<Customer>(db, STORE_CUSTOMERS);
  const now = new Date().toISOString();
  const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const creditLimitMad = Math.max(0, Math.round((Number(payload.creditLimitMad) || 0) * 100) / 100);
  const rawThreshold = Math.round(Number(payload.creditAlertThresholdPct) || 80);
  const creditAlertThresholdPct =
    Number.isFinite(rawThreshold) && rawThreshold >= 50 && rawThreshold <= 99 ? rawThreshold : 80;
  const customer: Customer = {
    id,
    code: computeNextCustomerCode(all),
    name: payload.name.trim(),
    phone: payload.phone.trim(),
    address: payload.address.trim(),
    city: payload.city.trim(),
    category: (payload.category || 'regular') as CustomerCategory,
    notes: payload.notes.trim(),
    facebookUrl: (payload.facebookUrl || '').trim(),
    instagramUrl: (payload.instagramUrl || '').trim(),
    websiteUrl: (payload.websiteUrl || '').trim(),
    creditEnabled: Boolean(payload.creditEnabled) || creditLimitMad > 0,
    creditLimitMad,
    creditAlertThresholdPct,
    creditConditions: (payload.creditConditions || '').trim(),
    collateralCheckNumber: (payload.collateralCheckNumber || '').trim(),
    collateralBankName: (payload.collateralBankName || '').trim(),
    collateralHolderName: (payload.collateralHolderName || '').trim(),
    collateralAmountMad: Math.max(0, Math.round((Number(payload.collateralAmountMad) || 0) * 100) / 100),
    collateralIssueDate: (payload.collateralIssueDate || '').trim(),
    collateralDueDate: (payload.collateralDueDate || '').trim(),
    collateralNotes: (payload.collateralNotes || '').trim(),
    createdAt: now,
    updatedAt: now,
    purchases: [],
    gallery: [],
    creditTransactions: [],
  };
  await putInStore(db, STORE_CUSTOMERS, customer);
  return customer;
}

export async function localUpdateCustomer(id: string, payload: CustomerPayload): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, id);
  if (!existing) throw new Error('Customer not found');
  const creditLimitMad =
    payload.creditLimitMad !== undefined
      ? Math.max(0, Math.round((Number(payload.creditLimitMad) || 0) * 100) / 100)
      : Number(existing.creditLimitMad) || 0;
  const rawThreshold =
    payload.creditAlertThresholdPct !== undefined
      ? Math.round(Number(payload.creditAlertThresholdPct) || 80)
      : Number(existing.creditAlertThresholdPct) || 80;
  const creditAlertThresholdPct =
    Number.isFinite(rawThreshold) && rawThreshold >= 50 && rawThreshold <= 99 ? rawThreshold : 80;
  const updated: Customer = {
    ...existing,
    name: payload.name.trim(),
    phone: payload.phone.trim(),
    address: payload.address.trim(),
    city: payload.city.trim(),
    category: (payload.category || 'regular') as CustomerCategory,
    notes: payload.notes.trim(),
    facebookUrl: (payload.facebookUrl || '').trim(),
    instagramUrl: (payload.instagramUrl || '').trim(),
    websiteUrl: (payload.websiteUrl || '').trim(),
    creditEnabled:
      payload.creditEnabled !== undefined
        ? Boolean(payload.creditEnabled) || creditLimitMad > 0
        : existing.creditEnabled || creditLimitMad > 0,
    creditLimitMad,
    creditAlertThresholdPct,
    creditConditions:
      payload.creditConditions !== undefined
        ? payload.creditConditions.trim()
        : existing.creditConditions || '',
    collateralCheckNumber:
      payload.collateralCheckNumber !== undefined
        ? payload.collateralCheckNumber.trim()
        : existing.collateralCheckNumber || '',
    collateralBankName:
      payload.collateralBankName !== undefined
        ? payload.collateralBankName.trim()
        : existing.collateralBankName || '',
    collateralHolderName:
      payload.collateralHolderName !== undefined
        ? payload.collateralHolderName.trim()
        : existing.collateralHolderName || '',
    collateralAmountMad:
      payload.collateralAmountMad !== undefined
        ? Math.max(0, Math.round((Number(payload.collateralAmountMad) || 0) * 100) / 100)
        : Number(existing.collateralAmountMad) || 0,
    collateralIssueDate:
      payload.collateralIssueDate !== undefined
        ? payload.collateralIssueDate.trim()
        : existing.collateralIssueDate || '',
    collateralDueDate:
      payload.collateralDueDate !== undefined
        ? payload.collateralDueDate.trim()
        : existing.collateralDueDate || '',
    collateralNotes:
      payload.collateralNotes !== undefined
        ? payload.collateralNotes.trim()
        : existing.collateralNotes || '',
    updatedAt: new Date().toISOString(),
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  return updated;
}

export async function localDeleteCustomer(id: string): Promise<void> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, id);
  if (existing) {
    for (const p of existing.purchases || []) {
      await deleteLocalLinkedPaymentInstruments(db, 'customer_purchase', p.id);
      await appendLocalTombstone(db, 'customer_purchases', p.id);
    }
    for (const tx of existing.creditTransactions || []) {
      await deleteLocalLinkedPaymentInstruments(db, 'customer_credit_tx', tx.id);
      await appendLocalTombstone(db, 'customer_credit_transactions', tx.id);
    }
  }
  await deleteFromStore(db, STORE_CUSTOMERS, id);
  await appendLocalTombstone(db, 'customers', id);
}

function sanitizeLocalInstrumentInputs(
  raw: PosSaleInstrumentInput[] | undefined
): PosSaleInstrumentInput[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<string>(['check', 'bill_of_exchange', 'card']);
  return raw
    .filter((i) => i && valid.has(i.instrumentType) && Number(i.amount) > 0)
    .map((i) => ({
      ...i,
      holderName: (i.holderName || '').trim(),
      customerPhone: (i.customerPhone || '').trim(),
      bankName: (i.bankName || '').trim(),
      instrumentNumber: (i.instrumentNumber || '').trim(),
      blNumber: (i.blNumber || '').trim(),
      receiptDate: (i.receiptDate || '').trim(),
      dueDate: (i.dueDate || '').trim(),
      notes: (i.notes || '').trim(),
      amount: Math.round((Number(i.amount) || 0) * 100) / 100,
    }));
}

async function deleteLocalLinkedPaymentInstruments(
  db: IDBDatabase,
  sourceType: PaymentInstrumentSourceType,
  sourceId: string
): Promise<void> {
  if (!sourceId) return;
  const all = await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS);
  for (const inst of all) {
    const matchesSource = inst.sourceType === sourceType && inst.sourceId === sourceId;
    const matchesLegacyInvoice = Boolean(inst.invoiceId && inst.invoiceId === sourceId);
    if (matchesSource || matchesLegacyInvoice) {
      await deleteFromStore(db, STORE_PAYMENT_INSTRUMENTS, inst.id);
      await appendLocalTombstone(db, 'paymentInstruments', inst.id);
    }
  }
}

async function syncLocalLinkedPaymentInstruments(
  db: IDBDatabase,
  params: {
    sourceType: PaymentInstrumentSourceType;
    sourceId: string;
    direction: PaymentInstrumentDirection;
    partyRole: PaymentInstrumentPartyRole;
    invoiceId?: string;
    invoiceNumber?: string;
    blNumber?: string;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    supplierId?: string;
    supplierName?: string;
    supplierPhone?: string;
    defaultDate: string;
    notes?: string;
    paymentMethod: string;
    paymentBreakdown?: PosPaymentSplit[];
    totalAmountMad: number;
    explicitInstruments?: PosSaleInstrumentInput[];
    includeCard?: boolean;
    now?: string;
  }
): Promise<void> {
  const now = params.now || new Date().toISOString();
  const trackedTypes = new Set<PaymentInstrumentType>(
    params.includeCard ? ['check', 'bill_of_exchange', 'card'] : ['check', 'bill_of_exchange']
  );

  const desired: PosSaleInstrumentInput[] = (params.explicitInstruments || []).filter(
    (inst) => trackedTypes.has(inst.instrumentType) && Number(inst.amount) > 0
  );

  if (params.paymentMethod === 'mixed' && Array.isArray(params.paymentBreakdown)) {
    for (const sp of params.paymentBreakdown) {
      if (trackedTypes.has(sp.method as PaymentInstrumentType) && Number(sp.amount) > 0) {
        if (!desired.some((d) => d.instrumentType === sp.method)) {
          desired.push({
            instrumentType: sp.method as PaymentInstrumentType,
            holderName:
              params.direction === 'outgoing'
                ? params.supplierName || 'Fournisseur'
                : params.customerName || 'Client',
            customerPhone:
              params.direction === 'outgoing' ? params.supplierPhone || '' : params.customerPhone || '',
            bankName: '',
            instrumentNumber: '',
            amount: Math.round(Number(sp.amount) * 100) / 100,
            blNumber: params.blNumber || params.invoiceNumber || '',
            receiptDate: params.defaultDate,
            dueDate: params.defaultDate,
            notes: params.notes || '',
          });
        }
      }
    }
  } else if (trackedTypes.has(params.paymentMethod as PaymentInstrumentType) && params.totalAmountMad > 0) {
    if (!desired.some((d) => d.instrumentType === params.paymentMethod)) {
      desired.push({
        instrumentType: params.paymentMethod as PaymentInstrumentType,
        holderName:
          params.direction === 'outgoing'
            ? params.supplierName || 'Fournisseur'
            : params.customerName || 'Client',
        customerPhone:
          params.direction === 'outgoing' ? params.supplierPhone || '' : params.customerPhone || '',
        bankName: '',
        instrumentNumber: '',
        amount: Math.round(params.totalAmountMad * 100) / 100,
        blNumber: params.blNumber || params.invoiceNumber || '',
        receiptDate: params.defaultDate,
        dueDate: params.defaultDate,
        notes: params.notes || '',
      });
    }
  }

  const allExisting = await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS);
  const linkedExisting = allExisting.filter(
    (r) =>
      (r.sourceType === params.sourceType && r.sourceId === params.sourceId) ||
      (Boolean(r.invoiceId) && r.invoiceId === params.sourceId)
  );
  const usedExistingIds = new Set<string>();
  const partyName =
    params.direction === 'outgoing'
      ? params.supplierName || 'Fournisseur'
      : params.customerName || 'Client';
  const partyPhone =
    params.direction === 'outgoing' ? params.supplierPhone || '' : params.customerPhone || '';

  for (const inst of desired) {
    const recDate = (inst.receiptDate || params.defaultDate || now.slice(0, 10)).trim();
    const dueDate = (inst.dueDate || recDate).trim();
    const holderName = (inst.holderName || partyName).trim();
    const phone = (inst.customerPhone || partyPhone).trim();
    const blNum = (inst.blNumber || params.blNumber || params.invoiceNumber || '').trim();
    const invNum = (params.invoiceNumber || blNum).trim();
    const invId = (params.invoiceId || params.sourceId).trim();
    const notesVal = (inst.notes || params.notes || '').trim();
    const amt = Math.round((Number(inst.amount) || 0) * 100) / 100;

    const match = linkedExisting.find(
      (r) => !usedExistingIds.has(r.id) && r.instrumentType === inst.instrumentType
    );

    if (match) {
      usedExistingIds.add(match.id);
      await putInStore(db, STORE_PAYMENT_INSTRUMENTS, {
        ...match,
        instrumentType: inst.instrumentType,
        direction: params.direction,
        partyRole: params.partyRole,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        invoiceId: invId,
        invoiceNumber: invNum,
        blNumber: blNum,
        customerId: params.customerId || '',
        customerName: params.direction === 'incoming' ? params.customerName || holderName : '',
        customerPhone: params.direction === 'incoming' ? phone : '',
        supplierId: params.supplierId || '',
        supplierName: params.direction === 'outgoing' ? params.supplierName || holderName : '',
        supplierPhone: params.direction === 'outgoing' ? phone : '',
        holderName,
        bankName: inst.bankName.trim(),
        instrumentNumber: inst.instrumentNumber.trim(),
        amount: amt,
        receiptDate: recDate,
        dueDate,
        notes: notesVal,
        updatedAt: now,
      });
    } else {
      const created: PaymentInstrument = {
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        instrumentType: inst.instrumentType,
        direction: params.direction,
        partyRole: params.partyRole,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        invoiceId: invId,
        invoiceNumber: invNum,
        blNumber: blNum,
        customerId: params.customerId || '',
        customerName: params.direction === 'incoming' ? params.customerName || holderName : '',
        customerPhone: params.direction === 'incoming' ? phone : '',
        supplierId: params.supplierId || '',
        supplierName: params.direction === 'outgoing' ? params.supplierName || holderName : '',
        supplierPhone: params.direction === 'outgoing' ? phone : '',
        holderName,
        bankName: inst.bankName.trim(),
        instrumentNumber: inst.instrumentNumber.trim(),
        amount: amt,
        receiptDate: recDate,
        dueDate,
        status: 'pending',
        notes: notesVal,
        createdAt: now,
        updatedAt: now,
        ...getLocalAuditStamp(),
      };
      await putInStore(db, STORE_PAYMENT_INSTRUMENTS, created);
    }
  }

  for (const old of linkedExisting) {
    if (!usedExistingIds.has(old.id)) {
      await deleteFromStore(db, STORE_PAYMENT_INSTRUMENTS, old.id);
      await appendLocalTombstone(db, 'paymentInstruments', old.id);
    }
  }
}

export async function localAddPurchase(
  customerId: string,
  payload: CustomerPurchasePayload
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const now = new Date().toISOString();
  const qty = Math.max(1, Math.floor(Number(payload.quantity) || 1));
  const unitPrice = Math.max(0, Number(payload.unitPrice) || 0);
  const totalPrice = Math.round(qty * unitPrice * 100) / 100;
  const paymentMethod = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const cleanBreakdown: PosPaymentSplit[] =
    paymentMethod === 'mixed' && Array.isArray(payload.paymentBreakdown)
      ? payload.paymentBreakdown
          .filter((b) => b && b.method && Number(b.amount) > 0)
          .map((b) => ({
            method: b.method,
            amount: Math.round(Number(b.amount) * 100) / 100,
          }))
      : [];
  const sanitizedCard = paymentMethod === 'card' ? sanitizeCardDetails(payload.cardDetails) : undefined;
  if (paymentMethod === 'card' && !isCardPaymentComplete(sanitizedCard)) {
    throw new Error('CARD_PAYMENT_REQUIRED');
  }
  const creditFromMixed =
    paymentMethod === 'mixed'
      ? Math.round(
          cleanBreakdown
            .filter((b) => b.method === 'credit')
            .reduce((s, b) => s + b.amount, 0) * 100
        ) / 100
      : 0;
  const creditAmount =
    paymentMethod === 'credit'
      ? totalPrice
      : paymentMethod === 'mixed'
        ? Math.min(totalPrice, Math.max(creditFromMixed, Math.max(0, Math.round((Number(payload.creditAmount) || 0) * 100) / 100)))
        : Math.min(totalPrice, Math.max(0, Math.round((Number(payload.creditAmount) || 0) * 100) / 100));
  const cleanInsts = sanitizeLocalInstrumentInputs(payload.paymentInstruments);
  const purchaseDate = payload.purchaseDate || now.slice(0, 10);
  const purchaseId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const purchase: CustomerPurchase = {
    id: purchaseId,
    customerId,
    productId: payload.productId || '',
    productCode: payload.productCode.trim(),
    productName: payload.productName.trim(),
    quantity: qty,
    unitPrice,
    totalPrice,
    creditAmount,
    purchaseDate,
    paymentMethod,
    ...(cleanBreakdown.length > 0 ? { paymentBreakdown: cleanBreakdown } : {}),
    ...(cleanInsts.length > 0 ? { paymentInstruments: cleanInsts } : {}),
    ...(sanitizedCard ? { cardDetails: sanitizedCard } : {}),
    notes: payload.notes.trim(),
    createdAt: now,
  };
  const updated: Customer = {
    ...existing,
    updatedAt: now,
    purchases: [purchase, ...(existing.purchases || [])],
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'customer_purchase',
    sourceId: purchaseId,
    direction: 'incoming',
    partyRole: 'client',
    invoiceNumber: payload.productCode.trim() || payload.productName.trim(),
    customerId: existing.id,
    customerName: existing.name,
    customerPhone: existing.phone || '',
    defaultDate: purchaseDate,
    notes: payload.notes.trim() || payload.productName.trim(),
    paymentMethod,
    paymentBreakdown: cleanBreakdown,
    totalAmountMad: totalPrice,
    explicitInstruments: cleanInsts,
    includeCard: false,
    now,
  });
  return updated;
}

export async function localUpdatePurchase(
  customerId: string,
  purchaseId: string,
  payload: CustomerPurchasePayload
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const now = new Date().toISOString();
  const qty = Math.max(1, Math.floor(Number(payload.quantity) || 1));
  const unitPrice = Math.max(0, Number(payload.unitPrice) || 0);
  const totalPrice = Math.round(qty * unitPrice * 100) / 100;
  const paymentMethod = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const cleanBreakdown: PosPaymentSplit[] =
    paymentMethod === 'mixed' && Array.isArray(payload.paymentBreakdown)
      ? payload.paymentBreakdown
          .filter((b) => b && b.method && Number(b.amount) > 0)
          .map((b) => ({
            method: b.method,
            amount: Math.round(Number(b.amount) * 100) / 100,
          }))
      : [];
  const existingPurchase = (existing.purchases || []).find((p) => p.id === purchaseId);
  const sanitizedCard =
    paymentMethod === 'card'
      ? sanitizeCardDetails(payload.cardDetails) || sanitizeCardDetails(existingPurchase?.cardDetails)
      : undefined;
  if (paymentMethod === 'card' && !isCardPaymentComplete(sanitizedCard)) {
    throw new Error('CARD_PAYMENT_REQUIRED');
  }
  const creditFromMixed =
    paymentMethod === 'mixed'
      ? Math.round(
          cleanBreakdown
            .filter((b) => b.method === 'credit')
            .reduce((s, b) => s + b.amount, 0) * 100
        ) / 100
      : 0;
  const creditAmount =
    paymentMethod === 'credit'
      ? totalPrice
      : paymentMethod === 'mixed'
        ? Math.min(totalPrice, Math.max(creditFromMixed, Math.max(0, Math.round((Number(payload.creditAmount) || 0) * 100) / 100)))
        : Math.min(totalPrice, Math.max(0, Math.round((Number(payload.creditAmount) || 0) * 100) / 100));
  const cleanInsts = sanitizeLocalInstrumentInputs(payload.paymentInstruments);
  const purchaseDate = payload.purchaseDate || existingPurchase?.purchaseDate || now.slice(0, 10);
  const purchases = (existing.purchases || []).map((p) =>
    p.id === purchaseId
      ? {
          ...p,
          productId: payload.productId || '',
          productCode: payload.productCode.trim(),
          productName: payload.productName.trim(),
          quantity: qty,
          unitPrice,
          totalPrice,
          creditAmount,
          purchaseDate,
          paymentMethod,
          ...(cleanBreakdown.length > 0 ? { paymentBreakdown: cleanBreakdown } : { paymentBreakdown: undefined }),
          ...(cleanInsts.length > 0 ? { paymentInstruments: cleanInsts } : { paymentInstruments: undefined }),
          cardDetails: sanitizedCard,
          notes: payload.notes.trim(),
        }
      : p
  );
  const updated: Customer = {
    ...existing,
    updatedAt: now,
    purchases,
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'customer_purchase',
    sourceId: purchaseId,
    direction: 'incoming',
    partyRole: 'client',
    invoiceNumber: payload.productCode.trim() || payload.productName.trim(),
    customerId: existing.id,
    customerName: existing.name,
    customerPhone: existing.phone || '',
    defaultDate: purchaseDate,
    notes: payload.notes.trim() || payload.productName.trim(),
    paymentMethod,
    paymentBreakdown: cleanBreakdown,
    totalAmountMad: totalPrice,
    explicitInstruments: cleanInsts,
    includeCard: false,
    now,
  });
  return updated;
}

export async function localDeletePurchase(
  customerId: string,
  purchaseId: string
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const updated: Customer = {
    ...existing,
    updatedAt: new Date().toISOString(),
    purchases: (existing.purchases || []).filter((p) => p.id !== purchaseId),
    gallery: existing.gallery || [],
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  await deleteLocalLinkedPaymentInstruments(db, 'customer_purchase', purchaseId);
  await appendLocalTombstone(db, 'customer_purchases', purchaseId);
  return updated;
}

export async function localAddCustomerCreditTransaction(
  customerId: string,
  payload: CustomerCreditTransactionPayload
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const now = new Date().toISOString();
  const amount = Math.round((Number(payload.amount) || 0) * 100) / 100;
  if (!(amount > 0)) throw new Error('Valid amount is required');
  const txId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const txDate = (payload.txDate || '').trim() || now.slice(0, 10);
  const paymentMethod = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const cleanInsts = sanitizeLocalInstrumentInputs(payload.paymentInstruments);
  const refStr = (payload.reference || '').trim();
  const notesStr = (payload.notes || '').trim();
  const tx: CustomerCreditTransaction = {
    id: txId,
    customerId,
    txType: payload.txType === 'repayment' ? 'repayment' : 'loan',
    amount,
    txDate,
    paymentMethod,
    ...(cleanInsts.length > 0 ? { paymentInstruments: cleanInsts } : {}),
    reference: refStr,
    notes: notesStr,
    createdAt: now,
  };
  const updated: Customer = {
    ...existing,
    updatedAt: now,
    creditTransactions: [tx, ...(existing.creditTransactions || [])],
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'customer_credit_tx',
    sourceId: txId,
    direction: 'incoming',
    partyRole: 'client',
    invoiceNumber: refStr || `${tx.txType === 'repayment' ? 'Remboursement' : 'Crédit'} ${existing.code}`,
    blNumber: refStr,
    customerId: existing.id,
    customerName: existing.name,
    customerPhone: existing.phone || '',
    defaultDate: txDate,
    notes: notesStr || refStr,
    paymentMethod,
    totalAmountMad: amount,
    explicitInstruments: cleanInsts,
    includeCard: false,
    now,
  });
  return updated;
}

export async function localDeleteCustomerCreditTransaction(
  customerId: string,
  txId: string
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const updated: Customer = {
    ...existing,
    updatedAt: new Date().toISOString(),
    creditTransactions: (existing.creditTransactions || []).filter((tx) => tx.id !== txId),
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  await deleteLocalLinkedPaymentInstruments(db, 'customer_credit_tx', txId);
  await appendLocalTombstone(db, 'customer_credit_transactions', txId);
  return updated;
}

export async function localAddCustomerGalleryImages(
  customerId: string,
  items: CustomerGalleryPayload[]
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const now = new Date().toISOString();
  const newImages: CustomerGalleryImage[] = items
    .filter((item) =>
      Boolean(
        item.imageData &&
          (item.imageData.startsWith('data:image/') || item.imageData.startsWith('data:video/'))
      )
    )
    .map((item) => ({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      customerId,
      title: (item.title || '').trim(),
      source: (item.source || 'upload') as CustomerImageSource,
      sourceUrl: (item.sourceUrl || '').trim(),
      imageData: String(item.imageData),
      createdAt: now,
    }));

  const updated: Customer = {
    ...existing,
    updatedAt: now,
    gallery: [...newImages, ...(existing.gallery || [])],
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  return updated;
}

export async function localDeleteCustomerGalleryImage(
  customerId: string,
  imageId: string
): Promise<Customer> {
  const db = await openWritableDb();
  const existing = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
  if (!existing) throw new Error('Customer not found');
  const updated: Customer = {
    ...existing,
    updatedAt: new Date().toISOString(),
    gallery: (existing.gallery || []).filter((img) => img.id !== imageId),
  };
  await putInStore(db, STORE_CUSTOMERS, updated);
  await appendLocalTombstone(db, 'customer_gallery', imageId);
  return updated;
}

function resolveQrTokenFromInput(rawInput: string): string {
  let token = (rawInput || '').trim();
  if (!token) return '';
  try {
    if (/^https?:\/\//i.test(token)) {
      const parsed = new URL(token);
      let qrParam =
        parsed.searchParams.get('qr') ||
        parsed.searchParams.get('code') ||
        parsed.searchParams.get('product');
      if (!qrParam && parsed.hash) {
        const qIdx = parsed.hash.indexOf('?');
        if (qIdx >= 0) {
          const hp = new URLSearchParams(parsed.hash.slice(qIdx));
          qrParam = hp.get('qr') || hp.get('code') || hp.get('product');
        }
      }
      if (qrParam) token = qrParam.trim();
    } else if (token.includes('?qr=')) {
      const idx = token.indexOf('?qr=');
      const qEnd = token.indexOf('#', idx);
      const queryPart = qEnd >= 0 ? token.slice(idx, qEnd) : token.slice(idx);
      const params = new URLSearchParams(queryPart);
      const qrParam = params.get('qr');
      if (qrParam) token = qrParam.trim();
    }
  } catch {
    // ignore URL parse error
  }
  if (token.toUpperCase().startsWith('GA-QR:')) {
    token = token.slice(6).trim();
  }
  return token.replace(/\/+$/, '');
}

async function buildLocalDigitalFile(
  db: IDBDatabase,
  rawProduct: Product,
  clientOnly = false
): Promise<ProductDigitalFile> {
  const product = normalizeProductRecord(rawProduct);
  if (clientOnly) {
    return {
      product: {
        ...product,
        referencePrice: 0,
        expenses: 0,
        supplier: '',
        supplierId: '',
        warehouseId: '',
        warehouseName: '',
        branchId: '',
        branchName: '',
        createdByUserId: '',
        createdByUserName: '',
      },
      invoices: [],
      shipments: [],
      history: [],
      salesStats: {
        totalUnitsSold: 0,
        totalRevenueMad: 0,
        totalInvoices: 0,
        lastSaleDate: '',
      },
    };
  }
  const allInvoices = await getAllFromStore<PosInvoice>(db, STORE_INVOICES);
  const invoices = allInvoices
    .filter(
      (inv) =>
        inv.productId === product.id ||
        (Array.isArray(inv.items) && inv.items.some((item) => item.productId === product.id))
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const invoiceIds = new Set(invoices.map((inv) => inv.id));
  const allShipments = await getAllFromStore<ShippingSlip>(db, STORE_SHIPMENTS);
  const normalizedCode = (product.code || '').trim().toLowerCase();
  const shipments = allShipments
    .filter(
      (sh) =>
        sh.productId === product.id ||
        (normalizedCode && (sh.productCode || '').trim().toLowerCase() === normalizedCode) ||
        (sh.invoiceId && invoiceIds.has(sh.invoiceId))
    )
    .sort((a, b) => (b.shipDate || b.createdAt).localeCompare(a.shipDate || a.createdAt));

  const allHistory = await getAllFromStore<ProductHistoryEvent>(db, STORE_HISTORY);
  let history = allHistory
    .filter((ev) => ev.productId === product.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (history.length === 0) {
    const fallbackEv: ProductHistoryEvent = {
      id: `${product.id}-init`,
      productId: product.id,
      eventType: 'created',
      summary: `${product.code}`,
      details: product.supplier || '',
      quantityDelta: product.quantity,
      quantityAfter: product.quantity,
      createdAt: product.createdAt,
    };
    history = [fallbackEv];
  }

  let totalUnitsSold = 0;
  let totalRevenueMad = 0;
  for (const inv of invoices) {
    const matched = (inv.items || []).filter((item) => item.productId === product.id);
    if (matched.length > 0) {
      for (const item of matched) {
        totalUnitsSold += Number(item.quantity) || 0;
        totalRevenueMad += Number(item.totalPrice) || 0;
      }
    } else if (inv.productId === product.id) {
      totalUnitsSold += Number(inv.quantity) || 0;
      totalRevenueMad += Number(inv.totalPrice) || 0;
    }
  }

  return {
    product,
    invoices,
    shipments,
    history,
    salesStats: {
      totalUnitsSold,
      totalRevenueMad,
      totalInvoices: invoices.length,
      lastSaleDate: invoices[0]?.saleDate || '',
    },
  };
}

export async function localGetProductDigitalFileByQr(
  qrInput: string,
  logScan = false,
  clientOnly = false
): Promise<ProductDigitalFile> {
  const db = await openDb();
  await ensureSeeded(db);
  const token = resolveQrTokenFromInput(qrInput);
  const stripped = token.toUpperCase().startsWith('GA-QR-') ? token.slice(6).trim() : token;
  const all = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const found = all.find(
    (p) =>
      p.id === token ||
      (p.qrToken || '').toLowerCase() === token.toLowerCase() ||
      p.code.toLowerCase() === stripped.toLowerCase() ||
      p.photos.some((ph) => ph.photoCode.toLowerCase() === stripped.toLowerCase())
  );
  if (!found) throw new Error('Product not found for QR code');
  if (logScan && !clientOnly) {
    await appendHistoryEvent(db, {
      productId: found.id,
      eventType: 'qr_scanned' as ProductHistoryEventType,
      summary: `QR (${found.code})`,
      details: '',
      quantityDelta: 0,
      quantityAfter: found.quantity,
      createdAt: new Date().toISOString(),
    });
  }
  return buildLocalDigitalFile(db, found, clientOnly);
}

export async function localGetProductDigitalFile(
  productId: string,
  logScan = false,
  clientOnly = false
): Promise<ProductDigitalFile> {
  const db = await openDb();
  await ensureSeeded(db);
  const found = await getFromStore<Product>(db, STORE_PRODUCTS, productId);
  if (!found) throw new Error('Product not found');
  if (logScan && !clientOnly) {
    await appendHistoryEvent(db, {
      productId: found.id,
      eventType: 'qr_scanned' as ProductHistoryEventType,
      summary: `QR (${found.code})`,
      details: '',
      quantityDelta: 0,
      quantityAfter: found.quantity,
      createdAt: new Date().toISOString(),
    });
  }
  return buildLocalDigitalFile(db, found, clientOnly);
}

function formatLocalBlNumber(seq: number, dateStr?: string): string {
  return `BL${getYYMM(dateStr)}${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`;
}

function parseLocalBlSeq(raw: string | number | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string') {
    return extractSeqFromMonthlyNumber(raw, 'BL');
  }
  return null;
}

async function getLocalNextBlSeq(
  db: IDBDatabase,
  existingInvoices?: PosInvoice[],
  dateStr?: string
): Promise<number> {
  const row = await getFromStore<{ key: string; value: number }>(db, STORE_SETTINGS, 'next_bl_seq');
  if (row && Number.isFinite(Number(row.value)) && Number(row.value) >= 1) {
    return Math.floor(Number(row.value));
  }
  const yymm = getYYMM(dateStr);
  const all = existingInvoices || (await getAllFromStore<PosInvoice>(db, STORE_INVOICES));
  let maxNum = 0;
  for (const inv of all) {
    for (const candidate of [inv.invoiceNumber, inv.blNumber]) {
      if (!candidate) continue;
      if (candidate.startsWith(`BL${yymm}`)) {
        const n = extractSeqFromMonthlyNumber(candidate, 'BL');
        if (n && n > maxNum) maxNum = n;
      } else if (candidate.startsWith('BL-')) {
        const n = Number.parseInt(candidate.slice(3), 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
  }
  return maxNum + 1;
}

export async function localSetNextBlSequence(
  nextSeqOrLabel: number | string
): Promise<{ nextBlSeq: number; blNumber: string }> {
  const db = await openWritableDb();
  const parsed = parseLocalBlSeq(nextSeqOrLabel) || 1;
  const nextBlSeq = Math.max(1, parsed);
  await putInStore(db, STORE_SETTINGS, { key: 'next_bl_seq', value: nextBlSeq });
  return { nextBlSeq, blNumber: formatLocalBlNumber(nextBlSeq) };
}

export async function localListPosSales(): Promise<{
  invoices: PosInvoice[];
  summary: PosSummary;
}> {
  const db = await openDb();
  await ensureSeeded(db);
  const invoices = (await getAllFromStore<PosInvoice>(db, STORE_INVOICES)).map((inv) => {
    const docType = inv.documentType === 'bl' ? 'bl' : 'facture';
    return {
      ...inv,
      documentType: docType as 'bl' | 'facture',
      blNumber: inv.blNumber || (docType === 'bl' ? inv.invoiceNumber : ''),
      paymentBreakdown: Array.isArray(inv.paymentBreakdown) ? inv.paymentBreakdown : [],
      printCount: Number(inv.printCount) || 0,
      items:
        Array.isArray(inv.items) && inv.items.length > 0
          ? inv.items
          : [
              {
                productId: inv.productId,
                productCode: inv.productCode,
                productName: inv.productName,
                category: inv.category || '',
                warehouseId: inv.warehouseId || '',
                warehouseName: inv.warehouseName || '',
                quantity: Number(inv.quantity) || 1,
                unitPrice: Number(inv.unitPrice) || 0,
                discountPercent: 0,
                totalPrice: Number(inv.totalPrice) || 0,
                purchasePrice: Number(inv.purchasePrice) || 0,
              },
            ],
    };
  });
  invoices.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const totalRevenueMad = invoices.reduce((s, inv) => s + (Number(inv.totalPrice) || 0), 0);
  const totalCostMad = invoices.reduce((s, inv) => {
    if (Array.isArray(inv.items) && inv.items.length > 0) {
      return (
        s +
        inv.items.reduce(
          (sum, item) => sum + (Number(item.purchasePrice) || 0) * (Number(item.quantity) || 1),
          0
        )
      );
    }
    return s + (Number(inv.purchasePrice) || 0) * (Number(inv.quantity) || 1);
  }, 0);
  const totalUnitsSold = invoices.reduce((s, inv) => s + (Number(inv.quantity) || 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  const totalFormalInvoices = invoices.filter((inv) => inv.documentType === 'facture').length;
  const totalBlCount = invoices.filter((inv) => inv.documentType === 'bl').length;
  const todayBlCount = invoices.filter(
    (inv) =>
      (inv.saleDate || '').slice(0, 10) === today &&
      (inv.documentType === 'bl' || Boolean(inv.blNumber))
  ).length;
  const nextBlSeq = await getLocalNextBlSeq(db, invoices);
  return {
    invoices,
    summary: {
      totalInvoices: invoices.length,
      totalFormalInvoices,
      totalBlCount,
      todayBlCount,
      totalUnitsSold,
      totalRevenueMad,
      totalProfitMad: totalRevenueMad - totalCostMad,
      nextBlSeq,
    },
  };
}

export async function localCreatePosSale(payload: PosSalePayload): Promise<{
  invoice: PosInvoice;
  digitalFile: ProductDigitalFile;
  summary: InventorySummary;
  nextBlSeq: number;
}> {
  const db = await openDb();
  await ensureSeeded(db);
  const allProducts = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const rawLineItems =
    Array.isArray(payload.items) && payload.items.length > 0
      ? payload.items
      : payload.productId
        ? [{ productId: payload.productId, quantity: payload.quantity ?? 1, unitPrice: payload.unitPrice, discountPercent: 0 }]
        : [];
  if (rawLineItems.length === 0) throw new Error('At least one product is required');

  const resolved: Array<{
    product: Product;
    quantity: number;
    unitPrice: number;
    discountPercent: number;
    totalPrice: number;
    purchasePrice: number;
  }> = [];

  const neededByProduct = new Map<string, number>();
  for (const item of rawLineItems) {
    const prod = allProducts.find((p) => p.id === item.productId);
    if (!prod) throw new Error('Product not found');
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const totalNeeded = (neededByProduct.get(prod.id) || 0) + qty;
    if (prod.quantity < totalNeeded) throw new Error('OUT_OF_STOCK');
    neededByProduct.set(prod.id, totalNeeded);
    const unitPrice =
      typeof item.unitPrice === 'number' && Number.isFinite(item.unitPrice)
        ? Math.max(0, item.unitPrice)
        : prod.sellingPrice;
    const discountPercent =
      typeof item.discountPercent === 'number' && Number.isFinite(item.discountPercent)
        ? Math.max(0, Math.min(100, item.discountPercent))
        : 0;
    resolved.push({
      product: prod,
      quantity: qty,
      unitPrice,
      discountPercent,
      totalPrice: Math.round(qty * unitPrice * (1 - discountPercent / 100) * 100) / 100,
      purchasePrice: (Number(prod.referencePrice) || 0) + (Number(prod.expenses) || 0),
    });
  }

  const allInvoices = await getAllFromStore<PosInvoice>(db, STORE_INVOICES);
  const documentType: 'bl' | 'facture' = payload.documentType === 'facture' ? 'facture' : 'bl';
  const saleDateStr = (payload.saleDate || new Date().toISOString().slice(0, 10)).trim();
  let invoiceNumber = '';
  let blNumber = '';
  let nextBlSeq = await getLocalNextBlSeq(db, allInvoices, saleDateStr);

  if (documentType === 'bl') {
    let seqCandidate = parseLocalBlSeq(payload.blNumber) ?? nextBlSeq;
    while (
      allInvoices.some(
        (inv) =>
          inv.invoiceNumber === formatLocalBlNumber(seqCandidate, saleDateStr) ||
          inv.blNumber === formatLocalBlNumber(seqCandidate, saleDateStr)
      )
    ) {
      seqCandidate += 1;
    }
    blNumber = formatLocalBlNumber(seqCandidate, saleDateStr);
    invoiceNumber = blNumber;
    nextBlSeq = seqCandidate + 1;
    await putInStore(db, STORE_SETTINGS, { key: 'next_bl_seq', value: nextBlSeq });
  } else {
    invoiceNumber = generateMonthlyDocNumber(
      'FAC',
      allInvoices.map((i) => i.invoiceNumber),
      saleDateStr
    );
    blNumber = payload.blNumber || '';
  }

  const now = new Date().toISOString();

  let customerName = (payload.customerName || '').trim();
  let customerAddress = (payload.customerAddress || '').trim();
  let customerPhone = (payload.customerPhone || '').trim();
  const customerId = (payload.customerId || '').trim();
  const customerRecord = customerId ? await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId) : undefined;
  if (customerRecord) {
    if (!customerName) customerName = customerRecord.name;
    if (!customerPhone) customerPhone = customerRecord.phone;
    if (!customerAddress) {
      customerAddress = [customerRecord.address, customerRecord.city].filter(Boolean).join(', ');
    }
  }

  const updatedProductsMap = new Map<string, Product>();
  const newCustomerPurchases: CustomerPurchase[] = [];
  const payMethodForPurchases = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const topCardDetails = sanitizeCardDetails(payload.cardDetails);
  const rawBreakdownForLocal = Array.isArray(payload.paymentBreakdown)
    ? payload.paymentBreakdown
        .filter((b) => Number(b.amount) > 0)
        .map((b) => ({
          ...b,
          ...(b.method === 'card'
            ? { cardDetails: sanitizeCardDetails(b.cardDetails) || topCardDetails }
            : {}),
        }))
    : [];
  const primaryCardDetails =
    topCardDetails || rawBreakdownForLocal.find((b) => b.method === 'card' && b.cardDetails)?.cardDetails;

  if (payMethodForPurchases === 'card' && !isCardPaymentComplete(primaryCardDetails)) {
    throw new Error('CARD_PAYMENT_REQUIRED');
  }
  if (payMethodForPurchases === 'mixed') {
    const cardSplits = rawBreakdownForLocal.filter((b) => b.method === 'card' && b.amount > 0);
    for (const cs of cardSplits) {
      if (!isCardPaymentComplete(cs.cardDetails || primaryCardDetails)) {
        throw new Error('CARD_PAYMENT_REQUIRED');
      }
    }
  }

  const cleanBreakdownForCredit = rawBreakdownForLocal;
  const totalSaleMad = Math.round(resolved.reduce((s, r) => s + r.totalPrice, 0) * 100) / 100;
  const creditSplitMad =
    payMethodForPurchases === 'credit'
      ? totalSaleMad
      : payMethodForPurchases === 'mixed'
        ? Math.round(
            cleanBreakdownForCredit
              .filter((b) => b.method === 'credit')
              .reduce((s, b) => s + (Number(b.amount) || 0), 0) * 100
          ) / 100
        : 0;
  let allocatedCreditSoFar = 0;

  for (let entryIdx = 0; entryIdx < resolved.length; entryIdx++) {
    const entry = resolved[entryIdx];
    const baseProd = updatedProductsMap.get(entry.product.id) || entry.product;
    const nextQty = Math.max(0, baseProd.quantity - entry.quantity);
    const updatedProduct: Product = {
      ...baseProd,
      quantity: nextQty,
      updatedAt: now,
    };
    updatedProductsMap.set(entry.product.id, updatedProduct);

    let itemCreditMad = 0;
    if (creditSplitMad > 0 && totalSaleMad > 0) {
      if (entryIdx === resolved.length - 1) {
        itemCreditMad = Math.max(
          0,
          Math.round((creditSplitMad - allocatedCreditSoFar) * 100) / 100
        );
      } else {
        itemCreditMad =
          Math.round(((entry.totalPrice / totalSaleMad) * creditSplitMad) * 100) / 100;
        allocatedCreditSoFar = Math.round((allocatedCreditSoFar + itemCreditMad) * 100) / 100;
      }
    }

    if (customerRecord) {
      newCustomerPurchases.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        customerId,
        productId: entry.product.id,
        productCode: entry.product.code,
        productName: entry.product.name,
        quantity: entry.quantity,
        unitPrice: entry.unitPrice,
        totalPrice: entry.totalPrice,
        creditAmount: itemCreditMad,
        purchaseDate: payload.saleDate || now.slice(0, 10),
        paymentMethod: payMethodForPurchases,
        ...(primaryCardDetails ? { cardDetails: primaryCardDetails } : {}),
        notes: payload.notes ? `${invoiceNumber} · ${payload.notes}` : invoiceNumber,
        createdAt: now,
      });
    }

    await appendHistoryEvent(db, {
      productId: entry.product.id,
      eventType: 'sold',
      summary: `${invoiceNumber} (-${entry.quantity})`,
      details: customerName ? `${customerName} · ${entry.totalPrice} MAD` : `${entry.totalPrice} MAD`,
      quantityDelta: -entry.quantity,
      quantityAfter: nextQty,
      createdAt: now,
    });
    await appendHistoryEvent(db, {
      productId: entry.product.id,
      eventType: 'invoice_created',
      summary: `${invoiceNumber}`,
      details: `${entry.totalPrice} MAD`,
      quantityDelta: 0,
      quantityAfter: nextQty,
      createdAt: now,
    });
  }

  for (const updatedProd of updatedProductsMap.values()) {
    await putInStore(db, STORE_PRODUCTS, updatedProd);
  }

  if (customerRecord && newCustomerPurchases.length > 0) {
    await putInStore<Customer>(db, STORE_CUSTOMERS, {
      ...customerRecord,
      updatedAt: now,
      purchases: [...newCustomerPurchases, ...(customerRecord.purchases || [])],
    });
  }

  const invoiceItems: PosInvoiceItem[] = resolved.map((entry) => ({
    productId: entry.product.id,
    productCode: entry.product.code,
    productName: entry.product.name,
    category: entry.product.category || '',
    color: entry.product.color || '',
    warehouseId: entry.product.warehouseId || '',
    warehouseName: entry.product.warehouseName || '',
    supplier: entry.product.supplier || '',
    quantity: entry.quantity,
    unitPrice: entry.unitPrice,
    discountPercent: entry.discountPercent,
    totalPrice: entry.totalPrice,
    purchasePrice: entry.purchasePrice,
  }));

  const primaryProduct = resolved[0].product;
  const totalQuantity = invoiceItems.reduce((s, i) => s + i.quantity, 0);
  const grandTotalPrice = Math.round(invoiceItems.reduce((s, i) => s + i.totalPrice, 0) * 100) / 100;
  const avgUnitPrice = totalQuantity > 0 ? Math.round((grandTotalPrice / totalQuantity) * 100) / 100 : 0;
  const totalPurchaseCost = invoiceItems.reduce((s, i) => s + i.purchasePrice * i.quantity, 0);
  const avgPurchaseCost = totalQuantity > 0 ? Math.round((totalPurchaseCost / totalQuantity) * 100) / 100 : 0;
  const payMethod = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const cleanBreakdown: PosPaymentSplit[] =
    rawBreakdownForLocal.length > 0
      ? rawBreakdownForLocal
      : [{
          method: payMethod === 'mixed' ? 'cash' : payMethod,
          amount: grandTotalPrice,
          ...(payMethod === 'card' && primaryCardDetails ? { cardDetails: primaryCardDetails } : {}),
        }];

  const invoice: PosInvoice = {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    invoiceNumber,
    documentType,
    blNumber,
    productId: primaryProduct.id,
    productCode:
      invoiceItems.length === 1 ? primaryProduct.code : invoiceItems.map((i) => i.productCode).join(', '),
    productName:
      invoiceItems.length === 1
        ? primaryProduct.name
        : `${primaryProduct.name} (+${invoiceItems.length - 1})`,
    category: primaryProduct.category || '',
    warehouseId: primaryProduct.warehouseId || '',
    warehouseName: primaryProduct.warehouseName || '',
    items: invoiceItems,
    customerId,
    customerName,
    customerAddress,
    customerPhone,
    quantity: totalQuantity,
    unitPrice: avgUnitPrice,
    totalPrice: grandTotalPrice,
    purchasePrice: avgPurchaseCost,
    paymentMethod: payMethod,
    paymentBreakdown: cleanBreakdown,
    paymentDetails: payload.paymentDetails,
    paymentDetailsList: Array.isArray(payload.paymentDetailsList) ? payload.paymentDetailsList : [],
    ...(primaryCardDetails ? { cardDetails: primaryCardDetails } : {}),
    saleDate: payload.saleDate || now.slice(0, 10),
    notes: (payload.notes || '').trim(),
    printCount: 0,
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_INVOICES, invoice);

  const explicitInstruments = sanitizeLocalInstrumentInputs(payload.paymentInstruments);
  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'pos_invoice',
    sourceId: invoice.id,
    direction: 'incoming',
    partyRole: 'client',
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    blNumber: blNumber || invoiceNumber,
    customerId,
    customerName: customerName || 'Client de passage',
    customerPhone,
    defaultDate: invoice.saleDate,
    notes: invoice.notes,
    paymentMethod: payMethod,
    paymentBreakdown: cleanBreakdown,
    totalAmountMad: grandTotalPrice,
    explicitInstruments,
    includeCard: true,
    now,
  });

  const nextProducts = allProducts.map((p) => updatedProductsMap.get(p.id) || p);
  const primaryUpdated = updatedProductsMap.get(primaryProduct.id) || primaryProduct;
  return {
    invoice,
    digitalFile: await buildLocalDigitalFile(db, primaryUpdated),
    summary: computeSummary(nextProducts),
    nextBlSeq,
  };
}

export async function localConvertBlToInvoice(invoiceId: string): Promise<PosInvoice> {
  const db = await openWritableDb();
  const inv = await getFromStore<PosInvoice>(db, STORE_INVOICES, invoiceId);
  if (!inv) throw new Error('BL not found');
  if (inv.documentType === 'facture') {
    return inv;
  }
  const allInvoices = await getAllFromStore<PosInvoice>(db, STORE_INVOICES);
  const formalNumber = generateMonthlyDocNumber(
    'FAC',
    allInvoices.map((r) => r.invoiceNumber),
    inv.saleDate
  );
  const updated: PosInvoice = {
    ...inv,
    invoiceNumber: formalNumber,
    documentType: 'facture',
    blNumber: inv.blNumber || inv.invoiceNumber,
  };
  await putInStore(db, STORE_INVOICES, updated);
  const allInst = await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS);
  const now = new Date().toISOString();
  for (const inst of allInst) {
    if (inst.invoiceId === invoiceId) {
      await putInStore(db, STORE_PAYMENT_INSTRUMENTS, {
        ...inst,
        invoiceNumber: formalNumber,
        blNumber: updated.blNumber || inst.blNumber,
        updatedAt: now,
      });
    }
  }
  return updated;
}

export async function localMarkInvoicePrinted(invoiceId: string): Promise<PosInvoice> {
  const db = await openDb();
  const inv = await getFromStore<PosInvoice>(db, STORE_INVOICES, invoiceId);
  if (!inv) throw new Error('Invoice not found');
  const updated: PosInvoice = {
    ...inv,
    printCount: (Number(inv.printCount) || 0) + 1,
  };
  await putInStore(db, STORE_INVOICES, updated);
  return updated;
}

export async function localDeletePosSale(invoiceId: string): Promise<void> {
  const db = await openWritableDb();
  const inv = await getFromStore<PosInvoice>(db, STORE_INVOICES, invoiceId);
  if (!inv) return;
  await deleteFromStore(db, STORE_INVOICES, invoiceId);
  await appendLocalTombstone(db, 'salesInvoices', invoiceId);
  const items: PosInvoiceItem[] =
    Array.isArray(inv.items) && inv.items.length > 0
      ? inv.items
      : [
          {
            productId: inv.productId,
            productCode: inv.productCode,
            productName: inv.productName,
            quantity: Number(inv.quantity) || 1,
            unitPrice: Number(inv.unitPrice) || 0,
            totalPrice: Number(inv.totalPrice) || 0,
            purchasePrice: Number(inv.purchasePrice) || 0,
          },
        ];

  const now = new Date().toISOString();
  for (const item of items) {
    const product = await getFromStore<Product>(db, STORE_PRODUCTS, item.productId);
    if (product) {
      const qtyToRestore = Number(item.quantity) || 1;
      const restoredQty = (Number(product.quantity) || 0) + qtyToRestore;
      await putInStore(db, STORE_PRODUCTS, {
        ...product,
        quantity: restoredQty,
        updatedAt: now,
      });
      await appendHistoryEvent(db, {
        productId: product.id,
        eventType: 'restocked',
        summary: `${inv.invoiceNumber} (+${qtyToRestore})`,
        details: `+${qtyToRestore}`,
        quantityDelta: qtyToRestore,
        quantityAfter: restoredQty,
        createdAt: now,
      });
    }
  }
  await deleteLocalLinkedPaymentInstruments(db, 'pos_invoice', invoiceId);
}

export async function localListPaymentInstruments(): Promise<{
  instruments: PaymentInstrument[];
  summary: PaymentPortfolioSummary;
}> {
  const db = await openDb();
  await ensureSeeded(db);
  const rawInstruments = await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS);
  const instruments = rawInstruments.map(normalizePaymentInstrument);
  instruments.sort(
    (a, b) =>
      (a.dueDate || '').localeCompare(b.dueDate || '') ||
      (b.receiptDate || '').localeCompare(a.receiptDate || '')
  );
  return { instruments, summary: computeSharedPortfolioSummary(instruments) };
}

export async function localCreatePaymentInstrument(
  payload: PaymentInstrumentPayload
): Promise<{ instrument: PaymentInstrument; summary: PaymentPortfolioSummary }> {
  const db = await openWritableDb();
  const now = new Date().toISOString();
  const recDate = (payload.receiptDate || '').trim() || now.slice(0, 10);
  const dueDate = (payload.dueDate || '').trim() || recDate;
  const direction = inferInstrumentDirection({
    direction: payload.direction,
    partyRole: payload.partyRole,
    sourceType: payload.sourceType,
    supplierId: payload.supplierId,
    supplierName: payload.supplierName,
    notes: payload.notes,
  });
  const partyRole = inferInstrumentPartyRole(direction, payload.partyRole);
  const instrument: PaymentInstrument = normalizePaymentInstrument({
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    instrumentType: payload.instrumentType,
    direction,
    partyRole,
    sourceType: payload.sourceType || 'manual',
    sourceId: (payload.sourceId || '').trim(),
    invoiceId: (payload.invoiceId || '').trim(),
    invoiceNumber: (payload.invoiceNumber || '').trim(),
    blNumber: (payload.blNumber || '').trim(),
    customerId: (payload.customerId || '').trim(),
    customerName:
      direction === 'incoming'
        ? (payload.customerName || payload.holderName || '').trim()
        : (payload.customerName || '').trim(),
    customerPhone: (payload.customerPhone || (direction === 'outgoing' ? payload.supplierPhone : '') || '').trim(),
    supplierId: (payload.supplierId || '').trim(),
    supplierName:
      direction === 'outgoing'
        ? (payload.supplierName || payload.holderName || '').trim()
        : (payload.supplierName || '').trim(),
    supplierPhone: (payload.supplierPhone || (direction === 'outgoing' ? payload.customerPhone : '') || '').trim(),
    holderName: (payload.holderName || '').trim(),
    bankName: (payload.bankName || '').trim(),
    instrumentNumber: (payload.instrumentNumber || '').trim(),
    amount: Math.round((Number(payload.amount) || 0) * 100) / 100,
    receiptDate: recDate,
    dueDate,
    status: (payload.status || 'pending') as PaymentInstrumentStatus,
    notes: (payload.notes || '').trim(),
    createdAt: now,
    updatedAt: now,
    ...getLocalAuditStamp(),
  });
  await putInStore(db, STORE_PAYMENT_INSTRUMENTS, instrument);
  const all = (await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS)).map(
    normalizePaymentInstrument
  );
  return { instrument, summary: computeSharedPortfolioSummary(all) };
}

export async function localUpdatePaymentInstrument(
  id: string,
  payload: Partial<PaymentInstrumentPayload>
): Promise<{ instrument: PaymentInstrument; summary: PaymentPortfolioSummary }> {
  const db = await openWritableDb();
  const existing = await getFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS, id);
  if (!existing) throw new Error('Payment instrument not found');
  const nextSupplierId = payload.supplierId !== undefined ? payload.supplierId.trim() : existing.supplierId || '';
  const nextSupplierName = payload.supplierName !== undefined ? payload.supplierName.trim() : existing.supplierName || '';
  const nextSupplierPhone = payload.supplierPhone !== undefined ? payload.supplierPhone.trim() : existing.supplierPhone || '';
  const nextNotes = payload.notes !== undefined ? payload.notes.trim() : existing.notes;
  const direction = inferInstrumentDirection({
    direction: payload.direction ?? existing.direction,
    partyRole: payload.partyRole ?? existing.partyRole,
    sourceType: payload.sourceType ?? existing.sourceType,
    supplierId: nextSupplierId,
    supplierName: nextSupplierName,
    notes: nextNotes,
  });
  const partyRole = inferInstrumentPartyRole(direction, payload.partyRole ?? existing.partyRole);
  const updated: PaymentInstrument = normalizePaymentInstrument({
    ...existing,
    instrumentType: payload.instrumentType ?? existing.instrumentType,
    direction,
    partyRole,
    blNumber: payload.blNumber !== undefined ? payload.blNumber.trim() : existing.blNumber,
    customerId: payload.customerId !== undefined ? payload.customerId.trim() : existing.customerId,
    customerName: payload.customerName !== undefined ? payload.customerName.trim() : existing.customerName,
    customerPhone: payload.customerPhone !== undefined ? payload.customerPhone.trim() : existing.customerPhone,
    supplierId: nextSupplierId,
    supplierName: nextSupplierName,
    supplierPhone: nextSupplierPhone,
    holderName: payload.holderName !== undefined ? payload.holderName.trim() : existing.holderName,
    bankName: payload.bankName !== undefined ? payload.bankName.trim() : existing.bankName,
    instrumentNumber:
      payload.instrumentNumber !== undefined ? payload.instrumentNumber.trim() : existing.instrumentNumber,
    amount:
      typeof payload.amount === 'number' && Number.isFinite(payload.amount) && payload.amount > 0
        ? Math.round(payload.amount * 100) / 100
        : existing.amount,
    receiptDate: payload.receiptDate !== undefined ? payload.receiptDate.trim() : existing.receiptDate,
    dueDate: payload.dueDate !== undefined ? payload.dueDate.trim() : existing.dueDate,
    status: payload.status ?? existing.status,
    notes: nextNotes,
    updatedAt: new Date().toISOString(),
  });
  await putInStore(db, STORE_PAYMENT_INSTRUMENTS, updated);
  const all = (await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS)).map(
    normalizePaymentInstrument
  );
  return { instrument: updated, summary: computeSharedPortfolioSummary(all) };
}

export async function localDeletePaymentInstrument(
  id: string
): Promise<{ summary: PaymentPortfolioSummary }> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_PAYMENT_INSTRUMENTS, id);
  await appendLocalTombstone(db, 'paymentInstruments', id);
  const all = (await getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS)).map(
    normalizePaymentInstrument
  );
  return { summary: computeSharedPortfolioSummary(all) };
}

// Local Warehouses CRUD
function computeNextWarehouseCode(warehouses: Warehouse[]): string {
  let maxNum = 0;
  for (const w of warehouses) {
    if (w.code.startsWith('WH')) {
      const n = Number.parseInt(w.code.slice(2), 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `WH${String(maxNum + 1).padStart(4, '0')}`;
}

export async function localListWarehouses(): Promise<{ warehouses: Warehouse[] }> {
  const db = await openDb();
  await ensureSeeded(db);
  await ensureDefaultLocalWarehouse(db);
  const all = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  all.sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.createdAt.localeCompare(b.createdAt));
  return { warehouses: all };
}

export async function localCreateWarehouse(payload: WarehousePayload): Promise<Warehouse> {
  const db = await openWritableDb();
  const all = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const now = new Date().toISOString();
  const id = crypto.randomUUID ? crypto.randomUUID() : `wh-${Date.now()}`;
  const isDefault = Boolean(payload.isDefault) || all.length === 0;
  if (isDefault) {
    for (const w of all) {
      if (w.isDefault) await putInStore(db, STORE_WAREHOUSES, { ...w, isDefault: false });
    }
  }
  const warehouse: Warehouse = {
    id,
    code: computeNextWarehouseCode(all),
    name: payload.name.trim(),
    location: payload.location.trim(),
    address: payload.address.trim(),
    phone: payload.phone.trim(),
    managerName: payload.managerName.trim(),
    notes: payload.notes.trim(),
    isDefault,
    createdAt: now,
    updatedAt: now,
  };
  await putInStore(db, STORE_WAREHOUSES, warehouse);
  return warehouse;
}

export async function localUpdateWarehouse(id: string, payload: WarehousePayload): Promise<Warehouse> {
  const db = await openWritableDb();
  const all = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const existing = all.find((w) => w.id === id);
  if (!existing) throw new Error('Warehouse not found');
  const now = new Date().toISOString();
  const isDefault = payload.isDefault !== undefined ? Boolean(payload.isDefault) : existing.isDefault;
  if (isDefault) {
    for (const w of all) {
      if (w.id !== id && w.isDefault) {
        await putInStore(db, STORE_WAREHOUSES, { ...w, isDefault: false });
      }
    }
  }
  const updated: Warehouse = {
    ...existing,
    name: payload.name.trim(),
    location: payload.location.trim(),
    address: payload.address.trim(),
    phone: payload.phone.trim(),
    managerName: payload.managerName.trim(),
    notes: payload.notes.trim(),
    isDefault,
    updatedAt: now,
  };
  await putInStore(db, STORE_WAREHOUSES, updated);
  const allProducts = await getAllFromStore<Product>(db, STORE_PRODUCTS);
  for (const prod of allProducts) {
    if (prod.warehouseId === id) {
      await putInStore(db, STORE_PRODUCTS, { ...prod, warehouseName: updated.name });
    }
  }
  return updated;
}

export async function localDeleteWarehouse(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_WAREHOUSES, id);
  await appendLocalTombstone(db, 'warehouses', id);
  const defWh = await ensureDefaultLocalWarehouse(db);
  const allProducts = await getAllFromStore<Product>(db, STORE_PRODUCTS);
  for (const prod of allProducts) {
    if (prod.warehouseId === id) {
      await putInStore(db, STORE_PRODUCTS, {
        ...prod,
        warehouseId: defWh.id,
        warehouseName: defWh.name,
      });
    }
  }
}

// Local Suppliers CRUD
function computeNextSupplierCode(suppliers: Supplier[]): string {
  let maxNum = 0;
  for (const s of suppliers) {
    if (s.code.startsWith('FR')) {
      const n = Number.parseInt(s.code.slice(2), 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `FR${String(maxNum + 1).padStart(4, '0')}`;
}

function computeSupplierSummary(suppliers: Supplier[]): SupplierSummary {
  let totalPurchases = 0;
  let totalSpentMad = 0;
  for (const s of suppliers) {
    const purchases = s.purchases || [];
    totalPurchases += purchases.length;
    for (const p of purchases) {
      totalSpentMad += Number(p.totalCost) || 0;
    }
  }
  return {
    totalSuppliers: suppliers.length,
    totalPurchases,
    totalSpentMad,
  };
}

export async function localListSuppliers(
  query: string,
  category?: string
): Promise<{ suppliers: Supplier[]; summary: SupplierSummary }> {
  const db = await openDb();
  await ensureSeeded(db);
  const all = await getAllFromStore<Supplier>(db, STORE_SUPPLIERS);
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const q = query.trim().toLowerCase();
  const filtered = all.filter((s) => {
    if (category && category !== 'all' && s.category !== category) return false;
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      s.phone.toLowerCase().includes(q) ||
      s.city.toLowerCase().includes(q) ||
      s.address.toLowerCase().includes(q) ||
      (s.purchases || []).some(
        (p) =>
          p.productName.toLowerCase().includes(q) ||
          (p.productCode || '').toLowerCase().includes(q)
      )
    );
  });

  return {
    suppliers: filtered.map((s) => ({ ...s, gallery: s.gallery || [] })),
    summary: computeSupplierSummary(all),
  };
}

export async function localCreateSupplier(payload: SupplierPayload): Promise<Supplier> {
  const db = await openWritableDb();
  const all = await getAllFromStore<Supplier>(db, STORE_SUPPLIERS);
  const now = new Date().toISOString();
  const id = crypto.randomUUID ? crypto.randomUUID() : `sup-${Date.now()}`;
  const supplier: Supplier = {
    id,
    code: computeNextSupplierCode(all),
    name: payload.name.trim(),
    phone: payload.phone.trim(),
    address: payload.address.trim(),
    city: payload.city.trim(),
    category: (payload.category || 'artisan') as SupplierCategory,
    notes: payload.notes.trim(),
    facebookUrl: (payload.facebookUrl || '').trim(),
    instagramUrl: (payload.instagramUrl || '').trim(),
    websiteUrl: (payload.websiteUrl || '').trim(),
    createdAt: now,
    updatedAt: now,
    purchases: [],
    gallery: [],
  };
  await putInStore(db, STORE_SUPPLIERS, supplier);
  return supplier;
}

export async function localUpdateSupplier(id: string, payload: SupplierPayload): Promise<Supplier> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, id);
  if (!existing) throw new Error('Supplier not found');
  const updated: Supplier = {
    ...existing,
    name: payload.name.trim(),
    phone: payload.phone.trim(),
    address: payload.address.trim(),
    city: payload.city.trim(),
    category: (payload.category || 'artisan') as SupplierCategory,
    notes: payload.notes.trim(),
    facebookUrl: (payload.facebookUrl || '').trim(),
    instagramUrl: (payload.instagramUrl || '').trim(),
    websiteUrl: (payload.websiteUrl || '').trim(),
    updatedAt: new Date().toISOString(),
  };
  await putInStore(db, STORE_SUPPLIERS, updated);
  return updated;
}

export async function localDeleteSupplier(id: string): Promise<void> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, id);
  if (existing) {
    for (const sp of existing.purchases || []) {
      await deleteLocalLinkedPaymentInstruments(db, 'supplier_purchase', sp.id);
      await appendLocalTombstone(db, 'supplier_purchases', sp.id);
    }
  }
  await deleteFromStore(db, STORE_SUPPLIERS, id);
  await appendLocalTombstone(db, 'suppliers', id);
}

const SUPPLIER_TRANSFER_METHODS = new Set<string>([
  'wafacash',
  'cashplus',
  'chaabicash',
  'baridcash',
  'damancash',
  'transfer',
]);

function sanitizeLocalSupplierTransferDetails(
  raw: unknown,
  fallbackMethod?: string
): PaymentTransferDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const name = (
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name
      : typeof obj.fullName === 'string'
      ? obj.fullName
      : ''
  ).trim();
  const address = (typeof obj.address === 'string' ? obj.address : '').trim();
  const phone = (typeof obj.phone === 'string' ? obj.phone : '').trim();
  const depositNumber = (typeof obj.depositNumber === 'string' ? obj.depositNumber : '').trim();
  const methodCandidate =
    typeof obj.method === 'string' && SUPPLIER_TRANSFER_METHODS.has(obj.method)
      ? obj.method
      : fallbackMethod && SUPPLIER_TRANSFER_METHODS.has(fallbackMethod)
      ? fallbackMethod
      : undefined;

  if (!name && !address && !phone && !depositNumber) return undefined;
  return {
    ...(methodCandidate ? { method: methodCandidate as PaymentTransferDetails['method'] } : {}),
    name,
    fullName: name,
    address,
    phone,
    depositNumber,
  };
}

function sanitizeLocalSupplierPaymentBreakdown(
  raw: unknown
): PosPaymentSplit[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const cleaned: PosPaymentSplit[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const method = typeof entry.method === 'string' ? entry.method.trim() : '';
    const amount = Math.round((Number(entry.amount) || 0) * 100) / 100;
    if (!method || method === 'mixed' || !(amount > 0)) continue;
    const transferDetails = SUPPLIER_TRANSFER_METHODS.has(method)
      ? sanitizeLocalSupplierTransferDetails(entry.transferDetails, method)
      : undefined;
    cleaned.push({
      method: method as Exclude<PurchasePaymentMethod, 'mixed'>,
      amount,
      ...(transferDetails ? { transferDetails } : {}),
    });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

export async function localAddSupplierPurchase(
  supplierId: string,
  payload: SupplierPurchasePayload
): Promise<Supplier> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, supplierId);
  if (!existing) throw new Error('Supplier not found');
  const now = new Date().toISOString();
  const qty = Math.max(1, Math.floor(Number(payload.quantity) || 1));
  const unitCost = Math.max(0, Number(payload.unitCost) || 0);
  const totalCost = Math.round(qty * unitCost * 100) / 100;
  const paymentMethod = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const sanitizedBreakdown =
    paymentMethod === 'mixed'
      ? sanitizeLocalSupplierPaymentBreakdown(payload.paymentBreakdown)
      : undefined;
  const directDetails = SUPPLIER_TRANSFER_METHODS.has(paymentMethod)
    ? sanitizeLocalSupplierTransferDetails(payload.paymentDetails, paymentMethod)
    : sanitizeLocalSupplierTransferDetails(payload.paymentDetails);
  const sanitizedPaymentDetails =
    directDetails || sanitizedBreakdown?.find((sp) => sp.transferDetails)?.transferDetails;
  const cleanInsts = sanitizeLocalInstrumentInputs(payload.paymentInstruments);
  const purchaseDate = payload.purchaseDate || now.slice(0, 10);
  const purchaseId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

  const purchase: SupplierPurchase = {
    id: purchaseId,
    supplierId,
    productId: payload.productId || '',
    productCode: payload.productCode.trim(),
    productName: payload.productName.trim(),
    category: (payload.category || '').trim(),
    warehouseId: payload.warehouseId || '',
    warehouseName: (payload.warehouseName || '').trim(),
    quantity: qty,
    unitCost,
    totalCost,
    purchaseDate,
    paymentMethod,
    ...(sanitizedBreakdown ? { paymentBreakdown: sanitizedBreakdown } : {}),
    ...(sanitizedPaymentDetails ? { paymentDetails: sanitizedPaymentDetails } : {}),
    ...(cleanInsts.length > 0 ? { paymentInstruments: cleanInsts } : {}),
    notes: payload.notes.trim(),
    createdAt: now,
  };
  const updated: Supplier = {
    ...existing,
    updatedAt: now,
    purchases: [purchase, ...(existing.purchases || [])],
  };
  await putInStore(db, STORE_SUPPLIERS, updated);
  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'supplier_purchase',
    sourceId: purchaseId,
    direction: 'outgoing',
    partyRole: 'administration',
    invoiceNumber: payload.productCode.trim() || payload.productName.trim(),
    supplierId: existing.id,
    supplierName: existing.name,
    supplierPhone: existing.phone || '',
    defaultDate: purchaseDate,
    notes: payload.notes.trim() || `Achat fournisseur · ${payload.productName.trim()}`,
    paymentMethod,
    paymentBreakdown: sanitizedBreakdown,
    totalAmountMad: totalCost,
    explicitInstruments: cleanInsts,
    includeCard: false,
    now,
  });
  return updated;
}

export async function localUpdateSupplierPurchase(
  supplierId: string,
  purchaseId: string,
  payload: SupplierPurchasePayload
): Promise<Supplier> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, supplierId);
  if (!existing) throw new Error('Supplier not found');
  const now = new Date().toISOString();
  const qty = Math.max(1, Math.floor(Number(payload.quantity) || 1));
  const unitCost = Math.max(0, Number(payload.unitCost) || 0);
  const totalCost = Math.round(qty * unitCost * 100) / 100;
  const paymentMethod = (payload.paymentMethod || 'cash') as PurchasePaymentMethod;
  const sanitizedBreakdown =
    paymentMethod === 'mixed'
      ? sanitizeLocalSupplierPaymentBreakdown(payload.paymentBreakdown)
      : undefined;
  const directDetails = SUPPLIER_TRANSFER_METHODS.has(paymentMethod)
    ? sanitizeLocalSupplierTransferDetails(payload.paymentDetails, paymentMethod)
    : sanitizeLocalSupplierTransferDetails(payload.paymentDetails);
  const sanitizedPaymentDetails =
    directDetails || sanitizedBreakdown?.find((sp) => sp.transferDetails)?.transferDetails;
  const cleanInsts = sanitizeLocalInstrumentInputs(payload.paymentInstruments);
  const existingPurchase = (existing.purchases || []).find((p) => p.id === purchaseId);
  const purchaseDate = payload.purchaseDate || existingPurchase?.purchaseDate || now.slice(0, 10);

  const purchases = (existing.purchases || []).map((p) => {
    if (p.id !== purchaseId) return p;
    const nextPurchase: SupplierPurchase = {
      ...p,
      productId: payload.productId || '',
      productCode: payload.productCode.trim(),
      productName: payload.productName.trim(),
      category: (payload.category || '').trim(),
      warehouseId: payload.warehouseId || '',
      warehouseName: (payload.warehouseName || '').trim(),
      quantity: qty,
      unitCost,
      totalCost,
      purchaseDate,
      paymentMethod,
      notes: payload.notes.trim(),
    };
    if (sanitizedBreakdown) {
      nextPurchase.paymentBreakdown = sanitizedBreakdown;
    } else {
      delete nextPurchase.paymentBreakdown;
    }
    if (sanitizedPaymentDetails) {
      nextPurchase.paymentDetails = sanitizedPaymentDetails;
    } else {
      delete nextPurchase.paymentDetails;
    }
    if (cleanInsts.length > 0) {
      nextPurchase.paymentInstruments = cleanInsts;
    } else {
      delete nextPurchase.paymentInstruments;
    }
    return nextPurchase;
  });
  const updated: Supplier = {
    ...existing,
    updatedAt: now,
    purchases,
  };
  await putInStore(db, STORE_SUPPLIERS, updated);
  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'supplier_purchase',
    sourceId: purchaseId,
    direction: 'outgoing',
    partyRole: 'administration',
    invoiceNumber: payload.productCode.trim() || payload.productName.trim(),
    supplierId: existing.id,
    supplierName: existing.name,
    supplierPhone: existing.phone || '',
    defaultDate: purchaseDate,
    notes: payload.notes.trim() || `Achat fournisseur · ${payload.productName.trim()}`,
    paymentMethod,
    paymentBreakdown: sanitizedBreakdown,
    totalAmountMad: totalCost,
    explicitInstruments: cleanInsts,
    includeCard: false,
    now,
  });
  return updated;
}

export async function localDeleteSupplierPurchase(
  supplierId: string,
  purchaseId: string
): Promise<Supplier> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, supplierId);
  if (!existing) throw new Error('Supplier not found');
  const updated: Supplier = {
    ...existing,
    updatedAt: new Date().toISOString(),
    purchases: (existing.purchases || []).filter((p) => p.id !== purchaseId),
    gallery: existing.gallery || [],
  };
  await putInStore(db, STORE_SUPPLIERS, updated);
  await deleteLocalLinkedPaymentInstruments(db, 'supplier_purchase', purchaseId);
  await appendLocalTombstone(db, 'supplier_purchases', purchaseId);
  return updated;
}

export async function localAddSupplierGalleryImages(
  supplierId: string,
  items: SupplierGalleryPayload[]
): Promise<Supplier> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, supplierId);
  if (!existing) throw new Error('Supplier not found');
  const now = new Date().toISOString();
  const newImages: SupplierGalleryImage[] = items
    .filter((item) =>
      Boolean(
        item.imageData &&
          (item.imageData.startsWith('data:image/') || item.imageData.startsWith('data:video/'))
      )
    )
    .map((item) => ({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      supplierId,
      title: (item.title || '').trim(),
      source: (item.source || 'upload') as CustomerImageSource,
      sourceUrl: (item.sourceUrl || '').trim(),
      imageData: String(item.imageData),
      createdAt: now,
    }));

  const updated: Supplier = {
    ...existing,
    updatedAt: now,
    gallery: [...newImages, ...(existing.gallery || [])],
  };
  await putInStore(db, STORE_SUPPLIERS, updated);
  return updated;
}

export async function localDeleteSupplierGalleryImage(
  supplierId: string,
  imageId: string
): Promise<Supplier> {
  const db = await openWritableDb();
  const existing = await getFromStore<Supplier>(db, STORE_SUPPLIERS, supplierId);
  if (!existing) throw new Error('Supplier not found');
  const updated: Supplier = {
    ...existing,
    updatedAt: new Date().toISOString(),
    gallery: (existing.gallery || []).filter((img) => img.id !== imageId),
  };
  await putInStore(db, STORE_SUPPLIERS, updated);
  await appendLocalTombstone(db, 'supplier_gallery', imageId);
  return updated;
}

// Local Inventory Adjustments
export async function localListAdjustments(): Promise<{ adjustments: InventoryAdjustment[] }> {
  const db = await openDb();
  const all = await getAllFromStore<InventoryAdjustment>(db, STORE_ADJUSTMENTS);
  all.sort(
    (a, b) =>
      b.adjustmentDate.localeCompare(a.adjustmentDate) || b.createdAt.localeCompare(a.createdAt)
  );
  return { adjustments: all };
}

export async function localCreateAdjustment(
  payload: InventoryAdjustmentPayload
): Promise<{ adjustment: InventoryAdjustment; summary: InventorySummary }> {
  const db = await openWritableDb();
  const allProducts = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const product = allProducts.find((p) => p.id === payload.productId);
  if (!product) throw new Error('Product not found');

  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const suppliers = await getAllFromStore<Supplier>(db, STORE_SUPPLIERS);
  const allAdj = await getAllFromStore<InventoryAdjustment>(db, STORE_ADJUSTMENTS);

  let maxAdj = 0;
  for (const a of allAdj) {
    if (a.referenceNumber.startsWith('ADJ-')) {
      const n = Number.parseInt(a.referenceNumber.slice(4), 10);
      if (Number.isFinite(n) && n > maxAdj) maxAdj = n;
    }
  }
  const refNumber = `ADJ-${String(maxAdj + 1).padStart(4, '0')}`;

  const rawDelta = Math.trunc(Number(payload.quantityDelta) || 0);
  if (rawDelta === 0) throw new Error('Non-zero quantity required');

  let signedDelta = rawDelta;
  if (
    payload.adjustmentType === 'deduction' ||
    payload.adjustmentType === 'damage' ||
    payload.adjustmentType === 'loss'
  ) {
    signedDelta = -Math.abs(rawDelta);
  } else if (payload.adjustmentType === 'restock') {
    signedDelta = Math.abs(rawDelta);
  }

  const qtyBefore = Number(product.quantity) || 0;
  const qtyAfter =
    payload.adjustmentType === 'transfer' ? qtyBefore : Math.max(0, qtyBefore + signedDelta);
  const effectiveDelta = payload.adjustmentType === 'transfer' ? 0 : qtyAfter - qtyBefore;

  const warehouseId = (payload.warehouseId || product.warehouseId || '').trim();
  const wh = warehouses.find((w) => w.id === warehouseId);
  const warehouseName = wh?.name || product.warehouseName || '';

  const targetWarehouseId = (payload.targetWarehouseId || '').trim();
  const targetWh = warehouses.find((w) => w.id === targetWarehouseId);
  const targetWarehouseName = targetWh?.name || '';

  const supplierId = (payload.supplierId || product.supplierId || '').trim();
  const sup = suppliers.find((s) => s.id === supplierId);
  const supplierName = sup?.name || product.supplier || '';

  const unitCost = (Number(product.referencePrice) || 0) + (Number(product.expenses) || 0);
  const now = new Date().toISOString();
  const adjustmentDate = (payload.adjustmentDate || now.slice(0, 10)).trim();

  const adjustment: InventoryAdjustment = {
    id: crypto.randomUUID ? crypto.randomUUID() : `adj-${Date.now()}`,
    referenceNumber: refNumber,
    adjustmentType: (payload.adjustmentType || 'deduction') as AdjustmentType,
    warehouseId,
    warehouseName,
    targetWarehouseId,
    targetWarehouseName,
    productId: product.id,
    productCode: product.code,
    productName: product.name,
    category: product.category || '',
    color: product.color || '',
    supplierId,
    supplierName,
    quantityBefore: qtyBefore,
    quantityDelta: payload.adjustmentType === 'transfer' ? Math.abs(rawDelta) : effectiveDelta,
    quantityAfter: qtyAfter,
    unitCost,
    totalValue: Math.round(Math.abs(rawDelta) * unitCost * 100) / 100,
    reason: (payload.reason || '').trim(),
    notes: (payload.notes || '').trim(),
    adjustmentDate,
    createdAt: now,
    ...getLocalAuditStamp(),
  };

  await putInStore(db, STORE_ADJUSTMENTS, adjustment);

  const updatedProduct: Product =
    payload.adjustmentType === 'transfer' && targetWarehouseId && targetWarehouseName
      ? {
          ...product,
          warehouseId: targetWarehouseId,
          warehouseName: targetWarehouseName,
          updatedAt: now,
        }
      : {
          ...product,
          quantity: qtyAfter,
          updatedAt: now,
        };

  await putInStore(db, STORE_PRODUCTS, updatedProduct);
  await appendHistoryEvent(db, {
    productId: product.id,
    eventType: payload.adjustmentType === 'transfer' ? 'transferred' : 'adjusted',
    summary:
      payload.adjustmentType === 'transfer'
        ? `${refNumber} (${targetWarehouseName})`
        : `${refNumber} (${effectiveDelta >= 0 ? `+${effectiveDelta}` : effectiveDelta})`,
    details: adjustment.reason || warehouseName,
    quantityDelta: effectiveDelta,
    quantityAfter: qtyAfter,
    createdAt: now,
  });

  const nextProducts = allProducts.map((p) => (p.id === updatedProduct.id ? updatedProduct : p));
  return {
    adjustment,
    summary: computeSummary(nextProducts),
  };
}

export async function localDeleteAdjustment(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_ADJUSTMENTS, id);
  await appendLocalTombstone(db, 'inventoryAdjustments', id);
}

export async function localExportFullBackupSnapshot(options?: {
  lang?: Language;
  theme?: 'light' | 'dark';
  isAuto?: boolean;
}): Promise<AppFullBackupPayload> {
  const db = await openDb();
  await ensureSeeded(db);

  if (options?.isAuto) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'lastAutoBackupAt',
      value: new Date().toISOString(),
    });
  }

  const [
    products,
    productHistory,
    warehouses,
    branches,
    users,
    suppliers,
    customers,
    salesInvoices,
    paymentInstruments,
    inventoryAdjustments,
    purchaseOrders,
    entrySlips,
    exitSlips,
    cashVouchers,
    creditSlips,
    salesQuotes,
    returnSlips,
    shippingSlips,
    rawShopSettingsAll,
    settings,
  ] = await Promise.all([
    getAllFromStore<Product>(db, STORE_PRODUCTS),
    getAllFromStore<ProductHistoryEvent>(db, STORE_HISTORY),
    getAllFromStore<Warehouse>(db, STORE_WAREHOUSES),
    getAllFromStore<Branch>(db, STORE_BRANCHES),
    getAllFromStore<AppUserBackupRecord>(db, STORE_USERS),
    getAllFromStore<Supplier>(db, STORE_SUPPLIERS),
    getAllFromStore<Customer>(db, STORE_CUSTOMERS),
    getAllFromStore<PosInvoice>(db, STORE_INVOICES),
    getAllFromStore<PaymentInstrument>(db, STORE_PAYMENT_INSTRUMENTS),
    getAllFromStore<InventoryAdjustment>(db, STORE_ADJUSTMENTS),
    getAllFromStore<PurchaseOrder>(db, STORE_PURCHASE_ORDERS),
    getAllFromStore<EntrySlip>(db, STORE_ENTRY_SLIPS),
    getAllFromStore<ExitSlip>(db, STORE_EXIT_SLIPS),
    getAllFromStore<CashVoucher>(db, STORE_CASH_VOUCHERS),
    getAllFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS),
    getAllFromStore<SalesQuote>(db, STORE_SALES_QUOTES),
    getAllFromStore<ReturnSlip>(db, STORE_RETURN_SLIPS),
    getAllFromStore<ShippingSlip>(db, STORE_SHIPMENTS),
    getAllFromStore<{ key: string; value: string }>(db, STORE_SETTINGS),
    localGetSettings(),
  ]);
  const rawShopSettings = rawShopSettingsAll.filter((entry) => !entry.key.startsWith('license_'));
  const rawSettingsMap = new Map<string, string>();
  for (const row of rawShopSettingsAll) {
    rawSettingsMap.set(row.key, row.value ?? '');
  }
  const adminHash = rawSettingsMap.get('admin_password_hash') || '';
  const adminSecurity: AdminSecurityBackupRecord = {
    adminConfigured: Boolean(adminHash),
    adminPasswordHash: adminHash || undefined,
    adminPasswordSalt: rawSettingsMap.get('admin_password_salt') || undefined,
    adminRecoveryQuestion: rawSettingsMap.get('admin_recovery_question') || undefined,
    adminRecoveryAnswerHash: rawSettingsMap.get('admin_recovery_answer_hash') || undefined,
    adminRecoveryAnswerSalt: rawSettingsMap.get('admin_recovery_answer_salt') || undefined,
  };

  const normalizedProducts = products.map(normalizeProductRecord);
  const baseData: Omit<AppFullBackupPayload, 'manifest'> = {
    products: normalizedProducts,
    productHistory,
    warehouses,
    branches,
    users,
    adminSecurity,
    suppliers,
    customers,
    salesInvoices,
    paymentInstruments,
    inventoryAdjustments,
    purchaseOrders,
    entrySlips,
    exitSlips,
    cashVouchers,
    creditSlips,
    salesQuotes,
    returnSlips,
    shippingSlips,
    settings,
    rawShopSettings,
    uiPreferences:
      options?.lang || options?.theme
        ? { lang: options.lang, theme: options.theme }
        : undefined,
  };

  return {
    manifest: createBackupManifest(baseData),
    ...baseData,
  };
}

export async function localExportFullBackupZip(options?: {
  lang?: Language;
  theme?: 'light' | 'dark';
  isAuto?: boolean;
}): Promise<{ blob: Blob; filename: string; settings: ShopSettings }> {
  const payload = await localExportFullBackupSnapshot(options);
  const blob = await generateBackupZipBlob(payload);
  return {
    blob,
    filename: buildBackupFilename(),
    settings: payload.settings,
  };
}

export async function localApplyFullBackupSnapshot(
  payload: AppFullBackupPayload,
  options?: { restoreAdminSecurity?: boolean }
): Promise<{
  ok: true;
  manifest: AppFullBackupManifest;
  settings: ShopSettings;
  uiPreferences?: { lang?: Language; theme?: 'light' | 'dark' };
}> {
  const restoreAdminSecurity = options?.restoreAdminSecurity !== false;
  const db = await openWritableDb();
  const existingSettingsRows = await getAllFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS
  );
  const preservedRows = existingSettingsRows.filter((entry) =>
    restoreAdminSecurity
      ? entry.key.startsWith('license_')
      : isLocalDeviceOnlySettingKey(entry.key)
  );

  const storeNames = [
    STORE_PRODUCTS,
    STORE_HISTORY,
    STORE_WAREHOUSES,
    STORE_BRANCHES,
    STORE_USERS,
    STORE_SUPPLIERS,
    STORE_CUSTOMERS,
    STORE_INVOICES,
    STORE_PAYMENT_INSTRUMENTS,
    STORE_ADJUSTMENTS,
    STORE_PURCHASE_ORDERS,
    STORE_ENTRY_SLIPS,
    STORE_EXIT_SLIPS,
    STORE_CASH_VOUCHERS,
    STORE_CREDIT_SLIPS,
    STORE_SALES_QUOTES,
    STORE_RETURN_SLIPS,
    STORE_SHIPMENTS,
    STORE_SETTINGS,
  ];

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeNames, 'readwrite');
    for (const storeName of storeNames) {
      tx.objectStore(storeName).clear();
    }

    const productsStore = tx.objectStore(STORE_PRODUCTS);
    for (const p of payload.products || []) {
      productsStore.put(normalizeProductRecord(p));
    }

    const historyStore = tx.objectStore(STORE_HISTORY);
    for (const h of payload.productHistory || []) {
      historyStore.put(h);
    }

    const warehousesStore = tx.objectStore(STORE_WAREHOUSES);
    for (const w of payload.warehouses || []) {
      warehousesStore.put(w);
    }

    const branchesStore = tx.objectStore(STORE_BRANCHES);
    for (const b of payload.branches || []) {
      branchesStore.put(b);
    }

    const usersStore = tx.objectStore(STORE_USERS);
    for (const u of payload.users || []) {
      usersStore.put(u);
    }

    const suppliersStore = tx.objectStore(STORE_SUPPLIERS);
    for (const sup of payload.suppliers || []) {
      suppliersStore.put(sup);
    }

    const customersStore = tx.objectStore(STORE_CUSTOMERS);
    for (const cust of payload.customers || []) {
      customersStore.put(cust);
    }

    const invoicesStore = tx.objectStore(STORE_INVOICES);
    for (const inv of payload.salesInvoices || []) {
      invoicesStore.put(inv);
    }

    const portfolioStore = tx.objectStore(STORE_PAYMENT_INSTRUMENTS);
    for (const inst of payload.paymentInstruments || []) {
      portfolioStore.put(inst);
    }

    const adjustmentsStore = tx.objectStore(STORE_ADJUSTMENTS);
    for (const adj of payload.inventoryAdjustments || []) {
      adjustmentsStore.put(adj);
    }

    const poStore = tx.objectStore(STORE_PURCHASE_ORDERS);
    for (const po of payload.purchaseOrders || []) {
      poStore.put(po);
    }
    const beStore = tx.objectStore(STORE_ENTRY_SLIPS);
    for (const be of payload.entrySlips || []) {
      beStore.put(be);
    }
    const bsStore = tx.objectStore(STORE_EXIT_SLIPS);
    for (const bs of payload.exitSlips || []) {
      bsStore.put(bs);
    }
    const bcssStore = tx.objectStore(STORE_CASH_VOUCHERS);
    for (const cv of payload.cashVouchers || []) {
      bcssStore.put(cv);
    }
    const bcrtStore = tx.objectStore(STORE_CREDIT_SLIPS);
    for (const cs of payload.creditSlips || []) {
      bcrtStore.put(cs);
    }
    const quoteStore = tx.objectStore(STORE_SALES_QUOTES);
    for (const q of payload.salesQuotes || []) {
      quoteStore.put(q);
    }
    const returnStore = tx.objectStore(STORE_RETURN_SLIPS);
    for (const ret of payload.returnSlips || []) {
      returnStore.put(ret);
    }
    const shipStore = tx.objectStore(STORE_SHIPMENTS);
    for (const sh of payload.shippingSlips || []) {
      shipStore.put(sh);
    }

    const settingsStore = tx.objectStore(STORE_SETTINGS);
    for (const entry of payload.rawShopSettings || []) {
      const shouldSkip = restoreAdminSecurity
        ? entry.key.startsWith('license_')
        : isLocalDeviceOnlySettingKey(entry.key);
      if (!shouldSkip) {
        settingsStore.put({ key: entry.key, value: entry.value ?? '' });
      }
    }
    if (restoreAdminSecurity && payload.adminSecurity?.adminConfigured && payload.adminSecurity.adminPasswordHash) {
      settingsStore.put({
        key: 'admin_password_hash',
        value: payload.adminSecurity.adminPasswordHash,
      });
      settingsStore.put({
        key: 'admin_password_salt',
        value: payload.adminSecurity.adminPasswordSalt ?? '',
      });
      if (payload.adminSecurity.adminRecoveryQuestion !== undefined) {
        settingsStore.put({
          key: 'admin_recovery_question',
          value: payload.adminSecurity.adminRecoveryQuestion ?? '',
        });
      }
      if (payload.adminSecurity.adminRecoveryAnswerHash !== undefined) {
        settingsStore.put({
          key: 'admin_recovery_answer_hash',
          value: payload.adminSecurity.adminRecoveryAnswerHash ?? '',
        });
      }
      if (payload.adminSecurity.adminRecoveryAnswerSalt !== undefined) {
        settingsStore.put({
          key: 'admin_recovery_answer_salt',
          value: payload.adminSecurity.adminRecoveryAnswerSalt ?? '',
        });
      }
    }
    const s = payload.settings;
    if (s) {
      settingsStore.put({ key: 'customLogo', value: s.customLogo ?? '' });
      settingsStore.put({ key: 'storeName', value: s.storeName ?? '' });
      settingsStore.put({ key: 'currency', value: s.currency || 'MAD' });
      settingsStore.put({ key: 'facebookHandle', value: s.facebookHandle ?? '' });
      settingsStore.put({ key: 'instagramHandle', value: s.instagramHandle ?? '' });
      settingsStore.put({ key: 'whatsappPhone', value: s.whatsappPhone ?? '' });
      settingsStore.put({ key: 'companyAddress', value: s.companyAddress ?? '' });
      settingsStore.put({ key: 'companyMobile', value: s.companyMobile ?? '' });
      settingsStore.put({ key: 'companyPhone', value: s.companyPhone ?? '' });
      settingsStore.put({ key: 'companyWebsite', value: s.companyWebsite ?? '' });
      settingsStore.put({ key: 'companyRc', value: s.companyRc ?? '' });
      settingsStore.put({ key: 'companyIce', value: s.companyIce ?? '' });
      settingsStore.put({ key: 'companyIf', value: s.companyIf ?? '' });
      settingsStore.put({ key: 'companyCnss', value: s.companyCnss ?? '' });
      if (restoreAdminSecurity) {
        settingsStore.put({ key: 'printerMode', value: s.printerMode || 'pdf_system' });
        settingsStore.put({ key: 'printerPaper', value: s.printerPaper || 'a4' });
        settingsStore.put({ key: 'printerName', value: s.printerName ?? '' });
        settingsStore.put({ key: 'printerLinked', value: s.printerLinked ? '1' : '0' });
        settingsStore.put({ key: 'savedPrinters', value: JSON.stringify(s.savedPrinters || []) });
        settingsStore.put({ key: 'activePrinterId', value: s.activePrinterId ?? '' });
      }
      settingsStore.put({ key: 'publicAppUrl', value: s.publicAppUrl ?? '' });
      settingsStore.put({
        key: 'autoBackupEnabled',
        value: s.autoBackupEnabled !== false ? '1' : '0',
      });
      settingsStore.put({
        key: 'autoBackupTime',
        value: normalizeBackupTime(s.autoBackupTime),
      });
      settingsStore.put({
        key: 'lastAutoBackupAt',
        value: s.lastAutoBackupAt ?? '',
      });
      settingsStore.put({
        key: 'scannerEnabled',
        value: s.scannerEnabled !== false ? '1' : '0',
      });
      settingsStore.put({
        key: 'scannerMode',
        value: s.scannerMode || 'hybrid',
      });
      settingsStore.put({
        key: 'scannerDeviceName',
        value: s.scannerDeviceName ?? '',
      });
      settingsStore.put({
        key: 'scannerSuffixKey',
        value: s.scannerSuffixKey || 'enter',
      });
      settingsStore.put({
        key: 'scannerAzertyFix',
        value: s.scannerAzertyFix ? '1' : '0',
      });
      settingsStore.put({
        key: 'scannerInterKeyMs',
        value: String(Math.min(300, Math.max(20, Math.round(Number(s.scannerInterKeyMs) || 80)))),
      });
      settingsStore.put({
        key: 'scannerMinLength',
        value: String(Math.min(32, Math.max(2, Math.round(Number(s.scannerMinLength) || 3)))),
      });
      settingsStore.put({
        key: 'scannerPrefixStrip',
        value: s.scannerPrefixStrip ?? '',
      });
      settingsStore.put({
        key: 'scannerSuffixStrip',
        value: s.scannerSuffixStrip ?? '',
      });
      settingsStore.put({
        key: 'scannerSoundBeep',
        value: s.scannerSoundBeep !== false ? '1' : '0',
      });
      settingsStore.put({
        key: 'scannerContinuousScan',
        value: s.scannerContinuousScan !== false ? '1' : '0',
      });
      settingsStore.put({
        key: 'scannerSerialBaudRate',
        value: String(s.scannerSerialBaudRate || 9600),
      });
      if (restoreAdminSecurity) {
        settingsStore.put({ key: 'syncEnabled', value: s.syncEnabled ? '1' : '0' });
        settingsStore.put({ key: 'syncServerUrl', value: s.syncServerUrl ?? '' });
        settingsStore.put({ key: 'syncWorkspaceId', value: s.syncWorkspaceId ?? '' });
        settingsStore.put({ key: 'syncWorkspaceSecret', value: s.syncWorkspaceSecret ?? '' });
        settingsStore.put({ key: 'syncDeviceName', value: s.syncDeviceName ?? '' });
        settingsStore.put({ key: 'lastSyncAt', value: s.lastSyncAt ?? '' });
        settingsStore.put({ key: 'autoSyncEnabled', value: s.autoSyncEnabled ? '1' : '0' });
      }
    }
    for (const preserved of preservedRows) {
      settingsStore.put({ key: preserved.key, value: preserved.value ?? '' });
    }
    settingsStore.put({ key: 'seeded', value: '1' });

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Restore failed'));
  });

  const restoredSettings = await localGetSettings();
  return {
    ok: true,
    manifest: payload.manifest,
    settings: restoredSettings,
    uiPreferences: payload.uiPreferences,
  };
}

export async function localApplyMergedSyncState(
  mergedPayload: AppFullBackupPayload,
  tombstones: SyncDeletionTombstone[]
): Promise<{
  ok: true;
  settings: ShopSettings;
  tombstones: SyncDeletionTombstone[];
}> {
  setStorageMutationMuted(true);
  try {
    const db = await openWritableDb();
    const applied = await localApplyFullBackupSnapshot(mergedPayload, {
      restoreAdminSecurity: false,
    });
    const prunedTombstones = await saveLocalTombstonesToDb(db, tombstones);
    return {
      ok: true,
      settings: applied.settings,
      tombstones: prunedTombstones,
    };
  } finally {
    setStorageMutationMuted(false);
  }
}

export async function localMergeSyncedSnapshot(remote: AppFullBackupPayload): Promise<{
  ok: true;
  snapshot: AppFullBackupPayload;
  settings: ShopSettings;
  stats?: SyncMergeStats;
}> {
  const local = await localExportFullBackupSnapshot();
  const localTombstones = await localGetSyncTombstones();
  const { mergedPayload, tombstones, stats } = mergeAppPayloadsBidirectional(
    local,
    remote,
    localTombstones,
    []
  );
  const applied = await localApplyMergedSyncState(mergedPayload, tombstones);
  return { ok: true, snapshot: mergedPayload, settings: applied.settings, stats };
}

export async function localRestoreFullBackupZip(
  bytes: ArrayBuffer | Uint8Array
): Promise<{
  ok: true;
  manifest: AppFullBackupManifest;
  settings: ShopSettings;
  uiPreferences?: { lang?: Language; theme?: 'light' | 'dark' };
}> {
  const payload = await parseBackupZip(bytes);
  return localApplyFullBackupSnapshot(payload);
}

// --- Local CRUD for BC, BE, BS, BCSS, BCRT, Devis, Return Slips ---

export async function localListPurchaseOrders(): Promise<{ purchaseOrders: PurchaseOrder[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<PurchaseOrder>(db, STORE_PURCHASE_ORDERS);
  rows.sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { purchaseOrders: rows };
}

export async function localCreatePurchaseOrder(
  payload: PurchaseOrderPayload
): Promise<{ purchaseOrder: PurchaseOrder }> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<PurchaseOrder>(db, STORE_PURCHASE_ORDERS);
  const now = new Date().toISOString();
  const orderDate = (payload.orderDate || now.slice(0, 10)).trim();
  const items = (payload.items || []).map((it) => {
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const unitPrice = Math.max(0, Math.round((Number(it.unitPrice) || 0) * 100) / 100);
    return {
      ...it,
      unit: it.unit || 'u',
      quantity: qty,
      unitPrice,
      totalPrice: Math.round(qty * unitPrice * 100) / 100,
    };
  });
  const subtotalLines = Math.round(items.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
  const tvaRate = Number.isFinite(Number(payload.tvaRate)) ? Number(payload.tvaRate) : 20;
  const taxExtra = Math.max(0, Math.round((Number(payload.taxExtra) || 0) * 100) / 100);
  const shippingHandling = Math.max(0, Math.round((Number(payload.shippingHandling) || 0) * 100) / 100);
  const otherAmount = Math.max(0, Math.round((Number(payload.otherAmount) || 0) * 100) / 100);
  const totalTtc = Math.round((subtotalLines + taxExtra + shippingHandling + otherAmount) * 100) / 100;
  const tvaAmount = Math.round(totalTtc * (tvaRate / 100) * 100) / 100;
  const totalHt = Math.round((totalTtc - tvaAmount) * 100) / 100;

  let bcNumber = (payload.bcNumber || '').trim().toUpperCase();
  if (!bcNumber || existing.some((o) => o.bcNumber === bcNumber)) {
    bcNumber = generateMonthlyDocNumber(
      'BC',
      existing.map((o) => o.bcNumber),
      orderDate
    );
  }
  const purchaseOrder: PurchaseOrder = {
    id: crypto.randomUUID ? crypto.randomUUID() : `bc-${Date.now()}`,
    bcNumber,
    orderDate,
    supplierId: (payload.supplierId || '').trim(),
    supplierName: (payload.supplierName || '').trim(),
    devisNumber: (payload.devisNumber || '').trim(),
    shippedTo: (payload.shippedTo || '').trim(),
    paymentMethod: payload.paymentMethod || 'cash',
    items,
    totalHt,
    tvaRate,
    tvaAmount,
    taxExtra,
    shippingHandling,
    otherAmount,
    totalTtc,
    notes: (payload.notes || '').trim(),
    createdAt: now,
    updatedAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_PURCHASE_ORDERS, purchaseOrder);

  if (purchaseOrder.paymentMethod === 'check' || purchaseOrder.paymentMethod === 'bill_of_exchange') {
    const inst = payload.paymentInstrument;
    const matchedSup = purchaseOrder.supplierId
      ? await getFromStore<Supplier>(db, STORE_SUPPLIERS, purchaseOrder.supplierId)
      : undefined;
    const supplierPhone = matchedSup?.phone || '';
    await syncLocalLinkedPaymentInstruments(db, {
      sourceType: 'purchase_order',
      sourceId: purchaseOrder.id,
      direction: 'outgoing',
      partyRole: 'administration',
      invoiceId: purchaseOrder.id,
      invoiceNumber: purchaseOrder.bcNumber,
      blNumber: purchaseOrder.bcNumber,
      supplierId: purchaseOrder.supplierId,
      supplierName: purchaseOrder.supplierName || 'Fournisseur',
      supplierPhone,
      defaultDate: orderDate,
      notes: `BC fournisseur ${purchaseOrder.bcNumber}`,
      paymentMethod: purchaseOrder.paymentMethod,
      totalAmountMad: purchaseOrder.totalTtc,
      explicitInstruments: [
        {
          instrumentType: purchaseOrder.paymentMethod,
          direction: 'outgoing',
          partyRole: 'administration',
          holderName: inst?.holderName?.trim() || purchaseOrder.supplierName || 'Fournisseur',
          customerPhone: supplierPhone,
          bankName: inst?.bankName?.trim() || '',
          instrumentNumber: inst?.instrumentNumber?.trim() || '',
          amount: Number(inst?.amount) || purchaseOrder.totalTtc,
          blNumber: purchaseOrder.bcNumber,
          receiptDate: inst?.receiptDate?.trim() || orderDate,
          dueDate: inst?.dueDate?.trim() || inst?.receiptDate?.trim() || orderDate,
          notes: `BC fournisseur ${purchaseOrder.bcNumber}`,
        },
      ],
      includeCard: false,
      now,
    });
  }
  return { purchaseOrder };
}

export async function localDeletePurchaseOrder(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_PURCHASE_ORDERS, id);
  await appendLocalTombstone(db, 'purchaseOrders', id);
  await deleteLocalLinkedPaymentInstruments(db, 'purchase_order', id);
}

export async function localListEntrySlips(): Promise<{ entrySlips: EntrySlip[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<EntrySlip>(db, STORE_ENTRY_SLIPS);
  rows.sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { entrySlips: rows };
}

export async function localCreateEntrySlip(
  payload: EntrySlipPayload
): Promise<{ entrySlip: EntrySlip }> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<EntrySlip>(db, STORE_ENTRY_SLIPS);
  const now = new Date().toISOString();
  const entryDate = (payload.entryDate || now.slice(0, 10)).trim();
  let beNumber = (payload.beNumber || '').trim().toUpperCase();
  if (!beNumber || existing.some((e) => e.beNumber === beNumber)) {
    beNumber = generateMonthlyDocNumber('BE', existing.map((e) => e.beNumber), entryDate);
  }
  const quantity = Math.max(1, Math.floor(Number(payload.quantity) || 1));
  const unitCost = Math.max(0, Math.round((Number(payload.unitCost) || 0) * 100) / 100);
  const productId = (payload.productId || '').trim();
  let productCode = (payload.productCode || '').trim();
  let productName = (payload.productName || '').trim();
  if (productId) {
    const allProds = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
    const matched = allProds.find((p) => p.id === productId);
    if (matched) {
      if (!productCode) productCode = matched.code;
      if (!productName) productName = matched.name;
      if (payload.incrementStock) {
        const nextQty = Math.max(0, matched.quantity + quantity);
        await putInStore(db, STORE_PRODUCTS, {
          ...matched,
          quantity: nextQty,
          updatedAt: now,
        });
      }
    }
  }
  const entrySlip: EntrySlip = {
    id: crypto.randomUUID ? crypto.randomUUID() : `be-${Date.now()}`,
    beNumber,
    entryDate,
    supplierId: (payload.supplierId || '').trim(),
    supplierName: (payload.supplierName || '').trim(),
    devisNumber: (payload.devisNumber || '').trim(),
    bcNumber: (payload.bcNumber || '').trim(),
    warehouseId: (payload.warehouseId || '').trim(),
    warehouseName: (payload.warehouseName || '').trim(),
    productId,
    productCode,
    productName,
    quantity,
    unitCost,
    totalCost: Math.round(quantity * unitCost * 100) / 100,
    notes: (payload.notes || '').trim(),
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_ENTRY_SLIPS, entrySlip);
  return { entrySlip };
}

export async function localDeleteEntrySlip(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_ENTRY_SLIPS, id);
  await appendLocalTombstone(db, 'entrySlips', id);
}

export async function localListExitSlips(): Promise<{ exitSlips: ExitSlip[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<ExitSlip>(db, STORE_EXIT_SLIPS);
  rows.sort((a, b) => (b.exitDate || '').localeCompare(a.exitDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { exitSlips: rows };
}

export async function localCreateExitSlip(
  payload: ExitSlipPayload
): Promise<{ exitSlip: ExitSlip; summary: InventorySummary }> {
  const db = await openWritableDb();
  const allProducts = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const existing = await getAllFromStore<ExitSlip>(db, STORE_EXIT_SLIPS);
  const now = new Date().toISOString();
  const exitDate = (payload.exitDate || now.slice(0, 10)).trim();

  const sourceWh = warehouses.find((w) => w.id === payload.sourceWarehouseId);
  const targetWh = warehouses.find((w) => w.id === payload.targetWarehouseId);
  let bsNumber = (payload.bsNumber || '').trim().toUpperCase();
  if (!bsNumber || existing.some((e) => e.bsNumber === bsNumber)) {
    bsNumber = generateMonthlyDocNumber('BS', existing.map((e) => e.bsNumber), exitDate);
  }

  for (const item of payload.items || []) {
    const prod = allProducts.find((p) => p.id === item.productId);
    if (!prod) throw new Error('Product not found');
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    if (prod.quantity < qty) throw new Error('OUT_OF_STOCK');
    if (targetWh) {
      await putInStore(db, STORE_PRODUCTS, {
        ...prod,
        warehouseId: targetWh.id,
        warehouseName: targetWh.name,
        updatedAt: now,
      });
    } else {
      await putInStore(db, STORE_PRODUCTS, {
        ...prod,
        quantity: Math.max(0, prod.quantity - qty),
        updatedAt: now,
      });
    }
  }

  const exitSlip: ExitSlip = {
    id: crypto.randomUUID ? crypto.randomUUID() : `bs-${Date.now()}`,
    bsNumber,
    exitDate,
    bcNumber: (payload.bcNumber || '').trim(),
    sourceWarehouseId: sourceWh?.id || payload.sourceWarehouseId || '',
    sourceWarehouseName: sourceWh?.name || '',
    targetWarehouseId: targetWh?.id || '',
    targetWarehouseName: targetWh?.name || (payload.clientLabel || '').trim(),
    clientLabel: (payload.clientLabel || (targetWh ? `Entrepôts ${targetWh.name}` : '')).trim(),
    items: payload.items || [],
    notes: (payload.notes || '').trim(),
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_EXIT_SLIPS, exitSlip);
  const refreshed = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  return { exitSlip, summary: computeSummary(refreshed) };
}

export async function localDeleteExitSlip(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_EXIT_SLIPS, id);
  await appendLocalTombstone(db, 'exitSlips', id);
}

export async function localListCashVouchers(): Promise<{ cashVouchers: CashVoucher[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<CashVoucher>(db, STORE_CASH_VOUCHERS);
  rows.sort((a, b) => (b.voucherDate || '').localeCompare(a.voucherDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { cashVouchers: rows };
}

export async function localCreateCashVoucher(
  payload: CashVoucherPayload
): Promise<{ cashVoucher: CashVoucher }> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<CashVoucher>(db, STORE_CASH_VOUCHERS);
  const now = new Date().toISOString();
  const voucherDate = (payload.voucherDate || now.slice(0, 10)).trim();
  let bcssNumber = (payload.bcssNumber || '').trim().toUpperCase();
  if (!bcssNumber || existing.some((v) => v.bcssNumber === bcssNumber)) {
    bcssNumber = generateMonthlyDocNumber('BCSS', existing.map((v) => v.bcssNumber), voucherDate);
  }
  const items = (payload.items || []).map((it) => {
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const amount = Math.max(0, Math.round((Number(it.amount) || 0) * 100) / 100);
    return {
      quantity: qty,
      designation: it.designation.trim(),
      amount,
      total: Math.round(qty * amount * 100) / 100,
    };
  });
  const totalAmount = Math.round(items.reduce((s, x) => s + x.total, 0) * 100) / 100;
  const cashVoucher: CashVoucher = {
    id: crypto.randomUUID ? crypto.randomUUID() : `bcss-${Date.now()}`,
    bcssNumber,
    voucherDate,
    direction: payload.direction === 'in' ? 'in' : 'out',
    category: payload.category || 'other',
    items,
    totalAmount,
    notes: (payload.notes || '').trim(),
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_CASH_VOUCHERS, cashVoucher);
  return { cashVoucher };
}

export async function localDeleteCashVoucher(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_CASH_VOUCHERS, id);
  await appendLocalTombstone(db, 'cashVouchers', id);
}

export async function localListCreditSlips(): Promise<{ creditSlips: CreditSlip[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS);
  rows.sort((a, b) => (b.slipDate || '').localeCompare(a.slipDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { creditSlips: rows };
}

export async function localCreateCreditSlip(
  payload: CreditSlipPayload
): Promise<{ creditSlip: CreditSlip; summary: InventorySummary }> {
  const db = await openWritableDb();
  const customer = await getFromStore<Customer>(db, STORE_CUSTOMERS, payload.customerId);
  if (!customer) throw new Error('Customer not found');
  if (!customer.creditEnabled && (customer.creditLimitMad || 0) <= 0) {
    throw new Error('CREDIT_NOT_AUTHORIZED');
  }

  const allProducts = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const existingSlips = await getAllFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS);
  const now = new Date().toISOString();
  const slipDate = (payload.slipDate || now.slice(0, 10)).trim();

  const resolvedItems = (payload.items || []).map((item) => {
    const prod = allProducts.find((p) => p.id === item.productId);
    if (!prod) throw new Error('Product not found');
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    if (prod.quantity < qty) throw new Error('OUT_OF_STOCK');
    const unitPrice = Math.max(0, Number(item.unitPrice) || prod.sellingPrice);
    return {
      product: prod,
      unit: (item.unit || 'u').trim(),
      quantity: qty,
      unitPrice,
      totalPrice: Math.round(qty * unitPrice * 100) / 100,
      purchasePrice: (Number(prod.referencePrice) || 0) + (Number(prod.expenses) || 0),
    };
  });

  for (const entry of resolvedItems) {
    await putInStore(db, STORE_PRODUCTS, {
      ...entry.product,
      quantity: Math.max(0, entry.product.quantity - entry.quantity),
      updatedAt: now,
    });
  }

  let bcrtNumber = (payload.bcrtNumber || '').trim().toUpperCase();
  if (!bcrtNumber || existingSlips.some((s) => s.bcrtNumber === bcrtNumber)) {
    bcrtNumber = generateMonthlyDocNumber('BCRT', existingSlips.map((s) => s.bcrtNumber), slipDate);
  }
  const totalAmount = Math.round(resolvedItems.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
  const creditSlip: CreditSlip = {
    id: crypto.randomUUID ? crypto.randomUUID() : `bcrt-${Date.now()}`,
    bcrtNumber,
    slipDate,
    clientOrderNumber: (payload.clientOrderNumber || '').trim(),
    customerId: customer.id,
    customerName: customer.name,
    customerAddress: [customer.address, customer.city].filter(Boolean).join(', '),
    customerPhone: customer.phone || '',
    items: resolvedItems.map((e) => ({
      productId: e.product.id,
      productCode: e.product.code,
      productName: e.product.name,
      unit: e.unit,
      quantity: e.quantity,
      returnedQuantity: 0,
      unitPrice: e.unitPrice,
      totalPrice: e.totalPrice,
      purchasePrice: e.purchasePrice,
    })),
    totalAmount,
    returnedAmount: 0,
    convertedInvoiceId: '',
    convertedInvoiceNumber: '',
    notes: (payload.notes || '').trim(),
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_CREDIT_SLIPS, creditSlip);

  const txRow: CustomerCreditTransaction = {
    id: crypto.randomUUID ? crypto.randomUUID() : `ctx-${Date.now()}`,
    customerId: customer.id,
    txType: 'loan',
    amount: totalAmount,
    txDate: slipDate,
    paymentMethod: 'credit',
    reference: bcrtNumber,
    notes: payload.notes || `Bon de crédit ${bcrtNumber}`,
    createdAt: now,
  };
  await putInStore<Customer>(db, STORE_CUSTOMERS, {
    ...customer,
    updatedAt: now,
    creditTransactions: [txRow, ...(customer.creditTransactions || [])],
  });

  const refreshed = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  return { creditSlip, summary: computeSummary(refreshed) };
}

export async function localConvertCreditSlipsToInvoice(payload: {
  customerId: string;
  creditSlipIds?: string[];
  startDate?: string;
  endDate?: string;
  paymentMethod?: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentInstruments?: PosSaleInstrumentInput[];
  saleDate?: string;
  notes?: string;
}): Promise<{ invoice: PosInvoice; creditSlips: CreditSlip[] }> {
  const db = await openWritableDb();
  const customer = await getFromStore<Customer>(db, STORE_CUSTOMERS, payload.customerId);
  if (!customer) throw new Error('Customer not found');
  const allSlips = await getAllFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS);
  const allInvoices = await getAllFromStore<PosInvoice>(db, STORE_INVOICES);
  const idSet = payload.creditSlipIds?.length ? new Set(payload.creditSlipIds) : null;

  const eligible = allSlips.filter((s) => {
    if (s.customerId !== payload.customerId || s.convertedInvoiceId) return false;
    if (idSet && !idSet.has(s.id)) return false;
    if (payload.startDate && s.slipDate < payload.startDate) return false;
    if (payload.endDate && s.slipDate > payload.endDate) return false;
    return Math.max(0, s.totalAmount - s.returnedAmount) > 0;
  });
  if (eligible.length === 0) throw new Error('NO_ELIGIBLE_CREDIT_SLIPS');

  const invoiceItems: PosInvoiceItem[] = [];
  for (const slip of eligible) {
    for (const item of slip.items) {
      const netQty = Math.max(0, item.quantity - (item.returnedQuantity || 0));
      if (netQty <= 0) continue;
      invoiceItems.push({
        productId: item.productId,
        productCode: item.productCode,
        productName: item.productName,
        quantity: netQty,
        unitPrice: item.unitPrice,
        discountPercent: 0,
        totalPrice: Math.round(netQty * item.unitPrice * 100) / 100,
        purchasePrice: item.purchasePrice,
      });
    }
  }
  if (invoiceItems.length === 0) throw new Error('ALL_ITEMS_RETURNED');

  const now = new Date().toISOString();
  const saleDate = (payload.saleDate || now.slice(0, 10)).trim();
  const invoiceNumber = generateMonthlyDocNumber(
    'FAC',
    allInvoices.map((i) => i.invoiceNumber),
    saleDate
  );
  const totalQuantity = invoiceItems.reduce((s, i) => s + i.quantity, 0);
  const grandTotal = Math.round(invoiceItems.reduce((s, i) => s + i.totalPrice, 0) * 100) / 100;
  const totalCost = invoiceItems.reduce((s, i) => s + i.purchasePrice * i.quantity, 0);
  const payMethod = payload.paymentMethod || 'credit';
  const cleanBreakdown: PosPaymentSplit[] =
    payMethod === 'mixed' && Array.isArray(payload.paymentBreakdown) && payload.paymentBreakdown.length > 0
      ? payload.paymentBreakdown
          .filter((b) => b && b.method && Number(b.amount) > 0)
          .map((b) => ({ method: b.method, amount: Math.round(Number(b.amount) * 100) / 100 }))
      : [
          {
            method: payMethod !== 'mixed' ? payMethod : 'credit',
            amount: grandTotal,
          },
        ];
  const slipNumbers = eligible.map((s) => s.bcrtNumber).join(', ');
  const invoice: PosInvoice = {
    id: crypto.randomUUID ? crypto.randomUUID() : `inv-${Date.now()}`,
    invoiceNumber,
    documentType: 'facture',
    blNumber: slipNumbers,
    productId: invoiceItems[0].productId,
    productCode: invoiceItems.map((i) => i.productCode).join(', '),
    productName: invoiceItems.length === 1 ? invoiceItems[0].productName : `${invoiceItems[0].productName} (+${invoiceItems.length - 1})`,
    category: '',
    warehouseId: '',
    warehouseName: '',
    items: invoiceItems,
    customerId: customer.id,
    customerName: customer.name,
    customerAddress: [customer.address, customer.city].filter(Boolean).join(', '),
    customerPhone: customer.phone || '',
    quantity: totalQuantity,
    unitPrice: totalQuantity > 0 ? Math.round((grandTotal / totalQuantity) * 100) / 100 : 0,
    totalPrice: grandTotal,
    purchasePrice: totalQuantity > 0 ? Math.round((totalCost / totalQuantity) * 100) / 100 : 0,
    paymentMethod: payMethod,
    paymentBreakdown: cleanBreakdown,
    convertedCreditSlipIds: eligible.map((s) => s.id),
    saleDate,
    notes: payload.notes || `Regroupement crédit: ${slipNumbers}`,
    printCount: 0,
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_INVOICES, invoice);

  for (const s of eligible) {
    await putInStore(db, STORE_CREDIT_SLIPS, {
      ...s,
      convertedInvoiceId: invoice.id,
      convertedInvoiceNumber: invoiceNumber,
    });
  }

  await syncLocalLinkedPaymentInstruments(db, {
    sourceType: 'pos_invoice',
    sourceId: invoice.id,
    direction: 'incoming',
    partyRole: 'client',
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    blNumber: slipNumbers,
    customerId: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone || '',
    defaultDate: saleDate,
    notes: invoice.notes,
    paymentMethod: payMethod,
    paymentBreakdown: cleanBreakdown,
    totalAmountMad: grandTotal,
    explicitInstruments: sanitizeLocalInstrumentInputs(payload.paymentInstruments),
    includeCard: true,
    now,
  });

  const updatedSlips = await getAllFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS);
  return { invoice, creditSlips: updatedSlips };
}

export async function localDeleteCreditSlip(id: string): Promise<void> {
  const db = await openWritableDb();
  const slip = await getFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS, id);
  if (!slip) return;
  const now = new Date().toISOString();
  for (const item of slip.items || []) {
    const netRestore = Math.max(0, item.quantity - (item.returnedQuantity || 0));
    if (netRestore <= 0) continue;
    const prod = await getFromStore<Product>(db, STORE_PRODUCTS, item.productId);
    if (prod) {
      await putInStore(db, STORE_PRODUCTS, {
        ...prod,
        quantity: (Number(prod.quantity) || 0) + netRestore,
        updatedAt: now,
      });
    }
  }
  await deleteFromStore(db, STORE_CREDIT_SLIPS, id);
  await appendLocalTombstone(db, 'creditSlips', id);
}

export async function localListSalesQuotes(): Promise<{ salesQuotes: SalesQuote[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<SalesQuote>(db, STORE_SALES_QUOTES);
  rows.sort((a, b) => (b.quoteDate || '').localeCompare(a.quoteDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { salesQuotes: rows };
}

export async function localCreateSalesQuote(
  payload: SalesQuotePayload
): Promise<{ salesQuote: SalesQuote }> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<SalesQuote>(db, STORE_SALES_QUOTES);
  const now = new Date().toISOString();
  const quoteDate = (payload.quoteDate || now.slice(0, 10)).trim();
  let quoteNumber = (payload.quoteNumber || '').trim().toUpperCase();
  if (!quoteNumber || existing.some((q) => q.quoteNumber === quoteNumber)) {
    quoteNumber = generateMonthlyDocNumber('D', existing.map((q) => q.quoteNumber), quoteDate);
  }
  const items = (payload.items || []).map((it) => {
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
    const discountPercent = Math.max(0, Math.min(100, Number(it.discountPercent) || 0));
    return {
      ...it,
      unit: it.unit || 'u',
      quantity: qty,
      unitPrice,
      discountPercent,
      totalPrice: Math.round(qty * unitPrice * (1 - discountPercent / 100) * 100) / 100,
    };
  });
  const totalPrice = Math.round(items.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
  let customerName = (payload.customerName || '').trim();
  let customerAddress = (payload.customerAddress || '').trim();
  let customerPhone = (payload.customerPhone || '').trim();
  if (payload.customerId) {
    const cust = await getFromStore<Customer>(db, STORE_CUSTOMERS, payload.customerId);
    if (cust) {
      if (!customerName) customerName = cust.name;
      if (!customerPhone) customerPhone = cust.phone;
      if (!customerAddress) customerAddress = [cust.address, cust.city].filter(Boolean).join(', ');
    }
  }
  const salesQuote: SalesQuote = {
    id: crypto.randomUUID ? crypto.randomUUID() : `dev-${Date.now()}`,
    quoteNumber,
    quoteDate,
    customerId: (payload.customerId || '').trim(),
    customerName,
    customerAddress,
    customerPhone,
    items,
    totalPrice,
    notes: (payload.notes || '').trim(),
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_SALES_QUOTES, salesQuote);
  return { salesQuote };
}

export async function localDeleteSalesQuote(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_SALES_QUOTES, id);
  await appendLocalTombstone(db, 'salesQuotes', id);
}

export async function localListReturnSlips(): Promise<{ returnSlips: ReturnSlip[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<ReturnSlip>(db, STORE_RETURN_SLIPS);
  rows.sort((a, b) => (b.returnDate || '').localeCompare(a.returnDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { returnSlips: rows };
}

export async function localCreateReturnSlip(
  payload: ReturnSlipPayload
): Promise<{ returnSlip: ReturnSlip; summary: InventorySummary }> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<ReturnSlip>(db, STORE_RETURN_SLIPS);
  const allProducts = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  const returnType: ReturnSlipType = payload.returnType || 'retour';
  const now = new Date().toISOString();
  const returnDate = (payload.returnDate || now.slice(0, 10)).trim();
  const prefix = returnType === 'retour_credit' ? 'BRC' : returnType === 'avoir' ? 'BAV' : 'BR';
  const returnNumber = generateMonthlyDocNumber(
    prefix,
    existing.filter((r) => r.returnType === returnType).map((r) => r.returnNumber),
    returnDate
  );

  let sourceDocNumber = '';
  let customerId = '';
  let customerName = '';
  let customerAddress = '';
  let customerPhone = '';
  let creditSlip: CreditSlip | undefined;

  if (returnType === 'retour_credit') {
    creditSlip = await getFromStore<CreditSlip>(db, STORE_CREDIT_SLIPS, payload.sourceDocumentId);
    if (!creditSlip) throw new Error('Source BCRT not found');
    sourceDocNumber = creditSlip.bcrtNumber;
    customerId = creditSlip.customerId;
    customerName = creditSlip.customerName;
    customerAddress = creditSlip.customerAddress;
    customerPhone = creditSlip.customerPhone;
  } else {
    const inv = await getFromStore<PosInvoice>(db, STORE_INVOICES, payload.sourceDocumentId);
    if (!inv) throw new Error('Source document not found');
    sourceDocNumber = inv.invoiceNumber;
    customerId = inv.customerId;
    customerName = inv.customerName;
    customerAddress = inv.customerAddress || '';
    customerPhone = inv.customerPhone;
  }

  const items = (payload.items || []).map((it) => {
    const prod = allProducts.find((p) => p.id === it.productId);
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const unitPrice = Math.max(0, Number(it.unitPrice) || prod?.sellingPrice || 0);
    return {
      productId: it.productId,
      productCode: prod?.code || '',
      productName: prod?.name || '',
      unit: (it.unit || 'u').trim(),
      quantity: qty,
      unitPrice,
      totalPrice: Math.round(qty * unitPrice * 100) / 100,
    };
  });

  for (const item of items) {
    const prod = allProducts.find((p) => p.id === item.productId);
    if (prod) {
      await putInStore(db, STORE_PRODUCTS, {
        ...prod,
        quantity: (Number(prod.quantity) || 0) + item.quantity,
        updatedAt: now,
      });
    }
  }

  const totalAmount = Math.round(items.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
  const returnSlip: ReturnSlip = {
    id: crypto.randomUUID ? crypto.randomUUID() : `ret-${Date.now()}`,
    returnNumber,
    returnType,
    returnDate,
    sourceDocumentId: payload.sourceDocumentId,
    sourceDocumentNumber: sourceDocNumber,
    customerId,
    customerName,
    customerAddress,
    customerPhone,
    items,
    totalAmount,
    notes: (payload.notes || '').trim(),
    createdAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_RETURN_SLIPS, returnSlip);

  if (returnType === 'retour_credit' && creditSlip) {
    const nextItems = creditSlip.items.map((line) => {
      const m = items.find((i) => i.productId === line.productId);
      if (!m) return line;
      return {
        ...line,
        returnedQuantity: Math.min(line.quantity, (line.returnedQuantity || 0) + m.quantity),
      };
    });
    await putInStore(db, STORE_CREDIT_SLIPS, {
      ...creditSlip,
      items: nextItems,
      returnedAmount: Math.min(creditSlip.totalAmount, Math.round((creditSlip.returnedAmount + totalAmount) * 100) / 100),
    });
    if (customerId) {
      const cust = await getFromStore<Customer>(db, STORE_CUSTOMERS, customerId);
      if (cust) {
        const repTx: CustomerCreditTransaction = {
          id: crypto.randomUUID ? crypto.randomUUID() : `ctx-${Date.now()}`,
          customerId,
          txType: 'repayment',
          amount: totalAmount,
          txDate: returnDate,
          paymentMethod: 'other',
          reference: returnNumber,
          notes: `Retour crédit ${returnNumber} (${sourceDocNumber})`,
          createdAt: now,
        };
        await putInStore<Customer>(db, STORE_CUSTOMERS, {
          ...cust,
          updatedAt: now,
          creditTransactions: [repTx, ...(cust.creditTransactions || [])],
        });
      }
    }
  }

  const refreshed = (await getAllFromStore<Product>(db, STORE_PRODUCTS)).map(normalizeProductRecord);
  return { returnSlip, summary: computeSummary(refreshed) };
}

export async function localDeleteReturnSlip(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_RETURN_SLIPS, id);
  await appendLocalTombstone(db, 'returnSlips', id);
}

// --- Local Shipments (Expédition) ---
export async function localListShipments(): Promise<{ shipments: ShippingSlip[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<ShippingSlip>(db, STORE_SHIPMENTS);
  rows.sort((a, b) => (b.shipDate || '').localeCompare(a.shipDate || '') || b.createdAt.localeCompare(a.createdAt));
  return { shipments: rows };
}

export async function localCreateShipment(payload: ShippingSlipPayload): Promise<{ shipment: ShippingSlip }> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<ShippingSlip>(db, STORE_SHIPMENTS);
  const now = new Date().toISOString();
  const shipDate = (payload.shipDate || now.slice(0, 10)).trim();
  const shippingNumber =
    (payload.shippingNumber || '').trim() ||
    generateMonthlyDocNumber(
      'EXP',
      existing.map((s) => s.shippingNumber),
      shipDate
    );
  const shipment: ShippingSlip = {
    id: crypto.randomUUID ? crypto.randomUUID() : `exp-${Date.now()}`,
    shippingNumber,
    shippingMethod: payload.shippingMethod || 'transport_company',
    carrierDetails: (payload.carrierDetails || '').trim(),
    recipientName: payload.recipientName.trim(),
    recipientAddress: (payload.recipientAddress || '').trim(),
    recipientPhone: (payload.recipientPhone || '').trim(),
    trackingNumber: (payload.trackingNumber || '').trim(),
    productId: (payload.productId || '').trim(),
    productCode: (payload.productCode || '').trim(),
    productName: (payload.productName || '').trim(),
    invoiceId: (payload.invoiceId || '').trim(),
    blNumber: (payload.blNumber || '').trim(),
    includeQrCode: payload.includeQrCode !== false,
    qrTargetUrl: (payload.qrTargetUrl || '').trim(),
    shipDate,
    status: payload.status || 'pending',
    notes: (payload.notes || '').trim(),
    createdAt: now,
    updatedAt: now,
    ...getLocalAuditStamp(),
  };
  await putInStore(db, STORE_SHIPMENTS, shipment);
  return { shipment };
}

export async function localUpdateShipment(
  id: string,
  payload: Partial<ShippingSlipPayload>
): Promise<{ shipment: ShippingSlip }> {
  const db = await openWritableDb();
  const existing = await getFromStore<ShippingSlip>(db, STORE_SHIPMENTS, id);
  if (!existing) throw new Error('Shipment not found');
  const updated: ShippingSlip = {
    ...existing,
    shippingMethod: payload.shippingMethod ?? existing.shippingMethod,
    carrierDetails:
      payload.carrierDetails !== undefined ? payload.carrierDetails.trim() : existing.carrierDetails,
    recipientName:
      payload.recipientName !== undefined && payload.recipientName.trim()
        ? payload.recipientName.trim()
        : existing.recipientName,
    recipientAddress:
      payload.recipientAddress !== undefined
        ? payload.recipientAddress.trim()
        : existing.recipientAddress,
    recipientPhone:
      payload.recipientPhone !== undefined ? payload.recipientPhone.trim() : existing.recipientPhone,
    trackingNumber:
      payload.trackingNumber !== undefined ? payload.trackingNumber.trim() : existing.trackingNumber,
    productId: payload.productId !== undefined ? payload.productId.trim() : existing.productId,
    productCode: payload.productCode !== undefined ? payload.productCode.trim() : existing.productCode,
    productName: payload.productName !== undefined ? payload.productName.trim() : existing.productName,
    invoiceId: payload.invoiceId !== undefined ? payload.invoiceId.trim() : existing.invoiceId,
    blNumber: payload.blNumber !== undefined ? payload.blNumber.trim() : existing.blNumber,
    includeQrCode:
      payload.includeQrCode !== undefined ? payload.includeQrCode : existing.includeQrCode,
    qrTargetUrl: payload.qrTargetUrl !== undefined ? payload.qrTargetUrl.trim() : existing.qrTargetUrl,
    shipDate: payload.shipDate !== undefined && payload.shipDate.trim() ? payload.shipDate.trim() : existing.shipDate,
    status: payload.status ?? existing.status,
    notes: payload.notes !== undefined ? payload.notes.trim() : existing.notes,
    updatedAt: new Date().toISOString(),
  };
  await putInStore(db, STORE_SHIPMENTS, updated);
  return { shipment: updated };
}

export async function localDeleteShipment(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_SHIPMENTS, id);
  await appendLocalTombstone(db, 'shippingSlips', id);
}

// --- Local Multi-Branch, Multi-User & Admin Protection (Capacitor / Offline fallback) ---

async function hashLocalSecret(
  plain: string,
  saltHex?: string
): Promise<{ hash: string; salt: string }> {
  const saltBytes = saltHex
    ? new Uint8Array(saltHex.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) || [])
    : crypto.getRandomValues(new Uint8Array(16));
  const salt = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(plain),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const hash = Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { hash, salt };
}

async function verifyLocalSecret(
  plain: string,
  expectedHash: string,
  salt: string
): Promise<boolean> {
  if (!plain || !expectedHash || !salt) return false;
  const derived = await hashLocalSecret(plain, salt);
  if (derived.hash.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.hash.length; i += 1) {
    diff |= derived.hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

function generateLocalRecoveryKey(): string {
  return generateOfflineRecoveryKey();
}

const LOCAL_RECOVER_GUARD_KEY = 'ga_local_recover_guard_v1';

interface LocalRateGuardError extends Error {
  retryAfterSeconds?: number;
}

function assertLocalRecoverNotLocked(): void {
  try {
    const raw = localStorage.getItem(LOCAL_RECOVER_GUARD_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { failedCount?: number; lockedUntilMs?: number };
    const now = Date.now();
    if (parsed.lockedUntilMs && parsed.lockedUntilMs > now) {
      const err: LocalRateGuardError = new Error('RATE_LIMITED_LOCKOUT');
      err.retryAfterSeconds = Math.max(1, Math.ceil((parsed.lockedUntilMs - now) / 1000));
      throw err;
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'RATE_LIMITED_LOCKOUT') throw err;
  }
}

function recordLocalRecoverFailure(policy: SecurityPolicy): void {
  try {
    const raw = localStorage.getItem(LOCAL_RECOVER_GUARD_KEY);
    const parsed = raw ? (JSON.parse(raw) as { failedCount?: number; lockedUntilMs?: number }) : {};
    const nextCount = (Number(parsed.failedCount) || 0) + 1;
    const maxAttempts = Math.max(3, Number(policy.maxFailedAttempts) || 5);
    if (nextCount >= maxAttempts) {
      const lockMs = Math.max(1, Number(policy.lockoutMinutes) || 15) * 60_000;
      localStorage.setItem(
        LOCAL_RECOVER_GUARD_KEY,
        JSON.stringify({ failedCount: nextCount, lockedUntilMs: Date.now() + lockMs })
      );
    } else {
      localStorage.setItem(
        LOCAL_RECOVER_GUARD_KEY,
        JSON.stringify({ failedCount: nextCount, lockedUntilMs: 0 })
      );
    }
  } catch {
    // ignore storage errors
  }
}

function clearLocalRecoverFailures(): void {
  try {
    localStorage.removeItem(LOCAL_RECOVER_GUARD_KEY);
  } catch {
    // ignore
  }
}

function isLocalStrongPasswordValid(pwd: string, requireStrong: boolean): boolean {
  if (!requireStrong) return pwd.length >= 4;
  return pwd.length >= 8 && /[A-Za-z]/.test(pwd) && /\d/.test(pwd);
}

async function ensureDefaultLocalBranch(db: IDBDatabase): Promise<Branch> {
  const all = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  const def = all.find((b) => b.isDefault && b.isActive) || all.find((b) => b.isActive) || all[0];
  if (def) return def;
  const defWh = await ensureDefaultLocalWarehouse(db);
  const now = new Date().toISOString();
  const created: Branch = {
    id: crypto.randomUUID ? crypto.randomUUID() : `suc-${Date.now()}`,
    code: 'SUC0001',
    name: 'Succursale Principale',
    address: '',
    phone: '',
    managerName: '',
    warehouseId: defWh.id,
    warehouseName: defWh.name,
    notes: '',
    isActive: true,
    isDefault: true,
    createdAt: now,
    updatedAt: now,
  };
  await putInStore(db, STORE_BRANCHES, created);
  return created;
}

export async function localGetAuthStatus(): Promise<AuthSessionInfo> {
  const db = await openDb();
  const defBranch = await ensureDefaultLocalBranch(db);
  const branches = (await getAllFromStore<Branch>(db, STORE_BRANCHES))
    .filter((b) => b.isActive)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const usersRaw = (await getAllFromStore<AppUserBackupRecord>(db, STORE_USERS)).filter(
    (u) => u.isActive
  );
  const adminHash = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_hash'))?.value || '';
  const recoveryQuestion = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_recovery_question'))?.value || '';
  const adminConfigured = Boolean(adminHash);
  const vendorCtx = await getOrCreateLocalVendorContext(db);

  let activeUser: AppUser | null = null;
  if (localAuthState.authenticated && localAuthState.userId) {
    if (localAuthState.userId === 'admin') {
      activeUser = {
        id: 'admin',
        username: 'admin',
        fullName: localAuthState.userName || 'Administrateur',
        gender: 'male',
        isAdmin: true,
        isActive: true,
        defaultBranchId: localAuthState.branchId || defBranch.id,
        permissions: createFullPermissions(),
        createdAt: '',
        updatedAt: '',
      };
    } else {
      const matched = usersRaw.find((u) => u.id === localAuthState.userId);
      if (matched) {
        activeUser = {
          id: matched.id,
          username: matched.username,
          fullName: matched.fullName,
          gender: matched.gender,
          isAdmin: matched.isAdmin,
          isActive: matched.isActive,
          defaultBranchId: matched.defaultBranchId,
          permissions: normalizeUserPermissions(matched.permissions, matched.isAdmin),
          createdAt: matched.createdAt,
          updatedAt: matched.updatedAt,
        };
      }
    }
  }

  const license = await evaluateLocalLicenseState(db);

  return {
    adminConfigured,
    adminRecoveryQuestion: recoveryQuestion,
    multiUserActive: usersRaw.length > 0,
    authenticated: localAuthState.authenticated,
    adminUnlocked: localAuthState.adminUnlocked || !adminConfigured,
    activeUser,
    activeBranchId: localAuthState.branchId || defBranch.id,
    activeBranchName: localAuthState.branchName || defBranch.name,
    branches,
    usersSummary: usersRaw.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      gender: u.gender,
      defaultBranchId: u.defaultBranchId || defBranch.id,
      isAdmin: u.isAdmin,
    })),
    installId: vendorCtx.installId,
    edition: vendorCtx.edition,
    vendorRecoveryConfigured: Boolean(vendorCtx.gapub),
    vendorRecoveryPublicKey: vendorCtx.gapub,
    vendorRecoveryFingerprint: vendorCtx.fingerprint,
    vendorPublicKeyPinnedByEnv: vendorCtx.pinnedByEnv,
    vendorSupportWhatsapp: vendorCtx.supportWhatsapp,
    license,
  };
}

export async function localAdminSetup(payload: {
  password: string;
  recoveryQuestion: string;
  recoveryAnswer: string;
}): Promise<{ ok: true; token: string; recoveryKey: string; auth: AuthSessionInfo }> {
  const db = await openDb();
  const defBranch = await ensureDefaultLocalBranch(db);
  const pwd = await hashLocalSecret(payload.password);
  const ans = await hashLocalSecret(normalizeRecoveryAnswer(payload.recoveryAnswer));
  const recoveryKey = generateLocalRecoveryKey();
  const rKeyHash = await hashLocalSecret(recoveryKey.toUpperCase());

  await putInStore(db, STORE_SETTINGS, { key: 'admin_password_hash', value: pwd.hash });
  await putInStore(db, STORE_SETTINGS, { key: 'admin_password_salt', value: pwd.salt });
  await putInStore(db, STORE_SETTINGS, {
    key: 'admin_recovery_question',
    value: payload.recoveryQuestion.trim(),
  });
  await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_answer_hash', value: ans.hash });
  await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_answer_salt', value: ans.salt });
  await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_key_hash', value: rKeyHash.hash });
  await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_key_salt', value: rKeyHash.salt });

  localAuthState = {
    authenticated: true,
    userId: localAuthState.userId || 'admin',
    userName: localAuthState.userName || 'Administrateur',
    isAdmin: localAuthState.userId ? localAuthState.isAdmin : true,
    adminUnlocked: true,
    branchId: localAuthState.branchId || defBranch.id,
    branchName: localAuthState.branchName || defBranch.name,
  };
  return {
    ok: true,
    token: 'local-session',
    recoveryKey,
    auth: await localGetAuthStatus(),
  };
}

export async function localAdminUnlock(
  password: string
): Promise<{ ok: true; token: string; auth: AuthSessionInfo }> {
  const db = await openDb();
  const hash = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_hash'))?.value || '';
  const salt = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_salt'))?.value || '';
  if (!(await verifyLocalSecret(password, hash, salt))) {
    throw new Error('INVALID_ADMIN_PASSWORD');
  }
  const defBranch = await ensureDefaultLocalBranch(db);
  localAuthState = {
    authenticated: true,
    userId: localAuthState.userId || 'admin',
    userName: localAuthState.userName || 'Administrateur',
    isAdmin: localAuthState.userId ? localAuthState.isAdmin : true,
    adminUnlocked: true,
    branchId: localAuthState.branchId || defBranch.id,
    branchName: localAuthState.branchName || defBranch.name,
  };
  return { ok: true, token: 'local-session', auth: await localGetAuthStatus() };
}

export async function localAdminLogin(
  password: string,
  branchId?: string
): Promise<{ ok: true; token: string; auth: AuthSessionInfo }> {
  const db = await openDb();
  const hash = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_hash'))?.value || '';
  const salt = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_salt'))?.value || '';
  if (!(await verifyLocalSecret(password, hash, salt))) {
    throw new Error('INVALID_ADMIN_PASSWORD');
  }
  const defBranch = await ensureDefaultLocalBranch(db);
  const branches = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  const target = (branchId && branches.find((b) => b.id === branchId && b.isActive)) || defBranch;
  localAuthState = {
    authenticated: true,
    userId: 'admin',
    userName: 'Administrateur',
    isAdmin: true,
    adminUnlocked: true,
    branchId: target.id,
    branchName: target.name,
  };
  return { ok: true, token: 'local-session', auth: await localGetAuthStatus() };
}

export async function localAdminLock(): Promise<{ ok: true; token: string; auth: AuthSessionInfo }> {
  localAuthState = { ...localAuthState, adminUnlocked: false };
  return { ok: true, token: 'local-session', auth: await localGetAuthStatus() };
}

export async function localAdminRecover(payload: {
  method: 'security_question' | 'recovery_key';
  answer?: string;
  recoveryKey?: string;
  newPassword: string;
}): Promise<{ ok: true; token: string; recoveryKey: string; auth: AuthSessionInfo }> {
  assertLocalRecoverNotLocked();
  const db = await openDb();
  const policy = await readLocalSecurityPolicy(db);
  if (payload.newPassword.length < 4) {
    throw new Error('PASSWORD_TOO_SHORT');
  }
  if (!isLocalStrongPasswordValid(payload.newPassword, policy.requireStrongPasswords)) {
    throw new Error('WEAK_PASSWORD');
  }

  let ok = false;
  if (payload.method === 'recovery_key') {
    ok = await verifyLocalSecret(
      normalizeOfflineRecoveryKey(payload.recoveryKey || ''),
      (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_recovery_key_hash'))?.value || '',
      (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_recovery_key_salt'))?.value || ''
    );
  } else {
    ok = await verifyLocalSecret(
      normalizeRecoveryAnswer(payload.answer || ''),
      (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_recovery_answer_hash'))?.value || '',
      (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_recovery_answer_salt'))?.value || ''
    );
  }
  if (!ok) {
    recordLocalRecoverFailure(policy);
    throw new Error('INVALID_RECOVERY_PROOF');
  }

  clearLocalRecoverFailures();
  const pwd = await hashLocalSecret(payload.newPassword);
  const newRecoveryKey = generateLocalRecoveryKey();
  const keyHash = await hashLocalSecret(newRecoveryKey.toUpperCase());
  await Promise.all([
    putInStore(db, STORE_SETTINGS, { key: 'admin_password_hash', value: pwd.hash }),
    putInStore(db, STORE_SETTINGS, { key: 'admin_password_salt', value: pwd.salt }),
    putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_key_hash', value: keyHash.hash }),
    putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_key_salt', value: keyHash.salt }),
    putInStore(db, STORE_SETTINGS, { key: 'vendor_active_challenge_hash', value: '' }),
    putInStore(db, STORE_SETTINGS, { key: 'vendor_active_challenge_exp', value: '' }),
    putInStore(db, STORE_SETTINGS, { key: 'vendor_active_challenge_edition', value: '' }),
  ]);

  const defBranch = await ensureDefaultLocalBranch(db);
  localAuthState = {
    authenticated: true,
    userId: 'admin',
    userName: 'Administrateur',
    isAdmin: true,
    adminUnlocked: true,
    branchId: localAuthState.branchId || defBranch.id,
    branchName: localAuthState.branchName || defBranch.name,
  };
  return { ok: true, token: 'local-session', recoveryKey: newRecoveryKey, auth: await localGetAuthStatus() };
}

export async function localCreateVendorChallenge(): Promise<{
  ok: true;
  challengeCode: string;
  edition: string;
  installId: string;
  expiresAt: string;
}> {
  assertLocalRecoverNotLocked();
  const db = await openDb();
  const adminHash = await getSettingVal(db, 'admin_password_hash');
  if (!adminHash) {
    throw new Error('ADMIN_NOT_CONFIGURED');
  }
  const vendorCtx = await getOrCreateLocalVendorContext(db);
  if (!vendorCtx.gapub) {
    throw new Error('VENDOR_RECOVERY_NOT_CONFIGURED');
  }
  const created = await createVendorRecoveryChallenge({
    edition: vendorCtx.edition,
    installId: vendorCtx.installId,
  });
  await Promise.all([
    setSettingVal(db, 'vendor_active_challenge_hash', created.nonceHash),
    setSettingVal(db, 'vendor_active_challenge_exp', String(created.exp)),
    setSettingVal(db, 'vendor_active_challenge_edition', created.edition),
  ]);
  return {
    ok: true,
    challengeCode: created.challengeCode,
    edition: created.edition,
    installId: created.installId,
    expiresAt: created.expiresAt,
  };
}

export async function localVendorRecover(payload: {
  unlockCode: string;
  newPassword: string;
}): Promise<{ ok: true; token: string; recoveryKey: string; auth: AuthSessionInfo }> {
  assertLocalRecoverNotLocked();
  const db = await openDb();
  const policy = await readLocalSecurityPolicy(db);
  const adminHash = await getSettingVal(db, 'admin_password_hash');
  if (!adminHash) {
    throw new Error('ADMIN_NOT_CONFIGURED');
  }
  const vendorCtx = await getOrCreateLocalVendorContext(db);
  if (!vendorCtx.gapub) {
    throw new Error('VENDOR_RECOVERY_NOT_CONFIGURED');
  }
  if (payload.newPassword.length < 4) {
    throw new Error('PASSWORD_TOO_SHORT');
  }
  if (!isLocalStrongPasswordValid(payload.newPassword, policy.requireStrongPasswords)) {
    throw new Error('WEAK_PASSWORD');
  }

  const [storedNonceHash, storedExpRaw, storedEdition] = await Promise.all([
    getSettingVal(db, 'vendor_active_challenge_hash'),
    getSettingVal(db, 'vendor_active_challenge_exp'),
    getSettingVal(db, 'vendor_active_challenge_edition'),
  ]);
  const storedExp = Number(storedExpRaw.trim() || '0');

  const verification = await verifyVendorUnlockCode({
    rawUnlockCode: payload.unlockCode || '',
    publicKeyInput: vendorCtx.gapub,
    storedEdition: storedEdition.trim() || vendorCtx.edition,
    storedInstallId: vendorCtx.installId,
    storedNonceHash: storedNonceHash.trim(),
    storedExp,
  });

  if (verification.ok === false) {
    recordLocalRecoverFailure(policy);
    throw new Error(verification.errorCode);
  }

  clearLocalRecoverFailures();
  const pwd = await hashLocalSecret(payload.newPassword);
  const newRecoveryKey = generateLocalRecoveryKey();
  const keyHash = await hashLocalSecret(newRecoveryKey.toUpperCase());
  await Promise.all([
    setSettingVal(db, 'admin_password_hash', pwd.hash),
    setSettingVal(db, 'admin_password_salt', pwd.salt),
    setSettingVal(db, 'admin_recovery_key_hash', keyHash.hash),
    setSettingVal(db, 'admin_recovery_key_salt', keyHash.salt),
    setSettingVal(db, 'vendor_active_challenge_hash', ''),
    setSettingVal(db, 'vendor_active_challenge_exp', ''),
    setSettingVal(db, 'vendor_active_challenge_edition', ''),
  ]);

  const defBranch = await ensureDefaultLocalBranch(db);
  localAuthState = {
    authenticated: true,
    userId: 'admin',
    userName: 'Administrateur',
    isAdmin: true,
    adminUnlocked: true,
    branchId: localAuthState.branchId || defBranch.id,
    branchName: localAuthState.branchName || defBranch.name,
  };
  return {
    ok: true,
    token: 'local-session',
    recoveryKey: newRecoveryKey,
    auth: await localGetAuthStatus(),
  };
}

export async function localUpdateVendorSettings(payload: {
  currentPassword?: string;
  publicKey?: string;
  edition?: string;
  supportWhatsapp?: string;
  remoteLicenseUrl?: string;
  trialDays?: number;
}): Promise<{ ok: true; auth: AuthSessionInfo; license: LicenseInfo }> {
  const db = await openDb();
  const hash = await getSettingVal(db, 'admin_password_hash');
  const salt = await getSettingVal(db, 'admin_password_salt');
  if (hash && !(await verifyLocalSecret(payload.currentPassword || '', hash, salt))) {
    throw new Error('INVALID_ADMIN_PASSWORD');
  }
  const [vendorCtx, remoteInfo] = await Promise.all([
    getOrCreateLocalVendorContext(db),
    getEffectiveLocalRemoteUrlInfo(db),
  ]);
  if (!vendorCtx.pinnedByEnv && typeof payload.publicKey === 'string') {
    const trimmedPub = payload.publicKey.trim();
    if (!trimmedPub) {
      await setSettingVal(db, 'vendor_recovery_public_key', '');
    } else {
      const parsed = await parseAndNormalizeVendorPublicKey(trimmedPub);
      if (!parsed) {
        throw new Error('INVALID_VENDOR_PUBLIC_KEY');
      }
      await setSettingVal(db, 'vendor_recovery_public_key', parsed.gapub);
    }
  }
  if (typeof payload.edition === 'string') {
    await setSettingVal(db, 'vendor_edition', sanitizeEditionLabel(payload.edition));
  }
  if (typeof payload.supportWhatsapp === 'string') {
    const cleanWa = payload.supportWhatsapp.replace(/[^0-9+]/g, '').slice(0, 24);
    await setSettingVal(db, 'vendor_support_whatsapp', cleanWa);
  }
  if (!remoteInfo.pinnedByEnv && typeof payload.remoteLicenseUrl === 'string') {
    const trimmedUrl = payload.remoteLicenseUrl.trim();
    await setSettingVal(
      db,
      'license_remote_url',
      trimmedUrl ? validateClientRemoteLicenseUrl(trimmedUrl) : ''
    );
  }
  if (payload.trialDays !== undefined && payload.trialDays !== null) {
    await setSettingVal(db, 'license_trial_days', String(clampTrialDays(payload.trialDays, 7)));
  }
  const [auth, license] = await Promise.all([
    localGetAuthStatus(),
    evaluateLocalLicenseState(db),
  ]);
  return { ok: true, auth, license };
}

export async function localUpdateVendorConfig(payload: {
  currentPassword?: string;
  publicKey?: string;
  edition?: string;
  supportWhatsapp?: string;
  remoteLicenseUrl?: string;
  trialDays?: number;
}): Promise<{ ok: true; auth: AuthSessionInfo; license: LicenseInfo }> {
  return localUpdateVendorSettings(payload);
}

export async function localAdminUpdate(payload: {
  currentPassword?: string;
  newPassword?: string;
  recoveryQuestion?: string;
  recoveryAnswer?: string;
  regenerateRecoveryKey?: boolean;
}): Promise<{ ok: true; recoveryKey?: string; auth: AuthSessionInfo }> {
  const db = await openWritableDb();
  if (payload.currentPassword) {
    const hash = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_hash'))?.value || '';
    const salt = (await getFromStore<{ key: string; value: string }>(db, STORE_SETTINGS, 'admin_password_salt'))?.value || '';
    if (hash && !(await verifyLocalSecret(payload.currentPassword, hash, salt))) {
      throw new Error('INVALID_ADMIN_PASSWORD');
    }
  }
  if (payload.newPassword && payload.newPassword.length >= 4) {
    const pwd = await hashLocalSecret(payload.newPassword);
    await putInStore(db, STORE_SETTINGS, { key: 'admin_password_hash', value: pwd.hash });
    await putInStore(db, STORE_SETTINGS, { key: 'admin_password_salt', value: pwd.salt });
  }
  if (payload.recoveryQuestion?.trim()) {
    await putInStore(db, STORE_SETTINGS, {
      key: 'admin_recovery_question',
      value: payload.recoveryQuestion.trim(),
    });
  }
  if (normalizeRecoveryAnswer(payload.recoveryAnswer || '')) {
    const ans = await hashLocalSecret(normalizeRecoveryAnswer(payload.recoveryAnswer || ''));
    await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_answer_hash', value: ans.hash });
    await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_answer_salt', value: ans.salt });
  }
  let recoveryKey: string | undefined;
  if (payload.regenerateRecoveryKey) {
    recoveryKey = generateLocalRecoveryKey();
    const keyHash = await hashLocalSecret(recoveryKey.toUpperCase());
    await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_key_hash', value: keyHash.hash });
    await putInStore(db, STORE_SETTINGS, { key: 'admin_recovery_key_salt', value: keyHash.salt });
  }
  return { ok: true, recoveryKey, auth: await localGetAuthStatus() };
}

export async function localLoginUser(payload: {
  userId?: string;
  username?: string;
  password: string;
  branchId?: string;
}): Promise<{ ok: true; token: string; auth: AuthSessionInfo }> {
  const db = await openDb();
  const users = await getAllFromStore<AppUserBackupRecord>(db, STORE_USERS);
  const needle = (payload.username || '').trim().toLowerCase();
  const matched = payload.userId
    ? users.find((u) => u.id === payload.userId && u.isActive)
    : users.find(
        (u) =>
          u.isActive &&
          (u.username.toLowerCase() === needle || u.fullName.toLowerCase() === needle)
      );
  if (
    !matched ||
    !(await verifyLocalSecret(payload.password, matched.passwordHash || '', matched.passwordSalt || ''))
  ) {
    throw new Error('INVALID_CREDENTIALS');
  }
  const defBranch = await ensureDefaultLocalBranch(db);
  const branches = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  const targetBranch =
    branches.find((b) => b.id === (payload.branchId || matched.defaultBranchId) && b.isActive) ||
    defBranch;
  localAuthState = {
    authenticated: true,
    userId: matched.id,
    userName: matched.fullName,
    isAdmin: matched.isAdmin,
    adminUnlocked: false,
    branchId: targetBranch.id,
    branchName: targetBranch.name,
  };
  return { ok: true, token: 'local-session', auth: await localGetAuthStatus() };
}

export async function localLogoutUser(): Promise<{ ok: true; auth: AuthSessionInfo }> {
  const db = await openDb();
  const defBranch = await ensureDefaultLocalBranch(db);
  localAuthState = {
    authenticated: false,
    userId: '',
    userName: '',
    isAdmin: false,
    adminUnlocked: false,
    branchId: defBranch.id,
    branchName: defBranch.name,
  };
  return { ok: true, auth: await localGetAuthStatus() };
}

export async function localSwitchBranch(
  branchId: string
): Promise<{ ok: true; auth: AuthSessionInfo }> {
  const db = await openDb();
  const branch = await getFromStore<Branch>(db, STORE_BRANCHES, branchId);
  if (!branch || !branch.isActive) throw new Error('Branch not found');
  localAuthState = {
    ...localAuthState,
    branchId: branch.id,
    branchName: branch.name,
  };
  return { ok: true, auth: await localGetAuthStatus() };
}

export async function localListBranches(): Promise<{ branches: Branch[] }> {
  const db = await openDb();
  await ensureDefaultLocalBranch(db);
  const rows = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  rows.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt));
  return { branches: rows };
}

export async function localCreateBranch(payload: BranchPayload): Promise<Branch> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const wh = payload.warehouseId ? warehouses.find((w) => w.id === payload.warehouseId) : undefined;
  const now = new Date().toISOString();
  if (payload.isDefault) {
    for (const b of existing) {
      if (b.isDefault) await putInStore(db, STORE_BRANCHES, { ...b, isDefault: false });
    }
  }
  const branch: Branch = {
    id: crypto.randomUUID ? crypto.randomUUID() : `suc-${Date.now()}`,
    code:
      payload.code?.trim().toUpperCase() ||
      `SUC${String(existing.length + 1).padStart(4, '0')}`,
    name: payload.name.trim(),
    address: (payload.address || '').trim(),
    phone: (payload.phone || '').trim(),
    managerName: (payload.managerName || '').trim(),
    warehouseId: wh?.id || '',
    warehouseName: wh?.name || '',
    notes: (payload.notes || '').trim(),
    isActive: payload.isActive !== false,
    isDefault: Boolean(payload.isDefault),
    createdAt: now,
    updatedAt: now,
  };
  await putInStore(db, STORE_BRANCHES, branch);
  return branch;
}

export async function localUpdateBranch(id: string, payload: BranchPayload): Promise<Branch> {
  const db = await openWritableDb();
  const existing = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  const target = existing.find((b) => b.id === id);
  if (!target) throw new Error('Branch not found');
  const warehouses = await getAllFromStore<Warehouse>(db, STORE_WAREHOUSES);
  const wh = payload.warehouseId ? warehouses.find((w) => w.id === payload.warehouseId) : undefined;
  if (payload.isDefault) {
    for (const b of existing) {
      if (b.id !== id && b.isDefault) {
        await putInStore(db, STORE_BRANCHES, { ...b, isDefault: false });
      }
    }
  }
  const updated: Branch = {
    ...target,
    name: payload.name.trim(),
    address: payload.address.trim(),
    phone: payload.phone.trim(),
    managerName: payload.managerName.trim(),
    warehouseId: wh?.id || '',
    warehouseName: wh?.name || '',
    notes: payload.notes.trim(),
    isDefault: payload.isDefault !== undefined ? payload.isDefault : target.isDefault,
    isActive:
      payload.isDefault || target.isDefault
        ? true
        : payload.isActive !== undefined
          ? payload.isActive
          : target.isActive,
    updatedAt: new Date().toISOString(),
  };
  await putInStore(db, STORE_BRANCHES, updated);
  return updated;
}

export async function localDeleteBranch(id: string): Promise<void> {
  const db = await openWritableDb();
  const all = await getAllFromStore<Branch>(db, STORE_BRANCHES);
  if (all.length <= 1) throw new Error('CANNOT_DELETE_LAST_BRANCH');
  await deleteFromStore(db, STORE_BRANCHES, id);
  await appendLocalTombstone(db, 'branches', id);
  await ensureDefaultLocalBranch(db);
}

export async function localListUsers(): Promise<{ users: AppUser[] }> {
  const db = await openDb();
  const rows = await getAllFromStore<AppUserBackupRecord>(db, STORE_USERS);
  rows.sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.createdAt.localeCompare(b.createdAt));
  return {
    users: rows.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      gender: (u.gender === 'female' ? 'female' : 'male') as UserGender,
      isAdmin: u.isAdmin,
      isActive: u.isActive,
      defaultBranchId: u.defaultBranchId || '',
      permissions: normalizeUserPermissions(u.permissions, u.isAdmin),
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    })),
  };
}

export async function localCreateUser(payload: AppUserPayload): Promise<AppUser> {
  const db = await openWritableDb();
  const defBranch = await ensureDefaultLocalBranch(db);
  const pwd = await hashLocalSecret(payload.password || '1234');
  const now = new Date().toISOString();
  const isAdmin = Boolean(payload.isAdmin);
  const record: AppUserBackupRecord = {
    id: crypto.randomUUID ? crypto.randomUUID() : `usr-${Date.now()}`,
    username:
      payload.username?.trim() ||
      payload.fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.') ||
      `user${Date.now()}`,
    fullName: payload.fullName.trim(),
    gender: payload.gender === 'female' ? 'female' : 'male',
    isAdmin,
    isActive: payload.isActive !== false,
    defaultBranchId: payload.defaultBranchId || defBranch.id,
    permissions: normalizeUserPermissions(payload.permissions, isAdmin),
    passwordHash: pwd.hash,
    passwordSalt: pwd.salt,
    createdAt: now,
    updatedAt: now,
  };
  await putInStore(db, STORE_USERS, record);
  const { passwordHash: _ph, passwordSalt: _ps, ...clean } = record;
  return clean;
}

export async function localUpdateUser(id: string, payload: AppUserPayload): Promise<AppUser> {
  const db = await openWritableDb();
  const existing = await getFromStore<AppUserBackupRecord>(db, STORE_USERS, id);
  if (!existing) throw new Error('User not found');
  const isAdmin = payload.isAdmin !== undefined ? Boolean(payload.isAdmin) : existing.isAdmin;
  let passwordHash = existing.passwordHash;
  let passwordSalt = existing.passwordSalt;
  if (payload.password && payload.password.length >= 4) {
    const pwd = await hashLocalSecret(payload.password);
    passwordHash = pwd.hash;
    passwordSalt = pwd.salt;
  }
  const updated: AppUserBackupRecord = {
    ...existing,
    username: payload.username?.trim() || existing.username,
    fullName: payload.fullName.trim() || existing.fullName,
    gender: payload.gender === 'female' ? 'female' : 'male',
    isAdmin,
    isActive: payload.isActive !== undefined ? payload.isActive : existing.isActive,
    defaultBranchId: payload.defaultBranchId ?? existing.defaultBranchId,
    permissions: normalizeUserPermissions(payload.permissions, isAdmin),
    passwordHash,
    passwordSalt,
    updatedAt: new Date().toISOString(),
  };
  await putInStore(db, STORE_USERS, updated);
  const { passwordHash: _ph, passwordSalt: _ps, ...clean } = updated;
  return clean;
}

export async function localDeleteUser(id: string): Promise<void> {
  const db = await openWritableDb();
  await deleteFromStore(db, STORE_USERS, id);
  await appendLocalTombstone(db, 'users', id);
}

const DEFAULT_LOCAL_SECURITY_POLICY: SecurityPolicy = {
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  sessionIdleMinutes: 120,
  blockSuspiciousProbes: true,
  requireStrongPasswords: false,
};

async function readLocalSecurityPolicy(db: IDBDatabase): Promise<SecurityPolicy> {
  const rec = await getFromStore<{ key: string; value: string }>(
    db,
    STORE_SETTINGS,
    'security_policy'
  );
  if (!rec?.value) return { ...DEFAULT_LOCAL_SECURITY_POLICY };
  try {
    const parsed = JSON.parse(rec.value) as Partial<SecurityPolicy>;
    return {
      maxFailedAttempts: Math.max(3, Math.min(20, Number(parsed.maxFailedAttempts) || 5)),
      lockoutMinutes: Math.max(1, Math.min(1440, Number(parsed.lockoutMinutes) || 15)),
      sessionIdleMinutes: Math.max(5, Math.min(10080, Number(parsed.sessionIdleMinutes) || 120)),
      blockSuspiciousProbes: parsed.blockSuspiciousProbes !== false,
      requireStrongPasswords: Boolean(parsed.requireStrongPasswords),
    };
  } catch {
    return { ...DEFAULT_LOCAL_SECURITY_POLICY };
  }
}

export async function localGetSecurityOverview(): Promise<SecurityOverview> {
  const db = await openDb();
  const policy = await readLocalSecurityPolicy(db);
  return {
    policy,
    lockedCount: 0,
    blockedCount24h: 0,
    activeSessionsCount: localAuthState.authenticated ? 1 : 0,
    lockouts: [],
    activeSessions: localAuthState.authenticated
      ? [
          {
            sessionIdPrefix: 'local',
            sessionType: localAuthState.adminUnlocked ? 'admin' : 'user',
            userName: localAuthState.userName || 'Administrateur',
            branchName: localAuthState.branchName || '',
            ipAddress: 'local',
            userAgent: 'Appareil local',
            createdAt: new Date().toISOString(),
            lastActiveAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + policy.sessionIdleMinutes * 60_000).toISOString(),
            isCurrent: true,
          },
        ]
      : [],
    recentEvents: [],
  };
}

export async function localUpdateSecurityPolicy(
  partial: Partial<SecurityPolicy>
): Promise<{ ok: true; policy: SecurityPolicy }> {
  const db = await openWritableDb();
  const current = await readLocalSecurityPolicy(db);
  const next: SecurityPolicy = {
    maxFailedAttempts: Math.max(
      3,
      Math.min(20, Number(partial.maxFailedAttempts ?? current.maxFailedAttempts) || 5)
    ),
    lockoutMinutes: Math.max(
      1,
      Math.min(1440, Number(partial.lockoutMinutes ?? current.lockoutMinutes) || 15)
    ),
    sessionIdleMinutes: Math.max(
      5,
      Math.min(10080, Number(partial.sessionIdleMinutes ?? current.sessionIdleMinutes) || 120)
    ),
    blockSuspiciousProbes:
      partial.blockSuspiciousProbes !== undefined
        ? Boolean(partial.blockSuspiciousProbes)
        : current.blockSuspiciousProbes,
    requireStrongPasswords:
      partial.requireStrongPasswords !== undefined
        ? Boolean(partial.requireStrongPasswords)
        : current.requireStrongPasswords,
  };
  await putInStore(db, STORE_SETTINGS, { key: 'security_policy', value: JSON.stringify(next) });
  return { ok: true, policy: next };
}

export async function localClearSecurityLockouts(): Promise<{ ok: true }> {
  return { ok: true };
}

export async function localRevokeSecuritySessions(): Promise<{ ok: true; revoked: number }> {
  return { ok: true, revoked: 0 };
}

export async function localClearSecurityEvents(): Promise<{ ok: true }> {
  return { ok: true };
}





