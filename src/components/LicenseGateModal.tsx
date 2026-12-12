import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Globe,
  KeyRound,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Language, LicenseInfo } from '../types';
import { translations } from '../i18n';
import { activateLicenseCodeApi, ApiError, syncRemoteLicenseApi } from '../utils/api';
import { copyTextWithFallback } from '../utils/download';

interface LicenseGateModalProps {
  isOpen: boolean;
  lang: Language;
  license: LicenseInfo | null;
  onClose: () => void;
  onLicenseUpdated: (nextLicense: LicenseInfo) => void;
  onNotify?: (message: string, variant?: 'success' | 'warning' | 'info') => void;
}

export function LicenseGateModal({
  isOpen,
  lang,
  license,
  onClose,
  onLicenseUpdated,
  onNotify,
}: LicenseGateModalProps) {
  const t = translations[lang];
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [syncNotice, setSyncNotice] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  const isLocked = Boolean(
    license?.enforcementActive &&
      (license.status === 'expired' || license.status === 'suspended')
  );

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg('');
      setSyncNotice('');
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLocked) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isLocked, isOpen, onClose]);

  if (!isOpen) return null;

  const mapActivationError = (code: string, retryAfter?: number): string => {
    switch (code) {
      case 'LICENSE_INVALID_FORMAT':
      case 'INVALID_LICENSE_FORMAT':
      case 'INVALID_LICENSE_PAYLOAD':
        return t.licenseInvalidFormatErr;
      case 'LICENSE_WRONG_EDITION':
        return t.licenseWrongEditionErr;
      case 'LICENSE_WRONG_DEVICE':
      case 'LICENSE_DEVICE_MISMATCH':
        return t.licenseWrongDeviceErr;
      case 'LICENSE_CODE_EXPIRED':
      case 'LICENSE_EXPIRED':
      case 'INVALID_LICENSE_EXPIRY':
        return t.licenseCodeExpiredErr;
      case 'LICENSE_INVALID_SIGNATURE':
      case 'INVALID_LICENSE_SIGNATURE':
        return t.licenseInvalidSigErr;
      case 'VENDOR_RECOVERY_NOT_CONFIGURED':
      case 'PUBLIC_KEY_NOT_CONFIGURED':
        return t.licensePubKeyMissingErr;
      case 'RATE_LIMITED_LOCKOUT':
        return retryAfter
          ? `${t.licenseRateLimitedErr} (${retryAfter}s)`
          : t.licenseRateLimitedErr;
      default:
        return code || t.licenseInvalidSigErr;
    }
  };

  const handleCopyInstallId = async () => {
    if (!license?.installId) return;
    const ok = await copyTextWithFallback(license.installId);
    if (ok) {
      setCopiedId(true);
      onNotify?.(t.copySuccessToast, 'success');
      setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const handleSyncOnline = async () => {
    setSyncing(true);
    setErrorMsg('');
    setSyncNotice('');
    try {
      const next = await syncRemoteLicenseApi();
      onLicenseUpdated(next);
      if (next.remoteStatus === 'unreachable') {
        setSyncNotice(t.licenseSyncUnreachableErr);
      } else {
        onNotify?.(t.licenseSyncDoneToast, 'success');
      }
    } catch {
      setSyncNotice(t.licenseSyncUnreachableErr);
    } finally {
      setSyncing(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned) {
      setErrorMsg(t.licenseInvalidFormatErr);
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await activateLicenseCodeApi(cleaned);
      setCodeInput('');
      onLicenseUpdated(res.license);
      onNotify?.(t.licenseActivatedToast, 'success');
      if (res.license.status !== 'expired' && res.license.status !== 'suspended') {
        onClose();
      }
    } catch (err) {
      const retryAfter = err instanceof ApiError ? err.retryAfterSeconds : undefined;
      const code = err instanceof Error ? err.message : 'LICENSE_INVALID_SIGNATURE';
      setErrorMsg(mapActivationError(code, retryAfter));
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = () => {
    if (!license) return null;
    if (license.status === 'licensed_full' || license.status === 'licensed_sub') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{t.licenseStatusActive}</span>
        </span>
      );
    }
    if (license.status === 'suspended') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>{t.licenseStatusSuspended}</span>
        </span>
      );
    }
    if (license.status === 'expired') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>{t.licenseStatusExpired}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        <span>
          {t.licenseHeaderTrial.replace('%d', String(license.daysRemaining))}
        </span>
      </span>
    );
  };

  const planLabel = () => {
    if (!license) return t.licensePlanTrial;
    switch (license.plan) {
      case 'FULL':
        return t.licensePlanFull;
      case 'SUB':
        return t.licensePlanSub;
      case 'TRIAL_EXT':
        return t.licensePlanTrialExt;
      default:
        return t.licensePlanTrial;
    }
  };

  const isLifetime = license?.plan === 'FULL' && !license.expiresAt;
  const expiryFormatted = license?.expiresAt
    ? new Date(license.expiresAt).toLocaleDateString(
        lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'fr-FR',
        {
          dateStyle: 'medium',
        }
      )
    : '';

  const lastCheckedFormatted = license?.remoteLastCheckedAt
    ? new Date(license.remoteLastCheckedAt).toLocaleString(
        lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'fr-FR',
        {
          dateStyle: 'short',
          timeStyle: 'short',
        }
      )
    : '';

  const whatsappDigits = (license?.supportWhatsapp || '').replace(/[^0-9]/g, '');
  const whatsappMsg =
    lang === 'en'
      ? `Hello, I would like to activate my license.\nEdition: ${license?.edition || 'ALPHA'}\nInstall ID: ${license?.installId || ''}`
      : lang === 'es'
        ? `Hola, me gustaría activar mi licencia.\nEdición: ${license?.edition || 'ALPHA'}\nID de instalación: ${license?.installId || ''}`
        : lang === 'ar'
          ? `مرحباً، أرغب في تفعيل الترخيص الخاص بي.\nالإصدار: ${license?.edition || 'ALPHA'}\nمعرّف التثبيت: ${license?.installId || ''}`
          : `Bonjour, je souhaite activer ma licence.\nÉdition : ${license?.edition || 'ALPHA'}\nID Installation : ${license?.installId || ''}`;
  const whatsappUrl = whatsappDigits
    ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(whatsappMsg)}`
    : '';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        if (!isLocked) onClose();
      }}
    >
      <div
        className="pb-safe max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[#DCE7E0] bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DCE7E0] sm:hidden dark:bg-[#1E3A2D]" />

        {/* Modal Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                isLocked
                  ? 'bg-red-600 text-white dark:bg-red-500'
                  : 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
              }`}
            >
              {isLocked ? <Lock className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.licenseModalTitle}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {t.licenseGateSubtitle}
              </p>
            </div>
          </div>

          {!isLocked && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Status Summary Card */}
        <div className="mb-4 space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {statusBadge()}
            <div className="flex items-center gap-1.5">
              {license?.edition && (
                <span
                  dir="ltr"
                  className="font-mono-code rounded-lg border border-[#DCE7E0] bg-white px-2 py-0.5 text-[11px] font-bold text-[#335947] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]"
                >
                  {license.edition}
                </span>
              )}
              <span className="rounded-lg border border-[#DCE7E0] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]">
                {planLabel()}
              </span>
            </div>
          </div>

          {isLifetime &&
          (license?.status === 'licensed_full' || license?.status === 'licensed_sub') ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-800/50 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t.licenseLifetimeBadge}</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.licenseRemainingLabel}
                </span>
                <span className="tabular-nums font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {license?.daysRemaining ?? 0} {lang === 'ar' ? 'ي' : lang === 'en' || lang === 'es' ? 'd' : 'j'} ({license?.hoursRemaining ?? 0} {lang === 'ar' ? 'س' : 'h'})
                </span>
              </div>
              <div className="rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.licenseExpiresOnLabel}
                </span>
                <span className="tabular-nums font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {expiryFormatted || '—'}
                </span>
              </div>
            </div>
          )}

          {/* Install ID */}
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.licenseDeviceIdLabel}
            </label>
            <div className="flex items-center gap-2">
              <div
                dir="ltr"
                className="font-mono-code flex-1 select-all rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-sm font-bold tracking-wider text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              >
                {license?.installId || '—'}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyInstallId()}
                className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
              >
                {copiedId ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{t.copyButtonLabel}</span>
              </button>
            </div>
          </div>

          {/* Clock tamper warning */}
          {license?.clockTampered && (
            <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.licenseClockTamperedErr}</span>
            </div>
          )}

          {/* Remote vendor message */}
          {license?.remoteMessage && license.remoteStatus !== 'unreachable' && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-200">
              {license.remoteMessage}
            </div>
          )}

          {/* Reassuring data safety note */}
          <p className="rounded-xl border border-[#115E3B]/20 bg-[#ECF7F1]/75 px-3 py-2 text-[11px] font-medium leading-relaxed text-[#115E3B] dark:border-[#10B981]/25 dark:bg-[#132B20] dark:text-[#9EC0AE]">
            {t.licenseDataSafeNote}
          </p>
        </div>

        {/* Section 1: Online remote verification (shown when remoteUrl is configured) */}
        {license?.remoteUrl && (
          <div className="mb-4 space-y-2.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                <Globe className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                <span>{t.licenseOnlineSectionTitle}</span>
              </h3>
              {lastCheckedFormatted && (
                <span className="tabular-nums text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.licenseLastSyncLabel} {lastCheckedFormatted}
                </span>
              )}
            </div>

            {syncNotice && (
              <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                {syncNotice}
              </p>
            )}

            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncOnline()}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#115E3B]/35 bg-white px-4 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-[#34D399]/35 dark:bg-[#0F2119] dark:text-[#34D399]"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? t.licenseSyncingBtn : t.licenseSyncNowBtn}</span>
            </button>
          </div>
        )}

        {/* Section 2: Offline signed key activation (LIC1...) */}
        <form
          onSubmit={handleActivate}
          className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]"
        >
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
            <KeyRound className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
            <span>{t.licenseOfflineSectionTitle}</span>
          </h3>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <textarea
              dir="ltr"
              rows={3}
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder={t.licenseGatePlaceholder}
              className="font-mono-code w-full rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
            />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              <KeyRound className="h-4 w-4" />
              <span>{submitting ? t.saving : t.licenseActivateSubmit}</span>
            </button>

            {whatsappUrl && (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-400 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                <MessageCircle className="h-4 w-4 shrink-0" />
                <span>{t.licenseWhatsappBtn}</span>
              </a>
            )}
          </div>
        </form>

        {!isLocked && (
          <div className="mt-4 flex justify-end border-t border-[#DCE7E0] pt-3 dark:border-[#1E3A2D]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-xl px-4 text-xs font-semibold text-[#335947] hover:bg-[#F7FAF8] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              {t.close}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
