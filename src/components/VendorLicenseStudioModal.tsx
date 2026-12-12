import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type { Language, LicenseInfo, VendorKeyBundle } from '../types';
import { translations } from '../i18n';
import {
  generateVendorKeypairBundle,
  normalizeLicenseDeviceId,
  parseVendorBundleInput,
  signLicenseToken,
  unlockVendorPrivateKey,
} from '../utils/licensing';
import { activateLicenseCodeApi, saveLicensePublicKeyApi } from '../utils/api';
import { copyTextWithFallback, saveOrShareBlob } from '../utils/download';

interface VendorLicenseStudioModalProps {
  isOpen: boolean;
  lang: Language;
  licenseStatus: LicenseInfo | null;
  onClose: () => void;
  onLicenseUpdated: (nextStatus: LicenseInfo) => void;
  onRefreshLicenseStatus: () => Promise<void>;
  onNotify?: (message: string) => void;
}

export function VendorLicenseStudioModal({
  isOpen,
  lang,
  licenseStatus,
  onClose,
  onLicenseUpdated,
  onRefreshLicenseStatus,
  onNotify,
}: VendorLicenseStudioModalProps) {
  const t = translations[lang];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Unlocked vendor private CryptoKey is held strictly in JS memory only while open/unlocked
  const [unlockedPrivateKey, setUnlockedPrivateKey] = useState<CryptoKey | null>(null);
  const [unlockedBundle, setUnlockedBundle] = useState<VendorKeyBundle | null>(null);
  const [unlockedBundleToken, setUnlockedBundleToken] = useState('');

  const [mode, setMode] = useState<'unlock' | 'init'>('unlock');
  const [initPassphrase, setInitPassphrase] = useState('');
  const [initConfirm, setInitConfirm] = useState('');
  const [bundleInput, setBundleInput] = useState('');
  const [unlockPassphrase, setUnlockPassphrase] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  // License generator state
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [clientName, setClientName] = useState('');
  const [plan, setPlan] = useState<'monthly' | 'yearly' | 'lifetime'>('monthly');
  const [customDays, setCustomDays] = useState('30');
  const [generating, setGenerating] = useState(false);
  const [generatedToken, setGeneratedToken] = useState('');
  const [generatedSummary, setGeneratedSummary] = useState('');
  const [genError, setGenError] = useState('');
  const [activatingHere, setActivatingHere] = useState(false);

  // Wipe private key from memory when modal closes
  useEffect(() => {
    if (!isOpen) {
      setUnlockedPrivateKey(null);
      setUnlockedBundle(null);
      setUnlockedBundleToken('');
      setInitPassphrase('');
      setInitConfirm('');
      setUnlockPassphrase('');
      setAuthError('');
      setGenError('');
      setGeneratedToken('');
      setGeneratedSummary('');
      return;
    }
    setMode(licenseStatus?.publicKeyConfigured ? 'unlock' : 'init');
  }, [isOpen, licenseStatus?.publicKeyConfigured]);

  if (!isOpen) return null;

  const lockStudio = () => {
    setUnlockedPrivateKey(null);
    setUnlockedBundle(null);
    setUnlockedBundleToken('');
    setUnlockPassphrase('');
    setInitPassphrase('');
    setInitConfirm('');
    setGeneratedToken('');
    setGeneratedSummary('');
    setAuthError('');
    setGenError('');
  };

  const handleInitVendorKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (initPassphrase.length < 6) {
      setAuthError(t.vendorPassphraseLabel);
      return;
    }
    if (initPassphrase !== initConfirm) {
      setAuthError(t.vendorPassphraseConfirmLabel);
      return;
    }
    setAuthBusy(true);
    try {
      const { publicKeyB64, bundle, bundleToken } = await generateVendorKeypairBundle(initPassphrase);
      if (!licenseStatus?.publicKeyConfigured) {
        await saveLicensePublicKeyApi(publicKeyB64);
        await onRefreshLicenseStatus();
      }
      const privKey = await unlockVendorPrivateKey(bundle, initPassphrase);
      setUnlockedPrivateKey(privKey);
      setUnlockedBundle(bundle);
      setUnlockedBundleToken(bundleToken);
      setInitPassphrase('');
      setInitConfirm('');
      onNotify?.(t.vendorKeyInitializedToast);
    } catch (err) {
      const fallbackErr = lang === 'en' || lang === 'es' ? 'Error' : lang === 'ar' ? 'خطأ' : 'Erreur';
      setAuthError(err instanceof Error ? err.message : fallbackErr);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleImportBundleFile = async (file: File) => {
    setAuthError('');
    try {
      const text = await file.text();
      parseVendorBundleInput(text);
      setBundleInput(text.trim());
    } catch {
      setAuthError(t.vendorWrongPassphraseErr);
    }
  };

  const handleUnlockStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const bundle = parseVendorBundleInput(bundleInput);
      const privKey = await unlockVendorPrivateKey(bundle, unlockPassphrase);
      setUnlockedPrivateKey(privKey);
      setUnlockedBundle(bundle);
      setUnlockPassphrase('');
    } catch {
      setAuthError(t.vendorWrongPassphraseErr);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDownloadBundleJson = async () => {
    if (!unlockedBundle) return;
    const json = JSON.stringify(unlockedBundle, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    await saveOrShareBlob(blob, 'vendeur-cle-privee-gestion-antiquites.json');
  };

  const handlePlanChange = (nextPlan: 'monthly' | 'yearly' | 'lifetime') => {
    setPlan(nextPlan);
    if (nextPlan === 'monthly') setCustomDays('30');
    else if (nextPlan === 'yearly') setCustomDays('365');
  };

  const handleGenerateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedPrivateKey) return;
    setGenError('');
    const normalizedId = normalizeLicenseDeviceId(targetDeviceId);
    if (!normalizedId || normalizedId.length < 4) {
      setGenError(t.vendorClientDeviceLabel);
      return;
    }
    setGenerating(true);
    try {
      const parsedDays = Math.max(1, Number.parseInt(customDays, 10) || (plan === 'yearly' ? 365 : 30));
      const { token, payload } = await signLicenseToken(unlockedPrivateKey, {
        deviceId: normalizedId,
        plan,
        durationDays: plan === 'lifetime' ? undefined : parsedDays,
        licenseeName: clientName.trim(),
      });
      setGeneratedToken(token);
      const expText = payload.expiresAt
        ? new Date(payload.expiresAt).toLocaleDateString(
            lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'fr-FR',
            {
              dateStyle: 'medium',
            }
          )
        : t.licensePlanLifetime;
      setGeneratedSummary(`${payload.licenseId} · ${payload.deviceId} · ${expText}`);
    } catch (err) {
      const fallbackErr = lang === 'en' || lang === 'es' ? 'Error' : lang === 'ar' ? 'خطأ' : 'Erreur';
      setGenError(err instanceof Error ? err.message : fallbackErr);
    } finally {
      setGenerating(false);
    }
  };

  const handleActivateHere = async () => {
    if (!generatedToken) return;
    setActivatingHere(true);
    setGenError('');
    try {
      const res = await activateLicenseCodeApi(generatedToken, unlockedBundle?.publicKeyB64);
      onLicenseUpdated(res.license);
      onNotify?.(t.licenseActivatedToast);
    } catch (err) {
      const fallbackActivationErr =
        lang === 'en'
          ? 'Activation failed'
          : lang === 'es'
            ? 'Error de activación'
            : lang === 'ar'
              ? 'فشل التفعيل'
              : "Échec de l'activation";
      setGenError(err instanceof Error ? err.message : fallbackActivationErr);
    } finally {
      setActivatingHere(false);
    }
  };

  const keyMismatchWarning = false;

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="pb-safe max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-[#DCE7E0] bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DCE7E0] sm:hidden dark:bg-[#1E3A2D]" />

        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white dark:bg-amber-500 dark:text-[#0B1F16]">
              <Wrench className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.vendorStudioTitle}
              </h2>
              <p className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                {t.vendorStudioSubtitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {unlockedPrivateKey && (
              <button
                type="button"
                onClick={lockStudio}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{t.vendorLockBtn}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {!unlockedPrivateKey ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('unlock');
                  setAuthError('');
                }}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                  mode === 'unlock'
                    ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                }`}
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>{t.vendorUnlockTitle}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('init');
                  setAuthError('');
                }}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                  mode === 'init'
                    ? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-500 dark:text-[#0B1F16]'
                    : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t.vendorInitButton}</span>
              </button>
            </div>

            {authError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            {mode === 'init' ? (
              <form
                onSubmit={handleInitVendorKeys}
                className="space-y-3 rounded-2xl border border-amber-300/70 bg-amber-50/70 p-4 dark:border-amber-700/50 dark:bg-amber-950/20"
              >
                <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.vendorInitTitle}
                </h3>
                <p className="text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                  {t.vendorInitHint}
                </p>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.vendorPassphraseLabel}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={initPassphrase}
                    onChange={(e) => setInitPassphrase(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.vendorPassphraseConfirmLabel}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={initConfirm}
                    onChange={(e) => setInitConfirm(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>{authBusy ? t.saving : t.vendorInitButton}</span>
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleUnlockStudio}
                className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]"
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.vendorBundleInputLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#DCE7E0] bg-white px-2.5 text-[11px] font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t.vendorImportFileBtn}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.txt,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleImportBundleFile(f);
                    }}
                  />
                </div>

                <textarea
                  dir="ltr"
                  rows={3}
                  required
                  value={bundleInput}
                  onChange={(e) => setBundleInput(e.target.value)}
                  placeholder="GAVPK1...."
                  className="font-mono-code w-full rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.vendorPassphraseLabel}
                  </label>
                  <input
                    type="password"
                    required
                    value={unlockPassphrase}
                    onChange={(e) => setUnlockPassphrase(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={authBusy}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <Unlock className="h-4 w-4" />
                  <span>{authBusy ? t.saving : t.vendorUnlockBtn}</span>
                </button>
              </form>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {keyMismatchWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t.licenseInvalidSigErr}</span>
              </div>
            )}

            {/* Newly initialized or imported keypair backup & VITE_LICENSE_PUBLIC_KEY box */}
            {unlockedBundle && (
              <div className="space-y-2.5 rounded-2xl border border-amber-300/75 bg-amber-50/75 p-3.5 dark:border-amber-700/60 dark:bg-amber-950/25">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadBundleJson()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t.vendorDownloadKeyFileBtn}</span>
                  </button>
                  {unlockedBundleToken && (
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextWithFallback(unlockedBundleToken).then((ok) => {
                          if (ok) onNotify?.(t.copySuccessToast);
                        });
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-[#0F2119] dark:text-amber-200"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t.vendorCopyBundleBtn}</span>
                    </button>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-amber-900 dark:text-amber-200">
                    {t.vendorPublicKeyLabel}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      dir="ltr"
                      value={unlockedBundle.publicKeyB64}
                      className="font-mono-code min-h-[36px] flex-1 rounded-lg border border-amber-300 bg-white px-2.5 text-[11px] text-[#0B1F16] dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextWithFallback(unlockedBundle.publicKeyB64).then((ok) => {
                          if (ok) onNotify?.(t.copySuccessToast);
                        });
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-[#0F2119] dark:text-amber-200"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t.copyButtonLabel}</span>
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/80">
                    {t.vendorPublicKeyHint}
                  </p>
                </div>
              </div>
            )}

            {/* Signed License Generator Form */}
            <form
              onSubmit={handleGenerateLicense}
              className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]"
            >
              {genError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-2.5 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{genError}</span>
                </div>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.vendorClientDeviceLabel}
                  </label>
                  {licenseStatus?.installId && (
                    <button
                      type="button"
                      onClick={() => setTargetDeviceId(licenseStatus.installId)}
                      className="rounded-md border border-[#115E3B]/30 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#10B981]/35 dark:bg-[#0F2119] dark:text-[#34D399]"
                    >
                      {licenseStatus.installId}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={targetDeviceId}
                  onChange={(e) => setTargetDeviceId(e.target.value)}
                  placeholder="LIC-A1B2C3D4"
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.vendorClientNameLabel}
                </label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder={t.vendorClientNamePlaceholder}
                  maxLength={80}
                  className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.vendorDurationTypeLabel}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'monthly', label: t.licensePlanMonthly },
                      { id: 'yearly', label: t.licensePlanYearly },
                      { id: 'lifetime', label: t.licensePlanLifetime },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePlanChange(item.id)}
                      className={`min-h-[42px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                        plan === item.id
                          ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                          : 'border-[#DCE7E0] bg-white text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {plan !== 'lifetime' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.vendorCustomDaysLabel}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value)}
                    className="tabular-nums min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={generating}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{generating ? t.saving : t.vendorGenerateLicenseBtn}</span>
              </button>
            </form>

            {generatedToken && (
              <div className="space-y-2.5 rounded-2xl border border-[#115E3B]/35 bg-[#ECF7F1] p-4 dark:border-[#10B981]/35 dark:bg-[#0C2118]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{t.vendorGeneratedLicenseLabel}</span>
                  </span>
                  <span className="font-mono-code text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {generatedSummary}
                  </span>
                </div>
                <textarea
                  readOnly
                  dir="ltr"
                  rows={3}
                  value={generatedToken}
                  className="font-mono-code w-full select-all rounded-xl border border-[#115E3B]/30 bg-white p-2.5 text-[11px] text-[#0B1F16] dark:border-[#10B981]/30 dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextWithFallback(generatedToken).then((ok) => {
                        if (ok) onNotify?.(t.copySuccessToast);
                      });
                    }}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t.copyButtonLabel}</span>
                  </button>
                  {licenseStatus?.installId &&
                    normalizeLicenseDeviceId(targetDeviceId) ===
                      normalizeLicenseDeviceId(licenseStatus.installId) && (
                      <button
                        type="button"
                        disabled={activatingHere}
                        onClick={() => void handleActivateHere()}
                        className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#115E3B]/35 bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#F7FAF8] disabled:opacity-60 dark:border-[#10B981]/35 dark:bg-[#0F2119] dark:text-[#34D399]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{t.licenseActivateSubmit}</span>
                      </button>
                    )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
