import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Globe,
  KeyRound,
  Lock,
  Save,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type { AuthSessionInfo, Language, LicenseInfo } from '../types';
import { translations } from '../i18n';
import { clampTrialDays } from '../utils/vendorRecoveryCrypto';
import { updateVendorConfigApi } from '../utils/api';

interface LicenseVendorCardProps {
  lang: Language;
  authInfo?: AuthSessionInfo | null;
  licenseStatus?: LicenseInfo | null;
  showConfig?: boolean;
  onRefreshAuth?: () => Promise<void>;
  onLicenseUpdated?: (next: LicenseInfo) => void;
  onNotify?: (message: string) => void;
  onOpenLicenseModal?: () => void;
  onOpenVendorStudio?: () => void;
}

export function LicenseVendorCard({
  lang,
  authInfo,
  licenseStatus,
  showConfig = false,
  onRefreshAuth,
  onLicenseUpdated,
  onNotify,
  onOpenLicenseModal,
  onOpenVendorStudio,
}: LicenseVendorCardProps) {
  const t = translations[lang];
  const lic = licenseStatus || authInfo?.license || null;

  const [remoteUrl, setRemoteUrl] = useState(lic?.remoteUrl || '');
  const [trialDays, setTrialDays] = useState(String(lic?.trialDays || 7));
  const [currentPassword, setCurrentPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setRemoteUrl(lic?.remoteUrl || '');
    setTrialDays(String(lic?.trialDays || 7));
  }, [lic?.remoteUrl, lic?.trialDays]);

  const badge = (() => {
    if (!lic) return null;
    if (lic.status === 'licensed_full' || lic.status === 'licensed_sub') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t.licenseStatusActive}</span>
        </span>
      );
    }
    if (lic.status === 'suspended') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <ShieldAlert className="h-3.5 w-3.5" />
          <span>{t.licenseHeaderSuspended}</span>
        </span>
      );
    }
    if (lic.status === 'expired') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <Lock className="h-3.5 w-3.5" />
          <span>{t.licenseStatusExpired}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300">
        <Clock className="h-3.5 w-3.5" />
        <span className="tabular-nums">
          {t.licenseHeaderTrial.replace('%d', String(lic.daysRemaining))}
        </span>
      </span>
    );
  })();

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (authInfo?.adminConfigured && !currentPassword) {
      setErrorMsg(t.adminWrongPasswordError);
      return;
    }
    setSaving(true);
    try {
      const clampedDays = clampTrialDays(trialDays, 7);
      const res = await updateVendorConfigApi({
        currentPassword: currentPassword || undefined,
        remoteLicenseUrl: lic?.remoteUrlPinnedByEnv ? undefined : remoteUrl.trim(),
        trialDays: clampedDays,
      });
      setCurrentPassword('');
      onLicenseUpdated?.(res.license);
      await onRefreshAuth?.();
      onNotify?.(t.licenseConfigSavedToast);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_ADMIN_PASSWORD') {
        setErrorMsg(t.adminWrongPasswordError);
      } else if (code === 'INVALID_REMOTE_LICENSE_URL') {
        setErrorMsg(t.licenseInvalidRemoteUrlErr);
      } else if (code === 'ADMIN_UNLOCK_REQUIRED') {
        setErrorMsg(t.adminLockHint);
      } else {
        setErrorMsg(code || t.licenseInvalidRemoteUrlErr);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[#115E3B]/30 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/35 dark:bg-[#0C2118]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
            <KeyRound className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
            <span>{t.licenseCardTitle}</span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
            {t.licenseCardSubtitle}
          </p>
        </div>
        {badge}
      </div>

      {lic?.installId && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
            <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.licenseInstallIdLabel}:
            </span>
            <span dir="ltr" className="font-mono-code font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {lic.installId}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
            <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.licenseEditionLabel}:
            </span>
            <span dir="ltr" className="font-mono-code font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {lic.edition}
            </span>
          </div>
        </div>
      )}

      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          className="space-y-3 rounded-xl border border-[#DCE7E0] bg-white/85 p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]/90"
        >
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-2.5 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                <Globe className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                <span>{t.licenseRemoteUrlLabel}</span>
              </label>
              {lic?.remoteUrlPinnedByEnv && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#115E3B]/30 bg-[#ECF7F1] px-2 py-0.5 text-[10px] font-bold text-[#115E3B] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]">
                  <Lock className="h-3 w-3" />
                  <span>{t.licenseRemotePinnedEnv}</span>
                </span>
              )}
            </div>
            <input
              type="url"
              dir="ltr"
              disabled={Boolean(lic?.remoteUrlPinnedByEnv)}
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              placeholder={t.licenseRemoteUrlPlaceholder}
              className="font-mono-code min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none disabled:opacity-65 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.licenseTrialDaysLabel}
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                className="tabular-nums min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              />
            </div>

            {authInfo?.adminConfigured && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.adminCurrentPasswordLabel}
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#115E3B]/35 bg-[#ECF7F1] px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#DCF0E4] disabled:opacity-60 dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? t.saving : t.licenseSaveConfigBtn}</span>
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {onOpenLicenseModal && (
          <button
            type="button"
            onClick={onOpenLicenseModal}
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{t.licenseOpenGateBtn}</span>
          </button>
        )}
        {onOpenVendorStudio && (
          <button
            type="button"
            onClick={onOpenVendorStudio}
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-200"
          >
            <Wrench className="h-4 w-4 shrink-0" />
            <span>{t.licenseOpenVendorStudioBtn}</span>
          </button>
        )}
      </div>
    </div>
  );
}
