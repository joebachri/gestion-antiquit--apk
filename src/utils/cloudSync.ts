import JSZip from 'jszip';
import type {
  AppFullBackupPayload,
  SyncDeletionTombstone,
  SyncEnvelopePayload,
  SyncMergeStats,
} from '../types';
import {
  applyMergedSyncStateApi,
  getSyncLocalStateApi,
  isMutationSignalMuted,
  subscribeAnyDataMutated,
} from './api';
import { mergeAppPayloadsBidirectional } from './syncMerge';

export { subscribeAnyDataMutated };

export type SyncMode = 'off' | 'github' | 'remote_server' | 'lan_pc';

export interface SyncConfig {
  mode: SyncMode;
  autoSync: boolean;
  syncIntervalSec: number;
  deviceId: string;
  deviceLabel: string;
  githubOwner: string;
  githubRepo: string;
  githubBranch: string;
  githubPath: string;
  githubToken: string;
  passphrase: string;
  remoteUrl: string;
  remoteToken: string;
  lanServerUrl: string;
  lanPairToken: string;
  lastSyncAt: string;
  lastRemoteSha: string;
  lastSyncSummary: string;
}

export interface EncryptedCloudBlob {
  v: 1;
  alg: 'AES-GCM-256-DEFLATE';
  salt: string;
  iv: string;
  ct: string;
  updatedAt: string;
  deviceLabel: string;
}

export interface MultiDeviceSyncResult {
  ok: boolean;
  stats?: SyncMergeStats;
  updatedAt?: string;
  changedLocally?: boolean;
  remoteUpdated?: boolean;
  error?: string;
}

export const SYNC_CONFIG_STORAGE_KEY = 'babsaida_sync_config_v1';
const PBKDF2_ITERATIONS = 120_000;
const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_API_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
};

function generateDeviceId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `dev-${hex}`;
}

export function detectDefaultDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Navigateur Web';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone / iPad';
  if (/Windows/i.test(ua)) return 'PC Windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac Desktop';
  return 'Navigateur Web';
}

export function clampSyncIntervalSec(val: unknown): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return 45;
  return Math.max(15, Math.min(600, n));
}

export function getDefaultSyncConfig(): SyncConfig {
  return {
    mode: 'off',
    autoSync: true,
    syncIntervalSec: 45,
    deviceId: generateDeviceId(),
    deviceLabel: detectDefaultDeviceLabel(),
    githubOwner: '',
    githubRepo: '',
    githubBranch: 'main',
    githubPath: 'gestion-antiquites-sync.enc.json',
    githubToken: '',
    passphrase: '',
    remoteUrl: '',
    remoteToken: '',
    lanServerUrl: '',
    lanPairToken: '',
    lastSyncAt: '',
    lastRemoteSha: '',
    lastSyncSummary: '',
  };
}

export function loadSyncConfig(): SyncConfig {
  const defaults = getDefaultSyncConfig();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaults;
    const raw = window.localStorage.getItem(SYNC_CONFIG_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    const validMode: SyncMode =
      parsed.mode === 'github' ||
      parsed.mode === 'remote_server' ||
      parsed.mode === 'lan_pc' ||
      parsed.mode === 'off'
        ? parsed.mode
        : 'off';

    const deviceId =
      typeof parsed.deviceId === 'string' && parsed.deviceId.trim()
        ? parsed.deviceId.trim()
        : defaults.deviceId;

    const merged: SyncConfig = {
      ...defaults,
      ...parsed,
      mode: validMode,
      autoSync: parsed.autoSync !== false,
      syncIntervalSec: clampSyncIntervalSec(parsed.syncIntervalSec),
      deviceId,
      deviceLabel:
        typeof parsed.deviceLabel === 'string' && parsed.deviceLabel.trim()
          ? parsed.deviceLabel.trim()
          : defaults.deviceLabel,
      githubOwner: typeof parsed.githubOwner === 'string' ? parsed.githubOwner : '',
      githubRepo: typeof parsed.githubRepo === 'string' ? parsed.githubRepo : '',
      githubBranch:
        typeof parsed.githubBranch === 'string' && parsed.githubBranch.trim()
          ? parsed.githubBranch.trim()
          : 'main',
      githubPath:
        typeof parsed.githubPath === 'string' && parsed.githubPath.trim()
          ? parsed.githubPath.trim().replace(/^\/+/, '')
          : 'gestion-antiquites-sync.enc.json',
      githubToken: typeof parsed.githubToken === 'string' ? parsed.githubToken : '',
      passphrase: typeof parsed.passphrase === 'string' ? parsed.passphrase : '',
      remoteUrl: typeof parsed.remoteUrl === 'string' ? parsed.remoteUrl : '',
      remoteToken: typeof parsed.remoteToken === 'string' ? parsed.remoteToken : '',
      lanServerUrl: typeof parsed.lanServerUrl === 'string' ? parsed.lanServerUrl : '',
      lanPairToken: typeof parsed.lanPairToken === 'string' ? parsed.lanPairToken : '',
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : '',
      lastRemoteSha: typeof parsed.lastRemoteSha === 'string' ? parsed.lastRemoteSha : '',
      lastSyncSummary:
        typeof parsed.lastSyncSummary === 'string' ? parsed.lastSyncSummary : '',
    };
    return merged;
  } catch {
    return defaults;
  }
}

export function saveSyncConfig(partial: Partial<SyncConfig>): SyncConfig {
  const current = loadSyncConfig();
  const normalizedGithub =
    partial.githubOwner !== undefined || partial.githubRepo !== undefined
      ? normalizeGithubRepoFields(
          partial.githubOwner ?? current.githubOwner,
          partial.githubRepo ?? current.githubRepo
        )
      : { owner: current.githubOwner, repo: current.githubRepo };

  const next: SyncConfig = {
    ...current,
    ...partial,
    githubOwner: normalizedGithub.owner,
    githubRepo: normalizedGithub.repo,
    githubBranch: (partial.githubBranch ?? current.githubBranch).trim() || 'main',
    githubPath:
      (partial.githubPath ?? current.githubPath).trim().replace(/^\/+/, '') ||
      'gestion-antiquites-sync.enc.json',
    syncIntervalSec: clampSyncIntervalSec(partial.syncIntervalSec ?? current.syncIntervalSec),
    deviceId: (partial.deviceId ?? current.deviceId).trim() || current.deviceId,
    deviceLabel: (partial.deviceLabel ?? current.deviceLabel).trim() || detectDefaultDeviceLabel(),
  };

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('ga-sync-config-changed', { detail: next }));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function normalizeGithubRepoFields(
  ownerInput: string,
  repoInput: string
): { owner: string; repo: string } {
  let owner = (ownerInput || '').trim();
  let repo = (repoInput || '').trim();

  const extractOwnerRepo = (raw: string): { owner: string; repo: string } | null => {
    const clean = raw.trim().replace(/\.git$/i, '');
    if (!clean) return null;
    if (/^https?:\/\//i.test(clean)) {
      try {
        const u = new URL(clean);
        if (u.hostname.toLowerCase().includes('github.com')) {
          const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
          if (parts.length >= 2) {
            return { owner: parts[0], repo: parts[1].replace(/\.git$/i, '') };
          }
        }
      } catch {
        return null;
      }
    }
    if (clean.includes('/')) {
      const parts = clean.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
      if (parts.length >= 2) {
        return { owner: parts[0], repo: parts[1].replace(/\.git$/i, '') };
      }
    }
    return null;
  };

  const fromRepo = extractOwnerRepo(repo);
  if (fromRepo) {
    return fromRepo;
  }
  const fromOwner = extractOwnerRepo(owner);
  if (fromOwner) {
    return fromOwner;
  }

  owner = owner.replace(/^@+/, '').replace(/^\/+|\/+$/g, '');
  repo = repo.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  return { owner, repo };
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function base64ToUtf8(b64: string): string {
  return new TextDecoder().decode(base64ToBytes(b64));
}

function toBase64Url(text: string): string {
  return utf8ToBase64(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): string {
  const norm = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '==='.slice((norm.length + 3) % 4);
  return base64ToUtf8(padded);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesGcmKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('SYNC_CRYPTO_HTTPS_REQUIRED');
  }
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptSyncEnvelope(
  envelope: SyncEnvelopePayload,
  passphrase: string
): Promise<EncryptedCloudBlob> {
  const cleanPass = (passphrase || '').trim();
  if (cleanPass.length < 4) {
    throw new Error('SYNC_PASSPHRASE_TOO_SHORT');
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('SYNC_CRYPTO_HTTPS_REQUIRED');
  }

  const zip = new JSZip();
  zip.file('sync-envelope.json', JSON.stringify(envelope));
  const compressed = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesGcmKey(cleanPass, salt);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(compressed)
  );

  return {
    v: 1,
    alg: 'AES-GCM-256-DEFLATE',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuf)),
    updatedAt: envelope.exportedAt,
    deviceLabel: envelope.deviceLabel,
  };
}

export async function decryptSyncEnvelope(
  rawObj: unknown,
  passphrase: string
): Promise<SyncEnvelopePayload> {
  const cleanPass = (passphrase || '').trim();
  if (cleanPass.length < 4) {
    throw new Error('SYNC_PASSPHRASE_TOO_SHORT');
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('SYNC_CRYPTO_HTTPS_REQUIRED');
  }
  if (!rawObj || typeof rawObj !== 'object') {
    throw new Error('SYNC_INVALID_CLOUD_FORMAT');
  }
  const blob = rawObj as Partial<EncryptedCloudBlob>;
  if (
    blob.v !== 1 ||
    blob.alg !== 'AES-GCM-256-DEFLATE' ||
    typeof blob.salt !== 'string' ||
    typeof blob.iv !== 'string' ||
    typeof blob.ct !== 'string'
  ) {
    throw new Error('SYNC_INVALID_CLOUD_FORMAT');
  }

  let saltBytes: Uint8Array;
  let ivBytes: Uint8Array;
  let ctBytes: Uint8Array;
  try {
    saltBytes = base64ToBytes(blob.salt);
    ivBytes = base64ToBytes(blob.iv);
    ctBytes = base64ToBytes(blob.ct);
  } catch {
    throw new Error('SYNC_INVALID_CLOUD_FORMAT');
  }

  let plainZipBytes: Uint8Array;
  try {
    const aesKey = await deriveAesGcmKey(cleanPass, saltBytes);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(ivBytes) },
      aesKey,
      toArrayBuffer(ctBytes)
    );
    plainZipBytes = new Uint8Array(plainBuf);
  } catch {
    throw new Error('SYNC_WRONG_PASSPHRASE');
  }

  try {
    const zip = await JSZip.loadAsync(plainZipBytes);
    const entry = zip.file('sync-envelope.json');
    if (!entry) {
      throw new Error('SYNC_INVALID_CLOUD_FORMAT');
    }
    const jsonText = await entry.async('string');
    const parsed = JSON.parse(jsonText) as Partial<SyncEnvelopePayload>;
    if (
      !parsed ||
      parsed.format !== 'gestion-antiquites-sync' ||
      !parsed.payload ||
      typeof parsed.payload !== 'object'
    ) {
      throw new Error('SYNC_INVALID_CLOUD_FORMAT');
    }
    return {
      format: 'gestion-antiquites-sync',
      version: 1,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : '',
      deviceLabel: typeof parsed.deviceLabel === 'string' ? parsed.deviceLabel : '',
      payload: parsed.payload,
      tombstones: Array.isArray(parsed.tombstones) ? parsed.tombstones : [],
    };
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('SYNC_')) throw err;
    throw new Error('SYNC_INVALID_CLOUD_FORMAT');
  }
}

function encodeGithubPath(pathStr: string): string {
  return pathStr
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function fetchGithubRawJson(url: string, token: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    cache: 'no-store',
    headers: {
      ...GITHUB_API_HEADERS,
      Authorization: `Bearer ${token.trim()}`,
      ...(init?.headers || {}),
    },
  });
}

export async function testGithubSyncConnection(cfg: SyncConfig): Promise<{
  ok: true;
  remoteExists: boolean;
  remoteUpdatedAt?: string;
  remoteDeviceLabel?: string;
}> {
  const { owner, repo } = normalizeGithubRepoFields(cfg.githubOwner, cfg.githubRepo);
  const token = (cfg.githubToken || '').trim();
  const branch = (cfg.githubBranch || 'main').trim() || 'main';
  const filePath = (cfg.githubPath || 'gestion-antiquites-sync.enc.json').trim().replace(/^\/+/, '');
  const pass = (cfg.passphrase || '').trim();

  if (!owner || !repo || !token) {
    throw new Error('SYNC_CONFIG_INCOMPLETE');
  }
  if (pass.length < 4) {
    throw new Error('SYNC_PASSPHRASE_TOO_SHORT');
  }

  const repoRes = await fetchGithubRawJson(`${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, token);
  if (repoRes.status === 401 || repoRes.status === 403) {
    throw new Error('SYNC_GITHUB_UNAUTHORIZED');
  }
  if (repoRes.status === 404) {
    throw new Error('SYNC_GITHUB_REPO_NOT_FOUND');
  }
  if (!repoRes.ok) {
    throw new Error(`SYNC_GITHUB_HTTP_${repoRes.status}`);
  }
  const repoInfo = (await repoRes.json()) as { permissions?: { push?: boolean } };
  if (repoInfo.permissions && repoInfo.permissions.push === false) {
    throw new Error('SYNC_GITHUB_NO_WRITE_PERMISSION');
  }

  const pulled = await pullGithubSyncEnvelope({
    ...cfg,
    githubOwner: owner,
    githubRepo: repo,
    githubBranch: branch,
    githubPath: filePath,
  });

  return {
    ok: true,
    remoteExists: pulled.exists,
    remoteUpdatedAt: pulled.envelope?.exportedAt,
    remoteDeviceLabel: pulled.envelope?.deviceLabel,
  };
}

export async function pullGithubSyncEnvelope(cfg: SyncConfig): Promise<{
  exists: boolean;
  sha: string;
  envelope: SyncEnvelopePayload | null;
}> {
  const { owner, repo } = normalizeGithubRepoFields(cfg.githubOwner, cfg.githubRepo);
  const token = (cfg.githubToken || '').trim();
  const branch = (cfg.githubBranch || 'main').trim() || 'main';
  const filePath = encodeGithubPath(cfg.githubPath || 'gestion-antiquites-sync.enc.json');
  if (!owner || !repo || !token || !filePath) {
    throw new Error('SYNC_CONFIG_INCOMPLETE');
  }

  const contentUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
  const res = await fetchGithubRawJson(contentUrl, token);

  if (res.status === 404) {
    return { exists: false, sha: '', envelope: null };
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('SYNC_GITHUB_UNAUTHORIZED');
  }
  if (!res.ok) {
    throw new Error(`SYNC_GITHUB_HTTP_${res.status}`);
  }

  const data = (await res.json()) as { sha?: string; content?: string; encoding?: string };
  const sha = typeof data.sha === 'string' ? data.sha : '';
  let contentB64 = typeof data.content === 'string' ? data.content : '';

  // For files > 1 MB, GitHub Contents API omits `content`; fallback to Git Blobs API (up to 100 MB)
  if (!contentB64 && sha) {
    const blobUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${encodeURIComponent(sha)}`;
    const blobRes = await fetchGithubRawJson(blobUrl, token);
    if (!blobRes.ok) {
      throw new Error(`SYNC_GITHUB_HTTP_${blobRes.status}`);
    }
    const blobData = (await blobRes.json()) as { content?: string; encoding?: string };
    contentB64 = typeof blobData.content === 'string' ? blobData.content : '';
  }

  if (!contentB64) {
    throw new Error('SYNC_INVALID_CLOUD_FORMAT');
  }

  let parsedRaw: unknown;
  try {
    const decodedText = base64ToUtf8(contentB64);
    parsedRaw = JSON.parse(decodedText);
  } catch {
    throw new Error('SYNC_INVALID_CLOUD_FORMAT');
  }

  const envelope = await decryptSyncEnvelope(parsedRaw, cfg.passphrase);
  return { exists: true, sha, envelope };
}

export async function pushGithubSyncEnvelope(
  cfg: SyncConfig,
  envelope: SyncEnvelopePayload,
  expectedSha?: string
): Promise<{ sha: string }> {
  const { owner, repo } = normalizeGithubRepoFields(cfg.githubOwner, cfg.githubRepo);
  const token = (cfg.githubToken || '').trim();
  const branch = (cfg.githubBranch || 'main').trim() || 'main';
  const filePath = encodeGithubPath(cfg.githubPath || 'gestion-antiquites-sync.enc.json');
  if (!owner || !repo || !token || !filePath) {
    throw new Error('SYNC_CONFIG_INCOMPLETE');
  }

  const encrypted = await encryptSyncEnvelope(envelope, cfg.passphrase);
  const contentB64 = utf8ToBase64(JSON.stringify(encrypted));

  const putUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath}`;
  const res = await fetchGithubRawJson(putUrl, token, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Sync (${envelope.deviceLabel || 'App'}) ${envelope.exportedAt}`,
      content: contentB64,
      branch,
      ...(expectedSha ? { sha: expectedSha } : {}),
    }),
  });

  if (res.status === 409 || res.status === 422) {
    throw new Error('SYNC_GITHUB_SHA_CONFLICT');
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('SYNC_GITHUB_UNAUTHORIZED');
  }
  if (!res.ok) {
    throw new Error(`SYNC_GITHUB_HTTP_${res.status}`);
  }

  const out = (await res.json()) as { content?: { sha?: string } };
  return { sha: out.content?.sha || '' };
}

function normalizeServerBaseUrl(rawUrl: string): string {
  const clean = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  if (/^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(clean)) {
    return `http://${clean}`;
  }
  return `https://${clean}`;
}

export async function testServerOrLanSyncConnection(
  baseUrl: string,
  token: string
): Promise<{
  ok: true;
  storeName: string;
  totalProducts: number;
  revision: number;
  ts: string;
}> {
  const cleanUrl = normalizeServerBaseUrl(baseUrl);
  if (!cleanUrl) throw new Error('SYNC_CONFIG_INCOMPLETE');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${cleanUrl}/api/sync/ping`, {
      cache: 'no-store',
      headers: token.trim() ? { 'X-Sync-Token': token.trim() } : {},
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('SYNC_INVALID_TOKEN');
    }
    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`);
    }
    return (await res.json()) as {
      ok: true;
      storeName: string;
      totalProducts: number;
      revision: number;
      ts: string;
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildCloudPairingQrString(cfg: SyncConfig): string {
  if (cfg.mode === 'github') {
    const { owner, repo } = normalizeGithubRepoFields(cfg.githubOwner, cfg.githubRepo);
    const compact = {
      m: 'github',
      o: owner,
      r: repo,
      b: (cfg.githubBranch || 'main').trim() || 'main',
      p: (cfg.githubPath || 'gestion-antiquites-sync.enc.json').trim(),
      t: (cfg.githubToken || '').trim(),
      k: (cfg.passphrase || '').trim(),
    };
    return `GASYNC1:${toBase64Url(JSON.stringify(compact))}`;
  }
  if (cfg.mode === 'remote_server') {
    const compact = {
      m: 'remote_server',
      u: normalizeServerBaseUrl(cfg.remoteUrl),
      t: (cfg.remoteToken || '').trim(),
    };
    return `GASYNC1:${toBase64Url(JSON.stringify(compact))}`;
  }
  if (cfg.mode === 'lan_pc') {
    const compact = {
      m: 'lan_pc',
      u: normalizeServerBaseUrl(cfg.lanServerUrl),
      t: (cfg.lanPairToken || '').trim(),
    };
    return `GASYNC1:${toBase64Url(JSON.stringify(compact))}`;
  }
  return '';
}

export function parseSyncPairingQrInput(rawInput: string): Partial<SyncConfig> | null {
  const clean = (rawInput || '').trim();
  if (!clean) return null;

  if (clean.startsWith('GASYNC1:')) {
    try {
      const jsonStr = fromBase64Url(clean.slice('GASYNC1:'.length).trim());
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return null;

      if (parsed.m === 'github') {
        return {
          mode: 'github',
          autoSync: true,
          githubOwner: typeof parsed.o === 'string' ? parsed.o : '',
          githubRepo: typeof parsed.r === 'string' ? parsed.r : '',
          githubBranch: typeof parsed.b === 'string' && parsed.b.trim() ? parsed.b : 'main',
          githubPath:
            typeof parsed.p === 'string' && parsed.p.trim()
              ? parsed.p
              : 'gestion-antiquites-sync.enc.json',
          githubToken: typeof parsed.t === 'string' ? parsed.t : '',
          passphrase: typeof parsed.k === 'string' ? parsed.k : '',
        };
      }
      if (parsed.m === 'remote_server') {
        return {
          mode: 'remote_server',
          autoSync: true,
          remoteUrl: typeof parsed.u === 'string' ? normalizeServerBaseUrl(parsed.u) : '',
          remoteToken: typeof parsed.t === 'string' ? parsed.t : '',
        };
      }
      if (parsed.m === 'lan_pc') {
        return {
          mode: 'lan_pc',
          autoSync: true,
          lanServerUrl: typeof parsed.u === 'string' ? normalizeServerBaseUrl(parsed.u) : '',
          lanPairToken: typeof parsed.t === 'string' ? parsed.t : '',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Fallback: URL containing ?lanPair=... or ?pairToken=...
  if (/^https?:\/\//i.test(clean)) {
    try {
      const url = new URL(clean);
      const token = (
        url.searchParams.get('lanPair') ||
        url.searchParams.get('pairToken') ||
        ''
      ).trim();
      if (token) {
        return {
          mode: 'lan_pc',
          autoSync: true,
          lanServerUrl: `${url.protocol}//${url.host}`,
          lanPairToken: token,
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function formatSyncStatsSummary(stats: SyncMergeStats): string {
  return `+${stats.added} / ~${stats.updated} / -${stats.deleted}`;
}

let inFlightMultiDeviceSync: Promise<MultiDeviceSyncResult> | null = null;

async function syncViaGithubInternal(cfg: SyncConfig): Promise<MultiDeviceSyncResult> {
  const { owner, repo } = normalizeGithubRepoFields(cfg.githubOwner, cfg.githubRepo);
  if (!owner || !repo || !cfg.githubToken.trim()) {
    return { ok: false, error: 'SYNC_CONFIG_INCOMPLETE' };
  }
  if (cfg.passphrase.trim().length < 4) {
    return { ok: false, error: 'SYNC_PASSPHRASE_TOO_SHORT' };
  }

  let attempts = 0;
  while (attempts < 3) {
    attempts += 1;
    const localState = await getSyncLocalStateApi();
    const pulled = await pullGithubSyncEnvelope(cfg);

    let mergedPayload: AppFullBackupPayload = localState.payload;
    let mergedTombstones: SyncDeletionTombstone[] = localState.tombstones;
    let localStats: SyncMergeStats = {
      added: 0,
      updated: 0,
      deleted: 0,
      totalRecords:
        (localState.payload.products?.length || 0) +
        (localState.payload.customers?.length || 0) +
        (localState.payload.salesInvoices?.length || 0),
    };
    let shouldPushRemote = !pulled.exists;

    if (pulled.exists && pulled.envelope) {
      const forwardMerge = mergeAppPayloadsBidirectional(
        localState.payload,
        pulled.envelope.payload,
        localState.tombstones,
        pulled.envelope.tombstones
      );
      mergedPayload = forwardMerge.mergedPayload;
      mergedTombstones = forwardMerge.tombstones;
      localStats = forwardMerge.stats;

      // Reverse-diff: check if remote actually needs an update
      const reverseDiff = mergeAppPayloadsBidirectional(
        pulled.envelope.payload,
        mergedPayload,
        pulled.envelope.tombstones,
        mergedTombstones
      );
      shouldPushRemote =
        reverseDiff.stats.added > 0 ||
        reverseDiff.stats.updated > 0 ||
        reverseDiff.stats.deleted > 0 ||
        mergedTombstones.length !== pulled.envelope.tombstones.length;
    }

    let nextSha = pulled.sha;
    const nowIso = new Date().toISOString();

    if (shouldPushRemote) {
      const envelope: SyncEnvelopePayload = {
        format: 'gestion-antiquites-sync',
        version: 1,
        exportedAt: nowIso,
        deviceId: cfg.deviceId,
        deviceLabel: cfg.deviceLabel,
        payload: mergedPayload,
        tombstones: mergedTombstones,
      };
      try {
        const pushRes = await pushGithubSyncEnvelope(cfg, envelope, pulled.sha || undefined);
        nextSha = pushRes.sha || nextSha;
      } catch (err) {
        if (err instanceof Error && err.message === 'SYNC_GITHUB_SHA_CONFLICT' && attempts < 3) {
          continue;
        }
        throw err;
      }
    }

    const changedLocally =
      localStats.added > 0 ||
      localStats.updated > 0 ||
      localStats.deleted > 0 ||
      mergedTombstones.length !== localState.tombstones.length;

    if (changedLocally) {
      await applyMergedSyncStateApi(mergedPayload, mergedTombstones);
    }

    saveSyncConfig({
      lastSyncAt: nowIso,
      lastRemoteSha: nextSha,
      lastSyncSummary: formatSyncStatsSummary(localStats),
    });

    return {
      ok: true,
      stats: localStats,
      updatedAt: nowIso,
      changedLocally,
      remoteUpdated: shouldPushRemote,
    };
  }

  return { ok: false, error: 'SYNC_GITHUB_SHA_CONFLICT' };
}

async function syncViaRemoteEndpointInternal(cfg: SyncConfig): Promise<MultiDeviceSyncResult> {
  const rawUrl = cfg.mode === 'lan_pc' ? cfg.lanServerUrl : cfg.remoteUrl;
  const token = cfg.mode === 'lan_pc' ? cfg.lanPairToken : cfg.remoteToken;
  const targetUrl = normalizeServerBaseUrl(rawUrl);

  if (!targetUrl) {
    return { ok: false, error: 'SYNC_CONFIG_INCOMPLETE' };
  }

  // Prevent syncing with self when running directly on the host server origin
  if (typeof window !== 'undefined' && window.location.origin === targetUrl) {
    const nowIso = new Date().toISOString();
    saveSyncConfig({ lastSyncAt: nowIso });
    return {
      ok: true,
      stats: { added: 0, updated: 0, deleted: 0, totalRecords: 0 },
      updatedAt: nowIso,
      changedLocally: false,
    };
  }

  const localState = await getSyncLocalStateApi();
  const nowIso = new Date().toISOString();
  const envelope: SyncEnvelopePayload = {
    format: 'gestion-antiquites-sync',
    version: 1,
    exportedAt: nowIso,
    deviceId: cfg.deviceId,
    deviceLabel: cfg.deviceLabel,
    payload: localState.payload,
    tombstones: localState.tombstones,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  let res: Response;
  try {
    res = await fetch(`${targetUrl}/api/sync/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token.trim() ? { 'X-Sync-Token': token.trim() } : {}),
      },
      body: JSON.stringify(envelope),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error('SYNC_INVALID_TOKEN');
  }
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `HTTP_${res.status}`);
  }

  const data = (await res.json()) as {
    ok: boolean;
    payload: AppFullBackupPayload;
    tombstones: SyncDeletionTombstone[];
    stats?: SyncMergeStats;
  };

  const verifyLocalDiff = mergeAppPayloadsBidirectional(
    localState.payload,
    data.payload,
    localState.tombstones,
    data.tombstones || []
  );

  const changedLocally =
    verifyLocalDiff.stats.added > 0 ||
    verifyLocalDiff.stats.updated > 0 ||
    verifyLocalDiff.stats.deleted > 0 ||
    verifyLocalDiff.tombstones.length !== localState.tombstones.length;

  if (changedLocally) {
    await applyMergedSyncStateApi(verifyLocalDiff.mergedPayload, verifyLocalDiff.tombstones);
  }

  saveSyncConfig({
    lastSyncAt: nowIso,
    lastSyncSummary: formatSyncStatsSummary(verifyLocalDiff.stats),
  });

  return {
    ok: true,
    stats: verifyLocalDiff.stats,
    updatedAt: nowIso,
    changedLocally,
  };
}

export async function performMultiDeviceSync(
  configOverride?: Partial<SyncConfig>,
  _trigger: 'manual' | 'auto' = 'manual'
): Promise<MultiDeviceSyncResult> {
  if (isMutationSignalMuted()) {
    return { ok: false, error: 'SYNC_MUTED' };
  }
  if (inFlightMultiDeviceSync) {
    return inFlightMultiDeviceSync;
  }

  inFlightMultiDeviceSync = (async (): Promise<MultiDeviceSyncResult> => {
    try {
      const baseCfg = loadSyncConfig();
      const cfg: SyncConfig = configOverride ? { ...baseCfg, ...configOverride } : baseCfg;
      if (cfg.mode === 'off') {
        return { ok: false, error: 'SYNC_DISABLED' };
      }
      if (cfg.mode === 'github') {
        return await syncViaGithubInternal(cfg);
      }
      if (cfg.mode === 'remote_server' || cfg.mode === 'lan_pc') {
        return await syncViaRemoteEndpointInternal(cfg);
      }
      return { ok: false, error: 'SYNC_DISABLED' };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'SYNC_NETWORK_ERROR',
      };
    } finally {
      inFlightMultiDeviceSync = null;
    }
  })();

  return inFlightMultiDeviceSync;
}
