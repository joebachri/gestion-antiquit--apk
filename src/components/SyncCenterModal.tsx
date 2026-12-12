import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Archive,
  Camera,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  ImagePlus,
  Laptop,
  Lock,
  PowerOff,
  QrCode,
  RefreshCw,
  ScanLine,
  Server,
  ShieldCheck,
  Smartphone,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { LanSyncStatus, Language, SyncMergeStats } from '../types';
import { translations } from '../i18n';
import { copyTextWithFallback, downloadZipToDownloads } from '../utils/download';
import { generateQrDataUrl } from '../utils/qr';
import {
  exportFullBackupZipApi,
  getLanSyncStatusApi,
  mergeBackupZipApi,
  updateLanSyncConfigApi,
} from '../utils/api';
import {
  buildCloudPairingQrString,
  formatSyncStatsSummary,
  loadSyncConfig,
  normalizeGithubRepoFields,
  parseSyncPairingQrInput,
  performMultiDeviceSync,
  saveSyncConfig,
  testGithubSyncConnection,
  testServerOrLanSyncConnection,
  type SyncConfig,
} from '../utils/cloudSync';

interface SyncCenterModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  onSyncApplied: () => Promise<void> | void;
  onNotify?: (message: string) => void;
}

type SyncCenterTab = 'cloud' | 'lan' | 'zip';
type CloudProvider = 'github' | 'remote_server';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorCtor {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
}

function decodeCanvasPass(canvas: HTMLCanvasElement): string {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const direct = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  if (direct?.data) return direct.data;

  const buf = new Uint8ClampedArray(imageData.data.length);
  const src = imageData.data;
  let minL = 255;
  let maxL = 0;
  for (let i = 0; i < src.length; i += 4) {
    const lum = (src[i] * 77 + src[i + 1] * 150 + src[i + 2] * 29) >> 8;
    if (lum < minL) minL = lum;
    if (lum > maxL) maxL = lum;
  }
  const span = Math.max(1, maxL - minL);
  const mid = (minL + maxL) >> 1;
  for (let i = 0; i < src.length; i += 4) {
    const lum = (src[i] * 77 + src[i + 1] * 150 + src[i + 2] * 29) >> 8;
    const norm = ((lum - minL) * 255) / span;
    const v = norm > (mid - minL) * (255 / span) ? 255 : 0;
    buf[i] = v;
    buf[i + 1] = v;
    buf[i + 2] = v;
    buf[i + 3] = 255;
  }
  const boosted = jsQR(buf, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return boosted?.data || '';
}

async function decodeQrFromImageElement(img: HTMLImageElement): Promise<string> {
  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (typeof Ctor === 'function') {
    try {
      const detector = new Ctor({ formats: ['qr_code'] });
      const codes = await detector.detect(img);
      const hit = codes.find((c) => c.rawValue)?.rawValue || '';
      if (hit) return hit;
    } catch {
      // fallback to jsQR passes
    }
  }

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return '';

  const crops = [1, 0.7, 0.45];
  const targets = [1400, 900, 600];
  for (const ratio of crops) {
    const sx = Math.round(((1 - ratio) / 2) * natW);
    const sy = Math.round(((1 - ratio) / 2) * natH);
    const sw = Math.max(1, Math.round(natW * ratio));
    const sh = Math.max(1, Math.round(natH * ratio));
    const maxCropSide = Math.max(sw, sh);

    for (const maxTarget of targets) {
      const scale = maxCropSide > maxTarget ? maxTarget / maxCropSide : 1;
      const w = Math.max(1, Math.round(sw * scale));
      const h = Math.max(1, Math.round(sh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      const hit = decodeCanvasPass(canvas);
      if (hit) return hit;
    }
  }
  return '';
}

export function SyncCenterModal({
  isOpen,
  lang,
  onClose,
  onSyncApplied,
  onNotify,
}: SyncCenterModalProps) {
  const t = translations[lang];
  const zipFileInputRef = useRef<HTMLInputElement | null>(null);
  const qrImageInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const [config, setConfig] = useState<SyncConfig>(() => loadSyncConfig());
  const [activeTab, setActiveTab] = useState<SyncCenterTab>('cloud');
  const [cloudProvider, setCloudProvider] = useState<CloudProvider>('github');

  // Draft form fields
  const [deviceLabel, setDeviceLabel] = useState('');
  const [githubOwner, setGithubOwner] = useState('');
  const [githubRepo, setGithubRepo] = useState('');
  const [githubBranch, setGithubBranch] = useState('main');
  const [githubPath, setGithubPath] = useState('gestion-antiquites-sync.enc.json');
  const [githubToken, setGithubToken] = useState('');
  const [showGithubToken, setShowGithubToken] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);

  const [remoteUrl, setRemoteUrl] = useState('');
  const [remoteToken, setRemoteToken] = useState('');

  const [lanServerUrl, setLanServerUrl] = useState('');
  const [lanPairToken, setLanPairToken] = useState('');

  const [autoSync, setAutoSync] = useState(true);
  const [syncIntervalSec, setSyncIntervalSec] = useState(45);

  // LAN host status
  const [lanStatus, setLanStatus] = useState<LanSyncStatus | null>(null);
  const [lanLoading, setLanLoading] = useState(false);
  const [lanSaving, setLanSaving] = useState(false);
  const [lanPortDraft, setLanPortDraft] = useState('3789');
  const [selectedAdapterIdx, setSelectedAdapterIdx] = useState(0);
  const [lanQrDataUrl, setLanQrDataUrl] = useState('');
  const [lanClientViewOverride, setLanClientViewOverride] = useState(false);

  // QR Display & Scanner
  const [qrDisplayOpen, setQrDisplayOpen] = useState(false);
  const [qrDisplayCode, setQrDisplayCode] = useState('');
  const [qrDisplayDataUrl, setQrDisplayDataUrl] = useState('');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [qrPasteInput, setQrPasteInput] = useState('');

  // Status / Feedback
  const [syncingNow, setSyncingNow] = useState(false);
  const [testingCloud, setTestingCloud] = useState(false);
  const [testingLan, setTestingLan] = useState(false);
  const [zipWorking, setZipWorking] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [lastStats, setLastStats] = useState<SyncMergeStats | null>(null);

  const formatSyncError = useCallback(
    (errOrCode: unknown): string => {
      const raw =
        errOrCode instanceof Error
          ? errOrCode.message
          : typeof errOrCode === 'string'
            ? errOrCode
            : '';
      if (raw === 'SYNC_WRONG_PASSPHRASE') return t.syncErrWrongPassphrase;
      if (raw === 'SYNC_PASSPHRASE_TOO_SHORT') return t.syncErrPassphraseShort;
      if (raw === 'SYNC_CRYPTO_HTTPS_REQUIRED') return t.syncErrCryptoHttps;
      if (raw === 'SYNC_GITHUB_UNAUTHORIZED') return t.syncErrGithubAuth;
      if (raw === 'SYNC_GITHUB_REPO_NOT_FOUND') return t.syncErrGithubRepo;
      if (raw === 'SYNC_CONFIG_INCOMPLETE') return t.syncErrGithubConfig;
      if (raw === 'SYNC_INVALID_TOKEN') return t.syncErrServerToken;
      if (raw === 'INVALID_BACKUP_ARCHIVE') return t.backupInvalidError;
      if (raw.startsWith('HTTP_') || raw === 'Failed to fetch' || raw === 'AbortError') {
        return t.syncErrServerUrl;
      }
      return raw ? `${t.syncErrGeneric} (${raw})` : t.syncErrGeneric;
    },
    [t]
  );

  const syncDraftFromConfig = useCallback((cfg: SyncConfig) => {
    setConfig(cfg);
    setDeviceLabel(cfg.deviceLabel);
    setGithubOwner(cfg.githubOwner);
    setGithubRepo(cfg.githubRepo);
    setGithubBranch(cfg.githubBranch || 'main');
    setGithubPath(cfg.githubPath || 'gestion-antiquites-sync.enc.json');
    setGithubToken(cfg.githubToken);
    setPassphrase(cfg.passphrase);
    setRemoteUrl(cfg.remoteUrl);
    setRemoteToken(cfg.remoteToken);
    setLanServerUrl(cfg.lanServerUrl);
    setLanPairToken(cfg.lanPairToken);
    setAutoSync(cfg.autoSync !== false);
    setSyncIntervalSec(cfg.syncIntervalSec || 45);
    if (cfg.mode === 'remote_server') {
      setCloudProvider('remote_server');
      setActiveTab('cloud');
    } else if (cfg.mode === 'lan_pc') {
      setActiveTab('lan');
      setLanClientViewOverride(true);
    } else if (cfg.mode === 'github') {
      setCloudProvider('github');
      setActiveTab('cloud');
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const refreshLanStatus = useCallback(async () => {
    setLanLoading(true);
    try {
      const status = await getLanSyncStatusApi();
      setLanStatus(status);
      if (status.port) {
        setLanPortDraft(String(status.port));
      }
      if (!status.supported) {
        setLanClientViewOverride(true);
      }
    } catch {
      // keep existing status
    } finally {
      setLanLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    const fresh = loadSyncConfig();
    syncDraftFromConfig(fresh);
    setBannerError('');
    setBannerSuccess('');
    setLastStats(null);
    setQrDisplayOpen(false);
    setQrScannerOpen(false);
    setQrPasteInput('');
    void refreshLanStatus();

    const onCfgChanged = () => {
      setConfig(loadSyncConfig());
    };
    window.addEventListener('ga-sync-config-changed', onCfgChanged);
    return () => {
      window.removeEventListener('ga-sync-config-changed', onCfgChanged);
      stopCamera();
    };
  }, [isOpen, refreshLanStatus, stopCamera, syncDraftFromConfig]);

  // Keep LAN host QR code updated
  const selectedPairUrl = useMemo(() => {
    if (!lanStatus || lanStatus.pairUrls.length === 0) return '';
    const idx = Math.min(selectedAdapterIdx, lanStatus.pairUrls.length - 1);
    return lanStatus.pairUrls[Math.max(0, idx)] || '';
  }, [lanStatus, selectedAdapterIdx]);

  useEffect(() => {
    if (!isOpen || !selectedPairUrl || !lanStatus?.running) {
      setLanQrDataUrl('');
      return;
    }
    let cancelled = false;
    void generateQrDataUrl(selectedPairUrl, 220)
      .then((url) => {
        if (!cancelled) setLanQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setLanQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, lanStatus?.running, selectedPairUrl]);

  const applyScannedQrText = useCallback(
    (rawText: string) => {
      const parsed = parseSyncPairingQrInput(rawText);
      if (!parsed) {
        setBannerError(t.syncQrScanInvalidErr);
        return false;
      }
      const next = saveSyncConfig({
        ...parsed,
        deviceLabel: deviceLabel.trim() || config.deviceLabel,
      });
      syncDraftFromConfig(next);
      stopCamera();
      setQrScannerOpen(false);
      setQrPasteInput('');
      setBannerError('');
      setBannerSuccess(t.syncQrScanAppliedToast);
      onNotify?.(t.syncQrScanAppliedToast);
      return true;
    },
    [config.deviceLabel, deviceLabel, onNotify, stopCamera, syncDraftFromConfig, t]
  );

  const startCameraScanner = async () => {
    setBannerError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setBannerError(t.syncErrCryptoHttps);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      const attachAndScan = async () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || !streamRef.current) return;
        if (video.srcObject !== streamRef.current) {
          video.srcObject = streamRef.current;
          try {
            await video.play();
          } catch {
            // ignore autoplay delay
          }
        }
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          const maxSide = 900;
          const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const hit = decodeCanvasPass(canvas);
            if (hit && applyScannedQrText(hit)) {
              return;
            }
          }
        }
        scanTimerRef.current = window.setTimeout(() => {
          void attachAndScan();
        }, 260);
      };
      scanTimerRef.current = window.setTimeout(() => {
        void attachAndScan();
      }, 150);
    } catch {
      stopCamera();
      setBannerError(t.syncErrCryptoHttps);
    }
  };

  const handleQrImagePick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setBannerError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
        img.src = objectUrl;
      });
      const decoded = await decodeQrFromImageElement(img);
      if (!decoded || !applyScannedQrText(decoded)) {
        setBannerError(t.syncQrScanInvalidErr);
      }
    } catch {
      setBannerError(t.syncQrScanInvalidErr);
    } finally {
      URL.revokeObjectURL(objectUrl);
      if (qrImageInputRef.current) qrImageInputRef.current.value = '';
    }
  };

  const handleManualSyncNow = async () => {
    setBannerError('');
    setBannerSuccess('');
    setSyncingNow(true);
    try {
      const saved = saveSyncConfig({
        deviceLabel: deviceLabel.trim() || config.deviceLabel,
      });
      setConfig(saved);
      const res = await performMultiDeviceSync(saved, 'manual');
      setConfig(loadSyncConfig());
      if (!res.ok) {
        setBannerError(formatSyncError(res.error));
        return;
      }
      if (res.stats) setLastStats(res.stats);
      if (res.changedLocally) {
        await onSyncApplied();
      }
      const hasChanges =
        res.stats && (res.stats.added > 0 || res.stats.updated > 0 || res.stats.deleted > 0);
      const msg = hasChanges && res.stats
        ? `${t.syncSuccessToast} (${formatSyncStatsSummary(res.stats)})`
        : t.syncNothingNewToast;
      setBannerSuccess(msg);
      onNotify?.(msg);
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setSyncingNow(false);
    }
  };

  const handleToggleDisplayQr = async () => {
    if (qrDisplayOpen) {
      setQrDisplayOpen(false);
      return;
    }
    setBannerError('');
    let qrPayload = '';
    if (config.mode !== 'off') {
      qrPayload = buildCloudPairingQrString(config);
    } else if (activeTab === 'lan' && lanStatus?.running && selectedPairUrl) {
      qrPayload = selectedPairUrl;
    } else if (activeTab === 'lan' && lanServerUrl.trim()) {
      qrPayload = buildCloudPairingQrString({
        ...config,
        mode: 'lan_pc',
        lanServerUrl,
        lanPairToken,
      });
    } else if (cloudProvider === 'remote_server' && remoteUrl.trim()) {
      qrPayload = buildCloudPairingQrString({
        ...config,
        mode: 'remote_server',
        remoteUrl,
        remoteToken,
      });
    } else if (githubOwner.trim() && githubRepo.trim() && githubToken.trim()) {
      qrPayload = buildCloudPairingQrString({
        ...config,
        mode: 'github',
        githubOwner,
        githubRepo,
        githubBranch,
        githubPath,
        githubToken,
        passphrase,
      });
    } else if (lanStatus?.running && selectedPairUrl) {
      qrPayload = selectedPairUrl;
    }

    if (!qrPayload) {
      setBannerError(t.syncErrGithubConfig);
      return;
    }

    try {
      const dataUrl = await generateQrDataUrl(qrPayload, 280);
      setQrDisplayCode(qrPayload);
      setQrDisplayDataUrl(dataUrl);
      setQrDisplayOpen(true);
      setQrScannerOpen(false);
      stopCamera();
    } catch (err) {
      setBannerError(formatSyncError(err));
    }
  };

  const handleDisableSync = () => {
    const next = saveSyncConfig({ mode: 'off', autoSync: false });
    setConfig(next);
    setAutoSync(false);
    setQrDisplayOpen(false);
    setBannerError('');
    setBannerSuccess(t.syncModeOff);
  };

  const handleTestAndActivateGithub = async () => {
    setBannerError('');
    setBannerSuccess('');
    const norm = normalizeGithubRepoFields(githubOwner, githubRepo);
    setGithubOwner(norm.owner);
    setGithubRepo(norm.repo);

    if (!norm.owner || !norm.repo || !githubToken.trim()) {
      setBannerError(t.syncErrGithubConfig);
      return;
    }
    if (passphrase.trim().length < 6) {
      setBannerError(t.syncErrPassphraseShort);
      return;
    }
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      setBannerError(t.syncErrCryptoHttps);
      return;
    }

    setTestingCloud(true);
    try {
      const candidate: SyncConfig = {
        ...config,
        mode: 'github',
        autoSync,
        syncIntervalSec,
        deviceLabel: deviceLabel.trim() || config.deviceLabel,
        githubOwner: norm.owner,
        githubRepo: norm.repo,
        githubBranch: githubBranch.trim() || 'main',
        githubPath: githubPath.trim() || 'gestion-antiquites-sync.enc.json',
        githubToken: githubToken.trim(),
        passphrase: passphrase.trim(),
      };
      await testGithubSyncConnection(candidate);
      const saved = saveSyncConfig(candidate);
      setConfig(saved);

      const syncRes = await performMultiDeviceSync(saved, 'manual');
      setConfig(loadSyncConfig());
      if (!syncRes.ok) {
        setBannerError(formatSyncError(syncRes.error));
        return;
      }
      if (syncRes.stats) setLastStats(syncRes.stats);
      if (syncRes.changedLocally) {
        await onSyncApplied();
      }
      const msg = syncRes.stats
        ? `${t.syncGithubConnectedMsg} (${formatSyncStatsSummary(syncRes.stats)})`
        : t.syncGithubConnectedMsg;
      setBannerSuccess(msg);
      onNotify?.(msg);
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setTestingCloud(false);
    }
  };

  const handleTestAndActivateRemoteServer = async () => {
    setBannerError('');
    setBannerSuccess('');
    if (!remoteUrl.trim()) {
      setBannerError(t.syncErrServerUrl);
      return;
    }

    setTestingCloud(true);
    try {
      await testServerOrLanSyncConnection(remoteUrl, remoteToken);
      const saved = saveSyncConfig({
        mode: 'remote_server',
        autoSync,
        syncIntervalSec,
        deviceLabel: deviceLabel.trim() || config.deviceLabel,
        remoteUrl: remoteUrl.trim().replace(/\/+$/, ''),
        remoteToken: remoteToken.trim(),
      });
      setConfig(saved);

      const syncRes = await performMultiDeviceSync(saved, 'manual');
      setConfig(loadSyncConfig());
      if (!syncRes.ok) {
        setBannerError(formatSyncError(syncRes.error));
        return;
      }
      if (syncRes.stats) setLastStats(syncRes.stats);
      if (syncRes.changedLocally) {
        await onSyncApplied();
      }
      const msg = syncRes.stats
        ? `${t.syncServerConnectedMsg} (${formatSyncStatsSummary(syncRes.stats)})`
        : t.syncServerConnectedMsg;
      setBannerSuccess(msg);
      onNotify?.(msg);
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setTestingCloud(false);
    }
  };

  const handleSaveCloudDraftOnly = () => {
    const norm = normalizeGithubRepoFields(githubOwner, githubRepo);
    setGithubOwner(norm.owner);
    setGithubRepo(norm.repo);
    const saved = saveSyncConfig({
      autoSync,
      syncIntervalSec,
      deviceLabel: deviceLabel.trim() || config.deviceLabel,
      githubOwner: norm.owner,
      githubRepo: norm.repo,
      githubBranch: githubBranch.trim() || 'main',
      githubPath: githubPath.trim() || 'gestion-antiquites-sync.enc.json',
      githubToken: githubToken.trim(),
      passphrase: passphrase.trim(),
      remoteUrl: remoteUrl.trim().replace(/\/+$/, ''),
      remoteToken: remoteToken.trim(),
    });
    setConfig(saved);
    setBannerSuccess(t.settingsSavedToast);
    onNotify?.(t.settingsSavedToast);
  };

  const handleLanHostUpdate = async (opts: {
    enabled?: boolean;
    port?: number;
    regenerateToken?: boolean;
  }) => {
    setLanSaving(true);
    setBannerError('');
    try {
      const nextEnabled = opts.enabled ?? Boolean(lanStatus?.enabled);
      const parsedPort = Number(opts.port ?? lanPortDraft);
      const nextStatus = await updateLanSyncConfigApi({
        enabled: nextEnabled,
        port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3789,
        regenerateToken: opts.regenerateToken,
      });
      setLanStatus(nextStatus);
      setLanPortDraft(String(nextStatus.port || 3789));
      if (nextStatus.error) {
        setBannerError(nextStatus.error);
      }
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setLanSaving(false);
    }
  };

  const handleTestAndConnectLanClient = async () => {
    setBannerError('');
    setBannerSuccess('');
    if (!lanServerUrl.trim()) {
      setBannerError(t.syncErrServerUrl);
      return;
    }

    setTestingLan(true);
    try {
      await testServerOrLanSyncConnection(lanServerUrl, lanPairToken);
      const saved = saveSyncConfig({
        mode: 'lan_pc',
        autoSync,
        syncIntervalSec,
        deviceLabel: deviceLabel.trim() || config.deviceLabel,
        lanServerUrl: lanServerUrl.trim().replace(/\/+$/, ''),
        lanPairToken: lanPairToken.trim(),
      });
      setConfig(saved);

      const syncRes = await performMultiDeviceSync(saved, 'manual');
      setConfig(loadSyncConfig());
      if (!syncRes.ok) {
        setBannerError(formatSyncError(syncRes.error));
        return;
      }
      if (syncRes.stats) setLastStats(syncRes.stats);
      if (syncRes.changedLocally) {
        await onSyncApplied();
      }
      const msg = syncRes.stats
        ? `${t.syncServerConnectedMsg} (${formatSyncStatsSummary(syncRes.stats)})`
        : t.syncServerConnectedMsg;
      setBannerSuccess(msg);
      onNotify?.(msg);
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setTestingLan(false);
    }
  };

  const handleExportZip = async () => {
    setZipWorking(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const { blob, filename } = await exportFullBackupZipApi({ lang });
      await downloadZipToDownloads(blob, filename);
      setBannerSuccess(t.backupDownloadedToast);
      onNotify?.(t.backupDownloadedToast);
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setZipWorking(false);
    }
  };

  const handleMergeZipFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setZipWorking(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const bytes = await file.arrayBuffer();
      const res = await mergeBackupZipApi(bytes);
      setLastStats(res.stats);
      await onSyncApplied();
      const msg = `${t.syncZipMergeSuccess} (${formatSyncStatsSummary(res.stats)})`;
      setBannerSuccess(msg);
      onNotify?.(msg);
    } catch (err) {
      setBannerError(formatSyncError(err));
    } finally {
      setZipWorking(false);
      if (zipFileInputRef.current) zipFileInputRef.current.value = '';
    }
  };

  if (!isOpen) return null;

  const isActive = config.mode !== 'off';
  const modeLabel =
    config.mode === 'github'
      ? t.syncModeCloudGithub
      : config.mode === 'remote_server'
        ? t.syncModeRemoteHttps
        : config.mode === 'lan_pc'
          ? t.syncModeLanWifi
          : t.syncModeOff;

  const formattedLastSync = (() => {
    if (!config.lastSyncAt) return t.syncNeverSynced;
    const d = new Date(config.lastSyncAt);
    if (Number.isNaN(d.getTime())) return t.syncNeverSynced;
    return d.toLocaleString(
      lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'fr-FR',
      {
        dateStyle: 'short',
        timeStyle: 'short',
      }
    );
  })();

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="pb-safe max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border border-[#DCE7E0] bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6 dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DCE7E0] sm:hidden dark:bg-[#1E3A2D]" />

        {/* Modal Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]">
              <RefreshCw className={`h-5 w-5 ${syncingNow ? 'animate-spin' : ''}`} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold text-[#0B1F16] sm:text-xl dark:text-[#F2F9F5]">
                {t.syncCenterTitle}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {t.syncCenterSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Status Banner */}
        <div className="mb-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold ${
                  isActive
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border border-slate-300 bg-white text-slate-600 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isActive ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                <span>{isActive ? t.syncStatusActive : t.syncStatusInactive}</span>
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-2.5 py-1 text-xs font-semibold text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]">
                {config.mode === 'github' ? (
                  <Cloud className="h-3.5 w-3.5" />
                ) : config.mode === 'lan_pc' ? (
                  <Wifi className="h-3.5 w-3.5" />
                ) : config.mode === 'remote_server' ? (
                  <Server className="h-3.5 w-3.5" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" />
                )}
                <span>{modeLabel}</span>
              </span>
            </div>

            <div className="text-xs text-[#335947] dark:text-[#9EC0AE]">
              <span>{t.syncLastSyncLabel} </span>
              <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                {formattedLastSync}
              </span>
              {(lastStats || config.lastSyncSummary) && (
                <span dir="ltr" className="font-mono-code ms-2 font-semibold text-[#115E3B] dark:text-[#34D399]">
                  ({lastStats ? formatSyncStatsSummary(lastStats) : config.lastSyncSummary})
                </span>
              )}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.syncDeviceLabel}
              </label>
              <input
                type="text"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                onBlur={() => {
                  const clean = deviceLabel.trim();
                  if (clean && clean !== config.deviceLabel) {
                    setConfig(saveSyncConfig({ deviceLabel: clean }));
                  }
                }}
                placeholder="PC Boutique / iPhone / Android"
                className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isActive && (
                <button
                  type="button"
                  disabled={syncingNow}
                  onClick={() => void handleManualSyncNow()}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-3.5 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <RefreshCw className={`h-4 w-4 ${syncingNow ? 'animate-spin' : ''}`} />
                  <span>{syncingNow ? t.syncSyncingNow : t.syncNowButton}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleToggleDisplayQr()}
                className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
              >
                <QrCode className="h-4 w-4" />
                <span>{qrDisplayOpen ? t.syncCloseQrBtn : t.syncShowQrBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextOpen = !qrScannerOpen;
                  setQrScannerOpen(nextOpen);
                  if (nextOpen) {
                    setQrDisplayOpen(false);
                  } else {
                    stopCamera();
                  }
                }}
                className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              >
                <ScanLine className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                <span>{t.syncScanQrBtn}</span>
              </button>

              {isActive && (
                <button
                  type="button"
                  onClick={handleDisableSync}
                  title={t.syncDisableBtn}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-300"
                >
                  <PowerOff className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t.syncDisableBtn}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Feedback Banners */}
        {bannerError && (
          <div className="mb-4 flex items-center gap-2 rounded-2xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{bannerError}</span>
          </div>
        )}
        {bannerSuccess && (
          <div className="mb-4 flex items-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900 dark:border-emerald-700/60 dark:bg-emerald-950/35 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
        )}

        {/* QR Display Drawer */}
        {qrDisplayOpen && qrDisplayDataUrl && (
          <div className="mb-4 rounded-2xl border border-[#115E3B]/30 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/35 dark:bg-[#0B2217]">
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="shrink-0 rounded-2xl border border-[#DCE7E0] bg-white p-2.5 shadow-xs">
                <img
                  src={qrDisplayDataUrl}
                  alt={t.syncQrDisplayTitle}
                  className="h-44 w-44 object-contain"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2 text-center sm:text-start">
                <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.syncQrDisplayTitle}
                </h3>
                <p className="text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                  {t.syncQrDisplayHint}
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start">
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextWithFallback(qrDisplayCode).then((ok) => {
                        if (ok) onNotify?.(t.copySuccessToast);
                      });
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-3.5 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t.syncQrCopyCodeBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrDisplayOpen(false)}
                    className="min-h-[40px] rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#335947] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]"
                  >
                    {t.syncCloseQrBtn}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* QR Scanner Drawer */}
        {qrScannerOpen && (
          <div className="mb-4 space-y-3 rounded-2xl border border-[#115E3B]/35 bg-[#F7FAF8] p-4 dark:border-[#10B981]/35 dark:bg-[#091611]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.syncQrScanTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[#335947] dark:text-[#9EC0AE]">
                  {t.syncQrScanHint}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setQrScannerOpen(false);
                }}
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#335947] hover:bg-white dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  if (cameraActive) stopCamera();
                  else void startCameraScanner();
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-3.5 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <Camera className="h-4 w-4" />
                <span>{cameraActive ? t.syncQrScanStopCamBtn : t.syncQrScanCameraBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => qrImageInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              >
                <ImagePlus className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                <span>{t.syncQrScanImageBtn}</span>
              </button>
              <input
                ref={qrImageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleQrImagePick(e.target.files)}
              />
            </div>

            {cameraActive && (
              <div className="overflow-hidden rounded-2xl border border-[#115E3B]/40 bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="max-h-64 w-full object-cover"
                />
              </div>
            )}
            <canvas ref={canvasRef} className="hidden" />

            <div className="space-y-2 pt-1">
              <label className="block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.syncQrScanPasteLabel}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  dir="ltr"
                  value={qrPasteInput}
                  onChange={(e) => setQrPasteInput(e.target.value)}
                  placeholder={t.syncQrScanPastePlaceholder}
                  className="font-mono-code min-h-[42px] flex-1 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />
                <button
                  type="button"
                  onClick={() => applyScannedQrText(qrPasteInput)}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <Check className="h-4 w-4" />
                  <span>{t.syncQrScanApplyBtn}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 3 Mode Tabs */}
        <div className="mb-5 grid grid-cols-1 gap-1.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-1 sm:grid-cols-3 dark:border-[#1E3A2D] dark:bg-[#091611]">
          {(
            [
              { id: 'cloud', label: t.syncTabCloud, icon: Cloud },
              { id: 'lan', label: t.syncTabLan, icon: Wifi },
              { id: 'zip', label: t.syncTabZip, icon: Archive },
            ] as const
          ).map((tab) => {
            const TabIcon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors ${
                  selected
                    ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'text-[#335947] hover:bg-white dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
                }`}
              >
                <TabIcon className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: CLOUD (GITHUB AES-256 OR HTTPS SERVER) */}
        {activeTab === 'cloud' && (
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-bold text-[#335947] dark:text-[#9EC0AE]">
                {t.syncCloudProviderLabel}
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setCloudProvider('github')}
                  className={`flex flex-col items-start rounded-2xl border p-3.5 text-start transition-colors ${
                    cloudProvider === 'github'
                      ? 'border-[#115E3B] bg-[#ECF7F1]/75 dark:border-[#10B981] dark:bg-[#0D271C]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] hover:bg-white dark:border-[#1E3A2D] dark:bg-[#091611]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    <Lock className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                    <span>{t.syncProviderGithubLabel}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncProviderGithubDesc}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setCloudProvider('remote_server')}
                  className={`flex flex-col items-start rounded-2xl border p-3.5 text-start transition-colors ${
                    cloudProvider === 'remote_server'
                      ? 'border-[#115E3B] bg-[#ECF7F1]/75 dark:border-[#10B981] dark:bg-[#0D271C]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] hover:bg-white dark:border-[#1E3A2D] dark:bg-[#091611]'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    <Server className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                    <span>{t.syncProviderServerLabel}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncProviderServerDesc}
                  </p>
                </button>
              </div>
            </div>

            {cloudProvider === 'github' ? (
              <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="rounded-xl border border-[#115E3B]/20 bg-white p-3 text-[11px] leading-relaxed text-[#335947] dark:border-[#10B981]/25 dark:bg-[#0F2119] dark:text-[#9EC0AE]">
                  <p className="mb-1 flex items-center gap-1.5 font-bold text-[#115E3B] dark:text-[#34D399]">
                    <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{t.syncGithubGuideTitle}</span>
                  </p>
                  <p>{t.syncGithubStep1}</p>
                  <p>{t.syncGithubStep2}</p>
                  <p>{t.syncGithubStep3}</p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.syncGithubOwnerLabel}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={githubOwner}
                      onChange={(e) => setGithubOwner(e.target.value)}
                      onBlur={() => {
                        const norm = normalizeGithubRepoFields(githubOwner, githubRepo);
                        setGithubOwner(norm.owner);
                        setGithubRepo(norm.repo);
                      }}
                      placeholder={t.syncGithubOwnerPlaceholder}
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.syncGithubRepoLabel}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={githubRepo}
                      onChange={(e) => setGithubRepo(e.target.value)}
                      onBlur={() => {
                        const norm = normalizeGithubRepoFields(githubOwner, githubRepo);
                        setGithubOwner(norm.owner);
                        setGithubRepo(norm.repo);
                      }}
                      placeholder={t.syncGithubRepoPlaceholder}
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.syncGithubBranchLabel}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={githubBranch}
                      onChange={(e) => setGithubBranch(e.target.value)}
                      placeholder="main"
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.syncGithubPathLabel}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={githubPath}
                      onChange={(e) => setGithubPath(e.target.value)}
                      placeholder="gestion-antiquites-sync.enc.json"
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncGithubTokenLabel}
                  </label>
                  <div className="relative">
                    <input
                      type={showGithubToken ? 'text' : 'password'}
                      dir="ltr"
                      value={githubToken}
                      onChange={(e) => setGithubToken(e.target.value)}
                      placeholder={t.syncGithubTokenPlaceholder}
                      className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white pe-11 ps-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowGithubToken((v) => !v)}
                      className="absolute inset-y-0 end-0 flex w-10 items-center justify-center text-[#335947] dark:text-[#9EC0AE]"
                    >
                      {showGithubToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncPassphraseLabel}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassphrase ? 'text' : 'password'}
                      dir="ltr"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder={t.syncPassphrasePlaceholder}
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white pe-11 ps-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassphrase((v) => !v)}
                      className="absolute inset-y-0 end-0 flex w-10 items-center justify-center text-[#335947] dark:text-[#9EC0AE]"
                    >
                      {showPassphrase ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncRemoteUrlLabel}
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder={t.syncRemoteUrlPlaceholder}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncRemoteTokenLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={remoteToken}
                    onChange={(e) => setRemoteToken(e.target.value)}
                    placeholder={t.syncRemoteTokenPlaceholder}
                    className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>
              </div>
            )}

            {/* Shared Auto-Sync Schedule Controls */}
            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 sm:grid-cols-[1fr_180px] sm:items-center dark:border-[#1E3A2D] dark:bg-[#091611]">
              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[#115E3B] dark:accent-[#10B981]"
                />
                <span>{t.syncAutoSyncLabel}</span>
              </label>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.syncIntervalLabel}
                </label>
                <input
                  type="number"
                  min={15}
                  max={600}
                  value={syncIntervalSec}
                  onChange={(e) => setSyncIntervalSec(Math.max(15, Math.min(600, Number(e.target.value) || 45)))}
                  className="min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSaveCloudDraftOnly}
                disabled={testingCloud || syncingNow}
                className="min-h-[46px] rounded-xl border border-[#DCE7E0] bg-white px-4 text-xs font-semibold text-[#0B1F16] hover:bg-[#F7FAF8] disabled:opacity-60 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              >
                {t.syncSaveBtn}
              </button>
              <button
                type="button"
                disabled={testingCloud || syncingNow}
                onClick={() =>
                  void (cloudProvider === 'github'
                    ? handleTestAndActivateGithub()
                    : handleTestAndActivateRemoteServer())
                }
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-5 text-sm font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{testingCloud ? t.syncTestingBtn : t.syncTestAndActivateBtn}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: SHOP WI-FI LAN (PC HOST OR CLIENT) */}
        {activeTab === 'lan' && (
          <div className="space-y-4">
            {lanStatus?.supported && !lanClientViewOverride ? (
              <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      <Laptop className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                      <span>{t.syncLanHostTitle}</span>
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                      {t.syncLanHostDesc}
                    </p>
                  </div>
                  <span
                    className={`rounded-xl px-2.5 py-1 text-xs font-bold ${
                      lanStatus.running
                        ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border border-slate-300 bg-white text-slate-600 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]'
                    }`}
                  >
                    {lanStatus.running ? t.syncLanStatusRunning : t.syncLanStatusStopped}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px] sm:items-end">
                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]">
                    <span>{t.syncLanEnableToggle}</span>
                    <input
                      type="checkbox"
                      disabled={lanSaving || lanLoading}
                      checked={lanStatus.enabled}
                      onChange={(e) => void handleLanHostUpdate({ enabled: e.target.checked })}
                      className="h-4 w-4 accent-[#115E3B] dark:accent-[#10B981]"
                    />
                  </label>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.syncLanPortLabel}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={1024}
                        max={65535}
                        value={lanPortDraft}
                        onChange={(e) => setLanPortDraft(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                      />
                      <button
                        type="button"
                        disabled={lanSaving}
                        onClick={() => void handleLanHostUpdate({ port: Number(lanPortDraft) || 3789 })}
                        className="min-h-[42px] shrink-0 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                      >
                        OK
                      </button>
                    </div>
                  </div>
                </div>

                {lanStatus.running && lanStatus.ips.length === 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
                    {t.syncLanNoAdapterHint}
                  </div>
                )}

                {lanStatus.running && lanStatus.ips.length > 0 && (
                  <div className="space-y-3 rounded-2xl border border-[#115E3B]/25 bg-white p-4 dark:border-[#10B981]/30 dark:bg-[#0F2119]">
                    <div className="flex flex-col items-center gap-4 sm:flex-row">
                      {lanQrDataUrl && (
                        <div className="shrink-0 rounded-2xl border border-[#DCE7E0] bg-white p-2">
                          <img
                            src={lanQrDataUrl}
                            alt={t.syncQrDisplayTitle}
                            className="h-44 w-44 object-contain"
                          />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-2.5">
                        {lanStatus.ips.length > 1 && (
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                              {t.syncLanAdapterSelectLabel}
                            </label>
                            <select
                              value={selectedAdapterIdx}
                              onChange={(e) => setSelectedAdapterIdx(Number(e.target.value) || 0)}
                              className="min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                            >
                              {lanStatus.ips.map((ip, idx) => (
                                <option key={ip} value={idx}>
                                  {ip}:{lanStatus.actualPort || lanStatus.port}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.syncLanPairUrlLabel}
                          </label>
                          <input
                            type="text"
                            readOnly
                            dir="ltr"
                            value={selectedPairUrl}
                            className="font-mono-code min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                          />
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void copyTextWithFallback(selectedPairUrl).then((ok) => {
                                if (ok) onNotify?.(t.copySuccessToast);
                              });
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-3.5 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>{t.syncLanCopyLinkBtn}</span>
                          </button>

                          <a
                            href={selectedPairUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3.5 text-xs font-semibold text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                          >
                            <ExternalLink className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                            <span>{t.syncLanOpenLivePcBtn}</span>
                          </a>

                          <button
                            type="button"
                            disabled={lanSaving}
                            onClick={() => void handleLanHostUpdate({ regenerateToken: true })}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>{t.syncLanRegenTokenBtn}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setLanClientViewOverride(true)}
                    className="text-xs font-semibold text-[#115E3B] underline hover:opacity-80 dark:text-[#34D399]"
                  >
                    {t.syncLanToggleClientView}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    <Smartphone className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                    <span>{t.syncLanClientTitle}</span>
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncLanClientDesc}
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncLanTargetUrlLabel}
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={lanServerUrl}
                    onChange={(e) => setLanServerUrl(e.target.value)}
                    placeholder={t.syncLanTargetUrlPlaceholder}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.syncLanTargetTokenLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={lanPairToken}
                    onChange={(e) => setLanPairToken(e.target.value)}
                    placeholder="X-Sync-Token..."
                    className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => setAutoSync(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#115E3B] dark:accent-[#10B981]"
                  />
                  <span>{t.syncAutoSyncLabel}</span>
                </label>

                <button
                  type="button"
                  disabled={testingLan || syncingNow}
                  onClick={() => void handleTestAndConnectLanClient()}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-5 text-sm font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <Wifi className="h-4 w-4" />
                  <span>{testingLan ? t.syncTestingBtn : t.syncLanConnectBtn}</span>
                </button>

                {lanStatus?.supported && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setLanClientViewOverride(false)}
                      className="text-xs font-semibold text-[#115E3B] underline hover:opacity-80 dark:text-[#34D399]"
                    >
                      {t.syncLanToggleHostView}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MANUAL BIDIRECTIONAL ZIP MERGE */}
        {activeTab === 'zip' && (
          <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-5 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                <Archive className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                <span>{t.syncZipTitle}</span>
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {t.syncZipDesc}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={zipWorking}
                onClick={() => void handleExportZip()}
                className="flex min-h-[50px] items-center justify-center gap-2 rounded-xl border border-[#115E3B]/35 bg-white px-4 text-xs font-bold text-[#115E3B] hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-[#10B981]/35 dark:bg-[#0F2119] dark:text-[#34D399]"
              >
                <Download className="h-4 w-4" />
                <span>{t.syncZipExportBtn}</span>
              </button>

              <button
                type="button"
                disabled={zipWorking}
                onClick={() => zipFileInputRef.current?.click()}
                className="flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <Upload className="h-4 w-4" />
                <span>{t.syncZipImportMergeBtn}</span>
              </button>
              <input
                ref={zipFileInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => void handleMergeZipFile(e.target.files)}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
