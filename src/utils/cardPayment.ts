import type {
  CardBrand,
  CardTerminalDetails,
  CardTransactionStatus,
  CustomerPurchase,
  PosInvoice,
  TpeProviderKind,
} from '../types';
import { convertBetweenCurrencies } from './currency';

const VALID_CARD_BRANDS = new Set<CardBrand>([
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

const VALID_CARD_STATUSES = new Set<CardTransactionStatus>([
  'accepted',
  'declined',
  'pending',
  'cancelled',
]);

const VALID_TPE_PROVIDERS = new Set<TpeProviderKind>([
  'manual_tpe',
  'stripe_terminal',
  'sumup_cloud',
  'square_terminal',
  'concert_serial',
  'concert_local',
]);

export const CARD_BRAND_OPTIONS: Array<{ value: CardBrand; label: string }> = [
  { value: 'visa', label: 'VISA' },
  { value: 'mastercard', label: 'Mastercard' },
  { value: 'cb', label: 'CB (Carte Bancaire)' },
  { value: 'amex', label: 'American Express' },
  { value: 'maestro', label: 'Maestro' },
  { value: 'discover', label: 'Discover' },
  { value: 'diners', label: 'Diners Club' },
  { value: 'unionpay', label: 'UnionPay' },
  { value: 'other', label: 'Autre / Other' },
];

export function formatCardBrandLabel(brand?: CardBrand, customLabel?: string): string {
  const custom = typeof customLabel === 'string' ? customLabel.trim() : '';
  if (custom) return custom;
  switch (brand) {
    case 'visa':
      return 'VISA';
    case 'mastercard':
      return 'Mastercard';
    case 'cb':
      return 'CB';
    case 'amex':
      return 'AMEX';
    case 'maestro':
      return 'Maestro';
    case 'discover':
      return 'Discover';
    case 'diners':
      return 'Diners';
    case 'unionpay':
      return 'UnionPay';
    default:
      return 'Carte';
  }
}

export function normalizeCardBrand(value: unknown): CardBrand {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (VALID_CARD_BRANDS.has(raw as CardBrand)) {
    return raw as CardBrand;
  }
  if (raw.includes('visa')) return 'visa';
  if (raw.includes('master')) return 'mastercard';
  if (raw === 'cb' || raw.includes('carte bancaire') || raw.includes('cartebancaire')) return 'cb';
  if (raw.includes('amex') || raw.includes('american')) return 'amex';
  if (raw.includes('maestro')) return 'maestro';
  if (raw.includes('discover')) return 'discover';
  if (raw.includes('diners')) return 'diners';
  if (raw.includes('unionpay') || raw.includes('cup')) return 'unionpay';
  return 'other';
}

export function detectCardBrandFromAid(aidRaw?: string): CardBrand {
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

/**
 * Extracts strictly the last 4 digits from any user/terminal input and discards everything else.
 * Never returns more than 4 digits.
 */
export function extractLast4Digits(input: unknown): string {
  if (typeof input !== 'string' && typeof input !== 'number') return '';
  const digits = String(input).replace(/\D/g, '');
  if (digits.length < 4) return digits;
  return digits.slice(-4);
}

/**
 * Enforces strict PCI-DSS masking: `**** XXXX`.
 */
export function maskPanLast4(input: unknown): string {
  const last4 = extractLast4Digits(input);
  if (last4.length !== 4) return '';
  return `**** ${last4}`;
}

/**
 * Sanitizes CardTerminalDetails and guarantees NO full PAN, expiry, or CVV survives.
 */
export function sanitizeCardDetails(raw: unknown): CardTerminalDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const statusRaw = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : 'pending';
  const status: CardTransactionStatus = VALID_CARD_STATUSES.has(statusRaw as CardTransactionStatus)
    ? (statusRaw as CardTransactionStatus)
    : 'pending';

  const authorizationCode =
    typeof obj.authorizationCode === 'string'
      ? obj.authorizationCode.trim().toUpperCase().slice(0, 64)
      : '';
  const transactionReference =
    typeof obj.transactionReference === 'string'
      ? obj.transactionReference.trim().slice(0, 128)
      : '';

  const maskedPanLast4 = maskPanLast4(
    obj.maskedPanLast4 ?? obj.last4 ?? obj.panLast4 ?? obj.pan ?? obj.cardNumber
  );

  const cardBrand = normalizeCardBrand(obj.cardBrand);
  const cardBrandLabel =
    typeof obj.cardBrandLabel === 'string' && obj.cardBrandLabel.trim()
      ? obj.cardBrandLabel.trim().slice(0, 40)
      : undefined;

  const terminalId =
    typeof obj.terminalId === 'string' && obj.terminalId.trim()
      ? obj.terminalId.trim().slice(0, 64)
      : undefined;

  const providerRaw = typeof obj.provider === 'string' ? obj.provider.trim() : '';
  const provider = VALID_TPE_PROVIDERS.has(providerRaw as TpeProviderKind)
    ? (providerRaw as TpeProviderKind)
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

export function isCardPaymentComplete(details?: CardTerminalDetails | null): boolean {
  if (!details) return false;
  if (details.status !== 'accepted') return false;
  if (!details.authorizationCode || !details.authorizationCode.trim()) return false;
  if (!details.transactionReference || !details.transactionReference.trim()) return false;
  if (!details.cardBrand) return false;
  return extractLast4Digits(details.maskedPanLast4).length === 4;
}

export function collectInvoiceCardDetails(invoice?: Partial<PosInvoice> | null): CardTerminalDetails[] {
  if (!invoice) return [];
  const results: CardTerminalDetails[] = [];
  const seen = new Set<string>();
  const pushClean = (raw?: CardTerminalDetails | null) => {
    const clean = sanitizeCardDetails(raw);
    if (!clean) return;
    const key = `${clean.authorizationCode}|${clean.transactionReference}|${clean.maskedPanLast4}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(clean);
  };
  if (invoice.cardDetails) {
    pushClean(invoice.cardDetails);
  }
  if (Array.isArray(invoice.paymentBreakdown)) {
    for (const split of invoice.paymentBreakdown) {
      if (split?.method === 'card' && split.cardDetails) {
        pushClean(split.cardDetails);
      }
    }
  }
  return results;
}

export function formatCardSummaryLine(details: CardTerminalDetails): string {
  const brand = formatCardBrandLabel(details.cardBrand, details.cardBrandLabel);
  const parts = [
    brand,
    details.maskedPanLast4 || '**** ----',
    details.authorizationCode ? `Auth: ${details.authorizationCode}` : '',
    details.transactionReference ? `Réf: ${details.transactionReference}` : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

export function formatCardReceiptLines(
  detailsInput: CardTerminalDetails | CardTerminalDetails[],
  lang: string
): string[] {
  const list = Array.isArray(detailsInput) ? detailsInput : [detailsInput];
  const validList = list.filter((d) => isCardPaymentComplete(d));
  if (validList.length === 0) return [];
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const acceptedText = isAr ? 'مقبول' : isEn ? 'Accepted' : isEs ? 'Aceptada' : 'Accepté';
  const cardPrefix = isAr ? 'البطاقة' : isEn ? 'Card' : isEs ? 'Tarjeta' : 'Carte';
  const statusPrefix = isAr ? 'حالة الدفع TPE' : isEn ? 'Card Status' : isEs ? 'Estado TPE' : 'Statut TPE';
  const lines: string[] = [];
  validList.forEach((d) => {
    const brand = formatCardBrandLabel(d.cardBrand, d.cardBrandLabel);
    lines.push(`${statusPrefix} : ${acceptedText} (${brand} ${d.maskedPanLast4})`);
    lines.push(
      `${cardPrefix} : Auth ${d.authorizationCode} · ${isEs ? 'Ref' : isEn ? 'Ref' : isAr ? 'مرجع' : 'Réf'} ${d.transactionReference}${
        d.terminalId ? ` · TPE ${d.terminalId}` : ''
      }`
    );
  });
  return lines;
}

export function collectPurchaseCardDetails(purchase?: Partial<CustomerPurchase> | null): CardTerminalDetails | undefined {
  if (!purchase?.cardDetails) return undefined;
  return sanitizeCardDetails(purchase.cardDetails);
}

export function convertAmountForTpe(
  amountInDisplayCurrency: number,
  displayCurrency: string,
  tpeCurrency?: string
): { amount: number; currency: string } {
  const target = (tpeCurrency || displayCurrency || 'MAD').toUpperCase();
  const normalizedTarget = target === 'DH' ? 'MAD' : target;
  const converted = convertBetweenCurrencies(amountInDisplayCurrency, displayCurrency, normalizedTarget);
  return {
    amount: Math.max(0, Math.round(converted * 100) / 100),
    currency: normalizedTarget,
  };
}

// =============================================================================
// Concert E+ Protocol (Browser Web Serial API — USB/RS-232 French/European TPE)
// Frame: <STX> + posId(2) + answerFlag(1) + amount(8) + paymentMode(1) + txType(1) + currency(3) + privateData(10) + <ETX> + <LRC>
// =============================================================================

const ISO_4217_NUMERIC: Record<string, string> = {
  EUR: '978',
  USD: '840',
  GBP: '826',
  CAD: '124',
  CHF: '756',
  MAD: '504',
  DH: '504',
  TND: '788',
  DZD: '012',
};

export function iso4217NumericCode(currency: string): string {
  return ISO_4217_NUMERIC[(currency || 'EUR').toUpperCase()] || '978';
}

export function computeConcertLrc(payloadAndEtx: Uint8Array): number {
  let lrc = 0;
  for (let i = 0; i < payloadAndEtx.length; i += 1) {
    lrc ^= payloadAndEtx[i];
  }
  return lrc & 0xff;
}

export function buildConcertRequestFrame(options: {
  amountMajor: number;
  currency: string;
  posId?: string;
  privateData?: string;
}): Uint8Array {
  const minorUnits = Math.max(0, Math.round((Number(options.amountMajor) || 0) * 100));
  const posId = (options.posId || '01').padStart(2, '0').slice(0, 2);
  const answerFlag = '1'; // 1 = full status response expected
  const amountStr = String(minorUnits).padStart(8, '0').slice(-8);
  const paymentMode = '1'; // 1 = card
  const txType = '0'; // 0 = debit / purchase
  const curNumeric = iso4217NumericCode(options.currency);
  const privateData = (options.privateData || 'POS0000001').padEnd(10, ' ').slice(0, 10);

  const bodyStr = `${posId}${answerFlag}${amountStr}${paymentMode}${txType}${curNumeric}${privateData}`;
  const encoder = new TextEncoder();
  const bodyBytes = encoder.encode(bodyStr);

  // LRC is XOR of all bytes from after STX up to and including ETX
  const lrcInput = new Uint8Array(bodyBytes.length + 1);
  lrcInput.set(bodyBytes, 0);
  lrcInput[bodyBytes.length] = 0x03; // ETX
  const lrc = computeConcertLrc(lrcInput);

  const frame = new Uint8Array(1 + bodyBytes.length + 2);
  frame[0] = 0x02; // STX
  frame.set(bodyBytes, 1);
  frame[1 + bodyBytes.length] = 0x03; // ETX
  frame[1 + bodyBytes.length + 1] = lrc;
  return frame;
}

export function parseConcertResponseFrame(rawBytes: Uint8Array, provider: TpeProviderKind = 'concert_serial'): CardTerminalDetails {
  // Strip STX (0x02), ETX (0x03), LRC trailing byte, and control chars (ACK 0x06 / NAK 0x15 / ENQ 0x05)
  const stxIndex = rawBytes.indexOf(0x02);
  const etxIndex = rawBytes.lastIndexOf(0x03);
  const slice =
    stxIndex >= 0 && etxIndex > stxIndex
      ? rawBytes.slice(stxIndex + 1, etxIndex)
      : rawBytes.filter((b) => b >= 0x20 && b <= 0x7e);
  const text = new TextDecoder('ascii', { fatal: false }).decode(slice).trim();

  // Standard Concert E+ response begins with posId(2) + status(1) + amount(8) + cur(3) + private(10) + optional TLV/metadata
  const statusChar = text.length >= 3 ? text[2] : '';
  const approved = statusChar === '0' || /\b(ACCEPTED|APPROVED|OK|00)\b/i.test(text);
  const cancelled = statusChar === '7' || /\b(CANCEL|ABORT)\b/i.test(text);

  // Extract optional AID, auth code, reference, and last4 safely without ever retaining full PAN
  const aidMatch = text.match(/A00000[0-9A-F]{4,20}/i);
  const authMatch = text.match(/(?:AUTH|AUT|CODE)[:=\s-]*([A-Z0-9]{4,12})/i);
  const refMatch = text.match(/(?:REF|TX|STAN)[:=\s-]*([A-Z0-9-]{4,32})/i);
  const last4Match = text.match(/(?:\*{2,}|X{2,}|LAST4[:=\s-]*)(\d{4})/i);

  const aid = aidMatch ? aidMatch[0].toUpperCase() : undefined;
  const brand = aid ? detectCardBrandFromAid(aid) : 'cb';
  const authCode = (authMatch?.[1] || (approved ? text.slice(24, 30).replace(/[^A-Z0-9]/gi, '') : '') || (approved ? `CONCERT-${Date.now().toString().slice(-6)}` : '')).toUpperCase();
  const txRef = refMatch?.[1] || `EPLUS-${Date.now().toString(36).toUpperCase()}`;
  const last4 = last4Match?.[1] || '';

  return sanitizeCardDetails({
    status: approved ? 'accepted' : cancelled ? 'cancelled' : 'declined',
    authorizationCode: authCode,
    transactionReference: txRef,
    cardBrand: brand,
    maskedPanLast4: last4 ? `**** ${last4}` : '',
    provider,
    aid,
    capturedAt: new Date().toISOString(),
  }) || {
    status: approved ? 'accepted' : cancelled ? 'cancelled' : 'declined',
    authorizationCode: authCode,
    transactionReference: txRef,
    cardBrand: brand,
    maskedPanLast4: last4 ? `**** ${last4}` : '',
    provider,
  };
}

interface WebSerialPortLike {
  open(opts: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

interface NavigatorSerialLike {
  requestPort?: () => Promise<WebSerialPortLike>;
  getPorts?: () => Promise<WebSerialPortLike[]>;
}

let cachedConcertPort: WebSerialPortLike | null = null;

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export async function requestConcertSerialPort(): Promise<{ ok: boolean; label: string }> {
  const navSerial = (typeof navigator !== 'undefined' ? (navigator as unknown as { serial?: NavigatorSerialLike }).serial : undefined);
  if (!navSerial?.requestPort) {
    throw new Error('WEB_SERIAL_UNSUPPORTED');
  }
  const port = await navSerial.requestPort();
  cachedConcertPort = port;
  const info = port.getInfo?.();
  const label = info?.usbVendorId
    ? `USB TPE (${info.usbVendorId.toString(16).toUpperCase()}:${(info.usbProductId || 0).toString(16).toUpperCase()})`
    : 'TPE Concert E+ (USB/Série)';
  return { ok: true, label };
}

export async function listConcertSerialPortsCount(): Promise<number> {
  const navSerial = (typeof navigator !== 'undefined' ? (navigator as unknown as { serial?: NavigatorSerialLike }).serial : undefined);
  if (!navSerial?.getPorts) return 0;
  const ports = await navSerial.getPorts();
  if (!cachedConcertPort && ports.length > 0) {
    cachedConcertPort = ports[0];
  }
  return ports.length;
}

export async function chargeViaConcertWebSerial(options: {
  amountMajor: number;
  currency: string;
  baudRate?: number;
  signal?: AbortSignal;
}): Promise<CardTerminalDetails> {
  const navSerial = (typeof navigator !== 'undefined' ? (navigator as unknown as { serial?: NavigatorSerialLike }).serial : undefined);
  if (!navSerial?.requestPort) {
    throw new Error('WEB_SERIAL_UNSUPPORTED');
  }

  let port = cachedConcertPort;
  if (!port && navSerial.getPorts) {
    const authorized = await navSerial.getPorts();
    if (authorized.length > 0) {
      port = authorized[0];
      cachedConcertPort = port;
    }
  }
  if (!port) {
    port = await navSerial.requestPort();
    cachedConcertPort = port;
  }

  const baudRate = options.baudRate === 115200 ? 115200 : 9600;
  await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });

  const frame = buildConcertRequestFrame({
    amountMajor: options.amountMajor,
    currency: options.currency,
  });

  const chunks: Uint8Array[] = [];
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;

  try {
    if (port.writable) {
      writer = port.writable.getWriter();
      await writer.write(frame);
      writer.releaseLock();
      writer = null;
    }

    if (port.readable) {
      reader = port.readable.getReader();
      const timeoutMs = 45000;
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        if (options.signal?.aborted) {
          throw new Error('ABORTED');
        }
        const readPromise = reader.read();
        const timeoutPromise = new Promise<{ value?: Uint8Array; done: boolean }>((resolve) =>
          setTimeout(() => resolve({ done: true }), 1500)
        );
        const { value, done } = await Promise.race([readPromise, timeoutPromise]);
        if (value && value.length > 0) {
          chunks.push(value);
          // Send ACK (0x06) if ETX present in payload
          if (value.includes(0x03)) {
            if (port.writable) {
              const ackWriter = port.writable.getWriter();
              await ackWriter.write(new Uint8Array([0x06]));
              ackWriter.releaseLock();
            }
            break;
          }
        }
        if (done && chunks.length > 0) {
          break;
        }
      }
    }
  } finally {
    try {
      if (writer) writer.releaseLock();
    } catch {
      // ignore
    }
    try {
      if (reader) {
        await reader.cancel();
        reader.releaseLock();
      }
    } catch {
      // ignore
    }
    try {
      await port.close();
    } catch {
      // ignore
    }
  }

  if (options.signal?.aborted) {
    return {
      status: 'cancelled',
      authorizationCode: '',
      transactionReference: '',
      cardBrand: 'cb',
      maskedPanLast4: '',
      provider: 'concert_serial',
    };
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  if (totalLen === 0) {
    throw new Error('CONCERT_SERIAL_TIMEOUT');
  }
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return parseConcertResponseFrame(merged, 'concert_serial');
}
