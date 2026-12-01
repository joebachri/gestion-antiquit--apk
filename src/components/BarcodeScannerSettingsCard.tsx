import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Keyboard,
  Link2,
  ScanBarcode,
  SlidersHorizontal,
  Smartphone,
  Unlink,
  Usb,
  Volume2,
} from 'lucide-react';
import type { BarcodeScannerMode, BarcodeScannerSuffix, Language } from '../types';
import { translations } from '../i18n';
import {
  cleanScannedPayload,
  connectSerialScanner,
  disconnectSerialScanner,
  getSerialScannerStatus,
  isWebSerialSupported,
  playScanTone,
  subscribeSerialScannerData,
  subscribeSerialScannerStatus,
} from '../utils/scanner';

export interface ScannerDraftValues {
  scannerEnabled: boolean;
  scannerMode: BarcodeScannerMode;
  scannerDeviceName: string;
  scannerSuffixKey: BarcodeScannerSuffix;
  scannerAzertyFix: boolean;
  scannerInterKeyMs: number;
  scannerMinLength: number;
  scannerPrefixStrip: string;
  scannerSuffixStrip: string;
  scannerSoundBeep: boolean;
  scannerContinuousScan: boolean;
  scannerSerialBaudRate: number;
}

interface BarcodeScannerSettingsCardProps {
  lang: Language;
  value: ScannerDraftValues;
  onChange: (next: ScannerDraftValues) => void;
  onSaveScanner: (next: ScannerDraftValues) => Promise<void> | void;
  onNotify?: (msg: string) => void;
}

const BAUD_RATES = [4800, 9600, 19200, 38400, 57600, 115200];

export function BarcodeScannerSettingsCard({
  lang,
  value,
  onChange,
  onSaveScanner,
  onNotify,
}: BarcodeScannerSettingsCardProps) {
  const t = translations[lang];
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serialConnecting, setSerialConnecting] = useState(false);
  const [serialStatus, setSerialStatus] = useState(() => getSerialScannerStatus());
  const [serialNotice, setSerialNotice] = useState('');
  const [testInput, setTestInput] = useState('');
  const [lastTestResult, setLastTestResult] = useState<{
    raw: string;
    normalized: string;
    lookupCode: string;
    source: string;
  } | null>(null);

  useEffect(() => {
    const unsubStatus = subscribeSerialScannerStatus((connected, label) => {
      setSerialStatus({ connected, label });
    });
    const unsubData = subscribeSerialScannerData((rawLine) => {
      const cleaned = cleanScannedPayload(rawLine, {
        enabled: value.scannerEnabled,
        mode: value.scannerMode,
        deviceName: value.scannerDeviceName,
        suffixKey: value.scannerSuffixKey,
        azertyFix: value.scannerAzertyFix,
        interKeyMs: value.scannerInterKeyMs,
        minLength: value.scannerMinLength,
        prefixStrip: value.scannerPrefixStrip,
        suffixStrip: value.scannerSuffixStrip,
        soundBeep: value.scannerSoundBeep,
        continuousScan: value.scannerContinuousScan,
        serialBaudRate: value.scannerSerialBaudRate,
      });
      setLastTestResult({
        ...cleaned,
        source: 'USB-COM Serial',
      });
      setTestInput(cleaned.lookupCode);
      playScanTone('ok', value.scannerSoundBeep);
    });
    return () => {
      unsubStatus();
      unsubData();
    };
  }, [value]);

  const inputClass =
    'min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]';

  const updateField = <K extends keyof ScannerDraftValues>(
    key: K,
    fieldVal: ScannerDraftValues[K]
  ) => {
    onChange({ ...value, [key]: fieldVal });
  };

  const handleConnectSerial = async () => {
    if (!isWebSerialSupported()) {
      setSerialNotice(t.scannerSerialUnsupportedNotice);
      return;
    }
    setSerialConnecting(true);
    setSerialNotice('');
    try {
      const res = await connectSerialScanner(value.scannerSerialBaudRate || 9600);
      if (!res.ok) {
        if (res.reason === 'UNSUPPORTED' || res.reason === 'FAILED') {
          setSerialNotice(t.scannerSerialUnsupportedNotice);
        }
        return;
      }
      const next: ScannerDraftValues = {
        ...value,
        scannerEnabled: true,
        scannerMode: value.scannerMode === 'camera_only' ? 'hybrid' : value.scannerMode,
        scannerDeviceName: value.scannerDeviceName.trim() || res.label || '2D Imager USB-COM',
      };
      onChange(next);
      await onSaveScanner(next);
      onNotify?.(`${t.scannerSerialConnectedLabel} ${res.label || ''}`);
    } finally {
      setSerialConnecting(false);
    }
  };

  const handleDisconnectSerial = async () => {
    await disconnectSerialScanner();
  };

  const handleSaveClick = async () => {
    setSaving(true);
    try {
      await onSaveScanner(value);
      onNotify?.(t.scannerSavedToast);
    } finally {
      setSaving(false);
    }
  };

  const runLiveTestDecode = (rawValue: string, sourceLabel: string) => {
    const cleaned = cleanScannedPayload(rawValue, {
      enabled: value.scannerEnabled,
      mode: value.scannerMode,
      deviceName: value.scannerDeviceName,
      suffixKey: value.scannerSuffixKey,
      azertyFix: value.scannerAzertyFix,
      interKeyMs: value.scannerInterKeyMs,
      minLength: value.scannerMinLength,
      prefixStrip: value.scannerPrefixStrip,
      suffixStrip: value.scannerSuffixStrip,
      soundBeep: value.scannerSoundBeep,
      continuousScan: value.scannerContinuousScan,
      serialBaudRate: value.scannerSerialBaudRate,
    });
    if (!cleaned.raw) return;
    setLastTestResult({ ...cleaned, source: sourceLabel });
    playScanTone(cleaned.lookupCode.length >= value.scannerMinLength ? 'ok' : 'err', value.scannerSoundBeep);
  };

  const modes: Array<{
    id: BarcodeScannerMode;
    label: string;
    hint: string;
    icon: typeof ScanBarcode;
  }> = [
    {
      id: 'hybrid',
      label: t.scannerModeHybrid,
      hint: t.scannerModeHybridHint,
      icon: ScanBarcode,
    },
    {
      id: 'hid_keyboard',
      label: t.scannerModeHid,
      hint: t.scannerModeHidHint,
      icon: Keyboard,
    },
    {
      id: 'usb_serial',
      label: t.scannerModeSerial,
      hint: t.scannerModeSerialHint,
      icon: Usb,
    },
    {
      id: 'camera_only',
      label: t.scannerModeCameraOnly,
      hint: t.scannerModeCameraOnlyHint,
      icon: Smartphone,
    },
  ];

  const isHardwareActive = value.scannerEnabled && value.scannerMode !== 'camera_only';
  const showSerialControls =
    value.scannerEnabled &&
    (value.scannerMode === 'hybrid' || value.scannerMode === 'usb_serial');

  return (
    <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <ScanBarcode className="mt-0.5 h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
          <div>
            <p className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {t.scannerSectionTitle}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-[#335947] dark:text-[#9EC0AE]">
              {t.scannerSectionSubtitle}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${
            !value.scannerEnabled
              ? 'bg-slate-200/70 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              : value.scannerMode === 'camera_only'
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
              : 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
          }`}
        >
          <CheckCircle2 className="h-3 w-3" />
          <span>
            {!value.scannerEnabled
              ? t.scannerStatusDisabledBadge
              : value.scannerMode === 'camera_only'
              ? t.scannerStatusCameraOnlyBadge
              : t.scannerStatusActiveBadge}
          </span>
        </span>
      </div>

      {/* Master Enable Toggle */}
      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
        <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
          {t.scannerEnableToggle}
        </span>
        <input
          type="checkbox"
          checked={value.scannerEnabled}
          onChange={(e) => updateField('scannerEnabled', e.target.checked)}
          className="h-4 w-4 accent-[#115E3B]"
        />
      </label>

      {value.scannerEnabled && (
        <>
          {/* Mode Selector */}
          <div>
            <label className="mb-1.5 block text-[11px] font-bold text-[#335947] dark:text-[#9EC0AE]">
              {t.scannerModeLabel}
            </label>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {modes.map((m) => {
                const Icon = m.icon;
                const active = value.scannerMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateField('scannerMode', m.id)}
                    className={`flex min-h-[52px] items-start gap-2 rounded-xl border px-3 py-2 text-start transition-colors ${
                      active
                        ? 'border-[#115E3B] bg-[#ECF7F1] text-[#0B1F16] dark:border-[#10B981] dark:bg-[#132B20] dark:text-[#F2F9F5]'
                        : 'border-[#DCE7E0] bg-white text-[#335947] hover:border-[#115E3B]/40 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]'
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        active ? 'text-[#115E3B] dark:text-[#34D399]' : 'opacity-70'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold leading-tight">{m.label}</p>
                      <p className="mt-0.5 text-[10px] leading-snug opacity-80">{m.hint}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {isHardwareActive && (
            <>
              {/* Device name & Suffix Key */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                    {t.scannerDeviceNameLabel}
                  </label>
                  <input
                    type="text"
                    value={value.scannerDeviceName}
                    onChange={(e) => updateField('scannerDeviceName', e.target.value)}
                    placeholder={t.scannerDeviceNamePlaceholder}
                    maxLength={80}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                    {t.scannerSuffixKeyLabel}
                  </label>
                  <select
                    value={value.scannerSuffixKey}
                    onChange={(e) =>
                      updateField('scannerSuffixKey', e.target.value as BarcodeScannerSuffix)
                    }
                    className={inputClass}
                  >
                    <option value="enter">{t.scannerSuffixEnter}</option>
                    <option value="tab">{t.scannerSuffixTab}</option>
                    <option value="none">{t.scannerSuffixNone}</option>
                  </select>
                </div>
              </div>

              {/* Quick Toggles: AZERTY Fix, Sound Beep, Continuous Scan */}
              <div className="space-y-1.5">
                <label className="flex min-h-[44px] cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                  <div className="min-w-0">
                    <span className="block font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.scannerAzertyFixLabel}
                    </span>
                    <span className="block text-[10px] leading-snug text-[#6B8A79] dark:text-[#8FB39E]">
                      {t.scannerAzertyFixHint}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={value.scannerAzertyFix}
                    onChange={(e) => updateField('scannerAzertyFix', e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[#115E3B]"
                  />
                </label>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="flex items-center gap-1.5 font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                      <span>{t.scannerSoundBeepLabel}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={value.scannerSoundBeep}
                      onChange={(e) => updateField('scannerSoundBeep', e.target.checked)}
                      className="h-4 w-4 shrink-0 accent-[#115E3B]"
                    />
                  </label>

                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.scannerContinuousScanLabel}
                    </span>
                    <input
                      type="checkbox"
                      checked={value.scannerContinuousScan}
                      onChange={(e) => updateField('scannerContinuousScan', e.target.checked)}
                      className="h-4 w-4 shrink-0 accent-[#115E3B]"
                    />
                  </label>
                </div>
              </div>

              {/* USB-COM Web Serial Connection Bar */}
              {showSerialControls && (
                <div className="space-y-2 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                        {t.scannerSerialBaudLabel}
                      </label>
                      <select
                        value={value.scannerSerialBaudRate}
                        onChange={(e) =>
                          updateField('scannerSerialBaudRate', Number(e.target.value) || 9600)
                        }
                        className="min-h-[36px] rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2 text-xs font-mono-code text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                      >
                        {BAUD_RATES.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </div>

                    {serialStatus.connected ? (
                      <button
                        type="button"
                        onClick={() => void handleDisconnectSerial()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        <span>{t.scannerSerialDisconnectBtn}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={serialConnecting}
                        onClick={() => void handleConnectSerial()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#115E3B]/40 bg-[#ECF7F1] px-3 text-xs font-bold text-[#115E3B] hover:bg-[#DCF0E4] disabled:opacity-50 dark:border-[#10B981]/40 dark:bg-[#132B20] dark:text-[#34D399]"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>{t.scannerSerialConnectBtn}</span>
                      </button>
                    )}
                  </div>

                  {serialStatus.connected && (
                    <p className="text-[11px] font-semibold text-[#115E3B] dark:text-[#34D399]">
                      {t.scannerSerialConnectedLabel} {serialStatus.label}
                    </p>
                  )}

                  {serialNotice && (
                    <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-300">
                      {serialNotice}
                    </p>
                  )}
                </div>
              )}

              {/* Collapsible Advanced Hardware Parameters */}
              <div>
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((prev) => !prev)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 text-[11px] font-bold text-[#115E3B] hover:underline dark:text-[#34D399]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{t.scannerAdvancedToggle}</span>
                  {advancedOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>

                {advancedOpen && (
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[10px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                        {t.scannerInterKeyMsLabel}
                      </label>
                      <input
                        type="number"
                        min={20}
                        max={300}
                        value={value.scannerInterKeyMs}
                        onChange={(e) =>
                          updateField(
                            'scannerInterKeyMs',
                            Math.min(300, Math.max(20, Number(e.target.value) || 80))
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                        {t.scannerMinLengthLabel}
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={32}
                        value={value.scannerMinLength}
                        onChange={(e) =>
                          updateField(
                            'scannerMinLength',
                            Math.min(32, Math.max(2, Number(e.target.value) || 3))
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                        {t.scannerPrefixStripLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        value={value.scannerPrefixStrip}
                        onChange={(e) => updateField('scannerPrefixStrip', e.target.value)}
                        placeholder="]Q3"
                        className={`font-mono-code ${inputClass}`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold text-[#335947] dark:text-[#9EC0AE]">
                        {t.scannerSuffixStripLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        value={value.scannerSuffixStrip}
                        onChange={(e) => updateField('scannerSuffixStrip', e.target.value)}
                        placeholder="*"
                        className={`font-mono-code ${inputClass}`}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Live 2D Imager Test Zone */}
              <div className="space-y-2 rounded-xl border border-dashed border-[#115E3B]/45 bg-[#ECF7F1]/60 p-3 dark:border-[#10B981]/35 dark:bg-[#0D2118]">
                <p className="text-[11px] font-bold text-[#115E3B] dark:text-[#34D399]">
                  {t.scannerTestTitle}
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={testInput}
                    onChange={(e) => setTestInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Tab') {
                        e.preventDefault();
                        runLiveTestDecode(testInput, 'HID 2D Imager');
                      }
                    }}
                    placeholder={t.scannerTestPlaceholder}
                    className={`font-mono-code flex-1 ${inputClass}`}
                  />
                  {testInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setTestInput('');
                        setLastTestResult(null);
                      }}
                      className="min-h-[42px] shrink-0 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#335947] hover:bg-slate-50 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]"
                    >
                      {t.scannerTestClearBtn}
                    </button>
                  )}
                </div>

                {lastTestResult && (
                  <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-[#DCE7E0] bg-white p-2.5 text-[11px] sm:grid-cols-3 dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-[#6B8A79]">
                        {t.scannerTestRawLabel}
                      </span>
                      <span className="font-mono-code block truncate text-[#0B1F16] dark:text-[#F2F9F5]">
                        {lastTestResult.raw}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-[#6B8A79]">
                        {t.scannerTestDecodedLabel}
                      </span>
                      <span className="font-mono-code block truncate font-bold text-[#115E3B] dark:text-[#34D399]">
                        {lastTestResult.lookupCode}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold text-[#6B8A79]">
                        {t.scannerTestSourceLabel}
                      </span>
                      <span className="block truncate font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {lastTestResult.source}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* Save Scanner Config Button */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSaveClick()}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-50 dark:bg-[#10B981] dark:text-[#052E1C]"
        >
          <ScanBarcode className="h-3.5 w-3.5" />
          <span>{t.scannerSaveButton}</span>
        </button>
      </div>
    </div>
  );
}
