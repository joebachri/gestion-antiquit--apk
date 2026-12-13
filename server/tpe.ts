import crypto from 'node:crypto';
import net from 'node:net';

export type ServerCardTransactionStatus = 'accepted' | 'declined' | 'pending' | 'cancelled';

export type ServerCardBrand =
  | 'visa'
  | 'mastercard'
  | 'cb'
  | 'amex'
  | 'maestro'
  | 'discover'
  | 'diners'
  | 'unionpay'
  | 'other';

export type ServerTpeProviderKind =
  | 'manual_tpe'
  | 'stripe_terminal'
  | 'sumup_cloud'
  | 'square_terminal'
  | 'concert_serial'
  | 'concert_local';

export interface ServerCardTerminalDetails {
  status: ServerCardTransactionStatus;
  authorizationCode: string;
  transactionReference: string;
  cardBrand: ServerCardBrand;
  cardBrandLabel?: string;
  maskedPanLast4: string;
  terminalId?: string;
  provider?: ServerTpeProviderKind;
  aid?: string;
  capturedAt?: string;
}

export interface ServerTpeReaderInfo {
  id: string;
  label: string;
  provider: ServerTpeProviderKind;
  status: 'online' | 'offline' | 'unknown';
  serialNumber?: string;
}

export interface ServerTpeChargeSession {
  sessionId: string;
  provider: ServerTpeProviderKind;
  status: ServerCardTransactionStatus;
  amount: number;
  currency: string;
  cardDetails?: ServerCardTerminalDetails;
  errorMessage?: string;
}

const VALID_CARD_BRANDS = new Set<ServerCardBrand>([
  'visa',
  'mastercard',
  'cb',
  'amex',
  'maestro',
  'discover',
  'diners',
  'unionpay',
  'other',
]);

const VALID_CARD_STATUSES = new Set<ServerCardTransactionStatus>([
  'accepted',
  'declined',
  'pending',
  'cancelled',
]);

const VALID_TPE_PROVIDERS = new Set<ServerTpeProviderKind>([
  'manual_tpe',
  'stripe_terminal',
  'sumup_cloud',
  'square_terminal',
  'concert_serial',
  'concert_local',
]);

function normalizeBrand(raw: unknown): ServerCardBrand {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_CARD_BRANDS.has(s as ServerCardBrand)) return s as ServerCardBrand;
  if (s.includes('visa')) return 'visa';
  if (s.includes('master')) return 'mastercard';
  if (s === 'cb' || s.includes('carte bancaire')) return 'cb';
  if (s.includes('amex') || s.includes('american')) return 'amex';
  if (s.includes('maestro')) return 'maestro';
  if (s.includes('discover')) return 'discover';
  if (s.includes('diners')) return 'diners';
  if (s.includes('unionpay') || s.includes('cup')) return 'unionpay';
  return 'other';
}

function detectBrandFromAid(aidRaw?: string): ServerCardBrand {
  const aid = (aidRaw || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (!aid) return 'other';
  if (aid.startsWith('A000000042')) return 'cb';
  if (aid.startsWith('A0000000031010') || aid.startsWith('A000000003')) return 'visa';
  if (aid.startsWith('A0000000043060')) return 'maestro';
  if (aid.startsWith('A000000004')) return 'mastercard';
  if (aid.startsWith('A000000025')) return 'amex';
  if (aid.startsWith('A000000152') || aid.startsWith('A000000324')) return 'discover';
  if (aid.startsWith('A000000333')) return 'unionpay';
  return 'other';
}

function extractLast4Server(input: unknown): string {
  if (typeof input !== 'string' && typeof input !== 'number') return '';
  const digits = String(input).replace(/\D/g, '');
  if (digits.length < 4) return '';
  return digits.slice(-4);
}

/**
 * PCI-DSS mandatory sanitizer:
 * Never stores, logs, or returns full PAN, expiration date, or CVV.
 * Forces `**** XXXX` from strictly the last 4 digits.
 */
export function sanitizeCardDetailsServer(raw: unknown): ServerCardTerminalDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const statusRaw = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : 'pending';
  const status: ServerCardTransactionStatus = VALID_CARD_STATUSES.has(statusRaw as ServerCardTransactionStatus)
    ? (statusRaw as ServerCardTransactionStatus)
    : 'pending';

  const authorizationCode =
    typeof obj.authorizationCode === 'string'
      ? obj.authorizationCode.trim().toUpperCase().slice(0, 64)
      : '';
  const transactionReference =
    typeof obj.transactionReference === 'string'
      ? obj.transactionReference.trim().slice(0, 128)
      : '';

  const last4 = extractLast4Server(
    obj.maskedPanLast4 ?? obj.last4 ?? obj.panLast4 ?? obj.pan ?? obj.cardNumber
  );
  const maskedPanLast4 = last4 ? `**** ${last4}` : '';

  const cardBrand = normalizeBrand(obj.cardBrand);
  const cardBrandLabel =
    typeof obj.cardBrandLabel === 'string' && obj.cardBrandLabel.trim()
      ? obj.cardBrandLabel.trim().slice(0, 40)
      : undefined;
  const terminalId =
    typeof obj.terminalId === 'string' && obj.terminalId.trim()
      ? obj.terminalId.trim().slice(0, 64)
      : undefined;
  const providerRaw = typeof obj.provider === 'string' ? obj.provider.trim() : '';
  const provider = VALID_TPE_PROVIDERS.has(providerRaw as ServerTpeProviderKind)
    ? (providerRaw as ServerTpeProviderKind)
    : undefined;
  const aid =
    typeof obj.aid === 'string' && obj.aid.trim()
      ? obj.aid.replace(/[^0-9A-Fa-f]/g, '').toUpperCase().slice(0, 32)
      : undefined;
  const capturedAt =
    typeof obj.capturedAt === 'string' && obj.capturedAt.trim()
      ? obj.capturedAt.trim().slice(0, 48)
      : undefined;

  if (!authorizationCode && !transactionReference && !maskedPanLast4 && status === 'pending') {
    return undefined;
  }

  return {
    status,
    authorizationCode,
    transactionReference,
    cardBrand,
    ...(cardBrandLabel ? { cardBrandLabel } : {}),
    maskedPanLast4,
    ...(terminalId ? { terminalId } : {}),
    ...(provider ? { provider } : {}),
    ...(aid ? { aid } : {}),
    ...(capturedAt ? { capturedAt } : {}),
  };
}

export function parseCardDetailsJsonServer(rawJson: string | undefined): ServerCardTerminalDetails | undefined {
  if (!rawJson || !rawJson.trim().startsWith('{')) return undefined;
  try {
    return sanitizeCardDetailsServer(JSON.parse(rawJson));
  } catch {
    return undefined;
  }
}

export function isCardDetailsAcceptedServer(details?: ServerCardTerminalDetails | null): boolean {
  if (!details) return false;
  if (details.status !== 'accepted') return false;
  if (!details.authorizationCode.trim()) return false;
  if (!details.transactionReference.trim()) return false;
  return /^\*{4}\s\d{4}$/.test(details.maskedPanLast4);
}

// =============================================================================
// Server TPE Status & Providers (Hardcoded Official Origins + Env-Only LAN Host)
// =============================================================================

const STRIPE_API_BASE = 'https://api.stripe.com';
const SUMUP_API_BASE = 'https://api.sumup.com';
const SQUARE_PROD_BASE = 'https://connect.squareup.com';
const SQUARE_SANDBOX_BASE = 'https://connect.squareupsandbox.com';

function getSquareBase(): string {
  const env = (process.env.SQUARE_ENVIRONMENT || 'production').trim().toLowerCase();
  return env === 'sandbox' ? SQUARE_SANDBOX_BASE : SQUARE_PROD_BASE;
}

export function getTpeProviderStatus() {
  const stripeOk = Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
  const sumupOk = Boolean(
    (process.env.SUMUP_API_KEY || '').trim() && (process.env.SUMUP_MERCHANT_CODE || '').trim()
  );
  const squareOk = Boolean((process.env.SQUARE_ACCESS_TOKEN || '').trim());
  const concertLocalOk = Boolean((process.env.TPE_CONCERT_HOST || '').trim());

  return {
    providers: [
      {
        provider: 'manual_tpe' as const,
        configured: true,
        label: 'Ticket TPE / Saisie manuelle (CMI / Autonome)',
        mode: 'manual' as const,
      },
      {
        provider: 'stripe_terminal' as const,
        configured: stripeOk,
        label: 'Stripe Terminal (WisePOS E / S700 / BBPOS)',
        mode: 'cloud' as const,
      },
      {
        provider: 'sumup_cloud' as const,
        configured: sumupOk,
        label: 'SumUp Cloud API (Solo / Air)',
        mode: 'cloud' as const,
      },
      {
        provider: 'square_terminal' as const,
        configured: squareOk,
        label: 'Square Terminal API',
        mode: 'cloud' as const,
      },
      {
        provider: 'concert_serial' as const,
        configured: true,
        label: 'Concert E+ USB / Série (Web Serial)',
        mode: 'serial' as const,
      },
      {
        provider: 'concert_local' as const,
        configured: concertLocalOk,
        label: 'Concert E+ Réseau Local TCP/IP (Ingenico / Verifone / PAX)',
        mode: 'lan' as const,
      },
    ],
  };
}

export async function listTpeReaders(provider: ServerTpeProviderKind): Promise<ServerTpeReaderInfo[]> {
  if (provider === 'stripe_terminal') {
    const key = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!key) return [];
    const resp = await fetch(`${STRIPE_API_BASE}/v1/terminal/readers?limit=25`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!resp.ok) {
      throw new Error(`Stripe Terminal HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      data?: Array<{ id?: string; label?: string; status?: string; serial_number?: string; device_type?: string }>;
    };
    const readers = (json.data || []).map((r) => ({
      id: String(r.id || ''),
      label: String(r.label || r.device_type || r.id || 'Stripe Reader'),
      provider: 'stripe_terminal' as const,
      status: (r.status === 'online' ? 'online' : r.status === 'offline' ? 'offline' : 'unknown') as
        | 'online'
        | 'offline'
        | 'unknown',
      serialNumber: r.serial_number ? String(r.serial_number) : undefined,
    }));
    const envReaderId = (process.env.STRIPE_TERMINAL_READER_ID || '').trim();
    if (envReaderId && !readers.some((r) => r.id === envReaderId)) {
      readers.unshift({
        id: envReaderId,
        label: `Lecteur configuré (${envReaderId})`,
        provider: 'stripe_terminal',
        status: 'unknown',
        serialNumber: undefined,
      });
    }
    return readers;
  }

  if (provider === 'sumup_cloud') {
    const key = (process.env.SUMUP_API_KEY || '').trim();
    const merchant = (process.env.SUMUP_MERCHANT_CODE || '').trim();
    if (!key || !merchant) return [];
    const resp = await fetch(
      `${SUMUP_API_BASE}/v0.1/merchants/${encodeURIComponent(merchant)}/readers`,
      { headers: { Authorization: `Bearer ${key}` } }
    );
    if (!resp.ok) {
      throw new Error(`SumUp HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      items?: Array<{ id?: string; name?: string; status?: string }>;
    };
    const readers = (json.items || []).map((r) => ({
      id: String(r.id || ''),
      label: String(r.name || r.id || 'SumUp Reader'),
      provider: 'sumup_cloud' as const,
      status: (r.status === 'paired' ? 'online' : 'unknown') as 'online' | 'offline' | 'unknown',
    }));
    const envReaderId = (process.env.SUMUP_READER_ID || '').trim();
    if (envReaderId && !readers.some((r) => r.id === envReaderId)) {
      readers.unshift({
        id: envReaderId,
        label: `SumUp Reader (${envReaderId})`,
        provider: 'sumup_cloud',
        status: 'unknown',
      });
    }
    return readers;
  }

  if (provider === 'square_terminal') {
    const token = (process.env.SQUARE_ACCESS_TOKEN || '').trim();
    if (!token) return [];
    const resp = await fetch(`${getSquareBase()}/v2/devices`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
    if (!resp.ok) {
      throw new Error(`Square HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      devices?: Array<{ id?: string; attributes?: { name?: string; status?: string } }>;
    };
    const readers = (json.devices || []).map((d) => ({
      id: String(d.id || ''),
      label: String(d.attributes?.name || d.id || 'Square Terminal'),
      provider: 'square_terminal' as const,
      status: (d.attributes?.status === 'PAIRED' ? 'online' : 'unknown') as
        | 'online'
        | 'offline'
        | 'unknown',
    }));
    const envDevice = (process.env.SQUARE_TERMINAL_DEVICE_ID || '').trim();
    if (envDevice && !readers.some((r) => r.id === envDevice)) {
      readers.unshift({
        id: envDevice,
        label: `Square Terminal (${envDevice})`,
        provider: 'square_terminal',
        status: 'unknown',
      });
    }
    return readers;
  }

  if (provider === 'concert_local') {
    const host = (process.env.TPE_CONCERT_HOST || '').trim();
    if (!host) return [];
    const port = Number(process.env.TPE_CONCERT_PORT) || 8888;
    return [
      {
        id: 'concert_lan_default',
        label: `TPE Réseau Local Concert E+ (TCP:${port})`,
        provider: 'concert_local',
        status: 'online',
      },
    ];
  }

  return [];
}

// =============================================================================
// Active TPE Sessions & Polling / Cancellation
// =============================================================================

interface StoredTpeSession {
  sessionId: string;
  provider: ServerTpeProviderKind;
  status: ServerCardTransactionStatus;
  amount: number;
  currency: string;
  readerId?: string;
  paymentIntentId?: string;
  externalCheckoutId?: string;
  cardDetails?: ServerCardTerminalDetails;
  errorMessage?: string;
  createdAtMs: number;
  socketCancel?: () => void;
}

const activeTpeSessions = new Map<string, StoredTpeSession>();

function pruneOldSessions() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [key, val] of activeTpeSessions.entries()) {
    if (val.createdAtMs < cutoff) {
      activeTpeSessions.delete(key);
    }
  }
}

const ISO_4217_NUMERIC: Record<string, string> = {
  EUR: '978',
  USD: '840',
  GBP: '826',
  CAD: '124',
  CHF: '756',
  MAD: '504',
  TND: '788',
  DZD: '012',
};

function buildConcertTcpFrame(amountMajor: number, currency: string): Buffer {
  const minor = Math.max(0, Math.round(amountMajor * 100));
  const curNum = ISO_4217_NUMERIC[(currency || 'EUR').toUpperCase()] || '978';
  const bodyStr = `011${String(minor).padStart(8, '0').slice(-8)}10${curNum}POS0000001`;
  const bodyBuf = Buffer.from(bodyStr, 'ascii');
  let lrc = 0x03; // include ETX
  for (const b of bodyBuf) lrc ^= b;
  lrc &= 0xff;
  return Buffer.concat([Buffer.from([0x02]), bodyBuf, Buffer.from([0x03, lrc])]);
}

function parseConcertTcpResponse(buf: Buffer): ServerCardTerminalDetails {
  const stxIdx = buf.indexOf(0x02);
  const etxIdx = buf.lastIndexOf(0x03);
  const slice = stxIdx >= 0 && etxIdx > stxIdx ? buf.subarray(stxIdx + 1, etxIdx) : buf;
  const text = slice.toString('ascii').replace(/[^\x20-\x7E]/g, '').trim();
  const statusChar = text.length >= 3 ? text[2] : '';
  const approved = statusChar === '0' || /\b(ACCEPTED|APPROVED|OK|00)\b/i.test(text);
  const cancelled = statusChar === '7' || /\b(CANCEL|ABORT)\b/i.test(text);

  const aidMatch = text.match(/A00000[0-9A-F]{4,20}/i);
  const authMatch = text.match(/(?:AUTH|AUT|CODE)[:=\s-]*([A-Z0-9]{4,12})/i);
  const refMatch = text.match(/(?:REF|TX|STAN)[:=\s-]*([A-Z0-9-]{4,32})/i);
  const last4Match = text.match(/(?:\*{2,}|X{2,}|LAST4[:=\s-]*)(\d{4})/i);

  const aid = aidMatch ? aidMatch[0].toUpperCase() : undefined;
  const brand = aid ? detectBrandFromAid(aid) : 'cb';

  return (
    sanitizeCardDetailsServer({
      status: approved ? 'accepted' : cancelled ? 'cancelled' : 'declined',
      authorizationCode: (authMatch?.[1] || (approved ? `LAN-${Date.now().toString().slice(-6)}` : '')).toUpperCase(),
      transactionReference: refMatch?.[1] || `EPLUS-${Date.now().toString(36).toUpperCase()}`,
      cardBrand: brand,
      maskedPanLast4: last4Match?.[1] ? `**** ${last4Match[1]}` : '',
      provider: 'concert_local',
      aid,
      capturedAt: new Date().toISOString(),
    }) || {
      status: approved ? 'accepted' : cancelled ? 'cancelled' : 'declined',
      authorizationCode: '',
      transactionReference: '',
      cardBrand: brand,
      maskedPanLast4: '',
      provider: 'concert_local',
    }
  );
}

export async function initiateTpeCharge(params: {
  provider: ServerTpeProviderKind;
  amount: number;
  currency: string;
  readerId?: string;
}): Promise<ServerTpeChargeSession> {
  pruneOldSessions();
  const provider = params.provider;
  const amount = Math.max(0.01, Math.round(Number(params.amount) * 100) / 100);
  const currency = (params.currency || 'EUR').trim().toUpperCase();
  const sessionId = crypto.randomUUID();

  if (provider === 'stripe_terminal') {
    const key = (process.env.STRIPE_SECRET_KEY || '').trim();
    const readerId = (params.readerId || process.env.STRIPE_TERMINAL_READER_ID || '').trim();
    if (!key) throw new Error('STRIPE_NOT_CONFIGURED');
    if (!readerId) throw new Error('READER_ID_REQUIRED');

    const minorUnits = Math.round(amount * 100);
    const piBody = new URLSearchParams({
      amount: String(minorUnits),
      currency: currency.toLowerCase(),
      'payment_method_types[]': 'card_present',
      capture_method: 'automatic',
    });
    const piResp = await fetch(`${STRIPE_API_BASE}/v1/payment_intents`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: piBody.toString(),
    });
    const piJson = (await piResp.json()) as { id?: string; error?: { message?: string } };
    if (!piResp.ok || !piJson.id) {
      throw new Error(piJson.error?.message || `Stripe PaymentIntent HTTP ${piResp.status}`);
    }

    const readerBody = new URLSearchParams({ payment_intent: piJson.id });
    const rdResp = await fetch(
      `${STRIPE_API_BASE}/v1/terminal/readers/${encodeURIComponent(readerId)}/process_payment_intent`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: readerBody.toString(),
      }
    );
    const rdJson = (await rdResp.json()) as { error?: { message?: string } };
    if (!rdResp.ok) {
      throw new Error(rdJson.error?.message || `Stripe Reader HTTP ${rdResp.status}`);
    }

    const session: StoredTpeSession = {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
      readerId,
      paymentIntentId: piJson.id,
      createdAtMs: Date.now(),
    };
    activeTpeSessions.set(sessionId, session);
    return {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
    };
  }

  if (provider === 'sumup_cloud') {
    const key = (process.env.SUMUP_API_KEY || '').trim();
    const merchant = (process.env.SUMUP_MERCHANT_CODE || '').trim();
    const readerId = (params.readerId || process.env.SUMUP_READER_ID || '').trim();
    if (!key || !merchant) throw new Error('SUMUP_NOT_CONFIGURED');
    if (!readerId) throw new Error('READER_ID_REQUIRED');

    const minorValue = Math.round(amount * 100);
    const resp = await fetch(
      `${SUMUP_API_BASE}/v0.1/merchants/${encodeURIComponent(merchant)}/readers/${encodeURIComponent(readerId)}/checkout`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          total_amount: {
            currency,
            minor_unit: 2,
            value: minorValue,
          },
          description: `POS-${sessionId.slice(0, 8).toUpperCase()}`,
        }),
      }
    );
    const json = (await resp.json()) as {
      data?: { client_transaction_id?: string };
      message?: string;
    };
    if (!resp.ok) {
      throw new Error(json.message || `SumUp HTTP ${resp.status}`);
    }
    const txId = json.data?.client_transaction_id || sessionId;
    const session: StoredTpeSession = {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
      readerId,
      externalCheckoutId: txId,
      createdAtMs: Date.now(),
    };
    activeTpeSessions.set(sessionId, session);
    return {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
    };
  }

  if (provider === 'square_terminal') {
    const token = (process.env.SQUARE_ACCESS_TOKEN || '').trim();
    const deviceId = (params.readerId || process.env.SQUARE_TERMINAL_DEVICE_ID || '').trim();
    if (!token) throw new Error('SQUARE_NOT_CONFIGURED');
    if (!deviceId) throw new Error('READER_ID_REQUIRED');

    const resp = await fetch(`${getSquareBase()}/v2/terminals/checkouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotency_key: sessionId,
        checkout: {
          amount_money: {
            amount: Math.round(amount * 100),
            currency,
          },
          device_options: {
            device_id: deviceId,
          },
        },
      }),
    });
    const json = (await resp.json()) as {
      checkout?: { id?: string; status?: string };
      errors?: Array<{ detail?: string }>;
    };
    if (!resp.ok || !json.checkout?.id) {
      throw new Error(json.errors?.[0]?.detail || `Square HTTP ${resp.status}`);
    }
    const session: StoredTpeSession = {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
      readerId: deviceId,
      externalCheckoutId: json.checkout.id,
      createdAtMs: Date.now(),
    };
    activeTpeSessions.set(sessionId, session);
    return {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
    };
  }

  if (provider === 'concert_local') {
    const host = (process.env.TPE_CONCERT_HOST || '').trim();
    const port = Number(process.env.TPE_CONCERT_PORT) || 8888;
    if (!host) throw new Error('CONCERT_LOCAL_NOT_CONFIGURED');

    const session: StoredTpeSession = {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
      readerId: 'concert_lan_default',
      createdAtMs: Date.now(),
    };
    activeTpeSessions.set(sessionId, session);

    const frame = buildConcertTcpFrame(amount, currency);
    const socket = net.connect({ host, port });
    const chunks: Buffer[] = [];
    let settled = false;

    session.socketCancel = () => {
      if (settled) return;
      settled = true;
      session.status = 'cancelled';
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    };

    socket.setTimeout(45000);
    socket.on('connect', () => {
      socket.write(frame);
    });
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      if (chunk.includes(0x03)) {
        try {
          socket.write(Buffer.from([0x06])); // ACK
        } catch {
          // ignore
        }
        if (!settled) {
          settled = true;
          const details = parseConcertTcpResponse(Buffer.concat(chunks));
          session.status = details.status;
          session.cardDetails = details;
        }
        socket.end();
      }
    });
    socket.on('timeout', () => {
      if (!settled) {
        settled = true;
        session.status = 'declined';
        session.errorMessage = 'TPE TCP timeout';
      }
      socket.destroy();
    });
    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        session.status = 'declined';
        session.errorMessage = err.message || 'TPE TCP connection failed';
      }
    });

    return {
      sessionId,
      provider,
      status: 'pending',
      amount,
      currency,
    };
  }

  throw new Error('UNSUPPORTED_SERVER_TPE_PROVIDER');
}

export async function pollTpeCharge(sessionId: string): Promise<ServerTpeChargeSession> {
  const session = activeTpeSessions.get(sessionId);
  if (!session) {
    throw new Error('SESSION_NOT_FOUND');
  }

  if (session.status !== 'pending') {
    return {
      sessionId: session.sessionId,
      provider: session.provider,
      status: session.status,
      amount: session.amount,
      currency: session.currency,
      cardDetails: session.cardDetails,
      errorMessage: session.errorMessage,
    };
  }

  if (session.provider === 'stripe_terminal' && session.paymentIntentId) {
    const key = (process.env.STRIPE_SECRET_KEY || '').trim();
    const resp = await fetch(
      `${STRIPE_API_BASE}/v1/payment_intents/${encodeURIComponent(session.paymentIntentId)}?expand[]=latest_charge`,
      { headers: { Authorization: `Bearer ${key}` } }
    );
    if (!resp.ok) throw new Error(`Stripe poll HTTP ${resp.status}`);
    const pi = (await resp.json()) as {
      id?: string;
      status?: string;
      latest_charge?: {
        id?: string;
        payment_method_details?: {
          card_present?: {
            brand?: string;
            last4?: string;
            receipt?: { authorization_code?: string; dedicated_file_name?: string };
          };
        };
      };
    };

    if (pi.status === 'succeeded') {
      const cp = pi.latest_charge?.payment_method_details?.card_present;
      const details = sanitizeCardDetailsServer({
        status: 'accepted',
        authorizationCode: cp?.receipt?.authorization_code || pi.id?.slice(-8) || 'APPROVED',
        transactionReference: pi.latest_charge?.id || pi.id || sessionId,
        cardBrand: cp?.brand || 'other',
        maskedPanLast4: cp?.last4 || '',
        terminalId: session.readerId,
        provider: 'stripe_terminal',
        aid: cp?.receipt?.dedicated_file_name,
        capturedAt: new Date().toISOString(),
      });
      session.status = 'accepted';
      session.cardDetails = details;
    } else if (pi.status === 'canceled') {
      session.status = 'cancelled';
    } else if (pi.status === 'requires_payment_method') {
      // Check reader status to see if action failed
      if (session.readerId) {
        const rdResp = await fetch(
          `${STRIPE_API_BASE}/v1/terminal/readers/${encodeURIComponent(session.readerId)}`,
          { headers: { Authorization: `Bearer ${key}` } }
        );
        if (rdResp.ok) {
          const rd = (await rdResp.json()) as {
            action?: { status?: string; failure_message?: string };
          };
          if (rd.action?.status === 'failed') {
            session.status = 'declined';
            session.errorMessage = rd.action.failure_message || 'Transaction refusée';
          }
        }
      }
    }
  } else if (session.provider === 'sumup_cloud' && session.externalCheckoutId) {
    const key = (process.env.SUMUP_API_KEY || '').trim();
    const resp = await fetch(
      `${SUMUP_API_BASE}/v0.1/me/transactions?client_transaction_id=${encodeURIComponent(session.externalCheckoutId)}`,
      { headers: { Authorization: `Bearer ${key}` } }
    );
    if (resp.ok) {
      const json = (await resp.json()) as {
        items?: Array<{
          status?: string;
          transaction_code?: string;
          auth_code?: string;
          card?: { last_4_digits?: string; type?: string };
        }>;
      };
      const tx = json.items?.[0];
      if (tx) {
        if (tx.status === 'SUCCESSFUL') {
          session.status = 'accepted';
          session.cardDetails = sanitizeCardDetailsServer({
            status: 'accepted',
            authorizationCode: tx.auth_code || tx.transaction_code || 'SUMUP',
            transactionReference: tx.transaction_code || session.externalCheckoutId,
            cardBrand: tx.card?.type || 'other',
            maskedPanLast4: tx.card?.last_4_digits || '',
            terminalId: session.readerId,
            provider: 'sumup_cloud',
            capturedAt: new Date().toISOString(),
          });
        } else if (tx.status === 'FAILED') {
          session.status = 'declined';
        } else if (tx.status === 'CANCELLED') {
          session.status = 'cancelled';
        }
      }
    }
  } else if (session.provider === 'square_terminal' && session.externalCheckoutId) {
    const token = (process.env.SQUARE_ACCESS_TOKEN || '').trim();
    const resp = await fetch(
      `${getSquareBase()}/v2/terminals/checkouts/${encodeURIComponent(session.externalCheckoutId)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      }
    );
    if (!resp.ok) throw new Error(`Square poll HTTP ${resp.status}`);
    const json = (await resp.json()) as {
      checkout?: {
        status?: string;
        payment_ids?: string[];
        cancel_reason?: string;
      };
    };
    const st = json.checkout?.status;
    if (st === 'COMPLETED') {
      let brand = 'other';
      let last4 = '';
      let authCode = 'SQUARE';
      const paymentId = json.checkout?.payment_ids?.[0];
      if (paymentId) {
        const payResp = await fetch(`${getSquareBase()}/v2/payments/${encodeURIComponent(paymentId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (payResp.ok) {
          const payJson = (await payResp.json()) as {
            payment?: {
              card_details?: {
                auth_result_code?: string;
                card?: { card_brand?: string; last_4?: string };
              };
            };
          };
          brand = payJson.payment?.card_details?.card?.card_brand || 'other';
          last4 = payJson.payment?.card_details?.card?.last_4 || '';
          authCode = payJson.payment?.card_details?.auth_result_code || paymentId.slice(-8);
        }
      }
      session.status = 'accepted';
      session.cardDetails = sanitizeCardDetailsServer({
        status: 'accepted',
        authorizationCode: authCode,
        transactionReference: paymentId || session.externalCheckoutId,
        cardBrand: brand,
        maskedPanLast4: last4,
        terminalId: session.readerId,
        provider: 'square_terminal',
        capturedAt: new Date().toISOString(),
      });
    } else if (st === 'CANCELED') {
      session.status = 'cancelled';
      session.errorMessage = json.checkout?.cancel_reason;
    } else if (st === 'CANCEL_REQUESTED') {
      session.status = 'pending';
    }
  }

  return {
    sessionId: session.sessionId,
    provider: session.provider,
    status: session.status,
    amount: session.amount,
    currency: session.currency,
    cardDetails: session.cardDetails,
    errorMessage: session.errorMessage,
  };
}

export async function cancelTpeCharge(sessionId: string): Promise<ServerTpeChargeSession> {
  const session = activeTpeSessions.get(sessionId);
  if (!session) {
    throw new Error('SESSION_NOT_FOUND');
  }

  if (session.provider === 'stripe_terminal' && session.readerId) {
    const key = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (key) {
      await fetch(
        `${STRIPE_API_BASE}/v1/terminal/readers/${encodeURIComponent(session.readerId)}/cancel_action`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}` },
        }
      );
    }
    session.status = 'cancelled';
  } else if (session.provider === 'sumup_cloud' && session.readerId) {
    const key = (process.env.SUMUP_API_KEY || '').trim();
    const merchant = (process.env.SUMUP_MERCHANT_CODE || '').trim();
    if (key && merchant) {
      await fetch(
        `${SUMUP_API_BASE}/v0.1/merchants/${encodeURIComponent(merchant)}/readers/${encodeURIComponent(session.readerId)}/terminate`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}` },
        }
      );
    }
    session.status = 'cancelled';
  } else if (session.provider === 'square_terminal' && session.externalCheckoutId) {
    const token = (process.env.SQUARE_ACCESS_TOKEN || '').trim();
    if (token) {
      await fetch(
        `${getSquareBase()}/v2/terminals/checkouts/${encodeURIComponent(session.externalCheckoutId)}/cancel`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );
    }
    session.status = 'cancelled';
  } else if (session.provider === 'concert_local' && session.socketCancel) {
    session.socketCancel();
  } else {
    session.status = 'cancelled';
  }

  return {
    sessionId: session.sessionId,
    provider: session.provider,
    status: session.status,
    amount: session.amount,
    currency: session.currency,
    cardDetails: session.cardDetails,
  };
}
