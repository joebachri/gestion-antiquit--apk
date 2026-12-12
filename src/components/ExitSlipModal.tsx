import { useMemo, useState } from 'react';
import { ArrowRightLeft, Check, Plus, Printer, Trash2, X } from 'lucide-react';
import type {
  ExitSlip,
  ExitSlipLineItem,
  ExitSlipPayload,
  Language,
  Product,
  ShopSettings,
  UserPermissions,
  Warehouse,
} from '../types';
import { formatNumber, translations } from '../i18n';
import { generateMonthlyDocNumber } from '../utils/docNumbers';
import { createFullPermissions } from '../utils/permissions';
import { printExitSlipDocument } from '../utils/businessDocsPrint';

interface ExitSlipModalProps {
  isOpen: boolean;
  lang: Language;
  shopSettings: ShopSettings;
  permissions?: UserPermissions;
  exitSlips: ExitSlip[];
  products: Product[];
  warehouses: Warehouse[];
  onClose: () => void;
  onCreateExitSlip: (payload: ExitSlipPayload) => Promise<ExitSlip>;
  onDeleteExitSlip: (id: string) => Promise<void>;
  onNotify?: (msg: string, tone?: 'success' | 'warning') => void;
}

export function ExitSlipModal({
  isOpen,
  lang,
  shopSettings,
  permissions,
  exitSlips,
  products,
  warehouses,
  onClose,
  onCreateExitSlip,
  onDeleteExitSlip,
  onNotify,
}: ExitSlipModalProps) {
  const t = translations[lang];
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const today = new Date().toISOString().slice(0, 10);
  const perms = permissions || createFullPermissions();

  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [exitDate, setExitDate] = useState(today);
  const [bcNumber, setBcNumber] = useState('');
  const [sourceWarehouseId, setSourceWarehouseId] = useState('');
  const [targetWarehouseId, setTargetWarehouseId] = useState('');
  const [clientLabel, setClientLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<Array<{ productId: string; unit: string; quantity: string }>>([
    { productId: '', unit: 'U', quantity: '1' },
  ]);

  const nextBsNumber = useMemo(
    () =>
      generateMonthlyDocNumber(
        'BS',
        exitSlips.map((e) => e.bsNumber),
        exitDate
      ),
    [exitSlips, exitDate]
  );

  const availableProductsInSource = useMemo(() => {
    return products.filter(
      (p) => (!sourceWarehouseId || p.warehouseId === sourceWarehouseId) && (Number(p.quantity) || 0) > 0
    );
  }, [products, sourceWarehouseId]);

  if (!isOpen) return null;

  const inputClass =
    'min-h-[44px] w-full rounded-xl border border-[#DCE7E0] bg-[#F7FAF8] px-3 py-2 text-sm text-[#0B1F16] placeholder:text-[#6B8A79] focus:border-[#115E3B] focus:bg-white focus:outline-none dark:border-[#1E3A2D] dark:bg-[#091611] dark:text-[#F2F9F5] dark:placeholder:text-[#8FB39E] dark:focus:border-[#10B981] dark:focus:bg-[#0D1E16]';

  const startCreating = () => {
    const firstWh = warehouses[0]?.id || '';
    const secondWh = warehouses.find((w) => w.id !== firstWh)?.id || '';
    const secondName = warehouses.find((w) => w.id === secondWh)?.name || '';
    setExitDate(today);
    setBcNumber('');
    setSourceWarehouseId(firstWh);
    setTargetWarehouseId(secondWh);
    setClientLabel(secondName ? `${isEn ? 'CLIENT: Warehouses' : isEs ? 'CLIENTE: Almacenes' : isAr ? 'الزبون : المستودعات' : 'CLIENT : Entrepôts'} ${secondName}` : '');
    setNotes('');
    setItems([{ productId: '', unit: 'U', quantity: '1' }]);
    setErrorMsg('');
    setCreating(true);
  };

  const handleSaveBs = async (andPrint: boolean) => {
    if (!sourceWarehouseId) {
      setErrorMsg(t.bsFromWarehouseLabel);
      return;
    }
    const builtItems: ExitSlipLineItem[] = [];
    for (const row of items) {
      const prod = products.find((p) => p.id === row.productId);
      const qty = Math.max(0, Math.floor(Number(row.quantity) || 0));
      if (!prod || qty <= 0) continue;
      if (qty > (Number(prod.quantity) || 0)) {
        setErrorMsg(
          `${prod.code} · ${prod.name}: ${
            isAr ? 'المخزون غير كافٍ' : isEn ? 'insufficient stock' : isEs ? 'stock insuficiente' : 'stock insuffisant'
          } (${prod.quantity})`
        );
        return;
      }
      builtItems.push({
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        unit: row.unit.trim() || 'U',
        quantity: qty,
      });
    }

    if (builtItems.length === 0) {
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
      const created = await onCreateExitSlip({
        exitDate,
        bcNumber: bcNumber.trim(),
        sourceWarehouseId,
        targetWarehouseId: targetWarehouseId || undefined,
        clientLabel: clientLabel.trim() || undefined,
        items: builtItems,
        notes: notes.trim(),
      });
      onNotify?.(t.bsSavedToast, 'success');
      if (andPrint) {
        await printExitSlipDocument(created, shopSettings, lang);
      }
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
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-[#DCE7E0] bg-white shadow-xl sm:rounded-3xl dark:border-[#1E3A2D] dark:bg-[#0F2119]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DCE7E0] px-5 py-4 dark:border-[#1E3A2D]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#115E3B] dark:bg-[#132B20] dark:text-[#34D399]">
              <ArrowRightLeft className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                {t.bsTitle}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE7E0] text-[#335947] hover:bg-[#F7FAF8] dark:border-[#1E3A2D] dark:text-[#9EC0AE]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!creating && perms.canManageExitSlips && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={startCreating}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white hover:bg-[#0D4A2E] dark:bg-[#10B981] dark:text-[#052E1C]"
              >
                <Plus className="h-4 w-4" />
                <span>{t.bsNewButton}</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {creating ? (
            <div className="space-y-4 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8]/60 p-4 dark:border-[#1E3A2D] dark:bg-[#091611]/60">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5] tabular-nums">
                  {t.bsNumberLabel} : <span className="text-[#115E3B] dark:text-[#34D399]">{nextBsNumber}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]"
                >
                  {t.cancel}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bsDateLabel}
                  </label>
                  <input
                    type="date"
                    value={exitDate}
                    onChange={(e) => setExitDate(e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bcNumberLabel}
                  </label>
                  <input
                    type="text"
                    value={bcNumber}
                    onChange={(e) => setBcNumber(e.target.value)}
                    placeholder="BC..."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bsNumberLabel}
                  </label>
                  <input type="text" readOnly value={nextBsNumber} className={`${inputClass} tabular-nums font-bold`} />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bsFromWarehouseLabel}
                  </label>
                  <select
                    value={sourceWarehouseId}
                    onChange={(e) => setSourceWarehouseId(e.target.value)}
                    className={inputClass}
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                    {t.bsClientWarehouseLabel}
                  </label>
                  <select
                    value={targetWarehouseId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTargetWarehouseId(nextId);
                      const wh = warehouses.find((w) => w.id === nextId);
                      setClientLabel(
                        wh
                          ? `${isEn ? 'CLIENT: Warehouses' : isEs ? 'CLIENTE: Almacenes' : isAr ? 'الزبون : المستودعات' : 'CLIENT : Entrepôts'} ${wh.name}`
                          : ''
                      );
                    }}
                    className={inputClass}
                  >
                    <option value="">
                      {isAr
                        ? '— اختيار —'
                        : isEn
                          ? '— Select destination warehouse —'
                          : isEs
                            ? '— Seleccionar almacén de destino —'
                            : '— Choisir entrepôt destination —'}
                    </option>
                    {warehouses
                      .filter((w) => w.id !== sourceWarehouseId)
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#335947] dark:text-[#9EC0AE]">
                  {isEn ? 'CLIENT: Warehouses' : isEs ? 'CLIENTE: Almacenes' : isAr ? 'الزبون : المستودعات' : 'CLIENT : Entrepôts'}
                </label>
                <input
                  type="text"
                  value={clientLabel}
                  onChange={(e) => setClientLabel(e.target.value)}
                  placeholder={isEn ? 'CLIENT: Warehouses ...' : isEs ? 'CLIENTE: Almacenes ...' : isAr ? 'الزبون : المستودعات ...' : 'CLIENT : Entrepôts ...'}
                  className={inputClass}
                />
              </div>

              {/* Articles */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B1F16] dark:text-[#F2F9F5]">
                    {isAr ? 'المنتجات المحولة' : isEn ? 'Items to transfer' : isEs ? 'Artículos a transferir' : 'Produits à transférer'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => [...prev, { productId: '', unit: 'U', quantity: '1' }])}
                    className="flex min-h-[38px] items-center gap-1 rounded-lg border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{isAr ? 'إضافة منتج' : isEn ? 'Add item' : isEs ? 'Añadir artículo' : 'Ajouter article'}</span>
                  </button>
                </div>

                {items.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-7">
                      <select
                        value={row.productId}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, productId: e.target.value } : it))
                          )
                        }
                        className={inputClass}
                      >
                        <option value="">
                          {isAr ? 'اختر منتجاً...' : isEn ? 'Choose an item...' : isEs ? 'Elegir un artículo...' : 'Choisir un article...'}
                        </option>
                        {availableProductsInSource.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} · {p.name} ({isAr ? 'المخزون' : 'Stock'}: {p.quantity})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        value={row.unit}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, unit: e.target.value } : it))
                          )
                        }
                        placeholder="U"
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center gap-1.5">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={row.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, quantity: e.target.value } : it))
                          )
                        }
                        className={`${inputClass} tabular-nums`}
                      />
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={t.delete}
                          className="flex h-[44px] w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 text-red-600 dark:border-red-900/40 dark:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBs(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#115E3B] px-4 text-xs font-bold text-[#115E3B] dark:border-[#10B981] dark:text-[#34D399]"
                >
                  <Check className="h-4 w-4" />
                  <span>{saving ? t.saving : t.save}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBs(true)}
                  className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#115E3B] px-4 text-xs font-bold text-white dark:bg-[#10B981] dark:text-[#052E1C]"
                >
                  <Printer className="h-4 w-4" />
                  <span>{t.bsSaveAndPrint}</span>
                </button>
              </div>
            </div>
          ) : exitSlips.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE7E0] p-8 text-center text-sm text-[#6B8A79] dark:border-[#1E3A2D]">
              {isAr
                ? 'لا توجد أوصول إخراج مسجلة'
                : isEn
                  ? 'No exit slips (BS) recorded.'
                  : isEs
                    ? 'No hay albaranes de salida (BS) registrados.'
                    : 'Aucun bon de sortie (BS) enregistré.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {exitSlips.map((bs) => (
                <div
                  key={bs.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE7E0] bg-[#F7FAF8] p-3.5 dark:border-[#1E3A2D] dark:bg-[#091611]"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-bold text-[#0B1F16] dark:text-[#F2F9F5] tabular-nums">
                      {bs.bsNumber} · {bs.sourceWarehouseName} → {bs.clientLabel || bs.targetWarehouseName}
                    </div>
                    <div className="text-xs text-[#335947] dark:text-[#9EC0AE] tabular-nums">
                      {bs.exitDate} · {formatNumber(bs.items.length, lang)}{' '}
                      {isAr ? 'منتج' : isEn ? 'item(s)' : isEs ? 'artículo(s)' : 'article(s)'}
                      {bs.bcNumber ? ` · BC: ${bs.bcNumber}` : ''}
                    </div>
                    {(bs.createdByUserName || bs.branchName) && (
                      <div className="text-[11px] text-[#335947] dark:text-[#9EC0AE]">
                        {[
                          bs.createdByUserName ? `${t.operatorLabel}: ${bs.createdByUserName}` : '',
                          bs.branchName ? `${t.branchMetaLabel}: ${bs.branchName}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void printExitSlipDocument(bs, shopSettings, lang)}
                      className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE7E0] bg-white px-3 text-xs font-semibold text-[#115E3B] dark:border-[#1E3A2D] dark:bg-[#0F2119] dark:text-[#34D399]"
                    >
                      <Printer className="h-4 w-4" />
                      <span>{t.reportPrintNow}</span>
                    </button>
                    {perms.canDeleteRecords && (
                      <button
                        type="button"
                        onClick={() => void onDeleteExitSlip(bs.id)}
                        aria-label={t.delete}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600 dark:border-red-900/40 dark:bg-[#0F2119] dark:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
