import { jsPDF } from 'jspdf';
import { formatCurrency, formatNumber } from '../i18n';
import type {
  CashVoucher,
  CreditSlip,
  EntrySlip,
  ExitSlip,
  Language,
  Product,
  PurchaseOrder,
  ReturnSlip,
  SalesQuote,
  ShippingMethod,
  ShippingSlip,
  ShippingStatus,
  ShopSettings,
} from '../types';
import {
  buildCompanyFooterLines,
  executeReportOutput,
  renderSpecToPdfBlob,
  tryPrintHtmlDocument,
  type PrintableReportSpec,
} from './printReports';
import { saveOrShareBlob } from './download';
import { buildProductQrUrl, generateQrDataUrl } from './qr';

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function storeTitle(settings: Partial<ShopSettings> | undefined, lang: Language): string {
  return (
    (settings?.storeName || '').trim() ||
    (lang === 'ar'
      ? 'إدارة التحف'
      : lang === 'en'
      ? 'Antiques Manager'
      : lang === 'es'
      ? 'Gestión de Antigüedades'
      : 'Gestion Antiquités')
  );
}

export function paymentMethodLabel(method: string, lang: Language): string {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  switch (method) {
    case 'cash':
      return isAr ? 'نقداً' : isEn ? 'Cash' : isEs ? 'Efectivo' : 'Espèces';
    case 'check':
      return isAr ? 'شيك' : isEn ? 'Check' : isEs ? 'Cheque' : 'Chèque';
    case 'bill_of_exchange':
      return isAr ? 'كمبيالة' : isEn ? 'Bill of exchange' : isEs ? 'Letra de cambio' : 'Lettre de change';
    case 'card':
      return isAr ? 'بطاقة بنكية' : isEn ? 'Credit card' : isEs ? 'Tarjeta bancaria' : 'Carte de crédit';
    case 'transfer':
      return isAr ? 'تحويل بنكي' : isEn ? 'Bank transfer' : isEs ? 'Transferencia' : 'Virement';
    case 'credit':
      return isAr ? 'آجل' : isEn ? 'Credit' : isEs ? 'Crédito' : 'Crédit';
    case 'wafacash':
      return 'Wafacash';
    case 'cashplus':
      return 'Cashplus';
    case 'chaabicash':
      return 'Chaabicash';
    case 'baridcash':
      return 'Baridcash';
    case 'damancash':
      return 'Damancash';
    case 'mixed':
      return isAr ? 'دفع مختلط' : isEn ? 'Combined payment' : isEs ? 'Pago combinado' : 'Paiement combiné';
    default:
      return isAr ? 'أخرى' : isEn ? 'Other' : isEs ? 'Otro' : 'Autre';
  }
}

export function shippingMethodLabel(method: ShippingMethod | string, lang: Language): string {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  switch (method) {
    case 'ctm':
      return 'CTM';
    case 'cashplus':
      return 'Cashplus';
    case 'chaabicash':
      return 'Chaabicash';
    case 'wafacash':
      return 'Wafacash';
    case 'amana':
      return 'Amana';
    case 'public_transport':
      return isAr ? 'النقل العمومي' : isEn ? 'Public transport' : isEs ? 'Transporte público' : 'Transport public';
    case 'transport_company':
      return isAr ? 'شركة نقل' : isEn ? 'Transport company' : isEs ? 'Empresa de transporte' : 'Société de transport';
    default:
      return String(method || '—');
  }
}

export function shippingStatusLabel(status: ShippingStatus | string, lang: Language): string {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  switch (status) {
    case 'shipped':
      return isAr ? 'تم الشحن' : isEn ? 'Shipped' : isEs ? 'Enviado' : 'Expédié';
    case 'delivered':
      return isAr ? 'تم التسليم' : isEn ? 'Delivered' : isEs ? 'Entregado' : 'Livré';
    case 'cancelled':
      return isAr ? 'ملغى' : isEn ? 'Cancelled' : isEs ? 'Cancelado' : 'Annulé';
    default:
      return isAr ? 'قيد التحضير' : isEn ? 'Preparing' : isEs ? 'En preparación' : 'En préparation';
  }
}

export function expenseCategoryLabel(cat: string, lang: Language): string {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  switch (cat) {
    case 'electricity':
      return isAr ? 'فاتورة الكهرباء' : isEn ? 'Electricity bill' : isEs ? 'Factura de electricidad' : "Facture d'électricité";
    case 'phone':
      return isAr ? 'فاتورة الهاتف' : isEn ? 'Phone bill' : isEs ? 'Factura de teléfono' : 'Facture de téléphone';
    case 'supplier':
      return isAr ? 'فاتورة المورد' : isEn ? 'Supplier invoice' : isEs ? 'Factura de proveedor' : 'Facture fournisseur';
    case 'rent':
      return isAr ? 'فاتورة الكراء' : isEn ? 'Rent invoice' : isEs ? 'Factura de alquiler' : 'Facture de loyer';
    case 'transport':
      return isAr ? 'النقل' : isEn ? 'Transport' : isEs ? 'Transportes' : 'Transports';
    case 'return':
    case 'retour':
      return isAr ? 'إرجاع' : isEn ? 'RETURN' : isEs ? 'DEVOLUCIÓN' : 'RETOUR';
    case 'avoir':
      return isAr ? 'إشعار دائن' : isEn ? 'CREDIT NOTE' : isEs ? 'ABONO' : 'AVOIR';
    default:
      return isAr ? 'أخرى' : isEn ? 'Other' : isEs ? 'Otro' : 'Autre';
  }
}

function renderCustomHtmlShell(params: {
  title: string;
  lang: Language;
  bodyHtml: string;
}): string {
  const isAr = params.lang === 'ar';
  return `<!doctype html>
  <html dir="${isAr ? 'rtl' : 'ltr'}" lang="${params.lang}">
    <head>
      <meta charset="utf-8" />
      <title>${escapeHtml(params.title)}</title>
      <style>
        @page { size: A4 portrait; margin: 12mm; }
        * { box-sizing: border-box; }
        body {
          margin: 0; padding: 0; background: #fff; color: #0B1F16;
          font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
          font-size: 11px; line-height: 1.45;
        }
        .header {
          display: flex; justify-content: space-between; align-items: flex-start;
          border-bottom: 2px solid #115E3B; padding-bottom: 10px; margin-bottom: 12px;
        }
        .store { font-size: 12px; font-weight: 700; color: #115E3B; text-transform: uppercase; letter-spacing: .04em; }
        .doc-title { font-size: 19px; font-weight: 800; color: #0B1F16; margin: 2px 0 0; }
        .doc-sub { font-size: 12px; font-weight: 600; color: #335947; margin-top: 2px; }
        .meta-grid {
          display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 18px;
          padding: 9px 12px; background: #F7FAF8; border: 1px solid #DCE7E0;
          border-radius: 8px; margin-bottom: 12px;
        }
        .meta-label { font-weight: 700; color: #335947; }
        .meta-val { color: #0B1F16; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-variant-numeric: tabular-nums; }
        th {
          background: #115E3B; color: #fff; font-weight: 700; font-size: 10px;
          padding: 7px 6px; border: 1px solid #115E3B;
        }
        td { padding: 6px; border: 1px solid #DCE7E0; font-size: 10.5px; vertical-align: top; }
        tbody tr:nth-child(even) td { background: #F7FAF8; }
        tfoot td { background: #ECF7F1; font-weight: 800; color: #0B1F16; border-top: 2px solid #115E3B; }
        .totals-box {
          margin-top: 8px; display: flex; justify-content: flex-end;
        }
        .totals-inner {
          min-width: 280px; border: 1px solid #115E3B; border-radius: 6px; overflow: hidden;
        }
        .totals-row {
          display: flex; justify-content: space-between; gap: 16px;
          padding: 5px 10px; border-bottom: 1px solid #DCE7E0; font-variant-numeric: tabular-nums;
        }
        .totals-row:last-child { border-bottom: 0; background: #ECF7F1; font-weight: 800; font-size: 12px; color: #115E3B; }
        .signature-box {
          margin-top: 30mm; display: flex; justify-content: flex-end;
        }
        .signature-card {
          width: 230px; min-height: 76px; border: 1px dashed #6B8A79; border-radius: 8px;
          padding: 8px 10px; text-align: center; font-weight: 700; color: #335947; font-size: 10px;
        }
        .two-cols {
          display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: start;
        }
        .panel-title {
          font-size: 12.5px; font-weight: 800; color: #115E3B; margin: 0 0 6px;
          padding-bottom: 4px; border-bottom: 1.5px solid #115E3B; text-transform: uppercase;
        }
        .sub-title {
          font-size: 11px; font-weight: 700; color: #335947; margin: 12px 0 5px;
        }
        .company-footer {
          margin-top: 16px; padding-top: 8px; border-top: 1px solid #DCE7E0;
          text-align: center; color: #335947; font-size: 9.5px; line-height: 1.55;
        }
        .company-footer-first { font-weight: 700; color: #0B1F16; font-size: 10px; }
      </style>
    </head>
    <body>
      ${params.bodyHtml}
    </body>
  </html>`;
}

function renderCompanyFooterHtml(lines: string[]): string {
  if (!lines.length) return '';
  return `<div class="company-footer">${lines
    .map((line, i) => `<div class="${i === 0 ? 'company-footer-first' : ''}">${escapeHtml(line)}</div>`)
    .join('')}</div>`;
}

function buildAuditMetaPairs(
  doc: { createdByUserName?: string; branchName?: string },
  lang: Language
): Array<{ label: string; value: string }> {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const pairs: Array<{ label: string; value: string }> = [];
  if (doc.createdByUserName) {
    pairs.push({ label: isAr ? 'المستخدم' : isEn ? 'Operator' : isEs ? 'Operador' : 'Opérateur', value: doc.createdByUserName });
  }
  if (doc.branchName) {
    pairs.push({ label: isAr ? 'الفرع' : isEn ? 'Branch' : isEs ? 'Sucursal' : 'Succursale', value: doc.branchName });
  }
  return pairs;
}

// 1. BON DE COMMANDE (BC)
export async function printPurchaseOrderDocument(
  po: PurchaseOrder,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const footerLines = buildCompanyFooterLines(settings, sName, lang);
  const title = isEn
    ? `PURCHASE ORDER ${po.bcNumber}`
    : isEs
    ? `ORDEN DE COMPRA ${po.bcNumber}`
    : `BON DE COMMANDE ${po.bcNumber}`;
  const subtotalLines =
    Math.round(
      (po.items || []).reduce((s, it) => s + (Number(it.totalPrice) || 0), 0) * 100
    ) / 100;
  const taxExtra = Math.max(0, Number(po.taxExtra) || 0);
  const shippingHandling = Math.max(0, Number(po.shippingHandling) || 0);
  const otherAmount = Math.max(0, Number(po.otherAmount) || 0);
  const tvaRate = Number.isFinite(Number(po.tvaRate)) ? Number(po.tvaRate) : 20;
  const computedTotalTtc =
    Math.round((subtotalLines + taxExtra + shippingHandling + otherAmount) * 100) / 100;
  const computedTva = Math.round(computedTotalTtc * (tvaRate / 100) * 100) / 100;
  const computedTotalHt = Math.round((computedTotalTtc - computedTva) * 100) / 100;

  const rowsHtml = (po.items || [])
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.supplierCode || '—')}</td>
        <td>${escapeHtml(item.productCode ? `${item.productCode} · ${item.productName}` : item.productName)}</td>
        <td style="text-align:center">${escapeHtml(item.unit || 'U')}</td>
        <td style="text-align:right">${escapeHtml(formatNumber(item.quantity, lang))}</td>
        <td style="text-align:right">${escapeHtml(formatCurrency(item.unitPrice, currency, lang))}</td>
        <td style="text-align:right">${escapeHtml(formatCurrency(item.totalPrice, currency, lang))}</td>
      </tr>`
    )
    .join('');

  const bodyHtml = `
    <div class="header">
      <div>
        <div class="store">${escapeHtml(sName)}</div>
        <h1 class="doc-title">${escapeHtml(title)}</h1>
      </div>
      <div style="text-align:${isAr ? 'left' : 'right'};font-weight:700;color:#335947;">
        <div>${isEn ? 'Date:' : isEs ? 'Fecha:' : 'Date :'} ${escapeHtml(po.orderDate)}</div>
      </div>
    </div>
    <div class="meta-grid">
      <div><span class="meta-label">${isEn ? 'Supplier name:' : isEs ? 'Nombre del proveedor:' : 'Nom du fournisseur :'}</span> <span class="meta-val">${escapeHtml(po.supplierName || '—')}</span></div>
      <div><span class="meta-label">${isEn ? 'Quote number:' : isEs ? 'Presupuesto número:' : 'Devis numéro :'}</span> <span class="meta-val">${escapeHtml(po.devisNumber || '—')}</span></div>
      <div><span class="meta-label">${isEn ? 'Shipped to:' : isEs ? 'Enviado a:' : 'Expédié à :'}</span> <span class="meta-val">${escapeHtml(po.shippedTo || '—')}</span></div>
      <div><span class="meta-label">${isEn ? 'Payment:' : isEs ? 'Pago:' : 'Règlement :'}</span> <span class="meta-val">${escapeHtml(paymentMethodLabel(po.paymentMethod, lang))}</span></div>
      ${buildAuditMetaPairs(po, lang)
        .map(
          (p) =>
            `<div><span class="meta-label">${escapeHtml(p.label)} :</span> <span class="meta-val">${escapeHtml(p.value)}</span></div>`
        )
        .join('')}
    </div>
    <table>
      <thead>
        <tr>
          <th>${isEn ? 'Code (Supplier)' : isEs ? 'Código (Proveedor)' : 'Code (Fournisseur)'}</th>
          <th>${isEn ? 'Description' : isEs ? 'Descripción' : 'Désignation'}</th>
          <th style="text-align:center">${isEn ? 'Unit' : isEs ? 'Unidad' : 'Unité'}</th>
          <th style="text-align:right">${isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité'}</th>
          <th style="text-align:right">${isEn ? 'Unit Price' : isEs ? 'Precio unitario' : 'Prix unitaire'}</th>
          <th style="text-align:right">${isEn ? 'Total Price' : isEs ? 'Precio total' : 'Prix total'}</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="totals-box">
      <div class="totals-inner">
        <div class="totals-row"><span>${isEn ? 'SUBTOTAL' : 'SUBTOTAL' === 'SUBTOTAL' && isEs ? 'SUBTOTAL' : 'SOUS-TOTAL'}</span><span>${escapeHtml(formatCurrency(subtotalLines, currency, lang))}</span></div>
        ${taxExtra > 0 ? `<div class="totals-row"><span>${isEn ? 'TAX' : isEs ? 'IMPUESTO' : 'TAXE'}</span><span>${escapeHtml(formatCurrency(taxExtra, currency, lang))}</span></div>` : ''}
        ${shippingHandling > 0 ? `<div class="totals-row"><span>${isEn ? 'SHIPPING & HANDLING' : isEs ? 'ENVÍO Y MANIPULACIÓN' : 'PORT &amp; MANUTENTION'}</span><span>${escapeHtml(formatCurrency(shippingHandling, currency, lang))}</span></div>` : ''}
        ${otherAmount > 0 ? `<div class="totals-row"><span>${isEn ? 'OTHER' : isEs ? 'OTRO' : 'AUTRE'}</span><span>${escapeHtml(formatCurrency(otherAmount, currency, lang))}</span></div>` : ''}
        <div class="totals-row"><span>${isEn ? 'TOTAL EXCL. VAT' : isEs ? 'TOTAL BASE IMPONIBLE' : 'TOTAL H.T'}</span><span>${escapeHtml(formatCurrency(computedTotalHt, currency, lang))}</span></div>
        <div class="totals-row"><span>${isEn ? 'VAT 20%' : isEs ? 'IVA 20%' : 'TVA 20%'}</span><span>${escapeHtml(formatCurrency(computedTva, currency, lang))}</span></div>
        <div class="totals-row"><span>${isEn ? 'TOTAL INCL. VAT' : isEs ? 'TOTAL CON IVA' : 'TOTAL T.T.C'}</span><span>${escapeHtml(formatCurrency(computedTotalTtc, currency, lang))}</span></div>
      </div>
    </div>
    <div class="signature-box">
      <div class="signature-card">${isEn ? 'Signature & Stamp' : isEs ? 'Firma y Sello' : 'Signature &amp; Cachet'}</div>
    </div>
    ${renderCompanyFooterHtml(footerLines)}
  `;

  const html = renderCustomHtmlShell({ title, lang, bodyHtml });
  const printed = await tryPrintHtmlDocument(html);
  if (printed) return 'printed';

  const spec: PrintableReportSpec = {
    title,
    subtitle: '',
    storeName: sName,
    generatedDate: po.orderDate,
    metaPairs: [
      { label: isEn ? 'Supplier name' : isEs ? 'Nombre del proveedor' : 'Nom du fournisseur', value: po.supplierName || '—' },
      { label: isEn ? 'Quote number' : isEs ? 'Presupuesto número' : 'Devis numéro', value: po.devisNumber || '—' },
      { label: isEn ? 'Shipped to' : isEs ? 'Enviado a' : 'Expédié à', value: po.shippedTo || '—' },
      { label: isEn ? 'Payment' : isEs ? 'Pago' : 'Règlement', value: paymentMethodLabel(po.paymentMethod, lang) },
      ...buildAuditMetaPairs(po, lang),
    ],
    kpis: [],
    tables: [
      {
        columns: [
          { label: isEs ? 'Código' : 'Code', widthWeight: 1.0 },
          { label: isEn ? 'Description' : isEs ? 'Descripción' : 'Désignation', widthWeight: 2.4 },
          { label: isEn ? 'Unit' : isEs ? 'Unidad' : 'Unité', align: 'center', widthWeight: 0.8 },
          { label: isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité', align: 'right', widthWeight: 0.8 },
          { label: isEn ? 'Unit Price' : isEs ? 'Precio unitario' : 'Prix unitaire', align: 'right', widthWeight: 1.1 },
          { label: isEn ? 'Total Price' : isEs ? 'Precio total' : 'Prix total', align: 'right', widthWeight: 1.2 },
        ],
        rows: (po.items || []).map((item) => [
          item.supplierCode || '—',
          item.productCode ? `${item.productCode} · ${item.productName}` : item.productName,
          item.unit || 'U',
          formatNumber(item.quantity, lang),
          formatCurrency(item.unitPrice, currency, lang),
          formatCurrency(item.totalPrice, currency, lang),
        ]),
      },
    ],
    paymentSummaryLines: [
      `${isEn ? 'SUBTOTAL' : isEs ? 'SUBTOTAL' : 'SOUS-TOTAL'} = ${formatCurrency(subtotalLines, currency, lang)}`,
      ...(taxExtra > 0 ? [`${isEn ? 'TAX' : isEs ? 'IMPUESTO' : 'TAXE'} = ${formatCurrency(taxExtra, currency, lang)}`] : []),
      ...(shippingHandling > 0
        ? [`${isEn ? 'SHIPPING & HANDLING' : isEs ? 'ENVÍO Y MANIPULACIÓN' : 'PORT & MANUTENTION'} = ${formatCurrency(shippingHandling, currency, lang)}`]
        : []),
      ...(otherAmount > 0 ? [`${isEn ? 'OTHER' : isEs ? 'OTRO' : 'AUTRE'} = ${formatCurrency(otherAmount, currency, lang)}`] : []),
      `${isEn ? 'TOTAL EXCL. VAT' : isEs ? 'TOTAL BASE IMPONIBLE' : 'TOTAL H.T'} = ${formatCurrency(computedTotalHt, currency, lang)}`,
      `${isEn ? 'VAT 20%' : isEs ? 'IVA 20%' : 'TVA 20%'} = ${formatCurrency(computedTva, currency, lang)}`,
      `${isEn ? 'TOTAL INCL. VAT' : isEs ? 'TOTAL CON IVA' : 'TOTAL T.T.C'} = ${formatCurrency(computedTotalTtc, currency, lang)}`,
    ],
    signatureLine: isEn
      ? 'Signature & Stamp : ________________________'
      : isEs
      ? 'Firma y Sello : ________________________'
      : 'Signature & Cachet : ________________________',
    signatureOffsetMm: 32,
    companyFooterLines: footerLines,
    footerNote: title,
  };
  const blob = await renderSpecToPdfBlob(spec, lang);
  await saveOrShareBlob(blob, `${po.bcNumber}.pdf`, title);
  return 'pdf_fallback';
}

// 2. BON D'ENTRÉE (BE)
export async function printEntrySlipDocument(
  be: EntrySlip,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const spec: PrintableReportSpec = {
    title: isEn ? `ENTRY SLIP ${be.beNumber}` : isEs ? `VALE DE ENTRADA ${be.beNumber}` : `BON D'ENTRÉE ${be.beNumber}`,
    subtitle: '',
    storeName: sName,
    generatedDate: be.entryDate,
    metaPairs: [
      { label: isEn ? 'Supplier name' : isEs ? 'Nombre del proveedor' : 'Nom du fournisseur', value: be.supplierName || '—' },
      { label: isEn ? 'Quote number' : isEs ? 'Presupuesto número' : 'Devis numéro', value: be.devisNumber || '—' },
      { label: isEn ? 'Purchase Order No.' : isEs ? 'N.º de orden de compra' : 'N° de bon de commande', value: be.bcNumber || '—' },
      { label: isEn ? 'Entry Slip No.' : isEs ? 'N.º de vale de ENTRADA' : "N° de bon d'ENTRÉE", value: be.beNumber },
      { label: isEn ? 'Warehouses' : isEs ? 'Almacenes' : 'Entrepôts', value: be.warehouseName || '—' },
      ...buildAuditMetaPairs(be, lang),
    ],
    kpis: [],
    tables: [
      {
        columns: [
          { label: isEs ? 'Código' : 'Code', widthWeight: 1.1 },
          { label: isEn ? 'Description' : isEs ? 'Descripción' : 'Désignation', widthWeight: 2.5 },
          { label: isEn ? 'Warehouse' : isEs ? 'Almacén' : 'Entrepôt', widthWeight: 1.5 },
          { label: isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité', align: 'right', widthWeight: 0.9 },
          { label: isEn ? 'Unit Cost' : isEs ? 'Costo unitario' : 'Coût unitaire', align: 'right', widthWeight: 1.3 },
        ],
        rows: [
          [
            be.productCode || '—',
            be.productName || '—',
            be.warehouseName || '—',
            formatNumber(be.quantity, lang),
            formatCurrency(be.unitCost, currency, lang),
          ],
        ],
      },
    ],
    companyFooterLines: buildCompanyFooterLines(settings, sName, lang),
    footerNote: isEn ? `ENTRY SLIP ${be.beNumber}` : isEs ? `VALE DE ENTRADA ${be.beNumber}` : `BON D'ENTRÉE ${be.beNumber}`,
  };
  return executeReportOutput({
    mode: 'print',
    spec,
    filename: `${be.beNumber}.pdf`,
    lang,
  });
}

// 3. BON DE SORTIE (BS)
export async function printExitSlipDocument(
  bs: ExitSlip,
  settings: Partial<ShopSettings> | undefined,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const items = bs.items || [];
  const totalQty = items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const clientWarehouseDisplay =
    (bs.clientLabel || bs.targetWarehouseName || '')
      .replace(/^CLIENT\s*:\s*Entrepôts?\s*:?\s*/i, '')
      .trim() ||
    bs.targetWarehouseName ||
    '—';
  const spec: PrintableReportSpec = {
    title: isEn ? `EXIT SLIP ${bs.bsNumber}` : isEs ? `VALE DE SALIDA ${bs.bsNumber}` : `BON DE SORTIE ${bs.bsNumber}`,
    subtitle: '',
    storeName: sName,
    generatedDate: bs.exitDate,
    metaPairs: [
      { label: isEn ? 'Purchase Order No.' : isEs ? 'N.º de orden de compra' : 'N° de bon de commande', value: bs.bcNumber || '—' },
      { label: isEn ? 'Source warehouse' : isEs ? 'Almacén de origen' : 'Entrepôt source', value: bs.sourceWarehouseName || '—' },
      { label: isEn ? 'DESTINATION: Warehouses' : isEs ? 'DESTINO: Almacenes' : 'CLIENT : Entrepôts', value: clientWarehouseDisplay },
      ...buildAuditMetaPairs(bs, lang),
    ],
    kpis: [],
    tables: [
      {
        columns: [
          { label: isEs ? 'Código' : 'Code', widthWeight: 1.2 },
          { label: isEn ? 'Description' : isEs ? 'Descripción' : 'Désignation', widthWeight: 2.6 },
          { label: isEn ? 'Unit' : isEs ? 'Unidad' : 'Unité', align: 'center', widthWeight: 0.8 },
          { label: isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité', align: 'right', widthWeight: 1.0 },
        ],
        rows: items.map((item) => [
          item.productCode || '—',
          item.productName,
          item.unit || 'U',
          formatNumber(item.quantity, lang),
        ]),
        totalsRow: [
          'TOTAL',
          isEn ? `${items.length} item(s)` : isEs ? `${items.length} artículo(s)` : `${items.length} article(s)`,
          '',
          formatNumber(totalQty, lang),
        ],
      },
    ],
    companyFooterLines: buildCompanyFooterLines(settings, sName, lang),
    footerNote: isEn ? `EXIT SLIP ${bs.bsNumber}` : isEs ? `VALE DE SALIDA ${bs.bsNumber}` : `BON DE SORTIE ${bs.bsNumber}`,
  };
  return executeReportOutput({
    mode: 'print',
    spec,
    filename: `${bs.bsNumber}.pdf`,
    lang,
  });
}

// 4. BON DE CAISSE (BCSS)
export async function printCashVoucherDocument(
  bcss: CashVoucher,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const items =
    bcss.items && bcss.items.length > 0
      ? bcss.items
      : [
          {
            quantity: 1,
            designation: bcss.notes || expenseCategoryLabel(bcss.category, lang),
            amount: bcss.totalAmount,
            total: bcss.totalAmount,
          },
        ];

  const spec: PrintableReportSpec = {
    title: isEn ? `CASH VOUCHER ${bcss.bcssNumber}` : isEs ? `VALE DE CAJA ${bcss.bcssNumber}` : `BON DE CAISSE ${bcss.bcssNumber}`,
    subtitle: bcss.voucherDate,
    storeName: sName,
    generatedDate: '',
    metaPairs: [
      { label: isEn ? 'Cash voucher No.' : isEs ? 'N.º de vale de caja' : 'N° de bon de caisse', value: bcss.bcssNumber },
      {
        label: isEn ? 'Operation' : isEs ? 'Operación' : 'Opération',
        value:
          bcss.direction === 'in'
            ? isEn
              ? 'Cash receipt'
              : isEs
              ? 'Ingreso en caja'
              : 'Recette caisse'
            : isEn
            ? 'Cash disbursement'
            : isEs
            ? 'Salida de caja'
            : 'Sortie de caisse',
      },
      { label: isEn ? 'Category' : isEs ? 'Categoría' : 'Catégorie', value: expenseCategoryLabel(bcss.category, lang) },
      ...(bcss.notes ? [{ label: isEn ? 'Reason / Counterparty' : isEs ? 'Motivo / Contrapartida' : 'Motif / Contrepartie', value: bcss.notes }] : []),
      ...buildAuditMetaPairs(bcss, lang),
    ],
    kpis: [{ label: 'TOTAL', value: formatCurrency(bcss.totalAmount, currency, lang) }],
    tables: [
      {
        columns: [
          { label: isEn ? 'QTY' : isEs ? 'CANT.' : 'QNT', align: 'right', widthWeight: 0.8 },
          { label: isEn ? 'DESCRIPTION' : isEs ? 'DESCRIPCIÓN' : 'DESIGNATION', widthWeight: 2.8 },
          { label: isEn ? 'AMOUNT' : isEs ? 'IMPORTE' : 'MONTANT', align: 'right', widthWeight: 1.2 },
          { label: 'TOTAL', align: 'right', widthWeight: 1.3 },
        ],
        rows: items.map((line) => [
          formatNumber(line.quantity, lang),
          line.designation,
          formatCurrency(line.amount, currency, lang),
          formatCurrency(line.total, currency, lang),
        ]),
        totalsRow: [
          formatNumber(items.reduce((s, l) => s + (Number(l.quantity) || 0), 0), lang),
          'TOTAL',
          '',
          formatCurrency(bcss.totalAmount, currency, lang),
        ],
      },
    ],
    companyFooterLines: buildCompanyFooterLines(settings, sName, lang),
    footerNote: isEn ? `CASH VOUCHER ${bcss.bcssNumber}` : isEs ? `VALE DE CAJA ${bcss.bcssNumber}` : `BON DE CAISSE ${bcss.bcssNumber}`,
  };
  return executeReportOutput({
    mode: 'print',
    spec,
    filename: `${bcss.bcssNumber}.pdf`,
    lang,
  });
}

// 5. LE BILAN JOURNALIER DE LA CAISSE (2 parties : Les dépenses à gauche | LES Ventes + Mode de paiement à droite)
export interface DailyCashBalanceReportData {
  dateLabel: string;
  expensesRows: Array<{ qnt: number; designation: string; total: number }>;
  expensesTotal: number;
  salesRows: Array<{ qnt: number; designation: string; total: number }>;
  salesTotal: number;
  paymentRows: Array<{ qnt: number; designation: string; total: number }>;
  paymentTotal: number;
}

export async function printDailyCashBalanceDocument(
  data: DailyCashBalanceReportData,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const footerLines = buildCompanyFooterLines(settings, sName, lang);
  const docHeading = isEn
    ? 'Daily Cash Register Balance'
    : isEs
    ? 'Balance diario de caja'
    : 'le bilan journalier de la caisse';
  const title = `${docHeading} — ${data.dateLabel}`;
  const qtyLabel = isEn ? 'QTY' : isEs ? 'CANT.' : 'QNT';
  const descLabel = isEn ? 'DESCRIPTION' : isEs ? 'DESCRIPCIÓN' : 'DESIGNATION';
  const expensesHeading = isEn ? 'Expenses' : isEs ? 'Gastos' : 'Les dépenses';
  const salesHeading = isEn ? 'Sales' : isEs ? 'VENTAS' : 'LES Ventes';
  const paymentHeading = isEn ? 'Payment Method' : isEs ? 'Método de pago' : 'Mode de paiement';
  const netBalanceLabel = isEn ? 'Net balance' : isEs ? 'Saldo neto' : 'Solde net';

  const mapRows = (rows: Array<{ qnt: number; designation: string; total: number }>) =>
    rows.length > 0
      ? rows
          .map(
            (r) => `
          <tr>
            <td style="text-align:right">${escapeHtml(formatNumber(r.qnt, lang))}</td>
            <td>${escapeHtml(r.designation)}</td>
            <td style="text-align:right">${escapeHtml(formatCurrency(r.total, currency, lang))}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="3" style="text-align:center;color:#6B8A79">—</td></tr>`;

  const bodyHtml = `
    <div class="header">
      <div>
        <div class="store">${escapeHtml(sName)}</div>
        <h1 class="doc-title">${escapeHtml(docHeading)}</h1>
        <div class="doc-sub">${isEn ? 'Date:' : isEs ? 'Fecha:' : 'Date :'} ${escapeHtml(data.dateLabel)}</div>
      </div>
    </div>
    <div class="two-cols">
      <div>
        <h2 class="panel-title">${escapeHtml(expensesHeading)}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:right;width:54px">${qtyLabel}</th>
              <th>${descLabel}</th>
              <th style="text-align:right;width:110px">TOTAL</th>
            </tr>
          </thead>
          <tbody>${mapRows(data.expensesRows)}</tbody>
          <tfoot>
            <tr>
              <td style="text-align:right">${escapeHtml(formatNumber(data.expensesRows.reduce((s, r) => s + r.qnt, 0), lang))}</td>
              <td>TOTAL</td>
              <td style="text-align:right">${escapeHtml(formatCurrency(data.expensesTotal, currency, lang))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div>
        <h2 class="panel-title">${escapeHtml(salesHeading)}</h2>
        <table>
          <thead>
            <tr>
              <th style="text-align:right;width:54px">${qtyLabel}</th>
              <th>${descLabel}</th>
              <th style="text-align:right;width:110px">TOTAL</th>
            </tr>
          </thead>
          <tbody>${mapRows(data.salesRows)}</tbody>
          <tfoot>
            <tr>
              <td style="text-align:right">${escapeHtml(formatNumber(data.salesRows.reduce((s, r) => s + r.qnt, 0), lang))}</td>
              <td>TOTAL</td>
              <td style="text-align:right">${escapeHtml(formatCurrency(data.salesTotal, currency, lang))}</td>
            </tr>
          </tfoot>
        </table>
        <div class="sub-title">${escapeHtml(paymentHeading)}</div>
        <table>
          <thead>
            <tr>
              <th style="text-align:right;width:54px">${qtyLabel}</th>
              <th>${descLabel}</th>
              <th style="text-align:right;width:110px">TOTAL</th>
            </tr>
          </thead>
          <tbody>${mapRows(data.paymentRows)}</tbody>
          <tfoot>
            <tr>
              <td style="text-align:right">${escapeHtml(formatNumber(data.paymentRows.reduce((s, r) => s + r.qnt, 0), lang))}</td>
              <td>TOTAL</td>
              <td style="text-align:right">${escapeHtml(formatCurrency(data.paymentTotal, currency, lang))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
    ${renderCompanyFooterHtml(footerLines)}
  `;

  const html = renderCustomHtmlShell({ title, lang, bodyHtml });
  const printed = await tryPrintHtmlDocument(html);
  if (printed) return 'printed';

  const spec: PrintableReportSpec = {
    title: docHeading,
    subtitle: data.dateLabel,
    storeName: sName,
    generatedDate: data.dateLabel,
    kpis: [
      { label: salesHeading, value: formatCurrency(data.salesTotal, currency, lang) },
      { label: expensesHeading, value: formatCurrency(data.expensesTotal, currency, lang) },
      { label: netBalanceLabel, value: formatCurrency(data.salesTotal - data.expensesTotal, currency, lang) },
    ],
    tables: [
      {
        heading: salesHeading,
        columns: [
          { label: qtyLabel, align: 'right', widthWeight: 0.7 },
          { label: descLabel, widthWeight: 2.3 },
          { label: 'TOTAL', align: 'right', widthWeight: 1.2 },
        ],
        rows: data.salesRows.map((r) => [
          formatNumber(r.qnt, lang),
          r.designation,
          formatCurrency(r.total, currency, lang),
        ]),
        totalsRow: [
          formatNumber(data.salesRows.reduce((s, r) => s + r.qnt, 0), lang),
          'TOTAL',
          formatCurrency(data.salesTotal, currency, lang),
        ],
      },
      {
        heading: paymentHeading,
        columns: [
          { label: qtyLabel, align: 'right', widthWeight: 0.7 },
          { label: descLabel, widthWeight: 2.3 },
          { label: 'TOTAL', align: 'right', widthWeight: 1.2 },
        ],
        rows: data.paymentRows.map((r) => [
          formatNumber(r.qnt, lang),
          r.designation,
          formatCurrency(r.total, currency, lang),
        ]),
        totalsRow: [
          formatNumber(data.paymentRows.reduce((s, r) => s + r.qnt, 0), lang),
          'TOTAL',
          formatCurrency(data.paymentTotal, currency, lang),
        ],
      },
      {
        heading: expensesHeading,
        columns: [
          { label: qtyLabel, align: 'right', widthWeight: 0.7 },
          { label: descLabel, widthWeight: 2.3 },
          { label: 'TOTAL', align: 'right', widthWeight: 1.2 },
        ],
        rows: data.expensesRows.map((r) => [
          formatNumber(r.qnt, lang),
          r.designation,
          formatCurrency(r.total, currency, lang),
        ]),
        totalsRow: [
          formatNumber(data.expensesRows.reduce((s, r) => s + r.qnt, 0), lang),
          'TOTAL',
          formatCurrency(data.expensesTotal, currency, lang),
        ],
      },
    ],
    companyFooterLines: footerLines,
    footerNote: title,
  };
  const blob = await renderSpecToPdfBlob(spec, lang);
  await saveOrShareBlob(blob, `bilan-caisse-${data.dateLabel.replace(/[^0-9a-zA-Z_-]+/g, '_')}.pdf`, title);
  return 'pdf_fallback';
}

// 6. BON DE CRÉDIT (BCRT)
export async function printCreditSlipDocument(
  slip: CreditSlip,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const net = Math.max(0, (Number(slip.totalAmount) || 0) - (Number(slip.returnedAmount) || 0));
  const spec: PrintableReportSpec = {
    title: isEn ? `CREDIT SLIP ${slip.bcrtNumber}` : isEs ? `VALE DE CRÉDITO ${slip.bcrtNumber}` : `BON DE CRÉDIT ${slip.bcrtNumber}`,
    subtitle: slip.slipDate,
    storeName: sName,
    generatedDate: slip.slipDate,
    metaPairs: [
      { label: isEs ? 'Fecha' : 'Date', value: slip.slipDate },
      { label: isEn ? 'Credit slip No.' : isEs ? 'N.º de vale de CRÉDITO' : 'N° de bon CREDIT', value: slip.bcrtNumber },
      { label: isEn ? 'Customer order No.' : isEs ? 'N.º de pedido (cliente)' : 'N° de bon COMMANDE (client)', value: slip.clientOrderNumber || '—' },
      { label: isEn ? 'Customer' : isEs ? 'Cliente' : 'Client', value: slip.customerName },
      ...(slip.customerAddress ? [{ label: isEn ? 'Address' : isEs ? 'Dirección' : 'Adresse', value: slip.customerAddress }] : []),
      ...(slip.customerPhone ? [{ label: isEn ? 'Phone' : isEs ? 'Teléfono' : 'Téléphone', value: slip.customerPhone }] : []),
      ...buildAuditMetaPairs(slip, lang),
    ],
    kpis: [
      { label: 'Total BCRT', value: formatCurrency(slip.totalAmount, currency, lang) },
      ...(slip.returnedAmount > 0
        ? [
            { label: isEn ? 'Credit return' : isEs ? 'Devolución crédito' : 'Retour crédit', value: formatCurrency(-slip.returnedAmount, currency, lang) },
            { label: isEn ? 'Net to invoice' : isEs ? 'Neto a facturar' : 'Net à facturer', value: formatCurrency(net, currency, lang) },
          ]
        : []),
    ],
    tables: [
      {
        columns: [
          { label: isEn ? 'Description' : isEs ? 'Descripción' : 'Désignation', widthWeight: 2.5 },
          { label: isEn ? 'Unit' : isEs ? 'Unidad' : 'Unité', align: 'center', widthWeight: 0.7 },
          { label: isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité', align: 'right', widthWeight: 0.8 },
          { label: isEn ? 'Unit Price' : isEs ? 'Precio unitario' : 'Prix unitaire', align: 'right', widthWeight: 1.2 },
          { label: isEn ? 'Total Price' : isEs ? 'Precio total' : 'Prix total', align: 'right', widthWeight: 1.3 },
        ],
        rows: (slip.items || []).map((item) => [
          item.productCode ? `${item.productCode} · ${item.productName}` : item.productName,
          item.unit || 'U',
          formatNumber(item.quantity, lang),
          formatCurrency(item.unitPrice, currency, lang),
          formatCurrency(item.totalPrice, currency, lang),
        ]),
        totalsRow: [
          'TOTAL',
          '',
          formatNumber((slip.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0), lang),
          '',
          formatCurrency(slip.totalAmount, currency, lang),
        ],
      },
    ],
    companyFooterLines: buildCompanyFooterLines(settings, sName, lang),
    footerNote: isEn ? `CREDIT SLIP ${slip.bcrtNumber}` : isEs ? `VALE DE CRÉDITO ${slip.bcrtNumber}` : `BON DE CRÉDIT ${slip.bcrtNumber}`,
  };
  return executeReportOutput({
    mode: 'print',
    spec,
    filename: `${slip.bcrtNumber}.pdf`,
    lang,
  });
}

// 7. DEVIS (D) - identique à Facture, "Facture" remplacé par "Devis", sans entrepôt, 0 impact stock/caisse
export async function printSalesQuoteDocument(
  quote: SalesQuote,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const tvaAmount = Math.round(quote.totalPrice * 0.2 * 100) / 100;
  const htAmount = Math.round((quote.totalPrice - tvaAmount) * 100) / 100;
  const totalQty = (quote.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0);

  const spec: PrintableReportSpec = {
    title: isEn ? `QUOTE ${quote.quoteNumber}` : isEs ? `PRESUPUESTO ${quote.quoteNumber}` : `DEVIS ${quote.quoteNumber}`,
    subtitle: quote.quoteDate,
    storeName: sName,
    generatedDate: '',
    metaPairs: [
      {
        label: isEn ? 'Customer' : isEs ? 'Cliente' : 'Client',
        value: quote.customerName
          ? `${quote.customerName}${quote.customerPhone ? ` (${quote.customerPhone})` : ''}`
          : isEn
          ? 'Walk-in customer'
          : isEs
          ? 'Cliente de paso'
          : 'Client de passage',
      },
      ...(quote.customerAddress ? [{ label: isEn ? 'Address' : isEs ? 'Dirección' : 'Adresse', value: quote.customerAddress }] : []),
      ...(quote.notes ? [{ label: isEs ? 'Notas' : 'Notes', value: quote.notes }] : []),
      ...buildAuditMetaPairs(quote, lang),
    ],
    kpis: [
      { label: isEn ? 'Items' : isEs ? 'Artículos' : 'Articles', value: formatNumber((quote.items || []).length, lang) },
      { label: isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité', value: formatNumber(totalQty, lang) },
    ],
    tables: [
      {
        columns: [
          { label: isEs ? 'Código' : 'Code', widthWeight: 1.0 },
          { label: isEn ? 'Item' : isEs ? 'Artículo' : 'Article', widthWeight: 2.3 },
          { label: isEn ? 'Qty' : isEs ? 'Cant.' : 'Qté', align: 'right', widthWeight: 0.7 },
          { label: isEn ? 'Unit Price' : 'P.U.', align: 'right', widthWeight: 1.2 },
          { label: isEn ? 'Disc. %' : isEs ? 'Dto. %' : 'R %', align: 'right', widthWeight: 0.7 },
          { label: 'Total', align: 'right', widthWeight: 1.3 },
        ],
        rows: (quote.items || []).map((item) => [
          item.productCode || '—',
          item.productName,
          formatNumber(item.quantity, lang),
          formatCurrency(item.unitPrice, currency, lang),
          `${formatNumber(item.discountPercent || 0, lang)}%`,
          formatCurrency(item.totalPrice, currency, lang),
        ]),
        totalsRow: [
          'TOTAL',
          isEn
            ? `${(quote.items || []).length} item(s)`
            : isEs
            ? `${(quote.items || []).length} artículo(s)`
            : `${(quote.items || []).length} article(s)`,
          formatNumber(totalQty, lang),
          '',
          '',
          formatCurrency(quote.totalPrice, currency, lang),
        ],
      },
    ],
    paymentSummaryLines: [
      `${isEn ? 'TOTAL VAT 20%' : isEs ? 'TOTAL IVA 20 %' : 'TOTAL T.V.A. 20 %'} = ${formatCurrency(tvaAmount, currency, lang)}`,
      `${isEn ? 'TOTAL EXCL. VAT' : isEs ? 'TOTAL BASE IMPONIBLE' : 'TOTAL H.T.'} = ${formatCurrency(htAmount, currency, lang)}`,
      `${isEn ? 'GRAND TOTAL' : isEs ? 'TOTAL GENERAL' : 'TOTAL GÉNÉRAL'} = ${formatCurrency(quote.totalPrice, currency, lang)}`,
    ],
    companyFooterLines: buildCompanyFooterLines(settings, sName, lang),
    footerNote: isEn
      ? `QUOTE ${quote.quoteNumber} — Informational document with no stock or cash impact`
      : isEs
      ? `PRESUPUESTO ${quote.quoteNumber} — Documento informativo sin impacto en stock ni caja`
      : `DEVIS ${quote.quoteNumber} — Document informatif sans impact stock ni caisse`,
  };
  return executeReportOutput({
    mode: 'print',
    spec,
    filename: `${quote.quoteNumber}.pdf`,
    lang,
  });
}

// 8. RETOUR (BR) / RETOUR CREDIT (BRC) / AVOIR (BAV)
export async function printReturnSlipDocument(
  ret: ReturnSlip,
  settings: Partial<ShopSettings> | undefined,
  currency: string,
  lang: Language,
  warehouseName?: string
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const titleLabel =
    ret.returnType === 'retour'
      ? isEn
        ? 'RETURN'
        : isEs
        ? 'DEVOLUCIÓN'
        : 'RETOUR'
      : ret.returnType === 'retour_credit'
      ? isEn
        ? 'CREDIT RETURN'
        : isEs
        ? 'DEVOLUCIÓN CRÉDITO'
        : 'RETOUR CREDIT'
      : isEn
      ? 'CREDIT NOTE'
      : isEs
      ? 'ABONO'
      : 'AVOIR';
  const numLabel =
    ret.returnType === 'retour'
      ? isEn
        ? 'Return No.'
        : isEs
        ? 'N.º devolución'
        : 'N° retour'
      : ret.returnType === 'retour_credit'
      ? isEn
        ? 'Credit return No.'
        : isEs
        ? 'N.º devolución crédito'
        : 'N° retour crédit'
      : isEn
      ? 'Credit note No.'
      : isEs
      ? 'N.º ABONO'
      : 'N° AVOIR';
  const srcLabel =
    ret.returnType === 'retour'
      ? isEn
        ? 'Delivery Note No.'
        : isEs
        ? 'N.º Albarán'
        : 'N° BL'
      : ret.returnType === 'retour_credit'
      ? isEn
        ? 'Credit Slip No.'
        : isEs
        ? 'N.º BCRT'
        : 'N° BCRT'
      : isEn
      ? 'Invoice No.'
      : isEs
      ? 'N.º FAC'
      : 'N° FAC';

  const isAvoir = ret.returnType === 'avoir';
  const tvaAmount = Math.round(ret.totalAmount * 0.2 * 100) / 100;
  const htAmount = Math.round((ret.totalAmount - tvaAmount) * 100) / 100;
  const totalQty = (ret.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0);

  const spec: PrintableReportSpec = {
    title: `${titleLabel} — ${ret.returnNumber}`,
    subtitle: ret.returnDate,
    storeName: sName,
    generatedDate: ret.returnDate,
    metaPairs: [
      { label: isEs ? 'Fecha' : 'Date', value: ret.returnDate },
      { label: numLabel, value: ret.returnNumber },
      { label: srcLabel, value: ret.sourceDocumentNumber || '—' },
      {
        label: isEn ? 'Customer' : isEs ? 'Cliente' : 'Client',
        value: ret.customerName
          ? `${ret.customerName}${ret.customerPhone ? ` (${ret.customerPhone})` : ''}`
          : isEn
          ? 'Walk-in customer'
          : isEs
          ? 'Cliente de paso'
          : 'Client de passage',
      },
      ...(ret.customerAddress ? [{ label: isEn ? 'Address' : isEs ? 'Dirección' : 'Adresse', value: ret.customerAddress }] : []),
      ...(!isAvoir && warehouseName ? [{ label: isEn ? 'Warehouse' : isEs ? 'Almacén' : 'Entrepôt', value: warehouseName }] : []),
      ...(ret.notes ? [{ label: isEs ? 'Notas' : 'Notes', value: ret.notes }] : []),
      ...buildAuditMetaPairs(ret, lang),
    ],
    kpis: [
      { label: isEn ? 'Items' : isEs ? 'Artículos' : 'Articles', value: formatNumber((ret.items || []).length, lang) },
      { label: isEn ? 'Quantity' : isEs ? 'Cantidad' : 'Quantité', value: formatNumber(totalQty, lang) },
    ],
    tables: [
      {
        columns: [
          { label: isEs ? 'Código' : 'Code', widthWeight: 1.0 },
          { label: isEn ? 'Item' : isEs ? 'Artículo' : 'Article', widthWeight: 2.3 },
          { label: isEn ? 'Qty' : isEs ? 'Cant.' : 'Qté', align: 'right', widthWeight: 0.7 },
          { label: isEn ? 'Unit Price' : 'P.U.', align: 'right', widthWeight: 1.2 },
          { label: 'Total', align: 'right', widthWeight: 1.3 },
        ],
        rows: (ret.items || []).map((item) => [
          item.productCode || '—',
          item.productName,
          formatNumber(item.quantity, lang),
          formatCurrency(item.unitPrice, currency, lang),
          formatCurrency(item.totalPrice, currency, lang),
        ]),
        totalsRow: [
          'TOTAL',
          isEn
            ? `${(ret.items || []).length} item(s)`
            : isEs
            ? `${(ret.items || []).length} artículo(s)`
            : `${(ret.items || []).length} article(s)`,
          formatNumber(totalQty, lang),
          '',
          formatCurrency(ret.totalAmount, currency, lang),
        ],
      },
    ],
    paymentSummaryLines: isAvoir
      ? [
          `${isEn ? 'TOTAL VAT 20%' : isEs ? 'TOTAL IVA 20 %' : 'TOTAL T.V.A. 20 %'} = ${formatCurrency(tvaAmount, currency, lang)}`,
          `${isEn ? 'TOTAL EXCL. VAT' : isEs ? 'TOTAL BASE IMPONIBLE' : 'TOTAL H.T.'} = ${formatCurrency(htAmount, currency, lang)}`,
          `${isEn ? 'GRAND TOTAL' : isEs ? 'TOTAL GENERAL' : 'TOTAL GÉNÉRAL'} = ${formatCurrency(ret.totalAmount, currency, lang)}`,
        ]
      : [`TOTAL ${titleLabel} = ${formatCurrency(ret.totalAmount, currency, lang)}`],
    companyFooterLines: buildCompanyFooterLines(settings, sName, lang),
    footerNote: `${titleLabel} ${ret.returnNumber}`,
  };
  return executeReportOutput({
    mode: 'print',
    spec,
    filename: `${ret.returnNumber}.pdf`,
    lang,
  });
}

// 9. BORDEREAU D'EXPÉDITION (Points 3, 8, 9, 10, 11)
export async function printShippingDocument(
  slip: ShippingSlip,
  settings: Partial<ShopSettings> | undefined,
  products: Product[],
  lang: Language,
  downloadPdf = false
): Promise<'printed' | 'pdf_exported' | 'pdf_fallback'> {
  const isAr = lang === 'ar';
  const isEn = lang === 'en';
  const isEs = lang === 'es';
  const sName = storeTitle(settings, lang);
  const footerLines = buildCompanyFooterLines(settings, sName, lang);
  const carrierLabel = shippingMethodLabel(slip.shippingMethod, lang);
  const statusText = shippingStatusLabel(slip.status, lang);

  const linkedProduct =
    (slip.productId ? products.find((p) => p.id === slip.productId) : undefined) ||
    (slip.productCode ? products.find((p) => p.code === slip.productCode) : undefined);

  let qrDataUrl = '';
  let qrTokenLabel = '';
  if (slip.includeQrCode) {
    const qrPayload =
      (slip.qrTargetUrl || '').trim() ||
      (linkedProduct
        ? buildProductQrUrl(linkedProduct, {
            storeName: sName,
            whatsappPhone: settings?.whatsappPhone,
            publicAppUrl: settings?.publicAppUrl,
          })
        : slip.productCode
        ? `GA-QR-${slip.productCode}`
        : `EXP-${slip.shippingNumber}`);
    qrTokenLabel = linkedProduct?.qrToken || (slip.productCode ? `GA-QR-${slip.productCode}` : slip.shippingNumber);
    if (qrPayload) {
      try {
        qrDataUrl = await generateQrDataUrl(qrPayload, 280);
      } catch {
        qrDataUrl = '';
      }
    }
  }

  const title = isAr
    ? `وثيقة الشحن ${slip.shippingNumber}`
    : isEn
    ? `SHIPPING SLIP ${slip.shippingNumber}`
    : isEs
    ? `ALBARÁN DE ENVÍO ${slip.shippingNumber}`
    : `BORDEREAU D'EXPÉDITION ${slip.shippingNumber}`;

  const bodyHtml = `
    <div style="border:2px solid #115E3B;border-radius:10px;overflow:hidden;">
      <div style="background:#115E3B;color:#fff;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;gap:12px;">
        <div>
          <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#A7F3D0;">${escapeHtml(sName)}</div>
          <h1 style="margin:2px 0 0;font-size:20px;font-weight:800;color:#fff;">${escapeHtml(
            isAr
              ? 'وثيقة شحن وتتبع البضاعة'
              : isEn
              ? 'SHIPPING SLIP'
              : isEs
              ? 'ALBARÁN DE ENVÍO'
              : "BORDEREAU D'EXPÉDITION"
          )}</h1>
          <div style="font-size:12px;color:#D1FAE5;margin-top:2px;">${escapeHtml(slip.shippingNumber)}</div>
        </div>
        <div style="text-align:${isAr ? 'left' : 'right'};">
          <div style="display:inline-block;padding:4px 10px;border-radius:6px;background:#ECF7F1;color:#115E3B;font-weight:800;font-size:11px;margin-bottom:5px;">
            ${escapeHtml(statusText)}
          </div>
          <div style="font-size:11px;color:#fff;font-weight:600;">
            ${escapeHtml(isAr ? 'التاريخ' : isEs ? 'Fecha' : 'Date')} : ${escapeHtml(slip.shipDate || '—')}
          </div>
        </div>
      </div>

      <div style="padding:14px 16px;">
        <div class="two-cols" style="margin-bottom:12px;">
          <div style="border:1px solid #DCE7E0;background:#F7FAF8;border-radius:8px;padding:10px 12px;">
            <div class="panel-title" style="margin-bottom:8px;">${escapeHtml(
              isAr ? 'الناقل والتتبع' : isEn ? 'CARRIER & TRACKING' : isEs ? 'TRANSPORTISTA Y SEGUIMIENTO' : 'TRANSPORTEUR & SUIVI'
            )}</div>
            <div style="margin-bottom:5px;"><span class="meta-label">${escapeHtml(
              isAr ? 'وسيلة الشحن' : isEn ? 'Shipping method' : isEs ? 'Modo de envío' : "Mode d'expédition"
            )} :</span> <span class="meta-val" style="font-weight:800;color:#115E3B;">${escapeHtml(
    carrierLabel
  )}</span></div>
            ${
              slip.carrierDetails
                ? `<div style="margin-bottom:5px;"><span class="meta-label">${escapeHtml(
                    isAr ? 'شركة النقل' : isEn ? 'Carrier' : isEs ? 'Transportista' : 'Transporteur'
                  )} :</span> <span class="meta-val">${escapeHtml(slip.carrierDetails)}</span></div>`
                : ''
            }
            <div style="margin-top:8px;padding:7px 10px;background:#FFFFFF;border:1.5px dashed #115E3B;border-radius:6px;">
              <div style="font-size:9.5px;font-weight:700;color:#335947;text-transform:uppercase;">${escapeHtml(
                isAr ? 'رقم التتبع' : isEn ? 'Tracking number' : isEs ? 'Número de seguimiento' : 'Numéro de suivi'
              )}</div>
              <div style="font-size:15px;font-weight:800;font-family:monospace;color:#0B1F16;margin-top:1px;">${escapeHtml(
                slip.trackingNumber || '—'
              )}</div>
            </div>
            ${
              slip.blNumber
                ? `<div style="margin-top:7px;"><span class="meta-label">${escapeHtml(
                    isAr ? 'بيان التسليم / الفاتورة' : isEn ? 'Linked DN / Invoice' : isEs ? 'Albarán / Factura vinculado(a)' : 'BL / Facture lié(e)'
                  )} :</span> <span class="meta-val" style="font-weight:700;">${escapeHtml(
                    slip.blNumber
                  )}</span></div>`
                : ''
            }
          </div>

          <div style="border:1px solid #DCE7E0;background:#F7FAF8;border-radius:8px;padding:10px 12px;">
            <div class="panel-title" style="margin-bottom:8px;">${escapeHtml(
              isAr ? 'المستلم' : isEn ? 'RECIPIENT' : isEs ? 'DESTINATARIO' : 'DESTINATAIRE'
            )}</div>
            <div style="margin-bottom:5px;"><span class="meta-label">${escapeHtml(
              isAr ? 'الاسم الكامل' : isEn ? 'Name' : isEs ? 'Nombre' : 'Nom'
            )} :</span> <span class="meta-val" style="font-weight:800;font-size:12px;">${escapeHtml(
    slip.recipientName || '—'
  )}</span></div>
            <div style="margin-bottom:5px;"><span class="meta-label">${escapeHtml(
              isAr ? 'الهاتف' : isEn ? 'Phone' : isEs ? 'Teléfono' : 'Téléphone'
            )} :</span> <span class="meta-val" style="font-weight:700;">${escapeHtml(
    slip.recipientPhone || '—'
  )}</span></div>
            <div><span class="meta-label">${escapeHtml(
              isAr ? 'العنوان' : isEn ? 'Address' : isEs ? 'Dirección' : 'Adresse'
            )} :</span> <span class="meta-val">${escapeHtml(slip.recipientAddress || '—')}</span></div>
          </div>
        </div>

        <div style="border:1px solid #DCE7E0;border-radius:8px;padding:11px 12px;display:flex;justify-content:space-between;align-items:center;gap:14px;background:#FFFFFF;">
          <div style="flex:1;min-width:0;">
            <div class="panel-title" style="margin-bottom:7px;">${escapeHtml(
              isAr ? 'تفاصيل البضاعة / الطرد' : isEn ? 'SHIPMENT CONTENTS' : isEs ? 'CONTENIDO DEL ENVÍO' : 'CONTENU DE L’EXPÉDITION'
            )}</div>
            <table>
              <thead>
                <tr>
                  <th>${escapeHtml(isAr ? 'الرمز' : isEs ? 'Código' : 'Code')}</th>
                  <th>${escapeHtml(isAr ? 'المنتج / الوصف' : isEn ? 'Item / Parcel' : isEs ? 'Descripción / Bulto' : 'Désignation / Colis')}</th>
                  <th>${escapeHtml(isAr ? 'مرتبط بـ' : isEn ? 'Ref. Document' : isEs ? 'Ref. Documento' : 'Réf. Document')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="font-family:monospace;font-weight:700;">${escapeHtml(
                    slip.productCode || linkedProduct?.code || '—'
                  )}</td>
                  <td style="font-weight:700;">${escapeHtml(
                    slip.productName ||
                      linkedProduct?.name ||
                      (isAr ? 'طرد بضاعة' : isEn ? 'Merchandise parcel' : isEs ? 'Bulto mercancía' : 'Colis marchandise')
                  )}</td>
                  <td>${escapeHtml(slip.blNumber || slip.shippingNumber)}</td>
                </tr>
              </tbody>
            </table>
            ${
              slip.notes
                ? `<div style="padding:7px 9px;background:#F7FAF8;border:1px solid #DCE7E0;border-radius:6px;margin-top:6px;">
                    <span class="meta-label">${escapeHtml(isAr ? 'ملاحظات' : isEn ? 'Notes' : isEs ? 'Notas' : 'Remarques')} :</span>
                    <span class="meta-val">${escapeHtml(slip.notes)}</span>
                  </div>`
                : ''
            }
          </div>
          ${
            qrDataUrl
              ? `<div style="flex-shrink:0;text-align:center;border:1.5px solid #115E3B;border-radius:8px;padding:8px 10px;background:#FFFFFF;">
                  <img src="${qrDataUrl}" alt="QR" style="width:118px;height:118px;display:block;margin:0 auto;" />
                  <div style="font-family:monospace;font-size:9px;font-weight:800;color:#115E3B;margin-top:4px;">${escapeHtml(
                    qrTokenLabel
                  )}</div>
                  <div style="font-size:8.5px;color:#335947;">${escapeHtml(
                    isAr ? 'رمز المنتج الأصلي' : isEn ? 'Product QR Code' : isEs ? 'Código QR Producto' : 'Code QR Produit'
                  )}</div>
                </div>`
              : ''
          }
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:18px;">
          <div class="signature-card" style="width:100%;min-height:68px;">
            ${escapeHtml(isAr ? 'توقيع وختم المرسل' : isEn ? 'Sender Signature & Stamp' : isEs ? 'Firma y Sello Remitente' : 'Signature & Cachet Expéditeur')}
          </div>
          <div class="signature-card" style="width:100%;min-height:68px;">
            ${escapeHtml(isAr ? 'توقيع الناقل / المستلم' : isEn ? 'Carrier / Recipient Signature' : isEs ? 'Visto Bueno Transportista / Recepción' : 'Visa Transporteur / Réception')}
          </div>
        </div>
      </div>
    </div>
    ${renderCompanyFooterHtml(footerLines)}
  `;

  if (!downloadPdf) {
    const html = renderCustomHtmlShell({ title, lang, bodyHtml });
    const printed = await tryPrintHtmlDocument(html);
    if (printed) return 'printed';
  }

  // High-DPI A4 PDF Canvas fallback (supports Arabic RTL + French + real QR image)
  const pageW = 1240;
  const pageH = 1754;
  const marginX = 56;
  const contentW = pageW - marginX * 2;
  const canvas = document.createElement('canvas');
  canvas.width = pageW;
  canvas.height = pageH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pageW, pageH);
  ctx.direction = isAr ? 'rtl' : 'ltr';

  // Outer card frame
  ctx.strokeStyle = '#115E3B';
  ctx.lineWidth = 3;
  ctx.strokeRect(marginX, 56, contentW, pageH - 180);

  // Header strip
  ctx.fillStyle = '#115E3B';
  ctx.fillRect(marginX, 56, contentW, 138);

  ctx.fillStyle = '#A7F3D0';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.fillText(sName, isAr ? pageW - marginX - 28 : marginX + 28, 96);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(
    isAr ? 'وثيقة شحن وتتبع البضاعة' : isEn ? 'SHIPPING SLIP' : isEs ? 'ALBARÁN DE ENVÍO' : "BORDEREAU D'EXPÉDITION",
    isAr ? pageW - marginX - 28 : marginX + 28,
    140
  );

  ctx.fillStyle = '#D1FAE5';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(slip.shippingNumber, isAr ? pageW - marginX - 28 : marginX + 28, 174);

  // Status badge & date on opposite side
  ctx.fillStyle = '#ECF7F1';
  const badgeX = isAr ? marginX + 28 : pageW - marginX - 240;
  ctx.fillRect(badgeX, 82, 212, 42);
  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(statusText, badgeX + 106, 110);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '19px system-ui, sans-serif';
  ctx.textAlign = isAr ? 'left' : 'right';
  ctx.fillText(
    `${isAr ? 'التاريخ' : isEs ? 'Fecha' : 'Date'}: ${slip.shipDate || '—'}`,
    isAr ? marginX + 28 : pageW - marginX - 28,
    162
  );

  let y = 226;
  const colW = (contentW - 48 - 22) / 2;
  const leftX = marginX + 24;
  const rightX = leftX + colW + 22;

  // Box 1: Carrier & Tracking | Box 2: Recipient
  ctx.fillStyle = '#F7FAF8';
  ctx.fillRect(leftX, y, colW, 270);
  ctx.fillRect(rightX, y, colW, 270);
  ctx.strokeStyle = '#DCE7E0';
  ctx.lineWidth = 2;
  ctx.strokeRect(leftX, y, colW, 270);
  ctx.strokeRect(rightX, y, colW, 270);

  const carrierBoxX = isAr ? rightX : leftX;
  const recipBoxX = isAr ? leftX : rightX;

  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.fillText(
    isAr ? 'الناقل والتتبع' : isEn ? 'CARRIER & TRACKING' : isEs ? 'TRANSPORTISTA Y SEGUIMIENTO' : 'TRANSPORTEUR & SUIVI',
    isAr ? carrierBoxX + colW - 18 : carrierBoxX + 18,
    y + 38
  );
  ctx.fillText(
    isAr ? 'المستلم' : isEn ? 'RECIPIENT' : isEs ? 'DESTINATARIO' : 'DESTINATAIRE',
    isAr ? recipBoxX + colW - 18 : recipBoxX + 18,
    y + 38
  );

  ctx.fillStyle = '#0B1F16';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(
    `${isAr ? 'الوسيلة' : isEn ? 'Method' : isEs ? 'Modo' : 'Mode'}: ${carrierLabel}`,
    isAr ? carrierBoxX + colW - 18 : carrierBoxX + 18,
    y + 84
  );
  if (slip.carrierDetails) {
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(
      slip.carrierDetails.slice(0, 38),
      isAr ? carrierBoxX + colW - 18 : carrierBoxX + 18,
      y + 116
    );
  }
  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(
    `${isAr ? 'التتبع' : isEn ? 'Tracking' : isEs ? 'Seguimiento' : 'Suivi'}: ${slip.trackingNumber || '—'}`,
    isAr ? carrierBoxX + colW - 18 : carrierBoxX + 18,
    y + 172
  );
  if (slip.blNumber) {
    ctx.fillStyle = '#335947';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(
      `${isAr ? 'المرجع BL' : isEn ? 'DN / Invoice' : isEs ? 'Albarán / Factura' : 'BL / Facture'}: ${slip.blNumber}`,
      isAr ? carrierBoxX + colW - 18 : carrierBoxX + 18,
      y + 216
    );
  }

  // Recipient info
  ctx.fillStyle = '#0B1F16';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(
    (slip.recipientName || '—').slice(0, 34),
    isAr ? recipBoxX + colW - 18 : recipBoxX + 18,
    y + 88
  );
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillStyle = '#335947';
  ctx.fillText(
    `${isAr ? 'الهاتف' : isEn ? 'Tel' : isEs ? 'Tel.' : 'Tél'}: ${slip.recipientPhone || '—'}`,
    isAr ? recipBoxX + colW - 18 : recipBoxX + 18,
    y + 128
  );
  const addrLines = (slip.recipientAddress || '—').match(/.{1,36}(\s|$)/g) || [slip.recipientAddress || '—'];
  addrLines.slice(0, 3).forEach((ln, idx) => {
    ctx.fillText(ln.trim(), isAr ? recipBoxX + colW - 18 : recipBoxX + 18, y + 170 + idx * 28);
  });

  y += 300;

  // Content + Optional QR box
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(leftX, y, contentW - 48, 290);
  ctx.strokeStyle = '#DCE7E0';
  ctx.strokeRect(leftX, y, contentW - 48, 290);

  const infoX = isAr ? leftX + contentW - 66 : leftX + 22;
  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.fillText(
    isAr ? 'تفاصيل البضاعة' : isEn ? 'SHIPMENT CONTENTS' : isEs ? 'CONTENIDO DEL ENVÍO' : "CONTENU DE L'EXPÉDITION",
    infoX,
    y + 40
  );

  ctx.fillStyle = '#0B1F16';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(
    `${isAr ? 'الرمز' : isEs ? 'Código' : 'Code'}: ${slip.productCode || linkedProduct?.code || '—'}`,
    infoX,
    y + 92
  );
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(
    (
      slip.productName ||
      linkedProduct?.name ||
      (isAr ? 'طرد بضاعة' : isEn ? 'Merchandise parcel' : isEs ? 'Bulto mercancía' : 'Colis marchandise')
    ).slice(0, 44),
    infoX,
    y + 132
  );
  if (slip.notes) {
    ctx.fillStyle = '#335947';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(`${isAr ? 'ملاحظات' : isEs ? 'Notas' : 'Notes'}: ${slip.notes.slice(0, 56)}`, infoX, y + 182);
  }

  if (qrDataUrl) {
    const qrImg = new Image();
    await new Promise<void>((resolve) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => resolve();
      qrImg.src = qrDataUrl;
    });
    const qrBoxSize = 210;
    const qrBoxX = isAr ? leftX + 24 : leftX + contentW - 48 - qrBoxSize - 24;
    const qrBoxY = y + 24;
    ctx.strokeStyle = '#115E3B';
    ctx.lineWidth = 2;
    ctx.strokeRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize + 40);
    ctx.drawImage(qrImg, qrBoxX + 10, qrBoxY + 8, qrBoxSize - 20, qrBoxSize - 20);
    ctx.fillStyle = '#115E3B';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(qrTokenLabel.slice(0, 22), qrBoxX + qrBoxSize / 2, qrBoxY + qrBoxSize + 18);
  }

  // Signature cards
  y += 340;
  ctx.strokeStyle = '#6B8A79';
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(leftX, y, colW, 130);
  ctx.strokeRect(rightX, y, colW, 130);
  ctx.setLineDash([]);
  ctx.fillStyle = '#335947';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    isAr ? 'توقيع وختم المرسل' : isEn ? 'Sender Signature & Stamp' : isEs ? 'Firma y Sello Remitente' : 'Signature & Cachet Expéditeur',
    leftX + colW / 2,
    y + 34
  );
  ctx.fillText(
    isAr ? 'توقيع الناقل / المستلم' : isEn ? 'Carrier / Recipient Signature' : isEs ? 'Visto Bueno Transportista / Recepción' : 'Visa Transporteur / Réception',
    rightX + colW / 2,
    y + 34
  );

  if (footerLines.length > 0) {
    const dividerY = pageH - 108;
    ctx.strokeStyle = '#DCE7E0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(marginX, dividerY);
    ctx.lineTo(pageW - marginX, dividerY);
    ctx.stroke();
    footerLines.forEach((line, idx) => {
      ctx.fillStyle = idx === 0 ? '#0B1F16' : '#335947';
      ctx.font = idx === 0 ? 'bold 16px system-ui, sans-serif' : '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(line.slice(0, 110), pageW / 2, dividerY + 28 + idx * 24);
    });
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297);
  const blob = doc.output('blob');
  await saveOrShareBlob(blob, `${slip.shippingNumber}.pdf`, title);
  return downloadPdf ? 'pdf_exported' : 'pdf_fallback';
}
