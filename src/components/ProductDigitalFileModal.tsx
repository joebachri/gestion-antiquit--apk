import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  History,
  Image as ImageIcon,
  MessageCircle,
  Package,
  Play,
  Printer,
  QrCode,
  Receipt,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  User,
  Video,
  X,
} from 'lucide-react';
import type {
  CardTerminalDetails,
  Customer,
  Language,
  PosInvoice,
  PosPaymentSplit,
  PosSalePayload,
  Product,
  ProductDigitalFile,
  ProductHistoryEventType,
  PurchasePaymentMethod,
  ShopSettings,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { convertFromMad, convertToMad } from '../utils/currency';
import {
  collectInvoiceCardDetails,
  formatCardSummaryLine,
  isCardPaymentComplete,
  sanitizeCardDetails,
} from '../utils/cardPayment';
import { isVideoMedia } from '../utils/image';
import {
  buildInvoiceReceiptBlob,
  buildProductQrUrl,
  buildQrStickerBlob,
  generateQrDataUrl,
} from '../utils/qr';
import { copyTextWithFallback, saveOrShareBlob } from '../utils/download';
import { getCustomerWhatsAppUrl } from '../utils/phone';
import { localizeProduct, localizeProductHistoryEvent } from '../utils/productTranslation';
import {
  createEmptyInstrumentDraftMap,
  extractPortfolioInstrumentRequests,
  getLocalDateIso,
  validatePortfolioInstrumentsInput,
  type PortfolioInstrumentDraft,
  type PortfolioInstrumentDraftMap,
} from '../utils/portfolio';
import { CardPaymentModal } from './CardPaymentModal';
import { CardPaymentSummaryBanner } from './CardPaymentSummaryBanner';
import { PortfolioInstrumentFields } from './PortfolioInstrumentFields';

interface ProductDigitalFileModalProps {
  digitalFile: ProductDigitalFile | null;
  initialView?: 'client' | 'management';
  lockedToClient?: boolean;
  lang: Language;
  currency: string;
  storeName?: string;
  whatsappPhone?: string;
  publicAppUrl?: string;
  shopSettings?: Partial<ShopSettings>;
  customers: Customer[];
  onClose: () => void;
  onEditProduct: (product: Product) => void;
  onRecordSale: (payload: PosSalePayload) => Promise<PosInvoice | null>;
  onCancelInvoice: (invoiceId: string) => Promise<void>;
  onPrintInvoice?: (invoice: PosInvoice, isCopy: boolean) => Promise<void>;
  onPrintProductReport?: (product: Product) => void;
  onCreateShipping?: (product: Product) => void;
  onOpenClientQrScanner?: () => void;
  onNotify?: (msg: string) => void;
}

export function ProductDigitalFileModal({
  digitalFile,
  initialView = 'client',
  lockedToClient = false,
  lang,
  currency,
  storeName = '',
  whatsappPhone = '',
  publicAppUrl = '',
  shopSettings,
  customers,
  onClose,
  onEditProduct,
  onRecordSale,
  onCancelInvoice,
  onPrintInvoice,
  onPrintProductReport,
  onCreateShipping,
  onOpenClientQrScanner,
  onNotify,
}: ProductDigitalFileModalProps) {
  const t = translations[lang];
  const [activeView, setActiveView] = useState<'client' | 'management'>(
    lockedToClient ? 'client' : initialView
  );
  const [photoIdx, setPhotoIdx] = useState(0);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [showQuickSell, setShowQuickSell] = useState(false);
  const [sellQty, setSellQty] = useState('1');
  const [sellPriceDisplay, setSellPriceDisplay] = useState('');
  const [sellCustomerId, setSellCustomerId] = useState('');
  const [sellCustomerQuery, setSellCustomerQuery] = useState('');
  const [sellCustomerName, setSellCustomerName] = useState('');
  const [sellCustomerPhone, setSellCustomerPhone] = useState('');
  const [sellPayment, setSellPayment] = useState<PurchasePaymentMethod>('cash');
  const [sellSplitAmounts, setSellSplitAmounts] = useState<Record<string, string>>({});
  const [sellInstrumentDrafts, setSellInstrumentDrafts] = useState<PortfolioInstrumentDraftMap>(() =>
    createEmptyInstrumentDraftMap(getLocalDateIso())
  );
  const [sellCardDetails, setSellCardDetails] = useState<CardTerminalDetails | undefined>(undefined);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [sellNotes, setSellNotes] = useState('');
  const [submittingSale, setSubmittingSale] = useState(false);
  const [saleError, setSaleError] = useState('');
  const [cancelingInvoiceId, setCancelingInvoiceId] = useState<string | null>(null);

  useEffect(() => {
    setActiveView(lockedToClient ? 'client' : initialView);
  }, [initialView, lockedToClient, digitalFile?.product.id]);

  useEffect(() => {
    setPhotoIdx(0);
    setShowQuickSell(false);
    setSaleError('');
    setCancelingInvoiceId(null);
    setSellCardDetails(undefined);
    setCardModalOpen(false);
    if (digitalFile) {
      setSellQty('1');
      setSellPriceDisplay(String(convertFromMad(digitalFile.product.sellingPrice, currency)));
      setSellCustomerId('');
      setSellCustomerQuery('');
      setSellCustomerName('');
      setSellCustomerPhone('');
      setSellPayment('cash');
      setSellSplitAmounts({});
      setSellInstrumentDrafts(createEmptyInstrumentDraftMap(getLocalDateIso()));
      setSellNotes('');
    }
  }, [digitalFile?.product.id, currency]);

  useEffect(() => {
    if (!digitalFile || lockedToClient) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    const url = buildProductQrUrl(digitalFile.product, { storeName, whatsappPhone, publicAppUrl });
    void generateQrDataUrl(url, 260)
      .then((res) => {
        if (active) setQrDataUrl(res);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [digitalFile, lockedToClient, storeName, whatsappPhone, publicAppUrl]);

  if (!digitalFile) return null;

  const rawProduct = digitalFile.product;
  const product = localizeProduct(rawProduct, lang);
  const history = digitalFile.history.map((ev) => localizeProductHistoryEvent(ev, lang));
  const { invoices, salesStats } = digitalFile;
  const shipments = digitalFile.shipments || [];
  const photos = product.photos || [];
  const videoPhotos = photos.filter((ph) => isVideoMedia(ph.imageData));
  const activePhoto = photos[photoIdx] || photos[0];
  const isAvailable = (Number(product.quantity) || 0) > 0;
  const basePurchaseCost = Number(product.referencePrice) || 0;
  const expensesCost = Number(product.expenses) || 0;
  const totalPurchaseCost = basePurchaseCost + expensesCost;
  const unitMargin = (Number(product.sellingPrice) || 0) - totalPurchaseCost;

  const effectiveStoreName = (storeName || digitalFile.snapshotExtras?.storeName || '').trim();
  const effectiveWhatsappPhone = (
    whatsappPhone ||
    digitalFile.snapshotExtras?.whatsappPhone ||
    ''
  ).trim();

  // WhatsApp contact URL for Customer Interface
  const waPrefillText = `${t.digitalWhatsappMessagePrefix} ${product.name} (${product.code}) — ${formatCurrency(
    product.sellingPrice,
    currency,
    lang
  )}`;
  const waHref =
    getCustomerWhatsAppUrl(effectiveWhatsappPhone, waPrefillText) ||
    `https://wa.me/?text=${encodeURIComponent(waPrefillText)}`;

  const quickSellQtyNum = Math.max(1, Math.floor(Number(sellQty) || 1));
  const quickSellUnitPriceMad =
    sellPriceDisplay.trim() !== ''
      ? convertToMad(Number(sellPriceDisplay) || 0, currency)
      : product.sellingPrice;
  const quickSellAmountMad = quickSellQtyNum * quickSellUnitPriceMad;
  const quickSellAmountDisplay = Math.round(convertFromMad(quickSellAmountMad, currency) * 100) / 100;
  const DIGITAL_SPLIT_METHODS: Array<Exclude<PurchasePaymentMethod, 'mixed'>> = [
    'cash',
    'transfer',
    'card',
    'check',
    'bill_of_exchange',
    'wafacash',
    'cashplus',
    'chaabicash',
    'baridcash',
    'damancash',
    'other',
  ];
  const splitSumDisplay =
    Math.round(
      DIGITAL_SPLIT_METHODS.reduce(
        (s, m) => s + Math.max(0, Number(sellSplitAmounts[m]) || 0),
        0
      ) * 100
    ) / 100;
  const splitRemainingDisplay =
    Math.round((quickSellAmountDisplay - splitSumDisplay) * 100) / 100;
  const matchedCustomerObj = customers.find((c) => c.id === sellCustomerId) || null;
  const effectiveCustomerPhone = (sellCustomerPhone || matchedCustomerObj?.phone || '').trim();
  const effectiveCustomerName = (sellCustomerName || matchedCustomerObj?.name || '').trim();
  const liveSellBreakdown: PosPaymentSplit[] | undefined =
    sellPayment === 'mixed'
      ? DIGITAL_SPLIT_METHODS.map((m) => ({
          method: m,
          amount: convertToMad(Math.max(0, Number(sellSplitAmounts[m]) || 0), currency),
        })).filter((sp) => sp.amount > 0)
      : undefined;
  const sellPortfolioReq = extractPortfolioInstrumentRequests({
    paymentMethod: sellPayment,
    totalAmountMad: quickSellAmountMad,
    paymentBreakdown: liveSellBreakdown,
    drafts: sellInstrumentDrafts,
    direction: 'incoming',
    defaultHolder: effectiveCustomerName,
    defaultPhone: effectiveCustomerPhone,
    defaultDate: getLocalDateIso(),
    defaultNotes: sellNotes.trim(),
  });

  const handleQuickSellSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCardDetails = sellCardDetails ? sanitizeCardDetails(sellCardDetails) : undefined;
    let finalMethod: PurchasePaymentMethod = sellPayment;
    let breakdown: PosPaymentSplit[] | undefined;

    if (sellPayment === 'mixed') {
      const entries = DIGITAL_SPLIT_METHODS.map((m) => ({
        method: m,
        amountDisplay: Math.max(0, Number(sellSplitAmounts[m]) || 0),
      })).filter((x) => x.amountDisplay > 0);
      if (entries.length === 0 || Math.abs(splitRemainingDisplay) > 0.05) {
        setSaleError(t.posSplitMismatch);
        return;
      }
      if (entries.length === 1) {
        finalMethod = entries[0].method;
      } else {
        finalMethod = 'mixed';
        breakdown = entries.map((x) => ({
          method: x.method,
          amount: Math.round(convertToMad(x.amountDisplay, currency) * 100) / 100,
          cardDetails: x.method === 'card' ? cleanCardDetails : undefined,
        }));
      }
    }

    const cardAmountDisplay =
      finalMethod === 'card'
        ? quickSellAmountDisplay
        : finalMethod === 'mixed'
        ? Math.max(0, Number(sellSplitAmounts.card) || 0)
        : 0;
    if (cardAmountDisplay > 0 && !isCardPaymentComplete(cleanCardDetails)) {
      setSaleError(t.cardRequiredWarning);
      setCardModalOpen(true);
      return;
    }

    const instCheck = validatePortfolioInstrumentsInput(sellPortfolioReq.instruments);
    if (!instCheck.ok) {
      setSaleError(
        `${t.portfolioValidationRequired} ${
          instCheck.missingType === 'check' ? t.portfolioTypeCheck : t.portfolioTypeBillOfExchange
        }`
      );
      return;
    }

    setSubmittingSale(true);
    setSaleError('');
    try {
      const created = await onRecordSale({
        productId: product.id,
        quantity: quickSellQtyNum,
        unitPrice: quickSellUnitPriceMad,
        customerId: sellCustomerId || undefined,
        customerName: effectiveCustomerName,
        customerPhone: effectiveCustomerPhone,
        paymentMethod: finalMethod,
        paymentBreakdown: breakdown,
        paymentInstruments:
          sellPortfolioReq.instruments.length > 0 ? sellPortfolioReq.instruments : undefined,
        cardDetails: cardAmountDisplay > 0 ? cleanCardDetails : undefined,
        notes: sellNotes.trim(),
        source: 'pos_manual',
      });
      if (created) {
        if (sellPortfolioReq.instruments.length > 0) {
          onNotify?.(t.portfolioAutoSavedToast);
        }
        setShowQuickSell(false);
        setSellSplitAmounts({});
        setSellInstrumentDrafts(createEmptyInstrumentDraftMap(getLocalDateIso()));
        setSellCardDetails(undefined);
        setCardModalOpen(false);
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'OUT_OF_STOCK') {
        setSaleError(t.qrScannerOutOfStock);
      } else {
        setSaleError(t.errorSave);
      }
    } finally {
      setSubmittingSale(false);
    }
  };

  const paymentLabel = (method: string) => {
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
    if (method === 'mixed') return t.posPaymentMixed;
    if (method === 'other') return t.paymentOther;
    return t.paymentCash;
  };

  const historyEventLabel = (eventType: ProductHistoryEventType) => {
    if (eventType === 'created') return t.historyEventCreated;
    if (eventType === 'updated') return t.historyEventUpdated;
    if (eventType === 'qr_scanned') return t.historyEventQrScanned;
    if (eventType === 'sold') return t.historyEventSold;
    if (eventType === 'restocked') return t.historyEventRestocked;
    if (eventType === 'invoice_created') return t.historyEventInvoiceCreated;
    if (eventType === 'adjusted') return t.historyEventAdjusted;
    if (eventType === 'transferred') return t.historyEventTransferred;
    return eventType;
  };

  const inputClass =
    'min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]';

  const isStrictLockedPortal = Boolean(lockedToClient && onOpenClientQrScanner);

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        if (!isStrictLockedPortal) onClose();
      }}
    >
      <div
        className="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-2xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[#DCE7E0] px-5 py-3.5 dark:border-[#1E3A2D]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono-code text-xs font-bold tracking-wider text-[#115E3B] dark:text-[#34D399]">
                {product.code}
              </span>
              <span aria-hidden="true" className="text-[#6B8A79]">·</span>
              <span className="text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                {t.digitalFileTitle}
              </span>
            </div>
            <h2 className="truncate font-display text-lg font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
              {product.name}
            </h2>
          </div>

          {!isStrictLockedPortal && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Dual Interface Switcher: hidden when opened externally by customer (?qr=) */}
        {!lockedToClient && (
          <div className="border-b border-[#DCE7E0] bg-[#F7FAF8] px-5 py-2.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#DCE7E0] bg-white p-1 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
              <button
                type="button"
                onClick={() => setActiveView('client')}
                className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors sm:text-sm ${
                  activeView === 'client'
                    ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]'
                }`}
              >
                <User className="h-4 w-4 shrink-0" />
                <span>{t.digitalTabClient}</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveView('management')}
                className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold transition-colors sm:text-sm ${
                  activeView === 'management'
                    ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                    : 'text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]'
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{t.digitalTabManagement}</span>
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Shared Media Carousel (Present in both Customer & Management Interfaces) */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-mono-code font-bold text-[#115E3B] dark:text-[#34D399]">
                {t.digitalSerialCode} : {activePhoto?.photoCode || product.code}
              </span>
              {photos.length > 1 && (
                <span className="tabular-nums text-[#335947] dark:text-[#9EC0AE]">
                  {photoIdx + 1} / {photos.length}
                </span>
              )}
            </div>

            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[#DCE7E0] bg-[#E8F2EC] dark:border-[#1E3A2D] dark:bg-[#091611]">
              {activePhoto ? (
                isVideoMedia(activePhoto.imageData) ? (
                  <video
                    key={activePhoto.id}
                    src={activePhoto.imageData}
                    controls
                    playsInline
                    preload="auto"
                    className="h-full w-full bg-black object-contain"
                  />
                ) : (
                  <img
                    src={activePhoto.imageData}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                )
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center text-[#335947] dark:text-[#9EC0AE]">
                  <ImageIcon className="mb-2 h-10 w-10 opacity-45" />
                  <span className="text-xs">{product.code}</span>
                </div>
              )}

              {photos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoIdx((prev) => (prev - 1 + photos.length) % photos.length)
                    }
                    className="absolute left-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/75"
                    aria-label="Previous"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoIdx((prev) => (prev + 1) % photos.length)}
                    className="absolute right-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/75"
                    aria-label="Next"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {photos.length > 1 && (
              <div className="mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
                {photos.map((ph, idx) => (
                  <button
                    key={ph.id}
                    type="button"
                    onClick={() => setPhotoIdx(idx)}
                    className={`relative h-14 w-16 shrink-0 overflow-hidden rounded-xl border bg-black ${
                      idx === photoIdx
                        ? 'border-[#115E3B] ring-2 ring-[#115E3B]/30 dark:border-[#10B981]'
                        : 'border-[#DCE7E0] dark:border-[#1E3A2D]'
                    }`}
                  >
                    {isVideoMedia(ph.imageData) ? (
                      <>
                        <video src={ph.imageData} muted playsInline className="h-full w-full object-cover" />
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                          <Play className="h-4 w-4 fill-white text-white" />
                        </span>
                      </>
                    ) : (
                      <img src={ph.imageData} alt={ph.photoCode} className="h-full w-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            )}

            {videoPhotos.length > 0 && (
              <div className="mt-3 space-y-2.5 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="flex items-center justify-between text-xs font-bold text-[#115E3B] dark:text-[#34D399]">
                  <span className="flex items-center gap-1.5">
                    <Video className="h-4 w-4" />
                    <span>{t.productVideosSectionTitle}</span>
                  </span>
                  <span className="tabular-nums">
                    {videoPhotos.length} {t.productVideosCountLabel}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {videoPhotos.map((vid) => (
                    <div
                      key={vid.id}
                      className="overflow-hidden rounded-xl border border-[#DCE7E0] bg-black dark:border-[#1E3A2D]"
                    >
                      <video
                        src={vid.imageData}
                        controls
                        playsInline
                        preload="metadata"
                        className="aspect-video w-full object-contain"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {lockedToClient || activeView === 'client' ? (
            /* =====================================================================
               A / CUSTOMER INTERFACE
               Serial code, acquisition/purchase date, media, name & description,
               price, status, additional info, and WhatsApp contact button
            ===================================================================== */
            <div className="space-y-5">
              {/* Price + Status Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div>
                  <span className="block text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtSellingPrice}
                  </span>
                  <span className="tabular-nums mt-0.5 block font-display text-2xl font-bold text-[#115E3B] dark:text-[#34D399]">
                    {formatCurrency(product.sellingPrice, currency, lang)}
                  </span>
                </div>

                <div className="text-end">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${
                      isAvailable
                        ? 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isAvailable ? t.digitalStatusAvailable : t.digitalStatusSold}</span>
                  </span>
                </div>
              </div>

              {/* Name, Serial Code & Dates */}
              <div className="space-y-2 border-b border-[#DCE7E0] pb-4 dark:border-[#1E3A2D]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                  <span className="font-mono-code font-bold text-[#115E3B] dark:text-[#34D399]">
                    {t.digitalSerialCode}: {product.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {t.digitalPurchaseDateClient}: {product.addedDate}
                  </span>
                  {salesStats.lastSaleDate && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {t.digitalSaleDateClient}: {salesStats.lastSaleDate}
                      </span>
                    </>
                  )}
                </div>

                <h3 className="font-display text-xl font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                  {product.name}
                </h3>

                {product.description && (
                  <p className="text-sm leading-relaxed text-[#0B1F16]/90 dark:text-[#D1E7DA]">
                    {product.description}
                  </p>
                )}
              </div>

              {/* Additional Information (Dimensions, Color, Category, Pieces, Warehouse, Qty) */}
              <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#115E3B] dark:text-[#34D399]">
                  {t.digitalAdditionalInfo}
                </h4>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.dimensionsShort}
                    </span>
                    <span className="tabular-nums text-sm font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatNumber(product.lengthCm, lang)} × {formatNumber(product.widthCm, lang)} ×{' '}
                      {formatNumber(product.heightCm, lang)} {t.cmUnit}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.thicknessLabel}
                    </span>
                    <span className="tabular-nums text-sm font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatNumber(product.thicknessCm, lang)} {t.cmUnit}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.piecesCountLabel}
                    </span>
                    <span className="tabular-nums text-sm font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatNumber(product.piecesCount, lang)} {t.piecesUnit}
                    </span>
                  </div>
                  {product.category && (
                    <div>
                      <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                        {t.productCategoryLabel}
                      </span>
                      <span className="text-sm font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {product.category}
                      </span>
                    </div>
                  )}
                  {product.color && (
                    <div>
                      <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                        {t.productColorLabel}
                      </span>
                      <span className="text-sm font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {product.color}
                      </span>
                    </div>
                  )}
                  <div>
                    <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.digitalMgmtInventory}
                    </span>
                    <span className="tabular-nums text-sm font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                      {formatNumber(product.quantity, lang)} {t.articlesUnit}
                    </span>
                  </div>
                </div>
              </div>

              {/* WhatsApp Contact Button */}
              <div className="rounded-2xl border border-[#10B981]/30 bg-[#ECF7F1]/70 p-4 dark:border-[#10B981]/30 dark:bg-[#132B20]/60">
                <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2.5">
                    <Store className="h-5 w-5 shrink-0 text-[#115E3B] dark:text-[#34D399]" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                        {effectiveStoreName || t.brandName}
                      </p>
                      <p className="text-xs text-[#335947] dark:text-[#9EC0AE]">
                        {effectiveWhatsappPhone || t.digitalWhatsappContact}
                      </p>
                    </div>
                  </div>

                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 text-sm font-bold text-white transition-colors hover:bg-[#15803D] whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>{t.digitalWhatsappContact}</span>
                  </a>
                </div>
              </div>
            </div>
          ) : (
            /* =====================================================================
               B / USER MANAGEMENT INTERFACE
               Serial code, media, name & description, purchase price, supplier,
               inventory, sales, selling price, invoices, and product history
            ===================================================================== */
            <div className="space-y-5">
              {/* Identity + Embedded QR Card */}
              <div className="flex flex-col gap-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-4 sm:flex-row sm:items-center dark:border-[#1E3A2D] dark:bg-[#091611]">
                <div className="flex shrink-0 items-center justify-center rounded-xl border border-[#DCE7E0] bg-white p-2 dark:border-[#1E3A2D]">
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt={product.code} className="h-24 w-24 object-contain" />
                  ) : (
                    <QrCode className="h-24 w-24 text-[#115E3B]/40" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-code text-sm font-bold text-[#115E3B] dark:text-[#34D399]">
                      {product.qrToken || `GA-QR-${product.code}`}
                    </span>
                    <span aria-hidden="true" className="text-[#6B8A79]">·</span>
                    <span className="text-xs text-[#335947] dark:text-[#9EC0AE]">
                      {t.addedDateLabel.replace(/^9\.\s*/, '')}: {product.addedDate}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {product.name}
                  </h3>
                  {product.description && (
                    <p className="text-xs leading-relaxed text-[#335947] dark:text-[#9EC0AE]">
                      {product.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const blob = await buildQrStickerBlob(
                          product,
                          storeName,
                          currency,
                          lang,
                          whatsappPhone,
                          publicAppUrl
                        );
                        await saveOrShareBlob(
                          blob,
                          `qr-${product.code.toLowerCase()}.png`,
                          `${product.code} QR`
                        );
                      }}
                      className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-3 text-xs font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t.qrDownloadSticker}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextWithFallback(
                          buildProductQrUrl(product, { storeName, whatsappPhone, publicAppUrl })
                        );
                        if (ok) {
                          onNotify?.(t.qrLinkCopied);
                        }
                      }}
                      className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#F2F9F5]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t.qrCopyLink}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Management Quick Actions (Modifier, Vente rapide, Expédier, Imprimer) */}
              <div className="rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]">
                <span className="mb-2.5 block text-[11px] font-bold uppercase tracking-wider text-[#335947] dark:text-[#9EC0AE]">
                  {t.digitalMgmtQuickActions}
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditProduct(rawProduct);
                    }}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-bold text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5] dark:hover:bg-[#162E23]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#115E3B] dark:text-[#34D399]" />
                    <span>{t.edit}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => setShowQuickSell((v) => !v)}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#115E3B] px-3 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-45 dark:bg-[#10B981] dark:text-[#052E1C]"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>{t.digitalMgmtQuickSellShort}</span>
                  </button>

                  {onCreateShipping && (
                    <button
                      type="button"
                      onClick={() => onCreateShipping(rawProduct)}
                      className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#0E7490]/35 bg-[#ECFEFF] px-3 text-xs font-bold text-[#155E75] hover:bg-[#CFFAFE] dark:border-[#22D3EE]/30 dark:bg-[#0A252E] dark:text-[#67E8F9]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{t.digitalMgmtShipAction}</span>
                    </button>
                  )}

                  {onPrintProductReport && (
                    <button
                      type="button"
                      onClick={() => onPrintProductReport(product)}
                      className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-bold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399] dark:hover:bg-[#162E23]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{t.digitalMgmtPrintAction}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Financial, Supplier, Warehouse, Inventory & Sales Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[#DCE7E0] p-3.5 dark:border-[#1E3A2D]">
                  <span className="block text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtTotalCostLabel}
                  </span>
                  <span className="tabular-nums mt-1 block text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {formatCurrency(totalPurchaseCost, currency, lang)}
                  </span>
                  <span className="tabular-nums mt-0.5 block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtBasePurchaseLabel}: {formatCurrency(basePurchaseCost, currency, lang)}
                  </span>
                  <span className="tabular-nums block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtExpensesLabel}: {formatCurrency(expensesCost, currency, lang)}
                  </span>
                </div>

                <div className="rounded-xl border border-[#DCE7E0] p-3.5 dark:border-[#1E3A2D]">
                  <span className="block text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtSellingPrice}
                  </span>
                  <span className="tabular-nums mt-1 block text-base font-bold text-[#115E3B] dark:text-[#34D399]">
                    {formatCurrency(product.sellingPrice, currency, lang)}
                  </span>
                  <span className="tabular-nums mt-0.5 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.marginLabel}: {formatCurrency(unitMargin, currency, lang)}
                  </span>
                </div>

                <div className="rounded-xl border border-[#DCE7E0] p-3.5 dark:border-[#1E3A2D]">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    <Truck className="h-3.5 w-3.5" />
                    <span>{t.digitalMgmtSupplier}</span>
                  </span>
                  <span className="mt-1 block truncate text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {product.supplier?.trim() || t.digitalMgmtNotSpecified}
                  </span>
                  {(product.category || product.color) && (
                    <span className="mt-1 block truncate text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {[product.category, product.color].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>

                <div className="rounded-xl border border-[#DCE7E0] p-3.5 dark:border-[#1E3A2D]">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    <Package className="h-3.5 w-3.5" />
                    <span>{t.digitalMgmtWarehouseLabel} & {t.digitalMgmtInventory}</span>
                  </span>
                  <span className="mt-1 block truncate text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {product.warehouseName?.trim() || t.digitalMgmtNotSpecified}
                  </span>
                  <span
                    className={`tabular-nums mt-0.5 block text-sm font-bold ${
                      isAvailable
                        ? 'text-[#115E3B] dark:text-[#34D399]'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {formatNumber(product.quantity, lang)} {t.articlesUnit} ·{' '}
                    {isAvailable ? t.digitalStatusAvailable : t.digitalStatusSold}
                  </span>
                </div>

                <div className="rounded-xl border border-[#DCE7E0] p-3.5 dark:border-[#1E3A2D]">
                  <span className="block text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtQtySoldLabel}
                  </span>
                  <span className="tabular-nums mt-1 block text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {formatNumber(salesStats.totalUnitsSold, lang)} {t.articlesUnit}
                  </span>
                  <span className="tabular-nums mt-0.5 block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                    {formatNumber(salesStats.totalInvoices, lang)} doc.
                  </span>
                </div>

                <div className="rounded-xl border border-[#DCE7E0] p-3.5 dark:border-[#1E3A2D]">
                  <span className="block text-[11px] font-medium text-[#335947] dark:text-[#9EC0AE]">
                    {t.digitalMgmtRevenueLabel}
                  </span>
                  <span className="tabular-nums mt-1 block text-base font-bold text-[#115E3B] dark:text-[#34D399]">
                    {formatCurrency(salesStats.totalRevenueMad, currency, lang)}
                  </span>
                  {salesStats.lastSaleDate && (
                    <span className="tabular-nums mt-0.5 block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                      {t.digitalMgmtLastSaleLabel}: {salesStats.lastSaleDate}
                    </span>
                  )}
                </div>
              </div>

              {/* Quick POS Sale Trigger & Inline Form */}
              {isAvailable && (
                <div className="rounded-2xl border border-[#DCE7E0] bg-[#ECF7F1]/55 p-4 dark:border-[#1E3A2D] dark:bg-[#132B20]/45">
                  {!showQuickSell ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                        {t.posSubtitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQuickSell(true)}
                        className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
                      >
                        <ShoppingBag className="h-4 w-4" />
                        <span>{t.digitalMgmtQuickSell}</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleQuickSellSubmit} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                          {t.digitalMgmtQuickSell}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowQuickSell(false)}
                          className="text-xs font-semibold text-[#335947] hover:underline dark:text-[#9EC0AE]"
                        >
                          {t.cancel}
                        </button>
                      </div>

                      {saleError && (
                        <div className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
                          {saleError}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.purchaseQuantityLabel}
                          </label>
                          <input
                            type="number"
                            min="1"
                            max={product.quantity}
                            value={sellQty}
                            onChange={(e) => setSellQty(e.target.value)}
                            className={`${inputClass} tabular-nums`}
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.purchaseUnitPriceLabel} ({currency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={sellPriceDisplay}
                            onChange={(e) => setSellPriceDisplay(e.target.value)}
                            className={`${inputClass} tabular-nums`}
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.purchasePaymentLabel}
                          </label>
                          <select
                            value={sellPayment}
                            onChange={(e) => {
                              const nextMethod = e.target.value as PurchasePaymentMethod;
                              setSellPayment(nextMethod);
                              setSaleError('');
                              if (nextMethod === 'card' && !isCardPaymentComplete(sellCardDetails)) {
                                setCardModalOpen(true);
                              }
                            }}
                            className={inputClass}
                          >
                            <option value="cash">{t.paymentCash}</option>
                            <option value="transfer">{t.paymentTransfer}</option>
                            <option value="card">{t.paymentCard}</option>
                            <option value="check">{t.paymentCheck}</option>
                            <option value="bill_of_exchange">{t.paymentBillOfExchange}</option>
                            <option value="wafacash">{t.paymentWafacash}</option>
                            <option value="cashplus">{t.paymentCashplus}</option>
                            <option value="chaabicash">{t.paymentChaabicash}</option>
                            <option value="baridcash">{t.paymentBaridcash}</option>
                            <option value="damancash">{t.paymentDamancash}</option>
                            <option value="mixed">{t.posPaymentMixed}</option>
                            <option value="other">{t.paymentOther}</option>
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                            {t.posSelectCustomer}
                          </label>
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={sellCustomerQuery}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSellCustomerQuery(val);
                                const q = val.trim().toLowerCase();
                                if (!q) return;
                                const exact = customers.find((c) => c.code.toLowerCase() === q);
                                if (exact) {
                                  setSellCustomerId(exact.id);
                                  setSellCustomerName(exact.name);
                                  setSellCustomerPhone(exact.phone);
                                  setSellInstrumentDrafts((prev) => ({
                                    ...prev,
                                    check: {
                                      ...prev.check,
                                      holderName: prev.check.holderName || exact.name,
                                      customerPhone: prev.check.customerPhone || exact.phone,
                                    },
                                    bill_of_exchange: {
                                      ...prev.bill_of_exchange,
                                      holderName: prev.bill_of_exchange.holderName || exact.name,
                                      customerPhone: prev.bill_of_exchange.customerPhone || exact.phone,
                                    },
                                  }));
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.preventDefault();
                              }}
                              placeholder={t.posCustomerCodeSearchPlaceholder}
                              className={inputClass}
                            />
                            <select
                              value={sellCustomerId}
                              onChange={(e) => {
                                setSellCustomerId(e.target.value);
                                const c = customers.find((x) => x.id === e.target.value);
                                if (c) {
                                  setSellCustomerName(c.name);
                                  setSellCustomerPhone(c.phone);
                                  setSellInstrumentDrafts((prev) => ({
                                    ...prev,
                                    check: {
                                      ...prev.check,
                                      holderName: prev.check.holderName || c.name,
                                      customerPhone: prev.check.customerPhone || c.phone,
                                    },
                                    bill_of_exchange: {
                                      ...prev.bill_of_exchange,
                                      holderName: prev.bill_of_exchange.holderName || c.name,
                                      customerPhone: prev.bill_of_exchange.customerPhone || c.phone,
                                    },
                                  }));
                                }
                              }}
                              className={inputClass}
                            >
                              <option value="">{t.posWalkInCustomer}</option>
                              {customers
                                .filter((c) => {
                                  const q = sellCustomerQuery.trim().toLowerCase();
                                  if (!q) return true;
                                  return (
                                    c.code.toLowerCase().includes(q) ||
                                    c.name.toLowerCase().includes(q) ||
                                    (c.phone || '').toLowerCase().includes(q)
                                  );
                                })
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.code} — {c.name}
                                  </option>
                                ))}
                            </select>
                          </div>
                        </div>
                      </div>

                      {(sellPayment === 'card' ||
                        (sellPayment === 'mixed' && Number(sellSplitAmounts.card) > 0)) && (
                        <CardPaymentSummaryBanner
                          cardDetails={sellCardDetails}
                          lang={lang}
                          onOpenModal={() => setCardModalOpen(true)}
                        />
                      )}

                      {sellPayment === 'mixed' && (
                        <div className="space-y-2 rounded-xl border border-[#DCE7E0] bg-white p-3 dark:border-[#1E3A2D] dark:bg-[#091611]">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {DIGITAL_SPLIT_METHODS.map((m) => (
                              <div key={m} className="flex items-center gap-2">
                                <label className="w-28 shrink-0 truncate text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                                  {paymentLabel(m)}
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={sellSplitAmounts[m] ?? ''}
                                  onChange={(e) =>
                                    setSellSplitAmounts((prev) => ({
                                      ...prev,
                                      [m]: e.target.value,
                                    }))
                                  }
                                  placeholder="0.00"
                                  className="tabular-nums min-h-[36px] w-full rounded-lg border border-[#DCE7E0] bg-[#F7FAF8] px-2.5 text-end text-xs font-bold text-[#0B1F16] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#F2F9F5]"
                                />
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center justify-between border-t border-[#DCE7E0] pt-1.5 text-xs font-bold dark:border-[#1E3A2D]">
                            <span className="text-[#335947] dark:text-[#9EC0AE]">
                              {t.posSplitRemaining}
                            </span>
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

                      {!sellCustomerId && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={sellCustomerName}
                            onChange={(e) => setSellCustomerName(e.target.value)}
                            placeholder={t.posCustomerNamePlaceholder}
                            className={inputClass}
                          />
                          <input
                            type="tel"
                            dir="ltr"
                            value={sellCustomerPhone}
                            onChange={(e) => setSellCustomerPhone(e.target.value)}
                            placeholder={t.customerPhonePlaceholder}
                            className={inputClass}
                          />
                        </div>
                      )}

                      {sellPortfolioReq.activeTypes.length > 0 && (
                        <PortfolioInstrumentFields
                          lang={lang}
                          currency={currency}
                          direction="incoming"
                          activeTypes={sellPortfolioReq.activeTypes}
                          drafts={sellInstrumentDrafts}
                          onChangeDraft={(type, field: keyof PortfolioInstrumentDraft, value) =>
                            setSellInstrumentDrafts((prev) => ({
                              ...prev,
                              [type]: { ...prev[type], [field]: value },
                            }))
                          }
                        />
                      )}

                      <button
                        type="submit"
                        disabled={submittingSale}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-semibold text-white hover:bg-[#0D4A2E] disabled:opacity-60 dark:bg-[#10B981] dark:text-[#052E1C]"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{submittingSale ? t.saving : t.posConfirmSale}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Invoices & BL Section */}
              <section className="space-y-2.5">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#115E3B] dark:text-[#34D399]">
                  <Receipt className="h-4 w-4" />
                  <span>
                    {t.digitalMgmtInvoicesAndBl} ({formatNumber(invoices.length, lang)})
                  </span>
                </h4>

                {invoices.length === 0 ? (
                  <p className="rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 py-3 text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]">
                    {t.digitalMgmtNoInvoices}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {invoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3.5 py-2.5 dark:border-[#1E3A2D] dark:bg-[#091611]"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded-md bg-[#ECF7F1] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
                              {inv.documentType === 'bl' ? 'BL' : 'FC'}
                            </span>
                            <span className="font-mono-code font-bold text-[#115E3B] dark:text-[#34D399]">
                              {inv.invoiceNumber}
                            </span>
                            {inv.blNumber && inv.blNumber !== inv.invoiceNumber && (
                              <span className="font-mono-code text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                                ({inv.blNumber})
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums text-[#335947] dark:text-[#9EC0AE]">
                              {inv.saleDate}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{paymentLabel(inv.paymentMethod)}</span>
                          </div>
                          <p className="tabular-nums mt-0.5 text-xs text-[#0B1F16] dark:text-[#D1E7DA]">
                            {inv.quantity} × {formatCurrency(inv.unitPrice, currency, lang)}
                            {inv.customerName ? ` · ${inv.customerName}` : ''}
                          </p>
                          {collectInvoiceCardDetails(inv).map((cd, cdIdx) => (
                            <p
                              key={`df-inv-cd-${cdIdx}`}
                              className="font-mono-code mt-0.5 text-[11px] font-semibold text-[#115E3B] dark:text-[#34D399]"
                            >
                              {formatCardSummaryLine(cd)}
                            </p>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="tabular-nums text-sm font-bold text-[#115E3B] dark:text-[#34D399]">
                            {formatCurrency(inv.totalPrice, currency, lang)}
                          </span>
                          {onPrintInvoice && (
                            <button
                              type="button"
                              onClick={() => void onPrintInvoice(inv, (inv.printCount || 0) > 0)}
                              title={(inv.printCount || 0) > 0 ? t.posReprintCopy : t.posPrintInvoice}
                              className="flex h-9 items-center gap-1 rounded-lg border border-[#DCE7E0] px-2 text-[11px] font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#34D399]"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              {(inv.printCount || 0) > 0 && <span>{t.invoiceCopyBadge}</span>}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const blob = await buildInvoiceReceiptBlob(
                                inv,
                                storeName,
                                currency,
                                lang,
                                { isCopy: (inv.printCount || 0) > 0 }
                              );
                              await saveOrShareBlob(
                                blob,
                                `${inv.invoiceNumber.toLowerCase()}.png`,
                                inv.invoiceNumber
                              );
                            }}
                            title={t.posDownloadReceipt}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE7E0] text-[#0B1F16] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#F2F9F5]"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>

                          {cancelingInvoiceId === inv.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onCancelInvoice(inv.id);
                                setCancelingInvoiceId(null);
                              }}
                              className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                            >
                              {t.confirmDeleteAction}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setCancelingInvoiceId(inv.id)}
                              title={t.posCancelInvoice}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE7E0] text-red-600 hover:bg-red-50 dark:border-[#1E3A2D] dark:text-red-400"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Linked Shipments Section */}
              <section className="space-y-2.5">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#115E3B] dark:text-[#34D399]">
                  <Send className="h-4 w-4" />
                  <span>
                    {t.digitalMgmtShipments} ({formatNumber(shipments.length, lang)})
                  </span>
                </h4>

                {shipments.length === 0 ? (
                  <p className="rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 py-3 text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]">
                    {t.digitalMgmtNoShipments}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {shipments.map((sh) => {
                      const statusLabel =
                        sh.status === 'delivered'
                          ? t.shippingStatusDelivered
                          : sh.status === 'shipped'
                          ? t.shippingStatusShipped
                          : sh.status === 'cancelled'
                          ? t.shippingStatusCancelled
                          : t.shippingStatusPending;
                      const statusCls =
                        sh.status === 'delivered'
                          ? 'bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]'
                          : sh.status === 'shipped'
                          ? 'bg-[#ECFEFF] text-[#155E75] dark:bg-[#0A252E] dark:text-[#67E8F9]'
                          : sh.status === 'cancelled'
                          ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                          : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300';
                      return (
                        <div
                          key={sh.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3.5 py-2.5 text-xs dark:border-[#1E3A2D] dark:bg-[#091611]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-code font-bold text-[#115E3B] dark:text-[#34D399]">
                                {sh.shippingNumber}
                              </span>
                              <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${statusCls}`}>
                                {statusLabel}
                              </span>
                              <span className="tabular-nums text-[#335947] dark:text-[#9EC0AE]">
                                {sh.shipDate}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[#0B1F16] dark:text-[#D1E7DA]">
                              {sh.recipientName}
                              {sh.recipientPhone ? ` · ${sh.recipientPhone}` : ''}
                              {sh.trackingNumber ? ` · #${sh.trackingNumber}` : ''}
                            </p>
                            {sh.blNumber && (
                              <p className="font-mono-code mt-0.5 text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                                {sh.blNumber}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Product History Timeline */}
              <section className="space-y-2.5">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#115E3B] dark:text-[#34D399]">
                  <History className="h-4 w-4" />
                  <span>{t.digitalMgmtHistory}</span>
                </h4>

                {history.length === 0 ? (
                  <p className="rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-4 py-3 text-xs text-[#335947] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]">
                    {t.digitalMgmtNoHistory}
                  </p>
                ) : (
                  <div className="divide-y divide-[#DCE7E0] rounded-2xl border border-[#DCE7E0] bg-white dark:divide-[#1E3A2D] dark:border-[#1E3A2D] dark:bg-[#091611]">
                    {history.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0B1F16] dark:text-[#F2F9F5]">
                            <span className="text-[#115E3B] dark:text-[#34D399]">
                              {historyEventLabel(ev.eventType)}
                            </span>
                            {' · '}
                            {ev.summary}
                          </p>
                          {ev.details && (
                            <p className="mt-0.5 text-[#335947] dark:text-[#9EC0AE]">
                              {ev.details}
                            </p>
                          )}
                          <p className="tabular-nums mt-1 flex items-center gap-1 text-[11px] text-[#6B8A79]">
                            <Clock className="h-3 w-3" />
                            <span>{ev.createdAt.slice(0, 16).replace('T', ' ')}</span>
                          </p>
                        </div>

                        <div className="tabular-nums shrink-0 text-end">
                          {ev.quantityDelta !== 0 && (
                            <span
                              className={`block font-bold ${
                                ev.quantityDelta > 0
                                  ? 'text-[#115E3B] dark:text-[#34D399]'
                                  : 'text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {ev.quantityDelta > 0
                                ? `+${ev.quantityDelta}`
                                : ev.quantityDelta}
                            </span>
                          )}
                          <span className="block text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                            {t.digitalMgmtInventory}: {ev.quantityAfter}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="pb-safe flex items-center justify-between gap-2.5 border-t border-[#DCE7E0] bg-white px-5 py-3.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
          {!isStrictLockedPortal && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] flex-1 rounded-xl border border-[#DCE7E0] text-sm font-semibold text-[#335947] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
            >
              {t.close}
            </button>
          )}

          {!lockedToClient && activeView === 'management' && onPrintProductReport && (
            <button
              type="button"
              onClick={() => onPrintProductReport(product)}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3.5 text-xs font-semibold text-[#115E3B] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#102119] dark:text-[#34D399]"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">{t.reportIndividualProductButton}</span>
            </button>
          )}

          {!lockedToClient && activeView === 'management' && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditProduct(rawProduct);
              }}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              <Edit3 className="h-4 w-4" />
              <span>{t.edit}</span>
            </button>
          )}

          {(lockedToClient || activeView === 'client') && onOpenClientQrScanner && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenClientQrScanner();
              }}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#115E3B] px-4 text-sm font-semibold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              <QrCode className="h-4 w-4 shrink-0" />
              <span>{t.digitalScanAnotherQr}</span>
            </button>
          )}
        </div>
      </div>

      <CardPaymentModal
        isOpen={cardModalOpen}
        lang={lang}
        displayCurrency={currency}
        amountMad={quickSellAmountMad}
        shopSettings={shopSettings}
        initialDetails={sellCardDetails}
        onClose={() => setCardModalOpen(false)}
        onConfirm={(details) => {
          setSellCardDetails(details);
          setCardModalOpen(false);
          setSaleError('');
        }}
      />
    </div>
  );
}
