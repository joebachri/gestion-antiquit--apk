import { useEffect, useState } from 'react';
import { Copy, KeyRound, ShieldCheck } from 'lucide-react';
import type { Language } from '../types';
import { translations } from '../i18n';
import { fetchAdminRecoverChallengeApi } from '../utils/api';
import { copyTextWithFallback } from '../utils/download';
import { computeMasterResponseForChallenge } from '../utils/masterRecovery';

interface MasterRecoveryVendorCardProps {
  lang: Language;
  onNotify?: (message: string) => void;
}

export function MasterRecoveryVendorCard({ lang, onNotify }: MasterRecoveryVendorCardProps) {
  const t = translations[lang];
  const [deviceChallenge, setDeviceChallenge] = useState('');
  const [clientChallengeInput, setClientChallengeInput] = useState('');
  const [customVendorKey, setCustomVendorKey] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchAdminRecoverChallengeApi()
      .then((res) => {
        if (!active) return;
        const chal = res.challenge || '';
        setDeviceChallenge(chal);
        setClientChallengeInput((prev) => prev || chal);
      })
      .catch(() => {
        // ignore offline error
      });
    return () => {
      active = false;
    };
  }, []);

  const handleGenerate = async () => {
    const cleanChallenge = clientChallengeInput.trim();
    if (!cleanChallenge) return;
    setGenerating(true);
    try {
      const code = await computeMasterResponseForChallenge(
        cleanChallenge,
        customVendorKey.trim()
      );
      setGeneratedCode(code);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-amber-300/80 bg-amber-50/65 p-4 dark:border-amber-700/50 dark:bg-amber-950/20">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold text-amber-950 dark:text-amber-200">
          <KeyRound className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
          <span>{t.masterVendorTitle}</span>
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-amber-900/90 dark:text-amber-300/90">
          {t.masterVendorSubtitle}
        </p>
      </div>

      {deviceChallenge && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-white px-3 py-2 dark:border-amber-700/50 dark:bg-[#0F2119]">
          <span className="text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.masterVendorCurrentChallengeLabel}
          </span>
          <button
            type="button"
            onClick={() => {
              void copyTextWithFallback(deviceChallenge).then((ok) => {
                if (ok) onNotify?.(t.copySuccessToast);
              });
            }}
            className="font-mono-code inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{deviceChallenge}</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.masterVendorClientInputLabel}
          </label>
          <input
            type="text"
            dir="ltr"
            value={clientChallengeInput}
            onChange={(e) => setClientChallengeInput(e.target.value)}
            placeholder="GA-REQ-20261206-XXXXXX"
            className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs uppercase text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.masterVendorCustomKeyLabel}
          </label>
          <input
            type="password"
            dir="ltr"
            value={customVendorKey}
            onChange={(e) => setCustomVendorKey(e.target.value)}
            placeholder={t.masterVendorCustomKeyPlaceholder}
            className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
          />
        </div>
      </div>

      <button
        type="button"
        disabled={generating || !clientChallengeInput.trim()}
        onClick={() => void handleGenerate()}
        className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60 dark:bg-amber-500 dark:text-[#0B1F16] dark:hover:bg-amber-400"
      >
        <ShieldCheck className="h-4 w-4" />
        <span>{t.masterVendorGenerateBtn}</span>
      </button>

      {generatedCode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#115E3B]/35 bg-white px-3.5 py-2.5 dark:border-[#10B981]/35 dark:bg-[#0F2119]">
          <span className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
            {t.masterVendorResultLabel}
          </span>
          <div className="flex items-center gap-2">
            <span
              dir="ltr"
              className="font-mono-code select-all text-sm font-extrabold tracking-wider text-[#115E3B] dark:text-[#34D399]"
            >
              {generatedCode}
            </span>
            <button
              type="button"
              onClick={() => {
                void copyTextWithFallback(generatedCode).then((ok) => {
                  if (ok) onNotify?.(t.copySuccessToast);
                });
              }}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 text-xs font-semibold text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{t.copyButtonLabel}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
