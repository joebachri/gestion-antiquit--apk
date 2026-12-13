import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CreditCard,
  Edit3,
  ExternalLink,
  Facebook,
  FileCheck2,
  FileSpreadsheet,
  Globe,
  Images,
  Instagram,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  QrCode,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CardTerminalDetails,
  Customer,
  CustomerCreditTransactionPayload,
  CustomerGalleryPayload,
  CustomerPurchase,
  CustomerPurchasePayload,
  Language,
  PaymentInstrumentType,
  PosInvoice,
  PosPaymentSplit,
  PosSalePayload,
  Product,
  PurchasePaymentMethod,
  ShopSettings,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { convertFromMad, convertToMad } from '../utils/currency';
import {
  formatCardSummaryLine,
  isCardPaymentComplete,
  sanitizeCardDetails,
} from '../utils/cardPayment';
import {
  computeCustomerCreditStats,
  formatCreditLimitAlertMessage,
  getPurchaseCreditMad,
} from '../utils/creditWallet';
import { getCustomerWhatsAppUrl, getPhoneTelHref } from '../utils/phone';
import {
  createEmptyInstrumentDraftMap,
  extractPortfolioInstrumentRequests,
  getLocalDateIso,
  hydrateInstrumentDraftMap,
  validatePortfolioInstrumentsInput,
  type PortfolioInstrumentDraft,
  type PortfolioInstrumentDraftMap,
} from '../utils/portfolio';
import {
  formatSocialDisplayLabel,
  getCustomerFacebookUrl,
  getCustomerInstagramUrl,
  getCustomerWebsiteUrl,
} from '../utils/socialLinks';
import { CardPaymentModal } from './CardPaymentModal';
import { CardPaymentSummaryBanner } from './CardPaymentSummaryBanner';
import { getCustomerCategoryLabel } from './CustomerFormModal';
import { CustomerGallerySection } from './CustomerGallerySection';
import { PortfolioInstrumentFields } from './PortfolioInstrumentFields';

interface DraftPurchaseItem {
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  unitPriceDisplay: number;
}

interface CustomerDetailModalProps {
  customer: Customer | null;
  lang: Language;
  currency: string;
  products: Product[];
  shopSettings?: Partial<ShopSettings>;
  initialAddPurchase?: boolean;
  initialTab?: 'purchases' | 'gallery' | 'credit';
  onClose: () => void;
  onEditProfile: (customer: Customer) => void;
  onExportCustomerExcel: (customer: Customer) => void;
  onSavePurchase: (
    customerId: string,
    payload: CustomerPurchasePayload,
    editingPurchaseId?: string
  ) => Promise<void>;
  onCreateMultiSale?: (payload: PosSalePayload) => Promise<PosInvoice | null>;
  onPrintInvoice?: (invoice: PosInvoice, isCopy: boolean) => Promise<void>;
  onDeletePurchase: (customerId: string, purchaseId: string) => Promise<void>;
  onSaveCreditTransaction?: (
    customerId: string,
    payload: CustomerCreditTransactionPayload
  ) => Promise<void>;
  onDeleteCreditTransaction?: (customerId: string, txId: string) => Promise<void>;
  onSaveGalleryImages: (customerId: string, items: CustomerGalleryPayload[]) => Promise<void>;
  onDeleteGalleryImage: (customerId: string, imageId: string) => Promise<void>;
  onOpenQrSellForCustomer?: (customer: Customer) => void;
  onNotify?: (message: string, tone?: 'success' | 'warning') => void;
}

const SPLIT_METHODS: Array<Exclude<PurchasePaymentMethod, 'mixed'>> = [
  'cash',
  'transfer',
  'check',
  'bill_of_exchange',
  'card',
  'wafacash',
  'cashplus',
  'chaabicash',
  'baridcash',
  'damancash',
  'credit',
  'other',
];

const PAYMENT_METHODS: PurchasePaymentMethod[] = [...SPLIT_METHODS, 'mixed'];

export function getPaymentMethodLabel(method: PurchasePaymentMethod, lang: Language): string {
  const t = translations[lang];
  if (method === 'cash') return t.paymentCash;
  if (method === 'transfer') return t.paymentTransfer;
  if (method === 'check') return t.paymentCheck;
  if (method === 'bill_of_exchange') return t.paymentBillOfExchange;
  if (method === 'card') return t.paymentCard;
  if (method === 'wafacash') return t.paymentWafacash;
  if (method === 'cashplus') return t.paymentCashplus;
  if (method === 'chaabicash') return t.paymentChaabicash;
  if (method === 'baridcash') return t.paymentBaridcash;
  if (method === 'damancash') return t.paymentDamancash;
  if (method === 'credit') return t.paymentCredit;
  if (method === 'mixed') return t.paymentMixedShort;
  return t.paymentOther;
}

export function CustomerDetailModal({
  customer,
  lang,
  currency,
  products,
  shopSettings,
  initialAddPurchase = false,
  initialTab = 'purchases',
  onClose,
  onEditProfile,
  onExportCustomerExcel,
  onSavePurchase,
  onCreateMultiSale,
  onPrintInvoice,
  onDeletePurchase,
  onSaveCreditTransaction,
  onDeleteCreditTransaction,
  onSaveGalleryImages,
  onDeleteGalleryImage,
  onOpenQrSellForCustomer,
  onNotify,
}: CustomerDetailModalProps) {
  const t = translations[lang];
  const [activeSection, setActiveSection] = useState<'purchases' | 'gallery' | 'credit'>(initialTab);
  const [formOpen, setFormOpen] = useState(false);
  const [purchaseMethod, setPurchaseMethod] = useState<'manual' | 'qr'>('manual');
  const [editingPurchase, setEditingPurchase] = useState<CustomerPurchase | null>(null);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [productCode, setProductCode] = useState('');
  const [productName, setProductName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>('cash');
  const [purchaseSplitAmounts, setPurchaseSplitAmounts] = useState<Record<string, string>>({});
  const [instrumentDrafts, setInstrumentDrafts] = useState<PortfolioInstrumentDraftMap>(() =>
    createEmptyInstrumentDraftMap()
  );
  const [cardDetails, setCardDetails] = useState<CardTerminalDetails | undefined>(undefined);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [draftItems, setDraftItems] = useState<DraftPurchaseItem[]>([]);
  const [lastMultiInvoice, setLastMultiInvoice] = useState<PosInvoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pendingDeletePurchaseId, setPendingDeletePurchaseId] = useState<string | null>(null);

  // Credit Wallet loan / repayment form state
  const [creditTxType, setCreditTxType] = useState<'loan' | 'repayment'>('loan');
  const [creditTxAmount, setCreditTxAmount] = useState('');
  const [creditTxDate, setCreditTxDate] = useState(() => getLocalDateIso());
  const [creditTxPaymentMethod, setCreditTxPaymentMethod] = useState<PurchasePaymentMethod>('cash');
  const [creditTxInstrumentDrafts, setCreditTxInstrumentDrafts] =
    useState<PortfolioInstrumentDraftMap>(() => createEmptyInstrumentDraftMap());
  const [creditTxReference, setCreditTxReference] = useState('');
  const [creditTxNotes, setCreditTxNotes] = useState('');
  const [savingCreditTx, setSavingCreditTx] = useState(false);
  const [creditTxError, setCreditTxError] = useState('');
  const [pendingDeleteCreditTxId, setPendingDeleteCreditTxId] = useState<string | null>(null);

  const resetPurchaseForm = (targetCustomer = customer) => {
    const today = getLocalDateIso();
    setEditingPurchase(null);
    setPurchaseMethod('manual');
    setSelectedProductId('');
    setProductCode('');
    setProductName('');
    setQuantity('1');
    setUnitPrice('');
    setPurchaseDate(today);
    setPaymentMethod('cash');
    setPurchaseSplitAmounts({});
    setInstrumentDrafts(
      createEmptyInstrumentDraftMap(
        today,
        targetCustomer?.name || '',
        targetCustomer?.phone || ''
      )
    );
    setCardDetails(undefined);
    setCardModalOpen(false);
    setNotes('');
    setDraftItems([]);
    setError('');
  };

  useEffect(() => {
    if (!customer) {
      setFormOpen(false);
      setPendingDeletePurchaseId(null);
      setPendingDeleteCreditTxId(null);
      setLastMultiInvoice(null);
      return;
    }
    const today = getLocalDateIso();
    setPendingDeletePurchaseId(null);
    setPendingDeleteCreditTxId(null);
    setLastMultiInvoice(null);
    setCreditTxError('');
    setCreditTxAmount('');
    setCreditTxPaymentMethod('cash');
    setCreditTxInstrumentDrafts(
      createEmptyInstrumentDraftMap(today, customer.name || '', customer.phone || '')
    );
    setCreditTxReference('');
    setCreditTxNotes('');
    resetPurchaseForm(customer);
    const shouldOpenPurchase = Boolean(initialAddPurchase);
    setFormOpen(shouldOpenPurchase);
    setActiveSection(shouldOpenPurchase ? 'purchases' : initialTab);
  }, [customer?.id, initialAddPurchase, initialTab]);

  if (!customer) return null;

  const purchases = customer.purchases || [];
  const gallery = customer.gallery || [];
  const creditTransactions = customer.creditTransactions || [];
  const totalSpentMad = purchases.reduce((sum, p) => sum + (Number(p.totalPrice) || 0), 0);
  const creditStats = computeCustomerCreditStats(customer);

  const handleChangePurchaseInstrumentDraft = (
    type: PaymentInstrumentType,
    field: keyof PortfolioInstrumentDraft,
    value: string
  ) => {
    setInstrumentDrafts((prev) => ({
      ...prev,
      [type]: {
        ...prev[type],
        [field]: value,
      },
    }));
  };

  const handleChangeCreditTxInstrumentDraft = (
    type: PaymentInstrumentType,
    field: keyof PortfolioInstrumentDraft,
    value: string
  ) => {
    setCreditTxInstrumentDrafts((prev) => ({
      ...prev,
      [type]: {
        ...prev[type],
        [field]: value,
      },
    }));
  };

  const handleSelectInventoryProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    if (!prodId) return;
    const match = products.find((p) => p.id === prodId);
    if (!match) return;
    setProductCode(match.code);
    setProductName(match.name);
    setUnitPrice(String(convertFromMad(match.sellingPrice, currency)));
  };

  const handleStartEditPurchase = (purchase: CustomerPurchase) => {
    const fallbackDate = purchase.purchaseDate || getLocalDateIso();
    setEditingPurchase(purchase);
    setPurchaseMethod('manual');
    setSelectedProductId(purchase.productId || '');
    setProductCode(purchase.productCode || '');
    setProductName(purchase.productName);
    setQuantity(String(purchase.quantity || 1));
    setUnitPrice(String(convertFromMad(purchase.unitPrice, currency)));
    setPurchaseDate(fallbackDate);
    setPaymentMethod(purchase.paymentMethod || 'cash');
    const nextSplits: Record<string, string> = {};
    if (Array.isArray(purchase.paymentBreakdown)) {
      for (const sp of purchase.paymentBreakdown) {
        const amtDisplay = convertFromMad(Number(sp.amount) || 0, currency);
        if (amtDisplay > 0) {
          nextSplits[sp.method] = String(Math.round(amtDisplay * 100) / 100);
        }
      }
    }
    setPurchaseSplitAmounts(nextSplits);
    setInstrumentDrafts(
      hydrateInstrumentDraftMap(
        purchase.paymentInstruments,
        fallbackDate,
        customer.name,
        customer.phone || ''
      )
    );
    setCardDetails(purchase.cardDetails ? sanitizeCardDetails(purchase.cardDetails) : undefined);
    setCardModalOpen(false);
    setNotes(purchase.notes || '');
    setError('');
    setFormOpen(true);
  };

  const handleAddDraftItem = () => {
    if (!productName.trim()) {
      setError(t.purchaseValidationNameRequired);
      return;
    }
    const qtyNum = Math.max(1, Math.floor(Number(quantity) || 1));
    const displayUnitPrice = Math.max(0, Number(unitPrice) || 0);
    setDraftItems((prev) => [
      ...prev,
      {
        productId: selectedProductId,
        productCode: productCode.trim(),
        productName: productName.trim(),
        quantity: qtyNum,
        unitPriceDisplay: displayUnitPrice,
      },
    ]);
    setSelectedProductId('');
    setProductCode('');
    setProductName('');
    setQuantity('1');
    setUnitPrice('');
    setError('');
  };

  const handleRemoveDraftItem = (idx: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveDate = purchaseDate || getLocalDateIso();
    const cleanCardDetails = cardDetails ? sanitizeCardDetails(cardDetails) : undefined;

    if (editingPurchase && !productName.trim()) {
      setError(t.purchaseValidationNameRequired);
      return;
    }

    const itemsToProcess: DraftPurchaseItem[] = editingPurchase ? [] : [...draftItems];
    if (!editingPurchase && productName.trim()) {
      itemsToProcess.push({
        productId: selectedProductId,
        productCode: productCode.trim(),
        productName: productName.trim(),
        quantity: Math.max(1, Math.floor(Number(quantity) || 1)),
        unitPriceDisplay: Math.max(0, Number(unitPrice) || 0),
      });
    }

    if (!editingPurchase && itemsToProcess.length === 0) {
      setError(t.purchaseValidationNameRequired);
      return;
    }

    const editQtyNum = Math.max(1, Math.floor(Number(quantity) || 1));
    const editUnitPriceDisplay = Math.max(0, Number(unitPrice) || 0);
    const totalDisplay = editingPurchase
      ? Math.round(editQtyNum * editUnitPriceDisplay * 100) / 100
      : Math.round(
          itemsToProcess.reduce((s, it) => s + it.quantity * it.unitPriceDisplay, 0) * 100
        ) / 100;
    const totalMad = convertToMad(totalDisplay, currency);

    let payloadBreakdown: PosPaymentSplit[] | undefined;
    let payloadCreditAmount: number | undefined;
    let usesCard = paymentMethod === 'card';

    if (paymentMethod === 'mixed') {
      const entries = SPLIT_METHODS.map((m) => ({
        method: m,
        amountDisplay: Math.max(0, Number(purchaseSplitAmounts[m]) || 0),
      })).filter((x) => x.amountDisplay > 0);
      const sumDisplay = Math.round(entries.reduce((s, x) => s + x.amountDisplay, 0) * 100) / 100;
      if (entries.length < 2) {
        setError(t.paymentMixedMinTwoError);
        return;
      }
      if (Math.abs(sumDisplay - totalDisplay) > 0.05) {
        setError(t.posSplitMismatch);
        return;
      }
      payloadBreakdown = entries.map((x) => ({
        method: x.method,
        amount: Math.round(convertToMad(x.amountDisplay, currency) * 100) / 100,
      }));
      const creditEntry = payloadBreakdown.find((sp) => sp.method === 'credit');
      payloadCreditAmount = creditEntry ? creditEntry.amount : 0;
      usesCard = entries.some((x) => x.method === 'card');
    } else if (paymentMethod === 'credit') {
      payloadCreditAmount = totalMad;
    }

    if (usesCard && !isCardPaymentComplete(cleanCardDetails)) {
      setError(t.cardRequiredWarning);
      setCardModalOpen(true);
      return;
    }

    const { instruments: extractedInstruments } = extractPortfolioInstrumentRequests({
      paymentMethod,
      totalAmountMad: totalMad,
      paymentBreakdown: payloadBreakdown,
      drafts: instrumentDrafts,
      direction: 'incoming',
      defaultHolder: customer.name,
      defaultPhone: customer.phone || '',
      defaultDate: effectiveDate,
      defaultNotes: notes.trim(),
    });
    const instValidation = validatePortfolioInstrumentsInput(extractedInstruments);
    if (!instValidation.ok) {
      setError(t.portfolioValidationRequired);
      return;
    }
    const paymentInstrumentsPayload =
      extractedInstruments.length > 0 ? extractedInstruments : undefined;

    if (editingPurchase) {
      const madUnitPrice = convertToMad(editUnitPriceDisplay, currency);
      setSaving(true);
      setError('');
      try {
        await onSavePurchase(
          customer.id,
          {
            productId: selectedProductId,
            productCode: productCode.trim(),
            productName: productName.trim(),
            quantity: editQtyNum,
            unitPrice: madUnitPrice,
            purchaseDate: effectiveDate,
            paymentMethod,
            paymentBreakdown: payloadBreakdown,
            creditAmount: payloadCreditAmount,
            cardDetails: usesCard ? cleanCardDetails : undefined,
            paymentInstruments: paymentInstrumentsPayload,
            notes: notes.trim(),
          },
          editingPurchase.id
        );
        if (paymentInstrumentsPayload && paymentInstrumentsPayload.length > 0) {
          onNotify?.(t.portfolioAutoSavedToast, 'success');
        }
        resetPurchaseForm();
        setFormOpen(false);
      } catch {
        setError(t.errorSave);
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    setError('');
    try {
      const inventoryItems = itemsToProcess.filter((item) => {
        if (!item.productId) return false;
        const prod = products.find((p) => p.id === item.productId);
        return Boolean(prod && prod.quantity >= item.quantity && onCreateMultiSale);
      });
      const manualItems = itemsToProcess.filter((item) => !inventoryItems.includes(item));

      if (inventoryItems.length > 0 && onCreateMultiSale) {
        const createdInvoice = await onCreateMultiSale({
          items: inventoryItems.map((it) => ({
            productId: it.productId,
            quantity: it.quantity,
            unitPrice: convertToMad(it.unitPriceDisplay, currency),
          })),
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          paymentMethod,
          paymentBreakdown: manualItems.length === 0 ? payloadBreakdown : undefined,
          cardDetails: usesCard ? cleanCardDetails : undefined,
          paymentInstruments: paymentInstrumentsPayload,
          saleDate: effectiveDate,
          notes: notes.trim(),
          source: 'pos_manual',
        });
        if (createdInvoice) {
          setLastMultiInvoice(createdInvoice);
        }
      }

      for (let idx = 0; idx < manualItems.length; idx += 1) {
        const customItem = manualItems[idx];
        const attachShared = inventoryItems.length === 0 && idx === 0;
        await onSavePurchase(customer.id, {
          productId: customItem.productId,
          productCode: customItem.productCode,
          productName: customItem.productName,
          quantity: customItem.quantity,
          unitPrice: convertToMad(customItem.unitPriceDisplay, currency),
          purchaseDate: effectiveDate,
          paymentMethod,
          paymentBreakdown: attachShared ? payloadBreakdown : undefined,
          creditAmount: attachShared ? payloadCreditAmount : undefined,
          cardDetails: usesCard ? cleanCardDetails : undefined,
          paymentInstruments: attachShared ? paymentInstrumentsPayload : undefined,
          notes: notes.trim(),
        });
      }

      let warnedCredit = false;
      const addedCreditMad =
        paymentMethod === 'credit'
          ? totalMad
          : paymentMethod === 'mixed'
          ? payloadCreditAmount || 0
          : 0;
      if (addedCreditMad > 0) {
        const projected = computeCustomerCreditStats(customer, addedCreditMad);
        if (projected.status === 'approaching' || projected.status === 'exceeded') {
          warnedCredit = true;
          onNotify?.(formatCreditLimitAlertMessage(customer, projected, currency, lang), 'warning');
        }
      }
      if (!warnedCredit && paymentInstrumentsPayload && paymentInstrumentsPayload.length > 0) {
        onNotify?.(t.portfolioAutoSavedToast, 'success');
      }

      resetPurchaseForm();
      setFormOpen(false);
    } catch (err) {
      if (err instanceof Error && err.message === 'OUT_OF_STOCK') {
        setError(t.qrScannerOutOfStock);
      } else {
        setError(t.errorSave);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitCreditTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveCreditTransaction || savingCreditTx) return;
    const displayAmt = Number(creditTxAmount);
    if (!Number.isFinite(displayAmt) || displayAmt <= 0) {
      setCreditTxError(t.creditValidationAmountRequired);
      return;
    }
    const effectiveTxDate = creditTxDate || getLocalDateIso();
    const amountMad = convertToMad(displayAmt, currency);
    const { instruments: creditTxInstruments } = extractPortfolioInstrumentRequests({
      paymentMethod: creditTxPaymentMethod,
      totalAmountMad: amountMad,
      drafts: creditTxInstrumentDrafts,
      direction: 'incoming',
      defaultHolder: customer.name,
      defaultPhone: customer.phone || '',
      defaultDate: effectiveTxDate,
      defaultNotes: creditTxNotes.trim(),
    });
    const instValidation = validatePortfolioInstrumentsInput(creditTxInstruments);
    if (!instValidation.ok) {
      setCreditTxError(t.portfolioValidationRequired);
      return;
    }
    setSavingCreditTx(true);
    setCreditTxError('');
    try {
      await onSaveCreditTransaction(customer.id, {
        txType: creditTxType,
        amount: amountMad,
        txDate: effectiveTxDate,
        paymentMethod: creditTxPaymentMethod,
        reference: creditTxReference.trim(),
        notes: creditTxNotes.trim(),
        paymentInstruments: creditTxInstruments.length > 0 ? creditTxInstruments : undefined,
      });
      let warned = false;
      if (creditTxType === 'loan') {
        const projected = computeCustomerCreditStats(customer, amountMad);
        if (projected.status === 'approaching' || projected.status === 'exceeded') {
          warned = true;
          onNotify?.(formatCreditLimitAlertMessage(customer, projected, currency, lang), 'warning');
        }
      }
      if (!warned && creditTxInstruments.length > 0) {
        onNotify?.(t.portfolioAutoSavedToast, 'success');
      }
      setCreditTxAmount('');
      setCreditTxPaymentMethod('cash');
      setCreditTxInstrumentDrafts(
        createEmptyInstrumentDraftMap(getLocalDateIso(), customer.name || '', customer.phone || '')
      );
      setCreditTxReference('');
      setCreditTxNotes('');
    } catch {
      setCreditTxError(t.errorSave);
    } finally {
      setSavingCreditTx(false);
    }
  };

  const liveLineTotalDisplay =
    Math.max(1, Math.floor(Number(quantity) || 1)) * Math.max(0, Number(unitPrice) || 0);
  const draftCartTotalDisplay =
    draftItems.reduce((sum, it) => sum + it.quantity * it.unitPriceDisplay, 0) +
    (productName.trim() ? liveLineTotalDisplay : 0);
  const activePurchaseTotalDisplay = editingPurchase ? liveLineTotalDisplay : draftCartTotalDisplay;
  const activePurchaseTotalMad = convertToMad(activePurchaseTotalDisplay, currency);
  const splitSumDisplay = SPLIT_METHODS.reduce(
    (sum, m) => sum + Math.max(0, Number(purchaseSplitAmounts[m]) || 0),
    0
  );
  const splitRemainingDisplay = Math.round((activePurchaseTotalDisplay - splitSumDisplay) * 100) / 100;
  const activeMixedBreakdown: PosPaymentSplit[] | undefined =
    paymentMethod === 'mixed'
      ? SPLIT_METHODS.map((m) => ({
          method: m,
          amount: Math.round(convertToMad(Math.max(0, Number(purchaseSplitAmounts[m]) || 0), currency) * 100) / 100,
        })).filter((sp) => sp.amount > 0)
      : undefined;
  const { activeTypes: activePurchaseInstrumentTypes } = extractPortfolioInstrumentRequests({
    paymentMethod,
    totalAmountMad: activePurchaseTotalMad,
    paymentBreakdown: activeMixedBreakdown,
    drafts: instrumentDrafts,
    direction: 'incoming',
    defaultHolder: customer.name,
    defaultPhone: customer.phone || '',
    defaultDate: purchaseDate || getLocalDateIso(),
  });
  const cardSplitDisplay =
    paymentMethod === 'mixed'
      ? Math.max(0, Number(purchaseSplitAmounts.card) || 0)
      : activePurchaseTotalDisplay;
  const cardSplitMad = convertToMad(cardSplitDisplay, currency);
  const { activeTypes: activeCreditTxInstrumentTypes } = extractPortfolioInstrumentRequests({
    paymentMethod: creditTxPaymentMethod,
    totalAmountMad: convertToMad(Math.max(0, Number(creditTxAmount) || 0), currency),
    drafts: creditTxInstrumentDrafts,
    direction: 'incoming',
    defaultHolder: customer.name,
    defaultPhone: customer.phone || '',
    defaultDate: creditTxDate || getLocalDateIso(),
  });
  const existingEditCreditMad = editingPurchase ? getPurchaseCreditMad(editingPurchase) : 0;
  const mixedCreditMad =
    paymentMethod === 'mixed'
      ? convertToMad(Math.max(0, Number(purchaseSplitAmounts.credit) || 0), currency)
      : 0;
  const purchaseDeltaCreditMad =
    paymentMethod === 'credit'
      ? Math.max(0, activePurchaseTotalMad - existingEditCreditMad)
      : paymentMethod === 'mixed'
      ? Math.max(0, mixedCreditMad - existingEditCreditMad)
      : 0;
  const projectedPurchaseCreditStats = computeCustomerCreditStats(customer, purchaseDeltaCreditMad);
  const loanInputDisplay = Math.max(0, Number(creditTxAmount) || 0);
  const loanDeltaMad = creditTxType === 'loan' ? convertToMad(loanInputDisplay, currency) : 0;
  const projectedLoanCreditStats = computeCustomerCreditStats(customer, loanDeltaMad);

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE7E0] px-5 py-4 dark:border-[#1E3A2D]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code text-xs font-bold tracking-wider text-[#115E3B] dark:text-[#34D399]">
                {customer.code}
              </span>
              <span className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                · {getCustomerCategoryLabel(customer.category, lang)}
              </span>
            </div>
            <h2 className="mt-0.5 truncate font-display text-lg font-bold text-[#0B1F16] sm:text-xl dark:text-[#F2F9F5]">
              {customer.name}
            </h2>
            <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">{t.customerHistoryTitle}</p>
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

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Customer Profile & Totals Card */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 sm:grid-cols-3 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="space-y-1.5 sm:col-span-2">
              {customer.phone && (() => {
                const whatsappUrl = getCustomerWhatsAppUrl(customer.phone);
                const telHref = getPhoneTelHref(customer.phone);
                return (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#0B1F16] dark:text-[#F2F9F5]">
                    {whatsappUrl ? (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t.customerOpenWhatsApp}
                        aria-label={`${t.customerOpenWhatsApp}: ${customer.phone}`}
                        className="group inline-flex min-h-[40px] items-center gap-2 rounded-lg py-1 font-semibold transition-colors hover:text-[#115E3B] focus-visible:outline-2 focus-visible:outline-[#115E3B] dark:hover:text-[#34D399]"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                        <span
                          dir="ltr"
                          className="tabular-nums underline decoration-[#115E3B]/35 underline-offset-2 group-hover:decoration-[#115E3B] dark:decoration-[#34D399]/35 dark:group-hover:decoration-[#34D399]"
                        >
                          {customer.phone}
                        </span>
                        <span className="text-[11px] font-medium text-[#115E3B] dark:text-[#34D399]">
                          · {t.customerWhatsAppBadge}
                        </span>
                      </a>
                    ) : (
                      <a
                        href={telHref}
                        dir="ltr"
                        className="inline-flex min-h-[40px] items-center gap-2 font-semibold hover:underline"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                        <span className="tabular-nums">{customer.phone}</span>
                      </a>
                    )}

                    {whatsappUrl && (
                      <a
                        href={telHref}
                        title={t.customerCallPhone}
                        aria-label={`${t.customerCallPhone}: ${customer.phone}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE7E0] bg-white text-[#335947] transition-colors hover:bg-[#ECF7F1] hover:text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE] dark:hover:bg-[#162E23] dark:hover:text-[#34D399]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                );
              })()}
              {(customer.city || customer.address) && (
                <div className="flex items-start gap-2 text-xs text-[#335947] dark:text-[#9EC0AE]">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                  <span>
                    {[customer.address, customer.city].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
              {(() => {
                const fbHref = getCustomerFacebookUrl(customer.facebookUrl || '');
                const igHref = getCustomerInstagramUrl(customer.instagramUrl || '');
                const webHref = getCustomerWebsiteUrl(customer.websiteUrl || '');
                if (!fbHref && !igHref && !webHref) return null;
                return (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs">
                    {fbHref && (
                      <a
                        href={fbHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#1877F2] hover:underline dark:text-[#60A5FA]"
                      >
                        <Facebook className="h-3.5 w-3.5 shrink-0" />
                        <span dir="ltr">
                          {formatSocialDisplayLabel(customer.facebookUrl || '', 'facebook')}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                      </a>
                    )}
                    {igHref && (
                      <a
                        href={igHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#C13584] hover:underline dark:text-[#F472B6]"
                      >
                        <Instagram className="h-3.5 w-3.5 shrink-0" />
                        <span dir="ltr">
                          {formatSocialDisplayLabel(customer.instagramUrl || '', 'instagram')}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                      </a>
                    )}
                    {webHref && (
                      <a
                        href={webHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#115E3B] hover:underline dark:text-[#34D399]"
                      >
                        <Globe className="h-3.5 w-3.5 shrink-0" />
                        <span dir="ltr">
                          {formatSocialDisplayLabel(customer.websiteUrl || '', 'website')}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                      </a>
                    )}
                  </div>
                );
              })()}
              {customer.notes && (
                <p className="text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                  {customer.notes}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
              <div>
                <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.customerTotalSpent}
                </span>
                <span className="tabular-nums font-display text-lg font-bold text-[#115E3B] dark:text-[#34D399]">
                  {formatCurrency(totalSpentMad, currency, lang)}
                </span>
              </div>
              <span className="tabular-nums mt-1 text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                {formatNumber(purchases.length, lang)} {t.customerPurchasesCount}
              </span>
              {creditStats.creditLimitMad > 0 && (
                <div className="mt-2 border-t border-[#DCE7E0] pt-2 dark:border-[#1E3A2D]">
                  <span className="block text-[10px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.creditUsedLabel} / {t.creditLimitLabel}
                  </span>
                  <span
                    className={`tabular-nums text-xs font-bold ${
                      creditStats.status === 'exceeded'
                        ? 'text-red-600 dark:text-red-400'
                        : creditStats.status === 'approaching'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-[#115E3B] dark:text-[#34D399]'
                    }`}
                  >
                    {formatCurrency(creditStats.usedCreditMad, currency, lang)} /{' '}
                    {formatCurrency(creditStats.creditLimitMad, currency, lang)} (
                    {formatNumber(creditStats.utilizationPct, lang)}%)
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Credit Limit Warning Banner (Profile level) */}
          {(creditStats.status === 'approaching' || creditStats.status === 'exceeded') && (
            <div
              className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold ${
                creditStats.status === 'exceeded'
                  ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200'
                  : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-bold">
                  {creditStats.status === 'exceeded'
                    ? t.creditAlertBannerExceededTitle
                    : t.creditAlertBannerApproachingTitle}{' '}
                  ({formatNumber(creditStats.utilizationPct, lang)}%)
                </p>
                <p className="mt-0.5 opacity-90">
                  {formatCurrency(creditStats.usedCreditMad, currency, lang)} /{' '}
                  {formatCurrency(creditStats.creditLimitMad, currency, lang)} ·{' '}
                  {t.creditRemainingShort}:{' '}
                  {formatCurrency(creditStats.remainingCreditMad, currency, lang)}
                </p>
              </div>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (activeSection !== 'purchases') {
                    resetPurchaseForm();
                    setActiveSection('purchases');
                    setFormOpen(true);
                  } else if (formOpen) {
                    resetPurchaseForm();
                    setFormOpen(false);
                  } else {
                    resetPurchaseForm();
                    setFormOpen(true);
                  }
                }}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] whitespace-nowrap dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <span>{t.customerAddPurchase} +</span>
              </button>

              <button
                type="button"
                onClick={() => onExportCustomerExcel(customer)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] whitespace-nowrap dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#34D399]"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>{t.exportCustomerExcel}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onEditProfile(customer)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#0B1F16] hover:bg-[#F7FAF8] whitespace-nowrap dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{t.edit}</span>
            </button>
          </div>

          {/* Section Switcher: Purchases vs Credit Wallet vs Client Gallery */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-1 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <button
              type="button"
              onClick={() => setActiveSection('purchases')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                activeSection === 'purchases'
                  ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                  : 'text-[#335947] hover:bg-white/70 dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {t.customerTabPurchases} ({formatNumber(purchases.length, lang)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('credit')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                activeSection === 'credit'
                  ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                  : creditStats.status === 'exceeded'
                  ? 'text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30'
                  : creditStats.status === 'approaching'
                  ? 'text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/30'
                  : 'text-[#335947] hover:bg-white/70 dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.creditWalletTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('gallery')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                activeSection === 'gallery'
                  ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                  : 'text-[#335947] hover:bg-white/70 dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
              }`}
            >
              <Images className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {t.customerTabGallery} ({formatNumber(gallery.length, lang)})
              </span>
            </button>
          </div>

          {activeSection === 'gallery' ? (
            <CustomerGallerySection
              customer={customer}
              lang={lang}
              onSaveGalleryImages={onSaveGalleryImages}
              onDeleteGalleryImage={onDeleteGalleryImage}
            />
          ) : activeSection === 'credit' ? (
            <div className="space-y-4">
              {/* Credit Wallet Overview */}
              <div className="space-y-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                    <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.creditWalletTitle}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEditProfile(customer)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{t.creditConfigureButton}</span>
                  </button>
                </div>

                {creditStats.creditLimitMad <= 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-200">
                    {t.creditConditionNoLimitWarn}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.creditLimitLabel}
                    </span>
                    <span className="tabular-nums mt-0.5 block font-display text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatCurrency(creditStats.creditLimitMad, currency, lang)}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.creditUsedLabel}
                    </span>
                    <span
                      className={`tabular-nums mt-0.5 block font-display text-base font-bold ${
                        creditStats.status === 'exceeded'
                          ? 'text-red-600 dark:text-red-400'
                          : creditStats.status === 'approaching'
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-[#115E3B] dark:text-[#34D399]'
                      }`}
                    >
                      {formatCurrency(creditStats.usedCreditMad, currency, lang)}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.creditRemainingLabel}
                    </span>
                    <span className="tabular-nums mt-0.5 block font-display text-base font-bold text-[#115E3B] dark:text-[#34D399]">
                      {formatCurrency(creditStats.remainingCreditMad, currency, lang)}
                    </span>
                  </div>
                </div>

                {creditStats.creditLimitMad > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      <span>
                        {t.creditUtilizationLabel} ({t.creditThresholdLabel}: {creditStats.alertThresholdPct}%)
                      </span>
                      <span className="tabular-nums font-bold">
                        {formatNumber(creditStats.utilizationPct, lang)}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-lg bg-[#DCE7E0] dark:bg-[#1E3A2D]">
                      <div
                        className={`h-full transition-all ${
                          creditStats.status === 'exceeded'
                            ? 'bg-red-600 dark:bg-red-500'
                            : creditStats.status === 'approaching'
                            ? 'bg-amber-500 dark:bg-amber-400'
                            : 'bg-[#115E3B] dark:bg-[#10B981]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, creditStats.utilizationPct))}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-lg border border-[#DCE7E0] bg-white px-2.5 py-2 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="block text-[#335947] dark:text-[#9EC0AE]">
                      {t.creditFromPurchasesLabel}
                    </span>
                    <span className="tabular-nums font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatCurrency(creditStats.creditPurchasesMad, currency, lang)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#DCE7E0] bg-white px-2.5 py-2 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="block text-[#335947] dark:text-[#9EC0AE]">
                      {t.creditFromLoansLabel}
                    </span>
                    <span className="tabular-nums font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatCurrency(creditStats.manualLoansMad, currency, lang)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#DCE7E0] bg-white px-2.5 py-2 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                    <span className="block text-[#335947] dark:text-[#9EC0AE]">
                      {t.creditRepaidLabel}
                    </span>
                    <span className="tabular-nums font-bold text-[#115E3B] dark:text-[#34D399]">
                      {formatCurrency(creditStats.repaymentsMad, currency, lang)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Collateral Check Registration Summary */}
              <div className="space-y-2 rounded-2xl border border-[#DCE7E0] bg-white p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                    <h4 className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.creditCollateralSectionTitle}
                    </h4>
                  </div>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                      creditStats.hasCollateralCheck
                        ? 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                    }`}
                  >
                    {creditStats.hasCollateralCheck
                      ? t.creditCollateralRegisteredBadge
                      : t.creditCollateralMissingBadge}
                  </span>
                </div>

                {customer.creditConditions && (
                  <p className="rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE]">
                    <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.creditConditionsLabel}:{' '}
                    </span>
                    {customer.creditConditions}
                  </p>
                )}

                {creditStats.hasCollateralCheck ? (
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    {customer.collateralCheckNumber && (
                      <div className="rounded-xl bg-[#F7FAF8] p-2.5 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralCheckNumberLabel}
                        </span>
                        <span className="font-mono-code font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.collateralCheckNumber}
                        </span>
                      </div>
                    )}
                    {customer.collateralBankName && (
                      <div className="rounded-xl bg-[#F7FAF8] p-2.5 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralBankLabel}
                        </span>
                        <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.collateralBankName}
                        </span>
                      </div>
                    )}
                    {customer.collateralHolderName && (
                      <div className="rounded-xl bg-[#F7FAF8] p-2.5 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralHolderLabel}
                        </span>
                        <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.collateralHolderName}
                        </span>
                      </div>
                    )}
                    {(Number(customer.collateralAmountMad) || 0) > 0 && (
                      <div className="rounded-xl bg-[#F7FAF8] p-2.5 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralAmountLabel}
                        </span>
                        <span className="tabular-nums font-bold text-[#115E3B] dark:text-[#34D399]">
                          {formatCurrency(Number(customer.collateralAmountMad) || 0, currency, lang)}
                        </span>
                      </div>
                    )}
                    {customer.collateralIssueDate && (
                      <div className="rounded-xl bg-[#F7FAF8] p-2.5 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralIssueDateLabel}
                        </span>
                        <span className="tabular-nums font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.collateralIssueDate}
                        </span>
                      </div>
                    )}
                    {customer.collateralDueDate && (
                      <div className="rounded-xl bg-[#F7FAF8] p-2.5 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralDueDateLabel}
                        </span>
                        <span className="tabular-nums font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.collateralDueDate}
                        </span>
                      </div>
                    )}
                    {customer.collateralNotes && (
                      <div className="col-span-2 rounded-xl bg-[#F7FAF8] p-2.5 sm:col-span-3 dark:bg-[#0F2119]">
                        <span className="block text-[10px] text-[#335947] dark:text-[#9EC0AE]">
                          {t.creditCollateralNotesLabel}
                        </span>
                        <span className="text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.collateralNotes}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {t.creditConditionNoCollateralWarn}
                  </p>
                )}
              </div>

              {/* Grant Loan or Record Repayment Form */}
              {onSaveCreditTransaction && (
                <form
                  onSubmit={(e) => void handleSubmitCreditTx(e)}
                  className="space-y-3 rounded-2xl border border-[#115E3B]/30 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/30 dark:bg-[#132B20]/45"
                >
                  <p className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.creditNewTxTitle}
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCreditTxType('loan')}
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors ${
                        creditTxType === 'loan'
                          ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                          : 'border-[#DCE7E0] bg-white text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                      }`}
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      <span>{t.creditTxTypeLoan}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreditTxType('repayment')}
                      className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors ${
                        creditTxType === 'repayment'
                          ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                          : 'border-[#DCE7E0] bg-white text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                      }`}
                    >
                      <ArrowDownLeft className="h-3.5 w-3.5" />
                      <span>{t.creditTxTypeRepayment}</span>
                    </button>
                  </div>

                  {creditTxType === 'loan' && !creditStats.hasCollateralCheck && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                      {t.creditConditionNoCollateralWarn}
                    </div>
                  )}

                  {creditTxType === 'loan' &&
                    loanDeltaMad > 0 &&
                    (projectedLoanCreditStats.status === 'approaching' ||
                      projectedLoanCreditStats.status === 'exceeded') && (
                      <div
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                          projectedLoanCreditStats.status === 'exceeded'
                            ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-200'
                            : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/45 dark:text-amber-200'
                        }`}
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          {t.creditAlertTransactionNotice}{' '}
                          {formatNumber(projectedLoanCreditStats.utilizationPct, lang)}% (
                          {formatCurrency(projectedLoanCreditStats.projectedUsedMad, currency, lang)} /{' '}
                          {formatCurrency(projectedLoanCreditStats.creditLimitMad, currency, lang)})
                        </span>
                      </div>
                    )}

                  {creditTxError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                      {creditTxError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {t.creditTxAmountLabel} ({currency}) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={creditTxAmount}
                        onChange={(e) => setCreditTxAmount(e.target.value)}
                        placeholder="0.00"
                        className="tabular-nums min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-bold text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {t.creditTxDateLabel}
                      </label>
                      <input
                        type="date"
                        value={creditTxDate}
                        onChange={(e) => setCreditTxDate(e.target.value)}
                        className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {t.creditTxPaymentMethodLabel}
                      </label>
                      <select
                        value={creditTxPaymentMethod}
                        onChange={(e) =>
                          setCreditTxPaymentMethod(e.target.value as PurchasePaymentMethod)
                        }
                        className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                      >
                        {([
                          'cash',
                          'check',
                          'bill_of_exchange',
                          'transfer',
                          'card',
                          'wafacash',
                          'cashplus',
                          'chaabicash',
                          'baridcash',
                          'damancash',
                          'other',
                        ] as PurchasePaymentMethod[]).map((pm) => (
                          <option key={pm} value={pm}>
                            {getPaymentMethodLabel(pm, lang)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {activeCreditTxInstrumentTypes.length > 0 && (
                    <PortfolioInstrumentFields
                      lang={lang}
                      currency={currency}
                      direction="incoming"
                      activeTypes={activeCreditTxInstrumentTypes}
                      drafts={creditTxInstrumentDrafts}
                      onChangeDraft={handleChangeCreditTxInstrumentDraft}
                    />
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {t.creditTxReferenceLabel}
                      </label>
                      <input
                        type="text"
                        value={creditTxReference}
                        onChange={(e) => setCreditTxReference(e.target.value)}
                        placeholder={t.creditTxReferencePlaceholder}
                        className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {t.creditTxNotesLabel}
                      </label>
                      <input
                        type="text"
                        value={creditTxNotes}
                        onChange={(e) => setCreditTxNotes(e.target.value)}
                        placeholder={t.purchaseNotesPlaceholder}
                        className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingCreditTx}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <Check className="h-4 w-4" />
                    <span>
                      {savingCreditTx
                        ? t.saving
                        : creditTxType === 'loan'
                        ? t.creditTxConfirmLoan
                        : t.creditTxConfirmRepayment}
                    </span>
                  </button>
                </form>
              )}

              {/* Credit Wallet Transaction History */}
              <div className="space-y-2.5">
                <h4 className="flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  <Wallet className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                  <span>
                    {t.creditTxHistoryTitle} ({formatNumber(creditTransactions.length, lang)})
                  </span>
                </h4>

                {creditTransactions.length === 0 ? (
                  <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 py-6 text-center text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]">
                    {t.creditTxEmpty}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {creditTransactions.map((tx) => {
                      const isLoan = tx.txType === 'loan';
                      const isDeletingTx = pendingDeleteCreditTxId === tx.id;
                      return (
                        <div
                          key={tx.id}
                          className="rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                                    isLoan
                                      ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                      : 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
                                  }`}
                                >
                                  {isLoan ? (
                                    <ArrowUpRight className="h-3 w-3" />
                                  ) : (
                                    <ArrowDownLeft className="h-3 w-3" />
                                  )}
                                  {isLoan ? t.creditTxTypeLoan : t.creditTxTypeRepayment}
                                </span>
                                {tx.reference && (
                                  <span className="font-mono-code text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                                    {tx.reference}
                                  </span>
                                )}
                              </div>
                              <div className="tabular-nums mt-1 flex flex-wrap items-center gap-2 text-xs text-[#335947] dark:text-[#9EC0AE]">
                                <span>{tx.txDate}</span>
                                <span>·</span>
                                <span>{getPaymentMethodLabel(tx.paymentMethod, lang)}</span>
                              </div>
                              {tx.paymentInstruments && tx.paymentInstruments.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {tx.paymentInstruments.map((inst, idx) => (
                                    <span
                                      key={`${tx.id}-inst-${idx}`}
                                      className="font-mono-code inline-flex items-center gap-1 rounded-lg border border-[#115E3B]/25 bg-[#ECF7F1] px-2 py-0.5 text-[11px] font-semibold text-[#115E3B] dark:border-[#10B981]/30 dark:bg-[#132B20] dark:text-[#34D399]"
                                    >
                                      <span>
                                        {inst.instrumentType === 'bill_of_exchange'
                                          ? t.portfolioTypeBillOfExchange
                                          : t.portfolioTypeCheck}
                                      </span>
                                      {inst.instrumentNumber && <span>#{inst.instrumentNumber}</span>}
                                      {inst.bankName && <span>· {inst.bankName}</span>}
                                      {inst.dueDate && <span>· {inst.dueDate}</span>}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {tx.notes && (
                                <p className="mt-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                                  {tx.notes}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <span
                                className={`tabular-nums font-display text-sm font-bold ${
                                  isLoan
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-[#115E3B] dark:text-[#34D399]'
                                }`}
                              >
                                {isLoan ? '+' : '-'}
                                {formatCurrency(tx.amount, currency, lang)}
                              </span>
                              {onDeleteCreditTransaction && !isDeletingTx && (
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteCreditTxId(tx.id)}
                                  aria-label={t.delete}
                                  className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-[#DCE7E0] text-red-600 hover:bg-red-50 dark:border-[#1E3A2D] dark:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {isDeletingTx && onDeleteCreditTransaction && (
                            <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-2 dark:border-red-900/60 dark:bg-red-950/40">
                              <button
                                type="button"
                                onClick={() => setPendingDeleteCreditTxId(null)}
                                className="min-h-[34px] flex-1 rounded-lg bg-white text-xs font-semibold text-[#0B1F16] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                              >
                                {t.cancel}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPendingDeleteCreditTxId(null);
                                  void onDeleteCreditTransaction(customer.id, tx.id);
                                }}
                                className="min-h-[34px] flex-1 rounded-lg bg-red-600 text-xs font-semibold text-white"
                              >
                                {t.delete}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Add / Edit Purchase Section with Two Selling Methods */}
              {formOpen && (
                <div className="space-y-3 rounded-2xl border border-[#115E3B]/35 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/30 dark:bg-[#132B20]/50">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {editingPurchase ? t.customerEditPurchase : `${t.customerAddPurchase} +`}
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        resetPurchaseForm();
                        setFormOpen(false);
                      }}
                      className="text-xs font-semibold text-[#335947] hover:underline dark:text-[#9EC0AE]"
                    >
                      {t.cancel}
                    </button>
                  </div>

                  {/* Two Selling Methods Switcher (Manual vs QR Scan) */}
                  {!editingPurchase && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#335947] dark:text-[#9EC0AE]">
                        {t.customerPurchaseMethodLabel}
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setPurchaseMethod('manual')}
                          className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-start transition-colors ${
                            purchaseMethod === 'manual'
                              ? 'border-[#115E3B] bg-white text-[#0B1F16] shadow-xs dark:border-[#10B981] dark:bg-[#091611] dark:text-[#F2F9F5]'
                              : 'border-[#DCE7E0] bg-white/60 text-[#335947] hover:border-[#115E3B]/40 dark:border-[#1E3A2D] dark:bg-[#091611]/55 dark:text-[#9EC0AE]'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold">
                            <Edit3 className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                            {t.customerMethodManual}
                          </span>
                          <span className="text-[11px] leading-snug opacity-85">
                            {t.customerMethodManualDesc}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPurchaseMethod('qr')}
                          className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-start transition-colors ${
                            purchaseMethod === 'qr'
                              ? 'border-amber-600 bg-white text-[#0B1F16] shadow-xs dark:border-amber-500 dark:bg-[#091611] dark:text-[#F2F9F5]'
                              : 'border-[#DCE7E0] bg-white/60 text-[#335947] hover:border-amber-600/40 dark:border-[#1E3A2D] dark:bg-[#091611]/55 dark:text-[#9EC0AE]'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 text-xs font-bold">
                            <QrCode className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                            {t.customerMethodQr}
                          </span>
                          <span className="text-[11px] leading-snug opacity-85">
                            {t.customerMethodQrDesc}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {!editingPurchase && purchaseMethod === 'qr' ? (
                    <div className="space-y-3 rounded-xl border border-amber-500/35 bg-white p-4 text-center dark:border-amber-500/30 dark:bg-[#091611]">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                        <QrCode className="h-6 w-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {customer.code} · {customer.name}
                        </p>
                        <p className="mx-auto max-w-md text-xs text-[#335947] dark:text-[#9EC0AE]">
                          {t.customerMethodQrDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenQrSellForCustomer?.(customer)}
                        className="mx-auto inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-5 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                      >
                        <QrCode className="h-4 w-4" />
                        <span>{t.customerMethodQrLaunchButton}</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={(e) => void handleSubmitPurchase(e)} className="space-y-3">
                      {error && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                          {error}
                        </div>
                      )}

              {/* Pick from inventory */}
              {products.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseProductPickLabel}
                  </label>
                  <select
                    value={selectedProductId}
                    onChange={(e) => handleSelectInventoryProduct(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  >
                    <option value="">{t.purchaseCustomItemOption}</option>
                    {products.map((prod) => (
                      <option key={prod.id} value={prod.id}>
                        {prod.code} — {prod.name} ({formatNumber(prod.quantity, lang)} · {formatCurrency(prod.sellingPrice, currency, lang)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseProductCodeLabel}
                  </label>
                  <input
                    type="text"
                    value={productCode}
                    onChange={(e) => setProductCode(e.target.value)}
                    placeholder={t.purchaseProductCodePlaceholder}
                    className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseProductNameLabel} {draftItems.length === 0 ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    required={draftItems.length === 0}
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder={t.purchaseProductNamePlaceholder}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseQuantityLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="tabular-nums min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseUnitPriceLabel} ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    className="tabular-nums min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseDateLabel}
                  </label>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchasePaymentLabel}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => {
                      const nextMethod = e.target.value as PurchasePaymentMethod;
                      setPaymentMethod(nextMethod);
                      setError('');
                      if (nextMethod === 'card' && !isCardPaymentComplete(cardDetails)) {
                        setCardModalOpen(true);
                      }
                    }}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {getPaymentMethodLabel(pm, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(paymentMethod === 'card' ||
                (paymentMethod === 'mixed' && Number(purchaseSplitAmounts.card || 0) > 0)) && (
                <CardPaymentSummaryBanner
                  cardDetails={cardDetails}
                  lang={lang}
                  onOpenModal={() => setCardModalOpen(true)}
                />
              )}

              {paymentMethod === 'mixed' && (
                <div className="space-y-2.5 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {SPLIT_METHODS.map((method) => {
                      const amtVal = purchaseSplitAmounts[method] ?? '';
                      const fillRemainder = () => {
                        const curr = Math.max(0, Number(amtVal) || 0);
                        const otherSum = splitSumDisplay - curr;
                        const rem = Math.max(
                          0,
                          Math.round((activePurchaseTotalDisplay - otherSum) * 100) / 100
                        );
                        setPurchaseSplitAmounts((prev) => ({
                          ...prev,
                          [method]: rem > 0 ? String(rem) : '',
                        }));
                      };
                      return (
                        <div key={method} className="flex items-center gap-1.5">
                          <span className="w-28 shrink-0 truncate text-[11px] font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                            {getPaymentMethodLabel(method, lang)}
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={amtVal}
                            onChange={(e) =>
                              setPurchaseSplitAmounts((prev) => ({
                                ...prev,
                                [method]: e.target.value,
                              }))
                            }
                            placeholder="0.00"
                            className="tabular-nums min-h-[38px] flex-1 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 text-end text-xs font-bold text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                          />
                          <button
                            type="button"
                            onClick={fillRemainder}
                            className="min-h-[38px] shrink-0 rounded-xl border border-[#115E3B]/30 bg-[#ECF7F1] px-2 text-[10px] font-bold text-[#115E3B] dark:border-[#10B981]/30 dark:bg-[#132B20] dark:text-[#34D399]"
                          >
                            {t.paymentMixedFillRemainder}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between border-t border-[#DCE7E0] pt-2 text-xs font-bold dark:border-[#1E3A2D]">
                    <span className="text-[#335947] dark:text-[#9EC0AE]">{t.posSplitRemaining}</span>
                    <span
                      className={`tabular-nums ${
                        Math.abs(splitRemainingDisplay) <= 0.05
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatNumber(splitRemainingDisplay, lang)} {currency}
                    </span>
                  </div>
                </div>
              )}

              {activePurchaseInstrumentTypes.length > 0 && (
                <PortfolioInstrumentFields
                  lang={lang}
                  currency={currency}
                  direction="incoming"
                  activeTypes={activePurchaseInstrumentTypes}
                  drafts={instrumentDrafts}
                  onChangeDraft={handleChangePurchaseInstrumentDraft}
                  showNotes
                />
              )}

              {!editingPurchase && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleAddDraftItem}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#115E3B] bg-white px-3.5 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#10B981] dark:bg-[#091611] dark:text-[#34D399]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.posCartAddItem}</span>
                  </button>
                  {draftItems.length > 0 && (
                    <span className="tabular-nums text-xs font-semibold text-[#115E3B] dark:text-[#34D399]">
                      {t.posCartItemsCount}: {formatNumber(draftItems.length, lang)}
                    </span>
                  )}
                </div>
              )}

              {!editingPurchase && draftItems.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-[#DCE7E0] bg-white p-2.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  {draftItems.map((it, idx) => (
                    <div
                      key={`${it.productCode || 'custom'}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#F7FAF8] px-2.5 py-1.5 text-xs dark:bg-[#0F2119]"
                    >
                      <div className="min-w-0 flex-1">
                        {it.productCode && (
                          <span className="font-mono-code me-1.5 font-bold text-[#115E3B] dark:text-[#34D399]">
                            {it.productCode}
                          </span>
                        )}
                        <span className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {it.productName}
                        </span>
                        <span className="tabular-nums ms-2 text-[#335947] dark:text-[#9EC0AE]">
                          ({formatNumber(it.quantity, lang)} × {formatNumber(it.unitPriceDisplay, lang)} {currency})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums font-bold text-[#115E3B] dark:text-[#34D399]">
                          {formatNumber(it.quantity * it.unitPriceDisplay, lang)} {currency}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveDraftItem(idx)}
                          aria-label={t.posCartRemoveItem}
                          className="text-red-600 hover:text-red-700 dark:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.purchaseNotesLabel}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t.purchaseNotesPlaceholder}
                    className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                  <span className="text-[#335947] dark:text-[#9EC0AE]">{t.purchaseTotalLabel}</span>
                  <span className="tabular-nums font-bold text-[#115E3B] dark:text-[#34D399]">
                    {formatNumber(editingPurchase ? liveLineTotalDisplay : draftCartTotalDisplay, lang)} {currency}
                  </span>
                </div>
              </div>

                      {(paymentMethod === 'credit' ||
                        (paymentMethod === 'mixed' && Number(purchaseSplitAmounts.credit || 0) > 0)) &&
                      (projectedPurchaseCreditStats.status === 'approaching' ||
                        projectedPurchaseCreditStats.status === 'exceeded') ? (
                        <div
                          className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                            projectedPurchaseCreditStats.status === 'exceeded'
                              ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-200'
                              : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/45 dark:text-amber-200'
                          }`}
                        >
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            {t.creditAlertTransactionNotice}{' '}
                            {formatNumber(projectedPurchaseCreditStats.utilizationPct, lang)}% (
                            {formatCurrency(
                              projectedPurchaseCreditStats.projectedUsedMad,
                              currency,
                              lang
                            )}{' '}
                            /{' '}
                            {formatCurrency(
                              projectedPurchaseCreditStats.creditLimitMad,
                              currency,
                              lang
                            )}
                            )
                          </span>
                        </div>
                      ) : (
                        (creditStats.status === 'approaching' ||
                          creditStats.status === 'exceeded') && (
                          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>
                              {t.creditAlertAlreadyHighNotice} (
                              {formatNumber(creditStats.utilizationPct, lang)}%)
                            </span>
                          </div>
                        )
                      )}

                      <button
                        type="submit"
                        disabled={saving}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                      >
                        <Check className="h-4 w-4" />
                        <span>{saving ? t.saving : t.save}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}

              {lastMultiInvoice && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#10B981]/40 bg-[#ECF7F1] px-4 py-3 text-xs dark:border-[#10B981]/30 dark:bg-[#132B20]">
                  <div className="font-semibold text-[#115E3B] dark:text-[#34D399]">
                    {lastMultiInvoice.invoiceNumber} · {formatCurrency(lastMultiInvoice.totalPrice, currency, lang)}
                  </div>
                  {onPrintInvoice && (
                    <button
                      type="button"
                      onClick={() => void onPrintInvoice(lastMultiInvoice, (lastMultiInvoice.printCount || 0) > 0)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{t.posPrintInvoice}</span>
                    </button>
                  )}
                </div>
              )}

          {/* Purchase History List */}
          <div>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              <ShoppingBag className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
              <span>
                {t.customerHistoryTitle} ({formatNumber(purchases.length, lang)})
              </span>
            </h3>

            {purchases.length === 0 ? (
              <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 py-8 text-center text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]">
                {t.customerNoPurchases}
              </div>
            ) : (
              <div className="space-y-2.5">
                {purchases.map((p) => {
                  const isDeleting = pendingDeletePurchaseId === p.id;
                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {p.productCode && (
                              <span className="font-mono-code text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                                {p.productCode}
                              </span>
                            )}
                            <span className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                              {p.productName}
                            </span>
                          </div>

                          <div className="tabular-nums mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              {p.purchaseDate}
                            </span>
                            <span>·</span>
                            <span>
                              {formatNumber(p.quantity, lang)} ×{' '}
                              {formatCurrency(p.unitPrice, currency, lang)}
                            </span>
                            <span>·</span>
                            <span>{getPaymentMethodLabel(p.paymentMethod, lang)}</span>
                          </div>

                          {p.paymentBreakdown && p.paymentBreakdown.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {p.paymentBreakdown.map((sp, idx) => (
                                <span
                                  key={`${p.id}-split-${sp.method}-${idx}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2 py-0.5 text-[11px] font-medium text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5]"
                                >
                                  <span className="font-bold text-[#115E3B] dark:text-[#34D399]">
                                    {getPaymentMethodLabel(sp.method, lang)}:
                                  </span>
                                  <span className="tabular-nums font-semibold">
                                    {formatCurrency(sp.amount, currency, lang)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}

                          {p.paymentInstruments && p.paymentInstruments.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {p.paymentInstruments.map((inst, idx) => (
                                <span
                                  key={`${p.id}-inst-${idx}`}
                                  className="font-mono-code inline-flex items-center gap-1 rounded-lg border border-[#115E3B]/25 bg-[#ECF7F1] px-2 py-0.5 text-[11px] font-semibold text-[#115E3B] dark:border-[#10B981]/30 dark:bg-[#132B20] dark:text-[#34D399]"
                                >
                                  <span>
                                    {inst.instrumentType === 'bill_of_exchange'
                                      ? t.portfolioTypeBillOfExchange
                                      : t.portfolioTypeCheck}
                                  </span>
                                  {inst.instrumentNumber && <span>#{inst.instrumentNumber}</span>}
                                  {inst.bankName && <span>· {inst.bankName}</span>}
                                  {inst.dueDate && <span>· {inst.dueDate}</span>}
                                </span>
                              ))}
                            </div>
                          )}

                          {p.cardDetails && (
                            <p className="font-mono-code mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#ECF7F1] px-2 py-0.5 text-[11px] font-semibold text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
                              <CreditCard className="h-3 w-3 shrink-0" />
                              <span>{formatCardSummaryLine(p.cardDetails)}</span>
                            </p>
                          )}

                          {p.notes && (
                            <p className="mt-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                              {p.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-display text-sm font-bold text-[#115E3B] dark:text-[#34D399]">
                            {formatCurrency(p.totalPrice, currency, lang)}
                          </span>

                          {!isDeleting && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleStartEditPurchase(p)}
                                aria-label={t.edit}
                                title={t.edit}
                                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#DCE7E0] text-[#0B1F16] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:text-[#F2F9F5]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeletePurchaseId(p.id)}
                                aria-label={t.delete}
                                title={t.delete}
                                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#DCE7E0] text-red-600 hover:bg-red-50 dark:border-[#1E3A2D] dark:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {isDeleting && (
                        <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-2 dark:border-red-900/60 dark:bg-red-950/40">
                          <button
                            type="button"
                            onClick={() => setPendingDeletePurchaseId(null)}
                            className="min-h-[36px] flex-1 rounded-lg bg-white text-xs font-semibold text-[#0B1F16] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                          >
                            {t.cancel}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingDeletePurchaseId(null);
                              void onDeletePurchase(customer.id, p.id);
                            }}
                            className="min-h-[36px] flex-1 rounded-lg bg-red-600 text-xs font-semibold text-white"
                          >
                            {t.delete}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}
        </div>
      </div>

      <CardPaymentModal
        isOpen={cardModalOpen}
        lang={lang}
        displayCurrency={currency}
        amountMad={cardSplitMad || activePurchaseTotalMad}
        shopSettings={shopSettings}
        initialDetails={cardDetails}
        onClose={() => setCardModalOpen(false)}
        onConfirm={(details) => {
          setCardDetails(details);
          setCardModalOpen(false);
          setError('');
        }}
      />
    </div>
  );
}
