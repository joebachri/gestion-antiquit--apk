import {
  Download,
  ExternalLink,
  Globe,
  Laptop,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import type { Language } from '../types';
import { translations } from '../i18n';
import { openSafeUpdateUrl, type AppUpdateCheckResult } from '../utils/appUpdater';

interface AppUpdateModalProps {
  isOpen: boolean;
  lang: Language;
  info: AppUpdateCheckResult | null;
  applyingPwaUpdate?: boolean;
  onApplyPwaUpdate?: () => Promise<void> | void;
  onDismiss: () => void;
}

export function AppUpdateModal({
  isOpen,
  lang,
  info,
  applyingPwaUpdate = false,
  onApplyPwaUpdate,
  onDismiss,
}: AppUpdateModalProps) {
  if (!isOpen || !info) return null;

  const t = translations[lang];
  const isMandatory = Boolean(info.mandatory);
  const notesEs = (info as { notesEs?: string }).notesEs;
  const localizedNotes =
    lang === 'ar'
      ? (info.notesAr || info.notesFr || info.notesEn || '').trim()
      : lang === 'en'
        ? (info.notesEn || info.notesFr || info.notesAr || '').trim()
        : lang === 'es'
          ? (notesEs || info.notesEn || info.notesFr || info.notesAr || '').trim()
          : (info.notesFr || info.notesEn || info.notesAr || '').trim();

  const versionBadgeText =
    info.latestVersion && info.latestVersion !== info.currentVersion
      ? t.appUpdateVersionBadge
          .replace('{current}', `v${info.currentVersion}`)
          .replace('{latest}', `v${info.latestVersion}`)
      : t.appUpdateNewVersionOnly.replace('{latest}', `v${info.latestVersion || info.currentVersion}`);

  const PlatformIcon =
    info.platform === 'windows_pc'
      ? Monitor
      : info.platform === 'mac_desktop'
      ? Laptop
      : info.platform === 'android_apk'
      ? Smartphone
      : Globe;

  const platformDescription =
    info.platform === 'windows_pc'
      ? t.appUpdatePlatformWindowsDesc
      : info.platform === 'mac_desktop'
      ? t.appUpdatePlatformMacDesc
      : info.platform === 'android_apk'
      ? t.appUpdatePlatformAndroidDesc
      : info.platform === 'ios_pwa'
      ? t.appUpdatePlatformIosPwaDesc
      : t.appUpdatePlatformWebDesc;

  const isWebOrIosPwa = info.platform === 'web' || info.platform === 'ios_pwa';

  const handleOpenPrimaryDownload = () => {
    if (info.downloadUrl) {
      void openSafeUpdateUrl(info.downloadUrl);
    } else if (info.releasePageUrl) {
      void openSafeUpdateUrl(info.releasePageUrl);
    }
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[85] flex items-end justify-center bg-[#08130E]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        if (!isMandatory) {
          onDismiss();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE7E0] bg-[#ECF7F1]/75 px-5 py-4 dark:border-[#1E3A2D] dark:bg-[#132B20]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="app-update-modal-title"
                  className="font-display text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]"
                >
                  {t.appUpdateModalTitle}
                </h2>
                {isMandatory && (
                  <span className="rounded-lg border border-amber-400/50 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-200">
                    {t.appUpdateMandatoryBadge}
                  </span>
                )}
              </div>
              <span
                dir="ltr"
                className="font-mono-code tabular-nums mt-1 inline-block rounded-lg border border-[#115E3B]/25 bg-white px-2 py-0.5 text-xs font-semibold text-[#115E3B] dark:border-[#34D399]/35 dark:bg-[#091611] dark:text-[#34D399]"
              >
                {versionBadgeText}
              </span>
            </div>
          </div>

          {!isMandatory && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label={t.close}
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#335947] transition-colors hover:bg-white dark:text-[#9EC0AE] dark:hover:bg-[#091611]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="space-y-4 p-5">
          {/* Platform instructions */}
          <div className="flex items-start gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
              <PlatformIcon className="h-5 w-5" />
            </div>
            <p className="text-xs leading-relaxed text-[#0B1F16] dark:text-[#E5F2EC]">
              {platformDescription}
            </p>
          </div>

          {/* Release notes */}
          {localizedNotes && (
            <div className="rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#0B1C14]">
              <h3 className="text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                {t.appUpdateNotesTitle}
              </h3>
              <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {localizedNotes}
              </p>
            </div>
          )}

          {/* Data preservation guarantee */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#10B981]/30 bg-[#ECF7F1]/80 p-3.5 dark:border-[#10B981]/30 dark:bg-[#0C2419]">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
            <p className="text-xs font-medium leading-relaxed text-[#115E3B] dark:text-[#A7F3D0]">
              {t.appUpdateDataSafeBanner}
            </p>
          </div>

          {/* Primary & secondary CTAs */}
          <div className="space-y-2.5 pt-1">
            {isWebOrIosPwa ? (
              <>
                {info.pwaWaitingRefresh && onApplyPwaUpdate ? (
                  <button
                    type="button"
                    disabled={applyingPwaUpdate}
                    onClick={() => void onApplyPwaUpdate()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C] dark:hover:bg-[#34D399]"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${applyingPwaUpdate ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {applyingPwaUpdate ? t.appUpdateApplyingPwaBtn : t.appUpdateApplyPwaBtn}
                    </span>
                  </button>
                ) : info.downloadUrl ? (
                  <button
                    type="button"
                    onClick={handleOpenPrimaryDownload}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C] dark:hover:bg-[#34D399]"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>{t.appUpdateApplyPwaBtn}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={applyingPwaUpdate}
                    onClick={() => void onApplyPwaUpdate?.()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C] dark:hover:bg-[#34D399]"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${applyingPwaUpdate ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {applyingPwaUpdate ? t.appUpdateApplyingPwaBtn : t.appUpdateApplyPwaBtn}
                    </span>
                  </button>
                )}

                {info.secondaryDownloadUrl && (
                  <button
                    type="button"
                    onClick={() => void openSafeUpdateUrl(info.secondaryDownloadUrl!)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#115E3B]/30 bg-[#F7FAF8] px-4 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#34D399]/30 dark:bg-[#091611] dark:text-[#34D399] dark:hover:bg-[#132B20]"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    <span>
                      {info.secondaryLabel
                        ? `${t.appUpdateDownloadSecondaryPrefix} ${info.secondaryLabel}`
                        : t.appUpdateDownloadSecondaryPrefix}
                    </span>
                  </button>
                )}
              </>
            ) : (
              <>
                {(info.downloadUrl || info.releasePageUrl) && (
                  <button
                    type="button"
                    onClick={handleOpenPrimaryDownload}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C] dark:hover:bg-[#34D399]"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    <span>
                      {info.platform === 'windows_pc'
                        ? t.appUpdateDownloadExeBtn
                        : info.platform === 'mac_desktop'
                        ? t.appUpdateDownloadDmgBtn
                        : t.appUpdateDownloadApkBtn}
                    </span>
                  </button>
                )}

                {info.secondaryDownloadUrl && (
                  <button
                    type="button"
                    onClick={() => void openSafeUpdateUrl(info.secondaryDownloadUrl!)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#115E3B]/30 bg-[#F7FAF8] px-4 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#34D399]/30 dark:bg-[#091611] dark:text-[#34D399] dark:hover:bg-[#132B20]"
                  >
                    <Download className="h-4 w-4 shrink-0" />
                    <span>
                      {info.secondaryLabel
                        ? `${t.appUpdateDownloadSecondaryPrefix} ${info.secondaryLabel}`
                        : t.appUpdateDownloadSecondaryPrefix}
                    </span>
                  </button>
                )}
              </>
            )}

            {info.releasePageUrl && (
              <button
                type="button"
                onClick={() => void openSafeUpdateUrl(info.releasePageUrl!)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#DCE7E0] bg-white px-4 text-xs font-semibold text-[#335947] transition-colors hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span>{t.appUpdateReleaseNotesLink}</span>
              </button>
            )}

            {!isMandatory && (
              <button
                type="button"
                onClick={onDismiss}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl text-xs font-semibold text-[#335947] transition-colors hover:bg-[#F7FAF8] dark:text-[#9EC0AE] dark:hover:bg-[#132B20]"
              >
                {t.appUpdateLaterBtn}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
