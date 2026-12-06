import React, { useEffect, useState } from 'react';
import {
  Banknote,
  Calendar,
  CheckCircle2,
  FileText,
  Hash,
  Landmark,
  MapPin,
  Phone,
  User,
  X,
} from 'lucide-react';
import { formatCurrency, translations } from '../i18n';
import type {
  Language,
  MoneyTransferProvider,
  TransferPaymentDetails,
} from '../types';

export type PaymentDetailsMethod = MoneyTransferProvider | 'transfer';

interface PaymentDetailsModalProps {
  open: boolean;
  method: PaymentDetailsMethod;
  amount: number;
  initialDetails?: TransferPaymentDetails | null;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  currency: string;
  lang: Language;
  onSave: (details: TransferPaymentDetails) => void;
  onCancel: () => void;
}

function getMethodDisplayName(method: PaymentDetailsMethod, lang: Language): string {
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

export const PaymentDetailsModal: React.FC<PaymentDetailsModalProps> = ({
  open,
  method,
  amount,
  initialDetails,
  customerName,
  customerPhone,
  customerAddress,
  currency,
  lang,
  onSave,
  onCancel,
}) => {
  const t = translations[lang];
  const isTransfer = method === 'transfer';

  const [fullName, setFullName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [depositNumber, setDepositNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const today = new Date().toISOString().slice(0, 10);
    setFullName(initialDetails?.fullName || customerName || '');
    setAddress(initialDetails?.address || customerAddress || '');
    setPhone(initialDetails?.phone || customerPhone || '');
    setDepositNumber(initialDetails?.depositNumber || '');
    setBankName(initialDetails?.bankName || '');
    setTransferDate(initialDetails?.transferDate || today);
    setNotes(initialDetails?.notes || '');
    setError(null);
  }, [open, method, initialDetails, customerName, customerPhone, customerAddress]);

  if (!open) return null;

  const methodTitle = getMethodDisplayName(method, lang);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanAddr = address.trim();
    const cleanPhone = phone.trim();
    const cleanRef = depositNumber.trim();
    const cleanBank = bankName.trim();

    if (!cleanName || !cleanAddr || !cleanPhone || !cleanRef || (isTransfer && !cleanBank)) {
      setError(
        isTransfer && !cleanBank
          ? `${t.paymentDetailsRequiredError} (${t.paymentDetailsBankLabel})`
          : t.paymentDetailsRequiredError
      );
      return;
    }

    onSave({
      method,
      fullName: cleanName,
      address: cleanAddr,
      phone: cleanPhone,
      depositNumber: cleanRef,
      ...(cleanBank ? { bankName: cleanBank } : {}),
      ...(transferDate ? { transferDate } : {}),
      ...(Number.isFinite(Number(amount)) && Number(amount) > 0
        ? { amount: Number(amount) }
        : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#DCE7E0] bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-[#DCE7E0] bg-[#ECF7F1] px-5 py-4 rounded-t-2xl dark:border-slate-700 dark:bg-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#115E3B] text-white">
              {isTransfer ? <Landmark className="h-4.5 w-4.5" /> : <Banknote className="h-4.5 w-4.5" />}
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F16] dark:text-slate-100">
                {t.paymentDetailsModalTitle} — {methodTitle}
              </h3>
              {amount > 0 && (
                <p className="text-xs font-bold text-[#115E3B] dark:text-emerald-400">
                  {formatCurrency(amount, currency, lang)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70 hover:text-slate-900 dark:hover:bg-slate-700 dark:hover:text-white"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-5">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <User className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
              {t.paymentDetailsFullNameLabel} *
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t.paymentDetailsFullNamePlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Phone className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                {t.paymentDetailsPhoneLabel} *
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.paymentDetailsPhonePlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                required
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Hash className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                {t.paymentDetailsDepositNumberLabel} *
              </label>
              <input
                type="text"
                value={depositNumber}
                onChange={(e) => setDepositNumber(e.target.value)}
                placeholder={t.paymentDetailsDepositNumberPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <MapPin className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
              {t.paymentDetailsAddressLabel} *
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={t.paymentDetailsAddressPlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {isTransfer && (
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <Landmark className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                  {t.paymentDetailsBankLabel} *
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder={t.paymentDetailsBankPlaceholder}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  required
                />
              </div>
            )}

            <div className={isTransfer ? '' : 'sm:col-span-2'}>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Calendar className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                {t.paymentDetailsDateLabel}
              </label>
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <FileText className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
              {t.purchaseNotesLabel}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0D4A2E]"
            >
              <CheckCircle2 className="h-4 w-4" />
              {t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
