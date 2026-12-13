import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  CreditCard,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Customer,
  Language,
  PaymentInstrument,
  PaymentInstrumentDirection,
  PaymentInstrumentPayload,
  PaymentInstrumentSourceType,
  PaymentInstrumentStatus,
  PaymentInstrumentType,
  PaymentPortfolioSummary,
  Supplier,
} from '../types';
import { formatCurrency, formatNumber, translations } from '../i18n';
import { convertFromMad, convertToMad } from '../utils/currency';
import { saveOrShareBlob } from '../utils/download';
import {
  addDaysToIso,
  getLocalDateIso,
  isInstrumentUrgent,
  normalizePaymentInstrument,
} from '../utils/portfolio';

export type PortfolioStatusFilter =
  | 'all'
  | 'urgent'
  | 'pending_bank'
  | PaymentInstrumentStatus;

interface PaymentPortfolioModalProps {
  isOpen: boolean;
  lang: Language;
  currency: string;
  instruments: PaymentInstrument[];
  summary: PaymentPortfolioSummary;
  customers: Customer[];
  suppliers: Supplier[];
  focusedInstrumentId?: string | null;
  initialStatusFilter?: PortfolioStatusFilter;
  initialDirectionFilter?: 'all' | PaymentInstrumentDirection;
  onClose: () => void;
  onCreateInstrument: (payload: PaymentInstrumentPayload) => Promise<void>;
  onUpdateInstrument: (
    id: string,
    payload: Partial<PaymentInstrumentPayload>
  ) => Promise<void>;
  onDeleteInstrument: (id: string) => Promise<void>;
  canDeleteRecords?: boolean;
  onNotify?: (message: string) => void;
}

type SortOrder = 'due_asc' | 'due_desc' | 'receipt_desc' | 'receipt_asc';
type DateTarget = 'dueDate' | 'receiptDate';

interface InstrumentFormState {
  instrumentType: PaymentInstrumentType;
  direction: PaymentInstrumentDirection;
  customerId: string;
  customerName: string;
  customerPhone: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string;
  holderName: string;
  bankName: string;
  instrumentNumber: string;
  amountDisplay: string;
  blNumber: string;
  invoiceNumber: string;
  receiptDate: string;
  dueDate: string;
  status: PaymentInstrumentStatus;
  notes: string;
}

export function PaymentPortfolioModal({
  isOpen,
  lang,
  currency,
  instruments,
  summary,
  customers,
  suppliers,
  focusedInstrumentId,
  initialStatusFilter,
  initialDirectionFilter,
  onClose,
  onCreateInstrument,
  onUpdateInstrument,
  onDeleteInstrument,
  canDeleteRecords = true,
  onNotify,
}: PaymentPortfolioModalProps) {
  const t = translations[lang];

  const [directionFilter, setDirectionFilter] = useState<'all' | PaymentInstrumentDirection>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | PaymentInstrumentType>('all');
  const [statusFilter, setStatusFilter] = useState<PortfolioStatusFilter>('all');
  const [dateTarget, setDateTarget] = useState<DateTarget>('dueDate');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('due_asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  const [formOpen, setFormOpen] = useState(false);
  const [editingInstrument, setEditingInstrument] = useState<PaymentInstrument | null>(null);
  const [formState, setFormState] = useState<InstrumentFormState>({
    instrumentType: 'check',
    direction: 'incoming',
    customerId: '',
    customerName: '',
    customerPhone: '',
    supplierId: '',
    supplierName: '',
    supplierPhone: '',
    holderName: '',
    bankName: '',
    instrumentNumber: '',
    amountDisplay: '',
    blNumber: '',
    invoiceNumber: '',
    receiptDate: getLocalDateIso(),
    dueDate: getLocalDateIso(),
    status: 'pending',
    notes: '',
  });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const today = getLocalDateIso();
  const in7Days = addDaysToIso(today, 7);

  useEffect(() => {
    if (!isOpen) return;
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
    if (initialDirectionFilter) {
      setDirectionFilter(initialDirectionFilter);
    }
    if (focusedInstrumentId) {
      setDirectionFilter('all');
      setTypeFilter('all');
      setStatusFilter('all');
      setDateFrom('');
      setDateTo('');
      setSearchQuery('');
      setHighlightedId(focusedInstrumentId);
      const timer = window.setTimeout(() => {
        const el = itemRefs.current[focusedInstrumentId];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 120);
      const clearTimer = window.setTimeout(() => {
        setHighlightedId((prev) => (prev === focusedInstrumentId ? null : prev));
      }, 4500);
      return () => {
        window.clearTimeout(timer);
        window.clearTimeout(clearTimer);
      };
    }
  }, [isOpen, focusedInstrumentId, initialStatusFilter, initialDirectionFilter]);

  const normalizedInstruments = useMemo(
    () => instruments.map(normalizePaymentInstrument),
    [instruments]
  );

  const typeLabel = (type: PaymentInstrumentType) => {
    if (type === 'check') return t.portfolioTypeCheck;
    if (type === 'bill_of_exchange') return t.portfolioTypeBillOfExchange;
    return t.portfolioTypeCard;
  };

  const statusLabel = (status: PaymentInstrumentStatus) => {
    if (status === 'deposited') return t.portfolioStatusDeposited;
    if (status === 'collected') return t.portfolioStatusCollected;
    if (status === 'bounced') return t.portfolioStatusBounced;
    if (status === 'cancelled') return t.portfolioStatusCancelled;
    return t.portfolioStatusPending;
  };

  const sourceLabel = (sourceType?: PaymentInstrumentSourceType) => {
    if (sourceType === 'pos_invoice') return t.portfolioSourcePos;
    if (sourceType === 'customer_purchase') return t.portfolioSourceCustomerPurchase;
    if (sourceType === 'customer_credit_tx') return t.portfolioSourceCustomerCredit;
    if (sourceType === 'supplier_purchase') return t.portfolioSourceSupplierPurchase;
    if (sourceType === 'purchase_order') return t.portfolioSourcePurchaseOrder;
    return t.portfolioSourceManual;
  };

  const statusColorClass = (status: PaymentInstrumentStatus) => {
    if (status === 'collected') {
      return 'border-[#10B981]/40 bg-[#ECF7F1] text-[#065F46] dark:border-[#10B981]/35 dark:bg-[#0D2E22] dark:text-[#34D399]';
    }
    if (status === 'deposited') {
      return 'border-[#0284C7]/35 bg-[#E0F2FE] text-[#075985] dark:border-[#38BDF8]/30 dark:bg-[#0B2333] dark:text-[#7DD3FC]';
    }
    if (status === 'bounced') {
      return 'border-[#DC2626]/35 bg-[#FEE2E2] text-[#991B1B] dark:border-[#F87171]/35 dark:bg-[#2F1114] dark:text-[#FCA5A5]';
    }
    if (status === 'cancelled') {
      return 'border-[#94A3B8]/35 bg-[#F1F5F9] text-[#475569] dark:border-[#64748B]/30 dark:bg-[#1E293B] dark:text-[#94A3B8]';
    }
    return 'border-[#D97706]/35 bg-[#FEF3C7] text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#2B1F0B] dark:text-[#FBBF24]';
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = normalizedInstruments.filter((inst) => {
      if (directionFilter !== 'all' && inst.direction !== directionFilter) return false;
      if (typeFilter !== 'all' && inst.instrumentType !== typeFilter) return false;
      if (statusFilter === 'urgent') {
        if (!isInstrumentUrgent(inst, today)) return false;
      } else if (statusFilter === 'pending_bank') {
        if (inst.status !== 'pending' && inst.status !== 'deposited') return false;
      } else if (statusFilter !== 'all' && inst.status !== statusFilter) {
        return false;
      }

      const targetVal = dateTarget === 'dueDate' ? inst.dueDate : inst.receiptDate;
      if (dateFrom && (!targetVal || targetVal < dateFrom)) return false;
      if (dateTo && (!targetVal || targetVal > dateTo)) return false;

      if (q) {
        const hay = [
          inst.instrumentNumber,
          inst.bankName,
          inst.holderName,
          inst.customerName,
          inst.customerPhone,
          inst.supplierName,
          inst.supplierPhone,
          inst.blNumber,
          inst.invoiceNumber,
          inst.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'due_asc') {
        return (
          (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') ||
          b.createdAt.localeCompare(a.createdAt)
        );
      }
      if (sortOrder === 'due_desc') {
        return (
          (b.dueDate || '').localeCompare(a.dueDate || '') ||
          b.createdAt.localeCompare(a.createdAt)
        );
      }
      if (sortOrder === 'receipt_desc') {
        return (
          (b.receiptDate || '').localeCompare(a.receiptDate || '') ||
          b.createdAt.localeCompare(a.createdAt)
        );
      }
      return (
        (a.receiptDate || '').localeCompare(b.receiptDate || '') ||
        a.createdAt.localeCompare(b.createdAt)
      );
    });
  }, [
    normalizedInstruments,
    directionFilter,
    typeFilter,
    statusFilter,
    dateTarget,
    dateFrom,
    dateTo,
    searchQuery,
    sortOrder,
    today,
  ]);

  const filteredTotalMad = useMemo(
    () =>
      filteredAndSorted
        .filter((item) => item.status !== 'cancelled')
        .reduce((acc, item) => acc + (Number(item.amount) || 0), 0),
    [filteredAndSorted]
  );

  if (!isOpen) return null;

  const openNewForm = () => {
    setEditingInstrument(null);
    setFormError('');
    const defaultDir: PaymentInstrumentDirection =
      directionFilter === 'outgoing' ? 'outgoing' : 'incoming';
    setFormState({
      instrumentType: typeFilter === 'all' ? 'check' : typeFilter,
      direction: defaultDir,
      customerId: '',
      customerName: '',
      customerPhone: '',
      supplierId: '',
      supplierName: '',
      supplierPhone: '',
      holderName: '',
      bankName: '',
      instrumentNumber: '',
      amountDisplay: '',
      blNumber: '',
      invoiceNumber: '',
      receiptDate: getLocalDateIso(),
      dueDate: getLocalDateIso(),
      status: 'pending',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEditForm = (rawInst: PaymentInstrument) => {
    const inst = normalizePaymentInstrument(rawInst);
    setEditingInstrument(inst);
    setFormError('');
    const amtDisplay = convertFromMad(inst.amount || 0, currency);
    setFormState({
      instrumentType: inst.instrumentType,
      direction: inst.direction || 'incoming',
      customerId: inst.customerId || '',
      customerName: inst.customerName || '',
      customerPhone: inst.customerPhone || '',
      supplierId: inst.supplierId || '',
      supplierName: inst.supplierName || '',
      supplierPhone: inst.supplierPhone || '',
      holderName: inst.holderName || '',
      bankName: inst.bankName || '',
      instrumentNumber: inst.instrumentNumber || '',
      amountDisplay: amtDisplay ? String(Math.round(amtDisplay * 100) / 100) : '',
      blNumber: inst.blNumber || '',
      invoiceNumber: inst.invoiceNumber || '',
      receiptDate: inst.receiptDate || getLocalDateIso(),
      dueDate: inst.dueDate || inst.receiptDate || getLocalDateIso(),
      status: inst.status,
      notes: inst.notes || '',
    });
    setFormOpen(true);
  };

  const handleSelectCustomer = (custId: string) => {
    const found = customers.find((c) => c.id === custId);
    if (!found) {
      setFormState((prev) => ({ ...prev, customerId: '' }));
      return;
    }
    setFormState((prev) => ({
      ...prev,
      customerId: found.id,
      customerName: found.name,
      customerPhone: found.phone || prev.customerPhone,
      holderName: prev.holderName.trim() ? prev.holderName : found.name,
    }));
  };

  const handleSelectSupplier = (supId: string) => {
    const found = suppliers.find((s) => s.id === supId);
    if (!found) {
      setFormState((prev) => ({ ...prev, supplierId: '' }));
      return;
    }
    setFormState((prev) => ({
      ...prev,
      supplierId: found.id,
      supplierName: found.name,
      supplierPhone: found.phone || prev.supplierPhone,
      holderName: prev.holderName.trim() ? prev.holderName : found.name,
    }));
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const amt = Number(formState.amountDisplay) || 0;
    if (amt <= 0) {
      setFormError(t.portfolioAmountLabel);
      return;
    }

    const activePhone =
      formState.direction === 'outgoing'
        ? formState.supplierPhone.trim() || formState.customerPhone.trim()
        : formState.customerPhone.trim();

    if (formState.instrumentType === 'card') {
      if (!formState.holderName.trim() || !formState.instrumentNumber.trim()) {
        setFormError(t.portfolioValidationCardRequired);
        return;
      }
    } else if (
      !formState.bankName.trim() ||
      !formState.instrumentNumber.trim() ||
      !formState.holderName.trim() ||
      !activePhone ||
      !formState.receiptDate.trim() ||
      !formState.dueDate.trim()
    ) {
      setFormError(`${t.portfolioValidationRequired} ${typeLabel(formState.instrumentType)}`);
      return;
    }

    const amountMad = convertToMad(amt, currency);
    const isOutgoing = formState.direction === 'outgoing';
    const payload: PaymentInstrumentPayload = {
      instrumentType: formState.instrumentType,
      direction: formState.direction,
      partyRole: isOutgoing ? 'administration' : 'client',
      sourceType: editingInstrument?.sourceType || 'manual',
      sourceId: editingInstrument?.sourceId || '',
      customerId: isOutgoing ? '' : formState.customerId || '',
      customerName: isOutgoing
        ? ''
        : formState.customerName.trim() || formState.holderName.trim(),
      customerPhone: isOutgoing ? '' : activePhone,
      supplierId: isOutgoing ? formState.supplierId || '' : '',
      supplierName: isOutgoing
        ? formState.supplierName.trim() || formState.holderName.trim()
        : '',
      supplierPhone: isOutgoing ? activePhone : '',
      holderName: formState.holderName.trim(),
      bankName: formState.bankName.trim(),
      instrumentNumber: formState.instrumentNumber.trim(),
      amount: amountMad,
      blNumber: formState.blNumber.trim(),
      invoiceNumber: formState.invoiceNumber.trim() || formState.blNumber.trim(),
      receiptDate: formState.receiptDate || getLocalDateIso(),
      dueDate: formState.dueDate || formState.receiptDate || getLocalDateIso(),
      status: formState.status,
      notes: formState.notes.trim(),
    };

    setSaving(true);
    try {
      if (editingInstrument) {
        await onUpdateInstrument(editingInstrument.id, payload);
      } else {
        await onCreateInstrument(payload);
      }
      setFormOpen(false);
      onNotify?.(t.portfolioSavedToast);
    } catch {
      setFormError(t.errorSave);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: PaymentInstrumentStatus) => {
    setUpdatingStatusId(id);
    try {
      await onUpdateInstrument(id, { status: nextStatus });
      onNotify?.(t.portfolioStatusUpdatedToast);
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleDelete = async (id: string) => {
    await onDeleteInstrument(id);
    setConfirmDeleteId(null);
    onNotify?.(t.portfolioDeletedToast);
  };

  const handleExportExcel = async () => {
    if (exporting || filteredAndSorted.length === 0) return;
    setExporting(true);
    try {
      const rows = filteredAndSorted.map((item) => {
        const isOut = item.direction === 'outgoing';
        const partyName = isOut
          ? item.supplierName || item.holderName
          : item.customerName || item.holderName;
        const partyPhone = isOut
          ? item.supplierPhone || item.customerPhone || ''
          : item.customerPhone || '';
        return {
          [t.portfolioDirectionAll]: isOut
            ? t.portfolioDirectionOutgoing
            : t.portfolioDirectionIncoming,
          [t.adjustmentTypeLabel]: typeLabel(item.instrumentType),
          [t.portfolioNumberLabel]: item.instrumentNumber,
          [t.portfolioBankLabel]: item.bankName,
          [t.portfolioHolderLabel]: item.holderName,
          [isOut ? t.portfolioPartySupplierLabel : t.portfolioPartyClientLabel]: partyName,
          [t.portfolioCustomerPhoneLabel]: partyPhone,
          [t.portfolioBlNumberLabel]: item.blNumber || item.invoiceNumber || '',
          [t.portfolioReceiptDateLabel]: item.receiptDate,
          [t.portfolioDueDateLabel]: item.dueDate,
          [`${t.portfolioAmountLabel} (${currency})`]: Number(
            (convertFromMad(item.amount || 0, currency) || 0).toFixed(2)
          ),
          [t.portfolioStatusLabel]: statusLabel(item.status),
          [t.warehouseNotesLabel]: item.notes || '',
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      const sheetName =
        lang === 'en'
          ? 'Portfolio'
          : lang === 'es'
            ? 'Cartera'
            : lang === 'ar'
              ? 'المحفظة'
              : 'Portefeuille';
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      await saveOrShareBlob(
        blob,
        `${
          lang === 'en'
            ? 'payment-portfolio'
            : lang === 'es'
              ? 'cartera-efectos'
              : 'portefeuille-effets'
        }-${getLocalDateIso()}.xlsx`,
        t.portfolioTitle
      );
    } finally {
      setExporting(false);
    }
  };

  const resetAllFilters = () => {
    setDirectionFilter('all');
    setTypeFilter('all');
    setStatusFilter('all');
    setDateTarget('dueDate');
    setDateFrom('');
    setDateTo('');
    setSortOrder('due_asc');
    setSearchQuery('');
  };

  const toggleKpiStatus = (target: PortfolioStatusFilter) => {
    setStatusFilter((prev) => (prev === target ? 'all' : target));
  };

  const inputClass =
    'min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]';

  const typeIcon = (type: PaymentInstrumentType) => {
    if (type === 'check') return <Receipt className="h-4 w-4 text-[#075985] dark:text-[#38BDF8]" />;
    if (type === 'bill_of_exchange') {
      return <FileCheck2 className="h-4 w-4 text-[#92400E] dark:text-[#FBBF24]" />;
    }
    return <CreditCard className="h-4 w-4 text-[#115E3B] dark:text-[#34D399]" />;
  };

  const toggleDirectionInForm = (nextDir: PaymentInstrumentDirection) => {
    setFormState((prev) => ({
      ...prev,
      direction: nextDir,
    }));
  };

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-0 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.portfolioTitle}
    >
      <div className="flex h-dvh w-full max-w-6xl flex-col overflow-hidden bg-white sm:h-[92vh] sm:rounded-3xl sm:border sm:border-[#DCE7E0] dark:bg-[#0F2119] dark:sm:border-[#1E3A2D]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE7E0] px-4 py-3.5 sm:px-6 dark:border-[#1E3A2D]">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
              <Wallet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate font-display text-base font-bold text-[#0B1F16] sm:text-lg dark:text-[#F2F9F5]">
                {t.portfolioTitle}
              </h2>
              <p className="truncate text-xs text-[#335947] dark:text-[#9EC0AE]">
                {t.portfolioSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              disabled={exporting || filteredAndSorted.length === 0}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-bold text-[#115E3B] transition-colors hover:bg-[#ECF7F1] disabled:opacity-50 whitespace-nowrap dark:border-[#1E3A2D] dark:bg-[#0B1913] dark:text-[#34D399] dark:hover:bg-[#162E23]"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{t.portfolioExportExcel}</span>
              <span className="sm:hidden">Excel</span>
            </button>

            <button
              type="button"
              onClick={openNewForm}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-3.5 text-xs font-bold text-white transition-colors hover:bg-[#0D4A2E] whitespace-nowrap dark:bg-[#10B981] dark:text-[#052E1C]"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{t.portfolioAddButton}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto bg-[#F7FAF8] p-4 sm:p-6 dark:bg-[#08130E]">
          {/* Clickable KPI Summary Cards with Client vs Admin breakdown */}
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => toggleKpiStatus('pending_bank')}
              className={`rounded-2xl border p-3.5 text-start transition-all ${
                statusFilter === 'pending_bank'
                  ? 'border-[#D97706] bg-[#FFFBEB] ring-2 ring-[#F59E0B]/30 dark:border-[#F59E0B] dark:bg-[#231908]'
                  : 'border-[#DCE7E0] bg-white hover:border-[#D97706]/50 dark:border-[#1E3A2D] dark:bg-[#0F2119]'
              }`}
            >
              <p className="text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.portfolioKpiPending}
              </p>
              <p className="tabular-nums mt-1 font-display text-lg font-bold text-[#92400E] sm:text-xl dark:text-[#FBBF24]">
                {formatCurrency(summary.pendingAmountMad, currency, lang)}
              </p>
              <p className="tabular-nums mt-0.5 text-[11px] text-[#6B8A79] dark:text-[#8FB39E]">
                {formatNumber(summary.pendingCount, lang)} {t.posItemCountUnit}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-[#DCE7E0]/70 pt-1.5 text-[10px] font-semibold dark:border-[#1E3A2D]">
                <span className="text-[#065F46] dark:text-[#34D399]">
                  ↓ {t.portfolioDirectionShortIn}: {formatCurrency(summary.incomingPendingAmountMad || 0, currency, lang)}
                </span>
                <span className="text-[#92400E] dark:text-[#FBBF24]">
                  ↑ {t.portfolioDirectionShortOut}: {formatCurrency(summary.outgoingPendingAmountMad || 0, currency, lang)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleKpiStatus('urgent')}
              className={`rounded-2xl border p-3.5 text-start transition-all ${
                statusFilter === 'urgent'
                  ? 'border-[#0284C7] bg-[#F0F9FF] ring-2 ring-[#0284C7]/30 dark:border-[#38BDF8] dark:bg-[#0A2233]'
                  : 'border-[#DCE7E0] bg-white hover:border-[#0284C7]/50 dark:border-[#1E3A2D] dark:bg-[#0F2119]'
              }`}
            >
              <p className="text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.portfolioKpiDueSoon}
              </p>
              <p className="tabular-nums mt-1 font-display text-lg font-bold text-[#075985] sm:text-xl dark:text-[#38BDF8]">
                {formatCurrency(summary.dueSoonAmountMad, currency, lang)}
              </p>
              <p className="tabular-nums mt-0.5 text-[11px] text-[#6B8A79] dark:text-[#8FB39E]">
                {formatNumber(summary.dueSoonCount, lang)} {t.posItemCountUnit}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-[#DCE7E0]/70 pt-1.5 text-[10px] font-semibold dark:border-[#1E3A2D]">
                <span className="text-[#065F46] dark:text-[#34D399]">
                  ↓ {t.portfolioDirectionShortIn}: {formatCurrency(summary.incomingDueSoonAmountMad || 0, currency, lang)}
                </span>
                <span className="text-[#92400E] dark:text-[#FBBF24]">
                  ↑ {t.portfolioDirectionShortOut}: {formatCurrency(summary.outgoingDueSoonAmountMad || 0, currency, lang)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleKpiStatus('collected')}
              className={`rounded-2xl border p-3.5 text-start transition-all ${
                statusFilter === 'collected'
                  ? 'border-[#115E3B] bg-[#ECF7F1] ring-2 ring-[#10B981]/30 dark:border-[#10B981] dark:bg-[#0D2E22]'
                  : 'border-[#DCE7E0] bg-white hover:border-[#115E3B]/50 dark:border-[#1E3A2D] dark:bg-[#0F2119]'
              }`}
            >
              <p className="text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.portfolioKpiCollected}
              </p>
              <p className="tabular-nums mt-1 font-display text-lg font-bold text-[#115E3B] sm:text-xl dark:text-[#34D399]">
                {formatCurrency(summary.collectedAmountMad, currency, lang)}
              </p>
              <p className="tabular-nums mt-0.5 text-[11px] text-[#6B8A79] dark:text-[#8FB39E]">
                {formatNumber(summary.collectedCount, lang)} {t.posItemCountUnit}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-[#DCE7E0]/70 pt-1.5 text-[10px] font-semibold dark:border-[#1E3A2D]">
                <span className="text-[#065F46] dark:text-[#34D399]">
                  ↓ {t.portfolioDirectionShortIn}: {formatCurrency(summary.incomingCollectedAmountMad || 0, currency, lang)}
                </span>
                <span className="text-[#92400E] dark:text-[#FBBF24]">
                  ↑ {t.portfolioDirectionShortOut}: {formatCurrency(summary.outgoingCollectedAmountMad || 0, currency, lang)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleKpiStatus('bounced')}
              className={`rounded-2xl border p-3.5 text-start transition-all ${
                statusFilter === 'bounced'
                  ? 'border-[#DC2626] bg-[#FEF2F2] ring-2 ring-[#DC2626]/30 dark:border-[#F87171] dark:bg-[#2F1114]'
                  : 'border-[#DCE7E0] bg-white hover:border-[#DC2626]/50 dark:border-[#1E3A2D] dark:bg-[#0F2119]'
              }`}
            >
              <p className="text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.portfolioKpiBounced}
              </p>
              <p className="tabular-nums mt-1 font-display text-lg font-bold text-[#DC2626] sm:text-xl dark:text-[#F87171]">
                {formatCurrency(summary.bouncedAmountMad, currency, lang)}
              </p>
              <p className="tabular-nums mt-0.5 text-[11px] text-[#6B8A79] dark:text-[#8FB39E]">
                {formatNumber(summary.bouncedCount, lang)} {t.posItemCountUnit}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-[#DCE7E0]/70 pt-1.5 text-[10px] font-semibold dark:border-[#1E3A2D]">
                <span className="text-[#065F46] dark:text-[#34D399]">
                  ↓ {t.portfolioDirectionShortIn}: {formatCurrency(summary.incomingBouncedAmountMad || 0, currency, lang)}
                </span>
                <span className="text-[#92400E] dark:text-[#FBBF24]">
                  ↑ {t.portfolioDirectionShortOut}: {formatCurrency(summary.outgoingBouncedAmountMad || 0, currency, lang)}
                </span>
              </div>
            </button>
          </div>

          {/* Filter & Organization Bar */}
          <div className="mb-4 space-y-3 rounded-2xl border border-[#DCE7E0] bg-white p-3.5 dark:border-[#1E3A2D] dark:bg-[#0F2119]">
            {/* Flux Tabs + Type Tabs + Search */}
            <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {/* Direction / Flux filter */}
                <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] p-1 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  {(
                    [
                      ['all', t.portfolioDirectionAll],
                      ['incoming', t.portfolioDirectionIncoming],
                      ['outgoing', t.portfolioDirectionOutgoing],
                    ] as Array<['all' | PaymentInstrumentDirection, string]>
                  ).map(([dirKey, label]) => (
                    <button
                      key={dirKey}
                      type="button"
                      onClick={() => setDirectionFilter(dirKey)}
                      className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        directionFilter === dirKey
                          ? dirKey === 'outgoing'
                            ? 'bg-[#B45309] text-white dark:bg-[#F59E0B] dark:text-[#1C1102]'
                            : 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                          : 'text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Instrument Type Tabs */}
                <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] p-1 dark:border-[#1E3A2D] dark:bg-[#091611]">
                  {(
                    [
                      ['all', t.portfolioTypeAll],
                      ['check', t.portfolioTypeCheck],
                      ['bill_of_exchange', t.portfolioTypeBillOfExchange],
                      ['card', t.portfolioTypeCard],
                    ] as Array<['all' | PaymentInstrumentType, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTypeFilter(key)}
                      className={`min-h-[36px] rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        typeFilter === key
                          ? 'bg-[#115E3B] text-white dark:bg-[#10B981] dark:text-[#052E1C]'
                          : 'text-[#335947] hover:bg-[#ECF7F1] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative flex-1 xl:max-w-sm">
                <Search
                  className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-[#335947] dark:text-[#9EC0AE] ${
                    lang === 'ar' ? 'right-3' : 'left-3'
                  }`}
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.portfolioSearchPlaceholder}
                  className={`${inputClass} ${lang === 'ar' ? 'pr-9 pl-3' : 'pl-9 pr-3'}`}
                />
              </div>
            </div>

            {/* Status + Date Target + Date Range + Sort */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.portfolioStatusLabel}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as PortfolioStatusFilter)}
                  className={inputClass}
                >
                  <option value="all">{t.portfolioStatusAll}</option>
                  <option value="urgent">{t.portfolioStatusUrgent}</option>
                  <option value="pending_bank">{t.portfolioKpiPending}</option>
                  <option value="pending">{t.portfolioStatusPending}</option>
                  <option value="deposited">{t.portfolioStatusDeposited}</option>
                  <option value="collected">{t.portfolioStatusCollected}</option>
                  <option value="bounced">{t.portfolioStatusBounced}</option>
                  <option value="cancelled">{t.portfolioStatusCancelled}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.portfolioDateFilterTarget}
                </label>
                <select
                  value={dateTarget}
                  onChange={(e) => setDateTarget(e.target.value as DateTarget)}
                  className={inputClass}
                >
                  <option value="dueDate">{t.portfolioDateTargetDue}</option>
                  <option value="receiptDate">{t.portfolioDateTargetReceipt}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.purchasesFilterDateFrom}
                </label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.purchasesFilterDateTo}
                </label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.portfolioSortLabel}
                </label>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                  className={inputClass}
                >
                  <option value="due_asc">{t.portfolioSortDueAsc}</option>
                  <option value="due_desc">{t.portfolioSortDueDesc}</option>
                  <option value="receipt_desc">{t.portfolioSortReceiptDesc}</option>
                  <option value="receipt_asc">{t.portfolioSortReceiptAsc}</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 text-xs font-semibold text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t.portfolioClearFilters}</span>
                </button>
              </div>
            </div>

            {/* Active Result Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE7E0] pt-2.5 text-xs dark:border-[#1E3A2D]">
              <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.purchasesFilterResultCount}:{' '}
                <strong className="tabular-nums text-[#0B1F16] dark:text-[#F2F9F5]">
                  {formatNumber(filteredAndSorted.length, lang)}
                </strong>
              </span>
              <span className="font-semibold text-[#335947] dark:text-[#9EC0AE]">
                {t.purchaseTotalLabel}:{' '}
                <strong className="tabular-nums text-[#115E3B] dark:text-[#34D399]">
                  {formatCurrency(filteredTotalMad, currency, lang)}
                </strong>
              </span>
            </div>
          </div>

          {/* Empty State or Portfolio Rows */}
          {filteredAndSorted.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE7E0] bg-white px-6 py-12 text-center dark:border-[#1E3A2D] dark:bg-[#0F2119]">
              <Wallet className="mx-auto h-10 w-10 text-[#6B8A79] dark:text-[#8FB39E]" />
              <h3 className="mt-3 font-display text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.portfolioEmptyTitle}
              </h3>
              <p className="mx-auto mt-1 max-w-md text-xs text-[#335947] dark:text-[#9EC0AE]">
                {t.portfolioEmptySubtitle}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAndSorted.map((inst) => {
                const isOpenStatus = inst.status === 'pending' || inst.status === 'deposited';
                const due = (inst.dueDate || inst.receiptDate || '').slice(0, 10);
                const isOverdue = isOpenStatus && Boolean(due) && due < today;
                const isDueToday = isOpenStatus && Boolean(due) && due === today;
                const isDueSoon = isOpenStatus && Boolean(due) && due > today && due <= in7Days;
                const isOutgoing = inst.direction === 'outgoing';
                const partyName = isOutgoing
                  ? inst.supplierName || inst.holderName
                  : inst.customerName || inst.holderName;
                const partyPhone = isOutgoing
                  ? inst.supplierPhone || inst.customerPhone
                  : inst.customerPhone;
                const isFocused = highlightedId === inst.id;

                return (
                  <article
                    key={inst.id}
                    ref={(el) => {
                      itemRefs.current[inst.id] = el;
                    }}
                    className={`rounded-2xl border bg-white p-3.5 transition-all sm:p-4 dark:bg-[#0F2119] ${
                      isFocused
                        ? 'border-[#115E3B] ring-2 ring-[#10B981]/50 dark:border-[#10B981]'
                        : inst.status === 'bounced' || isOverdue
                          ? 'border-[#DC2626]/45 dark:border-[#F87171]/40'
                          : isDueToday || isDueSoon
                            ? 'border-[#D97706]/45 dark:border-[#F59E0B]/40'
                            : 'border-[#DCE7E0] dark:border-[#1E3A2D]'
                    }`}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      {/* Left Info Block */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                              isOutgoing
                                ? 'border-[#D97706]/35 bg-[#FEF3C7] text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#2B1F0B] dark:text-[#FBBF24]'
                                : 'border-[#10B981]/35 bg-[#ECF7F1] text-[#065F46] dark:border-[#10B981]/30 dark:bg-[#0D2E22] dark:text-[#34D399]'
                            }`}
                          >
                            {isOutgoing ? (
                              <ArrowUpRight className="h-3 w-3" />
                            ) : (
                              <ArrowDownLeft className="h-3 w-3" />
                            )}
                            <span>
                              {isOutgoing
                                ? t.portfolioDirectionOutgoing
                                : t.portfolioDirectionIncoming}
                            </span>
                          </span>

                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                            {typeIcon(inst.instrumentType)}
                            <span>{typeLabel(inst.instrumentType)}</span>
                          </span>

                          <span className="text-xs font-bold text-[#115E3B] tabular-nums dark:text-[#34D399]">
                            #{inst.instrumentNumber || '—'}
                          </span>

                          {inst.bankName && (
                            <span className="text-xs font-medium text-[#335947] dark:text-[#9EC0AE]">
                              · {inst.bankName}
                            </span>
                          )}

                          {(inst.blNumber || inst.invoiceNumber) && (
                            <span className="text-xs font-semibold text-[#075985] tabular-nums dark:text-[#7DD3FC]">
                              · {inst.blNumber || inst.invoiceNumber}
                            </span>
                          )}

                          <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569] dark:bg-[#132B20] dark:text-[#9EC0AE]">
                            {sourceLabel(inst.sourceType)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#335947] dark:text-[#9EC0AE]">
                          <span>
                            <strong className="text-[#0B1F16] dark:text-[#F2F9F5]">
                              {inst.holderName || partyName}
                            </strong>
                            {partyName && inst.holderName && partyName !== inst.holderName
                              ? ` (${partyName})`
                              : ''}
                            {partyPhone ? ` · ${partyPhone}` : ''}
                          </span>

                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Calendar className="h-3.5 w-3.5 opacity-75" />
                            <span>
                              {t.portfolioReceiptDateLabel}: {inst.receiptDate || '—'}
                            </span>
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                              isOverdue
                                ? 'text-[#DC2626] dark:text-[#F87171]'
                                : isDueToday || isDueSoon
                                  ? 'text-[#B45309] dark:text-[#FBBF24]'
                                  : 'text-[#0B1F16] dark:text-[#F2F9F5]'
                            }`}
                          >
                            {(isOverdue || isDueToday || isDueSoon) && (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>
                              {inst.instrumentType === 'card'
                                ? t.portfolioCardSettlementDateLabel
                                : t.portfolioDueDateLabel}
                              : {inst.dueDate || '—'}
                            </span>
                            {isOverdue && ` (${t.portfolioOverdueTag})`}
                            {isDueToday && ` (${t.portfolioTodayTag})`}
                            {isDueSoon && ` (${t.portfolioDueSoonBadge})`}
                          </span>
                        </div>

                        {inst.notes && (
                          <p className="text-[11px] text-[#6B8A79] dark:text-[#8FB39E]">
                            {inst.notes}
                          </p>
                        )}
                        {(inst.createdByUserName || inst.branchName) && (
                          <p className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                            {[
                              inst.createdByUserName
                                ? `${t.operatorLabel}: ${inst.createdByUserName}`
                                : '',
                              inst.branchName ? `${t.branchMetaLabel}: ${inst.branchName}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>

                      {/* Right Amount + Status + Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 lg:justify-end">
                        <span
                          className={`tabular-nums font-display text-base font-bold sm:text-lg ${
                            isOutgoing
                              ? 'text-[#B45309] dark:text-[#FBBF24]'
                              : 'text-[#115E3B] dark:text-[#34D399]'
                          }`}
                        >
                          {isOutgoing ? '-' : ''}
                          {formatCurrency(inst.amount, currency, lang)}
                        </span>

                        <select
                          value={inst.status}
                          disabled={updatingStatusId === inst.id}
                          onChange={(e) =>
                            void handleStatusChange(
                              inst.id,
                              e.target.value as PaymentInstrumentStatus
                            )
                          }
                          aria-label={t.portfolioStatusLabel}
                          className={`min-h-[40px] rounded-xl border px-2.5 text-xs font-bold focus:outline-none ${statusColorClass(
                            inst.status
                          )}`}
                        >
                          <option value="pending">{t.portfolioStatusPending}</option>
                          <option value="deposited">{t.portfolioStatusDeposited}</option>
                          <option value="collected">{t.portfolioStatusCollected}</option>
                          <option value="bounced">{t.portfolioStatusBounced}</option>
                          <option value="cancelled">{t.portfolioStatusCancelled}</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => openEditForm(inst)}
                          aria-label={t.edit}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#9EC0AE] dark:hover:bg-[#162E23]"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>

                        {canDeleteRecords &&
                          (confirmDeleteId === inst.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(inst.id)}
                                className="min-h-[40px] rounded-xl bg-[#DC2626] px-2.5 text-xs font-bold text-white"
                              >
                                {t.confirmDeleteAction}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[40px] rounded-xl border border-[#DCE7E0] px-2 text-xs font-semibold text-[#335947] dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
                              >
                                {t.cancel}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inst.id)}
                              aria-label={t.delete}
                              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#DC2626] hover:bg-[#FEE2E2] dark:border-[#1E3A2D] dark:text-[#F87171] dark:hover:bg-[#2F1114]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ))}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Sub-Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs">
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#DCE7E0] bg-white p-5 shadow-2xl dark:border-[#1E3A2D] dark:bg-[#0F2119]">
            <div className="mb-4 flex items-center justify-between border-b border-[#DCE7E0] pb-3 dark:border-[#1E3A2D]">
              <h3 className="font-display text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {editingInstrument ? t.portfolioEditTitle : t.portfolioNewTitle}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitForm(e)} className="space-y-3.5">
              {/* Direction Toggle: Client (Incoming) vs Administration (Outgoing) */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => toggleDirectionInForm('incoming')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                    formState.direction === 'incoming'
                      ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                  }`}
                >
                  <ArrowDownLeft className="h-4 w-4" />
                  <span>{t.portfolioDirectionIncoming}</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleDirectionInForm('outgoing')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                    formState.direction === 'outgoing'
                      ? 'border-[#B45309] bg-[#B45309] text-white dark:border-[#F59E0B] dark:bg-[#F59E0B] dark:text-[#1C1102]'
                      : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                  }`}
                >
                  <ArrowUpRight className="h-4 w-4" />
                  <span>{t.portfolioDirectionOutgoing}</span>
                </button>
              </div>

              {/* Type Buttons */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['check', t.portfolioTypeCheck],
                    ['bill_of_exchange', t.portfolioTypeBillOfExchange],
                    ['card', t.portfolioTypeCard],
                  ] as Array<[PaymentInstrumentType, string]>
                ).map(([typeKey, label]) => (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() =>
                      setFormState((prev) => ({ ...prev, instrumentType: typeKey }))
                    }
                    className={`min-h-[44px] rounded-xl border px-2 text-xs font-bold transition-colors ${
                      formState.instrumentType === typeKey
                        ? 'border-[#115E3B] bg-[#115E3B] text-white dark:border-[#10B981] dark:bg-[#10B981] dark:text-[#052E1C]'
                        : 'border-[#DCE7E0] bg-[#F7FAF8] text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#9EC0AE]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Customer or Supplier Selector */}
              {formState.direction === 'incoming' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.posSelectCustomer}
                  </label>
                  <select
                    value={formState.customerId}
                    onChange={(e) => handleSelectCustomer(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">{t.posWalkInCustomer}</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.portfolioPartySupplierLabel}
                  </label>
                  <select
                    value={formState.supplierId}
                    onChange={(e) => handleSelectSupplier(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">{t.portfolioPartyOtherPlaceholder}</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} — {s.name} {s.phone ? `(${s.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {formState.instrumentType === 'card'
                      ? t.portfolioBankCardLabel
                      : t.portfolioBankLabel}
                    {formState.instrumentType !== 'card' && (
                      <span className="text-[#DC2626]"> *</span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={formState.bankName}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, bankName: e.target.value }))
                    }
                    placeholder={
                      formState.instrumentType === 'card'
                        ? 'CMI / Visa / CIH / Attijari...'
                        : 'Attijariwafa / BMCE / BP / CIH...'
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {formState.instrumentType === 'card'
                      ? t.portfolioCardNumberLabel
                      : t.portfolioNumberLabel}
                    <span className="text-[#DC2626]"> *</span>
                  </label>
                  <input
                    type="text"
                    value={formState.instrumentNumber}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, instrumentNumber: e.target.value }))
                    }
                    placeholder={
                      formState.instrumentType === 'card' ? '**** 4821 / Auth 9041' : 'CHQ-784512'
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {formState.instrumentType === 'card'
                      ? t.portfolioCardHolderLabel
                      : t.portfolioHolderLabel}
                    <span className="text-[#DC2626]"> *</span>
                  </label>
                  <input
                    type="text"
                    value={formState.holderName}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, holderName: e.target.value }))
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {formState.direction === 'outgoing'
                      ? t.portfolioSupplierPhoneLabel
                      : t.portfolioCustomerPhoneLabel}
                    {formState.instrumentType !== 'card' && (
                      <span className="text-[#DC2626]"> *</span>
                    )}
                  </label>
                  <input
                    type="tel"
                    value={
                      formState.direction === 'outgoing'
                        ? formState.supplierPhone
                        : formState.customerPhone
                    }
                    onChange={(e) =>
                      setFormState((prev) =>
                        prev.direction === 'outgoing'
                          ? { ...prev, supplierPhone: e.target.value }
                          : { ...prev, customerPhone: e.target.value }
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.portfolioAmountLabel} ({currency}) <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formState.amountDisplay}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, amountDisplay: e.target.value }))
                    }
                    className={`${inputClass} tabular-nums font-bold`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.portfolioBlNumberLabel}
                  </label>
                  <input
                    type="text"
                    value={formState.blNumber}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, blNumber: e.target.value }))
                    }
                    placeholder="BL-0001 / BC-0001"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.portfolioReceiptDateLabel}
                    {formState.instrumentType !== 'card' && (
                      <span className="text-[#DC2626]"> *</span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={formState.receiptDate}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, receiptDate: e.target.value }))
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {formState.instrumentType === 'card'
                      ? t.portfolioCardSettlementDateLabel
                      : t.portfolioDueDateLabel}
                    {formState.instrumentType !== 'card' && (
                      <span className="text-[#DC2626]"> *</span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={formState.dueDate}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, dueDate: e.target.value }))
                    }
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.portfolioStatusLabel}
                </label>
                <select
                  value={formState.status}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      status: e.target.value as PaymentInstrumentStatus,
                    }))
                  }
                  className={inputClass}
                >
                  <option value="pending">{t.portfolioStatusPending}</option>
                  <option value="deposited">{t.portfolioStatusDeposited}</option>
                  <option value="collected">{t.portfolioStatusCollected}</option>
                  <option value="bounced">{t.portfolioStatusBounced}</option>
                  <option value="cancelled">{t.portfolioStatusCancelled}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {t.warehouseNotesLabel}
                </label>
                <input
                  type="text"
                  value={formState.notes}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  className={inputClass}
                />
              </div>

              {formError && (
                <p className="rounded-xl border border-[#DC2626]/30 bg-[#FEE2E2] px-3 py-2 text-xs font-semibold text-[#991B1B] dark:border-[#F87171]/30 dark:bg-[#2F1114] dark:text-[#FCA5A5]">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[#DCE7E0] px-4 text-xs font-bold text-[#335947] hover:bg-[#ECF7F1] dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-5 text-xs font-bold text-white hover:bg-[#0D4A2E] disabled:opacity-50 dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{saving ? t.saving : t.save}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
