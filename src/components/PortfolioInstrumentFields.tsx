import { CreditCard, FileCheck2, Receipt } from 'lucide-react';
import type {
  Language,
  PaymentInstrumentDirection,
  PaymentInstrumentType,
} from '../types';
import { formatCurrency, translations } from '../i18n';
import type {
  PortfolioInstrumentDraft,
  PortfolioInstrumentDraftMap,
} from '../utils/portfolio';

interface PortfolioInstrumentFieldsProps {
  lang: Language;
  currency: string;
  direction: PaymentInstrumentDirection;
  activeTypes: Array<{ type: PaymentInstrumentType; amountMad: number }>;
  drafts: PortfolioInstrumentDraftMap;
  onChangeDraft: (
    type: PaymentInstrumentType,
    field: keyof PortfolioInstrumentDraft,
    value: string
  ) => void;
  showNotes?: boolean;
  showBlNumber?: boolean;
}

export function PortfolioInstrumentFields({
  lang,
  currency,
  direction,
  activeTypes,
  drafts,
  onChangeDraft,
  showNotes = false,
  showBlNumber = false,
}: PortfolioInstrumentFieldsProps) {
  const t = translations[lang];

  if (activeTypes.length === 0) return null;

  const isOutgoing = direction === 'outgoing';
  const phoneLabel = isOutgoing
    ? t.portfolioSupplierPhoneLabel
    : t.portfolioCustomerPhoneLabel;

  const typeLabel = (type: PaymentInstrumentType) => {
    if (type === 'check') return t.portfolioTypeCheck;
    if (type === 'bill_of_exchange') return t.portfolioTypeBillOfExchange;
    return t.portfolioTypeCard;
  };

  const renderIcon = (type: PaymentInstrumentType) => {
    if (type === 'check') {
      return <Receipt className="h-4 w-4 text-[#075985] dark:text-[#38BDF8]" />;
    }
    if (type === 'bill_of_exchange') {
      return <FileCheck2 className="h-4 w-4 text-[#92400E] dark:text-[#FBBF24]" />;
    }
    return <CreditCard className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />;
  };

  const inputClass =
    'min-h-[40px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 py-1.5 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981]';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#0B1913]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
          {t.posInstrumentSectionTitle}
        </span>
        <span
          className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
            isOutgoing
              ? 'border-[#D97706]/35 bg-[#FEF3C7] text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#2B1F0B] dark:text-[#FBBF24]'
              : 'border-[#10B981]/35 bg-[#ECF7F1] text-[#065F46] dark:border-[#10B981]/30 dark:bg-[#0D2E22] dark:text-[#34D399]'
          }`}
        >
          {isOutgoing ? t.portfolioDirectionOutgoing : t.portfolioDirectionIncoming}
        </span>
      </div>

      {activeTypes.map(({ type, amountMad }) => {
        const draft = drafts[type];
        const isCard = type === 'card';
        return (
          <div
            key={type}
            className="space-y-2.5 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#DCE7E0] pb-2 dark:border-[#1E3A2D]">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {renderIcon(type)}
                <span>{typeLabel(type)}</span>
              </span>
              <span className="tabular-nums text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                {formatCurrency(amountMad, currency, lang)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {isCard ? t.portfolioBankCardLabel : t.portfolioBankLabel}
                  {!isCard && <span className="text-[#DC2626] dark:text-[#F87171]"> *</span>}
                </label>
                <input
                  type="text"
                  value={draft.bankName}
                  onChange={(e) => onChangeDraft(type, 'bankName', e.target.value)}
                  placeholder={
                    isCard
                      ? 'CMI / Visa / Mastercard...'
                      : 'Attijariwafa / BMCE / BP / CIH...'
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {isCard ? t.portfolioCardNumberLabel : t.portfolioNumberLabel}
                  <span className="text-[#DC2626] dark:text-[#F87171]"> *</span>
                </label>
                <input
                  type="text"
                  value={draft.instrumentNumber}
                  onChange={(e) => onChangeDraft(type, 'instrumentNumber', e.target.value)}
                  placeholder={isCard ? '**** 4821 / Auth 9041' : 'CHQ-784512 / LC-2026-01'}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {isCard ? t.portfolioCardHolderLabel : t.portfolioHolderLabel}
                  <span className="text-[#DC2626] dark:text-[#F87171]"> *</span>
                </label>
                <input
                  type="text"
                  value={draft.holderName}
                  onChange={(e) => onChangeDraft(type, 'holderName', e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {phoneLabel}
                  {!isCard && <span className="text-[#DC2626] dark:text-[#F87171]"> *</span>}
                </label>
                <input
                  type="tel"
                  value={draft.customerPhone}
                  onChange={(e) => onChangeDraft(type, 'customerPhone', e.target.value)}
                  placeholder="+212 6..."
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.portfolioReceiptDateLabel}
                  {!isCard && <span className="text-[#DC2626] dark:text-[#F87171]"> *</span>}
                </label>
                <input
                  type="date"
                  value={draft.receiptDate}
                  onChange={(e) => onChangeDraft(type, 'receiptDate', e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {isCard ? t.portfolioCardSettlementDateLabel : t.portfolioDueDateLabel}
                  {!isCard && <span className="text-[#DC2626] dark:text-[#F87171]"> *</span>}
                </label>
                <input
                  type="date"
                  value={draft.dueDate}
                  onChange={(e) => onChangeDraft(type, 'dueDate', e.target.value)}
                  className={inputClass}
                />
              </div>

              {showBlNumber && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.portfolioBlNumberLabel}
                  </label>
                  <input
                    type="text"
                    value={draft.blNumber}
                    onChange={(e) => onChangeDraft(type, 'blNumber', e.target.value)}
                    placeholder="BL-0001"
                    className={inputClass}
                  />
                </div>
              )}

              {showNotes && (
                <div className={showBlNumber ? '' : 'sm:col-span-2'}>
                  <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.warehouseNotesLabel}
                  </label>
                  <input
                    type="text"
                    value={draft.notes}
                    onChange={(e) => onChangeDraft(type, 'notes', e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
