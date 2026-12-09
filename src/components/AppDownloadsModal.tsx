import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Monitor,
  QrCode,
  RefreshCw,
  Share2,
  Smartphone,
  TabletSmartphone,
  X,
} from 'lucide-react';
import type { Language } from '../types';
import { translations } from '../i18n';
import { copyTextWithFallback } from '../utils/download';
import { generateQrDataUrl } from '../utils/qr';
import {
  detectCurrentPlatform,
  getPlatformDownloads,
  sharePlatformDownloadUrl,
  type DownloadPlatformId,
  type PlatformDownloadEntry,
} from '../utils/platformDownloads';

interface AppDownloadsModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  onOpenSyncSettings?: () => void;
  onNotify?: (message: string) => void;
}

function getPlatformIcon(id: DownloadPlatformId) {
  switch (id) {
    case 'android':
      return Smartphone;
    case 'ios':
      return TabletSmartphone;
    case 'windows':
      return Monitor;
    case 'mac':
      return Laptop;
  }
}

export function AppDownloadsModal({
  isOpen,
  lang,
  onClose,
  onOpenSyncSettings,
  onNotify,
}: AppDownloadsModalProps) {
  const t = translations[lang];
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedQrId, setExpandedQrId] = useState<DownloadPlatformId | null>(null);
  const [selectedQrUrlByPlatform, setSelectedQrUrlByPlatform] = useState<Record<string, string>>({});
  const [qrDataUrls, setQrDataUrls] = useState<Record<string, string>>({});

  const currentPlatform = useMemo(() => detectCurrentPlatform(), []);
  const allPlatforms = useMemo(() => getPlatformDownloads(), []);

  const { otherPlatforms, currentPlatformEntry } = useMemo(() => {
    const others = allPlatforms.filter((p) => p.id !== currentPlatform);
    const current = allPlatforms.find((p) => p.id === currentPlatform) || null;
    return { otherPlatforms: others, currentPlatformEntry: current };
  }, [allPlatforms, currentPlatform]);

  useEffect(() => {
    if (!isOpen || !expandedQrId) return;
    const entry = allPlatforms.find((p) => p.id === expandedQrId);
    if (!entry) return;
    const targetUrl = selectedQrUrlByPlatform[entry.id] || entry.shareUrl;
    if (qrDataUrls[targetUrl]) return;

    let cancelled = false;
    void generateQrDataUrl(targetUrl, 260)
      .then((dataUrl) => {
        if (!cancelled) {
          setQrDataUrls((prev) => ({ ...prev, [targetUrl]: dataUrl }));
        }
      })
      .catch(() => {
        // ignore QR error
      });

    return () => {
      cancelled = true;
    };
  }, [allPlatforms, expandedQrId, isOpen, qrDataUrls, selectedQrUrlByPlatform]);

  if (!isOpen) return null;

  const detectedPlatformLabel =
    currentPlatform === 'android'
      ? t.downloadsPlatformAndroidName
      : currentPlatform === 'ios'
      ? t.downloadsPlatformIosName
      : currentPlatform === 'windows'
      ? t.downloadsPlatformWindowsName
      : currentPlatform === 'mac'
      ? t.downloadsPlatformMacName
      : t.downloadsPlatformWebName;

  const handleCopy = async (id: string, url: string) => {
    const ok = await copyTextWithFallback(url);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
      onNotify?.(t.downloadCopiedToast);
    }
  };

  const handleShare = async (entry: PlatformDownloadEntry) => {
    const platformTitle = t[entry.titleKey];
    const shareText = t.downloadShareTextTemplate.replace('{platform}', platformTitle);
    const outcome = await sharePlatformDownloadUrl(entry.shareUrl, platformTitle, shareText);
    if (outcome === 'shared') {
      onNotify?.(t.downloadSharedToast);
    } else if (outcome === 'copied') {
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 2000);
      onNotify?.(t.downloadCopiedToast);
    }
  };

  const renderPlatformCard = (entry: PlatformDownloadEntry, isCurrentDevice: boolean) => {
    const Icon = getPlatformIcon(entry.id);
    const isQrOpen = expandedQrId === entry.id;
    const activeQrUrl = selectedQrUrlByPlatform[entry.id] || entry.shareUrl;
    const qrSrc = qrDataUrls[activeQrUrl];

    return (
      <article
        key={entry.id}
        className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
          isCurrentDevice
            ? 'border-[#115E3B]/35 bg-[#ECF7F1]/55 dark:border-[#10B981]/35 dark:bg-[#0D241A]'
            : 'border-[#DCE7E0] bg-white dark:border-[#1E3A2D] dark:bg-[#0B1C14]'
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                  isCurrentDevice
                    ? 'border-[#115E3B]/25 bg-[#115E3B] text-white dark:border-[#10B981]/30 dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border-[#DCE7E0] bg-[#ECF7F1] text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#132B20] dark:text-[#34D399]'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t[entry.titleKey]}
                </h3>
                <p className="mt-0.5 text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                  {entry.badgeFormat}
                  {isCurrentDevice ? ` · ${t.downloadsCurrentDeviceBadge}` : ''}
                </p>
              </div>
            </div>
          </div>

          <p className="mt-2.5 text-xs font-medium text-[#0B1F16] dark:text-[#E5F2EC]">
            {t[entry.subtitleKey]}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
            {t[entry.hintKey]}
          </p>

          {/* Direct Download / Open Links */}
          <div className="mt-3.5 flex flex-wrap gap-2">
            {entry.links.map((lnk) => (
              <a
                key={lnk.url}
                href={lnk.url}
                target="_blank"
                rel="noopener noreferrer"
                download={lnk.filename || undefined}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  lnk.isPrimary
                    ? 'bg-[#115E3B] text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C] dark:hover:bg-[#34D399]'
                    : 'border border-[#DCE7E0] bg-[#F7FAF8] text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#34D399] dark:hover:bg-[#152D22]'
                }`}
              >
                {lnk.filename ? (
                  <Download className="h-4 w-4 shrink-0" />
                ) : (
                  <ExternalLink className="h-4 w-4 shrink-0" />
                )}
                <span>{t[lnk.labelKey]}</span>
              </a>
            ))}
          </div>
        </div>

        {/* Share / Copy / QR Utilities */}
        <div className="mt-3 border-t border-[#DCE7E0] pt-3 dark:border-[#1E3A2D]">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void handleShare(entry)}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-2 text-xs font-semibold text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5] dark:hover:bg-[#162E23]"
            >
              <Share2 className="h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
              <span className="truncate">{t.downloadShareBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy(entry.id, activeQrUrl)}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-2 text-xs font-semibold text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5] dark:hover:bg-[#162E23]"
            >
              {copiedId === entry.id ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
              ) : (
                <Copy className="h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
              )}
              <span className="truncate">{t.downloadCopyBtn}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setExpandedQrId((prev) => (prev === entry.id ? null : entry.id))
              }
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                isQrOpen
                  ? 'border-[#115E3B] bg-[#115E3B]/10 text-[#115E3B] dark:border-[#10B981] dark:bg-[#10B981]/15 dark:text-[#34D399]'
                  : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5] dark:hover:bg-[#162E23]'
              }`}
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {isQrOpen ? t.downloadQrHideBtn : t.downloadQrShowBtn}
              </span>
            </button>
          </div>

          {isQrOpen && (
            <div className="mt-3 flex flex-col items-center rounded-xl border border-[#DCE7E0] bg-white p-3 text-center dark:border-[#1E3A2D] dark:bg-[#091611]">
              {entry.links.length > 1 && (
                <div className="mb-2.5 flex flex-wrap justify-center gap-1 rounded-lg bg-[#F1F6F3] p-1 dark:bg-[#12261D]">
                  {entry.links.map((lnk) => {
                    const selected = activeQrUrl === lnk.url;
                    return (
                      <button
                        key={lnk.url}
                        type="button"
                        onClick={() =>
                          setSelectedQrUrlByPlatform((prev) => ({
                            ...prev,
                            [entry.id]: lnk.url,
                          }))
                        }
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          selected
                            ? 'bg-white text-[#115E3B] shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                            : 'text-[#335947] hover:text-[#0B1F16] dark:text-[#9EC0AE] dark:hover:text-[#F2F9F5]'
                        }`}
                      >
                        {t[lnk.labelKey]}
                      </button>
                    );
                  })}
                </div>
              )}

              {qrSrc ? (
                <img
                  src={qrSrc}
                  alt={t[entry.titleKey]}
                  className="h-44 w-44 rounded-lg border border-[#DCE7E0] bg-white p-1.5"
                />
              ) : (
                <div className="flex h-44 w-44 items-center justify-center rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] text-xs text-[#6B8A79]">
                  QR...
                </div>
              )}

              <p className="mt-2 max-w-[260px] text-[11px] leading-snug text-[#335947] dark:text-[#9EC0AE]">
                {t.downloadQrScanCaption}
              </p>
              <p
                dir="ltr"
                className="mt-1 max-w-full truncate font-mono text-[10px] text-[#6B8A79] dark:text-[#7BA38E]"
              >
                {activeQrUrl}
              </p>
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[55] flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.downloadsModalTitle}
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-[#F7FAF8] shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#08130E]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE7E0] bg-white px-5 py-4 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Download className="h-5 w-5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
              <h2 className="truncate text-base font-bold text-[#0B1F16] sm:text-lg dark:text-[#F2F9F5]">
                {t.downloadsModalTitle}
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
              {t.downloadsModalSubtitle}
              {' · '}
              <span className="font-semibold text-[#115E3B] dark:text-[#34D399]">
                {t.downloadsDetectedDevicePrefix} {detectedPlatformLabel}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mb-3">
            <h3 className="text-xs font-bold text-[#335947] dark:text-[#9EC0AE]">
              {t.downloadsOtherPlatformsHeading}
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {otherPlatforms.map((entry) => renderPlatformCard(entry, false))}
          </div>

          {currentPlatformEntry && (
            <div className="mt-6">
              <h3 className="mb-3 text-xs font-bold text-[#335947] dark:text-[#9EC0AE]">
                {t.downloadsThisPlatformHeading}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2">
                {renderPlatformCard(currentPlatformEntry, true)}
              </div>
            </div>
          )}

          {/* Sync reminder footer bar */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE7E0] bg-white p-4 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
              <p className="text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {t.downloadSyncReminderText}
              </p>
            </div>
            {onOpenSyncSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSyncSettings();
                }}
                className="min-h-[44px] shrink-0 rounded-xl border border-[#115E3B]/30 bg-[#ECF7F1] px-4 text-xs font-semibold text-[#115E3B] hover:bg-[#DCF0E4] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399] dark:hover:bg-[#183729]"
              >
                {t.syncQuickCardOpenBtn}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
