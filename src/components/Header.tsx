import { AlertTriangle, Building2, Camera, Clock, RefreshCw, ShieldCheck, Store, User } from 'lucide-react';
import type { AuthSessionInfo, Language, LicenseInfo } from '../types';
import { translations } from '../i18n';
import { AppAntiqueLogo } from './AppLogo';

interface HeaderProps {
  lang: Language;
  customLogo: string;
  storeName?: string;
  authInfo?: AuthSessionInfo | null;
  license?: LicenseInfo | null;
  syncActive?: boolean;
  onGoHome: () => void;
  onOpenLogoSettings: () => void;
  onOpenUserSwitcher?: () => void;
  onOpenLicenseGate?: () => void;
  onOpenSyncCenter?: () => void;
}

export function Header({
  lang,
  customLogo,
  storeName,
  authInfo,
  license,
  syncActive = false,
  onGoHome,
  onOpenLogoSettings,
  onOpenUserSwitcher,
  onOpenLicenseGate,
  onOpenSyncCenter,
}: HeaderProps) {
  const t = translations[lang];
  const cleanStoreName = (storeName || '').trim();
  const activeLicense = license || authInfo?.license || null;
  const showLicenseBadge = Boolean(
    onOpenLicenseGate && activeLicense && activeLicense.status !== 'unconfigured'
  );
  const showOperatorBadge =
    Boolean(onOpenUserSwitcher) &&
    Boolean(
      authInfo &&
        (authInfo.multiUserActive ||
          authInfo.branches.length > 0 ||
          authInfo.adminConfigured ||
          authInfo.activeUser)
    );

  return (
    <header
      dir="ltr"
      className="pt-safe-compact sticky top-0 z-30 border-b border-[#DCE7E0] bg-white/95 backdrop-blur-md dark:border-[#1E3A2D] dark:bg-[#0A1812]/95"
    >
      <div className="mx-auto flex min-h-[64px] max-w-7xl items-center justify-between gap-2 px-4 py-2.5 sm:gap-4 sm:px-6">
        {/* Application Logo & Name */}
        <button
          type="button"
          onClick={onGoHome}
          aria-label={t.launcherBackHome}
          className="flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-[#ECF7F1]/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#115E3B] dark:hover:bg-[#162E23]"
        >
          <AppAntiqueLogo size="md" />
          <span className="truncate font-display text-base font-bold tracking-tight text-[#0B1F16] sm:text-lg dark:text-[#F2F9F5]">
            {t.brandName}
          </span>
        </button>

        <div className="flex min-w-0 items-center gap-2">
          {onOpenSyncCenter && (
            <button
              type="button"
              onClick={onOpenSyncCenter}
              title={`${t.syncCenterTitle} (${syncActive ? 'ON' : 'OFF'})`}
              aria-label={`${t.syncCenterLauncherLabel} (${syncActive ? 'ON' : 'OFF'})`}
              className={`relative flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-colors ${
                syncActive
                  ? 'border-emerald-400/70 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-600/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/70'
                  : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399] dark:hover:bg-[#162E23]'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              <span>{t.syncHeaderLabel}</span>
              <span
                aria-hidden="true"
                className={`ms-0.5 h-2.5 w-2.5 shrink-0 rounded-full transition-all ${
                  syncActive
                    ? 'animate-pulse bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.85)] dark:bg-emerald-400 dark:shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                    : 'bg-slate-400/80 dark:bg-slate-400'
                }`}
              />
            </button>
          )}

          {showLicenseBadge && activeLicense && onOpenLicenseGate && (
            <button
              type="button"
              onClick={onOpenLicenseGate}
              title={t.licenseModalTitle}
              className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                activeLicense.status === 'expired' || activeLicense.status === 'suspended'
                  ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300'
                  : activeLicense.status === 'licensed_full' ||
                      activeLicense.status === 'licensed_sub'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300'
              }`}
            >
              {activeLicense.status === 'expired' || activeLicense.status === 'suspended' ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">
                    {activeLicense.status === 'suspended'
                      ? t.licenseHeaderSuspended
                      : t.licenseHeaderExpired}
                  </span>
                </>
              ) : activeLicense.status === 'licensed_full' ||
                activeLicense.status === 'licensed_sub' ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">{t.licenseHeaderActive}</span>
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="tabular-nums">
                    {t.licenseHeaderTrial.replace('%d', String(activeLicense.daysRemaining))}
                  </span>
                </>
              )}
            </button>
          )}

          {showOperatorBadge && authInfo && onOpenUserSwitcher && (
            <button
              type="button"
              onClick={onOpenUserSwitcher}
              title={t.switchUserTitle}
              className="flex min-h-[40px] max-w-[175px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 py-1 text-left transition-colors hover:border-[#115E3B]/45 hover:bg-[#ECF7F1] sm:max-w-[240px] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:hover:bg-[#162E23]"
            >
              <User className="h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[11px] font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {authInfo.activeUser?.fullName ||
                    (authInfo.adminUnlocked ? t.loginAdminMode : t.noUserAssignedLabel)}
                </p>
                {authInfo.activeBranchName && (
                  <p className="flex items-center gap-0.5 truncate text-[10px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    <Building2 className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{authInfo.activeBranchName}</span>
                  </p>
                )}
              </div>
            </button>
          )}

          {/* User Name & Logo */}
          <button
            type="button"
            onClick={onOpenLogoSettings}
            title={t.customizeLogo}
            aria-label={t.customizeLogo}
            className="group flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1 text-right transition-colors hover:bg-[#ECF7F1]/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#115E3B] dark:hover:bg-[#162E23]"
          >
            <span className="hidden max-w-[140px] truncate font-display text-sm font-bold tracking-tight text-[#0B1F16] sm:inline sm:max-w-[220px] sm:text-base dark:text-[#F2F9F5]">
              {cleanStoreName || t.yourStoreFallback}
            </span>

            <div className="relative shrink-0">
              {customLogo ? (
                <img
                  src={customLogo}
                  alt={cleanStoreName || t.yourStoreFallback}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-xl border border-[#DCE7E0] object-cover sm:h-11 sm:w-11 dark:border-[#1E3A2D]"
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-dashed border-[#115E3B]/40 bg-[#ECF7F1]/75 text-[#115E3B] transition-colors group-hover:border-[#115E3B] sm:h-11 sm:w-11 dark:border-[#34D399]/40 dark:bg-[#132B20]/80 dark:text-[#34D399]">
                  <Store className="h-5 w-5" />
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-[#115E3B] text-white dark:border-[#0A1812] dark:bg-[#10B981] dark:text-[#052E1C]">
                <Camera className="h-2.5 w-2.5" />
              </span>
            </div>
          </button>
        </div>
      </div>
    </header>
  );
}
