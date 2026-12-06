import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  Hash,
  MapPin,
  Package,
  Phone,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import { formatNumber, translations } from '../i18n';
import type {
  Language,
  PosInvoice,
  Product,
  ShippingMethod,
  ShippingSlip,
  ShippingSlipPayload,
  ShippingStatus,
  ShopSettings,
} from '../types';
import {
  printShippingDocument,
  shippingMethodLabel,
  shippingStatusLabel,
} from '../utils/businessDocsPrint';
import { buildProductQrUrl, generateQrDataUrl } from '../utils/qr';

interface ShippingModalProps {
  open: boolean;
  shipments: ShippingSlip[];
  products: Product[];
  invoices: PosInvoice[];
  shopSettings?: ShopSettings;
  initialDraft?: Partial<ShippingSlipPayload> | null;
  lang: Language;
  onCreate: (payload: ShippingSlipPayload) => Promise<ShippingSlip>;
  onUpdate: (id: string, payload: Partial<ShippingSlipPayload>) => Promise<ShippingSlip>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

const CARRIER_METHODS: ShippingMethod[] = [
  'ctm',
  'cashplus',
  'chaabicash',
  'wafacash',
  'amana',
  'public_transport',
  'transport_company',
];

const STATUS_BADGE_CLASSES: Record<ShippingStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  shipped: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  cancelled: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
};

export const ShippingModal: React.FC<ShippingModalProps> = ({
  open,
  shipments,
  products,
  invoices,
  shopSettings,
  initialDraft,
  lang,
  onCreate,
  onUpdate,
  onDelete,
  onClose,
}) => {
  const t = translations[lang];
  const today = new Date().toISOString().slice(0, 10);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('ctm');
  const [carrierDetails, setCarrierDetails] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [productId, setProductId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [shipDate, setShipDate] = useState(today);
  const [status, setStatus] = useState<ShippingStatus>('pending');
  const [includeQrCode, setIncludeQrCode] = useState(true);
  const [notes, setNotes] = useState('');
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ShippingStatus | 'all'>('all');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId),
    [products, productId]
  );

  const selectedInvoice = useMemo(
    () => invoices.find((inv) => inv.id === invoiceId),
    [invoices, invoiceId]
  );

  const resetForm = (draft?: Partial<ShippingSlipPayload> | null) => {
    setEditingId(null);
    setShippingMethod(draft?.shippingMethod || 'ctm');
    setCarrierDetails(draft?.carrierDetails || '');
    setRecipientName(draft?.recipientName || '');
    setRecipientAddress(draft?.recipientAddress || '');
    setRecipientPhone(draft?.recipientPhone || '');
    setTrackingNumber(draft?.trackingNumber || '');
    setProductId(draft?.productId || '');
    setInvoiceId(draft?.invoiceId || '');
    setShipDate(draft?.shipDate || new Date().toISOString().slice(0, 10));
    setStatus(draft?.status || 'pending');
    setIncludeQrCode(draft?.includeQrCode !== undefined ? Boolean(draft.includeQrCode) : true);
    setNotes(draft?.notes || '');
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    resetForm(initialDraft);
    setToast(null);
  }, [open, initialDraft]);

  const effectiveQrPayload = useMemo(() => {
    if (!includeQrCode) return '';
    if (selectedProduct) {
      return buildProductQrUrl(selectedProduct, {
        storeName: shopSettings?.storeName,
        whatsappPhone: shopSettings?.whatsappPhone,
        publicAppUrl: shopSettings?.publicAppUrl,
      });
    }
    if (initialDraft?.qrTargetUrl) return initialDraft.qrTargetUrl;
    if (initialDraft?.productCode) return `GA-QR-${initialDraft.productCode}`;
    return '';
  }, [includeQrCode, selectedProduct, shopSettings, initialDraft]);

  useEffect(() => {
    let active = true;
    if (!open || !includeQrCode || !effectiveQrPayload) {
      setQrPreviewUrl('');
      return;
    }
    generateQrDataUrl(effectiveQrPayload, 160)
      .then((url) => {
        if (active) setQrPreviewUrl(url);
      })
      .catch(() => {
        if (active) setQrPreviewUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, includeQrCode, effectiveQrPayload]);

  const handleSelectInvoice = (nextInvId: string) => {
    setInvoiceId(nextInvId);
    const inv = invoices.find((x) => x.id === nextInvId);
    if (!inv) return;
    if (!recipientName.trim() && inv.customerName) setRecipientName(inv.customerName);
    if (!recipientPhone.trim() && inv.customerPhone) setRecipientPhone(inv.customerPhone);
    if (!recipientAddress.trim() && inv.customerAddress) setRecipientAddress(inv.customerAddress);
    if (!productId && inv.productId) {
      const prodExists = products.some((p) => p.id === inv.productId);
      if (prodExists) setProductId(inv.productId);
    }
  };

  const kpis = useMemo(() => {
    return {
      total: shipments.length,
      pending: shipments.filter((s) => s.status === 'pending').length,
      shipped: shipments.filter((s) => s.status === 'shipped').length,
      delivered: shipments.filter((s) => s.status === 'delivered').length,
    };
  }, [shipments]);

  const filteredShipments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shipments.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        s.shippingNumber,
        s.trackingNumber,
        s.recipientName,
        s.recipientPhone,
        s.recipientAddress,
        s.blNumber || '',
        s.productCode || '',
        s.productName || '',
        s.carrierDetails || '',
        shippingMethodLabel(s.shippingMethod, lang),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [shipments, searchQuery, statusFilter, lang]);

  if (!open) return null;

  const buildPayload = (): ShippingSlipPayload => ({
    shippingMethod,
    carrierDetails: carrierDetails.trim(),
    recipientName: recipientName.trim(),
    recipientAddress: recipientAddress.trim(),
    recipientPhone: recipientPhone.trim(),
    trackingNumber: trackingNumber.trim(),
    productId: productId || initialDraft?.productId || undefined,
    productCode: selectedProduct?.code || initialDraft?.productCode || undefined,
    productName: selectedProduct?.name || initialDraft?.productName || undefined,
    invoiceId: invoiceId || initialDraft?.invoiceId || undefined,
    blNumber:
      selectedInvoice?.blNumber ||
      selectedInvoice?.invoiceNumber ||
      initialDraft?.blNumber ||
      undefined,
    includeQrCode,
    qrTargetUrl: includeQrCode ? effectiveQrPayload || undefined : undefined,
    shipDate: shipDate || new Date().toISOString().slice(0, 10),
    status,
    notes: notes.trim(),
  });

  const handleSave = async (andPrint: boolean) => {
    if (
      !recipientName.trim() ||
      !recipientAddress.trim() ||
      !recipientPhone.trim() ||
      !trackingNumber.trim()
    ) {
      setError(t.shippingValidationRequired);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = buildPayload();
      const saved = editingId
        ? await onUpdate(editingId, payload)
        : await onCreate(payload);
      setToast(t.shippingSavedToast);
      resetForm(null);
      if (andPrint) {
        await printShippingDocument(saved, shopSettings, products, lang, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (slip: ShippingSlip) => {
    setEditingId(slip.id);
    setShippingMethod(slip.shippingMethod);
    setCarrierDetails(slip.carrierDetails || '');
    setRecipientName(slip.recipientName);
    setRecipientAddress(slip.recipientAddress);
    setRecipientPhone(slip.recipientPhone);
    setTrackingNumber(slip.trackingNumber);
    setProductId(slip.productId || '');
    setInvoiceId(slip.invoiceId || '');
    setShipDate(slip.shipDate || today);
    setStatus(slip.status);
    setIncludeQrCode(Boolean(slip.includeQrCode));
    setNotes(slip.notes || '');
    setError(null);
  };

  const handleStatusChange = async (slip: ShippingSlip, nextStatus: ShippingStatus) => {
    try {
      await onUpdate(slip.id, { status: nextStatus });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorSave);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await onDelete(id);
      if (editingId === id) resetForm(null);
      setToast(t.shippingDeletedToast);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorSave);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-sm"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DCE7E0] bg-[#115E3B] px-5 py-4 text-white dark:border-slate-700">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold">{t.shippingTitle}</h2>
              <p className="text-xs text-emerald-100">{t.shippingSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-white/80 hover:bg-white/15 hover:text-white"
            aria-label={t.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-slate-800 dark:bg-slate-800/70">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t.shippingNavLabel}
              </div>
              <div className="mt-1 text-xl font-extrabold text-[#115E3B] dark:text-emerald-400">
                {formatNumber(kpis.total, lang)}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                {t.shippingStatusPending}
              </div>
              <div className="mt-1 text-xl font-extrabold text-amber-900 dark:text-amber-200">
                {formatNumber(kpis.pending, lang)}
              </div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300">
                <Truck className="h-3.5 w-3.5" />
                {t.shippingStatusShipped}
              </div>
              <div className="mt-1 text-xl font-extrabold text-sky-900 dark:text-sky-200">
                {formatNumber(kpis.shipped, lang)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t.shippingStatusDelivered}
              </div>
              <div className="mt-1 text-xl font-extrabold text-emerald-900 dark:text-emerald-200">
                {formatNumber(kpis.delivered, lang)}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {toast && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {toast}
            </div>
          )}

          {/* Create / Edit Form + History Split */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Form */}
            <div className="lg:col-span-5 rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-sm space-y-3.5 dark:border-slate-800 dark:bg-slate-800/60">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-700">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#0B1F16] dark:text-slate-100">
                  <Plus className="h-4 w-4 text-[#115E3B] dark:text-emerald-400" />
                  {editingId ? t.shippingEditTitle : t.shippingNewButton}
                </h3>
                {editingId && (
                  <button
                    type="button"
                    onClick={() => resetForm(null)}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  >
                    {t.cancel}
                  </button>
                )}
              </div>

              {/* 7 Separate Carrier Buttons (Wafacash distinct from Amana) */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                  {t.shippingMethodLabel}
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {CARRIER_METHODS.map((m) => {
                    const active = shippingMethod === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setShippingMethod(m)}
                        className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                          active
                            ? 'border-[#115E3B] bg-[#115E3B] text-white shadow-sm'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-[#115E3B]/50 hover:bg-[#ECF7F1] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {shippingMethodLabel(m, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(shippingMethod === 'transport_company' ||
                shippingMethod === 'public_transport' ||
                carrierDetails.trim().length > 0) && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {t.shippingCarrierNameLabel}
                  </label>
                  <input
                    type="text"
                    value={carrierDetails}
                    onChange={(e) => setCarrierDetails(e.target.value)}
                    placeholder={t.shippingCarrierNamePlaceholder}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {/* Recipient info */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <User className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                    {t.shippingRecipientNameLabel} *
                  </label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Phone className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                    {t.shippingRecipientPhoneLabel} *
                  </label>
                  <input
                    type="tel"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <MapPin className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                  {t.shippingRecipientAddressLabel} *
                </label>
                <input
                  type="text"
                  value={recipientAddress}
                  onChange={(e) => setRecipientAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Hash className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                    {t.shippingTrackingNumberLabel} *
                  </label>
                  <input
                    type="text"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    placeholder={t.shippingTrackingPlaceholder}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Calendar className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                    {t.shippingShipDateLabel}
                  </label>
                  <input
                    type="date"
                    value={shipDate}
                    onChange={(e) => setShipDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Linked Product & BL */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <Package className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                    {t.shippingLinkedProductLabel}
                  </label>
                  <select
                    value={productId}
                    onChange={(e) => setProductId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">—</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <FileText className="h-3.5 w-3.5 text-[#115E3B] dark:text-emerald-400" />
                    {t.shippingLinkedBlLabel}
                  </label>
                  <select
                    value={invoiceId}
                    onChange={(e) => handleSelectInvoice(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">—</option>
                    {invoices.slice(0, 120).map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.blNumber || inv.invoiceNumber} · {inv.customerName || t.posWalkInCustomer}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Status & Notes */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {t.shippingStatusLabel}
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ShippingStatus)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="pending">{t.shippingStatusPending}</option>
                    <option value="shipped">{t.shippingStatusShipped}</option>
                    <option value="delivered">{t.shippingStatusDelivered}</option>
                    <option value="cancelled">{t.shippingStatusCancelled}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {t.shippingNotesLabel}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Include Product QR Code Toggle + Preview (Point 8) */}
              <div className="rounded-xl border border-[#DCE7E0] bg-[#ECF7F1]/70 p-3 dark:border-slate-700 dark:bg-slate-900/70">
                <div className="flex items-center justify-between gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#0B1F16] dark:text-slate-100">
                    <input
                      type="checkbox"
                      checked={includeQrCode}
                      onChange={(e) => setIncludeQrCode(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#115E3B] focus:ring-[#115E3B]"
                    />
                    <QrCode className="h-4 w-4 text-[#115E3B] dark:text-emerald-400" />
                    <span>{t.shippingIncludeQrLabel}</span>
                  </label>
                  {qrPreviewUrl && (
                    <img
                      src={qrPreviewUrl}
                      alt="QR"
                      className="h-14 w-14 rounded-lg border border-[#115E3B]/30 bg-white p-1"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(false)}
                  className="flex-1 rounded-xl border border-[#115E3B] bg-white px-3 py-2.5 text-xs font-extrabold text-[#115E3B] hover:bg-[#ECF7F1] disabled:opacity-60 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-400"
                >
                  {t.save}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-3 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#0D4A2E] disabled:opacity-60"
                >
                  <Printer className="h-4 w-4" />
                  {t.shippingSaveAndPrint}
                </button>
              </div>
            </div>

            {/* Right List */}
            <div className="lg:col-span-7 flex flex-col rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-800/60">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.shippingSearchPlaceholder}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as ShippingStatus | 'all')}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 focus:border-[#115E3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">{t.posFilterAll}</option>
                  <option value="pending">{t.shippingStatusPending}</option>
                  <option value="shipped">{t.shippingStatusShipped}</option>
                  <option value="delivered">{t.shippingStatusDelivered}</option>
                  <option value="cancelled">{t.shippingStatusCancelled}</option>
                </select>
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[540px]">
                {filteredShipments.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-14 text-center dark:border-slate-700">
                    <Truck className="h-10 w-10 text-slate-300 dark:text-slate-600" />
                    <p className="mt-2 text-sm font-bold text-slate-600 dark:text-slate-300">
                      {t.shippingEmptyTitle}
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-slate-400 dark:text-slate-500">
                      {t.shippingEmptySubtitle}
                    </p>
                  </div>
                ) : (
                  filteredShipments.map((slip) => (
                    <div
                      key={slip.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 transition hover:border-[#115E3B]/40 dark:border-slate-700 dark:bg-slate-900/50"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-[#115E3B] dark:text-emerald-400">
                              {slip.shippingNumber}
                            </span>
                            <span className="rounded-md bg-[#ECF7F1] px-2 py-0.5 text-[11px] font-extrabold text-[#115E3B] dark:bg-emerald-950/60 dark:text-emerald-300">
                              {shippingMethodLabel(slip.shippingMethod, lang)}
                              {slip.carrierDetails ? ` · ${slip.carrierDetails}` : ''}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                                STATUS_BADGE_CLASSES[slip.status] || STATUS_BADGE_CLASSES.pending
                              }`}
                            >
                              {shippingStatusLabel(slip.status, lang)}
                            </span>
                            {slip.includeQrCode && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                <QrCode className="h-3 w-3" /> QR
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                            {slip.recipientName} ·{' '}
                            <span className="font-normal text-slate-600 dark:text-slate-300">
                              {slip.recipientPhone}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {slip.recipientAddress}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                              {t.shippingTrackingNumberLabel}: {slip.trackingNumber}
                            </span>
                            {slip.blNumber && (
                              <span className="font-semibold text-[#115E3B] dark:text-emerald-400">
                                BL: {slip.blNumber}
                              </span>
                            )}
                            {slip.productName && (
                              <span>
                                {slip.productCode ? `${slip.productCode} · ` : ''}
                                {slip.productName}
                              </span>
                            )}
                            <span>{slip.shipDate}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={slip.status}
                            onChange={(e) =>
                              handleStatusChange(slip, e.target.value as ShippingStatus)
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            aria-label={t.shippingStatusLabel}
                          >
                            <option value="pending">{t.shippingStatusPending}</option>
                            <option value="shipped">{t.shippingStatusShipped}</option>
                            <option value="delivered">{t.shippingStatusDelivered}</option>
                            <option value="cancelled">{t.shippingStatusCancelled}</option>
                          </select>

                          <button
                            type="button"
                            onClick={() =>
                              printShippingDocument(slip, shopSettings, products, lang, false)
                            }
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-[#ECF7F1] hover:text-[#115E3B] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            title={t.shippingPrintDocBtn}
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              printShippingDocument(slip, shopSettings, products, lang, true)
                            }
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-[#ECF7F1] hover:text-[#115E3B] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            title={t.shippingDownloadPdfBtn}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => startEdit(slip)}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-amber-50 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            title={t.edit}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDelete(slip.id)}
                            className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-800 dark:text-rose-400"
                            title={t.delete}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
