import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  Camera,
  Check,
  Clock,
  RefreshCw,
  ShieldCheck,
  Store,
  User,
  Wallet,
} from 'lucide-react';
import type {
  AuthSessionInfo,
  Language,
  LicenseInfo,
  PortfolioAlertSeverity,
  PortfolioDueAlert,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { AppAntiqueLogo } from './AppLogo';

interface HeaderProps {
  lang: Language;
  customLogo: string;
  storeName?: string;
  authInfo?: AuthSessionInfo | null;
  license?: LicenseInfo | null;
  syncActive?: boolean;
  portfolioAlerts?: PortfolioDueAlert[];
  unreadPortfolioAlertsCount?: number;
  currency?: string;
  onGoHome: () => void;
  onOpenLogoSettings: () => void;
  onOpenUserSwitcher?: () => void;
  onOpenLicenseGate?: () => void;
  onOpenSyncCenter?: () => void;
  onSelectPortfolioAlert?: (alert: PortfolioDueAlert) => void;
  onMarkAllPortfolioAlertsRead?: () => void;
  onOpenPortfolioAll?: () => void;
}

export function Header({
  lang,
  customLogo,
  storeName,
  authInfo,
  license,
  syncActive = false,
  portfolioAlerts = [],
  unreadPortfolioAlertsCount = 0,
  currency = 'MAD',
  onGoHome,
  onOpenLogoSettings,
  onOpenUserSwitcher,
  onOpenLicenseGate,
  onOpenSyncCenter,
  onSelectPortfolioAlert,
  onMarkAllPortfolioAlertsRead,
  onOpenPortfolioAll,
}: HeaderProps) {
  const t = translations[lang];
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertsContainerRef = useRef<HTMLDivElement | null>(null);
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
  const showPortfolioBell = Boolean(onOpenPortfolioAll || onSelectPortfolioAlert);

  useEffect(() => {
    if (!alertsOpen) return;
    const onMouseDown = (evt: MouseEvent) => {
      if (
        alertsContainerRef.current &&
        !alertsContainerRef.current.contains(evt.target as Node)
      ) {
        setAlertsOpen(false);
      }
    };
    const onKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        setAlertsOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [alertsOpen]);

  const severityLabel = (severity: PortfolioAlertSeverity) => {
    if (severity === 'bounced') return t.portfolioAlertBounced;
    if (severity === 'overdue') return t.portfolioAlertOverdue;
    if (severity === 'today') return t.portfolioAlertToday;
    return t.portfolioAlertDueSoon;
  };

  const severityBadgeClass = (severity: PortfolioAlertSeverity) => {
    if (severity === 'bounced' || severity === 'overdue') {
      return 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300';
    }
    return 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300';
  };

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
          {showPortfolioBell && (
            <div ref={alertsContainerRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setAlertsOpen((prev) => !prev)}
                title={t.portfolioAlertsBellLabel}
                aria-label={t.portfolioAlertsBellLabel}
                aria-expanded={alertsOpen}
                className={`relative flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                  unreadPortfolioAlertsCount > 0
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70'
                    : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399] dark:hover:bg-[#162E23]'
                }`}
              >
                <Bell className="h-4 w-4" />
                {unreadPortfolioAlertsCount > 0 && (
                  <span className="tabular-nums absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white shadow-xs">
                    {unreadPortfolioAlertsCount > 99
                      ? '99+'
                      : formatNumber(unreadPortfolioAlertsCount, lang)}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <div
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  className="fixed right-3 top-[68px] z-50 w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-[#DCE7E0] bg-white shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-96 dark:border-[#1E3A2D] dark:bg-[#0F2119]"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#DCE7E0] bg-[#F7FAF8] px-4 py-3 dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="flex items-center gap-2">
                      <Bell className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                      <h3 className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {t.portfolioAlertsTitle}
                      </h3>
                      {portfolioAlerts.length > 0 && (
                        <span className="tabular-nums rounded-lg bg-[#ECF7F1] px-1.5 py-0.5 text-[10px] font-bold text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
                          {formatNumber(portfolioAlerts.length, lang)}
                        </span>
                      )}
                    </div>

                    {unreadPortfolioAlertsCount > 0 && onMarkAllPortfolioAlertsRead && (
                      <button
                        type="button"
                        onClick={() => onMarkAllPortfolioAlertsRead()}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#DCE7E0] bg-white px-2.5 text-[11px] font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                      >
                        <Check className="h-3 w-3" />
                        <span>{t.portfolioAlertsMarkAllRead}</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-[60vh] divide-y divide-[#DCE7E0]/70 overflow-y-auto dark:divide-[#1E3A2D]/70">
                    {portfolioAlerts.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioAlertsEmpty}
                      </div>
                    ) : (
                      portfolioAlerts.map((alert) => {
                        const inst = alert.instrument;
                        const isOut = inst.direction === 'outgoing';
                        const typeLabel =
                          inst.instrumentType === 'bill_of_exchange'
                            ? t.portfolioTypeBillOfExchange
                            : inst.instrumentType === 'card'
                            ? t.portfolioTypeCard
                            : t.portfolioTypeCheck;
                        const partyDisplay =
                          inst.holderName ||
                          (isOut ? inst.supplierName : inst.customerName) ||
                          inst.customerName ||
                          inst.supplierName ||
                          '—';
                        return (
                          <button
                            key={alert.id}
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              onSelectPortfolioAlert?.(alert);
                            }}
                            className="flex w-full flex-col gap-1.5 px-4 py-3 text-start transition-colors hover:bg-[#F7FAF8] dark:hover:bg-[#132B20]/70"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${severityBadgeClass(
                                  alert.severity
                                )}`}
                              >
                                {severityLabel(alert.severity)}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  isOut
                                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                    : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                }`}
                              >
                                {isOut ? t.portfolioDirectionShortOut : t.portfolioDirectionShortIn}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                                {partyDisplay}
                              </span>
                              <span className="tabular-nums shrink-0 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                                {formatCurrency(inst.amount, currency, lang)}
                              </span>
                            </div>

                            <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                              <span className="truncate">
                                {typeLabel}
                                {inst.instrumentNumber ? ` #${inst.instrumentNumber}` : ''}
                                {inst.bankName ? ` · ${inst.bankName}` : ''}
                              </span>
                              <span className="shrink-0 font-semibold">
                                {inst.dueDate || inst.receiptDate}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {onOpenPortfolioAll && (
                    <div className="border-t border-[#DCE7E0] bg-[#F7FAF8] p-2.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                      <button
                        type="button"
                        onClick={() => {
                          setAlertsOpen(false);
                          onOpenPortfolioAll();
                        }}
                        className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-3 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        <span>{t.portfolioAlertsOpenAll}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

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
