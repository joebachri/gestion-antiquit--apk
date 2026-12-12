import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Lock, ShieldCheck } from 'lucide-react';
import type { AuthSessionInfo, Language } from '../types';
import { translations } from '../i18n';
import { updateVendorRecoverySettingsApi } from '../utils/api';
import { copyTextWithFallback } from '../utils/download';

interface VendorRecoverySettingsCardProps {
  lang: Language;
  authInfo?: AuthSessionInfo | null;
  onRefreshAuth: () => Promise<void>;
  onNotify?: (message: string) => void;
}

export function VendorRecoverySettingsCard({
  lang,
  authInfo,
  onRefreshAuth,
  onNotify,
}: VendorRecoverySettingsCardProps) {
  const t = translations[lang];
  const [publicKeyInput, setPublicKeyInput] = useState(authInfo?.vendorRecoveryPublicKey || '');
  const [editionInput, setEditionInput] = useState(authInfo?.edition || 'ALPHA');
  const [whatsappInput, setWhatsappInput] = useState(authInfo?.vendorSupportWhatsapp || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedInstallId, setCopiedInstallId] = useState(false);

  useEffect(() => {
    setPublicKeyInput(authInfo?.vendorRecoveryPublicKey || '');
    setEditionInput(authInfo?.edition || 'ALPHA');
    setWhatsappInput(authInfo?.vendorSupportWhatsapp || '');
  }, [
    authInfo?.vendorRecoveryPublicKey,
    authInfo?.edition,
    authInfo?.vendorSupportWhatsapp,
  ]);

  const handleCopyInstallId = async () => {
    if (!authInfo?.installId) return;
    const ok = await copyTextWithFallback(authInfo.installId);
    if (ok) {
      setCopiedInstallId(true);
      onNotify?.(t.copySuccessToast);
      setTimeout(() => setCopiedInstallId(false), 1800);
    }
  };

  const handleSave = async () => {
    setErrorMsg('');
    if (authInfo?.adminConfigured && !currentPassword) {
      setErrorMsg(t.adminWrongPasswordError);
      return;
    }
    setSaving(true);
    try {
      await updateVendorRecoverySettingsApi({
        currentPassword: currentPassword || undefined,
        publicKey: authInfo?.vendorPublicKeyPinnedByEnv ? undefined : publicKeyInput.trim(),
        edition: editionInput.trim(),
        supportWhatsapp: whatsappInput.trim(),
      });
      setCurrentPassword('');
      await onRefreshAuth();
      onNotify?.(t.vendorSettingsSavedToast);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_ADMIN_PASSWORD') {
        setErrorMsg(t.adminWrongPasswordError);
      } else if (code === 'INVALID_VENDOR_PUBLIC_KEY') {
        setErrorMsg(t.vendorInvalidPubKeyErr);
      } else {
        setErrorMsg(code || (lang === 'en' || lang === 'es' ? 'Error' : lang === 'ar' ? 'خطأ' : 'Erreur'));
      }
    } finally {
      setSaving(false);
    }
  };

  const isConfigured = Boolean(authInfo?.vendorRecoveryConfigured);
  const isPinnedByEnv = Boolean(authInfo?.vendorPublicKeyPinnedByEnv);

  return (
    <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
            <span>{t.vendorCardTitle}</span>
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
            {t.vendorCardSubtitle}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
            isConfigured
              ? 'border-[#115E3B]/30 bg-[#ECF7F1] text-[#115E3B] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]'
              : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300'
          }`}
        >
          {isConfigured ? t.vendorBadgeConfigured : t.vendorBadgeNotConfigured}
        </span>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Install ID & Fingerprint */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <span className="block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.vendorRecoverInstallIdLabel}
          </span>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span
              dir="ltr"
              className="font-mono-code select-all text-xs font-bold tracking-wider text-[#0B1F16] dark:text-[#F2F9F5]"
            >
              {authInfo?.installId || '—'}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyInstallId()}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2 text-[11px] font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#34D399]"
            >
              {copiedInstallId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{t.copyButtonLabel}</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <span className="block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.vendorRecoverFingerprintLabel}
          </span>
          <span
            dir="ltr"
            className="font-mono-code mt-1 block truncate text-xs font-bold text-[#115E3B] dark:text-[#34D399]"
          >
            {authInfo?.vendorRecoveryFingerprint || '—'}
          </span>
        </div>
      </div>

      {/* Public key input or pinned badge */}
      {isPinnedByEnv ? (
        <div className="flex items-center gap-2 rounded-xl border border-[#115E3B]/30 bg-[#ECF7F1] px-3 py-2.5 text-xs font-semibold text-[#115E3B] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]">
          <Lock className="h-4 w-4 shrink-0" />
          <span>{t.vendorBadgePinnedEnv}</span>
        </div>
      ) : (
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.vendorRecoveryPubKeyLabel}
          </label>
          <textarea
            dir="ltr"
            rows={2}
            value={publicKeyInput}
            onChange={(e) => setPublicKeyInput(e.target.value)}
            placeholder={t.vendorPublicKeyPlaceholder}
            className="font-mono-code w-full rounded-xl border border-[#DCE7E0] bg-white p-2.5 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.vendorEditionLabel}
          </label>
          <input
            type="text"
            dir="ltr"
            value={editionInput}
            onChange={(e) => setEditionInput(e.target.value.toUpperCase())}
            placeholder={t.vendorEditionPlaceholder}
            className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.vendorSupportWaLabel}
          </label>
          <input
            type="text"
            dir="ltr"
            value={whatsappInput}
            onChange={(e) => setWhatsappInput(e.target.value)}
            placeholder={t.vendorSupportWaPlaceholder}
            className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
          />
        </div>
      </div>

      {authInfo?.adminConfigured && (
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.adminCurrentPasswordLabel}
          </label>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder={t.adminPasswordPlaceholder}
            className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
          />
        </div>
      )}

      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
      >
        <Check className="h-4 w-4" />
        <span>{saving ? t.saving : t.vendorSettingsSaveBtn}</span>
      </button>
    </div>
  );
}
