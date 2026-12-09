import type {
  LicensePlan,
  LicenseStatusInfo,
  SignedLicensePayload,
  VendorKeyBundle,
} from '../types';
import {
  LICENSE_V1_PREFIX,
  VENDOR_PUB_PREFIX,
  stripInvisibleChars,
  verifyVendorLic1Token,
} from './vendorRecoveryCrypto';

export const DEFAULT_TRIAL_DAYS = 7;
export const LICENSE_TOKEN_PREFIX = 'GALIC1.';
export const VENDOR_BUNDLE_PREFIX = 'GAVPK1.';

let localLicenseExpiredListener: ((status: LicenseStatusInfo) => void) | null = null;

export function setLocalLicenseExpiredListener(
  listener: ((status: LicenseStatusInfo) => void) | null
): void {
  localLicenseExpiredListener = listener;
}

export function notifyLocalLicenseExpired(status: LicenseStatusInfo): void {
  localLicenseExpiredListener?.(status);
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WEB_CRYPTO_UNAVAILABLE');
  }
  return subtle;
}

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim();
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function generateLicenseDeviceId(): string {
  const bytes = getRandomBytes(4);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `LIC-${hex}`;
}

export function normalizeLicenseDeviceId(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function normalizePublicKeyInput(raw: string): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  const compact = stripInvisibleChars(str);
  if (compact.toUpperCase().startsWith(VENDOR_PUB_PREFIX)) {
    return `${VENDOR_PUB_PREFIX}${compact.slice(VENDOR_PUB_PREFIX.length)}`;
  }
  if (/BEGINPUBLICKEY/i.test(compact)) {
    return str
      .replace(/-----BEGIN PUBLIC KEY-----/gi, '')
      .replace(/-----END PUBLIC KEY-----/gi, '')
      .replace(/\s+/g, '');
  }
  return compact;
}

export function getBakedPublicKey(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const val = metaEnv?.VITE_LICENSE_PUBLIC_KEY;
    if (typeof val === 'string' && val.trim()) {
      return normalizePublicKeyInput(val);
    }
  } catch {
    // ignore outside Vite
  }
  return '';
}

async function importPublicKey(publicKeyInput: string): Promise<CryptoKey> {
  const subtle = getSubtle();
  const normalized = normalizePublicKeyInput(publicKeyInput);
  const spkiBytes = normalized.startsWith(VENDOR_PUB_PREFIX)
    ? base64UrlToBytes(normalized.slice(VENDOR_PUB_PREFIX.length))
    : base64ToBytes(normalized);
  return subtle.importKey(
    'spki',
    toArrayBuffer(spkiBytes),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
}

async function derivePassphraseAesKey(
  passphrase: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const passBytes = new TextEncoder().encode(passphrase);
  const baseKey = await subtle.importKey('raw', toArrayBuffer(passBytes), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 120_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function generateVendorKeypairBundle(passphrase: string): Promise<{
  publicKeyB64: string;
  bundle: VendorKeyBundle;
  bundleToken: string;
}> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('VENDOR_PASSPHRASE_TOO_SHORT');
  }
  const subtle = getSubtle();
  const keyPair = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const spkiBuffer = await subtle.exportKey('spki', keyPair.publicKey);
  const pkcs8Buffer = await subtle.exportKey('pkcs8', keyPair.privateKey);

  const publicKeyB64 = bytesToBase64(new Uint8Array(spkiBuffer));
  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const aesKey = await derivePassphraseAesKey(passphrase, salt);
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    pkcs8Buffer
  );

  const bundle: VendorKeyBundle = {
    v: 1,
    publicKeyB64,
    encryptedPrivateKey: bytesToBase64(new Uint8Array(encryptedBuf)),
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    createdAt: new Date().toISOString(),
  };

  const bundleBytes = new TextEncoder().encode(JSON.stringify(bundle));
  const bundleToken = `${VENDOR_BUNDLE_PREFIX}${bytesToBase64Url(bundleBytes)}`;

  return { publicKeyB64, bundle, bundleToken };
}

export function parseVendorBundleInput(raw: string): VendorKeyBundle {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('VENDOR_BUNDLE_EMPTY');
  }
  if (trimmed.startsWith(VENDOR_BUNDLE_PREFIX)) {
    const encoded = trimmed.slice(VENDOR_BUNDLE_PREFIX.length).replace(/\s+/g, '');
    const decoded = new TextDecoder().decode(base64UrlToBytes(encoded));
    const parsed = JSON.parse(decoded) as VendorKeyBundle;
    if (
      parsed?.v !== 1 ||
      !parsed.publicKeyB64 ||
      !parsed.encryptedPrivateKey ||
      !parsed.salt ||
      !parsed.iv
    ) {
      throw new Error('VENDOR_BUNDLE_INVALID');
    }
    return parsed;
  }
  const parsed = JSON.parse(trimmed) as VendorKeyBundle;
  if (
    parsed?.v !== 1 ||
    !parsed.publicKeyB64 ||
    !parsed.encryptedPrivateKey ||
    !parsed.salt ||
    !parsed.iv
  ) {
    throw new Error('VENDOR_BUNDLE_INVALID');
  }
  return parsed;
}

export async function unlockVendorPrivateKey(
  bundle: VendorKeyBundle,
  passphrase: string
): Promise<CryptoKey> {
  if (!passphrase) {
    throw new Error('VENDOR_PASSPHRASE_REQUIRED');
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(bundle.salt);
  const iv = base64ToBytes(bundle.iv);
  const encryptedBytes = base64ToBytes(bundle.encryptedPrivateKey);
  const aesKey = await derivePassphraseAesKey(passphrase, salt);

  let pkcs8Buf: ArrayBuffer;
  try {
    pkcs8Buf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(encryptedBytes)
    );
  } catch {
    throw new Error('VENDOR_WRONG_PASSPHRASE');
  }

  return subtle.importKey(
    'pkcs8',
    pkcs8Buf,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
}

export async function signLicenseToken(
  privateKey: CryptoKey,
  params: {
    deviceId: string;
    plan: 'monthly' | 'yearly' | 'lifetime';
    durationDays?: number;
    licenseeName?: string;
    now?: Date;
  }
): Promise<{ token: string; payload: SignedLicensePayload }> {
  const subtle = getSubtle();
  const now = params.now || new Date();
  const cleanDeviceId = normalizeLicenseDeviceId(params.deviceId);
  if (!cleanDeviceId || cleanDeviceId.length < 4) {
    throw new Error('INVALID_DEVICE_ID');
  }

  let expiresAt: string | null = null;
  if (params.plan === 'monthly') {
    const days = Math.max(1, Number(params.durationDays) || 30);
    expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString();
  } else if (params.plan === 'yearly') {
    const days = Math.max(1, Number(params.durationDays) || 365);
    expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString();
  }

  const randHex = Array.from(getRandomBytes(3))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');

  const payload: SignedLicensePayload = {
    v: 1,
    deviceId: cleanDeviceId,
    plan: params.plan,
    issuedAt: now.toISOString(),
    expiresAt,
    licenseId: `KEY-${randHex}`,
    licenseeName: String(params.licenseeName || '').trim().slice(0, 80),
  };

  const payloadB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sigBuf = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    toArrayBuffer(new TextEncoder().encode(payloadB64))
  );
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return {
    token: `${LICENSE_TOKEN_PREFIX}${payloadB64}.${sigB64}`,
    payload,
  };
}

export async function verifyLicenseToken(
  rawToken: string,
  publicKeyB64: string,
  currentDeviceId: string,
  effectiveNow = new Date(),
  options?: { installId?: string; edition?: string }
): Promise<{
  valid: boolean;
  expired?: boolean;
  reason?: string;
  payload?: SignedLicensePayload;
}> {
  const trimmed = stripInvisibleChars(rawToken);
  if (trimmed.toUpperCase().startsWith(LICENSE_V1_PREFIX)) {
    const cleanPub = normalizePublicKeyInput(publicKeyB64);
    if (!cleanPub) {
      return { valid: false, reason: 'PUBLIC_KEY_NOT_CONFIGURED' };
    }
    const targetCandidate = (options?.installId || currentDeviceId || '').trim().toUpperCase();
    const res = await verifyVendorLic1Token({
      rawToken: trimmed,
      publicKeyInput: cleanPub,
      currentInstallId: targetCandidate,
      currentEdition: options?.edition,
      nowUnix: Math.floor(effectiveNow.getTime() / 1000),
    });
    if (!res.valid && res.reason === 'LICENSE_DEVICE_MISMATCH' && options?.installId && currentDeviceId) {
      // Allow matching against deviceId fallback if target matched LIC-XXXX
      const resAlt = await verifyVendorLic1Token({
        rawToken: trimmed,
        publicKeyInput: cleanPub,
        currentInstallId: currentDeviceId.trim().toUpperCase(),
        currentEdition: options?.edition,
        nowUnix: Math.floor(effectiveNow.getTime() / 1000),
      });
      if (resAlt.valid) {
        return {
          valid: true,
          payload: {
            v: 1,
            deviceId: currentDeviceId,
            plan: resAlt.plan || 'lifetime',
            issuedAt: resAlt.issuedAt || effectiveNow.toISOString(),
            expiresAt: resAlt.expiresAt ?? null,
            licenseId: resAlt.licenseId || 'LIC1',
            licenseeName: resAlt.rawPlan || '',
          },
        };
      }
    }
    if (!res.valid) {
      return { valid: false, expired: res.expired, reason: res.reason };
    }
    return {
      valid: true,
      payload: {
        v: 1,
        deviceId: targetCandidate || currentDeviceId,
        plan: res.plan || 'lifetime',
        issuedAt: res.issuedAt || effectiveNow.toISOString(),
        expiresAt: res.expiresAt ?? null,
        licenseId: res.licenseId || 'LIC1',
        licenseeName: res.rawPlan || '',
      },
    };
  }
  if (!trimmed.startsWith(LICENSE_TOKEN_PREFIX)) {
    return { valid: false, reason: 'INVALID_LICENSE_FORMAT' };
  }
  const cleanPub = normalizePublicKeyInput(publicKeyB64);
  if (!cleanPub) {
    return { valid: false, reason: 'PUBLIC_KEY_NOT_CONFIGURED' };
  }
  const rest = trimmed.slice(LICENSE_TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, reason: 'INVALID_LICENSE_FORMAT' };
  }
  const payloadB64 = rest.slice(0, dotIdx);
  const sigB64 = rest.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) {
    return { valid: false, reason: 'INVALID_LICENSE_FORMAT' };
  }

  let payload: SignedLicensePayload;
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(payloadB64));
    payload = JSON.parse(json) as SignedLicensePayload;
  } catch {
    return { valid: false, reason: 'INVALID_LICENSE_PAYLOAD' };
  }

  if (
    payload?.v !== 1 ||
    !payload.deviceId ||
    !['monthly', 'yearly', 'lifetime'].includes(payload.plan)
  ) {
    return { valid: false, reason: 'INVALID_LICENSE_PAYLOAD' };
  }

  try {
    const pubKey = await importPublicKey(cleanPub);
    const sigBytes = base64UrlToBytes(sigB64);
    const ok = await getSubtle().verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      toArrayBuffer(sigBytes),
      toArrayBuffer(new TextEncoder().encode(payloadB64))
    );
    if (!ok) {
      return { valid: false, reason: 'INVALID_LICENSE_SIGNATURE' };
    }
  } catch {
    return { valid: false, reason: 'INVALID_LICENSE_SIGNATURE' };
  }

  const targetDev = normalizeLicenseDeviceId(payload.deviceId);
  const actualDev = normalizeLicenseDeviceId(currentDeviceId);
  if (targetDev !== 'ANY' && targetDev !== actualDev) {
    return { valid: false, reason: 'LICENSE_DEVICE_MISMATCH' };
  }

  if (payload.plan !== 'lifetime') {
    if (!payload.expiresAt) {
      return { valid: false, reason: 'INVALID_LICENSE_EXPIRY' };
    }
    const expMs = new Date(payload.expiresAt).getTime();
    if (!Number.isFinite(expMs) || effectiveNow.getTime() >= expMs) {
      return { valid: false, expired: true, reason: 'LICENSE_EXPIRED', payload };
    }
  }

  return { valid: true, payload };
}

export async function computeLicenseStatus(params: {
  deviceId: string;
  trialStartedAt: string;
  lastSeenAt: string;
  trialDays?: number;
  activationToken?: string;
  activatedAt?: string;
  publicKeyB64?: string;
  publicKeySource?: 'env' | 'settings' | 'none';
  installId?: string;
  edition?: string;
  now?: Date;
}): Promise<LicenseStatusInfo> {
  const realNow = params.now || new Date();
  const realMs = realNow.getTime();
  const trialDays = Math.max(1, Number(params.trialDays) || DEFAULT_TRIAL_DAYS);
  const startMs = new Date(params.trialStartedAt || realNow.toISOString()).getTime();
  const safeStartMs = Number.isFinite(startMs) ? startMs : realMs;
  const lastSeenMs = new Date(params.lastSeenAt || params.trialStartedAt || realNow.toISOString()).getTime();
  const safeLastSeenMs = Number.isFinite(lastSeenMs) ? lastSeenMs : safeStartMs;

  // Anti-clock-rollback guard (1 hour tolerance for DST/timezone adjustments)
  const clockTampered = realMs + 3_600_000 < safeLastSeenMs;
  const effectiveNowMs = clockTampered ? safeLastSeenMs : Math.max(realMs, safeLastSeenMs);
  const effectiveNow = new Date(effectiveNowMs);

  const trialExpiresMs = safeStartMs + trialDays * 86_400_000;
  const trialExpiresAt = new Date(trialExpiresMs).toISOString();
  const cleanPub = normalizePublicKeyInput(params.publicKeyB64 || '');
  const publicKeySource = params.publicKeySource || (cleanPub ? 'settings' : 'none');

  if (params.activationToken && cleanPub) {
    const check = await verifyLicenseToken(
      params.activationToken,
      cleanPub,
      params.deviceId,
      effectiveNow,
      { installId: params.installId, edition: params.edition }
    );
    if (check.valid && check.payload) {
      const expMs = check.payload.expiresAt ? new Date(check.payload.expiresAt).getTime() : null;
      const daysRemaining =
        expMs === null ? 99999 : Math.max(1, Math.ceil((expMs - effectiveNowMs) / 86_400_000));
      return {
        deviceId: params.deviceId,
        trialStartedAt: new Date(safeStartMs).toISOString(),
        trialDays,
        trialExpiresAt,
        lastSeenAt: new Date(Math.max(realMs, safeLastSeenMs)).toISOString(),
        clockTampered,
        mode: 'licensed_active',
        plan: check.payload.plan as LicensePlan,
        isReadOnly: false,
        daysRemaining,
        licenseExpiresAt: check.payload.expiresAt,
        licenseeName: check.payload.licenseeName || '',
        licenseId: check.payload.licenseId || '',
        publicKeyConfigured: Boolean(cleanPub),
        publicKeySource,
        publicKeyB64: cleanPub,
        activatedAt: params.activatedAt || check.payload.issuedAt,
      };
    }
  }

  const trialRemainingMs = trialExpiresMs - effectiveNowMs;
  const trialActive = !clockTampered && trialRemainingMs > 0;
  const daysRemaining = trialActive ? Math.max(1, Math.ceil(trialRemainingMs / 86_400_000)) : 0;

  return {
    deviceId: params.deviceId,
    trialStartedAt: new Date(safeStartMs).toISOString(),
    trialDays,
    trialExpiresAt,
    lastSeenAt: new Date(Math.max(realMs, safeLastSeenMs)).toISOString(),
    clockTampered,
    mode: trialActive ? 'trial_active' : 'expired_read_only',
    plan: 'trial',
    isReadOnly: !trialActive,
    daysRemaining,
    licenseExpiresAt: null,
    licenseeName: '',
    licenseId: '',
    publicKeyConfigured: Boolean(cleanPub),
    publicKeySource,
    publicKeyB64: cleanPub,
    activatedAt: '',
  };
}
