import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Edit3,
  Hash,
  Landmark,
  MapPin,
  Phone,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { formatCurrency, translations } from '../i18n';
import type {
  CashAgencyPaymentMethod,
  Language,
  PaymentTransferDetails,
} from '../types';

export type TransferOrAgencyMethod = CashAgencyPaymentMethod | 'transfer';

export const CASH_AGENCY_METHODS: CashAgencyPaymentMethod[] = [
  'wafacash',
  'cashplus',
  'chaabicash',
  'baridcash',
  'damancash',
];

export const TRANSFER_OR_AGENCY_METHODS: TransferOrAgencyMethod[] = [
  ...CASH_AGENCY_METHODS,
  'transfer',
];

export function isTransferOrAgencyMethod(method: string): method is TransferOrAgencyMethod {
  return TRANSFER_OR_AGENCY_METHODS.includes(method as TransferOrAgencyMethod);
}

export function normalizeTransferDetails(
  raw?: Partial<PaymentTransferDetails> | null,
  method?: TransferOrAgencyMethod
): PaymentTransferDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const resolvedName = (
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name
      : typeof raw.fullName === 'string'
      ? raw.fullName
      : ''
  ).trim();
  const address = (typeof raw.address === 'string' ? raw.address : '').trim();
  const phone = (typeof raw.phone === 'string' ? raw.phone : '').trim();
  const depositNumber = (typeof raw.depositNumber === 'string' ? raw.depositNumber : '').trim();
  const resolvedMethod =
    method ||
    (typeof raw.method === 'string' && isTransferOrAgencyMethod(raw.method)
      ? raw.method
      : undefined);

  if (!resolvedName && !address && !phone && !depositNumber) return undefined;
  return {
    ...(resolvedMethod ? { method: resolvedMethod } : {}),
    name: resolvedName,
    fullName: resolvedName,
    address,
    phone,
    depositNumber,
  };
}

export function isTransferDetailsComplete(
  details?: Partial<PaymentTransferDetails> | null
): boolean {
  if (!details || typeof details !== 'object') return false;
  const name = (details.name || details.fullName || '').trim();
  const address = (details.address || '').trim();
  const phone = (details.phone || '').trim();
  const depositNumber = (details.depositNumber || '').trim();
  return Boolean(name && address && phone && depositNumber);
}

export function getTransferMethodTitle(
  method: TransferOrAgencyMethod,
  lang: Language
): string {
  const t = translations[lang];
  switch (method) {
    case 'wafacash':
      return t.paymentWafacash;
    case 'cashplus':
      return t.paymentCashplus;
    case 'chaabicash':
      return t.paymentChaabicash;
    case 'baridcash':
      return t.paymentBaridcash;
    case 'damancash':
      return t.paymentDamancash;
    case 'transfer':
    default:
      return t.paymentTransfer;
  }
}

interface SupplierPrefillInfo {
  name?: string;
  address?: string;
  city?: string;
  phone?: string;
}

interface PaymentTransferDetailsModalProps {
  open: boolean;
  method: TransferOrAgencyMethod;
  amountDisplay?: number;
  currency: string;
  lang: Language;
  initialDetails?: PaymentTransferDetails | null;
  supplierPrefill?: SupplierPrefillInfo | null;
  onSave: (details: PaymentTransferDetails) => void;
  onCancel: () => void;
}

export const PaymentTransferDetailsModal: React.FC<PaymentTransferDetailsModalProps> = ({
  open,
  method,
  amountDisplay = 0,
  currency,
  lang,
  initialDetails,
  supplierPrefill,
  onSave,
  onCancel,
}) => {
  const t = translations[lang];
  const isTransfer = method === 'transfer';

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [depositNumber, setDepositNumber] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const normalized = normalizeTransferDetails(initialDetails, method);
    setName(normalized?.name || '');
    setAddress(normalized?.address || '');
    setPhone(normalized?.phone || '');
    setDepositNumber(normalized?.depositNumber || '');
    setError(null);
  }, [open, method, initialDetails]);

  if (!open) return null;

  const methodTitle = getTransferMethodTitle(method, lang);
  const canPrefillFromSupplier = Boolean(
    supplierPrefill &&
      (supplierPrefill.name?.trim() ||
        supplierPrefill.address?.trim() ||
        supplierPrefill.city?.trim() ||
        supplierPrefill.phone?.trim())
  );

  const handlePrefillFromSupplier = () => {
    if (!supplierPrefill) return;
    const combinedAddress = [supplierPrefill.address, supplierPrefill.city]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(', ');
    if (supplierPrefill.name?.trim()) setName(supplierPrefill.name.trim());
    if (combinedAddress) setAddress(combinedAddress);
    if (supplierPrefill.phone?.trim()) setPhone(supplierPrefill.phone.trim());
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanAddress = address.trim();
    const cleanPhone = phone.trim();
    const cleanDepositNumber = depositNumber.trim();

    if (!cleanName || !cleanAddress || !cleanPhone || !cleanDepositNumber) {
      setError(t.paymentTransferIncompleteError);
      return;
    }

    onSave({
      method,
      name: cleanName,
      fullName: cleanName,
      address: cleanAddress,
      phone: cleanPhone,
      depositNumber: cleanDepositNumber,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#DCE7E0] bg-white shadow-2xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between rounded-t-2xl border-b border-[#DCE7E0] bg-[#ECF7F1] px-5 py-4 dark:border-[#1E3A2D] dark:bg-[#132B20]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]">
              {isTransfer ? <Landmark className="h-4.5 w-4.5" /> : <Banknote className="h-4.5 w-4.5" />}
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F16] dark:text-[#F2F9F5]">
                {isTransfer ? t.paymentTransferBankTitle : t.paymentTransferDetailsTitle} — {methodTitle}
              </h3>
              {amountDisplay > 0 && (
                <p className="tabular-nums text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                  {formatCurrency(amountDisplay, currency, lang)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-[#335947] hover:bg-white/70 hover:text-[#0B1F16] dark:text-[#9EC0AE] dark:hover:bg-[#162E23] dark:hover:text-white"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-5" noValidate>
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          {canPrefillFromSupplier && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handlePrefillFromSupplier}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#115E3B]/30 bg-[#ECF7F1] px-3 text-xs font-bold text-[#115E3B] transition-colors hover:bg-[#DCF0E4] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399] dark:hover:bg-[#1A382A]"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>{t.paymentTransferFillFromSupplier}</span>
              </button>
            </div>
          )}

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              <User className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
              {isTransfer ? t.paymentTransferBeneficiaryLabel : t.paymentTransferAgencyNameLabel} *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.paymentDetailsFullNamePlaceholder}
              className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
              required
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              <MapPin className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
              {t.paymentDetailsAddressLabel} *
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t.paymentDetailsAddressPlaceholder}
              className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                <Phone className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                {t.paymentDetailsPhoneLabel} *
              </label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.paymentDetailsPhonePlaceholder}
                className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                required
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                <Hash className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                {isTransfer ? t.paymentTransferRefBankLabel : t.paymentTransferRefAgencyLabel} *
              </label>
              <input
                type="text"
                dir="ltr"
                value={depositNumber}
                onChange={(e) => setDepositNumber(e.target.value)}
                placeholder={t.paymentDetailsDepositNumberPlaceholder}
                className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-sm text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                required
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-[#DCE7E0] pt-3 dark:border-[#1E3A2D]">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] rounded-xl border border-[#DCE7E0] px-4 py-2 text-xs font-bold text-[#335947] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{t.save}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface PaymentTransferSummaryBannerProps {
  method: TransferOrAgencyMethod;
  details?: PaymentTransferDetails | null;
  lang: Language;
  compact?: boolean;
  onEdit: () => void;
}

export const PaymentTransferSummaryBanner: React.FC<PaymentTransferSummaryBannerProps> = ({
  method,
  details,
  lang,
  compact = false,
  onEdit,
}) => {
  const t = translations[lang];
  const complete = isTransferDetailsComplete(details);
  const methodTitle = getTransferMethodTitle(method, lang);
  const normalized = normalizeTransferDetails(details, method);

  if (complete && normalized) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50/90 text-xs dark:border-emerald-700/60 dark:bg-emerald-950/40 ${
          compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-emerald-900 dark:text-emerald-200">
              {t.paymentTransferCompleteStatus} · {methodTitle}
            </p>
            <p className="truncate text-[11px] text-emerald-800 dark:text-emerald-300">
              <span className="font-mono-code font-semibold">#{normalized.depositNumber}</span>
              {' · '}
              {normalized.name}
              {' · '}
              <span dir="ltr" className="tabular-nums">
                {normalized.phone}
              </span>
              {' · '}
              {normalized.address}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#115E3B] px-3 text-[11px] font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
        >
          <Edit3 className="h-3 w-3" />
          <span>{t.paymentTransferEditAction}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/90 text-xs dark:border-amber-700/60 dark:bg-amber-950/40 ${
        compact ? 'px-3 py-2' : 'px-3.5 py-2.5'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <p className="truncate font-semibold text-amber-900 dark:text-amber-200">
          {t.paymentTransferMissingStatus} ({methodTitle})
        </p>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-3 text-[11px] font-bold text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950"
      >
        <Edit3 className="h-3 w-3" />
        <span>{t.paymentTransferEnterAction}</span>
      </button>
    </div>
  );
};
