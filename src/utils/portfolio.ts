import type {
  PaymentInstrument,
  PaymentInstrumentDirection,
  PaymentInstrumentPartyRole,
  PaymentInstrumentSourceType,
  PaymentInstrumentType,
  PaymentPortfolioSummary,
  PortfolioAlertSeverity,
  PortfolioDueAlert,
  PosPaymentSplit,
  PosSaleInstrumentInput,
  PurchasePaymentMethod,
} from '../types';

export interface PortfolioInstrumentDraft {
  instrumentType: PaymentInstrumentType;
  holderName: string;
  customerPhone: string;
  bankName: string;
  instrumentNumber: string;
  blNumber: string;
  receiptDate: string;
  dueDate: string;
  notes: string;
}

export type PortfolioInstrumentDraftMap = Record<PaymentInstrumentType, PortfolioInstrumentDraft>;

const PORTFOLIO_ALERTS_READ_KEY = 'babsaida_portfolio_alerts_read_v1';

export function getLocalDateIso(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function addDaysToIso(baseIso: string, days: number): string {
  const parts = baseIso.slice(0, 10).split('-').map((n) => Number.parseInt(n, 10));
  const d =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  d.setDate(d.getDate() + days);
  return getLocalDateIso(d);
}

export function inferInstrumentDirection(raw: {
  direction?: string;
  partyRole?: string;
  sourceType?: string;
  supplierId?: string;
  supplierName?: string;
  notes?: string;
}): PaymentInstrumentDirection {
  if (raw.direction === 'outgoing') return 'outgoing';
  if (raw.direction === 'incoming') return 'incoming';
  if (raw.partyRole === 'administration') return 'outgoing';
  if (raw.sourceType === 'supplier_purchase' || raw.sourceType === 'purchase_order') {
    return 'outgoing';
  }
  if ((raw.supplierId || '').trim() || (raw.supplierName || '').trim()) {
    return 'outgoing';
  }
  if (typeof raw.notes === 'string' && raw.notes.startsWith('BC fournisseur')) {
    return 'outgoing';
  }
  return 'incoming';
}

export function inferInstrumentPartyRole(
  direction: PaymentInstrumentDirection,
  rawPartyRole?: string
): PaymentInstrumentPartyRole {
  if (rawPartyRole === 'administration' || direction === 'outgoing') return 'administration';
  return 'client';
}

export function normalizePaymentInstrument(inst: PaymentInstrument): PaymentInstrument {
  const direction = inferInstrumentDirection(inst);
  const partyRole = inferInstrumentPartyRole(direction, inst.partyRole);
  const sourceType: PaymentInstrumentSourceType =
    inst.sourceType ||
    (inst.invoiceId
      ? direction === 'outgoing'
        ? 'purchase_order'
        : 'pos_invoice'
      : 'manual');

  return {
    ...inst,
    direction,
    partyRole,
    sourceType,
    sourceId: inst.sourceId || inst.invoiceId || '',
    supplierId: inst.supplierId || '',
    supplierName: inst.supplierName || (direction === 'outgoing' ? inst.customerName || '' : ''),
    supplierPhone: inst.supplierPhone || (direction === 'outgoing' ? inst.customerPhone || '' : ''),
  };
}

export function computePaymentPortfolioSummary(
  instruments: PaymentInstrument[]
): PaymentPortfolioSummary {
  const today = getLocalDateIso();
  const in7Days = addDaysToIso(today, 7);

  let pendingCount = 0;
  let pendingAmountMad = 0;
  let dueSoonCount = 0;
  let dueSoonAmountMad = 0;
  let collectedCount = 0;
  let collectedAmountMad = 0;
  let bouncedCount = 0;
  let bouncedAmountMad = 0;

  let incomingPendingCount = 0;
  let incomingPendingAmountMad = 0;
  let outgoingPendingCount = 0;
  let outgoingPendingAmountMad = 0;
  let incomingDueSoonCount = 0;
  let incomingDueSoonAmountMad = 0;
  let outgoingDueSoonCount = 0;
  let outgoingDueSoonAmountMad = 0;
  let incomingCollectedCount = 0;
  let incomingCollectedAmountMad = 0;
  let outgoingCollectedCount = 0;
  let outgoingCollectedAmountMad = 0;
  let incomingBouncedCount = 0;
  let incomingBouncedAmountMad = 0;
  let outgoingBouncedCount = 0;
  let outgoingBouncedAmountMad = 0;
  let overdueCount = 0;
  let overdueAmountMad = 0;
  let todayCount = 0;
  let todayAmountMad = 0;
  let urgentCount = 0;

  for (const raw of instruments) {
    const inst = normalizePaymentInstrument(raw);
    const amt = Number(inst.amount) || 0;
    const isOut = inst.direction === 'outgoing';
    const due = (inst.dueDate || inst.receiptDate || today).slice(0, 10);

    if (inst.status === 'pending' || inst.status === 'deposited') {
      pendingCount += 1;
      pendingAmountMad += amt;
      if (isOut) {
        outgoingPendingCount += 1;
        outgoingPendingAmountMad += amt;
      } else {
        incomingPendingCount += 1;
        incomingPendingAmountMad += amt;
      }

      if (due < today) {
        overdueCount += 1;
        overdueAmountMad += amt;
      } else if (due === today) {
        todayCount += 1;
        todayAmountMad += amt;
      }

      if (due <= in7Days) {
        dueSoonCount += 1;
        dueSoonAmountMad += amt;
        urgentCount += 1;
        if (isOut) {
          outgoingDueSoonCount += 1;
          outgoingDueSoonAmountMad += amt;
        } else {
          incomingDueSoonCount += 1;
          incomingDueSoonAmountMad += amt;
        }
      }
    } else if (inst.status === 'collected') {
      collectedCount += 1;
      collectedAmountMad += amt;
      if (isOut) {
        outgoingCollectedCount += 1;
        outgoingCollectedAmountMad += amt;
      } else {
        incomingCollectedCount += 1;
        incomingCollectedAmountMad += amt;
      }
    } else if (inst.status === 'bounced') {
      bouncedCount += 1;
      bouncedAmountMad += amt;
      urgentCount += 1;
      if (isOut) {
        outgoingBouncedCount += 1;
        outgoingBouncedAmountMad += amt;
      } else {
        incomingBouncedCount += 1;
        incomingBouncedAmountMad += amt;
      }
    }
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;

  return {
    totalCount: instruments.length,
    pendingCount,
    pendingAmountMad: round2(pendingAmountMad),
    dueSoonCount,
    dueSoonAmountMad: round2(dueSoonAmountMad),
    collectedCount,
    collectedAmountMad: round2(collectedAmountMad),
    bouncedCount,
    bouncedAmountMad: round2(bouncedAmountMad),
    incomingPendingCount,
    incomingPendingAmountMad: round2(incomingPendingAmountMad),
    outgoingPendingCount,
    outgoingPendingAmountMad: round2(outgoingPendingAmountMad),
    incomingDueSoonCount,
    incomingDueSoonAmountMad: round2(incomingDueSoonAmountMad),
    outgoingDueSoonCount,
    outgoingDueSoonAmountMad: round2(outgoingDueSoonAmountMad),
    incomingCollectedCount,
    incomingCollectedAmountMad: round2(incomingCollectedAmountMad),
    outgoingCollectedCount,
    outgoingCollectedAmountMad: round2(outgoingCollectedAmountMad),
    incomingBouncedCount,
    incomingBouncedAmountMad: round2(incomingBouncedAmountMad),
    outgoingBouncedCount,
    outgoingBouncedAmountMad: round2(outgoingBouncedAmountMad),
    overdueCount,
    overdueAmountMad: round2(overdueAmountMad),
    todayCount,
    todayAmountMad: round2(todayAmountMad),
    urgentCount,
  };
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const parse = (s: string) => {
    const [y, m, d] = s.slice(0, 10).split('-').map((n) => Number.parseInt(n, 10));
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return 0;
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((parse(toIso) - parse(fromIso)) / 86_400_000);
}

export function isInstrumentUrgent(inst: PaymentInstrument, today = getLocalDateIso()): boolean {
  if (inst.status === 'bounced') return true;
  if (inst.status !== 'pending' && inst.status !== 'deposited') return false;
  const due = (inst.dueDate || inst.receiptDate || today).slice(0, 10);
  const in7Days = addDaysToIso(today, 7);
  return due <= in7Days;
}

export function computePortfolioAlerts(
  instruments: PaymentInstrument[],
  today = getLocalDateIso()
): PortfolioDueAlert[] {
  const in7Days = addDaysToIso(today, 7);
  const alerts: PortfolioDueAlert[] = [];

  for (const raw of instruments) {
    const inst = normalizePaymentInstrument(raw);
    const due = (inst.dueDate || inst.receiptDate || today).slice(0, 10);
    const daysDelta = diffDaysIso(today, due);

    let severity: PortfolioAlertSeverity | null = null;
    if (inst.status === 'bounced') {
      severity = 'bounced';
    } else if (inst.status === 'pending' || inst.status === 'deposited') {
      if (due < today) {
        severity = 'overdue';
      } else if (due === today) {
        severity = 'today';
      } else if (due <= in7Days) {
        severity = 'due_soon';
      }
    }

    if (severity) {
      alerts.push({
        id: `${inst.id}:${severity}:${due}`,
        instrument: inst,
        severity,
        daysDelta,
      });
    }
  }

  const weight: Record<PortfolioAlertSeverity, number> = {
    bounced: 0,
    overdue: 1,
    today: 2,
    due_soon: 3,
  };

  alerts.sort((a, b) => {
    const wDiff = weight[a.severity] - weight[b.severity];
    if (wDiff !== 0) return wDiff;
    return (a.instrument.dueDate || '').localeCompare(b.instrument.dueDate || '');
  });

  return alerts;
}

export function getPortfolioAlertsReadIdsForToday(today = getLocalDateIso()): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(PORTFOLIO_ALERTS_READ_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date?: string; readIds?: string[] };
    if (parsed?.date !== today || !Array.isArray(parsed.readIds)) return new Set();
    return new Set(parsed.readIds.filter((id) => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function markPortfolioAlertsReadForToday(
  alertIds: string[],
  today = getLocalDateIso()
): Set<string> {
  const existing = getPortfolioAlertsReadIdsForToday(today);
  for (const id of alertIds) {
    if (id) existing.add(id);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        PORTFOLIO_ALERTS_READ_KEY,
        JSON.stringify({
          date: today,
          readIds: Array.from(existing),
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }
  return existing;
}

export function createEmptyInstrumentDraftMap(
  defaultDate = getLocalDateIso(),
  defaultHolder = '',
  defaultPhone = '',
  defaultBl = ''
): PortfolioInstrumentDraftMap {
  return {
    check: {
      instrumentType: 'check',
      holderName: defaultHolder,
      customerPhone: defaultPhone,
      bankName: '',
      instrumentNumber: '',
      blNumber: defaultBl,
      receiptDate: defaultDate,
      dueDate: defaultDate,
      notes: '',
    },
    bill_of_exchange: {
      instrumentType: 'bill_of_exchange',
      holderName: defaultHolder,
      customerPhone: defaultPhone,
      bankName: '',
      instrumentNumber: '',
      blNumber: defaultBl,
      receiptDate: defaultDate,
      dueDate: defaultDate,
      notes: '',
    },
    card: {
      instrumentType: 'card',
      holderName: defaultHolder,
      customerPhone: defaultPhone,
      bankName: '',
      instrumentNumber: '',
      blNumber: defaultBl,
      receiptDate: defaultDate,
      dueDate: defaultDate,
      notes: '',
    },
  };
}

export function hydrateInstrumentDraftMap(
  existing: PosSaleInstrumentInput[] | undefined,
  defaultDate = getLocalDateIso(),
  defaultHolder = '',
  defaultPhone = '',
  defaultBl = ''
): PortfolioInstrumentDraftMap {
  const map = createEmptyInstrumentDraftMap(defaultDate, defaultHolder, defaultPhone, defaultBl);
  if (!Array.isArray(existing)) return map;
  for (const inst of existing) {
    if (
      inst &&
      (inst.instrumentType === 'check' ||
        inst.instrumentType === 'bill_of_exchange' ||
        inst.instrumentType === 'card')
    ) {
      map[inst.instrumentType] = {
        instrumentType: inst.instrumentType,
        holderName: inst.holderName || defaultHolder,
        customerPhone: inst.customerPhone || defaultPhone,
        bankName: inst.bankName || '',
        instrumentNumber: inst.instrumentNumber || '',
        blNumber: inst.blNumber || defaultBl,
        receiptDate: inst.receiptDate || defaultDate,
        dueDate: inst.dueDate || inst.receiptDate || defaultDate,
        notes: inst.notes || '',
      };
    }
  }
  return map;
}

export function extractPortfolioInstrumentRequests(params: {
  paymentMethod: PurchasePaymentMethod;
  totalAmountMad: number;
  paymentBreakdown?: PosPaymentSplit[];
  drafts: PortfolioInstrumentDraftMap;
  direction: PaymentInstrumentDirection;
  defaultHolder: string;
  defaultPhone: string;
  defaultDate: string;
  defaultBl?: string;
  defaultNotes?: string;
  includeCard?: boolean;
}): {
  activeTypes: Array<{ type: PaymentInstrumentType; amountMad: number }>;
  instruments: PosSaleInstrumentInput[];
} {
  const {
    paymentMethod,
    totalAmountMad,
    paymentBreakdown,
    drafts,
    direction,
    defaultHolder,
    defaultPhone,
    defaultDate,
    defaultBl = '',
    defaultNotes = '',
    includeCard = false,
  } = params;

  const tracked: PaymentInstrumentType[] = includeCard
    ? ['check', 'bill_of_exchange', 'card']
    : ['check', 'bill_of_exchange'];

  const activeTypes: Array<{ type: PaymentInstrumentType; amountMad: number }> = [];
  if (paymentMethod === 'mixed' && Array.isArray(paymentBreakdown)) {
    for (const type of tracked) {
      const amt = paymentBreakdown
        .filter((sp) => sp.method === type && Number(sp.amount) > 0)
        .reduce((s, sp) => s + Number(sp.amount), 0);
      if (amt > 0) {
        activeTypes.push({ type, amountMad: Math.round(amt * 100) / 100 });
      }
    }
  } else if (tracked.includes(paymentMethod as PaymentInstrumentType)) {
    activeTypes.push({
      type: paymentMethod as PaymentInstrumentType,
      amountMad: Math.round(Math.max(0, totalAmountMad) * 100) / 100,
    });
  }

  const instruments: PosSaleInstrumentInput[] = activeTypes.map(({ type, amountMad }) => {
    const d = drafts[type];
    const recDate = d.receiptDate.trim() || defaultDate || getLocalDateIso();
    const dueDate = d.dueDate.trim() || recDate;
    return {
      instrumentType: type,
      direction,
      partyRole: direction === 'outgoing' ? 'administration' : 'client',
      holderName: (d.holderName || defaultHolder).trim(),
      customerPhone: (d.customerPhone || defaultPhone).trim(),
      bankName: d.bankName.trim(),
      instrumentNumber: d.instrumentNumber.trim(),
      amount: amountMad,
      blNumber: (d.blNumber || defaultBl).trim(),
      receiptDate: recDate,
      dueDate,
      notes: (d.notes || defaultNotes).trim(),
    };
  });

  return { activeTypes, instruments };
}

export function validatePortfolioInstrumentsInput(
  instruments: PosSaleInstrumentInput[]
): { ok: true } | { ok: false; missingType: PaymentInstrumentType } {
  for (const inst of instruments) {
    if (inst.instrumentType === 'check' || inst.instrumentType === 'bill_of_exchange') {
      if (
        !inst.bankName.trim() ||
        !inst.instrumentNumber.trim() ||
        !inst.holderName.trim() ||
        !(inst.customerPhone || '').trim() ||
        !inst.receiptDate.trim() ||
        !inst.dueDate.trim()
      ) {
        return { ok: false, missingType: inst.instrumentType };
      }
    } else if (inst.instrumentType === 'card') {
      if (!inst.holderName.trim() || !inst.instrumentNumber.trim()) {
        return { ok: false, missingType: 'card' };
      }
    }
  }
  return { ok: true };
}
