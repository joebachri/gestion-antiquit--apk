export const VENDOR_PUB_PREFIX = 'GAPUB1.';
export const VENDOR_PRIV_PREFIX = 'GAPRIV1.';
export const CHALLENGE_PREFIX = 'CH1.';
export const UNLOCK_PREFIX = 'OK1.';
export const LICENSE_V1_PREFIX = 'LIC1.';
export const CHALLENGE_TTL_SECONDS = 1800; // 30 minutes
export const DEFAULT_APP_EDITION = 'ALPHA';

declare const __VENDOR_RECOVERY_PUBLIC_KEY__: string;
declare const __DEFAULT_VENDOR_RECOVERY_PUBLIC_KEY__: string;
declare const __DEFAULT_APP_EDITION__: string;
declare const __DEFAULT_TRIAL_DAYS__: string;
declare const __DEFAULT_LICENSE_REMOTE_URL__: string;

export type VendorRecoveryErrorCode =
  | 'format_invalid'
  | 'challenge_missing'
  | 'challenge_expired'
  | 'challenge_mismatch'
  | 'signature_mismatch';

export type LicenseVerifyErrorReason =
  | 'FORMAT'
  | 'NO_KEY'
  | 'EDITION_MISMATCH'
  | 'INSTALL_MISMATCH'
  | 'EXPIRED'
  | 'INVALID_SIGNATURE';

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

export function bytesToHexUpper(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(str: string): Uint8Array {
  const clean = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '==='.slice((clean.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function base64StandardToBytes(str: string): Uint8Array {
  const binary = atob(str.trim());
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

export function stripInvisibleChars(raw: string): string {
  return String(raw || '').replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00A0\s]+/g, '');
}

export function sanitizeEditionLabel(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || DEFAULT_APP_EDITION;
}

export function sanitizeInstallId(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-F0-9]/g, '')
    .slice(0, 16);
  return cleaned.length >= 8 ? cleaned : '';
}

export function clampTrialDays(raw: unknown, fallback = 7): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(365, n);
}

export function generateInstallId(): string {
  return bytesToHexUpper(getRandomBytes(6)); // 12 uppercase hex chars (within 8..16)
}

export function generateOfflineRecoveryKey(): string {
  const hex = bytesToHexUpper(getRandomBytes(6));
  return `GA-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

export function normalizeOfflineRecoveryKey(raw: string): string {
  return stripInvisibleChars(raw).toUpperCase();
}

export function normalizeRecoveryAnswer(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256BytesHex(bytes: Uint8Array): Promise<string> {
  const digest = await getSubtle().digest('SHA-256', toArrayBuffer(bytes));
  return bytesToHexUpper(new Uint8Array(digest));
}

export async function sha256TextHex(text: string): Promise<string> {
  return sha256BytesHex(new TextEncoder().encode(text));
}

export function getPinnedVendorPublicKeyRaw(): string {
  try {
    if (typeof process !== 'undefined' && process.env) {
      const envKey = (
        process.env.VENDOR_RECOVERY_PUBLIC_KEY ||
        process.env.VITE_VENDOR_RECOVERY_PUBLIC_KEY ||
        ''
      ).trim();
      if (envKey) return envKey;
    }
  } catch {
    // ignore browser
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const viteVal =
      typeof metaEnv?.VITE_VENDOR_RECOVERY_PUBLIC_KEY === 'string'
        ? metaEnv.VITE_VENDOR_RECOVERY_PUBLIC_KEY.trim()
        : '';
    if (viteVal) return viteVal;
  } catch {
    // ignore
  }
  try {
    if (typeof __VENDOR_RECOVERY_PUBLIC_KEY__ !== 'undefined' && __VENDOR_RECOVERY_PUBLIC_KEY__) {
      return __VENDOR_RECOVERY_PUBLIC_KEY__.trim();
    }
  } catch {
    // ignore
  }
  try {
    if (
      typeof __DEFAULT_VENDOR_RECOVERY_PUBLIC_KEY__ !== 'undefined' &&
      __DEFAULT_VENDOR_RECOVERY_PUBLIC_KEY__
    ) {
      return __DEFAULT_VENDOR_RECOVERY_PUBLIC_KEY__.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

export function getEnvEditionLabel(): string {
  try {
    if (typeof process !== 'undefined' && process.env) {
      const envEdition = (
        process.env.APP_EDITION_LABEL ||
        process.env.VITE_APP_EDITION_LABEL ||
        ''
      ).trim();
      if (envEdition) return sanitizeEditionLabel(envEdition);
    }
  } catch {
    // ignore
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const viteVal =
      typeof metaEnv?.VITE_APP_EDITION_LABEL === 'string'
        ? metaEnv.VITE_APP_EDITION_LABEL.trim()
        : '';
    if (viteVal) return sanitizeEditionLabel(viteVal);
  } catch {
    // ignore
  }
  try {
    if (typeof __DEFAULT_APP_EDITION__ !== 'undefined' && __DEFAULT_APP_EDITION__) {
      return sanitizeEditionLabel(__DEFAULT_APP_EDITION__);
    }
  } catch {
    // ignore
  }
  return DEFAULT_APP_EDITION;
}

export function getEnvTrialDays(): number {
  try {
    if (typeof process !== 'undefined' && process.env) {
      const raw = (
        process.env.LICENSE_TRIAL_DAYS ||
        process.env.VITE_LICENSE_TRIAL_DAYS ||
        ''
      ).trim();
      if (raw) return clampTrialDays(raw, 7);
    }
  } catch {
    // ignore
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const viteVal = metaEnv?.VITE_LICENSE_TRIAL_DAYS;
    if (viteVal !== undefined && viteVal !== null && String(viteVal).trim()) {
      return clampTrialDays(viteVal, 7);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof __DEFAULT_TRIAL_DAYS__ !== 'undefined' && String(__DEFAULT_TRIAL_DAYS__).trim()) {
      return clampTrialDays(__DEFAULT_TRIAL_DAYS__, 7);
    }
  } catch {
    // ignore
  }
  return 7;
}

export function getEnvRemoteLicenseUrl(): string {
  try {
    if (typeof process !== 'undefined' && process.env) {
      const raw = (
        process.env.LICENSE_REMOTE_URL ||
        process.env.VITE_LICENSE_REMOTE_URL ||
        ''
      ).trim();
      if (raw) return raw;
    }
  } catch {
    // ignore
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const viteVal =
      typeof metaEnv?.VITE_LICENSE_REMOTE_URL === 'string'
        ? metaEnv.VITE_LICENSE_REMOTE_URL.trim()
        : '';
    if (viteVal) return viteVal;
  } catch {
    // ignore
  }
  try {
    if (typeof __DEFAULT_LICENSE_REMOTE_URL__ !== 'undefined' && __DEFAULT_LICENSE_REMOTE_URL__) {
      return String(__DEFAULT_LICENSE_REMOTE_URL__).trim();
    }
  } catch {
    // ignore
  }
  return '';
}

export async function parseAndNormalizeVendorPublicKey(rawInput: string): Promise<{
  gapub: string;
  spkiBytes: Uint8Array;
  fingerprint: string;
  cryptoKey: CryptoKey;
} | null> {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  let spkiBytes: Uint8Array | null = null;
  try {
    const compact = stripInvisibleChars(raw);
    if (compact.toUpperCase().startsWith(VENDOR_PUB_PREFIX)) {
      const payload = compact.slice(VENDOR_PUB_PREFIX.length);
      if (!/^[A-Za-z0-9_-]+$/.test(payload)) return null;
      spkiBytes = base64UrlToBytes(payload);
    } else if (/BEGINPUBLICKEY/i.test(compact)) {
      const pemBody = raw
        .replace(/-----BEGIN PUBLIC KEY-----/gi, '')
        .replace(/-----END PUBLIC KEY-----/gi, '')
        .replace(/\s+/g, '');
      if (!pemBody) return null;
      spkiBytes = base64StandardToBytes(pemBody);
    } else if (/^[A-Za-z0-9+/=]+$/.test(compact) && compact.length > 60) {
      // Raw standard base64 SPKI fallback
      spkiBytes = base64StandardToBytes(compact);
    } else if (/^[A-Za-z0-9_-]+$/.test(compact) && compact.length > 60) {
      spkiBytes = base64UrlToBytes(compact);
    }
  } catch {
    return null;
  }

  if (!spkiBytes || spkiBytes.length < 64 || spkiBytes.length > 256) {
    return null;
  }

  try {
    const cryptoKey = await getSubtle().importKey(
      'spki',
      toArrayBuffer(spkiBytes),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const hexDigest = await sha256BytesHex(spkiBytes);
    return {
      gapub: `${VENDOR_PUB_PREFIX}${bytesToBase64Url(spkiBytes)}`,
      spkiBytes,
      fingerprint: `SHA256:${hexDigest.slice(0, 12)}`,
      cryptoKey,
    };
  } catch {
    return null;
  }
}

export async function createVendorRecoveryChallenge(params: {
  edition: string;
  installId: string;
  nowUnix?: number;
}): Promise<{
  challengeCode: string;
  edition: string;
  installId: string;
  nonce: string;
  nonceHash: string;
  exp: number;
  expiresAt: string;
}> {
  const edition = sanitizeEditionLabel(params.edition);
  const installId = sanitizeInstallId(params.installId) || generateInstallId();
  const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const nonce = bytesToHexUpper(getRandomBytes(8)); // 16 hex uppercase chars
  const exp = nowUnix + CHALLENGE_TTL_SECONDS;
  const challengeCode = `${CHALLENGE_PREFIX}${edition}.${installId}.${nonce}.${exp}`;
  const nonceHash = await sha256TextHex(nonce);
  return {
    challengeCode,
    edition,
    installId,
    nonce,
    nonceHash,
    exp,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function parseUnlockToken(rawInput: string): {
  normalizedToken: string;
  nonce: string;
  exp: number;
  sigB64Url: string;
  sigBytes: Uint8Array;
} | null {
  const cleaned = stripInvisibleChars(rawInput);
  const match = cleaned.match(/OK1\.[A-Fa-f0-9]{12,32}\.\d+\.[A-Za-z0-9_-]{80,120}/i);
  if (!match) return null;

  const matched = match[0];
  const parts = matched.split('.');
  if (parts.length !== 4) return null;

  const nonce = parts[1].toUpperCase();
  const exp = Number(parts[2]);
  const sigB64Url = parts[3];
  if (!Number.isSafeInteger(exp) || exp <= 0) return null;

  try {
    const sigBytes = base64UrlToBytes(sigB64Url);
    // ECDSA P-256 IEEE P1363 signature is strictly 64 bytes
    if (sigBytes.length !== 64) return null;
    return {
      normalizedToken: `OK1.${nonce}.${exp}.${sigB64Url}`,
      nonce,
      exp,
      sigB64Url,
      sigBytes,
    };
  } catch {
    return null;
  }
}

export function buildVendorRecoverCanonicalMessage(params: {
  edition: string;
  installId: string;
  nonce: string;
  exp: number;
}): string {
  return `GA-VENDOR-RECOVER-V1|${sanitizeEditionLabel(params.edition)}|${params.installId.trim().toUpperCase()}|${params.nonce.trim().toUpperCase()}|${params.exp}`;
}

export async function verifyVendorUnlockCode(params: {
  rawUnlockCode: string;
  publicKeyInput: string;
  storedEdition: string;
  storedInstallId: string;
  storedNonceHash: string;
  storedExp: number;
  nowUnix?: number;
}): Promise<
  | { ok: true; nonce: string; exp: number }
  | { ok: false; errorCode: VendorRecoveryErrorCode }
> {
  const parsed = parseUnlockToken(params.rawUnlockCode);
  if (!parsed) {
    return { ok: false, errorCode: 'format_invalid' };
  }

  if (!params.storedNonceHash || !params.storedExp || params.storedExp <= 0) {
    return { ok: false, errorCode: 'challenge_missing' };
  }

  const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  if (nowUnix > params.storedExp || nowUnix > parsed.exp) {
    return { ok: false, errorCode: 'challenge_expired' };
  }

  const candidateNonceHash = await sha256TextHex(parsed.nonce);
  if (
    parsed.exp !== params.storedExp ||
    !timingSafeEqualStrings(candidateNonceHash, params.storedNonceHash.toUpperCase())
  ) {
    return { ok: false, errorCode: 'challenge_mismatch' };
  }

  const parsedPub = await parseAndNormalizeVendorPublicKey(params.publicKeyInput);
  if (!parsedPub) {
    return { ok: false, errorCode: 'signature_mismatch' };
  }

  const canonical = buildVendorRecoverCanonicalMessage({
    edition: params.storedEdition,
    installId: params.storedInstallId,
    nonce: parsed.nonce,
    exp: parsed.exp,
  });

  try {
    const valid = await getSubtle().verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      parsedPub.cryptoKey,
      toArrayBuffer(parsed.sigBytes),
      toArrayBuffer(new TextEncoder().encode(canonical))
    );
    if (!valid) {
      return { ok: false, errorCode: 'signature_mismatch' };
    }
    return { ok: true, nonce: parsed.nonce, exp: parsed.exp };
  } catch {
    return { ok: false, errorCode: 'signature_mismatch' };
  }
}

export interface ParsedVendorLicenseCode {
  normalizedToken: string;
  edition: string;
  targetId: string;
  plan: 'TRIAL_EXT' | 'FULL' | 'SUB';
  exp: number;
  issued: number;
  nonce: string;
  sigB64Url: string;
  sigBytes: Uint8Array;
}

export function buildVendorLicenseCanonicalMessage(params: {
  edition: string;
  targetId: string;
  plan: string;
  exp: number;
  issued: number;
  nonce: string;
}): string {
  return `GA-LICENSE-V1|${params.edition.trim().toUpperCase()}|${params.targetId.trim().toUpperCase()}|${params.plan.trim().toUpperCase()}|${params.exp}|${params.issued}|${params.nonce.trim().toUpperCase()}`;
}

export function mapLicenseVerifyReasonToApiError(reason: LicenseVerifyErrorReason): string {
  switch (reason) {
    case 'FORMAT':
      return 'LICENSE_INVALID_FORMAT';
    case 'NO_KEY':
      return 'VENDOR_RECOVERY_NOT_CONFIGURED';
    case 'EDITION_MISMATCH':
      return 'LICENSE_WRONG_EDITION';
    case 'INSTALL_MISMATCH':
      return 'LICENSE_WRONG_DEVICE';
    case 'EXPIRED':
      return 'LICENSE_CODE_EXPIRED';
    case 'INVALID_SIGNATURE':
      return 'LICENSE_INVALID_SIGNATURE';
  }
}

export function parseVendorLicenseCode(rawInput: string): ParsedVendorLicenseCode | null {
  const cleaned = stripInvisibleChars(rawInput);
  if (!cleaned) return null;

  // Allow extraction if pasted with surrounding text, or direct 8-segment string
  const parts = cleaned.split('.');
  // LIC1.<EDITION|*>.<TARGET_ID|*>.<PLAN>.<EXP>.<ISSUED>.<NONCE>.<SIG_BASE64URL>
  if (parts.length !== 8) return null;
  if (parts[0].toUpperCase() !== 'LIC1') return null;

  const edition = parts[1].trim().toUpperCase();
  const targetId = parts[2].trim().toUpperCase();
  const plan = parts[3].trim().toUpperCase();
  const exp = Number(parts[4]);
  const issued = Number(parts[5]);
  const nonce = parts[6].trim().toUpperCase();
  const sigB64Url = parts[7].trim();

  if (edition !== '*' && !/^[A-Z0-9_-]{1,24}$/.test(edition)) return null;
  if (targetId !== '*' && targetId !== 'ANY' && !/^[A-F0-9]{8,16}$/.test(targetId)) {
    return null;
  }
  if (plan !== 'FULL' && plan !== 'SUB' && plan !== 'TRIAL_EXT') return null;
  if (!Number.isSafeInteger(exp) || exp < 0) return null;
  if (plan !== 'FULL' && exp <= 0) return null;
  if (!Number.isSafeInteger(issued) || issued <= 0) return null;
  if (!/^[A-F0-9]{8,32}$/.test(nonce)) return null;
  if (!/^[A-Za-z0-9_-]{80,120}$/.test(sigB64Url)) return null;

  try {
    const sigBytes = base64UrlToBytes(sigB64Url);
    if (sigBytes.length !== 64) return null;
    return {
      normalizedToken: `LIC1.${edition}.${targetId}.${plan}.${exp}.${issued}.${nonce}.${sigB64Url}`,
      edition,
      targetId,
      plan,
      exp,
      issued,
      nonce,
      sigB64Url,
      sigBytes,
    };
  } catch {
    return null;
  }
}

export async function verifyVendorLicenseCodeWeb(params: {
  rawCode: string;
  publicKeyInput: string;
  currentInstallId: string;
  currentEdition?: string;
  nowUnix?: number;
}): Promise<
  | {
      ok: true;
      normalizedToken: string;
      edition: string;
      targetId: string;
      plan: 'TRIAL_EXT' | 'FULL' | 'SUB';
      exp: number;
      issued: number;
      nonce: string;
      expiresAt: string;
      issuedAt: string;
    }
  | {
      ok: false;
      reason: LicenseVerifyErrorReason;
      apiError: string;
    }
> {
  const parsed = parseVendorLicenseCode(params.rawCode);
  if (!parsed) {
    return { ok: false, reason: 'FORMAT', apiError: mapLicenseVerifyReasonToApiError('FORMAT') };
  }

  const parsedPub = await parseAndNormalizeVendorPublicKey(params.publicKeyInput);
  if (!parsedPub) {
    return { ok: false, reason: 'NO_KEY', apiError: mapLicenseVerifyReasonToApiError('NO_KEY') };
  }

  const canonical = buildVendorLicenseCanonicalMessage({
    edition: parsed.edition,
    targetId: parsed.targetId,
    plan: parsed.plan,
    exp: parsed.exp,
    issued: parsed.issued,
    nonce: parsed.nonce,
  });

  try {
    const validSig = await getSubtle().verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      parsedPub.cryptoKey,
      toArrayBuffer(parsed.sigBytes),
      toArrayBuffer(new TextEncoder().encode(canonical))
    );
    if (!validSig) {
      return {
        ok: false,
        reason: 'INVALID_SIGNATURE',
        apiError: mapLicenseVerifyReasonToApiError('INVALID_SIGNATURE'),
      };
    }
  } catch {
    return {
      ok: false,
      reason: 'INVALID_SIGNATURE',
      apiError: mapLicenseVerifyReasonToApiError('INVALID_SIGNATURE'),
    };
  }

  const currentEdition = sanitizeEditionLabel(params.currentEdition || getEnvEditionLabel());
  if (parsed.edition !== '*' && parsed.edition !== currentEdition) {
    return {
      ok: false,
      reason: 'EDITION_MISMATCH',
      apiError: mapLicenseVerifyReasonToApiError('EDITION_MISMATCH'),
    };
  }

  const cleanInstall = params.currentInstallId.trim().toUpperCase();
  if (parsed.targetId !== '*' && parsed.targetId !== 'ANY' && parsed.targetId !== cleanInstall) {
    return {
      ok: false,
      reason: 'INSTALL_MISMATCH',
      apiError: mapLicenseVerifyReasonToApiError('INSTALL_MISMATCH'),
    };
  }

  const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  if (parsed.exp > 0 && nowUnix >= parsed.exp) {
    return {
      ok: false,
      reason: 'EXPIRED',
      apiError: mapLicenseVerifyReasonToApiError('EXPIRED'),
    };
  }

  return {
    ok: true,
    normalizedToken: parsed.normalizedToken,
    edition: parsed.edition,
    targetId: parsed.targetId,
    plan: parsed.plan,
    exp: parsed.exp,
    issued: parsed.issued,
    nonce: parsed.nonce,
    expiresAt: parsed.exp > 0 ? new Date(parsed.exp * 1000).toISOString() : '',
    issuedAt: new Date(parsed.issued * 1000).toISOString(),
  };
}

export async function verifyVendorLic1Token(params: {
  rawToken: string;
  publicKeyInput: string;
  currentInstallId: string;
  currentEdition?: string;
  nowUnix?: number;
}): Promise<{
  valid: boolean;
  expired?: boolean;
  reason?: string;
  plan?: 'monthly' | 'yearly' | 'lifetime';
  rawPlan?: string;
  expiresAt?: string | null;
  issuedAt?: string;
  licenseId?: string;
}> {
  const res = await verifyVendorLicenseCodeWeb({
    rawCode: params.rawToken,
    publicKeyInput: params.publicKeyInput,
    currentInstallId: params.currentInstallId,
    currentEdition: params.currentEdition,
    nowUnix: params.nowUnix,
  });
  if (res.ok === false) {
    return {
      valid: false,
      expired: res.reason === 'EXPIRED',
      reason: res.apiError,
    };
  }
  const mappedPlan: 'monthly' | 'yearly' | 'lifetime' =
    res.plan === 'FULL' && res.exp === 0
      ? 'lifetime'
      : res.plan === 'FULL'
        ? 'yearly'
        : 'monthly';

  return {
    valid: true,
    plan: mappedPlan,
    rawPlan: res.plan,
    expiresAt: res.expiresAt || null,
    issuedAt: res.issuedAt,
    licenseId: `LIC1-${res.nonce.slice(0, 6)}`,
  };
}
