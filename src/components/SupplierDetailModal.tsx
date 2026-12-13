import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Edit3,
  ExternalLink,
  Facebook,
  FileSpreadsheet,
  Globe,
  Images,
  Instagram,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Language,
  PaymentInstrumentType,
  PaymentTransferDetails,
  PosPaymentSplit,
  Product,
  PurchasePaymentMethod,
  Supplier,
  SupplierGalleryPayload,
  SupplierPurchase,
  SupplierPurchasePayload,
  Warehouse,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { convertFromMad, convertToMad } from '../utils/currency';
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
import { getPaymentMethodLabel } from './CustomerDetailModal';
import {
  isTransferDetailsComplete,
  isTransferOrAgencyMethod,
  normalizeTransferDetails,
  PaymentTransferDetailsModal,
  PaymentTransferSummaryBanner,
  type TransferOrAgencyMethod,
} from './PaymentTransferDetailsModal';
import { PortfolioInstrumentFields } from './PortfolioInstrumentFields';
import { getSupplierCategoryLabel } from './SupplierFormModal';
import { SupplierGallerySection } from './SupplierGallerySection';

interface SupplierDetailModalProps {
  supplier: Supplier | null;
  lang: Language;
  currency: string;
  products: Product[];
  warehouses: Warehouse[];
  initialAddPurchase?: boolean;
  initialTab?: 'purchases' | 'gallery';
  onClose: () => void;
  onEditProfile: (supplier: Supplier) => void;
  onExportSupplierExcel: (supplier: Supplier) => void;
  onSavePurchase: (
    supplierId: string,
    payload: SupplierPurchasePayload,
    editingPurchaseId?: string
  ) => Promise<void>;
  onDeletePurchase: (supplierId: string, purchaseId: string) => Promise<void>;
  onSaveGalleryImages: (supplierId: string, items: SupplierGalleryPayload[]) => Promise<void>;
  onDeleteGalleryImage: (supplierId: string, imageId: string) => Promise<void>;
}

const COMBINABLE_METHODS: Array<Exclude<PurchasePaymentMethod, 'mixed'>> = [
  'cash',
  'check',
  'bill_of_exchange',
  'wafacash',
  'cashplus',
  'chaabicash',
  'baridcash',
  'damancash',
  'transfer',
  'card',
  'credit',
  'other',
];

const PAYMENT_METHODS: PurchasePaymentMethod[] = [...COMBINABLE_METHODS, 'mixed'];

type SplitAmountsState = Record<string, string>;
type TransferDetailsMap = Partial<Record<TransferOrAgencyMethod, PaymentTransferDetails>>;

function createEmptySplitAmounts(): SplitAmountsState {
  const next: SplitAmountsState = {};
  for (const m of COMBINABLE_METHODS) {
    next[m] = '';
  }
  return next;
}

export function SupplierDetailModal({
  supplier,
  lang,
  currency,
  products,
  warehouses,
  initialAddPurchase = false,
  initialTab = 'purchases',
  onClose,
  onEditProfile,
  onExportSupplierExcel,
  onSavePurchase,
  onDeletePurchase,
  onSaveGalleryImages,
  onDeleteGalleryImage,
}: SupplierDetailModalProps) {
  const t = translations[lang];
  const [activeSection, setActiveSection] = useState<'purchases' | 'gallery'>(initialTab);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<SupplierPurchase | null>(null);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [productCode, setProductCode] = useState('');
  const [productName, setProductName] = useState('');
  const [category, setCategory] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitCost, setUnitCost] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => getLocalDateIso());
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>('cash');
  const [splitAmounts, setSplitAmounts] = useState<SplitAmountsState>(() =>
    createEmptySplitAmounts()
  );
  const [instrumentDrafts, setInstrumentDrafts] = useState<PortfolioInstrumentDraftMap>(() =>
    createEmptyInstrumentDraftMap()
  );
  const [transferDetailsByMethod, setTransferDetailsByMethod] = useState<TransferDetailsMap>({});
  const [transferModalTarget, setTransferModalTarget] = useState<{
    method: TransferOrAgencyMethod;
    amountDisplay: number;
  } | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pendingDeletePurchaseId, setPendingDeletePurchaseId] = useState<string | null>(null);

  const defaultWh = warehouses.find((w) => w.isDefault) || warehouses[0];

  const resetPurchaseForm = (targetSupplier = supplier) => {
    const today = getLocalDateIso();
    setEditingPurchase(null);
    setSelectedProductId('');
    setProductCode('');
    setProductName('');
    setCategory('');
    setWarehouseId(defaultWh?.id || '');
    setQuantity('1');
    setUnitCost('');
    setPurchaseDate(today);
    setPaymentMethod('cash');
    setSplitAmounts(createEmptySplitAmounts());
    setInstrumentDrafts(
      createEmptyInstrumentDraftMap(
        today,
        targetSupplier?.name || '',
        targetSupplier?.phone || ''
      )
    );
    setTransferDetailsByMethod({});
    setTransferModalTarget(null);
    setNotes('');
    setError('');
  };

  useEffect(() => {
    if (!supplier) {
      setFormOpen(false);
      setPendingDeletePurchaseId(null);
      setTransferModalTarget(null);
      return;
    }
    setPendingDeletePurchaseId(null);
    resetPurchaseForm(supplier);
    const shouldOpenPurchase = Boolean(initialAddPurchase);
    setFormOpen(shouldOpenPurchase);
    setActiveSection(shouldOpenPurchase ? 'purchases' : initialTab);
  }, [supplier?.id, initialAddPurchase, initialTab]);

  if (!supplier) return null;

  const purchases = supplier.purchases || [];
  const gallery = supplier.gallery || [];
  const totalSpentMad = purchases.reduce((sum, p) => sum + (Number(p.totalCost) || 0), 0);

  const handleSelectInventoryProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    if (!prodId) return;
    const match = products.find((p) => p.id === prodId);
    if (!match) return;
    setProductCode(match.code);
    setProductName(match.name);
    setCategory(match.category || '');
    setWarehouseId(match.warehouseId || defaultWh?.id || '');
    setUnitCost(String(convertFromMad(match.referencePrice, currency)));
  };

  const handleStartEditPurchase = (purchase: SupplierPurchase) => {
    setEditingPurchase(purchase);
    setSelectedProductId(purchase.productId || '');
    setProductCode(purchase.productCode || '');
    setProductName(purchase.productName);
    setCategory(purchase.category || '');
    setWarehouseId(purchase.warehouseId || defaultWh?.id || '');
    setQuantity(String(purchase.quantity || 1));
    setUnitCost(String(convertFromMad(purchase.unitCost, currency)));
    const fallbackDate = purchase.purchaseDate || getLocalDateIso();
    setPurchaseDate(fallbackDate);
    const nextMethod = (purchase.paymentMethod || 'cash') as PurchasePaymentMethod;
    setPaymentMethod(nextMethod);

    const nextSplits = createEmptySplitAmounts();
    const nextTransferMap: TransferDetailsMap = {};

    if (Array.isArray(purchase.paymentBreakdown) && purchase.paymentBreakdown.length > 0) {
      for (const sp of purchase.paymentBreakdown) {
        const amtDisplay = convertFromMad(Number(sp.amount) || 0, currency);
        if (amtDisplay > 0) {
          nextSplits[sp.method] = String(Math.round(amtDisplay * 100) / 100);
        }
        if (isTransferOrAgencyMethod(sp.method) && sp.transferDetails) {
          const normalized = normalizeTransferDetails(sp.transferDetails, sp.method);
          if (normalized) {
            nextTransferMap[sp.method] = normalized;
          }
        }
      }
    }

    if (purchase.paymentDetails) {
      const inferredMethod =
        purchase.paymentDetails.method && isTransferOrAgencyMethod(purchase.paymentDetails.method)
          ? purchase.paymentDetails.method
          : isTransferOrAgencyMethod(nextMethod)
          ? nextMethod
          : undefined;
      if (inferredMethod && !nextTransferMap[inferredMethod]) {
        const normalized = normalizeTransferDetails(purchase.paymentDetails, inferredMethod);
        if (normalized) {
          nextTransferMap[inferredMethod] = normalized;
        }
      }
    }

    setSplitAmounts(nextSplits);
    setInstrumentDrafts(
      hydrateInstrumentDraftMap(
        purchase.paymentInstruments,
        fallbackDate,
        supplier.name,
        supplier.phone || ''
      )
    );
    setTransferDetailsByMethod(nextTransferMap);
    setTransferModalTarget(null);
    setNotes(purchase.notes || '');
    setError('');
    setFormOpen(true);
  };

  const handleChangeInstrumentDraft = (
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

  const liveLineTotalDisplay =
    Math.round(
      Math.max(1, Math.floor(Number(quantity) || 1)) * Math.max(0, Number(unitCost) || 0) * 100
    ) / 100;

  const splitSumDisplay = COMBINABLE_METHODS.reduce(
    (sum, m) => sum + Math.max(0, Number(splitAmounts[m]) || 0),
    0
  );
  const activeSplitCount = COMBINABLE_METHODS.filter(
    (m) => Math.max(0, Number(splitAmounts[m]) || 0) > 0
  ).length;
  const splitRemainingDisplay = Math.round((liveLineTotalDisplay - splitSumDisplay) * 100) / 100;
  const isSplitBalanced = Math.abs(splitRemainingDisplay) <= 0.05 && activeSplitCount >= 2;

  const activeBreakdownForDrafts: PosPaymentSplit[] | undefined =
    paymentMethod === 'mixed'
      ? COMBINABLE_METHODS.map((m) => ({
          method: m,
          amount:
            Math.round(convertToMad(Math.max(0, Number(splitAmounts[m]) || 0), currency) * 100) /
            100,
        })).filter((sp) => sp.amount > 0)
      : undefined;

  const { activeTypes: activePortfolioTypes, instruments: extractedPortfolioInstruments } =
    extractPortfolioInstrumentRequests({
      paymentMethod,
      totalAmountMad: convertToMad(liveLineTotalDisplay, currency),
      paymentBreakdown: activeBreakdownForDrafts,
      drafts: instrumentDrafts,
      direction: 'outgoing',
      defaultHolder: supplier.name,
      defaultPhone: supplier.phone || '',
      defaultDate: purchaseDate || getLocalDateIso(),
      defaultNotes: notes.trim(),
    });

  const openTransferModal = (method: TransferOrAgencyMethod, amountDisplay: number) => {
    setTransferModalTarget({ method, amountDisplay });
  };

  const handlePaymentMethodChange = (nextMethod: PurchasePaymentMethod) => {
    setPaymentMethod(nextMethod);
    setError('');
    if (
      isTransferOrAgencyMethod(nextMethod) &&
      !isTransferDetailsComplete(transferDetailsByMethod[nextMethod])
    ) {
      openTransferModal(nextMethod, liveLineTotalDisplay);
    }
  };

  const handleFillSplitRemaining = (method: Exclude<PurchasePaymentMethod, 'mixed'>) => {
    const current = Math.max(0, Number(splitAmounts[method]) || 0);
    const otherSum = splitSumDisplay - current;
    const fill = Math.max(0, Math.round((liveLineTotalDisplay - otherSum) * 100) / 100);
    setSplitAmounts((prev) => ({
      ...prev,
      [method]: fill > 0 ? String(fill) : '',
    }));
    setError('');
    if (
      fill > 0 &&
      isTransferOrAgencyMethod(method) &&
      !isTransferDetailsComplete(transferDetailsByMethod[method])
    ) {
      openTransferModal(method, fill);
    }
  };

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) {
      setError(t.purchaseValidationNameRequired);
      return;
    }
    const qtyNum = Math.max(1, Math.floor(Number(quantity) || 1));
    const displayUnitCost = Math.max(0, Number(unitCost) || 0);
    const madUnitCost = convertToMad(displayUnitCost, currency);
    const matchedWh = warehouses.find((w) => w.id === warehouseId);

    let payloadBreakdown: PosPaymentSplit[] | undefined;
    let payloadPaymentDetails: PaymentTransferDetails | undefined;

    if (paymentMethod === 'mixed') {
      const activeEntries = COMBINABLE_METHODS.map((m) => ({
        method: m,
        amountDisplay: Math.max(0, Number(splitAmounts[m]) || 0),
      })).filter((x) => x.amountDisplay > 0);

      if (activeEntries.length < 2) {
        setError(t.paymentMixedMinTwoError);
        return;
      }

      if (Math.abs(splitRemainingDisplay) > 0.05) {
        setError(t.paymentMixedTotalMismatchError);
        return;
      }

      for (const entry of activeEntries) {
        if (isTransferOrAgencyMethod(entry.method)) {
          const details = transferDetailsByMethod[entry.method];
          if (!isTransferDetailsComplete(details)) {
            setError(`${t.paymentTransferRequiredForSaveError} ${getPaymentMethodLabel(entry.method, lang)}`);
            openTransferModal(entry.method, entry.amountDisplay);
            return;
          }
        }
      }

      payloadBreakdown = activeEntries.map((entry) => {
        const cleanDetails = isTransferOrAgencyMethod(entry.method)
          ? normalizeTransferDetails(transferDetailsByMethod[entry.method], entry.method)
          : undefined;
        return {
          method: entry.method,
          amount: Math.round(convertToMad(entry.amountDisplay, currency) * 100) / 100,
          ...(cleanDetails ? { transferDetails: cleanDetails } : {}),
        };
      });

      const firstTransferSplit = payloadBreakdown.find((sp) => sp.transferDetails);
      if (firstTransferSplit?.transferDetails) {
        payloadPaymentDetails = firstTransferSplit.transferDetails;
      }
    } else if (isTransferOrAgencyMethod(paymentMethod)) {
      const details = transferDetailsByMethod[paymentMethod];
      if (!isTransferDetailsComplete(details)) {
        setError(`${t.paymentTransferRequiredForSaveError} ${getPaymentMethodLabel(paymentMethod, lang)}`);
        openTransferModal(paymentMethod, liveLineTotalDisplay);
        return;
      }
      payloadPaymentDetails = normalizeTransferDetails(details, paymentMethod);
    }

    const instValidation = validatePortfolioInstrumentsInput(extractedPortfolioInstruments);
    if (!instValidation.ok) {
      setError(t.portfolioValidationRequired);
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSavePurchase(
        supplier.id,
        {
          productId: selectedProductId || undefined,
          productCode: productCode.trim(),
          productName: productName.trim(),
          category: category.trim(),
          warehouseId: warehouseId || undefined,
          warehouseName: matchedWh?.name || '',
          quantity: qtyNum,
          unitCost: madUnitCost,
          purchaseDate: purchaseDate || getLocalDateIso(),
          paymentMethod,
          paymentBreakdown: payloadBreakdown,
          paymentDetails: payloadPaymentDetails,
          paymentInstruments:
            extractedPortfolioInstruments.length > 0 ? extractedPortfolioInstruments : undefined,
          notes: notes.trim(),
        },
        editingPurchase?.id
      );
      resetPurchaseForm();
      setFormOpen(false);
    } catch {
      setError(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const selectorMethods: PurchasePaymentMethod[] =
    editingPurchase?.paymentMethod &&
    !PAYMENT_METHODS.includes(editingPurchase.paymentMethod)
      ? [...PAYMENT_METHODS, editingPurchase.paymentMethod]
      : PAYMENT_METHODS;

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
                {supplier.code}
              </span>
              <span className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                · {getSupplierCategoryLabel(supplier.category, lang)}
              </span>
            </div>
            <h2 className="mt-0.5 truncate font-display text-lg font-bold text-[#0B1F16] sm:text-xl dark:text-[#F2F9F5]">
              {supplier.name}
            </h2>
            <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">{t.suppliersTitle}</p>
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
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Supplier Profile & Totals Card */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 sm:grid-cols-3 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="space-y-1.5 sm:col-span-2">
              {supplier.phone && (() => {
                const whatsappUrl = getCustomerWhatsAppUrl(supplier.phone);
                const telHref = getPhoneTelHref(supplier.phone);
                return (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#0B1F16] dark:text-[#F2F9F5]">
                    {whatsappUrl ? (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t.customerOpenWhatsApp}
                        aria-label={`${t.customerOpenWhatsApp}: ${supplier.phone}`}
                        className="group inline-flex min-h-[40px] items-center gap-2 rounded-lg py-1 font-semibold transition-colors hover:text-[#115E3B] focus-visible:outline-2 focus-visible:outline-[#115E3B] dark:hover:text-[#34D399]"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                        <span
                          dir="ltr"
                          className="tabular-nums underline decoration-[#115E3B]/35 underline-offset-2 group-hover:decoration-[#115E3B] dark:decoration-[#34D399]/35 dark:group-hover:decoration-[#34D399]"
                        >
                          {supplier.phone}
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
                        <span className="tabular-nums">{supplier.phone}</span>
                      </a>
                    )}

                    {whatsappUrl && (
                      <a
                        href={telHref}
                        title={t.customerCallPhone}
                        aria-label={`${t.customerCallPhone}: ${supplier.phone}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE7E0] bg-white text-[#335947] transition-colors hover:bg-[#ECF7F1] hover:text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#9EC0AE] dark:hover:bg-[#162E23] dark:hover:text-[#34D399]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                );
              })()}
              {(supplier.city || supplier.address) && (
                <div className="flex items-start gap-2 text-xs text-[#335947] dark:text-[#9EC0AE]">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                  <span>
                    {[supplier.address, supplier.city].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
              {(() => {
                const fbHref = getCustomerFacebookUrl(supplier.facebookUrl || '');
                const igHref = getCustomerInstagramUrl(supplier.instagramUrl || '');
                const webHref = getCustomerWebsiteUrl(supplier.websiteUrl || '');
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
                          {formatSocialDisplayLabel(supplier.facebookUrl || '', 'facebook')}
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
                          {formatSocialDisplayLabel(supplier.instagramUrl || '', 'instagram')}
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
                          {formatSocialDisplayLabel(supplier.websiteUrl || '', 'website')}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                      </a>
                    )}
                  </div>
                );
              })()}
              {supplier.notes && (
                <p className="text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                  {supplier.notes}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
              <div>
                <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                  {t.supplierTotalSpentLabel}
                </span>
                <span className="tabular-nums font-display text-lg font-bold text-[#115E3B] dark:text-[#34D399]">
                  {formatCurrency(totalSpentMad, currency, lang)}
                </span>
              </div>
              <span className="tabular-nums mt-1 text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                {formatNumber(purchases.length, lang)} {t.supplierPurchasesCountLabel}
              </span>
            </div>
          </div>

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
                <span>{t.supplierAddPurchaseTitle} +</span>
              </button>

              <button
                type="button"
                onClick={() => onExportSupplierExcel(supplier)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] whitespace-nowrap dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#34D399]"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>{t.exportExcel}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onEditProfile(supplier)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3.5 text-xs font-semibold text-[#0B1F16] hover:bg-[#F7FAF8] whitespace-nowrap dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5]"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{t.edit}</span>
            </button>
          </div>

          {/* Section Switcher: Acquisitions vs Supplier Gallery */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-1 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <button
              type="button"
              onClick={() => setActiveSection('purchases')}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors ${
                activeSection === 'purchases'
                  ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                  : 'text-[#335947] hover:bg-white/70 dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
              }`}
            >
              <Package className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t.supplierTabPurchases} ({formatNumber(purchases.length, lang)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('gallery')}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors ${
                activeSection === 'gallery'
                  ? 'bg-[#115E3B] text-white shadow-xs dark:bg-[#10B981] dark:text-[#052E1C]'
                  : 'text-[#335947] hover:bg-white/70 dark:text-[#9EC0AE] dark:hover:bg-[#132B20]'
              }`}
            >
              <Images className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t.supplierTabGallery} ({formatNumber(gallery.length, lang)})
              </span>
            </button>
          </div>

          {activeSection === 'gallery' ? (
            <SupplierGallerySection
              supplier={supplier}
              lang={lang}
              onSaveGalleryImages={onSaveGalleryImages}
              onDeleteGalleryImage={onDeleteGalleryImage}
            />
          ) : (
            <>
              {/* Add / Edit Acquisition Form */}
              {formOpen && (
                <div className="space-y-3 rounded-2xl border border-[#115E3B]/35 bg-[#ECF7F1]/55 p-4 dark:border-[#10B981]/30 dark:bg-[#132B20]/50">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {editingPurchase ? t.edit : t.supplierAddPurchaseTitle}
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

                  <form onSubmit={(e) => void handleSubmitPurchase(e)} className="space-y-3">
                    {error && (
                      <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                        {error}
                      </div>
                    )}

                    {products.length > 0 && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.purchaseProductPickLabel}
                        </label>
                        <select
                          value={selectedProductId}
                          onChange={(e) => handleSelectInventoryProduct(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        >
                          <option value="">{t.purchaseCustomItemOption}</option>
                          {products.map((prod) => (
                            <option key={prod.id} value={prod.id}>
                              {prod.code} — {prod.name} ({formatCurrency(prod.referencePrice, currency, lang)})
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
                          className="font-mono-code min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.purchaseProductNameLabel} *
                        </label>
                        <input
                          type="text"
                          required
                          value={productName}
                          onChange={(e) => setProductName(e.target.value)}
                          placeholder={t.purchaseProductNamePlaceholder}
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.productCategoryLabel}
                        </label>
                        <input
                          type="text"
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          placeholder={t.productCategoryPlaceholder}
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        />
                      </div>
                      {warehouses.length > 0 && (
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                            {t.productWarehouseLabel}
                          </label>
                          <select
                            value={warehouseId}
                            onChange={(e) => setWarehouseId(e.target.value)}
                            className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                          >
                            {warehouses.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.code} — {w.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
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
                          className="tabular-nums min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.supplierUnitCostLabel} ({currency})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={unitCost}
                          onChange={(e) => setUnitCost(e.target.value)}
                          className="tabular-nums min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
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
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.purchasePaymentLabel}
                        </label>
                        <select
                          value={paymentMethod}
                          onChange={(e) =>
                            handlePaymentMethodChange(e.target.value as PurchasePaymentMethod)
                          }
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        >
                          {selectorMethods.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm === 'mixed' ? t.paymentMixed : getPaymentMethodLabel(pm, lang)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {paymentMethod !== 'mixed' && isTransferOrAgencyMethod(paymentMethod) && (
                      <PaymentTransferSummaryBanner
                        method={paymentMethod}
                        details={transferDetailsByMethod[paymentMethod]}
                        lang={lang}
                        onEdit={() => openTransferModal(paymentMethod, liveLineTotalDisplay)}
                      />
                    )}

                    {paymentMethod === 'mixed' && (
                      <div className="space-y-2.5 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                        {COMBINABLE_METHODS.map((method) => {
                          const needsTransferDetails = isTransferOrAgencyMethod(method);
                          const amtNum = Math.max(0, Number(splitAmounts[method]) || 0);
                          const savedDetails = needsTransferDetails
                            ? transferDetailsByMethod[method]
                            : undefined;
                          const detailsComplete = needsTransferDetails
                            ? isTransferDetailsComplete(savedDetails)
                            : false;
                          const showBanner = needsTransferDetails && (amtNum > 0 || Boolean(savedDetails));
                          const label = getPaymentMethodLabel(method, lang);

                          return (
                            <div key={method} className="space-y-1.5">
                              <div className="flex items-center gap-2">
                                {needsTransferDetails ? (
                                  <button
                                    type="button"
                                    onClick={() => openTransferModal(method, amtNum)}
                                    className={`inline-flex min-h-[40px] w-36 shrink-0 items-center justify-between gap-1.5 rounded-xl border px-2.5 text-start text-xs font-bold transition-colors ${
                                      detailsComplete
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                                        : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5]'
                                    }`}
                                  >
                                    <span className="truncate">{label}</span>
                                    {detailsComplete ? (
                                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                                    ) : (
                                      <Edit3 className="h-3.5 w-3.5 shrink-0 text-[#335947] dark:text-[#9EC0AE]" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="w-36 shrink-0 truncate px-1 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                                    {label}
                                  </span>
                                )}

                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={splitAmounts[method] ?? ''}
                                  onChange={(e) =>
                                    setSplitAmounts((prev) => ({
                                      ...prev,
                                      [method]: e.target.value,
                                    }))
                                  }
                                  placeholder="0.00"
                                  className="tabular-nums min-h-[40px] flex-1 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-end text-xs font-bold text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                                />

                                <button
                                  type="button"
                                  onClick={() => handleFillSplitRemaining(method)}
                                  className="min-h-[40px] shrink-0 rounded-xl border border-[#115E3B]/35 bg-[#ECF7F1] px-2.5 text-[11px] font-bold text-[#115E3B] hover:bg-[#DCF0E4] dark:border-[#10B981]/35 dark:bg-[#132B20] dark:text-[#34D399]"
                                >
                                  {t.paymentMixedFillRemainder}
                                </button>
                              </div>

                              {showBanner && (
                                <PaymentTransferSummaryBanner
                                  compact
                                  method={method}
                                  details={savedDetails}
                                  lang={lang}
                                  onEdit={() => openTransferModal(method, amtNum)}
                                />
                              )}
                            </div>
                          );
                        })}

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE7E0] pt-2.5 text-xs font-bold dark:border-[#1E3A2D]">
                          <span className="text-[#335947] dark:text-[#9EC0AE]">
                            {t.paymentMixedActiveCountLabel} :{' '}
                            <span className="tabular-nums text-[#0B1F16] dark:text-[#F2F9F5]">
                              {formatNumber(activeSplitCount, lang)}
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#335947] dark:text-[#9EC0AE]">
                              {t.posSplitRemaining}
                            </span>
                            <span
                              className={`tabular-nums ${
                                isSplitBalanced
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {formatNumber(splitRemainingDisplay, lang)} {currency}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {activePortfolioTypes.length > 0 && (
                      <PortfolioInstrumentFields
                        lang={lang}
                        currency={currency}
                        direction="outgoing"
                        activeTypes={activePortfolioTypes}
                        drafts={instrumentDrafts}
                        onChangeDraft={handleChangeInstrumentDraft}
                        showNotes
                      />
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
                          className="min-h-[42px] w-full rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs text-[#0B1F16] focus:border-[#115E3B] focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5]"
                        />
                      </div>

                      <div className="flex items-center justify-between rounded-xl border border-[#DCE7E0] bg-white px-3 py-2 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]">
                        <span className="text-[#335947] dark:text-[#9EC0AE]">{t.supplierTotalCostLabel}</span>
                        <span className="tabular-nums font-bold text-[#115E3B] dark:text-[#34D399]">
                          {formatNumber(liveLineTotalDisplay, lang)} {currency}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={saving}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] text-xs font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      <Check className="h-4 w-4" />
                      <span>{saving ? t.saving : t.save}</span>
                    </button>
                  </form>
                </div>
              )}

              {/* Acquisitions History List */}
              <div>
                <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  <Package className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                  <span>
                    {t.supplierTabPurchases} ({formatNumber(purchases.length, lang)})
                  </span>
                </h3>

                {purchases.length === 0 ? (
                  <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 py-8 text-center text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]">
                    {t.supplierEmptySubtitle}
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
                                  {formatCurrency(p.unitCost, currency, lang)}
                                </span>
                                <span>·</span>
                                <span>{getPaymentMethodLabel(p.paymentMethod, lang)}</span>
                                {p.category && (
                                  <>
                                    <span>·</span>
                                    <span>{p.category}</span>
                                  </>
                                )}
                                {p.warehouseName && (
                                  <>
                                    <span>·</span>
                                    <span>{p.warehouseName}</span>
                                  </>
                                )}
                              </div>

                              {p.paymentBreakdown && p.paymentBreakdown.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {p.paymentBreakdown.map((sp, idx) => {
                                    const td = sp.transferDetails
                                      ? normalizeTransferDetails(
                                          sp.transferDetails,
                                          isTransferOrAgencyMethod(sp.method) ? sp.method : undefined
                                        )
                                      : undefined;
                                    return (
                                      <span
                                        key={`${p.id}-split-${sp.method}-${idx}`}
                                        className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2 py-0.5 text-[11px] font-medium text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5]"
                                      >
                                        <span className="font-bold text-[#115E3B] dark:text-[#34D399]">
                                          {getPaymentMethodLabel(sp.method, lang)}:
                                        </span>
                                        <span className="tabular-nums font-semibold">
                                          {formatCurrency(sp.amount, currency, lang)}
                                        </span>
                                        {td && (
                                          <span className="text-[#335947] dark:text-[#9EC0AE]">
                                            ({td.depositNumber ? `#${td.depositNumber}` : ''}
                                            {td.name ? ` · ${td.name}` : ''}
                                            {td.phone ? ` · ${td.phone}` : ''}
                                            {td.address ? ` · ${td.address}` : ''})
                                          </span>
                                        )}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}

                              {(!p.paymentBreakdown || p.paymentBreakdown.length === 0) &&
                                p.paymentDetails &&
                                (() => {
                                  const td = normalizeTransferDetails(
                                    p.paymentDetails,
                                    isTransferOrAgencyMethod(p.paymentMethod)
                                      ? p.paymentMethod
                                      : undefined
                                  );
                                  if (!td) return null;
                                  return (
                                    <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                                      <span className="font-mono-code font-bold">
                                        #{td.depositNumber}
                                      </span>
                                      <span>· {td.name}</span>
                                      {td.phone && (
                                        <span dir="ltr" className="tabular-nums">
                                          · {td.phone}
                                        </span>
                                      )}
                                      {td.address && <span>· {td.address}</span>}
                                    </div>
                                  );
                                })()}

                              {p.paymentInstruments && p.paymentInstruments.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {p.paymentInstruments.map((inst, idx) => (
                                    <span
                                      key={`${p.id}-inst-${idx}`}
                                      className="font-mono-code inline-flex items-center gap-1 rounded-lg border border-amber-300/70 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-200"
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

                              {p.notes && (
                                <p className="mt-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                                  {p.notes}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="tabular-nums font-display text-sm font-bold text-[#115E3B] dark:text-[#34D399]">
                                {formatCurrency(p.totalCost, currency, lang)}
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
                                  void onDeletePurchase(supplier.id, p.id);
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
      <PaymentTransferDetailsModal
        open={Boolean(transferModalTarget)}
        method={transferModalTarget?.method || 'transfer'}
        amountDisplay={transferModalTarget?.amountDisplay || 0}
        currency={currency}
        lang={lang}
        initialDetails={
          transferModalTarget ? transferDetailsByMethod[transferModalTarget.method] : undefined
        }
        supplierPrefill={{
          name: supplier.name,
          address: supplier.address,
          city: supplier.city,
          phone: supplier.phone,
        }}
        onSave={(details) => {
          if (!transferModalTarget) return;
          setTransferDetailsByMethod((prev) => ({
            ...prev,
            [transferModalTarget.method]: details,
          }));
          setTransferModalTarget(null);
          setError('');
        }}
        onCancel={() => setTransferModalTarget(null)}
      />
    </div>
  );
}
