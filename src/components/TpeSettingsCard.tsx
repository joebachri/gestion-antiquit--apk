import { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Link2, RefreshCw, Save, Usb, Wifi } from 'lucide-react';
import type { Language, TpeProviderAvailability, TpeProviderKind, TpeReaderInfo } from '../types';
import { translations } from '../i18n';
import { fetchTpeReadersApi, fetchTpeStatusApi } from '../utils/api';
import { isWebSerialSupported, listConcertSerialPortsCount, requestConcertSerialPort } from '../utils/cardPayment';
import { TPE_SUPPORTED_CURRENCIES } from '../utils/currency';

export interface TpeDraftValues {
  tpeProvider: TpeProviderKind;
  tpeReaderId: string;
  tpeReaderLabel: string;
  tpeCurrency: string;
  tpeSerialBaudRate: number;
}

interface TpeSettingsCardProps {
  lang: Language;
  displayCurrency: string;
  value: TpeDraftValues;
  onChange: (next: TpeDraftValues) => void;
  onSaveTpe: (next: TpeDraftValues) => Promise<void>;
  onNotify?: (message: string) => void;
}

export function TpeSettingsCard({
  lang,
  displayCurrency,
  value,
  onChange,
  onSaveTpe,
  onNotify,
}: TpeSettingsCardProps) {
  const t = translations[lang];
  const [providers, setProviders] = useState<TpeProviderAvailability[]>([]);
  const [readers, setReaders] = useState<TpeReaderInfo[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [loadingReaders, setLoadingReaders] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serialPairedCount, setSerialPairedCount] = useState(0);
  const [readerError, setReaderError] = useState('');

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const status = await fetchTpeStatusApi();
      setProviders(status.providers || []);
    } catch {
      // keep existing
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void loadStatus();
    if (isWebSerialSupported()) {
      void listConcertSerialPortsCount().then(setSerialPairedCount).catch(() => {});
    }
  }, []);

  const currentProviderInfo = providers.find((p) => p.provider === value.tpeProvider);
  const isCloudOrLan =
    value.tpeProvider === 'stripe_terminal' ||
    value.tpeProvider === 'sumup_cloud' ||
    value.tpeProvider === 'square_terminal' ||
    value.tpeProvider === 'concert_local';
  const isSerial = value.tpeProvider === 'concert_serial';

  const handleRefreshReaders = async () => {
    setReaderError('');
    setLoadingReaders(true);
    try {
      const list = await fetchTpeReadersApi(value.tpeProvider);
      setReaders(list);
      if (list.length > 0 && !value.tpeReaderId) {
        onChange({
          ...value,
          tpeReaderId: list[0].id,
          tpeReaderLabel: list[0].label,
        });
      }
    } catch (err) {
      setReaderError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoadingReaders(false);
    }
  };

  const handlePairSerial = async () => {
    setReaderError('');
    try {
      const res = await requestConcertSerialPort();
      const count = await listConcertSerialPortsCount();
      setSerialPairedCount(count || 1);
      onChange({
        ...value,
        tpeReaderId: 'web_serial_concert',
        tpeReaderLabel: res.label,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'WEB_SERIAL_UNSUPPORTED') {
        setReaderError(t.tpeSerialUnsupported);
      } else {
        setReaderError(err instanceof Error ? err.message : t.tpeSerialUnsupported);
      }
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTpe(value);
      onNotify?.(t.tpeSavedToast);
    } finally {
      setSaving(false);
    }
  };

  const providerLabel = (p: TpeProviderKind) => {
    if (p === 'stripe_terminal') return t.tpeProviderStripe;
    if (p === 'sumup_cloud') return t.tpeProviderSumup;
    if (p === 'square_terminal') return t.tpeProviderSquare;
    if (p === 'concert_serial') return t.tpeProviderConcertSerial;
    if (p === 'concert_local') return t.tpeProviderConcertLocal;
    return t.tpeProviderManual;
  };

  const inputClass =
    'min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]';

  return (
    <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
            <CreditCard className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">{t.tpeSettingsTitle}</p>
            <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">{t.tpeSettingsSubtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loadingStatus}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-2.5 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
          <span>{t.tpeRefreshReadersBtn}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.tpeProviderLabel}
          </label>
          <select
            value={value.tpeProvider}
            onChange={(e) => {
              const nextProv = e.target.value as TpeProviderKind;
              setReaders([]);
              setReaderError('');
              onChange({
                ...value,
                tpeProvider: nextProv,
                tpeReaderId: '',
                tpeReaderLabel: '',
              });
            }}
            className={inputClass}
          >
            {(
              [
                'manual_tpe',
                'stripe_terminal',
                'sumup_cloud',
                'square_terminal',
                'concert_serial',
                'concert_local',
              ] as TpeProviderKind[]
            ).map((prov) => (
              <option key={prov} value={prov}>
                {providerLabel(prov)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.tpeCurrencyLabel}
          </label>
          <select
            value={value.tpeCurrency}
            onChange={(e) => onChange({ ...value, tpeCurrency: e.target.value.toUpperCase() })}
            className={inputClass}
          >
            {TPE_SUPPORTED_CURRENCIES.map((cur) => (
              <option key={cur} value={cur}>
                {cur}
              </option>
            ))}
          </select>
        </div>
      </div>

      {value.tpeCurrency.toUpperCase() !== displayCurrency.toUpperCase() && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          {t.tpeCurrencyConvertHint} ({displayCurrency} → {value.tpeCurrency})
        </p>
      )}

      {currentProviderInfo && value.tpeProvider !== 'manual_tpe' && value.tpeProvider !== 'concert_serial' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <span className="flex items-center gap-1.5 font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
            <Wifi className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
            <span>{providerLabel(value.tpeProvider)}</span>
          </span>
          <span
            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
              currentProviderInfo.configured
                ? 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            {currentProviderInfo.configured ? t.tpeEnvConfiguredBadge : t.tpeEnvMissingBadge}
          </span>
        </div>
      )}

      {isCloudOrLan && (
        <div className="space-y-2 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.tpeReaderLabel}
            </label>
            <button
              type="button"
              onClick={() => void handleRefreshReaders()}
              disabled={loadingReaders}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#ECF7F1] px-2.5 text-xs font-bold text-[#115E3B] hover:bg-[#DCEFE4] dark:bg-[#132B20] dark:text-[#34D399]"
            >
              <RefreshCw className={`h-3 w-3 ${loadingReaders ? 'animate-spin' : ''}`} />
              <span>{t.tpeRefreshReadersBtn}</span>
            </button>
          </div>
          {readers.length > 0 ? (
            <select
              value={value.tpeReaderId}
              onChange={(e) => {
                const chosen = readers.find((r) => r.id === e.target.value);
                onChange({
                  ...value,
                  tpeReaderId: e.target.value,
                  tpeReaderLabel: chosen?.label || e.target.value,
                });
              }}
              className={inputClass}
            >
              <option value="">{t.tpeReaderDefaultPlaceholder}</option>
              {readers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} ({r.status})
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={value.tpeReaderId}
              onChange={(e) =>
                onChange({
                  ...value,
                  tpeReaderId: e.target.value,
                  tpeReaderLabel: e.target.value,
                })
              }
              placeholder={value.tpeReaderLabel || t.tpeReaderDefaultPlaceholder}
              className={inputClass}
            />
          )}
        </div>
      )}

      {isSerial && (
        <div className="space-y-2.5 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.tpeSerialBaudLabel}
              </label>
              <select
                value={value.tpeSerialBaudRate}
                onChange={(e) =>
                  onChange({
                    ...value,
                    tpeSerialBaudRate: Number(e.target.value) === 115200 ? 115200 : 9600,
                  })
                }
                className={inputClass}
              >
                <option value={9600}>9600 bps (Concert E+ standard)</option>
                <option value={115200}>115200 bps</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void handlePairSerial()}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#115E3B]/40 bg-[#ECF7F1] px-3 text-xs font-bold text-[#115E3B] hover:bg-[#DCEFE4] dark:border-[#10B981]/40 dark:bg-[#132B20] dark:text-[#34D399]"
              >
                <Usb className="h-4 w-4" />
                <span>{t.tpePairSerialBtn}</span>
              </button>
            </div>
          </div>
          {(serialPairedCount > 0 || value.tpeReaderLabel) && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#115E3B] dark:text-[#34D399]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{value.tpeReaderLabel || `Concert E+ (${serialPairedCount})`}</span>
            </p>
          )}
          {!isWebSerialSupported() && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {t.tpeSerialUnsupported}
            </p>
          )}
        </div>
      )}

      {readerError && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {readerError}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
        >
          {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          <span>{t.tpeSaveBtn}</span>
        </button>
      </div>
    </div>
  );
}
