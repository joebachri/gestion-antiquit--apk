import { useMemo, useState } from 'react';
import {
  Check,
  FileText,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import type {
  EntrySlip,
  EntrySlipPayload,
  Language,
  PosSaleInstrumentInput,
  Product,
  PurchaseOrder,
  PurchaseOrderLineItem,
  PurchaseOrderPayload,
  PurchasePaymentMethod,
  ShopSettings,
  Supplier,
  UserPermissions,
  Warehouse,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { convertFromMad, convertToMad } from '../utils/currency';
import { generateMonthlyDocNumber } from '../utils/docNumbers';
import { createFullPermissions } from '../utils/permissions';
import {
  printEntrySlipDocument,
  printPurchaseOrderDocument,
} from '../utils/businessDocsPrint';

interface PurchasesModalProps {
  isOpen: boolean;
  lang: Language;
  currency: string;
  shopSettings: ShopSettings;
  permissions?: UserPermissions;
  purchaseOrders: PurchaseOrder[];
  entrySlips: EntrySlip[];
  suppliers: Supplier[];
  products: Product[];
  warehouses: Warehouse[];
  onClose: () => void;
  onCreatePurchaseOrder: (payload: PurchaseOrderPayload) => Promise<PurchaseOrder>;
  onDeletePurchaseOrder: (id: string) => Promise<void>;
  onCreateEntrySlip: (payload: EntrySlipPayload) => Promise<EntrySlip>;
  onDeleteEntrySlip: (id: string) => Promise<void>;
  onOpenNewArticle?: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'warning') => void;
}

interface DraftBcLine {
  productId: string;
  productCode: string;
  supplierCode: string;
  productName: string;
  unit: string;
  quantity: string;
  unitPrice: string;
}

export function PurchasesModal({
  isOpen,
  lang,
  currency,
  shopSettings,
  permissions,
  purchaseOrders,
  entrySlips,
  suppliers,
  products,
  warehouses,
  onClose,
  onCreatePurchaseOrder,
  onDeletePurchaseOrder,
  onCreateEntrySlip,
  onDeleteEntrySlip,
  onOpenNewArticle,
  onNotify,
}: PurchasesModalProps) {
  const t = translations[lang];
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const today = new Date().toISOString().slice(0, 10);
  const perms = permissions || createFullPermissions();

  const [tab, setTab] = useState<'bc' | 'be'>('bc');
  const [creating, setCreating] = useState(false);
  const [creatingBe, setCreatingBe] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // BC Form State
  const [orderDate, setOrderDate] = useState(today);
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [devisNumber, setDevisNumber] = useState('');
  const [shippedTo, setShippedTo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>('cash');
  const [taxExtra, setTaxExtra] = useState('');
  const [shippingHandling, setShippingHandling] = useState('');
  const [otherAmount, setOtherAmount] = useState('');
  const [notes, setNotes] = useState('');

  // Portfolio instrument fields for check / bill_of_exchange / card (outgoing administration)
  const [instBankName, setInstBankName] = useState('');
  const [instNumber, setInstNumber] = useState('');
  const [instHolder, setInstHolder] = useState('');
  const [instPhone, setInstPhone] = useState('');
  const [instReceiptDate, setInstReceiptDate] = useState(today);
  const [instDueDate, setInstDueDate] = useState(today);

  const [lines, setLines] = useState<DraftBcLine[]>([
    {
      productId: '',
      productCode: '',
      supplierCode: '',
      productName: '',
      unit: 'U',
      quantity: '1',
      unitPrice: '0',
    },
  ]);

  // BE Form State
  const [beDate, setBeDate] = useState(today);
  const [beSelectedBcId, setBeSelectedBcId] = useState('');
  const [beBcNumber, setBeBcNumber] = useState('');
  const [beDevisNumber, setBeDevisNumber] = useState('');
  const [beSupplierId, setBeSupplierId] = useState('');
  const [beSupplierName, setBeSupplierName] = useState('');
  const [beWarehouseId, setBeWarehouseId] = useState('');
  const [beProductId, setBeProductId] = useState('');
  const [beProductCode, setBeProductCode] = useState('');
  const [beProductName, setBeProductName] = useState('');
  const [beQuantity, setBeQuantity] = useState('1');
  const [beUnitCost, setBeUnitCost] = useState('0');
  const [beIncrementStock, setBeIncrementStock] = useState(true);
  const [beNotes, setBeNotes] = useState('');

  const nextBcNumber = useMemo(
    () =>
      generateMonthlyDocNumber(
        'BC',
        purchaseOrders.map((p) => p.bcNumber),
        orderDate
      ),
    [purchaseOrders, orderDate]
  );

  const nextBeNumber = useMemo(
    () =>
      generateMonthlyDocNumber(
        'BE',
        entrySlips.map((e) => e.beNumber),
        beDate
      ),
    [entrySlips, beDate]
  );

  const filteredPos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return purchaseOrders;
    return purchaseOrders.filter(
      (po) =>
        po.bcNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.devisNumber.toLowerCase().includes(q)
    );
  }, [purchaseOrders, search]);

  const filteredBes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entrySlips;
    return entrySlips.filter(
      (be) =>
        be.beNumber.toLowerCase().includes(q) ||
        be.supplierName.toLowerCase().includes(q) ||
        be.productName.toLowerCase().includes(q) ||
        be.bcNumber.toLowerCase().includes(q)
    );
  }, [entrySlips, search]);

  // Live BC calculations in display currency -> converted to MAD on submit
  const subtotalLinesDisplay = useMemo(
    () =>
      lines.reduce((s, l) => {
        const q = Math.max(0, Number(l.quantity) || 0);
        const up = Math.max(0, Number(l.unitPrice) || 0);
        return s + q * up;
      }, 0),
    [lines]
  );
  const taxDisplay = Math.max(0, Number(taxExtra) || 0);
  const shipDisplay = Math.max(0, Number(shippingHandling) || 0);
  const otherDisplay = Math.max(0, Number(otherAmount) || 0);
  const totalTtcDisplay = Math.round((subtotalLinesDisplay + taxDisplay + shipDisplay + otherDisplay) * 100) / 100;
  const tva20Display = Math.round(totalTtcDisplay * 0.2 * 100) / 100;
  const totalHtDisplay = Math.round((totalTtcDisplay - tva20Display) * 100) / 100;

  if (!isOpen) return null;

  const inputClass =
    'min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]';

  const resetForm = () => {
    setOrderDate(today);
    setSupplierId('');
    setSupplierName('');
    setDevisNumber('');
    setShippedTo(warehouses.find((w) => w.isDefault)?.name || warehouses[0]?.name || '');
    setPaymentMethod('cash');
    setTaxExtra('');
    setShippingHandling('');
    setOtherAmount('');
    setNotes('');
    setInstBankName('');
    setInstNumber('');
    setInstHolder('');
    setInstPhone('');
    setInstReceiptDate(today);
    setInstDueDate(today);
    setLines([
      {
        productId: '',
        productCode: '',
        supplierCode: '',
        productName: '',
        unit: 'U',
        quantity: '1',
        unitPrice: '0',
      },
    ]);
    setErrorMsg('');
  };

  const resetBeForm = () => {
    setBeDate(today);
    setBeSelectedBcId('');
    setBeBcNumber('');
    setBeDevisNumber('');
    setBeSupplierId('');
    setBeSupplierName('');
    setBeWarehouseId(warehouses.find((w) => w.isDefault)?.id || warehouses[0]?.id || '');
    setBeProductId('');
    setBeProductCode('');
    setBeProductName('');
    setBeQuantity('1');
    setBeUnitCost('0');
    setBeIncrementStock(true);
    setBeNotes('');
    setErrorMsg('');
  };

  const handleSaveBe = async (andPrint: boolean) => {
    const cleanProductName = beProductName.trim();
    if (!cleanProductName) {
      setErrorMsg(
        isAr
          ? 'أدخل اسم المنتج أو اختره من القائمة.'
          : isEn
          ? 'Enter or select a product.'
          : isEs
          ? 'Introduzca o seleccione un producto.'
          : 'Saisissez ou sélectionnez un produit.'
      );
      return;
    }
    const qty = Math.floor(Number(beQuantity) || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      setErrorMsg(
        isAr
          ? 'أدخل كمية صالحة أكبر من صفر.'
          : isEn
          ? 'Enter a valid quantity (> 0).'
          : isEs
          ? 'Introduzca una cantidad válida (> 0).'
          : 'Saisissez une quantité valide (> 0).'
      );
      return;
    }

    const selectedWh = warehouses.find((w) => w.id === beWarehouseId);
    const unitCostMad = convertToMad(Math.max(0, Number(beUnitCost) || 0), currency);

    setSaving(true);
    setErrorMsg('');
    try {
      const created = await onCreateEntrySlip({
        entryDate: beDate,
        supplierId: beSupplierId || undefined,
        supplierName: beSupplierName.trim() || undefined,
        devisNumber: beDevisNumber.trim() || undefined,
        bcNumber: beBcNumber.trim() || undefined,
        warehouseId: beWarehouseId || undefined,
        warehouseName: selectedWh?.name || undefined,
        productId: beProductId || undefined,
        productCode: beProductCode.trim() || undefined,
        productName: cleanProductName,
        quantity: qty,
        unitCost: unitCostMad,
        notes: beNotes.trim() || undefined,
        incrementStock: Boolean(beProductId && beIncrementStock),
      });
      if (andPrint) {
        await printEntrySlipDocument(created, shopSettings, currency, lang);
      }
      resetBeForm();
      setCreatingBe(false);
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBc = async (andPrint: boolean) => {
    const cleanSup = supplierName.trim();
    if (!cleanSup) {
      setErrorMsg(t.bcSupplierNameLabel);
      return;
    }
    const validItems: PurchaseOrderLineItem[] = lines
      .map((l) => {
        const qty = Math.max(0, Number(l.quantity) || 0);
        const upMad = convertToMad(Math.max(0, Number(l.unitPrice) || 0), currency);
        return {
          productId: l.productId || undefined,
          productCode: l.productCode || undefined,
          supplierCode: l.supplierCode.trim() || undefined,
          productName: l.productName.trim(),
          unit: l.unit.trim() || 'U',
          quantity: qty,
          unitPrice: upMad,
          totalPrice: Math.round(qty * upMad * 100) / 100,
        };
      })
      .filter((i) => i.productName && i.quantity > 0);

    if (validItems.length === 0) {
      setErrorMsg(
        isAr
          ? 'أضف منتجاً واحداً على الأقل.'
          : isEn
          ? 'Add at least one valid item.'
          : isEs
          ? 'Añada al menos un artículo válido.'
          : 'Ajoutez au moins un article valide.'
      );
      return;
    }

    let paymentInstrument: PosSaleInstrumentInput | undefined;
    if (paymentMethod === 'check' || paymentMethod === 'bill_of_exchange') {
      const effectiveHolder = instHolder.trim() || cleanSup;
      const effectiveReceipt = instReceiptDate.trim() || orderDate;
      const effectiveDue = instDueDate.trim();
      if (
        !instBankName.trim() ||
        !instNumber.trim() ||
        !effectiveHolder ||
        !instPhone.trim() ||
        !effectiveReceipt ||
        !effectiveDue
      ) {
        setErrorMsg(t.portfolioValidationRequired);
        return;
      }
      paymentInstrument = {
        instrumentType: paymentMethod,
        direction: 'outgoing',
        partyRole: 'administration',
        bankName: instBankName.trim(),
        instrumentNumber: instNumber.trim(),
        holderName: effectiveHolder,
        customerPhone: instPhone.trim(),
        amount: convertToMad(totalTtcDisplay, currency),
        dueDate: effectiveDue,
        receiptDate: effectiveReceipt,
      };
    } else if (paymentMethod === 'card') {
      if (!instNumber.trim() && !instBankName.trim()) {
        setErrorMsg(t.portfolioValidationCardRequired);
        return;
      }
      paymentInstrument = {
        instrumentType: 'card',
        direction: 'outgoing',
        partyRole: 'administration',
        bankName: instBankName.trim(),
        instrumentNumber: instNumber.trim(),
        holderName: instHolder.trim() || cleanSup,
        customerPhone: instPhone.trim(),
        amount: convertToMad(totalTtcDisplay, currency),
        dueDate: instDueDate || orderDate,
        receiptDate: instReceiptDate || orderDate,
      };
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const created = await onCreatePurchaseOrder({
        orderDate,
        supplierId: supplierId || undefined,
        supplierName: cleanSup,
        devisNumber: devisNumber.trim(),
        shippedTo: shippedTo.trim(),
        paymentMethod,
        items: validItems,
        tvaRate: 20,
        taxExtra: convertToMad(taxDisplay, currency),
        shippingHandling: convertToMad(shipDisplay, currency),
        otherAmount: convertToMad(otherDisplay, currency),
        notes: notes.trim(),
        paymentInstrument,
      });
      onNotify?.(t.bcSavedToast, 'success');
      if (andPrint) {
        await printPurchaseOrderDocument(created, shopSettings, currency, lang);
      }
      resetForm();
      setCreating(false);
    } catch {
      setErrorMsg(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DCE7E0] px-5 py-4 dark:border-[#1E3A2D]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
              <ShoppingCart className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.achatsNavLabel}
              </h2>
              <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">
                {t.achatsSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#335947] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Section tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab('bc');
                  setCreating(false);
                  setCreatingBe(false);
                  setErrorMsg('');
                }}
                className={`min-h-[44px] rounded-xl px-4 text-xs font-bold transition-colors ${
                  tab === 'bc'
                    ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                }`}
              >
                {t.bcTitle} ({formatNumber(purchaseOrders.length, lang)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('be');
                  setCreating(false);
                  setCreatingBe(false);
                  setErrorMsg('');
                }}
                className={`min-h-[44px] rounded-xl px-4 text-xs font-bold transition-colors ${
                  tab === 'be'
                    ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'border border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                }`}
              >
                {t.beSectionTitle} ({formatNumber(entrySlips.length, lang)})
              </button>
            </div>

            {tab === 'bc' && !creating && perms.canManagePurchases && (
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setCreating(true);
                }}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <Plus className="h-4 w-4" />
                <span>{t.bcNewButton}</span>
              </button>
            )}

            {tab === 'be' && !creatingBe && (
              <div className="flex flex-wrap items-center gap-2">
                {onOpenNewArticle && perms.canManageProducts && (
                  <button
                    type="button"
                    onClick={onOpenNewArticle}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3.5 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#34D399]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t.beOpenNewArticleBtn}</span>
                  </button>
                )}
                {perms.canManagePurchases && (
                  <button
                    type="button"
                    onClick={() => {
                      resetBeForm();
                      setCreatingBe(true);
                    }}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t.beNewButton}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {tab === 'bc' && creating ? (
            <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8]/60 p-4 dark:border-[#1E3A2D] dark:bg-[#091611]/60">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.bcNewButton} · <span className="tabular-nums text-[#115E3B] dark:text-[#34D399]">{nextBcNumber}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-[#335947] hover:bg-white dark:text-[#9EC0AE]"
                >
                  {t.cancel}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcOrderDateLabel}
                  </label>
                  <input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcDevisNumLabel}
                  </label>
                  <input
                    type="text"
                    value={devisNumber}
                    onChange={(e) => setDevisNumber(e.target.value)}
                    placeholder="D-..."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcNumberLabel}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={nextBcNumber}
                    className={`${inputClass} tabular-nums font-bold`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.supplierSelectLabel}
                  </label>
                  <select
                    value={supplierId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSupplierId(nextId);
                      const sup = suppliers.find((s) => s.id === nextId);
                      if (sup) {
                        setSupplierName(sup.name);
                        setInstHolder(sup.name);
                        setInstPhone(sup.phone || '');
                      }
                    }}
                    className={inputClass}
                  >
                    <option value="">{t.supplierNoSupplierOption}</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcSupplierNameLabel} *
                  </label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => {
                      setSupplierName(e.target.value);
                      if (supplierId) setSupplierId('');
                    }}
                    placeholder={t.supplierPlaceholder}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcShipToLabel}
                  </label>
                  <input
                    type="text"
                    value={shippedTo}
                    onChange={(e) => setShippedTo(e.target.value)}
                    placeholder={warehouses[0]?.name || (isAr ? 'المتجر / المستودع' : isEn ? 'Shop / Warehouse' : isEs ? 'Tienda / Almacén' : 'Magasin / Entrepôt')}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcPaymentLabel}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PurchasePaymentMethod)}
                    className={inputClass}
                  >
                    <option value="cash">{t.paymentCash}</option>
                    <option value="transfer">{t.paymentTransfer}</option>
                    <option value="check">{t.paymentCheck}</option>
                    <option value="bill_of_exchange">{t.paymentBillOfExchange}</option>
                    <option value="card">{t.paymentCard}</option>
                    <option value="wafacash">{t.paymentWafacash}</option>
                    <option value="cashplus">{t.paymentCashplus}</option>
                    <option value="chaabicash">{t.paymentChaabicash}</option>
                    <option value="baridcash">{t.paymentBaridcash}</option>
                    <option value="damancash">{t.paymentDamancash}</option>
                    <option value="credit">{t.paymentCredit}</option>
                    <option value="other">{t.paymentOther}</option>
                  </select>
                </div>
              </div>

              {(paymentMethod === 'check' || paymentMethod === 'bill_of_exchange' || paymentMethod === 'card') && (
                <div className="space-y-2.5 rounded-xl border border-[#115E3B]/25 bg-[#ECF7F1]/60 p-3.5 dark:border-[#10B981]/30 dark:bg-[#132B20]/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {t.posInstrumentSectionTitle}
                    </span>
                    <span className="inline-flex items-center rounded-lg border border-[#D97706]/35 bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-bold text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#2B1F0B] dark:text-[#FBBF24]">
                      {t.portfolioDirectionOutgoing}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioBankLabel}
                        {paymentMethod !== 'card' && <span className="text-red-600"> *</span>}
                      </label>
                      <input
                        type="text"
                        value={instBankName}
                        onChange={(e) => setInstBankName(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioNumberLabel}
                        <span className="text-red-600"> *</span>
                      </label>
                      <input
                        type="text"
                        value={instNumber}
                        onChange={(e) => setInstNumber(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioHolderLabel}
                        <span className="text-red-600"> *</span>
                      </label>
                      <input
                        type="text"
                        value={instHolder}
                        onChange={(e) => setInstHolder(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioSupplierPhoneLabel}
                        {paymentMethod !== 'card' && <span className="text-red-600"> *</span>}
                      </label>
                      <input
                        type="tel"
                        value={instPhone}
                        onChange={(e) => setInstPhone(e.target.value)}
                        placeholder="+212 6..."
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioReceiptDateLabel}
                        {paymentMethod !== 'card' && <span className="text-red-600"> *</span>}
                      </label>
                      <input
                        type="date"
                        value={instReceiptDate}
                        onChange={(e) => setInstReceiptDate(e.target.value)}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.portfolioDueDateLabel}
                        {paymentMethod !== 'card' && <span className="text-red-600"> *</span>}
                      </label>
                      <input
                        type="date"
                        value={instDueDate}
                        onChange={(e) => setInstDueDate(e.target.value)}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Lines table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {t.posCartTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setLines((prev) => [
                        ...prev,
                        {
                          productId: '',
                          productCode: '',
                          supplierCode: '',
                          productName: '',
                          unit: 'U',
                          quantity: '1',
                          unitPrice: '0',
                        },
                      ])
                    }
                    className="flex min-h-[38px] items-center gap-1 rounded-lg border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isAr ? 'إضافة سطر' : isEn ? 'Add line' : isEs ? 'Añadir línea' : 'Ajouter ligne'}</span>
                  </button>
                </div>

                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-[#DCE7E0] bg-white p-3 sm:grid-cols-12 dark:border-[#1E3A2D] dark:bg-[#0F2119]"
                  >
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.adjustmentProductLabel}
                      </label>
                      <select
                        value={line.productId}
                        onChange={(e) => {
                          const pId = e.target.value;
                          const prod = products.find((p) => p.id === pId);
                          setLines((prev) =>
                            prev.map((item, i) =>
                              i !== idx
                                ? item
                                : prod
                                ? {
                                    ...item,
                                    productId: prod.id,
                                    productCode: prod.code,
                                    productName: prod.name,
                                    unitPrice: String(
                                      convertFromMad(prod.referencePrice || 0, currency)
                                    ),
                                  }
                                : { ...item, productId: '', productCode: '' }
                            )
                          );
                        }}
                        className={inputClass}
                      >
                        <option value="">{isAr ? '— منتج مخصص —' : isEn ? '— Custom item —' : isEs ? '— Artículo personalizado —' : '— Saisie libre —'}</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} · {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.bcSupplierItemCodeLabel}
                      </label>
                      <input
                        type="text"
                        value={line.supplierCode}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, supplierCode: e.target.value } : it))
                          )
                        }
                        placeholder="REF-F..."
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {isAr ? 'التسمية *' : isEn ? 'Description *' : isEs ? 'Descripción *' : 'Désignation *'}
                      </label>
                      <input
                        type="text"
                        value={line.productName}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, productName: e.target.value } : it))
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.bcUnitLabel}
                      </label>
                      <input
                        type="text"
                        value={line.unit}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, unit: e.target.value } : it))
                          )
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {isAr ? 'الكمية' : isEn ? 'Qty' : isEs ? 'Cant.' : 'Qté'}
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it))
                          )
                        }
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-end gap-1.5">
                      <div className="flex-1">
                        <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                          {isAr ? `س.و. (${currency})` : isEn ? `Unit Price (${currency})` : isEs ? `P.U. (${currency})` : `P.U. (${currency})`}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={line.unitPrice}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((it, i) => (i === idx ? { ...it, unitPrice: e.target.value } : it))
                            )
                          }
                          className={`${inputClass} tabular-nums`}
                        />
                      </div>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={t.delete}
                          className="flex h-[44px] w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Extra charges + live totals */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.bcTaxExtraLabel}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={taxExtra}
                      onChange={(e) => setTaxExtra(e.target.value)}
                      placeholder="0"
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.bcShippingLabel}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={shippingHandling}
                      onChange={(e) => setShippingHandling(e.target.value)}
                      placeholder="0"
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                      {t.bcOtherChargesLabel}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={otherAmount}
                      onChange={(e) => setOtherAmount(e.target.value)}
                      placeholder="0"
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>
                </div>

                <div className="space-y-1 rounded-xl border border-[#115E3B]/30 bg-white p-3 text-xs tabular-nums dark:border-[#10B981]/30 dark:bg-[#0F2119]">
                  <div className="flex justify-between text-[#335947] dark:text-[#9EC0AE]">
                    <span>{t.bcSubtotalHtLabel}</span>
                    <span>{formatCurrency(convertToMad(subtotalLinesDisplay, currency), currency, lang)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    <span>{t.bcTotalHtLabel}</span>
                    <span>{formatCurrency(convertToMad(totalHtDisplay, currency), currency, lang)}</span>
                  </div>
                  <div className="flex justify-between text-[#335947] dark:text-[#9EC0AE]">
                    <span>{t.bcTva20Label}</span>
                    <span>{formatCurrency(convertToMad(tva20Display, currency), currency, lang)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#DCE7E0] pt-1.5 text-sm font-extrabold text-[#115E3B] dark:border-[#1E3A2D] dark:text-[#34D399]">
                    <span>{t.bcTotalTtcLabel}</span>
                    <span>{formatCurrency(convertToMad(totalTtcDisplay, currency), currency, lang)}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBc(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-[#10B981] dark:text-[#34D399]"
                >
                  <Check className="h-4 w-4" />
                  <span>{saving ? t.saving : t.save}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBc(true)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <Printer className="h-4 w-4" />
                  <span>{t.bcSaveAndPrint}</span>
                </button>
              </div>
            </div>
          ) : tab === 'be' && creatingBe ? (
            <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8]/60 p-4 dark:border-[#1E3A2D] dark:bg-[#091611]/60">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {t.beNewButton} · <span className="tabular-nums text-[#115E3B] dark:text-[#34D399]">{nextBeNumber}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setCreatingBe(false)}
                  className="min-h-[36px] rounded-lg px-3 text-xs font-semibold text-[#335947] hover:bg-white dark:text-[#9EC0AE] dark:hover:bg-[#0F2119]"
                >
                  {t.cancel}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.beEntryDateLabel}
                  </label>
                  <input
                    type="date"
                    value={beDate}
                    onChange={(e) => setBeDate(e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.beDevisNumLabel}
                  </label>
                  <input
                    type="text"
                    value={beDevisNumber}
                    onChange={(e) => setBeDevisNumber(e.target.value)}
                    placeholder="D-..."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.beNumberLabel}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={nextBeNumber}
                    className={`${inputClass} tabular-nums font-bold`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {isAr ? 'ربط بأمر شراء (BC)' : isEn ? 'Link existing PO (BC)' : isEs ? 'Asociar pedido (BC)' : 'Associer un BC existant'}
                  </label>
                  <select
                    value={beSelectedBcId}
                    onChange={(e) => {
                      const nextPoId = e.target.value;
                      setBeSelectedBcId(nextPoId);
                      const po = purchaseOrders.find((p) => p.id === nextPoId);
                      if (po) {
                        setBeBcNumber(po.bcNumber);
                        if (po.devisNumber) setBeDevisNumber(po.devisNumber);
                        if (po.supplierId) setBeSupplierId(po.supplierId);
                        if (po.supplierName) setBeSupplierName(po.supplierName);
                        const matchedWh = warehouses.find(
                          (w) => w.name.toLowerCase() === (po.shippedTo || '').trim().toLowerCase()
                        );
                        if (matchedWh) setBeWarehouseId(matchedWh.id);
                        const firstItem = po.items[0];
                        if (firstItem) {
                          setBeProductId(firstItem.productId || '');
                          setBeProductCode(firstItem.productCode || firstItem.supplierCode || '');
                          setBeProductName(firstItem.productName || '');
                          setBeQuantity(String(firstItem.quantity || 1));
                          setBeUnitCost(String(convertFromMad(firstItem.unitPrice || 0, currency)));
                        }
                      }
                    }}
                    className={inputClass}
                  >
                    <option value="">{isAr ? '— اختياري —' : isEn ? '— Manual entry —' : isEs ? '— Entrada manual —' : '— Saisie manuelle —'}</option>
                    {purchaseOrders.map((po) => (
                      <option key={po.id} value={po.id}>
                        {po.bcNumber} · {po.supplierName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.beBcNumLabel}
                  </label>
                  <input
                    type="text"
                    value={beBcNumber}
                    onChange={(e) => setBeBcNumber(e.target.value)}
                    placeholder="BC26110001"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.supplierSelectLabel}
                  </label>
                  <select
                    value={beSupplierId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setBeSupplierId(nextId);
                      const sup = suppliers.find((s) => s.id === nextId);
                      if (sup) setBeSupplierName(sup.name);
                    }}
                    className={inputClass}
                  >
                    <option value="">{t.supplierNoSupplierOption}</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcSupplierNameLabel}
                  </label>
                  <input
                    type="text"
                    value={beSupplierName}
                    onChange={(e) => {
                      setBeSupplierName(e.target.value);
                      if (beSupplierId) setBeSupplierId('');
                    }}
                    placeholder={t.supplierPlaceholder}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.warehousesTitle}
                  </label>
                  <select
                    value={beWarehouseId}
                    onChange={(e) => setBeWarehouseId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">{isAr ? '— بدون مستودع —' : isEn ? '— None —' : isEs ? '— Ninguno —' : '— Aucun —'}</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#DCE7E0] bg-white p-3.5 sm:grid-cols-12 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
                <div className="sm:col-span-4">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.adjustmentProductLabel}
                  </label>
                  <select
                    value={beProductId}
                    onChange={(e) => {
                      const pId = e.target.value;
                      setBeProductId(pId);
                      const prod = products.find((p) => p.id === pId);
                      if (prod) {
                        setBeProductCode(prod.code);
                        setBeProductName(prod.name);
                        setBeUnitCost(String(convertFromMad(prod.referencePrice || 0, currency)));
                        if (!beWarehouseId && prod.warehouseId) {
                          setBeWarehouseId(prod.warehouseId);
                        }
                      } else {
                        setBeProductCode('');
                      }
                    }}
                    className={inputClass}
                  >
                    <option value="">{isAr ? '— منتج مخصص / إدخال حر —' : isEn ? '— Custom item —' : isEs ? '— Artículo personalizado —' : '— Saisie libre —'}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {isAr ? 'الرمز' : isEs ? 'Código' : 'Code'}
                  </label>
                  <input
                    type="text"
                    value={beProductCode}
                    onChange={(e) => setBeProductCode(e.target.value)}
                    placeholder="L0001"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {isAr ? 'اسم المنتج *' : isEn ? 'Description *' : isEs ? 'Descripción *' : 'Désignation *'}
                  </label>
                  <input
                    type="text"
                    value={beProductName}
                    onChange={(e) => setBeProductName(e.target.value)}
                    placeholder={isAr ? 'اسم المنتج...' : isEn ? 'Item name...' : isEs ? 'Nombre del artículo...' : 'Nom de l’article...'}
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {isAr ? 'الكمية *' : isEn ? 'Qty *' : isEs ? 'Cant. *' : 'Qté *'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={beQuantity}
                    onChange={(e) => setBeQuantity(e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {isAr ? `السعر (${currency})` : isEn ? `Cost (${currency})` : isEs ? `Coste (${currency})` : `Coût (${currency})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={beUnitCost}
                    onChange={(e) => setBeUnitCost(e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              </div>

              {beProductId && (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#115E3B]/25 bg-[#ECF7F1]/60 px-3.5 py-2.5 text-xs font-semibold text-[#0B1F16] dark:border-[#10B981]/30 dark:bg-[#132B20]/60 dark:text-[#F2F9F5]">
                  <input
                    type="checkbox"
                    checked={beIncrementStock}
                    onChange={(e) => setBeIncrementStock(e.target.checked)}
                    className="h-4 w-4 accent-[#115E3B] dark:accent-[#10B981]"
                  />
                  <span>{t.beAddToStockLabel}</span>
                </label>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.warehouseNotesLabel}
                  </label>
                  <input
                    type="text"
                    value={beNotes}
                    onChange={(e) => setBeNotes(e.target.value)}
                    placeholder={isAr ? 'ملاحظات اختيارية...' : isEn ? 'Optional notes...' : isEs ? 'Notas opcionales...' : 'Remarques éventuelles...'}
                    className={inputClass}
                  />
                </div>
                <div className="flex items-center justify-between rounded-xl border border-[#115E3B]/30 bg-white px-3.5 py-2.5 text-xs tabular-nums dark:border-[#10B981]/30 dark:bg-[#0F2119]">
                  <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {isAr ? 'المجموع' : 'Total'}
                  </span>
                  <span className="text-sm font-extrabold text-[#115E3B] dark:text-[#34D399]">
                    {formatCurrency(
                      convertToMad(
                        Math.max(0, Number(beQuantity) || 0) * Math.max(0, Number(beUnitCost) || 0),
                        currency
                      ),
                      currency,
                      lang
                    )}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBe(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-[#10B981] dark:text-[#34D399]"
                >
                  <Check className="h-4 w-4" />
                  <span>{saving ? t.saving : t.save}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBe(true)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <Printer className="h-4 w-4" />
                  <span>{t.beSaveAndPrint}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-[#6B8A79]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isAr ? 'بحث...' : isEn ? 'Search by No., supplier, quote...' : isEs ? 'Buscar por n.º, proveedor, presupuesto...' : 'Rechercher par N°, fournisseur, devis...'}
                  className={`${inputClass} ps-10`}
                />
              </div>

              {tab === 'bc' ? (
                filteredPos.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#DCE7E0] p-8 text-center text-sm text-[#6B8A79] dark:border-[#1E3A2D]">
                    {isAr
                      ? 'لا توجد أوامر شراء مسجلة'
                      : isEn
                      ? 'No purchase orders (PO) recorded.'
                      : isEs
                      ? 'No hay órdenes de compra (BC) registradas.'
                      : 'Aucun bon de commande (BC) enregistré.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredPos.map((po) => {
                      const lineSum = (po.items || []).reduce(
                        (s, it) => s + (Number(it.totalPrice) || 0),
                        0
                      );
                      const displayTtc =
                        Math.round(
                          (lineSum +
                            (po.taxExtra || 0) +
                            (po.shippingHandling || 0) +
                            (po.otherAmount || 0)) *
                            100
                        ) / 100;
                      return (
                      <div
                        key={po.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5] tabular-nums">
                            {po.bcNumber} · {po.supplierName}
                          </div>
                          <div className="text-xs text-[#335947] dark:text-[#9EC0AE] tabular-nums">
                            {po.orderDate} · {po.items.length} {isAr ? 'منتج' : isEn ? 'item(s)' : isEs ? 'artículo(s)' : 'art.'} ·{' '}
                            {isAr ? 'شامل الضريبة' : isEn ? 'Incl. Tax' : isEs ? 'IVA incl.' : 'TTC'}:{' '}
                            <strong className="text-[#115E3B] dark:text-[#34D399]">
                              {formatCurrency(displayTtc, currency, lang)}
                            </strong>
                          </div>
                          {(po.createdByUserName || po.branchName) && (
                            <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                              {[
                                po.createdByUserName ? `${t.operatorLabel}: ${po.createdByUserName}` : '',
                                po.branchName ? `${t.branchMetaLabel}: ${po.branchName}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void printPurchaseOrderDocument(po, shopSettings, currency, lang)}
                            className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                          >
                            <Printer className="h-4 w-4" />
                            <span>{t.reportPrintNow}</span>
                          </button>
                          {perms.canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => void onDeletePurchaseOrder(po.id)}
                              aria-label={t.delete}
                              className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:bg-[#0F2119] dark:text-red-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )
              ) : filteredBes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCE7E0] p-8 text-center text-sm text-[#6B8A79] dark:border-[#1E3A2D]">
                  {isAr
                    ? 'لا توجد أوصول إدخال مسجلة'
                    : isEn
                    ? 'No entry slips (BE) recorded.'
                    : isEs
                    ? 'No hay vales de entrada (BE) registrados.'
                    : "Aucun bon d'entrée (BE) enregistré."}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredBes.map((be) => (
                    <div
                      key={be.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5] tabular-nums">
                          <FileText className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />
                          <span>
                            {be.beNumber} · {be.productCode ? `${be.productCode} — ` : ''}
                            {be.productName}
                          </span>
                        </div>
                        <div className="text-xs text-[#335947] dark:text-[#9EC0AE] tabular-nums">
                          {be.entryDate} · {be.supplierName || '—'} · {be.warehouseName || '—'} ·{' '}
                          {isAr ? 'الكمية' : isEn ? 'Qty' : isEs ? 'Cant.' : 'Qté'}: {formatNumber(be.quantity, lang)}
                        </div>
                        {(be.createdByUserName || be.branchName) && (
                          <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                            {[
                              be.createdByUserName ? `${t.operatorLabel}: ${be.createdByUserName}` : '',
                              be.branchName ? `${t.branchMetaLabel}: ${be.branchName}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void printEntrySlipDocument(be, shopSettings, currency, lang)}
                          className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                        >
                          <Printer className="h-4 w-4" />
                          <span>{t.reportPrintNow}</span>
                        </button>
                        {perms.canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => void onDeleteEntrySlip(be.id)}
                            aria-label={t.delete}
                            className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:bg-[#0F2119] dark:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
