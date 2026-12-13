import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CardBrand,
  CardTerminalDetails,
  CardTransactionStatus,
  Language,
  ShopSettings,
  TpeProviderKind,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import {
  CARD_BRAND_OPTIONS,
  chargeViaConcertWebSerial,
  convertAmountForTpe,
  extractLast4Digits,
  isCardPaymentComplete,
  maskPanLast4,
  sanitizeCardDetails,
} from '../utils/cardPayment';
import { cancelTpeChargeApi, pollTpeChargeApi, startTpeChargeApi } from '../utils/api';

interface CardPaymentModalProps {
  isOpen: boolean;
  lang: Language;
  displayCurrency: string;
  amountMad: number;
  shopSettings?: Partial<ShopSettings>;
  initialDetails?: CardTerminalDetails;
  onClose: () => void;
  onConfirm: (details: CardTerminalDetails) => void;
}

export function CardPaymentModal({
  isOpen,
  lang,
  displayCurrency,
  amountMad,
  shopSettings,
  initialDetails,
  onClose,
  onConfirm,
}: CardPaymentModalProps) {
  const t = translations[lang];
  const provider: TpeProviderKind = shopSettings?.tpeProvider || 'manual_tpe';
  const isManualOnly = provider === 'manual_tpe';
  const tpeCurrency = (shopSettings?.tpeCurrency || displayCurrency || 'MAD').toUpperCase();
  const displayAmount = Math.max(0, Number(amountMad) || 0);
  const displayConverted = convertAmountForTpe(
    convertAmountForTpe(displayAmount, 'MAD', displayCurrency).amount,
    displayCurrency,
    tpeCurrency
  );

  const [status, setStatus] = useState<CardTransactionStatus>('accepted');
  const [authorizationCode, setAuthorizationCode] = useState('');
  const [transactionReference, setTransactionReference] = useState('');
  const [cardBrand, setCardBrand] = useState<CardBrand>('cb');
  const [cardBrandLabel, setCardBrandLabel] = useState('');
  const [last4Digits, setLast4Digits] = useState('');
  const [terminalId, setTerminalId] = useState('');
  const [aid, setAid] = useState('');
  const [tpeBusy, setTpeBusy] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [tpeError, setTpeError] = useState('');
  const [tpeLiveMessage, setTpeLiveMessage] = useState('');

  const serialAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopTimers = () => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (serialAbortRef.current) {
      serialAbortRef.current.abort();
      serialAbortRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopTimers();
      setTpeBusy(false);
      setActiveSessionId(null);
      return;
    }
    setTpeError('');
    setTpeLiveMessage('');
    setTpeBusy(false);
    setActiveSessionId(null);
    if (initialDetails) {
      setStatus(initialDetails.status || 'accepted');
      setAuthorizationCode(initialDetails.authorizationCode || '');
      setTransactionReference(initialDetails.transactionReference || '');
      setCardBrand(initialDetails.cardBrand || 'cb');
      setCardBrandLabel(initialDetails.cardBrandLabel || '');
      setLast4Digits(extractLast4Digits(initialDetails.maskedPanLast4));
      setTerminalId(initialDetails.terminalId || shopSettings?.tpeReaderId || '');
      setAid(initialDetails.aid || '');
    } else {
      setStatus(isManualOnly ? 'accepted' : 'pending');
      setAuthorizationCode('');
      setTransactionReference('');
      setCardBrand('cb');
      setCardBrandLabel('');
      setLast4Digits('');
      setTerminalId(shopSettings?.tpeReaderId || '');
      setAid('');
    }
    return () => {
      stopTimers();
    };
  }, [isOpen, initialDetails, isManualOnly, shopSettings?.tpeReaderId]);

  if (!isOpen) return null;

  const maskedPreview = maskPanLast4(last4Digits);
  const candidateDetails = sanitizeCardDetails({
    status,
    authorizationCode,
    transactionReference,
    cardBrand,
    cardBrandLabel: cardBrand === 'other' ? cardBrandLabel : undefined,
    maskedPanLast4: maskedPreview,
    terminalId: terminalId || shopSettings?.tpeReaderId || undefined,
    provider,
    aid: aid || undefined,
    capturedAt: new Date().toISOString(),
  });
  const canConfirm = isCardPaymentComplete(candidateDetails);

  const applyTerminalResponse = (details: CardTerminalDetails) => {
    setStatus(details.status);
    if (details.authorizationCode) setAuthorizationCode(details.authorizationCode);
    if (details.transactionReference) setTransactionReference(details.transactionReference);
    if (details.cardBrand) setCardBrand(details.cardBrand);
    if (details.cardBrandLabel) setCardBrandLabel(details.cardBrandLabel);
    const digits = extractLast4Digits(details.maskedPanLast4);
    if (digits) setLast4Digits(digits);
    if (details.terminalId) setTerminalId(details.terminalId);
    if (details.aid) setAid(details.aid);
  };

  const handleLaunchTpe = async () => {
    setTpeError('');
    setTpeLiveMessage(t.cardWaitingTpeMsg);
    setTpeBusy(true);
    setStatus('pending');

    try {
      if (provider === 'concert_serial') {
        const controller = new AbortController();
        serialAbortRef.current = controller;
        const result = await chargeViaConcertWebSerial({
          amountMajor: displayConverted.amount,
          currency: displayConverted.currency,
          baudRate: shopSettings?.tpeSerialBaudRate === 115200 ? 115200 : 9600,
          signal: controller.signal,
        });
        applyTerminalResponse(result);
        setTpeBusy(false);
        setTpeLiveMessage('');
        if (result.status !== 'accepted') {
          setTpeError(t.cardRequiredWarning);
        }
        return;
      }

      const session = await startTpeChargeApi({
        provider,
        amount: displayConverted.amount,
        currency: displayConverted.currency,
        readerId: shopSettings?.tpeReaderId || undefined,
      });
      setActiveSessionId(session.sessionId);

      const pollLoop = async (sid: string) => {
        try {
          const polled = await pollTpeChargeApi(sid);
          if (polled.status === 'pending') {
            pollTimerRef.current = window.setTimeout(() => void pollLoop(sid), 1200);
            return;
          }
          setTpeBusy(false);
          setActiveSessionId(null);
          setTpeLiveMessage('');
          if (polled.cardDetails) {
            applyTerminalResponse(polled.cardDetails);
          } else {
            setStatus(polled.status);
          }
          if (polled.status !== 'accepted') {
            setTpeError(polled.errorMessage || t.cardRequiredWarning);
          }
        } catch (err) {
          setTpeBusy(false);
          setActiveSessionId(null);
          setTpeLiveMessage('');
          setTpeError(err instanceof Error ? err.message : t.cardRequiredWarning);
        }
      };

      pollTimerRef.current = window.setTimeout(() => void pollLoop(session.sessionId), 1000);
    } catch (err) {
      setTpeBusy(false);
      setActiveSessionId(null);
      setTpeLiveMessage('');
      setTpeError(err instanceof Error ? err.message : t.cardRequiredWarning);
    }
  };

  const handleCancelTpe = async () => {
    stopTimers();
    if (activeSessionId) {
      try {
        await cancelTpeChargeApi(activeSessionId);
      } catch {
        // ignore cancel failure
      }
    }
    setActiveSessionId(null);
    setTpeBusy(false);
    setTpeLiveMessage('');
    setStatus('cancelled');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm || !candidateDetails) return;
    onConfirm(candidateDetails);
  };

  const inputClass =
    'min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:focus:border-[#10B981]';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        if (!tpeBusy) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#DCE7E0] px-5 py-4 dark:border-[#1E3A2D]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.cardPaymentModalTitle}
              </h3>
              <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">
                {t.cardAmountToCharge} :{' '}
                <span className="font-bold text-[#115E3B] dark:text-[#34D399]">
                  {formatCurrency(displayAmount, displayCurrency, lang)}
                </span>
                {tpeCurrency !== displayCurrency.toUpperCase() && (
                  <span className="ms-1.5 text-[11px] opacity-85">
                    ({t.cardTpeConvertedAmount}: {formatNumber(displayConverted.amount, lang)} {displayConverted.currency})
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={tpeBusy}
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#335947] hover:bg-[#F7FAF8] disabled:opacity-40 dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#115E3B]/25 bg-[#ECF7F1]/80 p-3 text-xs text-[#115E3B] dark:border-[#10B981]/30 dark:bg-[#132B20]/60 dark:text-[#A7F3D0]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t.cardPciSecurityNotice}</span>
          </div>

          {!isManualOnly && (
            <div className="space-y-2.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {shopSettings?.tpeReaderLabel || provider}
                </span>
                {!tpeBusy ? (
                  <button
                    type="button"
                    onClick={() => void handleLaunchTpe()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>
                      {t.cardLaunchTpeBtn} ({formatNumber(displayConverted.amount, lang)} {displayConverted.currency})
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleCancelTpe()}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>{t.cardCancelTpeBtn}</span>
                  </button>
                )}
              </div>

              {tpeBusy && (
                <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#115E3B] dark:bg-[#0F2119] dark:text-[#34D399]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{tpeLiveMessage || t.cardWaitingTpeMsg}</span>
                </div>
              )}
            </div>
          )}

          {tpeError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{tpeError}</span>
            </div>
          )}

          <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#0B1913]">
            <p className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {t.cardManualSectionTitle}
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.cardStatusLabel}
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CardTransactionStatus)}
                  className={inputClass}
                >
                  <option value="accepted">{t.cardStatusAccepted}</option>
                  <option value="pending">{t.cardStatusPending}</option>
                  <option value="declined">{t.cardStatusDeclined}</option>
                  <option value="cancelled">{t.cardStatusCancelled}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.cardBrandLabel}
                </label>
                <select
                  value={cardBrand}
                  onChange={(e) => setCardBrand(e.target.value as CardBrand)}
                  className={inputClass}
                >
                  {CARD_BRAND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {cardBrand === 'other' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.cardBrandCustomLabel}
                  </label>
                  <input
                    type="text"
                    value={cardBrandLabel}
                    onChange={(e) => setCardBrandLabel(e.target.value.slice(0, 40))}
                    placeholder="CMI / Carte privée"
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.cardAuthCodeLabel} *
                </label>
                <input
                  type="text"
                  value={authorizationCode}
                  onChange={(e) => setAuthorizationCode(e.target.value.toUpperCase().slice(0, 32))}
                  placeholder="EX: 482910"
                  required
                  className={`${inputClass} font-mono-code uppercase`}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.cardLast4Label} *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  value={last4Digits}
                  onChange={(e) => setLast4Digits(e.target.value.replace(/\D/g, '').slice(-4))}
                  placeholder="1234"
                  required
                  className={`${inputClass} font-mono-code tracking-widest`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.cardTxRefLabel} *
                </label>
                <input
                  type="text"
                  value={transactionReference}
                  onChange={(e) => setTransactionReference(e.target.value.slice(0, 80))}
                  placeholder="EX: TX-2026-000184"
                  required
                  className={`${inputClass} font-mono-code`}
                />
              </div>
            </div>

            {maskedPreview && (
              <div className="flex items-center justify-between rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                <span className="text-[#335947] dark:text-[#9EC0AE]">{t.cardMaskedPreviewLabel}</span>
                <span className="font-mono-code font-bold text-[#115E3B] dark:text-[#34D399]">
                  {maskedPreview}
                </span>
              </div>
            )}
          </div>

          {!canConfirm && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.cardRequiredWarning}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={tpeBusy}
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 text-xs font-semibold text-[#335947] hover:bg-[#ECF7F1] disabled:opacity-50 dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={!canConfirm || tpeBusy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#115E3B] px-5 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-45 dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              {canConfirm ? <CheckCircle2 className="h-4 w-4" /> : <Check className="h-4 w-4" />}
              <span>{t.cardConfirmBtn}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
