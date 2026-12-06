import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Settings,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import type { AuthSessionInfo, Language } from '../types';
import { translations } from '../i18n';
import {
  ApiError,
  fetchAdminRecoverChallengeApi,
  lockAdminApi,
  loginAdminApi,
  loginUserApi,
  logoutUserApi,
  recoverAdminPasswordApi,
  switchBranchApi,
} from '../utils/api';
import { copyTextWithFallback } from '../utils/download';
import { AppAntiqueLogo } from './AppLogo';

interface AuthGateModalProps {
  isOpen: boolean;
  mode: 'gate' | 'switcher';
  lang: Language;
  storeName?: string;
  authInfo: AuthSessionInfo;
  onAuthenticated: (nextAuth: AuthSessionInfo) => Promise<void> | void;
  onOpenSettings?: () => void;
  onClose?: () => void;
}

export function AuthGateModal({
  isOpen,
  mode,
  lang,
  storeName,
  authInfo,
  onAuthenticated,
  onOpenSettings,
  onClose,
}: AuthGateModalProps) {
  const t = translations[lang];
  const [loginKind, setLoginKind] = useState<'user' | 'admin'>(
    authInfo.usersSummary.length > 0 ? 'user' : 'admin'
  );
  const [selectedUserId, setSelectedUserId] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [branchId, setBranchId] = useState(
    authInfo.activeBranchId ||
      authInfo.branches.find((b) => b.isDefault)?.id ||
      authInfo.branches[0]?.id ||
      ''
  );
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Forgot admin password recovery flow
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverMethod, setRecoverMethod] = useState<
    'security_question' | 'recovery_key' | 'master_code'
  >(authInfo.adminRecoveryQuestion ? 'security_question' : 'recovery_key');
  const [recoverAnswer, setRecoverAnswer] = useState('');
  const [recoverKey, setRecoverKey] = useState('');
  const [masterChallenge, setMasterChallenge] = useState('');
  const [masterCodeInput, setMasterCodeInput] = useState('');
  const [masterChallengeCopied, setMasterChallengeCopied] = useState(false);
  const [recoverNewPassword, setRecoverNewPassword] = useState('');
  const [recoverConfirmPassword, setRecoverConfirmPassword] = useState('');
  const [issuedRecoveryKey, setIssuedRecoveryKey] = useState('');
  const [pendingAuthAfterRecovery, setPendingAuthAfterRecovery] =
    useState<AuthSessionInfo | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setPassword('');
    setRecoverOpen(false);
    setMasterCodeInput('');
    setMasterChallengeCopied(false);
    setIssuedRecoveryKey('');
    setPendingAuthAfterRecovery(null);
    if (authInfo.usersSummary.length === 0) {
      setLoginKind('admin');
    } else if (!selectedUserId) {
      const firstUser = authInfo.usersSummary[0];
      setSelectedUserId(firstUser.id);
      setBranchId(
        firstUser.defaultBranchId ||
          authInfo.activeBranchId ||
          authInfo.branches.find((b) => b.isDefault)?.id ||
          authInfo.branches[0]?.id ||
          ''
      );
    } else {
      setBranchId(
        authInfo.activeBranchId ||
          authInfo.branches.find((b) => b.isDefault)?.id ||
          authInfo.branches[0]?.id ||
          ''
      );
    }
  }, [isOpen, authInfo.activeBranchId, authInfo.branches, authInfo.usersSummary, selectedUserId]);

  useEffect(() => {
    if (!recoverOpen) return;
    let active = true;
    void fetchAdminRecoverChallengeApi()
      .then((res) => {
        if (active && res.challenge) setMasterChallenge(res.challenge);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [recoverOpen]);

  if (!isOpen) return null;

  const activeBranches = authInfo.branches.filter((b) => b.isActive !== false);

  const handleSelectUser = (uid: string) => {
    setSelectedUserId(uid);
    const found = authInfo.usersSummary.find((u) => u.id === uid);
    if (found?.defaultBranchId) {
      setBranchId(found.defaultBranchId);
    }
    setErrorMsg('');
  };

  const formatAuthError = (err: unknown, fallbackMessage: string): string => {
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

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      if (loginKind === 'user') {
        const res = await loginUserApi({
          userId: usernameInput.trim() ? undefined : selectedUserId || undefined,
          username: usernameInput.trim() || undefined,
          password,
          branchId: branchId || undefined,
        });
        setPassword('');
        await onAuthenticated(res.auth);
        if (mode === 'switcher') onClose?.();
      } else {
        const res = await loginAdminApi(password, branchId || undefined);
        setPassword('');
        await onAuthenticated(res.auth);
        if (mode === 'switcher') onClose?.();
      }
    } catch (err) {
      setErrorMsg(
        formatAuthError(
          err,
          loginKind === 'admin' ? t.adminWrongPasswordError : t.loginErrorInvalid
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (recoverNewPassword.length < 4) {
      setErrorMsg(t.adminPasswordMinError);
      return;
    }
    if (recoverNewPassword !== recoverConfirmPassword) {
      setErrorMsg(t.adminPasswordMismatchError);
      return;
    }
    setSubmitting(true);
    try {
      const res = await recoverAdminPasswordApi({
        method: recoverMethod,
        answer: recoverMethod === 'security_question' ? recoverAnswer : undefined,
        recoveryKey: recoverMethod === 'recovery_key' ? recoverKey : undefined,
        masterCode: recoverMethod === 'master_code' ? masterCodeInput : undefined,
        challenge: recoverMethod === 'master_code' ? masterChallenge : undefined,
        newPassword: recoverNewPassword,
      });
      setIssuedRecoveryKey(res.recoveryKey || '');
      setPendingAuthAfterRecovery(res.auth);
      setRecoverAnswer('');
      setRecoverKey('');
      setMasterCodeInput('');
      setRecoverNewPassword('');
      setRecoverConfirmPassword('');
    } catch (err) {
      setErrorMsg(formatAuthError(err, t.adminRecoverError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishRecovery = async () => {
    if (pendingAuthAfterRecovery) {
      await onAuthenticated(pendingAuthAfterRecovery);
    }
    setIssuedRecoveryKey('');
    setPendingAuthAfterRecovery(null);
    setRecoverOpen(false);
    if (mode === 'switcher') onClose?.();
  };

  const handleSwitchBranch = async (nextBranchId: string) => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await switchBranchApi(nextBranchId);
      setBranchId(nextBranchId);
      await onAuthenticated(res.auth);
      if (mode === 'switcher') onClose?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message === 'FORBIDDEN_PERMISSION'
          ? t.permissionDeniedError
          : 'Erreur'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogoutAndLock = async () => {
    setSubmitting(true);
    setErrorMsg('');
    try {
      let nextAuth = authInfo;
      if (authInfo.adminUnlocked) {
        const lockRes = await lockAdminApi();
        nextAuth = lockRes.auth;
      }
      if (authInfo.authenticated || authInfo.activeUser) {
        const outRes = await logoutUserApi();
        nextAuth = outRes.auth;
      }
      await onAuthenticated(nextAuth);
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  const canSwitchBranch =
    !authInfo.multiUserActive ||
    authInfo.adminUnlocked ||
    Boolean(authInfo.activeUser?.isAdmin) ||
    Boolean(authInfo.activeUser?.permissions?.canSwitchBranch);

  const isGate = mode === 'gate';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#06140E]/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={isGate ? undefined : onClose}
    >
      <div
        className="pb-safe max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-[#DCE7E0] bg-white p-6 shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {!isGate && (
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#DCE7E0] sm:hidden dark:bg-[#1E3A2D]" />
        )}

        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <AppAntiqueLogo size="md" />
            <div className="min-w-0">
              <h2 className="truncate font-display text-lg font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {isGate ? t.loginTitle : t.switchUserTitle}
              </h2>
              {storeName && (
                <p className="truncate text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                  {storeName}
                </p>
              )}
            </div>
          </div>
          {!isGate && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Active session summary & Branch switcher when in switcher mode */}
        {!isGate && (
          <div className="mb-4 space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.operatorLabel}
                </p>
                <p className="truncate text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {authInfo.activeUser
                    ? `${authInfo.activeUser.fullName} (${
                        authInfo.activeUser.gender === 'female'
                          ? t.userGenderFemale
                          : t.userGenderMale
                      })`
                    : authInfo.adminUnlocked
                    ? t.loginAdminMode
                    : t.noUserAssignedLabel}
                </p>
              </div>
              {authInfo.activeBranchName && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#115E3B]/25 bg-[#ECF7F1] px-2.5 py-1 text-xs font-semibold text-[#115E3B] dark:border-[#34D399]/30 dark:bg-[#132B20] dark:text-[#34D399]">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>{authInfo.activeBranchName}</span>
                </span>
              )}
            </div>

            {activeBranches.length > 0 && canSwitchBranch && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.activeBranchLabel}
                </label>
                <select
                  value={authInfo.activeBranchId || ''}
                  disabled={submitting}
                  onChange={(e) => void handleSwitchBranch(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-sm font-semibold text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                >
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {onOpenSettings &&
                (!authInfo.activeUser ||
                  authInfo.activeUser.isAdmin ||
                  authInfo.adminUnlocked ||
                  authInfo.activeUser.permissions?.visibleSections?.settings) && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose?.();
                      onOpenSettings();
                    }}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    <span>{t.settingsButtonLabel}</span>
                  </button>
                )}

              {(authInfo.authenticated || authInfo.adminUnlocked) && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleLogoutAndLock()}
                  className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t.logoutButton}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {isGate && (
          <p className="mb-4 text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
            {t.loginSubtitle}
          </p>
        )}

        {errorMsg && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {issuedRecoveryKey ? (
          <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/60 dark:bg-amber-950/30">
            <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
              {t.adminRecoveryKeyBannerTitle}
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              {t.adminRecoveryKeyBannerHint}
            </p>
            <p
              dir="ltr"
              className="font-mono-code select-all rounded-xl border border-amber-300 bg-white px-3 py-2.5 text-center text-base font-bold tracking-wider text-[#0B1F16] dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-[#F2F9F5]"
            >
              {issuedRecoveryKey}
            </p>
            <button
              type="button"
              onClick={() => void handleFinishRecovery()}
              className="min-h-[44px] w-full rounded-xl bg-[#115E3B] text-sm font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              {t.loginSubmitButton}
            </button>
          </div>
        ) : recoverOpen ? (
          <form onSubmit={handleRecoverSubmit} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                <KeyRound className="h-4 w-4" />
                <span>{t.adminRecoverTitle}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setRecoverOpen(false);
                  setErrorMsg('');
                }}
                className="text-xs font-semibold text-[#335947] underline dark:text-[#9EC0AE]"
              >
                {t.cancel}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {authInfo.adminRecoveryQuestion && (
                <button
                  type="button"
                  onClick={() => setRecoverMethod('security_question')}
                  className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-semibold ${
                    recoverMethod === 'security_question'
                      ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
                  }`}
                >
                  {t.adminRecoverMethodQuestion}
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecoverMethod('recovery_key')}
                className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-semibold ${
                  recoverMethod === 'recovery_key'
                    ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
                }`}
              >
                {t.adminRecoverMethodKey}
              </button>
              <button
                type="button"
                onClick={() => setRecoverMethod('master_code')}
                className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-semibold ${
                  recoverMethod === 'master_code'
                    ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
                }`}
              >
                {t.adminRecoverMethodMaster}
              </button>
            </div>

            {recoverMethod === 'security_question' ? (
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
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                />
              </div>
            ) : recoverMethod === 'master_code' ? (
              <div className="space-y-2.5">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800/50 dark:bg-amber-950/20">
                  <p className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                    {t.adminMasterChallengeLabel}
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span
                      dir="ltr"
                      className="font-mono-code flex-1 select-all rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-center text-xs font-bold tracking-wider text-[#0B1F16] dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                    >
                      {masterChallenge || '...'}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!masterChallenge) return;
                        const ok = await copyTextWithFallback(masterChallenge);
                        if (ok) {
                          setMasterChallengeCopied(true);
                          setTimeout(() => setMasterChallengeCopied(false), 2000);
                        }
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/70 dark:border-amber-700/60 dark:bg-[#0F2119] dark:text-amber-200"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{masterChallengeCopied ? 'OK' : 'Copier'}</span>
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                    {t.adminMasterChallengeHint}
                  </p>
                </div>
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
                    className="font-mono-code min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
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
                  value={recoverKey}
                  onChange={(e) => setRecoverKey(e.target.value)}
                  placeholder="GA-XXXX-XXXX-XXXX"
                  className="font-mono-code min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm uppercase text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.adminNewPasswordLabel}
              </label>
              <input
                type="password"
                required
                value={recoverNewPassword}
                onChange={(e) => setRecoverNewPassword(e.target.value)}
                placeholder={t.adminPasswordPlaceholder}
                className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.adminPasswordConfirmLabel}
              </label>
              <input
                type="password"
                required
                value={recoverConfirmPassword}
                onChange={(e) => setRecoverConfirmPassword(e.target.value)}
                placeholder={t.adminPasswordPlaceholder}
                className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] w-full rounded-xl bg-[#115E3B] text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              {t.adminRecoverSubmitButton}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-3.5">
            {!isGate && (
              <p className="text-xs font-bold text-[#335947] dark:text-[#9EC0AE]">
                {t.switchUserButton}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              {authInfo.usersSummary.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setLoginKind('user');
                    setErrorMsg('');
                  }}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                    loginKind === 'user'
                      ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>{t.loginUserMode}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setLoginKind('admin');
                  setErrorMsg('');
                }}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                  authInfo.usersSummary.length === 0 ? 'col-span-2' : ''
                } ${
                  loginKind === 'admin'
                    ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>{t.loginAdminMode}</span>
              </button>
            </div>

            {loginKind === 'user' && authInfo.usersSummary.length > 0 && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.loginSelectUserLabel}
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#335947] dark:text-[#9EC0AE]" />
                    <select
                      value={selectedUserId}
                      onChange={(e) => handleSelectUser(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] pl-9 pr-3 text-sm font-semibold text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                    >
                      {authInfo.usersSummary.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.username})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <input
                    type="text"
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder={t.loginUsernamePlaceholder}
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                  />
                </div>
              </>
            )}

            {activeBranches.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.loginBranchSelectLabel}
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm font-semibold text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                >
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.loginPasswordLabel}
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#335947] dark:text-[#9EC0AE]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.adminPasswordPlaceholder}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] pl-9 pr-11 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {loginKind === 'admin' && authInfo.adminConfigured && (
              <div className="text-right">
                <button
                  type="button"
                  onClick={() => {
                    setRecoverOpen(true);
                    setErrorMsg('');
                  }}
                  className="text-xs font-semibold text-[#115E3B] underline hover:text-[#0D4A2E] dark:text-[#34D399]"
                >
                  {t.adminForgotPasswordLink}
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[46px] w-full rounded-xl bg-[#115E3B] text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              {t.loginSubmitButton}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
