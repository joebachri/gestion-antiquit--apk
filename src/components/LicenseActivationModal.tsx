import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type { Language, LicenseStatusInfo } from '../types';
import { translations } from '../i18n';
import { activateLicenseApi } from '../utils/api';
import { copyTextWithFallback } from '../utils/download';

interface LicenseActivationModalProps {
  isOpen: boolean;
  lang: Language;
  licenseStatus: LicenseStatusInfo | null;
  onClose: () => void;
  onActivated: (nextStatus: LicenseStatusInfo) => void;
  onOpenVendorStudio?: () => void;
  onNotify?: (message: string) => void;
}

export function LicenseActivationModal({
  isOpen,
  lang,
  licenseStatus,
  onClose,
  onActivated,
  onOpenVendorStudio,
  onNotify,
}: LicenseActivationModalProps) {
  const t = translations[lang];
  const [tokenInput, setTokenInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedDeviceId, setCopiedDeviceId] = useState(false);

  if (!isOpen) return null;

  const mapActivationError = (code: string): string => {
    switch (code) {
      case 'INVALID_LICENSE_FORMAT':
      case 'INVALID_LICENSE_PAYLOAD':
        return t.licenseInvalidFormatErr;
      case 'INVALID_LICENSE_SIGNATURE':
        return t.licenseInvalidSigErr;
      case 'LICENSE_DEVICE_MISMATCH':
        return t.licenseDeviceMismatchErr;
      case 'LICENSE_EXPIRED':
      case 'INVALID_LICENSE_EXPIRY':
        return t.licenseExpiredErr;
      case 'PUBLIC_KEY_NOT_CONFIGURED':
        return t.licensePubKeyMissingErr;
      default:
        return code || t.licenseInvalidSigErr;
    }
  };

  const handleCopyDeviceId = async () => {
    if (!licenseStatus?.deviceId) return;
    const ok = await copyTextWithFallback(licenseStatus.deviceId);
    if (ok) {
      setCopiedDeviceId(true);
      onNotify?.(t.copySuccessToast);
      setTimeout(() => setCopiedDeviceId(false), 1800);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) {
      setErrorMsg(t.licenseInvalidFormatErr);
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const result = await activateLicenseApi(cleaned);
      setTokenInput('');
      onActivated(result.license);
      onNotify?.(t.licenseActivatedToast);
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : 'INVALID_LICENSE_SIGNATURE';
      setErrorMsg(mapActivationError(code));
    } finally {
      setSubmitting(false);
    }
  };

  const planLabel = () => {
    if (!licenseStatus) return t.licensePlanTrial;
    switch (licenseStatus.plan) {
      case 'monthly':
        return t.licensePlanMonthly;
      case 'yearly':
        return t.licensePlanYearly;
      case 'lifetime':
        return t.licensePlanLifetime;
      default:
        return t.licensePlanTrial;
    }
  };

  const statusBadge = () => {
    if (!licenseStatus) return null;
    if (licenseStatus.mode === 'licensed_active') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-[#115E3B]/30 bg-[#ECF7F1] px-2.5 py-1 text-xs font-bold text-[#115E3B] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>{t.licenseStatusActive}</span>
        </span>
      );
    }
    if (licenseStatus.isReadOnly) {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <Lock className="h-3.5 w-3.5" />
          <span>{t.licenseStatusExpired}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300">
        <Sparkles className="h-3.5 w-3.5" />
        <span>{t.licenseStatusTrial}</span>
      </span>
    );
  };

  const expiryDateStr = licenseStatus?.licenseExpiresAt
    ? new Date(licenseStatus.licenseExpiresAt).toLocaleDateString(
        lang === 'ar' ? 'ar-MA' : 'fr-FR',
        { dateStyle: 'medium' }
      )
    : licenseStatus?.trialExpiresAt
      ? new Date(licenseStatus.trialExpiresAt).toLocaleDateString(
          lang === 'ar' ? 'ar-MA' : 'fr-FR',
          { dateStyle: 'medium' }
        )
      : '';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[65] flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="pb-safe max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#DCE7E0] bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DCE7E0] sm:hidden dark:bg-[#1E3A2D]" />

        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {t.licenseModalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Status Card */}
        <div className="mb-4 space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {statusBadge()}
            <span className="rounded-lg border border-[#DCE7E0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]">
              {planLabel()}
            </span>
          </div>

          {licenseStatus?.isReadOnly && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
              {t.licenseExpiredBanner}
            </p>
          )}

          {licenseStatus?.plan === 'lifetime' && licenseStatus?.mode === 'licensed_active' ? (
            <div className="flex items-center gap-2 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t.licenseLifetimeBadge}</span>
              {licenseStatus.licenseeName && (
                <span className="text-[#335947] dark:text-[#9EC0AE]">
                  — {licenseStatus.licenseeName}
                </span>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.licenseRemainingLabel}
                </span>
                <span className="tabular-nums font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {licenseStatus?.daysRemaining ?? 0} j
                </span>
              </div>
              <div className="rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.licenseExpiresOnLabel}
                </span>
                <span className="font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {expiryDateStr || '—'}
                </span>
              </div>
            </div>
          )}

          {/* Device ID */}
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.licenseDeviceIdLabel}
            </label>
            <div className="flex items-center gap-2">
              <div
                dir="ltr"
                className="font-mono-code flex-1 select-all rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-sm font-bold tracking-wider text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              >
                {licenseStatus?.deviceId || '—'}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyDeviceId()}
                className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
              >
                {copiedDeviceId ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{t.copyButtonLabel}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Activation Form */}
        <form onSubmit={handleActivate} className="space-y-3">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
              {t.licenseTokenInputLabel}
            </label>
            <textarea
              dir="ltr"
              rows={3}
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={t.licenseTokenPlaceholder}
              className="font-mono-code w-full rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
          >
            <KeyRound className="h-4 w-4" />
            <span>{submitting ? t.saving : t.licenseActivateSubmit}</span>
          </button>
        </form>

        {/* Footer actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE7E0] pt-3 dark:border-[#1E3A2D]">
          {onOpenVendorStudio ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVendorStudio();
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>{t.licenseOpenVendorStudioBtn}</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-[#335947] hover:bg-[#F7FAF8] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
