import { useEffect, useRef } from 'react';
import type {
  BarcodeScannerMode,
  BarcodeScannerSuffix,
  Product,
  ShopSettings,
} from '../types';

export interface ScannerRuntimeConfig {
  enabled: boolean;
  mode: BarcodeScannerMode;
  deviceName: string;
  suffixKey: BarcodeScannerSuffix;
  azertyFix: boolean;
  interKeyMs: number;
  minLength: number;
  prefixStrip: string;
  suffixStrip: string;
  soundBeep: boolean;
  continuousScan: boolean;
  serialBaudRate: number;
}

export const DEFAULT_SCANNER_CONFIG: ScannerRuntimeConfig = {
  enabled: true,
  mode: 'hybrid',
  deviceName: '',
  suffixKey: 'enter',
  azertyFix: false,
  interKeyMs: 80,
  minLength: 3,
  prefixStrip: '',
  suffixStrip: '',
  soundBeep: true,
  continuousScan: true,
  serialBaudRate: 9600,
};

export function normalizeScannerConfig(
  settings?: Partial<ShopSettings> | null
): ScannerRuntimeConfig {
  const mode = settings?.scannerMode;
  const suffixKey = settings?.scannerSuffixKey;
  const baud = Number(settings?.scannerSerialBaudRate);
  return {
    enabled: settings?.scannerEnabled !== false,
    mode:
      mode === 'hybrid' ||
      mode === 'hid_keyboard' ||
      mode === 'usb_serial' ||
      mode === 'camera_only'
        ? mode
        : 'hybrid',
    deviceName: typeof settings?.scannerDeviceName === 'string' ? settings.scannerDeviceName : '',
    suffixKey:
      suffixKey === 'enter' || suffixKey === 'tab' || suffixKey === 'none' ? suffixKey : 'enter',
    azertyFix: Boolean(settings?.scannerAzertyFix),
    interKeyMs: Math.min(300, Math.max(20, Math.round(Number(settings?.scannerInterKeyMs) || 80))),
    minLength: Math.min(32, Math.max(2, Math.round(Number(settings?.scannerMinLength) || 3))),
    prefixStrip:
      typeof settings?.scannerPrefixStrip === 'string' ? settings.scannerPrefixStrip : '',
    suffixStrip:
      typeof settings?.scannerSuffixStrip === 'string' ? settings.scannerSuffixStrip : '',
    soundBeep: settings?.scannerSoundBeep !== false,
    continuousScan: settings?.scannerContinuousScan !== false,
    serialBaudRate: [4800, 9600, 19200, 38400, 57600, 115200].includes(baud) ? baud : 9600,
  };
}

/**
 * Converts text emitted by a US-QWERTY configured HID 2D Imager on a French AZERTY OS
 * back to the intended US-QWERTY characters (digits, URL punctuation, A/Q, W/Z, M/;).
 */
const AZERTY_TO_QWERTY_MAP: Record<string, string> = {
  '&': '1',
  'é': '2',
  '"': '3',
  "'": '4',
  '(': '5',
  '-': '6',
  'è': '7',
  '_': '8',
  'ç': '9',
  'à': '0',
  a: 'q',
  A: 'Q',
  q: 'a',
  Q: 'A',
  z: 'w',
  Z: 'W',
  w: 'z',
  W: 'Z',
  m: ';',
  M: ':',
  ',': 'm',
  '?': 'M',
  ';': ',',
  '.': '<',
  ':': '.',
  '/': '>',
  '!': '/',
  '§': '?',
  ')': '-',
  '°': '_',
  '^': '[',
  '$': ']',
  '¨': '{',
  '£': '}',
  'ù': "'",
  '%': '"',
};

const AZERTY_ARTIFACT_REGEX = /[&é"'(-è_çà!§°ù£^¨]/;

export function normalizeAzertyScannerText(raw: string): string {
  if (!raw) return '';
  // If string already starts with a cleanly decoded URL or GA-QR prefix and has no AZERTY artifacts, keep intact
  if (/^(https?:\/\/|ga-qr[-:])/i.test(raw) && !/[éèçà§°ù£]/.test(raw)) {
    return raw;
  }
  const hasStrongAzertyMarkers =
    AZERTY_ARTIFACT_REGEX.test(raw) || /httpsM!!|httpM!!|\?ar\)|&d\)/i.test(raw);
  if (!hasStrongAzertyMarkers) {
    return raw;
  }
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    out += AZERTY_TO_QWERTY_MAP[ch] ?? ch;
  }
  return out;
}

export function extractQrCodeTokenFromPayload(rawInput: string): string {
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
    // keep raw token
  }

  if (token.toUpperCase().startsWith('GA-QR:')) {
    token = token.slice(6).trim();
  }
  token = token.replace(/\/+$/, '');
  return token;
}

export function cleanScannedPayload(
  rawInput: string,
  config: ScannerRuntimeConfig
): {
  raw: string;
  normalized: string;
  lookupCode: string;
} {
  let value = (rawInput || '').replace(/[\r\n\t\0]/g, '').trim();
  const raw = value;
  if (!value) {
    return { raw: '', normalized: '', lookupCode: '' };
  }

  if (config.azertyFix) {
    value = normalizeAzertyScannerText(value);
  }

  if (config.prefixStrip && value.startsWith(config.prefixStrip)) {
    value = value.slice(config.prefixStrip.length);
  }
  if (config.suffixStrip && value.endsWith(config.suffixStrip)) {
    value = value.slice(0, value.length - config.suffixStrip.length);
  }

  value = value.trim();
  const lookupCode = extractQrCodeTokenFromPayload(value);
  return { raw, normalized: value, lookupCode };
}

export function findMatchingProductByScan(
  products: Product[],
  rawOrCleaned: string
): Product | undefined {
  const token = extractQrCodeTokenFromPayload(rawOrCleaned);
  if (!token) return undefined;
  const lower = token.toLowerCase();
  const stripped = lower.startsWith('ga-qr-') ? lower.slice(6).trim() : lower;

  return (
    products.find((p) => p.id.toLowerCase() === lower) ||
    products.find((p) => (p.qrToken || '').toLowerCase() === lower) ||
    products.find((p) => p.code.toLowerCase() === stripped || p.code.toLowerCase() === lower) ||
    products.find((p) =>
      (p.photos || []).some((ph) => (ph.photoCode || '').toLowerCase() === stripped)
    )
  );
}

export function playScanTone(kind: 'ok' | 'err', enabled = true): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (kind === 'ok') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1850, now);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
      osc.onended = () => {
        void ctx.close().catch(() => {});
      };
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.setValueAtTime(240, now + 0.09);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.21);
      osc.onended = () => {
        void ctx.close().catch(() => {});
      };
    }
  } catch {
    // ignore audio block
  }
}

// ============================================================================
// Web Serial (USB-COM / VCP 2D Imager) Connection Manager
// ============================================================================

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

let activeSerialPort: SerialPortLike | null = null;
let activeSerialReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let activeSerialConnected = false;
let activeSerialLabel = '';
const serialDataListeners = new Set<(rawLine: string) => void>();
const serialStatusListeners = new Set<(connected: boolean, label: string) => void>();

function notifySerialStatus(): void {
  for (const listener of serialStatusListeners) {
    try {
      listener(activeSerialConnected, activeSerialLabel);
    } catch {
      // ignore
    }
  }
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as NavigatorWithSerial).serial);
}

export function getSerialScannerStatus(): { connected: boolean; label: string } {
  return { connected: activeSerialConnected, label: activeSerialLabel };
}

export function subscribeSerialScannerData(listener: (rawLine: string) => void): () => void {
  serialDataListeners.add(listener);
  return () => {
    serialDataListeners.delete(listener);
  };
}

export function subscribeSerialScannerStatus(
  listener: (connected: boolean, label: string) => void
): () => void {
  serialStatusListeners.add(listener);
  listener(activeSerialConnected, activeSerialLabel);
  return () => {
    serialStatusListeners.delete(listener);
  };
}

export async function disconnectSerialScanner(): Promise<void> {
  activeSerialConnected = false;
  activeSerialLabel = '';
  try {
    if (activeSerialReader) {
      await activeSerialReader.cancel().catch(() => {});
      activeSerialReader.releaseLock();
      activeSerialReader = null;
    }
  } catch {
    // ignore
  }
  try {
    if (activeSerialPort) {
      await activeSerialPort.close().catch(() => {});
      activeSerialPort = null;
    }
  } catch {
    // ignore
  }
  notifySerialStatus();
}

export async function connectSerialScanner(baudRate = 9600): Promise<{
  ok: boolean;
  label?: string;
  reason?: 'UNSUPPORTED' | 'CANCELLED' | 'FAILED';
}> {
  if (!isWebSerialSupported()) {
    return { ok: false, reason: 'UNSUPPORTED' };
  }
  try {
    const serialApi = (navigator as NavigatorWithSerial).serial!;
    const port = await serialApi.requestPort();
    await disconnectSerialScanner();
    await port.open({ baudRate });

    const info = port.getInfo?.();
    const label = info?.usbVendorId
      ? `USB-COM (${info.usbVendorId.toString(16).toUpperCase()}:${(info.usbProductId || 0)
          .toString(16)
          .toUpperCase()}) @ ${baudRate}`
      : `USB-COM 2D Imager @ ${baudRate}`;

    activeSerialPort = port;
    activeSerialConnected = true;
    activeSerialLabel = label;
    notifySerialStatus();

    if (port.readable) {
      const reader = port.readable.getReader();
      activeSerialReader = reader;
      const decoder = new TextDecoder();
      let lineBuffer = '';
      let flushTimer: number | null = null;

      const emitLine = (text: string) => {
        const clean = text.replace(/[\r\n\0]/g, '').trim();
        if (!clean) return;
        for (const fn of serialDataListeners) {
          try {
            fn(clean);
          } catch {
            // ignore
          }
        }
      };

      void (async () => {
        try {
          while (activeSerialConnected) {
            const { value, done } = await reader.read();
            if (done) break;
            if (!value) continue;
            if (flushTimer !== null) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            lineBuffer += decoder.decode(value, { stream: true });
            const parts = lineBuffer.split(/[\r\n]+/);
            if (parts.length > 1) {
              for (let i = 0; i < parts.length - 1; i += 1) {
                emitLine(parts[i]);
              }
              lineBuffer = parts[parts.length - 1];
            }
            if (lineBuffer.trim()) {
              flushTimer = window.setTimeout(() => {
                const pending = lineBuffer;
                lineBuffer = '';
                emitLine(pending);
              }, 110);
            }
          }
        } catch {
          // port closed or disconnected
        } finally {
          if (flushTimer !== null) clearTimeout(flushTimer);
          await disconnectSerialScanner();
        }
      })();
    }

    return { ok: true, label };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotFoundError' || name === 'AbortError') {
      return { ok: false, reason: 'CANCELLED' };
    }
    return { ok: false, reason: 'FAILED' };
  }
}

// ============================================================================
// React Hook: Unified 2D Imager Listener (HID Keyboard Wedge + USB-COM Serial)
// ============================================================================

export interface ScanEventMeta {
  source: 'hid_keyboard' | 'usb_serial';
  raw: string;
  normalized: string;
  durationMs: number;
}

interface UseHardwareBarcodeScannerOptions {
  enabled: boolean;
  config: ScannerRuntimeConfig;
  paused?: boolean;
  allowInsideInputs?: boolean;
  onScan: (lookupCode: string, meta: ScanEventMeta) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function useHardwareBarcodeScanner({
  enabled,
  config,
  paused = false,
  allowInsideInputs = false,
  onScan,
}: UseHardwareBarcodeScannerOptions): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    if (!enabled || paused || !config.enabled || config.mode === 'camera_only') {
      return;
    }

    const listenHid =
      config.mode === 'hybrid' || config.mode === 'hid_keyboard';
    const listenSerial =
      config.mode === 'hybrid' || config.mode === 'usb_serial';

    let unsubSerial: (() => void) | undefined;
    if (listenSerial) {
      unsubSerial = subscribeSerialScannerData((rawLine) => {
        const cfg = configRef.current;
        const cleaned = cleanScannedPayload(rawLine, cfg);
        if (cleaned.lookupCode.length >= cfg.minLength) {
          onScanRef.current(cleaned.lookupCode, {
            source: 'usb_serial',
            raw: cleaned.raw,
            normalized: cleaned.normalized,
            durationMs: 0,
          });
        }
      });
    }

    if (!listenHid) {
      return () => {
        unsubSerial?.();
      };
    }

    let buffer = '';
    let firstKeyAt = 0;
    let lastKeyAt = 0;
    let idleTimer: number | null = null;
    let lastEmittedAt = 0;
    let lastEmittedRaw = '';

    const resetBuffer = () => {
      buffer = '';
      firstKeyAt = 0;
      lastKeyAt = 0;
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const emitBuffer = (sourceRaw: string) => {
      const cfg = configRef.current;
      const now = Date.now();
      const durationMs = firstKeyAt > 0 ? Math.max(0, now - firstKeyAt) : 0;
      const avgPerChar = sourceRaw.length > 1 ? durationMs / (sourceRaw.length - 1) : 0;
      resetBuffer();

      if (sourceRaw.length < cfg.minLength) return;
      // Reject slow manual typing unless buffer was accumulated exclusively outside editable fields
      if (avgPerChar > cfg.interKeyMs * 1.45 && sourceRaw.length < 16) {
        return;
      }

      const cleaned = cleanScannedPayload(sourceRaw, cfg);
      if (cleaned.lookupCode.length < cfg.minLength) return;

      if (
        cleaned.raw === lastEmittedRaw &&
        now - lastEmittedAt < (cfg.continuousScan ? 350 : 1200)
      ) {
        return;
      }
      lastEmittedRaw = cleaned.raw;
      lastEmittedAt = now;

      onScanRef.current(cleaned.lookupCode, {
        source: 'hid_keyboard',
        raw: cleaned.raw,
        normalized: cleaned.normalized,
        durationMs,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const cfg = configRef.current;

      const targetEditable = isEditableElement(e.target);
      if (targetEditable && !allowInsideInputs) {
        // Still allow burst inside explicit scanner-friendly inputs ONLY if marked
        const el = e.target as HTMLElement;
        if (el.dataset?.scannerInput !== 'true') {
          resetBuffer();
          return;
        }
      }

      const now = Date.now();

      const isTerminator =
        (cfg.suffixKey === 'enter' && e.key === 'Enter') ||
        (cfg.suffixKey === 'tab' && e.key === 'Tab') ||
        (cfg.suffixKey === 'none' && (e.key === 'Enter' || e.key === 'Tab'));

      if (isTerminator) {
        if (buffer.length >= cfg.minLength) {
          // Only intercept Enter/Tab when it actually terminates a fast scanner burst
          const elapsedSinceLast = now - lastKeyAt;
          if (elapsedSinceLast <= cfg.interKeyMs * 2.5) {
            e.preventDefault();
            e.stopPropagation();
            const captured = buffer;
            emitBuffer(captured);
            return;
          }
        }
        resetBuffer();
        return;
      }

      if (e.key.length === 1) {
        if (buffer.length === 0 || now - lastKeyAt > cfg.interKeyMs * 2.2) {
          buffer = e.key;
          firstKeyAt = now;
        } else {
          buffer += e.key;
        }
        lastKeyAt = now;

        if (idleTimer !== null) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }

        if (cfg.suffixKey === 'none') {
          idleTimer = window.setTimeout(() => {
            if (buffer.length >= cfg.minLength) {
              emitBuffer(buffer);
            } else {
              resetBuffer();
            }
          }, Math.max(90, cfg.interKeyMs * 2));
        } else {
          idleTimer = window.setTimeout(() => {
            resetBuffer();
          }, Math.max(400, cfg.interKeyMs * 5));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      resetBuffer();
      unsubSerial?.();
    };
  }, [
    enabled,
    paused,
    allowInsideInputs,
    config.enabled,
    config.mode,
    config.suffixKey,
    config.interKeyMs,
    config.minLength,
    config.azertyFix,
    config.prefixStrip,
    config.suffixStrip,
    config.continuousScan,
  ]);
}
