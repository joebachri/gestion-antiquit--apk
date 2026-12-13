import { AlertTriangle, CheckCircle2, CreditCard } from 'lucide-react';
import type { CardTerminalDetails, Language } from '../types';
import { translations } from '../i18n';
import { formatCardBrandLabel, isCardPaymentComplete } from '../utils/cardPayment';

interface CardPaymentSummaryBannerProps {
  lang: Language;
  cardDetails?: CardTerminalDetails;
  onOpenModal: () => void;
  compact?: boolean;
}

export function CardPaymentSummaryBanner({
  lang,
  cardDetails,
  onOpenModal,
  compact = false,
}: CardPaymentSummaryBannerProps) {
  const t = translations[lang];
  const valid = isCardPaymentComplete(cardDetails);

  if (valid && cardDetails) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#10B981]/40 bg-[#ECF7F1] ${
          compact ? 'px-3 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs'
        } dark:border-[#10B981]/35 dark:bg-[#132B20]`}
      >
        <div className="flex min-w-0 items-center gap-2 text-[#115E3B] dark:text-[#34D399]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <span className="font-bold">
              {formatCardBrandLabel(cardDetails.cardBrand, cardDetails.cardBrandLabel)} ·{' '}
              {cardDetails.maskedPanLast4}
            </span>
            <span className="ms-2 font-mono-code opacity-90">
              Auth: {cardDetails.authorizationCode} · Réf: {cardDetails.transactionReference}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenModal}
          className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-[#115E3B]/30 bg-white px-2.5 text-[11px] font-bold text-[#115E3B] hover:bg-[#F7FAF8] dark:border-[#10B981]/40 dark:bg-[#0F2119] dark:text-[#34D399]"
        >
          <CreditCard className="h-3.5 w-3.5" />
          <span>{t.cardCaptureEditBtn}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 ${
        compact ? 'px-3 py-2 text-[11px]' : 'px-3.5 py-2.5 text-xs'
      } dark:border-amber-800/60 dark:bg-amber-950/35`}
    >
      <div className="flex min-w-0 items-center gap-2 text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span className="font-semibold">{t.cardRequiredWarning}</span>
      </div>
      <button
        type="button"
        onClick={onOpenModal}
        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-[#115E3B] px-3 text-[11px] font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
      >
        <CreditCard className="h-3.5 w-3.5" />
        <span>{t.cardCaptureOpenBtn}</span>
      </button>
    </div>
  );
}
