import QRCode from 'qrcode';
import type { Language, PosInvoice, Product, ProductDigitalFile, ShopSettings } from '../types';
import { formatCurrency } from '../i18n';
import { collectInvoiceCardDetails, formatCardReceiptLines } from './cardPayment';

declare const __DEFAULT_PUBLIC_APP_URL__: string;

interface CompactQrSnapshot {
  c: string; // code
  n?: string; // name
  d?: string; // truncated short description
  cat?: string; // category
  col?: string; // color
  p?: number; // sellingPrice (MAD)
  q?: number; // available quantity
  dt?: string; // addedDate
  dim?: string; // LxWxH
  th?: number; // thicknessCm
  pc?: number; // piecesCount
  st?: string; // storeName
  wa?: string; // whatsappPhone
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function isUnreachableLocalHost(hostname: string): boolean {
  const h = (hostname || '').trim().toLowerCase();
  return (
    !h ||
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

function normalizePublicOrigin(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const parsed = new URL(withProto);
    if (!/^https?:$/i.test(parsed.protocol)) return '';
    if (isUnreachableLocalHost(parsed.hostname)) return '';
    // In AI Studio preview, `ais-dev-*` requires developer login whereas `ais-pre-*` is the public shared URL
    const publicHost = parsed.host.startsWith('ais-dev-')
      ? parsed.host.replace(/^ais-dev-/, 'ais-pre-')
      : parsed.host;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol}//${publicHost}${cleanPath}`;
  } catch {
    return '';
  }
}

export function getPublicQrOrigin(customPublicUrl?: string): string {
  const explicit = normalizePublicOrigin(customPublicUrl);
  if (explicit) return explicit;

  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const baseUrl = typeof metaEnv?.BASE_URL === 'string' ? metaEnv.BASE_URL : '/';
    const basePath = baseUrl !== '/' ? baseUrl.replace(/\/+$/, '') : '';
    const currentPublic = normalizePublicOrigin(`${window.location.origin}${basePath}`);
    if (currentPublic) return currentPublic;
  }

  return typeof __DEFAULT_PUBLIC_APP_URL__ !== 'undefined'
    ? normalizePublicOrigin(__DEFAULT_PUBLIC_APP_URL__)
    : '';
}

export function buildProductQrUrl(
  product: Pick<Product, 'id' | 'code' | 'qrToken'> & Partial<Product>,
  extras?: { storeName?: string; whatsappPhone?: string; publicAppUrl?: string }
): string {
  const code = (product.code || product.id).trim();
  const origin = getPublicQrOrigin(extras?.publicAppUrl);
  if (origin) {
    const base = `${origin}/?qr=${encodeURIComponent(code)}`;
    const sellingPrice =
      typeof product.sellingPrice === 'number' && Number.isFinite(product.sellingPrice)
        ? Math.max(0, product.sellingPrice)
        : undefined;
    const quantity =
      typeof product.quantity === 'number' && Number.isFinite(product.quantity)
        ? Math.max(0, Math.floor(product.quantity))
        : undefined;
    const lengthCm = Number(product.lengthCm) || 0;
    const widthCm = Number(product.widthCm) || 0;
    const heightCm = Number(product.heightCm) || 0;
    const thicknessCm = Number(product.thicknessCm) || 0;
    const piecesCount = Number(product.piecesCount) || 0;

    // Strictly public, non-sensitive product & store contact snapshot ONLY.
    // Never include purchase cost, expenses, margin, supplier, warehouse, invoices, customers, or history.
    const snap: CompactQrSnapshot = {
      c: code,
      ...(product.name ? { n: product.name.trim().slice(0, 64) } : {}),
      ...(product.description ? { d: product.description.trim().slice(0, 100) } : {}),
      ...(product.category ? { cat: product.category.trim().slice(0, 32) } : {}),
      ...(product.color ? { col: product.color.trim().slice(0, 28) } : {}),
      ...(sellingPrice !== undefined ? { p: sellingPrice } : {}),
      ...(quantity !== undefined ? { q: quantity } : {}),
      ...(product.addedDate ? { dt: String(product.addedDate).slice(0, 20) } : {}),
      ...(lengthCm || widthCm || heightCm ? { dim: `${lengthCm}x${widthCm}x${heightCm}` } : {}),
      ...(thicknessCm > 0 ? { th: thicknessCm } : {}),
      ...(piecesCount > 0 ? { pc: piecesCount } : {}),
      ...(extras?.storeName?.trim() ? { st: extras.storeName.trim().slice(0, 36) } : {}),
      ...(extras?.whatsappPhone?.trim() ? { wa: extras.whatsappPhone.trim().slice(0, 24) } : {}),
    };
    try {
      return `${base}#d=${toBase64Url(JSON.stringify(snap))}`;
    } catch {
      return base;
    }
  }
  return product.qrToken || `GA-QR-${code}`;
}

export function extractQrParamFromLocation(loc: { search?: string; hash?: string }): {
  qrCode: string;
  rawHrefOrHash: string;
} {
  const searchParams = new URLSearchParams(loc.search || '');
  let qrCode =
    searchParams.get('qr') || searchParams.get('code') || searchParams.get('product') || '';

  const hash = loc.hash || '';
  if (!qrCode && hash) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const hp = new URLSearchParams(hash.slice(qIdx));
      qrCode = hp.get('qr') || hp.get('code') || hp.get('product') || '';
    } else if (hash.includes('qr=') || hash.includes('code=')) {
      const hp = new URLSearchParams(hash.replace(/^#\/?/, ''));
      qrCode = hp.get('qr') || hp.get('code') || '';
    }
  }

  return {
    qrCode: qrCode.trim(),
    rawHrefOrHash: `${loc.search || ''}${hash}`,
  };
}

function parseSnapshotFromRawInput(rawInput: string): CompactQrSnapshot | null {
  try {
    const normalized = (rawInput || '').trim();
    if (!normalized) return null;
    const idx = normalized.indexOf('#d=');
    const altIdx = normalized.indexOf('&d=');
    const encIdx = normalized.indexOf('%23d%3D');
    let token = '';
    if (idx >= 0) {
      token = normalized.slice(idx + 3).split(/[&#]/)[0].trim();
    } else if (altIdx >= 0) {
      token = normalized.slice(altIdx + 3).split(/[&#]/)[0].trim();
    } else if (encIdx >= 0) {
      token = decodeURIComponent(normalized.slice(encIdx + 7)).split(/[&#]/)[0].trim();
    }
    if (!token || token.length > 4096) return null;
    const parsed = JSON.parse(fromBase64Url(token)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.c !== 'string' || !obj.c.trim()) return null;
    const safeStr = (v: unknown, maxLen: number) =>
      typeof v === 'string' ? v.trim().slice(0, maxLen) : undefined;
    const safeNum = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };
    return {
      c: obj.c.trim().slice(0, 64),
      n: safeStr(obj.n, 80),
      d: safeStr(obj.d, 160),
      cat: safeStr(obj.cat, 48),
      col: safeStr(obj.col, 48),
      p: safeNum(obj.p),
      q: safeNum(obj.q),
      dt: safeStr(obj.dt, 24),
      dim: safeStr(obj.dim, 40),
      th: safeNum(obj.th),
      pc: safeNum(obj.pc),
      st: safeStr(obj.st, 64),
      wa: safeStr(obj.wa, 32),
    };
  } catch {
    return null;
  }
}

export function extractSnapshotExtrasFromQrInput(rawInput: string): {
  storeName?: string;
  whatsappPhone?: string;
} {
  const parsed = parseSnapshotFromRawInput(rawInput);
  if (!parsed) return {};
  return {
    storeName: parsed.st,
    whatsappPhone: parsed.wa,
  };
}

export function buildDigitalFileFromQrSnapshot(rawInput: string): ProductDigitalFile | null {
  const parsed = parseSnapshotFromRawInput(rawInput);
  if (!parsed) return null;

  const dims = (parsed.dim || '').split('x').map((n) => {
    const val = Number(n);
    return Number.isFinite(val) && val >= 0 ? val : 0;
  });
  const now = new Date().toISOString();
  const product: Product = {
    id: `qr-snap-${parsed.c}`,
    code: parsed.c,
    qrToken: `GA-QR-${parsed.c}`,
    name: parsed.n || parsed.c,
    description: parsed.d || '',
    category: parsed.cat || '',
    color: parsed.col || '',
    warehouseId: '',
    warehouseName: '',
    supplierId: '',
    supplier: '',
    lengthCm: dims[0] || 0,
    widthCm: dims[1] || 0,
    heightCm: dims[2] || 0,
    thicknessCm: parsed.th || 0,
    piecesCount: parsed.pc || 1,
    quantity: typeof parsed.q === 'number' ? parsed.q : 1,
    referencePrice: 0,
    expenses: 0,
    sellingPrice: typeof parsed.p === 'number' ? parsed.p : 0,
    addedDate: parsed.dt || now.slice(0, 10),
    createdAt: now,
    updatedAt: now,
    photos: [],
  };
  return {
    product,
    invoices: [],
    shipments: [],
    history: [],
    salesStats: {
      totalUnitsSold: 0,
      totalRevenueMad: 0,
      totalInvoices: 0,
      lastSaleDate: '',
    },
    ...(parsed.st || parsed.wa
      ? {
          snapshotExtras: {
            ...(parsed.st ? { storeName: parsed.st } : {}),
            ...(parsed.wa ? { whatsappPhone: parsed.wa } : {}),
          },
        }
      : {}),
  };
}

export async function generateQrDataUrl(text: string, size = 320): Promise<string> {
  return QRCode.toDataURL(text, {
    width: size,
    margin: 2,
    errorCorrectionLevel: text.length > 180 ? 'L' : 'M',
    color: {
      dark: '#0B1F16',
      light: '#FFFFFF',
    },
  });
}

export async function buildQrStickerBlob(
  product: Product,
  storeName: string,
  currency: string,
  lang: Language,
  whatsappPhone?: string,
  publicAppUrl?: string
): Promise<Blob> {
  const qrPayload = buildProductQrUrl(product, { storeName, whatsappPhone, publicAppUrl });
  const qrDataUrl = await generateQrDataUrl(qrPayload, 420);

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 820;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer antique emerald border
  ctx.strokeStyle = '#115E3B';
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  // Header strip
  ctx.fillStyle = '#115E3B';
  ctx.fillRect(20, 20, canvas.width - 40, 96);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center';
  const titleText =
    storeName.trim() ||
    (lang === 'ar' ? 'إدارة التحف' : lang === 'en' ? 'Antiques Manager' : lang === 'es' ? 'Gestor de Antigüedades' : 'Gestion Antiquités');
  ctx.fillText(titleText, canvas.width / 2, 68);

  ctx.fillStyle = '#A7F3D0';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(product.code, canvas.width / 2, 100);

  // QR image
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('QR image load failed'));
    img.src = qrDataUrl;
  });

  const qrSize = 420;
  const qrX = (canvas.width - qrSize) / 2;
  const qrY = 148;
  ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

  // Serial token under QR
  ctx.fillStyle = '#335947';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(product.qrToken || `GA-QR-${product.code}`, canvas.width / 2, 598);

  // Product name (truncate cleanly to fit)
  ctx.fillStyle = '#0B1F16';
  ctx.font = 'bold 28px sans-serif';
  const cleanName = product.name.length > 36 ? `${product.name.slice(0, 35)}…` : product.name;
  ctx.fillText(cleanName, canvas.width / 2, 654);

  // Selling Price
  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 36px sans-serif';
  ctx.fillText(formatCurrency(product.sellingPrice, currency, lang), canvas.width / 2, 718);

  // Footer hint
  ctx.fillStyle = '#6B8A79';
  ctx.font = '18px sans-serif';
  ctx.fillText(
    lang === 'ar'
      ? 'امسح الرمز لعرض الملف الرقمي للمنتج'
      : lang === 'en'
      ? 'Scan to open the digital item sheet'
      : lang === 'es'
      ? 'Escanee para abrir la ficha digital'
      : 'Scannez pour ouvrir la fiche numérique',
    canvas.width / 2,
    766
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG export failed'));
    }, 'image/png');
  });
}

export async function buildQrStickerSheetBlob(
  product: Product,
  quantity: number,
  storeName: string,
  currency: string,
  lang: Language,
  whatsappPhone?: string,
  publicAppUrl?: string
): Promise<Blob> {
  const count = Math.max(1, Math.min(100, Math.floor(quantity || 1)));
  if (count === 1) {
    return buildQrStickerBlob(product, storeName, currency, lang, whatsappPhone, publicAppUrl);
  }

  const singleBlob = await buildQrStickerBlob(
    product,
    storeName,
    currency,
    lang,
    whatsappPhone,
    publicAppUrl
  );
  const singleUrl = URL.createObjectURL(singleBlob);
  try {
    const stickerImg = new Image();
    await new Promise<void>((resolve, reject) => {
      stickerImg.onload = () => resolve();
      stickerImg.onerror = () => reject(new Error('Sticker render failed'));
      stickerImg.src = singleUrl;
    });

    const cols = count <= 2 ? count : count <= 18 ? 3 : count <= 40 ? 4 : 5;
    const rows = Math.ceil(count / cols);
    const cellW = cols >= 5 ? 300 : cols === 4 ? 340 : 400;
    const cellH = Math.round(cellW * (820 / 640));
    const gap = 24;
    const margin = 36;

    const canvas = document.createElement('canvas');
    canvas.width = margin * 2 + cols * cellW + (cols - 1) * gap;
    canvas.height = margin * 2 + rows * cellH + (rows - 1) * gap;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < count; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = margin + col * (cellW + gap);
      const y = margin + row * (cellH + gap);

      ctx.drawImage(stickerImg, x, y, cellW, cellH);

      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 6, y - 6, cellW + 12, cellH + 12);
      ctx.restore();
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG sheet export failed'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(singleUrl);
  }
}

export async function buildInvoiceReceiptBlob(
  invoice: PosInvoice,
  storeName: string,
  currency: string,
  lang: Language,
  options?: { isCopy?: boolean; companySettings?: Partial<ShopSettings> }
): Promise<Blob> {
  const isAr = lang === 'ar';
  const isCopy = Boolean(options?.isCopy || (invoice.printCount || 0) > 0);
  const cs = options?.companySettings;
  const cleanName = (cs?.storeName || storeName || '').trim();
  const companyLines: string[] = [];
  const line1 = [cleanName, (cs?.companyAddress || '').trim()].filter(Boolean).join(' — ');
  if (
    cs?.companyAddress?.trim() ||
    cs?.companyMobile?.trim() ||
    cs?.whatsappPhone?.trim() ||
    cs?.companyPhone?.trim() ||
    cs?.companyWebsite?.trim() ||
    cs?.companyRc?.trim() ||
    cs?.companyIce?.trim() ||
    cs?.companyIf?.trim() ||
    cs?.companyCnss?.trim() ||
    cs?.storeName?.trim()
  ) {
    if (line1) companyLines.push(line1);
    const contactLine = [
      cs?.companyMobile?.trim() ? `${isAr ? 'موبايل' : lang === 'es' ? 'Móvil' : 'Mobile'}: ${cs.companyMobile.trim()}` : '',
      cs?.whatsappPhone?.trim() ? `WhatsApp: ${cs.whatsappPhone.trim()}` : '',
      cs?.companyPhone?.trim()
        ? `${isAr ? 'الهاتف' : lang === 'en' || lang === 'es' ? 'Tel' : 'Tél'}: ${cs.companyPhone.trim()}`
        : '',
      cs?.companyWebsite?.trim() ? cs.companyWebsite.trim() : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (contactLine) companyLines.push(contactLine);
    const legalLine = [
      cs?.companyRc?.trim() ? `RC: ${cs.companyRc.trim()}` : '',
      cs?.companyIce?.trim() ? `ICE: ${cs.companyIce.trim()}` : '',
      cs?.companyIf?.trim() ? `IF: ${cs.companyIf.trim()}` : '',
      cs?.companyCnss?.trim() ? `CNSS: ${cs.companyCnss.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (legalLine) companyLines.push(legalLine);
  }

  const items =
    invoice.items && invoice.items.length > 0
      ? invoice.items
      : [
          {
            productId: invoice.productId,
            productCode: invoice.productCode,
            productName: invoice.productName,
            category: invoice.category,
            warehouseName: invoice.warehouseName,
            quantity: invoice.quantity,
            unitPrice: invoice.unitPrice,
            totalPrice: invoice.totalPrice,
            purchasePrice: invoice.purchasePrice,
          },
        ];

  const isBlDoc = invoice.documentType === 'bl';
  const activeSplits = (invoice.paymentBreakdown || []).filter((b) => (Number(b.amount) || 0) > 0);
  const cardLines = formatCardReceiptLines(collectInvoiceCardDetails(invoice), lang);
  const vatExtraHeight = !isBlDoc ? 92 : 0;
  const paymentBlockHeight =
    (activeSplits.length > 1 ? 150 + (activeSplits.length + 1) * 26 : 190) +
    vatExtraHeight +
    cardLines.length * 26;
  const metaCount =
    2 +
    (invoice.customerName ? 1 : 0) +
    (!isBlDoc && invoice.customerAddress ? 1 : 0) +
    (isBlDoc && invoice.warehouseName ? 1 : 0) +
    (invoice.notes ? 1 : 0);
  const companyFooterHeight = companyLines.length > 0 ? companyLines.length * 24 + 28 : 0;
  const canvasHeight = Math.max(820, 380 + metaCount * 54 + items.length * 64 + paymentBlockHeight + companyFooterHeight);

  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header strip
  ctx.fillStyle = '#115E3B';
  ctx.fillRect(0, 0, canvas.width, 150);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.fillText(
    storeName.trim() ||
      (isAr ? 'إدارة التحف' : lang === 'en' ? 'Antiques Manager' : lang === 'es' ? 'Gestor de Antigüedades' : 'Gestion Antiquités'),
    44,
    62
  );

  ctx.fillStyle = '#A7F3D0';
  ctx.font = 'bold 21px monospace';
  ctx.fillText(
    `${
      isBlDoc
        ? isAr
          ? 'بيان تسليم (BL)'
          : lang === 'en'
          ? 'DELIVERY NOTE (DN)'
          : lang === 'es'
          ? 'ALBARÁN DE ENTREGA (BL)'
          : 'BON DE LIVRAISON'
        : isAr
        ? 'فاتورة'
        : lang === 'en'
        ? 'INVOICE'
        : lang === 'es'
        ? 'FACTURA'
        : 'FACTURE'
    }  ${invoice.invoiceNumber} · ${invoice.saleDate}`,
    44,
    110
  );

  // Copy / Original stamp in header
  if (isCopy) {
    ctx.fillStyle = '#FEF3C7';
    ctx.fillRect(canvas.width - 210, 40, 166, 48);
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 2;
    ctx.strokeRect(canvas.width - 210, 40, 166, 48);
    ctx.fillStyle = '#92400E';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isAr ? 'نسخة / COPIE' : lang === 'en' ? 'COPY' : lang === 'es' ? 'COPIA' : 'COPIE', canvas.width - 127, 72);

    // Subtle diagonal watermark
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(-Math.PI / 7);
    ctx.fillStyle = 'rgba(217, 119, 6, 0.08)';
    ctx.font = 'bold 110px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isAr ? 'نسخة' : lang === 'en' ? 'COPY' : lang === 'es' ? 'COPIA' : 'COPIE', 0, 0);
    ctx.restore();
  }

  let y = 200;
  const drawMetaRow = (label: string, value: string, boldValue = false) => {
    ctx.fillStyle = '#335947';
    ctx.font = '18px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, 44, y);

    ctx.fillStyle = '#0B1F16';
    ctx.font = boldValue ? 'bold 19px system-ui, sans-serif' : '18px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(value.length > 44 ? `${value.slice(0, 43)}…` : value, canvas.width - 44, y);

    y += 16;
    ctx.strokeStyle = '#DCE7E0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(44, y);
    ctx.lineTo(canvas.width - 44, y);
    ctx.stroke();
    y += 34;
  };

  if (!isBlDoc && invoice.blNumber && invoice.blNumber !== invoice.invoiceNumber) {
    drawMetaRow(
      isAr ? 'بيان التسليم المرتبط / BL' : lang === 'en' ? 'Linked Delivery Note' : lang === 'es' ? 'Albarán vinculado' : 'BL lié',
      invoice.blNumber
    );
  }
  drawMetaRow(
    isAr ? 'العميل / Client' : lang === 'en' ? 'Customer' : lang === 'es' ? 'Cliente' : 'Client',
    invoice.customerName
      ? `${invoice.customerName}${invoice.customerPhone ? ` (${invoice.customerPhone})` : ''}`
      : isAr
      ? 'زبون عابر'
      : lang === 'en'
      ? 'Walk-in customer'
      : lang === 'es'
      ? 'Cliente de mostrador'
      : 'Client de passage',
    true
  );
  if (!isBlDoc && invoice.customerAddress) {
    drawMetaRow(isAr ? 'العنوان / Adresse' : lang === 'en' ? 'Address' : lang === 'es' ? 'Dirección' : 'Adresse', invoice.customerAddress);
  }
  if (isBlDoc && invoice.warehouseName) {
    drawMetaRow(
      isAr ? 'المستودع / Entrepôt' : lang === 'en' ? 'Warehouse / Store' : lang === 'es' ? 'Almacén / Tienda' : 'Entrepôt / Magasin',
      invoice.warehouseName
    );
  }
  if (invoice.notes) {
    drawMetaRow(isAr ? 'ملاحظات / Notes' : lang === 'es' ? 'Notas' : 'Notes', invoice.notes);
  }

  // Line items table header
  y += 6;
  ctx.fillStyle = '#ECF7F1';
  ctx.fillRect(44, y, canvas.width - 88, 42);
  ctx.strokeStyle = '#DCE7E0';
  ctx.strokeRect(44, y, canvas.width - 88, 42);

  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(isAr ? 'المنتج / Article' : lang === 'en' ? 'Item' : lang === 'es' ? 'Artículo' : 'Article', 56, y + 27);
  ctx.textAlign = 'right';
  ctx.fillText(
    isAr
      ? 'الكمية × السعر = المجموع'
      : lang === 'en'
      ? 'Qty × Unit Price (Disc.%) = Total'
      : lang === 'es'
      ? 'Cant. × P.U. (Dto.%) = Total'
      : 'Qté × P.U. (R%) = Total',
    canvas.width - 56,
    y + 27
  );
  y += 60;

  for (const line of items) {
    const lineName = `${line.productCode ? `${line.productCode} · ` : ''}${line.productName}`;
    ctx.fillStyle = '#0B1F16';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(lineName.length > 36 ? `${lineName.slice(0, 35)}…` : lineName, 52, y);

    ctx.fillStyle = '#335947';
    ctx.font = '17px system-ui, sans-serif';
    ctx.textAlign = 'right';
    const discSuffix = line.discountPercent && line.discountPercent > 0 ? ` (-${line.discountPercent}%)` : '';
    const qtyLabel = `${line.quantity} × ${formatCurrency(line.unitPrice, currency, lang)}${discSuffix}`;
    ctx.fillText(
      `${qtyLabel} = ${formatCurrency(line.totalPrice, currency, lang)}`,
      canvas.width - 52,
      y + 24
    );

    y += 42;
    ctx.strokeStyle = '#E5EFE9';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(44, y);
    ctx.lineTo(canvas.width - 44, y);
    ctx.stroke();
    y += 22;
  }

  // Total box
  y += 8;
  ctx.fillStyle = '#ECF7F1';
  ctx.fillRect(44, y, canvas.width - 88, 90);
  ctx.strokeStyle = '#115E3B';
  ctx.lineWidth = 2;
  ctx.strokeRect(44, y, canvas.width - 88, 90);

  ctx.fillStyle = '#115E3B';
  ctx.font = 'bold 23px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `${isAr ? 'المجموع' : 'TOTAL'} (${invoice.quantity} ${isAr ? 'ق' : lang === 'en' ? 'pcs' : lang === 'es' ? 'art.' : 'art.'})`,
    68,
    y + 55
  );

  ctx.font = 'bold 32px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(formatCurrency(invoice.totalPrice, currency, lang), canvas.width - 68, y + 57);

  // Payment method right below total (stacked vertically when multiple)
  const payNameMap: Record<string, string> = isAr
    ? {
        cash: 'نقداً',
        check: 'شيك',
        bill_of_exchange: 'كمبيالة',
        card: 'بطاقة',
        credit: 'آجل',
        transfer: 'تحويل بنكي',
        wafacash: 'وفاكاش',
        cashplus: 'كاش بلوس',
        chaabicash: 'الشعبي كاش',
        baridcash: 'بريد كاش',
        damancash: 'ضمان كاش',
        other: 'أخرى',
      }
    : lang === 'en'
    ? {
        cash: 'Cash',
        check: 'Check',
        bill_of_exchange: 'Promissory Note',
        card: 'Bank Card',
        credit: 'Credit',
        transfer: 'Bank Transfer',
        wafacash: 'Wafacash',
        cashplus: 'Cashplus',
        chaabicash: 'Chaabicash',
        baridcash: 'Baridcash',
        damancash: 'Damancash',
        other: 'Other',
      }
    : lang === 'es'
    ? {
        cash: 'Efectivo',
        check: 'Cheque',
        bill_of_exchange: 'Letra / Pagaré',
        card: 'Tarjeta bancaria',
        credit: 'Crédito',
        transfer: 'Transferencia',
        wafacash: 'Wafacash',
        cashplus: 'Cashplus',
        chaabicash: 'Chaabicash',
        baridcash: 'Baridcash',
        damancash: 'Damancash',
        other: 'Otro',
      }
    : {
        cash: 'Espèces',
        check: 'Chèque',
        bill_of_exchange: 'Lettre de change',
        card: 'Carte bancaire',
        credit: 'Crédit',
        transfer: 'Virement',
        wafacash: 'Wafacash',
        cashplus: 'Cashplus',
        chaabicash: 'Chaabicash',
        baridcash: 'Baridcash',
        damancash: 'Damancash',
        other: 'Autre',
      };
  const payModePrefix = isAr ? 'طريقة الدفع' : lang === 'en' ? 'PAYMENT METHOD' : lang === 'es' ? 'MÉTODO DE PAGO' : 'MODE DE PAIEMENT';
  const payLines =
    activeSplits.length > 1
      ? [
          `${payModePrefix} :`,
          ...activeSplits.map(
            (b) => `${payNameMap[b.method] || b.method} ........ ${formatCurrency(b.amount, currency, lang)}`
          ),
        ]
      : [
          `${payModePrefix} : ${
            payNameMap[activeSplits[0]?.method || invoice.paymentMethod] || invoice.paymentMethod
          } ........ ${formatCurrency(invoice.totalPrice, currency, lang)}`,
        ];

  const tvaAmount = Math.round(invoice.totalPrice * 0.2 * 100) / 100;
  const htAmount = Math.round((invoice.totalPrice - tvaAmount) * 100) / 100;
  const vatLines = !isBlDoc
    ? lang === 'en'
      ? [
          `TOTAL VAT 20% = ${formatCurrency(tvaAmount, currency, lang)}`,
          `TOTAL EXCL. TAX = ${formatCurrency(htAmount, currency, lang)}`,
          `GRAND TOTAL = ${formatCurrency(invoice.totalPrice, currency, lang)}`,
        ]
      : lang === 'es'
      ? [
          `TOTAL IVA 20 % = ${formatCurrency(tvaAmount, currency, lang)}`,
          `TOTAL BASE = ${formatCurrency(htAmount, currency, lang)}`,
          `TOTAL GENERAL = ${formatCurrency(invoice.totalPrice, currency, lang)}`,
        ]
      : [
          `TOTAL T.V.A. 20 % = ${formatCurrency(tvaAmount, currency, lang)}`,
          `TOTAL H.T. = ${formatCurrency(htAmount, currency, lang)}`,
          `TOTAL GÉNÉRAL = ${formatCurrency(invoice.totalPrice, currency, lang)}`,
        ]
    : [];

  const summaryLines = [...vatLines, ...payLines, ...cardLines];
  ctx.fillStyle = '#0B1F16';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = 'right';
  summaryLines.forEach((line, idx) => {
    ctx.fillText(line, canvas.width - 52, y + 122 + idx * 26);
  });

  ctx.fillStyle = '#6B8A79';
  ctx.font = '17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const thanksY = companyLines.length > 0 ? canvas.height - companyFooterHeight - 16 : canvas.height - 26;
  ctx.fillText(
    isAr
      ? `شكراً لثقتكم${isCopy ? ' — نسخة مطابقة للأصل' : isBlDoc ? ' — بيان تسليم' : ''}`
      : lang === 'en'
      ? `Thank you for your trust${isCopy ? ' — COPY' : isBlDoc ? ' — Delivery Note' : ''}`
      : lang === 'es'
      ? `Gracias por su confianza${isCopy ? ' — COPIA' : isBlDoc ? ' — Albarán de entrega' : ''}`
      : `Merci pour votre confiance${isCopy ? ' — COPIE' : isBlDoc ? ' — Bon de livraison' : ''}`,
    canvas.width / 2,
    thanksY
  );

  if (companyLines.length > 0) {
    const lineTop = thanksY + 14;
    ctx.strokeStyle = '#DCE7E0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(44, lineTop);
    ctx.lineTo(canvas.width - 44, lineTop);
    ctx.stroke();

    companyLines.forEach((line, idx) => {
      ctx.fillStyle = idx === 0 ? '#0B1F16' : '#335947';
      ctx.font = idx === 0 ? 'bold 14px system-ui, sans-serif' : '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(line.length > 88 ? `${line.slice(0, 87)}…` : line, canvas.width / 2, lineTop + 22 + idx * 22);
    });
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Invoice PNG failed'));
    }, 'image/png');
  });
}
