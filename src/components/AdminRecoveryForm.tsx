import { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { AuthSessionInfo, Language } from '../types';
import { translations } from '../i18n';
import {
  ApiError,
  createVendorRecoveryChallengeApi,
  recoverAdminPasswordApi,
  vendorRecoverAdminPasswordApi,
} from '../utils/api';
import { copyTextWithFallback } from '../utils/download';

export type AdminRecoverTab = 'security_question' | 'recovery_key' | 'vendor_support';

interface AdminRecoveryFormProps {
  lang: Language;
  storeName?: string;
  authInfo: AuthSessionInfo;
  onRecovered: (result: { recoveryKey: string; auth: AuthSessionInfo }) => Promise<void> | void;
  onError: (message: string) => void;
  onCancel: () => void;
  onNotify?: (message: string) => void;
}

export function AdminRecoveryForm({
  lang,
  storeName,
  authInfo,
  onRecovered,
  onError,
  onCancel,
  onNotify,
}: AdminRecoveryFormProps) {
  const t = translations[lang];
  const hasQuestion = Boolean(authInfo.adminRecoveryQuestion);
  const hasVendor = Boolean(authInfo.vendorRecoveryConfigured);

  const [recoverMethod, setRecoverMethod] = useState<AdminRecoverTab>(
    hasQuestion ? 'security_question' : 'recovery_key'
  );
  const [recoverAnswer, setRecoverAnswer] = useState('');
  const [recoverKey, setRecoverKey] = useState('');
  const [challengeCode, setChallengeCode] = useState('');
  const [challengeCopied, setChallengeCopied] = useState(false);
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [unlockCode, setUnlockCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const tabCount = 1 + (hasQuestion ? 1 : 0) + (hasVendor ? 1 : 0);
  const gridColsClass =
    tabCount === 3
      ? 'grid-cols-1 sm:grid-cols-3'
      : tabCount === 2
        ? 'grid-cols-2'
        : 'grid-cols-1';

  const mapRecoveryError = (err: unknown): string => {
    const code = err instanceof Error ? err.message : '';
    switch (code) {
      case 'RATE_LIMITED_LOCKOUT': {
        const seconds =
          err instanceof ApiError && err.retryAfterSeconds ? err.retryAfterSeconds : 60;
        const mins = Math.max(1, Math.ceil(seconds / 60));
        return `${t.securityLockoutError} ${mins} min`;
      }
      case 'RATE_LIMITED':
        return t.securityRateLimitError;
      case 'WEAK_PASSWORD':
        return t.securityWeakPasswordError;
      case 'PASSWORD_TOO_SHORT':
        return t.adminPasswordMinError;
      case 'format_invalid':
        return t.vendorRecoverErrFormatInvalid;
      case 'challenge_missing':
        return t.vendorRecoverErrChallengeMissing;
      case 'challenge_expired':
        return t.vendorRecoverErrChallengeExpired;
      case 'challenge_mismatch':
        return t.vendorRecoverErrChallengeMismatch;
      case 'signature_mismatch':
        return t.vendorRecoverErrSignatureMismatch;
      default:
        return t.adminRecoverError;
    }
  };

  const handleGenerateChallenge = async () => {
    onError('');
    setChallengeBusy(true);
    try {
      const res = await createVendorRecoveryChallengeApi();
      setChallengeCode(res.challengeCode);
      setChallengeCopied(false);
    } catch (err) {
      onError(mapRecoveryError(err));
    } finally {
      setChallengeBusy(false);
    }
  };

  const handleCopyChallenge = async () => {
    if (!challengeCode) return;
    const ok = await copyTextWithFallback(challengeCode);
    if (ok) {
      setChallengeCopied(true);
      onNotify?.(t.copySuccessToast);
      setTimeout(() => setChallengeCopied(false), 2000);
    }
  };

  const waDigits = (authInfo.vendorSupportWhatsapp || '').replace(/\D+/g, '');
  const waHref =
    waDigits && challengeCode
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
          `${t.vendorRecoverWaGreeting}\n${storeName ? `[${storeName}] ` : ''}${challengeCode}`
        )}`
      : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    if (newPassword.length < 4) {
      onError(t.adminPasswordMinError);
      return;
    }
    if (newPassword !== confirmPassword) {
      onError(t.adminPasswordMismatchError);
      return;
    }

    setSubmitting(true);
    try {
      const res =
        recoverMethod === 'vendor_support'
          ? await vendorRecoverAdminPasswordApi({
              unlockCode,
              newPassword,
            })
          : await recoverAdminPasswordApi({
              method: recoverMethod,
              answer: recoverMethod === 'security_question' ? recoverAnswer : undefined,
              recoveryKey: recoverMethod === 'recovery_key' ? recoverKey : undefined,
              newPassword,
            });
      setRecoverAnswer('');
      setRecoverKey('');
      setUnlockCode('');
      setChallengeCode('');
      setNewPassword('');
      setConfirmPassword('');
      await onRecovered({ recoveryKey: res.recoveryKey || '', auth: res.auth });
    } catch (err) {
      onError(mapRecoveryError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
          <KeyRound className="h-4 w-4" />
          <span>{t.adminRecoverTitle}</span>
        </h3>
        <button
          type="button"
          onClick={() => {
            onError('');
            onCancel();
          }}
          className="text-xs font-semibold text-[#335947] underline dark:text-[#9EC0AE]"
        >
          {t.cancel}
        </button>
      </div>

      <div className={`grid gap-1.5 ${gridColsClass}`}>
        {hasQuestion && (
          <button
            type="button"
            onClick={() => {
              onError('');
              setRecoverMethod('security_question');
            }}
            className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-semibold ${
              recoverMethod === 'security_question'
                ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
            }`}
          >
            {t.adminRecoverMethodQuestion}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onError('');
            setRecoverMethod('recovery_key');
          }}
          className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-semibold ${
            recoverMethod === 'recovery_key'
              ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
              : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
          }`}
        >
          {t.adminRecoverMethodKey}
        </button>

        {hasVendor && (
          <button
            type="button"
            onClick={() => {
              onError('');
              setRecoverMethod('vendor_support');
            }}
            className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-semibold ${
              recoverMethod === 'vendor_support'
                ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
            }`}
          >
            {t.adminRecoverMethodVendor}
          </button>
        )}
      </div>

      {recoverMethod === 'security_question' && hasQuestion ? (
        <div>
          <p className="mb-1 text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
            {authInfo.adminRecoveryQuestion}
          </p>
          <input
            type="text"
            required
            value={recoverAnswer}
            onChange={(e) => setRecoverAnswer(e.target.value)}
            placeholder={t.adminRecoveryAnswerPlaceholder}
            className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
          />
        </div>
      ) : recoverMethod === 'vendor_support' && hasVendor ? (
        <div className="space-y-3 rounded-2xl border border-[#115E3B]/25 bg-[#F7FAF8] p-3.5 dark:border-[#10B981]/30 dark:bg-[#091611]">
          <div className="space-y-1.5 rounded-xl border border-[#DCE7E0] bg-white p-2.5 text-[11px] dark:border-[#1E3A2D] dark:bg-[#0F2119]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.vendorRecoverEditionLabel}
              </span>
              <span dir="ltr" className="font-mono-code font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {authInfo.edition}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.vendorRecoverInstallIdLabel}
              </span>
              <span dir="ltr" className="font-mono-code font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {authInfo.installId}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.vendorRecoverFingerprintLabel}
              </span>
              <span
                dir="ltr"
                className="font-mono-code truncate font-bold text-[#115E3B] dark:text-[#34D399]"
              >
                {authInfo.vendorRecoveryFingerprint}
              </span>
            </div>
          </div>

          {/* Step 1: Challenge generation */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={challengeBusy}
              onClick={() => void handleGenerateChallenge()}
              className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#115E3B] bg-[#ECF7F1] px-3 text-xs font-bold text-[#115E3B] hover:bg-[#DCE7E0] disabled:opacity-60 dark:border-[#10B981]/50 dark:bg-[#132B20] dark:text-[#34D399]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${challengeBusy ? 'animate-spin' : ''}`} />
              <span>{t.vendorRecoverGenerateBtn}</span>
            </button>

            {challengeCode && (
              <div className="space-y-2 rounded-xl border border-[#115E3B]/30 bg-white p-2.5 dark:border-[#10B981]/35 dark:bg-[#0F2119]">
                <p className="text-[11px] font-bold text-[#115E3B] dark:text-[#34D399]">
                  {t.vendorRecoverChallengeLabel}
                </p>
                <div className="flex items-center gap-2">
                  <span
                    dir="ltr"
                    className="font-mono-code min-w-0 flex-1 select-all break-all rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 py-1.5 text-[11px] font-bold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                  >
                    {challengeCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyChallenge()}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 text-[11px] font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#34D399]"
                  >
                    {challengeCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{t.copyButtonLabel}</span>
                  </button>
                </div>
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>{t.vendorRecoverSendWaBtn}</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Step 2: OK1 Unlock Code */}
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{t.vendorRecoverUnlockInputLabel}</span>
            </label>
            <textarea
              dir="ltr"
              rows={2}
              required
              value={unlockCode}
              onChange={(e) => setUnlockCode(e.target.value)}
              placeholder={t.vendorRecoverUnlockPlaceholder}
              className="font-mono-code w-full rounded-xl border border-[#DCE7E0] bg-white p-2.5 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
            />
          </div>
        </div>
      ) : (
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.adminRecoveryKeyInputLabel}
          </label>
          <input
            type="text"
            dir="ltr"
            required
            value={recoverKey}
            onChange={(e) => setRecoverKey(e.target.value)}
            placeholder="GA-XXXX-XXXX-XXXX"
            className="font-mono-code min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
          />
        </div>
      )}

      <div>
        <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
          {t.adminNewPasswordLabel}
        </label>
        <input
          type="password"
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder={t.adminPasswordPlaceholder}
          className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
          {t.adminPasswordConfirmLabel}
        </label>
        <input
          type="password"
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder={t.adminPasswordPlaceholder}
          className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="min-h-[46px] w-full rounded-xl bg-[#115E3B] text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
      >
        {t.adminRecoverSubmitButton}
      </button>
    </form>
  );
}
