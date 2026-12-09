import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Building2,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  FolderOpen,
  KeyRound,
  Languages,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Shield,
  Smartphone,
  Store,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import type {
  AuthSessionInfo,
  Language,
  LicenseStatusInfo,
  MetaAuthStatus,
  PrinterMode,
  PrinterPaperFormat,
  SavedPrinterProfile,
  ShopSettings,
  Warehouse,
} from '../types';
import { formatNumber, translations } from '../i18n';
import { compressImageBlob } from '../utils/image';
import { convertFromMad, SUPPORTED_CURRENCIES } from '../utils/currency';
import { normalizeBackupTime } from '../utils/backup';
import {
  clearSavedBackupDirectory,
  copyTextWithFallback,
  getCapacitorBackupFolder,
  getSavedBackupDirectoryInfo,
  pickBackupDirectory,
  setCapacitorBackupFolder,
  supportsDirectoryPicker,
} from '../utils/download';
import { generateRandomSyncCredentials, performCloudSync } from '../utils/sync';
import {
  ApiError,
  fetchAdminRecoverChallengeApi,
  lockAdminApi,
  recoverAdminPasswordApi,
  setupAdminPasswordApi,
  unlockAdminApi,
} from '../utils/api';
import { AdminManagementPanel } from './AdminManagementPanel';
import {
  BarcodeScannerSettingsCard,
  type ScannerDraftValues,
} from './BarcodeScannerSettingsCard';
import { CameraModal } from './CameraModal';
import { LicenseVendorCard } from './LicenseVendorCard';
import { MasterRecoveryVendorCard } from './MasterRecoveryVendorCard';
import { MetaAccountCard } from './MetaAccountCard';
import { PrinterSettingsCard } from './PrinterSettingsCard';

interface LogoModalProps {
  isOpen: boolean;
  lang: Language;
  isDark?: boolean;
  customLogo: string;
  storeName?: string;
  currency: string;
  facebookHandle?: string;
  instagramHandle?: string;
  whatsappPhone?: string;
  companyAddress?: string;
  companyMobile?: string;
  companyPhone?: string;
  companyWebsite?: string;
  companyRc?: string;
  companyIce?: string;
  companyIf?: string;
  companyCnss?: string;
  printerMode?: PrinterMode;
  printerPaper?: PrinterPaperFormat;
  printerName?: string;
  printerLinked?: boolean;
  savedPrinters?: SavedPrinterProfile[];
  activePrinterId?: string;
  publicAppUrl?: string;
  autoBackupEnabled?: boolean;
  autoBackupTime?: string;
  lastAutoBackupAt?: string;
  scannerEnabled?: boolean;
  scannerMode?: ShopSettings['scannerMode'];
  scannerDeviceName?: string;
  scannerSuffixKey?: ShopSettings['scannerSuffixKey'];
  scannerAzertyFix?: boolean;
  scannerInterKeyMs?: number;
  scannerMinLength?: number;
  scannerPrefixStrip?: string;
  scannerSuffixStrip?: string;
  scannerSoundBeep?: boolean;
  scannerContinuousScan?: boolean;
  scannerSerialBaudRate?: number;
  syncEnabled?: boolean;
  syncServerUrl?: string;
  syncWorkspaceId?: string;
  syncWorkspaceSecret?: string;
  syncDeviceName?: string;
  lastSyncAt?: string;
  autoSyncEnabled?: boolean;
  metaStatus: MetaAuthStatus;
  authInfo?: AuthSessionInfo;
  warehouses?: Warehouse[];
  licenseStatus?: LicenseStatusInfo | null;
  onRefreshAuth?: () => Promise<void>;
  onRefreshMetaStatus: () => Promise<void>;
  onSyncCompleted?: () => Promise<void> | void;
  onNotify?: (message: string) => void;
  onOpenGuide?: () => void;
  onOpenLicenseModal?: () => void;
  onOpenVendorStudio?: () => void;
  onOpenDownloadsModal?: () => void;
  initialTab?: 'general' | 'branches' | 'users' | 'security' | 'sync';
  onToggleLanguage?: () => void;
  onToggleTheme?: () => void;
  exportingBackupZip?: boolean;
  restoringBackupZip?: boolean;
  onDownloadBackupZip?: () => Promise<void> | void;
  onRestoreBackupZip?: (file: File) => Promise<void>;
  onClose: () => void;
  onSave: (settings: ShopSettings) => Promise<void>;
}

const CURRENCIES = SUPPORTED_CURRENCIES;

export function LogoModal({
  isOpen,
  lang,
  isDark = false,
  customLogo,
  storeName = '',
  currency,
  facebookHandle = '',
  instagramHandle = '',
  whatsappPhone = '',
  companyAddress = '',
  companyMobile = '',
  companyPhone = '',
  companyWebsite = '',
  companyRc = '',
  companyIce = '',
  companyIf = '',
  companyCnss = '',
  printerMode = 'pdf_system',
  printerPaper = 'a4',
  printerName = '',
  printerLinked = false,
  savedPrinters = [],
  activePrinterId = '',
  publicAppUrl = '',
  autoBackupEnabled = true,
  autoBackupTime = '23:00',
  lastAutoBackupAt = '',
  scannerEnabled = true,
  scannerMode = 'hybrid',
  scannerDeviceName = '',
  scannerSuffixKey = 'enter',
  scannerAzertyFix = false,
  scannerInterKeyMs = 80,
  scannerMinLength = 3,
  scannerPrefixStrip = '',
  scannerSuffixStrip = '',
  scannerSoundBeep = true,
  scannerContinuousScan = true,
  scannerSerialBaudRate = 9600,
  syncEnabled = false,
  syncServerUrl = '',
  syncWorkspaceId = '',
  syncWorkspaceSecret = '',
  syncDeviceName = '',
  lastSyncAt = '',
  autoSyncEnabled = true,
  metaStatus,
  authInfo,
  warehouses = [],
  licenseStatus,
  onRefreshAuth,
  onRefreshMetaStatus,
  onSyncCompleted,
  onNotify,
  onOpenGuide,
  onOpenLicenseModal,
  onOpenVendorStudio,
  onOpenDownloadsModal,
  initialTab = 'general',
  onToggleLanguage,
  onToggleTheme,
  exportingBackupZip = false,
  restoringBackupZip = false,
  onDownloadBackupZip,
  onRestoreBackupZip,
  onClose,
  onSave,
}: LogoModalProps) {
  const t = translations[lang];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'general' | 'branches' | 'users' | 'security' | 'sync'>(initialTab);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [unlockSubmitting, setUnlockSubmitting] = useState(false);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverMethod, setRecoverMethod] = useState<'security_question' | 'recovery_key' | 'master_code'>(
    'security_question'
  );
  const [recoverAnswer, setRecoverAnswer] = useState('');
  const [recoverKeyInput, setRecoverKeyInput] = useState('');
  const [masterChallenge, setMasterChallenge] = useState('');
  const [masterCodeInput, setMasterCodeInput] = useState('');
  const [recoverNewPassword, setRecoverNewPassword] = useState('');
  const [recoverConfirmPassword, setRecoverConfirmPassword] = useState('');
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupQuestion, setSetupQuestion] = useState('');
  const [setupAnswer, setSetupAnswer] = useState('');
  const [issuedRecoveryKey, setIssuedRecoveryKey] = useState('');

  const [draftLogo, setDraftLogo] = useState(customLogo);
  const [draftStoreName, setDraftStoreName] = useState(storeName);
  const [draftCurrency, setDraftCurrency] = useState(currency);
  const [draftFacebookHandle, setDraftFacebookHandle] = useState(facebookHandle);
  const [draftInstagramHandle, setDraftInstagramHandle] = useState(instagramHandle);
  const [draftWhatsappPhone, setDraftWhatsappPhone] = useState(whatsappPhone);
  const [draftCompanyAddress, setDraftCompanyAddress] = useState(companyAddress);
  const [draftCompanyMobile, setDraftCompanyMobile] = useState(companyMobile);
  const [draftCompanyPhone, setDraftCompanyPhone] = useState(companyPhone);
  const [draftCompanyWebsite, setDraftCompanyWebsite] = useState(companyWebsite);
  const [draftCompanyRc, setDraftCompanyRc] = useState(companyRc);
  const [draftCompanyIce, setDraftCompanyIce] = useState(companyIce);
  const [draftCompanyIf, setDraftCompanyIf] = useState(companyIf);
  const [draftCompanyCnss, setDraftCompanyCnss] = useState(companyCnss);
  const [draftPrinterMode, setDraftPrinterMode] = useState<PrinterMode>(printerMode);
  const [draftPrinterPaper, setDraftPrinterPaper] = useState<PrinterPaperFormat>(printerPaper);
  const [draftPrinterName, setDraftPrinterName] = useState(printerName);
  const [draftPrinterLinked, setDraftPrinterLinked] = useState(printerLinked);
  const [draftPublicAppUrl, setDraftPublicAppUrl] = useState(publicAppUrl);
  const [draftAutoBackupEnabled, setDraftAutoBackupEnabled] = useState(autoBackupEnabled);
  const [draftAutoBackupTime, setDraftAutoBackupTime] = useState(
    normalizeBackupTime(autoBackupTime)
  );
  const [draftScanner, setDraftScanner] = useState<ScannerDraftValues>({
    scannerEnabled,
    scannerMode: scannerMode || 'hybrid',
    scannerDeviceName,
    scannerSuffixKey: scannerSuffixKey || 'enter',
    scannerAzertyFix,
    scannerInterKeyMs,
    scannerMinLength,
    scannerPrefixStrip,
    scannerSuffixStrip,
    scannerSoundBeep,
    scannerContinuousScan,
    scannerSerialBaudRate,
  });
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [restoreError, setRestoreError] = useState('');
  const [backupFolderInfo, setBackupFolderInfo] = useState<{ name: string; nativePath?: string } | null>(null);
  const [capacitorFolderInput, setCapacitorFolderInput] = useState(() => getCapacitorBackupFolder());
  const [draftSyncEnabled, setDraftSyncEnabled] = useState(syncEnabled);
  const [draftAutoSyncEnabled, setDraftAutoSyncEnabled] = useState(autoSyncEnabled);
  const [draftSyncServerUrl, setDraftSyncServerUrl] = useState(syncServerUrl);
  const [draftSyncWorkspaceId, setDraftSyncWorkspaceId] = useState(syncWorkspaceId);
  const [draftSyncWorkspaceSecret, setDraftSyncWorkspaceSecret] = useState(syncWorkspaceSecret);
  const [draftSyncDeviceName, setDraftSyncDeviceName] = useState(syncDeviceName);
  const [draftLastSyncAt, setDraftLastSyncAt] = useState(lastSyncAt);
  const [syncingNow, setSyncingNow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || 'general');
      setUnlockPassword('');
      setUnlockError('');
      setRecoverOpen(false);
      setRecoverMethod(authInfo?.adminRecoveryQuestion ? 'security_question' : 'recovery_key');
      setRecoverAnswer('');
      setRecoverKeyInput('');
      setMasterChallenge('');
      setMasterCodeInput('');
      setRecoverNewPassword('');
      setRecoverConfirmPassword('');
      setSetupOpen(false);
      setSetupPassword('');
      setSetupConfirm('');
      setSetupQuestion('');
      setSetupAnswer('');
      setIssuedRecoveryKey('');
      setDraftLogo(customLogo);
      setDraftStoreName(storeName);
      setDraftCurrency(currency);
      setDraftFacebookHandle(facebookHandle);
      setDraftInstagramHandle(instagramHandle);
      setDraftWhatsappPhone(whatsappPhone);
      setDraftCompanyAddress(companyAddress);
      setDraftCompanyMobile(companyMobile);
      setDraftCompanyPhone(companyPhone);
      setDraftCompanyWebsite(companyWebsite);
      setDraftCompanyRc(companyRc);
      setDraftCompanyIce(companyIce);
      setDraftCompanyIf(companyIf);
      setDraftCompanyCnss(companyCnss);
      setDraftPrinterMode(printerMode);
      setDraftPrinterPaper(printerPaper);
      setDraftPrinterName(printerName);
      setDraftPrinterLinked(printerLinked);
      setDraftPublicAppUrl(publicAppUrl);
      setDraftAutoBackupEnabled(autoBackupEnabled !== false);
      setDraftAutoBackupTime(normalizeBackupTime(autoBackupTime));
      setDraftScanner({
        scannerEnabled: scannerEnabled !== false,
        scannerMode: scannerMode || 'hybrid',
        scannerDeviceName,
        scannerSuffixKey: scannerSuffixKey || 'enter',
        scannerAzertyFix: Boolean(scannerAzertyFix),
        scannerInterKeyMs,
        scannerMinLength,
        scannerPrefixStrip,
        scannerSuffixStrip,
        scannerSoundBeep: scannerSoundBeep !== false,
        scannerContinuousScan: scannerContinuousScan !== false,
        scannerSerialBaudRate,
      });
      setPendingRestoreFile(null);
      setRestoreError('');
      setDraftSyncEnabled(Boolean(syncEnabled));
      setDraftAutoSyncEnabled(autoSyncEnabled !== false);
      setDraftSyncServerUrl(syncServerUrl || '');
      setDraftSyncWorkspaceId(syncWorkspaceId || '');
      setDraftSyncWorkspaceSecret(syncWorkspaceSecret || '');
      setDraftSyncDeviceName(syncDeviceName || '');
      setDraftLastSyncAt(lastSyncAt || '');
      setCapacitorFolderInput(getCapacitorBackupFolder());
      void getSavedBackupDirectoryInfo().then((info) => setBackupFolderInfo(info));
    }
  }, [
    isOpen,
    initialTab,
    customLogo,
    storeName,
    currency,
    facebookHandle,
    instagramHandle,
    whatsappPhone,
    companyAddress,
    companyMobile,
    companyPhone,
    companyWebsite,
    companyRc,
    companyIce,
    companyIf,
    companyCnss,
    printerMode,
    printerPaper,
    printerName,
    printerLinked,
    publicAppUrl,
    autoBackupEnabled,
    autoBackupTime,
    scannerEnabled,
    scannerMode,
    scannerDeviceName,
    scannerSuffixKey,
    scannerAzertyFix,
    scannerInterKeyMs,
    scannerMinLength,
    scannerPrefixStrip,
    scannerSuffixStrip,
    scannerSoundBeep,
    scannerContinuousScan,
    scannerSerialBaudRate,
    syncEnabled,
    autoSyncEnabled,
    syncServerUrl,
    syncWorkspaceId,
    syncWorkspaceSecret,
    syncDeviceName,
    lastSyncAt,
  ]);

  useEffect(() => {
    if (!recoverOpen || recoverMethod !== 'master_code' || masterChallenge) return;
    void fetchAdminRecoverChallengeApi()
      .then((res) => setMasterChallenge(res.challenge || ''))
      .catch(() => setMasterChallenge(''));
  }, [recoverOpen, recoverMethod, masterChallenge]);

  if (!isOpen) return null;

  const handleFileChange = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageBlob(file, 512, 0.88);
      setDraftLogo(compressed);
    } catch {
      // ignore invalid image
    }
  };

  const buildSettingsPayload = (overrides?: Partial<ShopSettings>): ShopSettings => ({
    customLogo: draftLogo,
    storeName: draftStoreName.trim(),
    currency: draftCurrency,
    facebookHandle: draftFacebookHandle.trim(),
    instagramHandle: draftInstagramHandle.trim(),
    whatsappPhone: draftWhatsappPhone.trim(),
    companyAddress: draftCompanyAddress.trim(),
    companyMobile: draftCompanyMobile.trim(),
    companyPhone: draftCompanyPhone.trim(),
    companyWebsite: draftCompanyWebsite.trim(),
    companyRc: draftCompanyRc.trim(),
    companyIce: draftCompanyIce.trim(),
    companyIf: draftCompanyIf.trim(),
    companyCnss: draftCompanyCnss.trim(),
    printerMode: draftPrinterMode,
    printerPaper: draftPrinterPaper,
    printerName: draftPrinterName.trim(),
    printerLinked: draftPrinterLinked,
    savedPrinters,
    activePrinterId,
    publicAppUrl: draftPublicAppUrl.trim().replace(/\/+$/, ''),
    autoBackupEnabled: draftAutoBackupEnabled,
    autoBackupTime: normalizeBackupTime(draftAutoBackupTime),
    lastAutoBackupAt,
    scannerEnabled: draftScanner.scannerEnabled,
    scannerMode: draftScanner.scannerMode,
    scannerDeviceName: draftScanner.scannerDeviceName.trim(),
    scannerSuffixKey: draftScanner.scannerSuffixKey,
    scannerAzertyFix: draftScanner.scannerAzertyFix,
    scannerInterKeyMs: draftScanner.scannerInterKeyMs,
    scannerMinLength: draftScanner.scannerMinLength,
    scannerPrefixStrip: draftScanner.scannerPrefixStrip,
    scannerSuffixStrip: draftScanner.scannerSuffixStrip,
    scannerSoundBeep: draftScanner.scannerSoundBeep,
    scannerContinuousScan: draftScanner.scannerContinuousScan,
    scannerSerialBaudRate: draftScanner.scannerSerialBaudRate,
    syncEnabled: draftSyncEnabled,
    syncServerUrl: draftSyncServerUrl.trim().replace(/\/+$/, ''),
    syncWorkspaceId: draftSyncWorkspaceId.trim(),
    syncWorkspaceSecret: draftSyncWorkspaceSecret.trim(),
    syncDeviceName: draftSyncDeviceName.trim(),
    autoSyncEnabled: draftAutoSyncEnabled,
    lastSyncAt: draftLastSyncAt,
    ...overrides,
  });

  const handleConfirm = async () => {
    setSaving(true);
    try {
      const cleanIg = draftInstagramHandle.trim();
      const normalizedIg =
        cleanIg && !cleanIg.startsWith('@') && !cleanIg.includes(' ') ? `@${cleanIg}` : cleanIg;
      const cleanFb = draftFacebookHandle.trim();
      const handlesChanged =
        normalizedIg !== (instagramHandle || '').trim() || cleanFb !== (facebookHandle || '').trim();

      await onSave(
        buildSettingsPayload({
          facebookHandle: cleanFb,
          instagramHandle: normalizedIg,
        })
      );

      if (handlesChanged && (normalizedIg || cleanFb)) {
        const linkedSummary = [normalizedIg, cleanFb].filter(Boolean).join(' · ');
        onNotify?.(`${t.socialLinkedToast} ${linkedSummary}`);
      } else {
        onNotify?.(t.settingsSavedToast);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingRestoreFile || !onRestoreBackupZip || restoringBackupZip) return;
    setRestoreError('');
    try {
      await onRestoreBackupZip(pendingRestoreFile);
      setPendingRestoreFile(null);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setRestoreError(
        msg === 'INVALID_BACKUP_ARCHIVE' ? t.backupInvalidError : t.backupRestoreError
      );
    }
  };

  const formattedLastAutoBackup = (() => {
    if (!lastAutoBackupAt) return t.backupNeverRun;
    const d = new Date(lastAutoBackupAt);
    if (Number.isNaN(d.getTime())) return t.backupNeverRun;
    return d.toLocaleString(lang === 'ar' ? 'ar-MA' : 'fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  })();

  const isLocked = Boolean(authInfo?.adminConfigured && !authInfo?.adminUnlocked);
  const isWideTab = !isLocked && activeTab !== 'general';

  const formatSecurityAuthError = (err: unknown, fallbackMessage: string): string => {
    const code = err instanceof Error ? err.message : '';
    if (code === 'RATE_LIMITED_LOCKOUT') {
      const seconds = err instanceof ApiError && err.retryAfterSeconds ? err.retryAfterSeconds : 60;
      const mins = Math.max(1, Math.ceil(seconds / 60));
      return `${t.securityLockoutError} ${mins} min`;
    }
    if (code === 'RATE_LIMITED') return t.securityRateLimitError;
    if (code === 'WEAK_PASSWORD') return t.securityWeakPasswordError;
    if (code === 'PASSWORD_TOO_SHORT') return t.adminPasswordMinError;
    return fallbackMessage;
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    setUnlockSubmitting(true);
    try {
      await unlockAdminApi(unlockPassword);
      setUnlockPassword('');
      await onRefreshAuth?.();
    } catch (err) {
      setUnlockError(formatSecurityAuthError(err, t.adminWrongPasswordError));
    } finally {
      setUnlockSubmitting(false);
    }
  };

  const handleRecoverAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    if (recoverNewPassword.length < 4) {
      setUnlockError(t.adminPasswordMinError);
      return;
    }
    if (recoverNewPassword !== recoverConfirmPassword) {
      setUnlockError(t.adminPasswordMismatchError);
      return;
    }
    setUnlockSubmitting(true);
    try {
      const res = await recoverAdminPasswordApi({
        method: recoverMethod,
        answer: recoverMethod === 'security_question' ? recoverAnswer : undefined,
        recoveryKey: recoverMethod === 'recovery_key' ? recoverKeyInput : undefined,
        challenge: recoverMethod === 'master_code' ? masterChallenge : undefined,
        masterCode: recoverMethod === 'master_code' ? masterCodeInput : undefined,
        newPassword: recoverNewPassword,
      });
      setIssuedRecoveryKey(res.recoveryKey || '');
      setRecoverOpen(false);
      setRecoverAnswer('');
      setRecoverKeyInput('');
      setMasterChallenge('');
      setMasterCodeInput('');
      setRecoverNewPassword('');
      setRecoverConfirmPassword('');
      await onRefreshAuth?.();
      onNotify?.(t.adminSecurityUpdatedToast);
    } catch (err) {
      setUnlockError(formatSecurityAuthError(err, t.adminRecoverError));
    } finally {
      setUnlockSubmitting(false);
    }
  };

  const handleInitialAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    if (setupPassword.length < 4) {
      setUnlockError(t.adminPasswordMinError);
      return;
    }
    if (setupPassword !== setupConfirm) {
      setUnlockError(t.adminPasswordMismatchError);
      return;
    }
    if (!setupQuestion.trim() || !setupAnswer.trim()) {
      setUnlockError(t.adminRecoveryAnswerLabel);
      return;
    }
    setUnlockSubmitting(true);
    try {
      const res = await setupAdminPasswordApi({
        password: setupPassword,
        recoveryQuestion: setupQuestion.trim(),
        recoveryAnswer: setupAnswer.trim(),
      });
      setIssuedRecoveryKey(res.recoveryKey || '');
      setSetupOpen(false);
      setSetupPassword('');
      setSetupConfirm('');
      setSetupQuestion('');
      setSetupAnswer('');
      await onRefreshAuth?.();
      onNotify?.(t.adminSecurityUpdatedToast);
    } catch (err) {
      setUnlockError(
        formatSecurityAuthError(err, err instanceof Error ? err.message : 'Erreur')
      );
    } finally {
      setUnlockSubmitting(false);
    }
  };

  const handleLockAdmin = async () => {
    try {
      await lockAdminApi();
      await onRefreshAuth?.();
      setActiveTab('general');
    } catch {
      // ignore
    }
  };

  return (
    <>
      <div
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        onClick={onClose}
      >
        <div
          className={`pb-safe max-h-[92dvh] w-full ${
            isWideTab ? 'max-w-2xl' : 'max-w-md'
          } overflow-y-auto rounded-t-3xl border border-[#DCE7E0] bg-white p-6 shadow-xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DCE7E0] sm:hidden dark:bg-[#1E3A2D]" />

          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {t.logoModalTitle}
            </h2>
            <div className="flex items-center gap-1.5">
              {authInfo?.adminConfigured && authInfo?.adminUnlocked && (
                <button
                  type="button"
                  onClick={() => void handleLockAdmin()}
                  title={t.adminLockButton}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#34D399]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{t.adminLockButton}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={t.close}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {issuedRecoveryKey && (
            <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/60 dark:bg-amber-950/30">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {t.adminRecoveryKeyBannerTitle}
              </p>
              <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                {t.adminRecoveryKeyBannerHint}
              </p>
              <p
                dir="ltr"
                className="font-mono-code mt-2 select-all rounded-xl border border-amber-300 bg-white px-3 py-2 text-center text-sm font-bold tracking-wider text-[#0B1F16] dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-[#F2F9F5]"
              >
                {issuedRecoveryKey}
              </p>
            </div>
          )}

          {isLocked ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="mb-3 flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.adminLockTitle}
                    </h3>
                    <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">{t.adminLockHint}</p>
                  </div>
                </div>

                {unlockError && (
                  <div className="mb-3 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{unlockError}</span>
                  </div>
                )}

                {recoverOpen ? (
                  <form onSubmit={handleRecoverAdmin} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                        <KeyRound className="h-4 w-4" />
                        <span>{t.adminRecoverTitle}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setRecoverOpen(false);
                          setUnlockError('');
                        }}
                        className="text-xs font-semibold text-[#335947] underline dark:text-[#9EC0AE]"
                      >
                        {t.cancel}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      {authInfo?.adminRecoveryQuestion && (
                        <button
                          type="button"
                          onClick={() => setRecoverMethod('security_question')}
                          className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold ${
                            recoverMethod === 'security_question'
                              ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                              : 'border-[#DCE7E0] bg-white text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]'
                          }`}
                        >
                          {t.adminRecoverMethodQuestion}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setRecoverMethod('recovery_key')}
                        className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold ${
                          recoverMethod === 'recovery_key'
                            ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                            : 'border-[#DCE7E0] bg-white text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]'
                        }`}
                      >
                        {t.adminRecoverMethodKey}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecoverMethod('master_code')}
                        className={`min-h-[40px] rounded-xl border px-2 text-xs font-semibold ${
                          recoverMethod === 'master_code'
                            ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                            : 'border-[#DCE7E0] bg-white text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]'
                        }`}
                      >
                        {t.adminRecoverMethodMaster}
                      </button>
                    </div>

                    {recoverMethod === 'security_question' && authInfo?.adminRecoveryQuestion ? (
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
                          className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                        />
                      </div>
                    ) : recoverMethod === 'master_code' ? (
                      <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/75 p-3 dark:border-amber-700/60 dark:bg-amber-950/25">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                            {t.adminMasterChallengeLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (masterChallenge) {
                                void copyTextWithFallback(masterChallenge).then((ok) => {
                                  if (ok) onNotify?.(t.copySuccessToast);
                                });
                              }
                            }}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 text-[11px] font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-amber-200"
                          >
                            <Copy className="h-3 w-3" />
                            <span>{masterChallenge || '...'}</span>
                          </button>
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                          {t.adminMasterChallengeHint}
                        </p>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.adminMasterCodeInputLabel}
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            required
                            value={masterCodeInput}
                            onChange={(e) => setMasterCodeInput(e.target.value)}
                            placeholder={t.adminMasterCodePlaceholder}
                            className="font-mono-code min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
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
                          value={recoverKeyInput}
                          onChange={(e) => setRecoverKeyInput(e.target.value)}
                          placeholder="GA-XXXX-XXXX-XXXX"
                          className="font-mono-code min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                        />
                      </div>
                    )}

                    <input
                      type="password"
                      required
                      value={recoverNewPassword}
                      onChange={(e) => setRecoverNewPassword(e.target.value)}
                      placeholder={t.adminNewPasswordLabel}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <input
                      type="password"
                      required
                      value={recoverConfirmPassword}
                      onChange={(e) => setRecoverConfirmPassword(e.target.value)}
                      placeholder={t.adminPasswordConfirmLabel}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <button
                      type="submit"
                      disabled={unlockSubmitting}
                      className="min-h-[46px] w-full rounded-xl bg-[#115E3B] text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      {t.adminRecoverSubmitButton}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleUnlockSubmit} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.adminPasswordLabel}
                      </label>
                      <input
                        type="password"
                        required
                        autoFocus
                        value={unlockPassword}
                        onChange={(e) => setUnlockPassword(e.target.value)}
                        placeholder={t.adminPasswordPlaceholder}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRecoverOpen(true);
                          setUnlockError('');
                        }}
                        className="text-xs font-semibold text-[#115E3B] underline dark:text-[#34D399]"
                      >
                        {t.adminForgotPasswordLink}
                      </button>
                      <button
                        type="submit"
                        disabled={unlockSubmitting}
                        className="min-h-[44px] rounded-xl bg-[#115E3B] px-5 text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                      >
                        {t.adminUnlockButton}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Settings Category Tabs — always visible */}
              <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-1 sm:grid-cols-5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                {(
                  [
                    { id: 'general', label: t.settingsTabGeneral, icon: Store },
                    { id: 'branches', label: t.settingsTabBranches, icon: Building2 },
                    { id: 'users', label: t.settingsTabUsers, icon: Users },
                    { id: 'security', label: t.settingsTabSecurity, icon: Shield },
                    { id: 'sync', label: t.settingsTabSync, icon: RefreshCw },
                  ] as const
                ).map((tab) => {
                  const TabIcon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                          : 'text-[#335947] hover:bg-white dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
                      }`}
                    >
                      <TabIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* First-time Admin Password Setup Card if not yet configured */}
              {(!authInfo || !authInfo.adminConfigured) && (activeTab === 'security' || activeTab === 'branches' || activeTab === 'users' || setupOpen) && (
                <div className="mb-5 rounded-2xl border border-[#115E3B]/35 bg-[#ECF7F1]/65 p-4 dark:border-[#10B981]/35 dark:bg-[#0C2118]">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    <Shield className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                    <span>{t.adminSetupTitle}</span>
                  </h3>
                  <p className="mt-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                    {t.adminSetupBannerHint}
                  </p>
                  {unlockError && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-2.5 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>{unlockError}</span>
                    </div>
                  )}
                  <form onSubmit={handleInitialAdminSetup} className="mt-3 space-y-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="password"
                        required
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder={t.adminPasswordLabel}
                        className="min-h-[42px] rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                      />
                      <input
                        type="password"
                        required
                        value={setupConfirm}
                        onChange={(e) => setSetupConfirm(e.target.value)}
                        placeholder={t.adminPasswordConfirmLabel}
                        className="min-h-[42px] rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      value={setupQuestion}
                      onChange={(e) => setSetupQuestion(e.target.value)}
                      placeholder={t.adminRecoveryQuestionPlaceholder}
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <input
                      type="text"
                      required
                      value={setupAnswer}
                      onChange={(e) => setSetupAnswer(e.target.value)}
                      placeholder={t.adminRecoveryAnswerPlaceholder}
                      className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    />
                    <button
                      type="submit"
                      disabled={unlockSubmitting}
                      className="min-h-[44px] w-full rounded-xl bg-[#115E3B] text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      {t.adminSetupSaveButton}
                    </button>
                  </form>
                </div>
              )}

              {activeTab === 'security' && (!authInfo || !authInfo.adminConfigured) && (
                <div className="mb-5 space-y-4">
                  <MasterRecoveryVendorCard lang={lang} onNotify={onNotify} />
                  <LicenseVendorCard
                    lang={lang}
                    licenseStatus={licenseStatus}
                    onOpenLicenseModal={onOpenLicenseModal}
                    onOpenVendorStudio={onOpenVendorStudio}
                  />
                </div>
              )}

              {(activeTab === 'branches' || activeTab === 'users' || activeTab === 'security') &&
              authInfo &&
              authInfo.adminConfigured ? (
                <AdminManagementPanel
                  lang={lang}
                  activeTab={activeTab}
                  authInfo={authInfo}
                  warehouses={warehouses}
                  licenseStatus={licenseStatus}
                  onRefreshAuth={onRefreshAuth || (async () => {})}
                  onNotify={onNotify}
                  onShowRecoveryKey={(k) => setIssuedRecoveryKey(k)}
                  onOpenLicenseModal={onOpenLicenseModal}
                  onOpenVendorStudio={onOpenVendorStudio}
                />
              ) : activeTab === 'sync' ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <h3 className="flex items-center gap-2 text-sm font-bold text-[#115E3B] dark:text-[#34D399]">
                          <RefreshCw className="h-4 w-4 shrink-0" />
                          <span>{t.syncSectionTitle}</span>
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                          {t.syncSectionSubtitle}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]">
                        <span>{t.syncEnableToggle}</span>
                        <input
                          type="checkbox"
                          checked={draftSyncEnabled}
                          onChange={(e) => setDraftSyncEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#115E3B] dark:accent-[#10B981]"
                        />
                      </label>

                      <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]">
                        <span>{t.syncAutoToggle}</span>
                        <input
                          type="checkbox"
                          checked={draftAutoSyncEnabled}
                          disabled={!draftSyncEnabled}
                          onChange={(e) => setDraftAutoSyncEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#115E3B] dark:accent-[#10B981]"
                        />
                      </label>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                          {t.syncServerUrlLabel}
                        </label>
                        <input
                          type="url"
                          dir="ltr"
                          value={draftSyncServerUrl}
                          onChange={(e) => setDraftSyncServerUrl(e.target.value)}
                          placeholder={t.syncServerUrlPlaceholder}
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.syncWorkspaceIdLabel}
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            value={draftSyncWorkspaceId}
                            onChange={(e) => setDraftSyncWorkspaceId(e.target.value)}
                            placeholder="GA-XXXXXX-XXXX"
                            className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.syncWorkspaceSecretLabel}
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            value={draftSyncWorkspaceSecret}
                            onChange={(e) => setDraftSyncWorkspaceSecret(e.target.value)}
                            placeholder="SEC-..."
                            className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const creds = generateRandomSyncCredentials();
                            setDraftSyncWorkspaceId(creds.workspaceId);
                            setDraftSyncWorkspaceSecret(creds.workspaceSecret);
                            if (!draftSyncServerUrl.trim() && typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
                              setDraftSyncServerUrl(window.location.origin);
                            }
                          }}
                          className="min-h-[38px] rounded-xl border border-[#115E3B]/30 bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#10B981]/35 dark:bg-[#0F2119] dark:text-[#34D399]"
                        >
                          {t.syncGenerateWorkspaceBtn}
                        </button>
                        {draftSyncWorkspaceId && draftSyncWorkspaceSecret && (
                          <button
                            type="button"
                            onClick={() => {
                              const bundle = `URL: ${draftSyncServerUrl}\nID: ${draftSyncWorkspaceId}\nSecret: ${draftSyncWorkspaceSecret}`;
                              void copyTextWithFallback(bundle).then((ok) => {
                                if (ok) onNotify?.(t.copySuccessToast);
                              });
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>{t.copyButtonLabel}</span>
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                          {t.syncDeviceNameLabel}
                        </label>
                        <input
                          type="text"
                          value={draftSyncDeviceName}
                          onChange={(e) => setDraftSyncDeviceName(e.target.value)}
                          placeholder="PC Bureau / Android / iPhone"
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                        />
                      </div>

                      <p className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                        {t.syncLastSyncLabel}{' '}
                        <span className="font-semibold">
                          {draftLastSyncAt
                            ? new Date(draftLastSyncAt).toLocaleString(lang === 'ar' ? 'ar-MA' : 'fr-FR', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : t.backupNeverRun}
                        </span>
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={async () => {
                            setSaving(true);
                            try {
                              await onSave(buildSettingsPayload());
                              onNotify?.(t.settingsSavedToast);
                            } finally {
                              setSaving(false);
                            }
                          }}
                          disabled={saving || syncingNow}
                          className="min-h-[44px] flex-1 rounded-xl border border-[#DCE7E0] bg-white px-4 text-xs font-semibold text-[#0B1F16] hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                        >
                          {t.saveSettings}
                        </button>
                        <button
                          type="button"
                          disabled={syncingNow || saving}
                          onClick={async () => {
                            setSyncingNow(true);
                            try {
                              const payload = buildSettingsPayload({ syncEnabled: true });
                              setDraftSyncEnabled(true);
                              await onSave(payload);
                              const result = await performCloudSync(payload, 'manual');
                              if (result.ok) {
                                if (result.updatedAt) setDraftLastSyncAt(result.updatedAt);
                                if (result.settings) await onSave(result.settings);
                                await onSyncCompleted?.();
                                onNotify?.(t.syncSuccessToast);
                              } else {
                                onNotify?.(`${t.syncErrorToast} (${result.error || ''})`);
                              }
                            } finally {
                              setSyncingNow(false);
                            }
                          }}
                          className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                        >
                          <RefreshCw className={`h-4 w-4 ${syncingNow ? 'animate-spin' : ''}`} />
                          <span>{syncingNow ? t.syncSyncingLabel : t.syncNowButton}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : activeTab === 'general' ? (
                <>
                  {(!authInfo || !authInfo.adminConfigured) && !setupOpen && (
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#115E3B]/25 bg-[#ECF7F1]/65 p-3.5 dark:border-[#10B981]/30 dark:bg-[#0C2118]">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.adminSetupBannerTitle}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.adminSetupBannerHint}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveTab('security')}
                          className="min-h-[40px] shrink-0 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-200"
                        >
                          {t.masterQuickCardOpenBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSetupOpen(true)}
                          className="min-h-[40px] shrink-0 rounded-xl bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                        >
                          {t.adminSetupStartButton}
                        </button>
                      </div>
                    </div>
                  )}

                  {(onOpenGuide || onToggleLanguage || onToggleTheme) && (
            <div className="mb-5 grid grid-cols-3 gap-2.5">
              {onOpenGuide && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenGuide();
                  }}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#0F766E]/20 bg-[#F0FDFA] px-2.5 py-3 text-center transition-colors hover:bg-[#CCFBF1]/70 dark:border-[#2DD4BF]/25 dark:bg-[#0F2724] dark:hover:bg-[#143631]"
                >
                  <BookOpen className="h-5 w-5 text-[#115E59] dark:text-[#5EEAD4]" />
                  <span className="text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.guideButtonLabel}
                  </span>
                </button>
              )}

              {onToggleLanguage && (
                <button
                  type="button"
                  onClick={onToggleLanguage}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 py-3 text-center transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:hover:bg-[#162E23]"
                >
                  <Languages className="h-5 w-5 text-[#115E3B] dark:text-[#34D399]" />
                  <span className="text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.launcherLanguageLabel}
                  </span>
                  <span className="text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {t.launcherLanguageValue}
                  </span>
                </button>
              )}

              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 py-3 text-center transition-colors hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:hover:bg-[#162E23]"
                >
                  {isDark ? (
                    <Sun className="h-5 w-5 text-[#F59E0B] dark:text-[#FBBF24]" />
                  ) : (
                    <Moon className="h-5 w-5 text-[#115E3B]" />
                  )}
                  <span className="text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.launcherThemeLabel}
                  </span>
                  <span className="text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {isDark ? t.launcherThemeDark : t.launcherThemeLight}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* 24h Automatic ZIP Backup & Manual Download / Restore (replaces Excel actions in Settings) */}
          {(onDownloadBackupZip || onRestoreBackupZip) && (
            <div className="mb-5 space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
              <div>
                <h3 className="flex items-center gap-2 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                  <Archive className="h-4 w-4 shrink-0" />
                  <span>{t.backupSectionTitle}</span>
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                  {t.backupSectionHint}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {onDownloadBackupZip && (
                  <button
                    type="button"
                    onClick={() => void onDownloadBackupZip()}
                    disabled={exportingBackupZip || restoringBackupZip}
                    className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl bg-[#115E3B] px-3 py-2.5 text-center text-white transition-colors hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C] dark:hover:bg-[#34D399]"
                  >
                    <Download className="h-5 w-5 shrink-0" />
                    <span className="text-xs font-semibold leading-tight">
                      {exportingBackupZip ? t.backupDownloadingLabel : t.downloadFileButton}
                    </span>
                    <span className="text-[10px] opacity-85">{t.backupFileFormatSubLabel}</span>
                  </button>
                )}

                {onRestoreBackupZip && (
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreError('');
                      backupFileInputRef.current?.click();
                    }}
                    disabled={restoringBackupZip || exportingBackupZip}
                    className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#115E3B]/30 bg-white px-3 py-2.5 text-center text-[#0B1F16] transition-colors hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-[#34D399]/35 dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:hover:bg-[#162E23]"
                  >
                    <Upload className="h-5 w-5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                    <span className="text-xs font-semibold leading-tight">
                      {restoringBackupZip ? t.backupRestoringLabel : t.importFileButton}
                    </span>
                    <span className="text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.backupFileFormatSubLabel}
                    </span>
                  </button>
                )}
              </div>

              <input
                ref={backupFileInputRef}
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (!chosen) return;
                  setRestoreError('');
                  setPendingRestoreFile(chosen);
                }}
              />

              {restoreError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{restoreError}</span>
                </div>
              )}

              {pendingRestoreFile && (
                <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700/60 dark:bg-amber-950/30">
                  <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0">
                      <p className="font-bold">{t.backupImportConfirmTitle}</p>
                      <p className="mt-0.5 truncate font-mono text-[11px]">{pendingRestoreFile.name}</p>
                      <p className="mt-1 text-[11px] leading-relaxed">{t.backupImportConfirmText}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingRestoreFile(null)}
                      disabled={restoringBackupZip}
                      className="min-h-[40px] flex-1 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100/60 dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-amber-200"
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleConfirmRestoreBackup()}
                      disabled={restoringBackupZip}
                      className="min-h-[40px] flex-1 rounded-lg bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      {restoringBackupZip ? t.backupRestoringLabel : t.backupImportConfirmAction}
                    </button>
                  </div>
                </div>
              )}

              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs font-semibold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]">
                <span>{t.backupAutoEnabledLabel}</span>
                <input
                  type="checkbox"
                  checked={draftAutoBackupEnabled}
                  onChange={(e) => {
                    const nextEnabled = e.target.checked;
                    setDraftAutoBackupEnabled(nextEnabled);
                    void onSave(buildSettingsPayload({ autoBackupEnabled: nextEnabled }));
                  }}
                  className="h-4 w-4 accent-[#115E3B] dark:accent-[#10B981]"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.backupAutoTimeLabel}</span>
                </label>
                <input
                  type="time"
                  dir="ltr"
                  value={draftAutoBackupTime}
                  disabled={!draftAutoBackupEnabled}
                  onChange={(e) => {
                    const nextTime = normalizeBackupTime(e.target.value || '23:00');
                    setDraftAutoBackupTime(nextTime);
                    void onSave(buildSettingsPayload({ autoBackupTime: nextTime }));
                  }}
                  className="tabular-nums min-h-[44px] rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm font-semibold text-[#0B1F16] focus:border-[#115E3B] focus:outline-none disabled:opacity-50 dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
                />
              </div>

              <p className="tabular-nums text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                {t.backupLastAutoLabel} {formattedLastAutoBackup}
              </p>

              {/* Backup Destination Folder Choice (#13) */}
              <div className="space-y-2 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    <FolderOpen className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                    <span>{t.backupFolderLabel}</span>
                  </span>
                  {backupFolderInfo && (
                    <button
                      type="button"
                      onClick={() => {
                        void clearSavedBackupDirectory().then(async () => {
                          setCapacitorFolderInput(getCapacitorBackupFolder());
                          setBackupFolderInfo(await getSavedBackupDirectoryInfo());
                        });
                      }}
                      className="text-[11px] font-semibold text-[#335947] underline dark:text-[#9EC0AE]"
                    >
                      {t.backupFolderResetBtn}
                    </button>
                  )}
                </div>

                {Capacitor.isNativePlatform() ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={capacitorFolderInput}
                      onChange={(e) => setCapacitorFolderInput(e.target.value)}
                      placeholder="GestionAntiquites"
                      className="min-h-[38px] flex-1 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const savedFolder = setCapacitorBackupFolder(capacitorFolderInput);
                        setCapacitorFolderInput(savedFolder);
                        setBackupFolderInfo({ name: `Documents/${savedFolder}`, nativePath: savedFolder });
                        onNotify?.(`${t.backupFolderSavedToast} Documents/${savedFolder}`);
                      }}
                      className="min-h-[38px] rounded-lg bg-[#115E3B] px-3 text-xs font-semibold text-white dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      {t.save}
                    </button>
                  </div>
                ) : supportsDirectoryPicker() ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                      {backupFolderInfo?.name || t.backupFolderDefaultHint}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void pickBackupDirectory()
                          .then((picked) => {
                            if (picked) {
                              setBackupFolderInfo(picked);
                              onNotify?.(`${t.backupFolderSavedToast} ${picked.name}`);
                            }
                          })
                          .catch(() => {
                            // user cancelled picker
                          });
                      }}
                      className="min-h-[36px] shrink-0 rounded-lg border border-[#115E3B]/35 bg-[#ECF7F1] px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#DCF0E4] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]"
                    >
                      {t.backupFolderChooseBtn}
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-[#6B8A79] dark:text-[#9EC0AE]">
                    {t.backupFolderUnsupportedHint}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Licence & Essai 7 jours + Outil Vendeur (#17) */}
          <div className="mb-5">
            <LicenseVendorCard
              lang={lang}
              licenseStatus={licenseStatus}
              onOpenLicenseModal={onOpenLicenseModal}
              onOpenVendorStudio={onOpenVendorStudio}
            />
          </div>

          {/* Quick-access card for Internet Multi-Device Sync (#4) inside Boutique & Logo tab */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#115E3B]/25 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/30 dark:bg-[#0C2118]">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <RefreshCw className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.syncSectionTitle}
                </span>
                <span
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${
                    draftSyncEnabled
                      ? 'border-[#115E3B]/30 bg-[#115E3B]/10 text-[#115E3B] dark:border-[#10B981]/40 dark:bg-[#10B981]/15 dark:text-[#34D399]'
                      : 'border-[#DCE7E0] bg-white text-[#335947] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]'
                  }`}
                >
                  {draftSyncEnabled ? t.syncQuickCardBadgeActive : t.syncQuickCardBadgeInactive}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {t.syncSectionSubtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('sync')}
              className="min-h-[40px] shrink-0 rounded-xl bg-[#115E3B] px-3.5 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              {t.syncQuickCardOpenBtn}
            </button>
          </div>

          {/* Quick-access card for Cross-Platform App Downloads (Android / iPhone / PC / Mac) */}
          {onOpenDownloadsModal && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE7E0] bg-white p-4 dark:border-[#1E3A2D] dark:bg-[#0B1C14]">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Smartphone className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                  <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.downloadQuickCardTitle}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                  {t.downloadQuickCardSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDownloadsModal();
                }}
                className="min-h-[40px] shrink-0 rounded-xl border border-[#115E3B]/35 bg-[#ECF7F1] px-3.5 text-xs font-semibold text-[#115E3B] hover:bg-[#DCF0E4] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]"
              >
                {t.downloadQuickCardOpenBtn}
              </button>
            </div>
          )}

          <div className="mb-5 flex flex-col items-center rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-5 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="mb-4 flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border border-[#DCE7E0] bg-white p-2 dark:border-[#1E3A2D] dark:bg-[#102119]">
              {draftLogo ? (
                <img
                  src={draftLogo}
                  alt={draftStoreName.trim() || t.yourStoreFallback}
                  className="h-full w-full rounded-xl object-cover"
                />
              ) : (
                <Store className="h-10 w-10 text-[#115E3B]/60 dark:text-[#34D399]/60" />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <Upload className="h-4 w-4" />
                <span>{t.logoUploadButton}</span>
              </button>

              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE7E0] bg-white px-4 py-2 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#34D399]"
              >
                <Camera className="h-4 w-4" />
                <span>{t.logoCameraButton}</span>
              </button>

              {draftLogo && (
                <button
                  type="button"
                  onClick={() => setDraftLogo('')}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] px-3 py-2 text-xs font-medium text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t.logoResetButton}</span>
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleFileChange(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* Optional Store Name */}
          <div className="mb-5">
            <label className="mb-1.5 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.storeNameLabel}
            </label>
            <input
              type="text"
              value={draftStoreName}
              onChange={(e) => setDraftStoreName(e.target.value)}
              placeholder={t.storeNamePlaceholder}
              maxLength={80}
              className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3.5 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
            />
          </div>

          {/* Currency Selection */}
          <div className="mb-5">
            <label className="mb-2 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.currencyLabel}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setDraftCurrency(code)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                    draftCurrency === code
                      ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] hover:border-[#115E3B]/40 dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
            {draftCurrency !== 'MAD' && draftCurrency !== 'DH' && (
              <p className="tabular-nums mt-2 text-xs font-medium text-[#115E3B] dark:text-[#34D399]">
                {formatNumber(100, lang)} MAD = {formatNumber(convertFromMad(100, draftCurrency), lang)}{' '}
                {draftCurrency}
              </p>
            )}
          </div>

          {/* Optional Shop WhatsApp Phone (for QR Client View) */}
          <div className="mb-5">
            <label className="mb-1.5 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.whatsappShopLabel}
            </label>
            <input
              type="tel"
              value={draftWhatsappPhone}
              onChange={(e) => setDraftWhatsappPhone(e.target.value)}
              placeholder={t.whatsappShopPlaceholder}
              maxLength={40}
              className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3.5 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
            />
            <p className="mt-1 text-[11px] text-[#335947] dark:text-[#9EC0AE]">
              {t.whatsappShopHint}
            </p>
          </div>

          {/* Public QR Base URL */}
          <div className="mb-5">
            <label className="mb-1.5 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
              {t.publicAppUrlLabel}
            </label>
            <input
              type="url"
              dir="ltr"
              value={draftPublicAppUrl}
              onChange={(e) => setDraftPublicAppUrl(e.target.value)}
              placeholder={t.publicAppUrlPlaceholder}
              maxLength={240}
              className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3.5 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
            />
            <p className="mt-1 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
              {t.publicAppUrlHint}
            </p>
          </div>

          {/* Company Coordinates & Legal Identifiers (Bottom of BL) */}
          <div className="mb-5 space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div>
              <h3 className="text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                {t.companyInfoSectionTitle}
              </h3>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                {t.companyInfoSectionHint}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.companyAddressLabel}
              </label>
              <input
                type="text"
                value={draftCompanyAddress}
                onChange={(e) => setDraftCompanyAddress(e.target.value)}
                placeholder={t.companyAddressPlaceholder}
                maxLength={240}
                className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.companyMobileLabel}
                </label>
                <input
                  type="tel"
                  value={draftCompanyMobile}
                  onChange={(e) => setDraftCompanyMobile(e.target.value)}
                  placeholder={t.companyMobilePlaceholder}
                  maxLength={40}
                  className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.companyPhoneLabel}
                </label>
                <input
                  type="tel"
                  value={draftCompanyPhone}
                  onChange={(e) => setDraftCompanyPhone(e.target.value)}
                  placeholder={t.companyPhonePlaceholder}
                  maxLength={40}
                  className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.companyWebsiteLabel}
              </label>
              <input
                type="url"
                dir="ltr"
                value={draftCompanyWebsite}
                onChange={(e) => setDraftCompanyWebsite(e.target.value)}
                placeholder={t.companyWebsitePlaceholder}
                maxLength={240}
                className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.companyRcLabel}
                </label>
                <input
                  type="text"
                  value={draftCompanyRc}
                  onChange={(e) => setDraftCompanyRc(e.target.value)}
                  maxLength={60}
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.companyIceLabel}
                </label>
                <input
                  type="text"
                  value={draftCompanyIce}
                  onChange={(e) => setDraftCompanyIce(e.target.value)}
                  maxLength={60}
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.companyIfLabel}
                </label>
                <input
                  type="text"
                  value={draftCompanyIf}
                  onChange={(e) => setDraftCompanyIf(e.target.value)}
                  maxLength={60}
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.companyCnssLabel}
                </label>
                <input
                  type="text"
                  value={draftCompanyCnss}
                  onChange={(e) => setDraftCompanyCnss(e.target.value)}
                  maxLength={60}
                  className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:focus:border-[#10B981]"
                />
              </div>
            </div>
          </div>

          {/* Printer & Label Configuration */}
          <div className="mb-5">
            <PrinterSettingsCard
              lang={lang}
              printerMode={draftPrinterMode}
              printerPaper={draftPrinterPaper}
              printerName={draftPrinterName}
              printerLinked={draftPrinterLinked}
              onSavePrinter={async (next) => {
                setDraftPrinterMode(next.printerMode);
                setDraftPrinterPaper(next.printerPaper);
                setDraftPrinterName(next.printerName);
                setDraftPrinterLinked(next.printerLinked);
                await onSave(
                  buildSettingsPayload({
                    printerMode: next.printerMode,
                    printerPaper: next.printerPaper,
                    printerName: next.printerName,
                    printerLinked: next.printerLinked,
                  })
                );
              }}
              onNotify={onNotify}
            />
          </div>

          {/* 2D Imager & Barcode Reader Configuration */}
          <div className="mb-5">
            <BarcodeScannerSettingsCard
              lang={lang}
              value={draftScanner}
              onChange={setDraftScanner}
              onSaveScanner={async (next) => {
                setDraftScanner(next);
                await onSave(buildSettingsPayload({ ...next }));
              }}
              onNotify={onNotify}
            />
          </div>

          {/* Social Accounts Link */}
          <div className="mb-6">
            <MetaAccountCard
              lang={lang}
              metaStatus={metaStatus}
              onRefreshMetaStatus={onRefreshMetaStatus}
              facebookHandle={draftFacebookHandle}
              instagramHandle={draftInstagramHandle}
              savedFacebookHandle={facebookHandle}
              savedInstagramHandle={instagramHandle}
              onChangeHandles={(next) => {
                setDraftFacebookHandle(next.facebookHandle);
                setDraftInstagramHandle(next.instagramHandle);
              }}
              onSaveHandles={async (next) => {
                await onSave(
                  buildSettingsPayload({
                    facebookHandle: next.facebookHandle,
                    instagramHandle: next.instagramHandle,
                  })
                );
              }}
              onNotify={onNotify}
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] flex-1 rounded-xl border border-[#DCE7E0] text-sm font-semibold text-[#335947] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={saving}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#115E3B] text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              <Check className="h-4 w-4" />
              <span>{saving ? t.saving : t.saveSettings}</span>
            </button>
          </div>
                </>
              ) : null}
            </>
          )}
        </div>
      </div>

      <CameraModal
        isOpen={cameraOpen}
        lang={lang}
        singleShot
        onClose={() => setCameraOpen(false)}
        onConfirmPhotos={(photos) => {
          if (photos[0]) setDraftLogo(photos[0]);
        }}
      />
    </>
  );
}
