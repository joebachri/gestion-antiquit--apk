export const MASTER_CHALLENGE_PREFIX = 'GA-REQ';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export function normalizeRecoveryInput(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function timingSafeStringMatch(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function getChallengeDateStamp(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}

export function buildChallengeCode(installSeed: string, date = new Date()): string {
  const cleanedSeed = String(installSeed || 'ANTQ')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6)
    .padEnd(4, 'X');
  return `${MASTER_CHALLENGE_PREFIX}-${getChallengeDateStamp(date)}-${cleanedSeed}`;
}

export async function computeMasterResponseForChallenge(
  challenge: string,
  domainSuffix = ''
): Promise<string> {
  const normalizedChallenge = normalizeRecoveryInput(challenge);
  const domainTag = [
    'GA',
    'VENDOR',
    'RECOVERY',
    'V1',
    domainSuffix ? normalizeRecoveryInput(domainSuffix) : 'STANDARD',
  ].join(':');
  const digest = await sha256Hex(`${normalizedChallenge}|${domainTag}`);
  return `MST-${digest.slice(0, 4)}-${digest.slice(4, 8)}`;
}

export async function verifyMasterRecoveryCode(
  challenge: string,
  candidateInput: string,
  serverEnvOverride?: string
): Promise<boolean> {
  const candidate = normalizeRecoveryInput(candidateInput);
  if (!candidate) return false;

  if (serverEnvOverride && serverEnvOverride.trim()) {
    const cleanOverride = normalizeRecoveryInput(serverEnvOverride);
    if (timingSafeStringMatch(candidate, cleanOverride)) {
      return true;
    }
    const envDerived = await computeMasterResponseForChallenge(challenge, cleanOverride);
    if (timingSafeStringMatch(candidate, envDerived)) {
      return true;
    }
  }

  const standardDerived = await computeMasterResponseForChallenge(challenge);
  return timingSafeStringMatch(candidate, standardDerived);
}

export function mergeRecordsById<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  localList: T[],
  remoteList: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of localList || []) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of remoteList || []) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    const existingStamp = existing.updatedAt || existing.createdAt || '';
    const incomingStamp = item.updatedAt || item.createdAt || '';
    if (incomingStamp > existingStamp) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}
