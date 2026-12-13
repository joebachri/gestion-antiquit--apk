import { useMemo, useState } from 'react';
import {
  Check,
  CreditCard,
  FileCheck2,
  FileText,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Vault,
  X,
} from 'lucide-react';
import type {
  CashExpenseCategory,
  CashVoucher,
  CashVoucherDirection,
  CashVoucherPayload,
  CreditSlip,
  CreditSlipPayload,
  Customer,
  Language,
  PosInvoice,
  PosPaymentSplit,
  PosSaleInstrumentInput,
  Product,
  PurchasePaymentMethod,
  ReturnSlip,
  ReturnSlipPayload,
  ReturnSlipType,
  SalesQuote,
  SalesQuotePayload,
  ShopSettings,
  UserPermissions,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { convertFromMad, convertToMad } from '../utils/currency';
import { generateMonthlyDocNumber } from '../utils/docNumbers';
import { createFullPermissions } from '../utils/permissions';
import {
  createEmptyInstrumentDraftMap,
  extractPortfolioInstrumentRequests,
  getLocalDateIso,
  validatePortfolioInstrumentsInput,
  type PortfolioInstrumentDraft,
  type PortfolioInstrumentDraftMap,
} from '../utils/portfolio';
import { PortfolioInstrumentFields } from './PortfolioInstrumentFields';
import {
  expenseCategoryLabel,
  printCashVoucherDocument,
  printCreditSlipDocument,
  printReturnSlipDocument,
  printSalesQuoteDocument,
} from '../utils/businessDocsPrint';

export type ActiveCaisseOpModal = 'none' | 'bcss' | 'bcrt' | 'devis' | 'retour';

interface CaisseOperationsModalsProps {
  activeModal: ActiveCaisseOpModal;
  lang: Language;
  currency: string;
  shopSettings: Partial<ShopSettings>;
  permissions?: UserPermissions;
  products: Product[];
  customers: Customer[];
  invoices: PosInvoice[];
  cashVouchers: CashVoucher[];
  creditSlips: CreditSlip[];
  salesQuotes: SalesQuote[];
  returnSlips: ReturnSlip[];
  onClose: () => void;
  onCreateCashVoucher: (payload: CashVoucherPayload) => Promise<CashVoucher>;
  onDeleteCashVoucher: (id: string) => Promise<void>;
  onCreateCreditSlip: (payload: CreditSlipPayload) => Promise<CreditSlip>;
  onDeleteCreditSlip: (id: string) => Promise<void>;
  onConvertCreditSlipsToInvoice: (payload: {
    customerId: string;
    startDate?: string;
    endDate?: string;
    creditSlipIds?: string[];
    paymentMethod?: PurchasePaymentMethod;
    paymentBreakdown?: PosPaymentSplit[];
    paymentInstruments?: PosSaleInstrumentInput[];
  }) => Promise<PosInvoice>;
  onCreateSalesQuote: (payload: SalesQuotePayload) => Promise<SalesQuote>;
  onDeleteSalesQuote: (id: string) => Promise<void>;
  onCreateReturnSlip: (payload: ReturnSlipPayload) => Promise<ReturnSlip>;
  onDeleteReturnSlip: (id: string) => Promise<void>;
  onNotify?: (msg: string, tone?: 'success' | 'warning') => void;
}

export function CaisseOperationsModals({
  activeModal,
  lang,
  currency,
  shopSettings,
  permissions,
  products,
  customers,
  invoices,
  cashVouchers,
  creditSlips,
  salesQuotes,
  returnSlips,
  onClose,
  onCreateCashVoucher,
  onDeleteCashVoucher,
  onCreateCreditSlip,
  onDeleteCreditSlip,
  onConvertCreditSlipsToInvoice,
  onCreateSalesQuote,
  onDeleteSalesQuote,
  onCreateReturnSlip,
  onDeleteReturnSlip,
  onNotify,
}: CaisseOperationsModalsProps) {
  const t = translations[lang];
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const today = new Date().toISOString().slice(0, 10);
  const perms = permissions || createFullPermissions();

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // --- BCSS State ---
  const [bcssDate, setBcssDate] = useState(today);
  const [bcssDirection, setBcssDirection] = useState<CashVoucherDirection>('out');
  const [bcssCategory, setBcssCategory] = useState<CashExpenseCategory>('electricity');
  const [bcssNotes, setBcssNotes] = useState('');
  const [bcssLines, setBcssLines] = useState<Array<{ qnt: string; designation: string; amount: string }>>([
    { qnt: '1', designation: '', amount: '0' },
  ]);

  // --- BCRT State ---
  const [bcrtTab, setBcrtTab] = useState<'new' | 'convert'>('new');
  const [bcrtDate, setBcrtDate] = useState(today);
  const [bcrtCustomerId, setBcrtCustomerId] = useState('');
  const [bcrtClientOrderNo, setBcrtClientOrderNo] = useState('');
  const [bcrtNotes, setBcrtNotes] = useState('');
  const [bcrtLines, setBcrtLines] = useState<Array<{ productId: string; unit: string; quantity: string; unitPrice: string }>>([
    { productId: '', unit: 'U', quantity: '1', unitPrice: '0' },
  ]);
  const [convertCustId, setConvertCustId] = useState('');
  const [convertStartDate, setConvertStartDate] = useState('');
  const [convertEndDate, setConvertEndDate] = useState('');
  const [convertPaymentMethod, setConvertPaymentMethod] = useState<PurchasePaymentMethod>('cash');
  const [convertInstrumentDrafts, setConvertInstrumentDrafts] = useState<PortfolioInstrumentDraftMap>(() =>
    createEmptyInstrumentDraftMap(getLocalDateIso())
  );

  // --- DEVIS State ---
  const [quoteDate, setQuoteDate] = useState(today);
  const [quoteCustomerId, setQuoteCustomerId] = useState('');
  const [quoteCustomerName, setQuoteCustomerName] = useState('');
  const [quoteCustomerAddress, setQuoteCustomerAddress] = useState('');
  const [quoteCustomerPhone, setQuoteCustomerPhone] = useState('');
  const [quoteNotes, setQuoteNotes] = useState('');
  const [quoteLines, setQuoteLines] = useState<
    Array<{ productId: string; productCode: string; productName: string; unit: string; quantity: string; unitPrice: string; discountPercent: string }>
  >([{ productId: '', productCode: '', productName: '', unit: 'U', quantity: '1', unitPrice: '0', discountPercent: '0' }]);

  // --- RETOUR / BRC / AVOIR State ---
  const [retType, setRetType] = useState<ReturnSlipType>('retour');
  const [retDate, setRetDate] = useState(today);
  const [retSourceId, setRetSourceId] = useState('');
  const [retNotes, setRetNotes] = useState('');
  const [retLineQtys, setRetLineQtys] = useState<Record<string, string>>({});

  const creditAuthorizedCustomers = useMemo(
    () => customers.filter((c) => Boolean(c.creditEnabled)),
    [customers]
  );

  const nextBcssNumber = useMemo(
    () => generateMonthlyDocNumber('BCSS', cashVouchers.map((v) => v.bcssNumber), bcssDate),
    [cashVouchers, bcssDate]
  );
  const nextBcrtNumber = useMemo(
    () => generateMonthlyDocNumber('BCRT', creditSlips.map((c) => c.bcrtNumber), bcrtDate),
    [creditSlips, bcrtDate]
  );
  const nextDevisNumber = useMemo(
    () => generateMonthlyDocNumber('D', salesQuotes.map((q) => q.quoteNumber), quoteDate),
    [salesQuotes, quoteDate]
  );
  const nextReturnNumber = useMemo(() => {
    const prefix = retType === 'retour' ? 'BR' : retType === 'retour_credit' ? 'BRC' : 'BAV';
    return generateMonthlyDocNumber(prefix, returnSlips.map((r) => r.returnNumber), retDate);
  }, [returnSlips, retType, retDate]);

  // Available source docs for Retour / Retour crédit / Avoir
  const returnSourceOptions = useMemo(() => {
    if (retType === 'retour') {
      return invoices
        .filter((inv) => (inv.documentType || 'facture') === 'bl')
        .map((inv) => ({
          id: inv.id,
          label: `${inv.blNumber || inv.invoiceNumber} · ${inv.saleDate} · ${inv.customerName || t.posWalkInShort}`,
          items:
            inv.items && inv.items.length > 0
              ? inv.items.map((it) => ({
                  productId: it.productId,
                  productCode: it.productCode,
                  productName: it.productName,
                  unit: 'U',
                  maxQty: it.quantity,
                  unitPrice: it.unitPrice,
                }))
              : [
                  {
                    productId: inv.productId,
                    productCode: inv.productCode,
                    productName: inv.productName,
                    unit: 'U',
                    maxQty: inv.quantity,
                    unitPrice: inv.unitPrice,
                  },
                ],
        }));
    }
    if (retType === 'retour_credit') {
      return creditSlips
        .filter((s) => !s.convertedInvoiceId)
        .map((s) => ({
          id: s.id,
          label: `${s.bcrtNumber} · ${s.slipDate} · ${s.customerName}`,
          items: s.items.map((it) => ({
            productId: it.productId,
            productCode: it.productCode,
            productName: it.productName,
            unit: it.unit || 'U',
            maxQty: Math.max(0, (Number(it.quantity) || 0) - (Number(it.returnedQuantity) || 0)),
            unitPrice: it.unitPrice,
          })),
        }));
    }
    return invoices
      .filter((inv) => (inv.documentType || 'facture') === 'facture')
      .map((inv) => ({
        id: inv.id,
        label: `${inv.invoiceNumber} · ${inv.saleDate} · ${inv.customerName || t.posWalkInShort}`,
        items:
          inv.items && inv.items.length > 0
            ? inv.items.map((it) => ({
                productId: it.productId,
                productCode: it.productCode,
                productName: it.productName,
                unit: 'U',
                maxQty: it.quantity,
                unitPrice: it.unitPrice,
              }))
            : [
                {
                  productId: inv.productId,
                  productCode: inv.productCode,
                  productName: inv.productName,
                  unit: 'U',
                  maxQty: inv.quantity,
                  unitPrice: inv.unitPrice,
                },
              ],
      }));
  }, [retType, invoices, creditSlips, t.posWalkInShort]);

  const selectedReturnSource = returnSourceOptions.find((o) => o.id === retSourceId) || null;

  const matchingConvertSlips = useMemo(() => {
    if (!convertCustId) return [];
    return creditSlips.filter((s) => {
      if (s.customerId !== convertCustId || s.convertedInvoiceId) return false;
      const d = (s.slipDate || '').slice(0, 10);
      if (convertStartDate && d < convertStartDate) return false;
      if (convertEndDate && d > convertEndDate) return false;
      return true;
    });
  }, [creditSlips, convertCustId, convertStartDate, convertEndDate]);

  if (activeModal === 'none') return null;

  const inputClass =
    'min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]';

  // --- Handlers ---
  const handleSaveBcss = async (andPrint: boolean) => {
    const valid = bcssLines
      .map((l) => {
        const q = Math.max(0, Number(l.qnt) || 0);
        const amt = convertToMad(Math.max(0, Number(l.amount) || 0), currency);
        return {
          quantity: q,
          designation: l.designation.trim(),
          amount: amt,
          total: Math.round(q * amt * 100) / 100,
        };
      })
      .filter((x) => x.designation && x.quantity > 0);
    if (valid.length === 0) {
      setErrorMsg(
        isAr
          ? 'أدخل سطراً واحداً على الأقل.'
          : isEn
          ? 'Enter at least one valid line.'
          : isEs
          ? 'Introduzca al menos una línea válida.'
          : 'Saisissez au moins une ligne valide.'
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const created = await onCreateCashVoucher({
        bcssNumber: nextBcssNumber,
        voucherDate: bcssDate,
        direction: bcssDirection,
        category: bcssCategory,
        items: valid,
        notes: bcssNotes.trim(),
      });
      onNotify?.(t.cashVoucherSavedToast, 'success');
      if (andPrint) await printCashVoucherDocument(created, shopSettings, currency, lang);
      setBcssLines([{ qnt: '1', designation: '', amount: '0' }]);
      setBcssNotes('');
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBcrt = async (andPrint: boolean) => {
    if (!bcrtCustomerId) {
      setErrorMsg(t.creditSlipOnlyAuthorizedHint);
      return;
    }
    const valid = bcrtLines
      .map((l) => ({
        productId: l.productId,
        unit: l.unit.trim() || 'U',
        quantity: Math.max(1, Math.floor(Number(l.quantity) || 0)),
        unitPrice: convertToMad(Math.max(0, Number(l.unitPrice) || 0), currency),
      }))
      .filter((l) => l.productId && l.quantity > 0);
    if (valid.length === 0) {
      setErrorMsg(
        isAr
          ? 'اختر منتجاً واحداً على الأقل.'
          : isEn
          ? 'Select at least one item.'
          : isEs
          ? 'Seleccione al menos un artículo.'
          : 'Sélectionnez au moins un article.'
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const created = await onCreateCreditSlip({
        bcrtNumber: nextBcrtNumber,
        slipDate: bcrtDate,
        clientOrderNumber: bcrtClientOrderNo.trim(),
        customerId: bcrtCustomerId,
        items: valid,
        notes: bcrtNotes.trim(),
      });
      onNotify?.(t.creditSlipSavedToast, 'success');
      if (andPrint) await printCreditSlipDocument(created, shopSettings, currency, lang);
      setBcrtLines([{ productId: '', unit: 'U', quantity: '1', unitPrice: '0' }]);
      setBcrtClientOrderNo('');
      setBcrtNotes('');
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const convertCustomerObj = useMemo(
    () => customers.find((c) => c.id === convertCustId) || null,
    [customers, convertCustId]
  );

  const convertTotalMad = useMemo(
    () =>
      matchingConvertSlips.reduce(
        (s, b) => s + Math.max(0, b.totalAmount - (b.returnedAmount || 0)),
        0
      ),
    [matchingConvertSlips]
  );

  const convertInstrumentReq = useMemo(
    () =>
      extractPortfolioInstrumentRequests({
        paymentMethod: convertPaymentMethod,
        totalAmountMad: convertTotalMad,
        drafts: convertInstrumentDrafts,
        direction: 'incoming',
        defaultHolder: convertCustomerObj?.name || '',
        defaultPhone: convertCustomerObj?.phone || '',
        defaultDate: getLocalDateIso(),
      }),
    [convertPaymentMethod, convertTotalMad, convertInstrumentDrafts, convertCustomerObj]
  );

  const handleConvertSelectedSlips = async () => {
    if (!convertCustId || matchingConvertSlips.length === 0) return;
    const validation = validatePortfolioInstrumentsInput(convertInstrumentReq.instruments);
    if (!validation.ok) {
      setErrorMsg(
        `${t.portfolioValidationRequired} ${
          validation.missingType === 'check'
            ? t.portfolioTypeCheck
            : t.portfolioTypeBillOfExchange
        }`
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const fac = await onConvertCreditSlipsToInvoice({
        customerId: convertCustId,
        startDate: convertStartDate || undefined,
        endDate: convertEndDate || undefined,
        creditSlipIds: matchingConvertSlips.map((s) => s.id),
        paymentMethod: convertPaymentMethod,
        paymentInstruments:
          convertInstrumentReq.instruments.length > 0
            ? convertInstrumentReq.instruments
            : undefined,
      });
      onNotify?.(`${t.posConvertedToInvoiceToast} ${fac.invoiceNumber}`, 'success');
      if (convertInstrumentReq.instruments.length > 0) {
        onNotify?.(t.portfolioAutoSavedToast, 'success');
      }
      setConvertPaymentMethod('cash');
      setConvertInstrumentDrafts(createEmptyInstrumentDraftMap(getLocalDateIso()));
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDevis = async (andPrint: boolean) => {
    const valid = quoteLines
      .map((l) => {
        const q = Math.max(1, Math.floor(Number(l.quantity) || 0));
        const upMad = convertToMad(Math.max(0, Number(l.unitPrice) || 0), currency);
        const disc = Math.min(100, Math.max(0, Number(l.discountPercent) || 0));
        return {
          productId: l.productId || undefined,
          productCode: l.productCode || undefined,
          productName: l.productName.trim(),
          unit: l.unit.trim() || 'U',
          quantity: q,
          unitPrice: upMad,
          discountPercent: disc,
          totalPrice: Math.round(q * upMad * (1 - disc / 100) * 100) / 100,
        };
      })
      .filter((x) => x.productName && x.quantity > 0);
    if (valid.length === 0) {
      setErrorMsg(
        isAr
          ? 'أضف منتجاً واحداً على الأقل.'
          : isEn
          ? 'Add at least one item.'
          : isEs
          ? 'Añada al menos un artículo.'
          : 'Ajoutez au moins un article.'
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const created = await onCreateSalesQuote({
        quoteNumber: nextDevisNumber,
        quoteDate,
        customerId: quoteCustomerId || undefined,
        customerName: quoteCustomerName.trim() || t.posWalkInShort,
        customerAddress: quoteCustomerAddress.trim(),
        customerPhone: quoteCustomerPhone.trim(),
        items: valid,
        notes: quoteNotes.trim(),
      });
      onNotify?.(t.devisSavedToast, 'success');
      if (andPrint) await printSalesQuoteDocument(created, shopSettings, currency, lang);
      setQuoteLines([
        { productId: '', productCode: '', productName: '', unit: 'U', quantity: '1', unitPrice: '0', discountPercent: '0' },
      ]);
      setQuoteNotes('');
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveReturn = async (andPrint: boolean) => {
    if (!selectedReturnSource) {
      setErrorMsg(
        isAr
          ? 'اختر المستند الأصلي.'
          : isEn
          ? 'Select the source document.'
          : isEs
          ? 'Seleccione el documento de origen.'
          : 'Sélectionnez le document source.'
      );
      return;
    }
    const items = selectedReturnSource.items
      .map((it) => {
        const qty = Math.min(it.maxQty, Math.max(0, Math.floor(Number(retLineQtys[it.productId] || 0))));
        return {
          productId: it.productId,
          unit: it.unit,
          quantity: qty,
          unitPrice: it.unitPrice,
        };
      })
      .filter((i) => i.quantity > 0);
    if (items.length === 0) {
      setErrorMsg(
        isAr
          ? 'حدد الكمية المرجعة.'
          : isEn
          ? 'Specify at least one quantity to return.'
          : isEs
          ? 'Indique al menos una cantidad a devolver.'
          : 'Indiquez au moins une quantité à retourner.'
      );
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const created = await onCreateReturnSlip({
        returnType: retType,
        returnDate: retDate,
        sourceDocumentId: selectedReturnSource.id,
        items,
        notes: retNotes.trim(),
      });
      onNotify?.(t.returnSavedToast, 'success');
      if (andPrint) await printReturnSlipDocument(created, shopSettings, currency, lang);
      setRetLineQtys({});
      setRetSourceId('');
      setRetNotes('');
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const quoteTotalDisplay = quoteLines.reduce((s, l) => {
    const q = Math.max(0, Number(l.quantity) || 0);
    const up = Math.max(0, Number(l.unitPrice) || 0);
    const d = Math.min(100, Math.max(0, Number(l.discountPercent) || 0));
    return s + q * up * (1 - d / 100);
  }, 0);
  const quoteTva20Display = Math.round(quoteTotalDisplay * 0.2 * 100) / 100;
  const quoteHtDisplay = Math.round((quoteTotalDisplay - quoteTva20Display) * 100) / 100;

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[65] flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[93dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DCE7E0] px-5 py-3.5 dark:border-[#1E3A2D]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
              {activeModal === 'bcss' ? (
                <Vault className="h-5 w-5" />
              ) : activeModal === 'bcrt' ? (
                <CreditCard className="h-5 w-5" />
              ) : activeModal === 'devis' ? (
                <FileText className="h-5 w-5" />
              ) : (
                <RotateCcw className="h-5 w-5" />
              )}
            </span>
            <h3 className="font-display text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {activeModal === 'bcss'
                ? t.cashVoucherTitle
                : activeModal === 'bcrt'
                ? t.creditSlipTitle
                : activeModal === 'devis'
                ? t.devisTitle
                : t.returnsTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* ==================== 1. BON DE CAISSE (BCSS) ==================== */}
          {activeModal === 'bcss' && (
            <>
              {perms.canManageCashVouchers && (
                <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {isAr ? 'التاريخ' : isEs ? 'Fecha' : 'Date'}
                      </label>
                      <input type="date" value={bcssDate} onChange={(e) => setBcssDate(e.target.value)} className={`${inputClass} tabular-nums`} />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {isAr ? 'رقم وصل الصندوق' : isEn ? 'Voucher No.' : isEs ? 'N.º BCSS' : 'N° BCSS'}
                      </label>
                      <input type="text" readOnly value={nextBcssNumber} className={`${inputClass} tabular-nums font-bold`} />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {isAr ? 'النوع' : isEn ? 'Direction' : isEs ? 'Sentido' : 'Sens'}
                      </label>
                      <select value={bcssDirection} onChange={(e) => setBcssDirection(e.target.value as CashVoucherDirection)} className={inputClass}>
                        <option value="out">{t.cashVoucherDirOut}</option>
                        <option value="in">{t.cashVoucherDirIn}</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">{t.cashVoucherCatLabel}</label>
                      <select value={bcssCategory} onChange={(e) => setBcssCategory(e.target.value as CashExpenseCategory)} className={inputClass}>
                        <option value="electricity">{expenseCategoryLabel('electricity', lang)}</option>
                        <option value="phone">{expenseCategoryLabel('phone', lang)}</option>
                        <option value="supplier">{expenseCategoryLabel('supplier', lang)}</option>
                        <option value="rent">{expenseCategoryLabel('rent', lang)}</option>
                        <option value="transport">{expenseCategoryLabel('transport', lang)}</option>
                        <option value="return">{expenseCategoryLabel('return', lang)}</option>
                        <option value="avoir">{expenseCategoryLabel('avoir', lang)}</option>
                        <option value="other">{expenseCategoryLabel('other', lang)}</option>
                      </select>
                    </div>
                  </div>

                  {/* QNT / DESIGNATION / MONTANT */}
                  {bcssLines.map((l, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input
                        type="number"
                        min="1"
                        placeholder={isAr ? 'الكمية' : isEn ? 'QTY' : isEs ? 'CANT' : 'QNT'}
                        value={l.qnt}
                        onChange={(e) => setBcssLines((p) => p.map((it, i) => (i === idx ? { ...it, qnt: e.target.value } : it)))}
                        className={`${inputClass} col-span-2 tabular-nums`}
                      />
                      <input
                        type="text"
                        placeholder={isAr ? 'التسمية' : isEn ? 'DESCRIPTION' : isEs ? 'DESCRIPCIÓN' : 'DESIGNATION'}
                        value={l.designation}
                        onChange={(e) => setBcssLines((p) => p.map((it, i) => (i === idx ? { ...it, designation: e.target.value } : it)))}
                        className={`${inputClass} col-span-6`}
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder={`${isAr ? 'المبلغ' : isEn ? 'AMOUNT' : isEs ? 'IMPORTE' : 'MONTANT'} (${currency})`}
                        value={l.amount}
                        onChange={(e) => setBcssLines((p) => p.map((it, i) => (i === idx ? { ...it, amount: e.target.value } : it)))}
                        className={`${inputClass} col-span-3 tabular-nums`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setBcssLines((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : [...p, { qnt: '1', designation: '', amount: '0' }]))
                        }
                        className="col-span-1 flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCE7E0] bg-white text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119]"
                      >
                        {bcssLines.length > 1 ? <Trash2 className="h-4 w-4 text-red-500" /> : <Plus className="h-4 w-4" />}
                      </button>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setBcssLines((p) => [...p, { qnt: '1', designation: '', amount: '0' }])}
                      className="flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{isAr ? 'سطر جديد' : isEn ? 'Add line' : isEs ? 'Añadir línea' : 'Ajouter ligne'}</span>
                    </button>
                    <div className="flex gap-2">
                      <button type="button" disabled={saving} onClick={() => void handleSaveBcss(false)} className="min-h-[42px] rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] dark:border-[#10B981] dark:text-[#34D399]">
                        <Check className="inline h-4 w-4 me-1" />{t.save}
                      </button>
                      <button type="button" disabled={saving} onClick={() => void handleSaveBcss(true)} className="min-h-[42px] rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white dark:bg-[#10B981] dark:text-[#052E1C]">
                        <Printer className="inline h-4 w-4 me-1" />{t.save} &amp; {t.reportPrintNow}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {cashVouchers.map((v) => (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="tabular-nums space-y-0.5">
                      <div>
                        <strong>{v.bcssNumber}</strong> · {v.voucherDate} · {v.direction === 'in' ? t.cashVoucherDirIn : t.cashVoucherDirOut} · {expenseCategoryLabel(v.category, lang)} ·{' '}
                        <strong className="text-[#115E3B] dark:text-[#34D399]">{formatCurrency(v.totalAmount, currency, lang)}</strong>
                      </div>
                      {(v.createdByUserName || v.branchName) && (
                        <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                          {[v.createdByUserName ? `${t.operatorLabel}: ${v.createdByUserName}` : '', v.branchName ? `${t.branchMetaLabel}: ${v.branchName}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void printCashVoucherDocument(v, shopSettings, currency, lang)} className="flex h-9 items-center gap-1 rounded-lg border border-[#DCE7E0] px-2.5 font-semibold text-[#115E3B] dark:border-[#1E3A2D] dark:text-[#34D399]">
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {perms.canDeleteRecords && (
                        <button type="button" onClick={() => void onDeleteCashVoucher(v.id)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/40 dark:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* ==================== 2. BON DE CRÉDIT (BCRT) ==================== */}
          {activeModal === 'bcrt' && (
            <>
              {perms.canManageCreditSlips && (
                <>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setBcrtTab('new')}
                      className={`min-h-[40px] rounded-xl px-4 text-xs font-bold ${bcrtTab === 'new' ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]' : 'border border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'}`}
                    >
                      {t.creditSlipButton} ({nextBcrtNumber})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBcrtTab('convert')}
                      className={`min-h-[40px] rounded-xl px-4 text-xs font-bold ${bcrtTab === 'convert' ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]' : 'border border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'}`}
                    >
                      {t.creditSlipConvertBtn}
                    </button>
                  </div>

                  {bcrtTab === 'new' ? (
                    <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                      <p className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">{t.creditSlipOnlyAuthorizedHint}</p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold">{isAr ? 'التاريخ' : isEs ? 'Fecha' : 'Date'}</label>
                          <input type="date" value={bcrtDate} onChange={(e) => setBcrtDate(e.target.value)} className={`${inputClass} tabular-nums`} />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold">{isAr ? 'رقم وصل الائتمان' : isEn ? 'Slip No.' : isEs ? 'N.º BCRT' : 'N° BCRT'}</label>
                          <input type="text" readOnly value={nextBcrtNumber} className={`${inputClass} tabular-nums font-bold`} />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold">{t.creditSlipClientBcLabel}</label>
                          <input type="text" value={bcrtClientOrderNo} onChange={(e) => setBcrtClientOrderNo(e.target.value)} placeholder={isAr ? 'طلب العميل...' : isEn ? 'Client PO...' : isEs ? 'Pedido cliente...' : 'BC client...'} className={inputClass} />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold">
                          {t.posCustomerLabel} ({isAr ? 'ائتمان معتمد' : isEn ? 'Credit authorized' : isEs ? 'Crédito autorizado' : 'Crédit autorisé'}) *
                        </label>
                        <select value={bcrtCustomerId} onChange={(e) => setBcrtCustomerId(e.target.value)} className={inputClass}>
                          <option value="">{isAr ? '— اختر عميلاً —' : isEn ? '— Select an authorized customer —' : isEs ? '— Seleccionar un cliente autorizado —' : '— Choisir un client autorisé —'}</option>
                          {creditAuthorizedCustomers.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} · {c.name} {c.phone ? `(${c.phone})` : ''} {c.address ? `— ${c.address}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {bcrtLines.map((l, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-2">
                          <select
                            value={l.productId}
                            onChange={(e) => {
                              const p = products.find((x) => x.id === e.target.value);
                              setBcrtLines((prev) =>
                                prev.map((it, i) =>
                                  i !== idx ? it : p ? { ...it, productId: p.id, unitPrice: String(convertFromMad(p.sellingPrice, currency)) } : { ...it, productId: '' }
                                )
                              );
                            }}
                            className={`${inputClass} col-span-6`}
                          >
                            <option value="">{isAr ? 'اختر منتجاً...' : isEn ? 'Select an item...' : isEs ? 'Seleccionar un artículo...' : 'Choisir un article...'}</option>
                            {products.filter((p) => (Number(p.quantity) || 0) > 0).map((p) => (
                              <option key={p.id} value={p.id}>{p.code} · {p.name} ({p.quantity})</option>
                            ))}
                          </select>
                          <input type="text" value={l.unit} onChange={(e) => setBcrtLines((p) => p.map((it, i) => (i === idx ? { ...it, unit: e.target.value } : it)))} placeholder="U" className={`${inputClass} col-span-1`} />
                          <input type="number" min="1" value={l.quantity} onChange={(e) => setBcrtLines((p) => p.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it)))} className={`${inputClass} col-span-2 tabular-nums`} />
                          <input type="number" min="0" step="any" value={l.unitPrice} onChange={(e) => setBcrtLines((p) => p.map((it, i) => (i === idx ? { ...it, unitPrice: e.target.value } : it)))} className={`${inputClass} col-span-2 tabular-nums`} />
                          <button
                            type="button"
                            onClick={() => setBcrtLines((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : [...p, { productId: '', unit: 'U', quantity: '1', unitPrice: '0' }]))}
                            className="col-span-1 flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCE7E0] bg-white dark:border-[#1E3A2D] dark:bg-[#0F2119]"
                          >
                            {bcrtLines.length > 1 ? <Trash2 className="h-4 w-4 text-red-500" /> : <Plus className="h-4 w-4" />}
                          </button>
                        </div>
                      ))}

                      <div className="flex justify-end gap-2">
                        <button type="button" disabled={saving} onClick={() => void handleSaveBcrt(false)} className="min-h-[42px] rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] dark:border-[#10B981] dark:text-[#34D399]">
                          <Check className="inline h-4 w-4 me-1" />{t.save}
                        </button>
                        <button type="button" disabled={saving} onClick={() => void handleSaveBcrt(true)} className="min-h-[42px] rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white dark:bg-[#10B981] dark:text-[#052E1C]">
                          <Printer className="inline h-4 w-4 me-1" />{t.save} &amp; {t.reportPrintNow}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <select
                          value={convertCustId}
                          onChange={(e) => {
                            const cid = e.target.value;
                            setConvertCustId(cid);
                            const found = customers.find((c) => c.id === cid);
                            setConvertInstrumentDrafts(
                              createEmptyInstrumentDraftMap(
                                getLocalDateIso(),
                                found?.name || '',
                                found?.phone || ''
                              )
                            );
                          }}
                          className={inputClass}
                        >
                          <option value="">{isAr ? '— اختر عميلاً —' : isEn ? '— Credit customer —' : isEs ? '— Cliente crédito —' : '— Client crédit —'}</option>
                          {creditAuthorizedCustomers.map((c) => (
                            <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                          ))}
                        </select>
                        <input type="date" value={convertStartDate} onChange={(e) => setConvertStartDate(e.target.value)} className={`${inputClass} tabular-nums`} />
                        <input type="date" value={convertEndDate} onChange={(e) => setConvertEndDate(e.target.value)} className={`${inputClass} tabular-nums`} />
                        <select
                          value={convertPaymentMethod}
                          onChange={(e) => {
                            setConvertPaymentMethod(e.target.value as PurchasePaymentMethod);
                            setErrorMsg('');
                          }}
                          className={inputClass}
                        >
                          <option value="cash">{t.paymentCash}</option>
                          <option value="transfer">{t.paymentTransfer}</option>
                          <option value="check">{t.paymentCheck}</option>
                          <option value="bill_of_exchange">{t.paymentBillOfExchange}</option>
                          <option value="card">{t.paymentCard}</option>
                          <option value="credit">{t.paymentCredit}</option>
                          <option value="other">{t.paymentOther}</option>
                        </select>
                      </div>

                      {convertInstrumentReq.activeTypes.length > 0 && (
                        <PortfolioInstrumentFields
                          lang={lang}
                          currency={currency}
                          direction="incoming"
                          activeTypes={convertInstrumentReq.activeTypes}
                          drafts={convertInstrumentDrafts}
                          onChangeDraft={(type, field: keyof PortfolioInstrumentDraft, value) => {
                            setConvertInstrumentDrafts((prev) => ({
                              ...prev,
                              [type]: {
                                ...prev[type],
                                [field]: value,
                              },
                            }));
                          }}
                        />
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                        <span>
                          {isAr ? 'الأوصول الموجودة:' : isEn ? 'Slips found:' : isEs ? 'Albaranes encontrados:' : 'Bons trouvés:'}{' '}
                          <strong>{formatNumber(matchingConvertSlips.length, lang)}</strong> ·{' '}
                          {isAr ? 'الصافي للفوترة:' : isEn ? 'Net to invoice:' : isEs ? 'Neto a facturar:' : 'Net à facturer:'}{' '}
                          <strong className="text-[#115E3B] dark:text-[#34D399]">
                            {formatCurrency(convertTotalMad, currency, lang)}
                          </strong>
                        </span>
                        <button
                          type="button"
                          disabled={saving || matchingConvertSlips.length === 0}
                          onClick={() => void handleConvertSelectedSlips()}
                          className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white disabled:opacity-50 dark:bg-[#10B981] dark:text-[#052E1C]"
                        >
                          <FileCheck2 className="h-4 w-4" />
                          <span>{t.creditSlipConvertBtn}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="space-y-2">
                {creditSlips.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="tabular-nums space-y-0.5">
                      <div>
                        <strong>{s.bcrtNumber}</strong> · {s.slipDate} · {s.customerName} · Net:{' '}
                        <strong className="text-[#115E3B] dark:text-[#34D399]">{formatCurrency(Math.max(0, s.totalAmount - (s.returnedAmount || 0)), currency, lang)}</strong>
                        {s.convertedInvoiceNumber ? ` · → ${s.convertedInvoiceNumber}` : ''}
                      </div>
                      {(s.createdByUserName || s.branchName) && (
                        <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                          {[s.createdByUserName ? `${t.operatorLabel}: ${s.createdByUserName}` : '', s.branchName ? `${t.branchMetaLabel}: ${s.branchName}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void printCreditSlipDocument(s, shopSettings, currency, lang)} className="flex h-9 items-center gap-1 rounded-lg border border-[#DCE7E0] px-2.5 text-[#115E3B] dark:border-[#1E3A2D] dark:text-[#34D399]">
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {perms.canDeleteRecords && (
                        <button type="button" onClick={() => void onDeleteCreditSlip(s.id)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/40 dark:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* ==================== 3. DEVIS (D) ==================== */}
          {activeModal === 'devis' && (
            <>
              {perms.canManageQuotes && (
                <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} className={`${inputClass} tabular-nums`} />
                    <input type="text" readOnly value={nextDevisNumber} className={`${inputClass} tabular-nums font-bold`} />
                    <select
                      value={quoteCustomerId}
                      onChange={(e) => {
                        const c = customers.find((x) => x.id === e.target.value);
                        setQuoteCustomerId(e.target.value);
                        if (c) {
                          setQuoteCustomerName(c.name);
                          setQuoteCustomerAddress(c.address || c.city || '');
                          setQuoteCustomerPhone(c.phone || '');
                        }
                      }}
                      className={inputClass}
                    >
                      <option value="">{t.posWalkInShort}</option>
                      {customers.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input type="text" value={quoteCustomerName} onChange={(e) => setQuoteCustomerName(e.target.value)} placeholder={t.customerNameLabel} className={inputClass} />
                    <input type="text" value={quoteCustomerAddress} onChange={(e) => setQuoteCustomerAddress(e.target.value)} placeholder={t.posCustomerAddressLabel} className={inputClass} />
                    <input type="text" value={quoteCustomerPhone} onChange={(e) => setQuoteCustomerPhone(e.target.value)} placeholder={t.customerPhoneLabel} className={inputClass} />
                  </div>

                  {quoteLines.map((l, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <select
                        value={l.productId}
                        onChange={(e) => {
                          const p = products.find((x) => x.id === e.target.value);
                          setQuoteLines((prev) =>
                            prev.map((it, i) =>
                              i !== idx ? it : p ? { ...it, productId: p.id, productCode: p.code, productName: p.name, unitPrice: String(convertFromMad(p.sellingPrice, currency)) } : { ...it, productId: '' }
                            )
                          );
                        }}
                        className={`${inputClass} col-span-4`}
                      >
                        <option value="">{isAr ? '— منتج —' : isEn ? '— Select item —' : isEs ? '— Elegir artículo —' : '— Choisir article —'}</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                      </select>
                      <input type="text" value={l.productName} onChange={(e) => setQuoteLines((p) => p.map((it, i) => (i === idx ? { ...it, productName: e.target.value } : it)))} placeholder={isAr ? 'المنتج *' : isEn ? 'Item *' : isEs ? 'Artículo *' : 'Article *'} className={`${inputClass} col-span-3`} />
                      <input type="number" min="1" value={l.quantity} onChange={(e) => setQuoteLines((p) => p.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it)))} className={`${inputClass} col-span-2 tabular-nums`} />
                      <input type="number" min="0" step="any" value={l.unitPrice} onChange={(e) => setQuoteLines((p) => p.map((it, i) => (i === idx ? { ...it, unitPrice: e.target.value } : it)))} className={`${inputClass} col-span-2 tabular-nums`} />
                      <button
                        type="button"
                        onClick={() => setQuoteLines((p) => (p.length > 1 ? p.filter((_, i) => i !== idx) : [...p, { productId: '', productCode: '', productName: '', unit: 'U', quantity: '1', unitPrice: '0', discountPercent: '0' }]))}
                        className="col-span-1 flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCE7E0] bg-white dark:border-[#1E3A2D] dark:bg-[#0F2119]"
                      >
                        {quoteLines.length > 1 ? <Trash2 className="h-4 w-4 text-red-500" /> : <Plus className="h-4 w-4" />}
                      </button>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE7E0] pt-2 text-xs tabular-nums dark:border-[#1E3A2D]">
                    <div className="space-y-0.5 text-[#335947] dark:text-[#9EC0AE]">
                      <div>{isAr ? 'الضريبة 20% =' : isEn ? 'TOTAL VAT 20% =' : isEs ? 'TOTAL IVA 20 % =' : 'TOTAL T.V.A. 20 % ='} <strong>{formatCurrency(convertToMad(quoteTva20Display, currency), currency, lang)}</strong></div>
                      <div>{isAr ? 'المجموع بدون ضريبة =' : isEn ? 'TOTAL EXCL. TAX =' : isEs ? 'TOTAL BASE IMP. =' : 'TOTAL H.T. ='} <strong>{formatCurrency(convertToMad(quoteHtDisplay, currency), currency, lang)}</strong></div>
                      <div className="text-sm font-extrabold text-[#115E3B] dark:text-[#34D399]">
                        {isAr ? 'المجموع الإجمالي =' : isEn ? 'GRAND TOTAL =' : isEs ? 'TOTAL GENERAL =' : 'TOTAL GÉNÉRAL ='} {formatCurrency(convertToMad(quoteTotalDisplay, currency), currency, lang)}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={saving} onClick={() => void handleSaveDevis(false)} className="min-h-[42px] rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] dark:border-[#10B981] dark:text-[#34D399]">
                        <Check className="inline h-4 w-4 me-1" />{t.save}
                      </button>
                      <button type="button" disabled={saving} onClick={() => void handleSaveDevis(true)} className="min-h-[42px] rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white dark:bg-[#10B981] dark:text-[#052E1C]">
                        <Printer className="inline h-4 w-4 me-1" />{t.save} &amp; {t.reportPrintNow}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {salesQuotes.map((q) => (
                  <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="tabular-nums space-y-0.5">
                      <div>
                        <strong>{q.quoteNumber}</strong> · {q.quoteDate} · {q.customerName || t.posWalkInShort} ·{' '}
                        <strong className="text-[#115E3B] dark:text-[#34D399]">{formatCurrency(q.totalPrice, currency, lang)}</strong>
                      </div>
                      {(q.createdByUserName || q.branchName) && (
                        <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                          {[q.createdByUserName ? `${t.operatorLabel}: ${q.createdByUserName}` : '', q.branchName ? `${t.branchMetaLabel}: ${q.branchName}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void printSalesQuoteDocument(q, shopSettings, currency, lang)} className="flex h-9 items-center gap-1 rounded-lg border border-[#DCE7E0] px-2.5 text-[#115E3B] dark:border-[#1E3A2D] dark:text-[#34D399]">
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {perms.canDeleteRecords && (
                        <button type="button" onClick={() => void onDeleteSalesQuote(q.id)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/40 dark:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* ==================== 4. RETOUR / RETOUR CREDIT / AVOIR ==================== */}
          {activeModal === 'retour' && (
            <>
              {perms.canManageReturns && (
                <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        ['retour', t.returnTypeRetour],
                        ['retour_credit', t.returnTypeRetourCredit],
                        ['avoir', t.returnTypeAvoir],
                      ] as const
                    ).map(([rt, label]) => (
                      <button
                        key={rt}
                        type="button"
                        onClick={() => {
                          setRetType(rt);
                          setRetSourceId('');
                          setRetLineQtys({});
                        }}
                        className={`min-h-[40px] rounded-xl px-3 text-xs font-bold ${retType === rt ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]' : 'border border-[#DCE7E0] bg-white text-[#335947] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input type="date" value={retDate} onChange={(e) => setRetDate(e.target.value)} className={`${inputClass} tabular-nums`} />
                    <input type="text" readOnly value={nextReturnNumber} className={`${inputClass} tabular-nums font-bold`} />
                    <select
                      value={retSourceId}
                      onChange={(e) => {
                        setRetSourceId(e.target.value);
                        setRetLineQtys({});
                      }}
                      className={inputClass}
                    >
                      <option value="">{isAr ? '— اختر المستند الأصلي —' : isEn ? '— Select source document —' : isEs ? '— Seleccionar documento de origen —' : '— Choisir document source —'}</option>
                      {returnSourceOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </div>

                  {selectedReturnSource && (
                    <div className="space-y-2 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                      {selectedReturnSource.items.map((it) => (
                        <div key={it.productId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span>
                            <strong>{it.productCode}</strong> · {it.productName} (Max: {it.maxQty} · {formatCurrency(it.unitPrice, currency, lang)})
                          </span>
                          <input
                            type="number"
                            min="0"
                            max={it.maxQty}
                            value={retLineQtys[it.productId] ?? ''}
                            onChange={(e) => setRetLineQtys((p) => ({ ...p, [it.productId]: e.target.value }))}
                            placeholder="0"
                            className={`${inputClass} w-24 tabular-nums`}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <button type="button" disabled={saving} onClick={() => void handleSaveReturn(false)} className="min-h-[42px] rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] dark:border-[#10B981] dark:text-[#34D399]">
                      <Check className="inline h-4 w-4 me-1" />{t.save}
                    </button>
                    <button type="button" disabled={saving} onClick={() => void handleSaveReturn(true)} className="min-h-[42px] rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white dark:bg-[#10B981] dark:text-[#052E1C]">
                      <Printer className="inline h-4 w-4 me-1" />{t.save} &amp; {t.reportPrintNow}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {returnSlips.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white p-3 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                    <div className="tabular-nums space-y-0.5">
                      <div>
                        <strong>{r.returnNumber}</strong> ({r.returnType.toUpperCase()}) · {r.returnDate} · ← {r.sourceDocumentNumber} ·{' '}
                        <strong className="text-[#115E3B] dark:text-[#34D399]">{formatCurrency(r.totalAmount, currency, lang)}</strong>
                      </div>
                      {(r.createdByUserName || r.branchName) && (
                        <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                          {[r.createdByUserName ? `${t.operatorLabel}: ${r.createdByUserName}` : '', r.branchName ? `${t.branchMetaLabel}: ${r.branchName}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void printReturnSlipDocument(r, shopSettings, currency, lang)} className="flex h-9 items-center gap-1 rounded-lg border border-[#DCE7E0] px-2.5 text-[#115E3B] dark:border-[#1E3A2D] dark:text-[#34D399]">
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {perms.canDeleteRecords && (
                        <button type="button" onClick={() => void onDeleteReturnSlip(r.id)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 text-red-600 dark:border-red-900/40 dark:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
