import { KeyRound, Lock, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import type { Language, LicenseStatusInfo } from '../types';
import { translations } from '../i18n';

interface LicenseVendorCardProps {
  lang: Language;
  licenseStatus?: LicenseStatusInfo | null;
  onOpenLicenseModal?: () => void;
  onOpenVendorStudio?: () => void;
}

export function LicenseVendorCard({
  lang,
  licenseStatus,
  onOpenLicenseModal,
  onOpenVendorStudio,
}: LicenseVendorCardProps) {
  const t = translations[lang];

  const badge = (() => {
    if (!licenseStatus) return null;
    if (licenseStatus.mode === 'licensed_active') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-[#115E3B]/30 bg-[#ECF7F1] px-2 py-0.5 text-[11px] font-bold text-[#115E3B] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t.licenseStatusActive}</span>
        </span>
      );
    }
    if (licenseStatus.isReadOnly) {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <Lock className="h-3.5 w-3.5" />
          <span>{t.licenseStatusExpired}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300">
        <Sparkles className="h-3.5 w-3.5" />
        <span>{t.licenseTrialBanner.replace('%d', String(licenseStatus.daysRemaining))}</span>
      </span>
    );
  })();

  return (
    <div className="space-y-3 rounded-2xl border border-[#115E3B]/30 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/35 dark:bg-[#0C2118]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
            <KeyRound className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
            <span>{t.licenseVendorCardTitle}</span>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
            {t.licenseVendorCardSubtitle}
          </p>
        </div>
        {badge}
      </div>

      {licenseStatus?.deviceId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.licenseDeviceIdLabel}:
          </span>
          <span dir="ltr" className="font-mono-code font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
            {licenseStatus.deviceId}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {onOpenLicenseModal && (
          <button
            type="button"
            onClick={onOpenLicenseModal}
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{t.licenseManageBtn}</span>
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
