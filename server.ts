import os from 'node:os';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import dns from 'node:dns/promises';
import net from 'node:net';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import Database from 'better-sqlite3';
import * as XLSX from 'xlsx';
import { localizeProduct, populateBilingualProductFields } from './src/utils/productTranslation.ts';
import type {
  AdminSecurityBackupRecord,
  AppFullBackupPayload,
  AppUserBackupRecord,
  Branch,
  LanSyncStatus,
  LicenseInfo,
  LicensePlanKind,
  LicenseStatusKind,
  PaymentTransferDetails,
  PosPaymentSplit,
  SecurityActiveSession,
  SecurityEvent,
  SecurityLockoutEntry,
  SecurityOverview,
  SecurityPolicy,
  SecuritySeverity,
  ShippingMethod,
  ShippingStatus,
  SyncDeletionTombstone,
  SyncEnvelopePayload,
  TransferPaymentDetails,
  UserGender,
  UserPermissions,
} from './src/types.ts';
import { createFullPermissions, normalizeUserPermissions } from './src/utils/permissions.ts';
import {
  extractSeqFromMonthlyNumber,
  generateMonthlyDocNumber,
  getYYMM,
} from './src/utils/docNumbers.ts';
import {
  buildBackupFilename,
  createBackupManifest,
  generateBackupZipUint8Array,
  normalizeBackupTime,
  parseBackupZip,
} from './src/utils/backup.ts';
import { mergeRecordsById } from './src/utils/mergeRecords.ts';
import {
  countPayloadRecords,
  isLocalDeviceOnlySettingKey,
  mergeAppPayloadsBidirectional,
  pruneAndMergeTombstones,
} from './src/utils/syncMerge.ts';
import {
  buildVendorLicenseCanonicalMessage,
  clampTrialDays,
  createVendorRecoveryChallenge,
  generateInstallId,
  generateOfflineRecoveryKey,
  getEnvEditionLabel,
  getEnvRemoteLicenseUrl,
  getEnvTrialDays,
  getPinnedVendorPublicKeyRaw,
  mapLicenseVerifyReasonToApiError,
  normalizeOfflineRecoveryKey,
  normalizeRecoveryAnswer as normalizeRecoveryAnswerShared,
  parseVendorLicenseCode,
  sanitizeEditionLabel,
  sanitizeInstallId,
  stripInvisibleChars,
  verifyVendorUnlockCode,
  VENDOR_PUB_PREFIX,
  type LicenseVerifyErrorReason,
} from './src/utils/vendorRecoveryCrypto.ts';
import {
  cancelTpeCharge,
  getTpeProviderStatus,
  initiateTpeCharge,
  isCardDetailsAcceptedServer,
  listTpeReaders,
  parseCardDetailsJsonServer,
  pollTpeCharge,
  sanitizeCardDetailsServer,
  type ServerCardTerminalDetails,
  type ServerTpeProviderKind,
} from './server/tpe.ts';
import {
  computePaymentPortfolioSummary as computePortfolioSummaryShared,
  inferInstrumentDirection,
  inferInstrumentPartyRole,
} from './src/utils/portfolio.ts';

interface ProductRow {
  id: string;
  code: string;
  qr_token: string;
  name: string;
  name_fr: string;
  name_ar: string;
  description: string;
  description_fr: string;
  description_ar: string;
  category: string;
  category_fr: string;
  category_ar: string;
  color: string;
  color_fr: string;
  color_ar: string;
  warehouse_id: string;
  warehouse_name: string;
  supplier_id: string;
  supplier: string;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  thickness_cm: number;
  pieces_count: number;
  quantity: number;
  reference_price: number;
  expenses: number;
  selling_price: number;
  added_date: string;
  created_at: string;
  updated_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface PhotoRow {
  id: string;
  product_id: string;
  photo_code: string;
  image_data: string;
  sort_order: number;
  created_at: string;
}

interface PhotoInput {
  id?: string;
  imageData: string;
}

interface ProductInput {
  code?: string;
  name: string;
  nameFr?: string;
  nameAr?: string;
  description?: string;
  descriptionFr?: string;
  descriptionAr?: string;
  category?: string;
  categoryFr?: string;
  categoryAr?: string;
  color?: string;
  colorFr?: string;
  colorAr?: string;
  warehouseId?: string;
  warehouseName?: string;
  supplierId?: string;
  supplier?: string;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  thicknessCm?: number;
  piecesCount?: number;
  quantity?: number;
  referencePrice?: number;
  expenses?: number;
  sellingPrice?: number;
  addedDate?: string;
  photos?: PhotoInput[];
  regenerateCode?: boolean;
  entryDate?: string;
  entryBeNumber?: string;
  entryBcNumber?: string;
  entryDevisNumber?: string;
  createEntrySlip?: boolean;
}

function sanitizeCustomProductCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9\-_/.]/g, '')
    .slice(0, 32);
}

function ensureUniqueProductCode(candidate: string, excludeProductId?: string): string {
  const base = sanitizeCustomProductCode(candidate);
  if (!base) return '';
  let next = base;
  let suffix = 2;
  while (true) {
    const existing = excludeProductId
      ? (db
          .prepare('SELECT id FROM products WHERE UPPER(code) = UPPER(?) AND id != ?')
          .get(next, excludeProductId) as { id: string } | undefined)
      : (db.prepare('SELECT id FROM products WHERE UPPER(code) = UPPER(?)').get(next) as
          | { id: string }
          | undefined);
    if (!existing) return next;
    next = `${base}-${suffix}`;
    suffix += 1;
  }
}

interface SalesInvoiceItem {
  productId: string;
  productCode: string;
  productName: string;
  category?: string;
  color?: string;
  warehouseId?: string;
  warehouseName?: string;
  supplier?: string;
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  totalPrice: number;
  purchasePrice: number;
}

interface SalesInvoiceRow {
  id: string;
  invoice_number: string;
  document_type: string;
  bl_number: string;
  product_id: string;
  product_code: string;
  product_name: string;
  category: string;
  warehouse_id: string;
  warehouse_name: string;
  items_json: string;
  customer_id: string;
  customer_name: string;
  customer_address?: string;
  customer_phone: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  purchase_price: number;
  payment_method: string;
  payment_breakdown_json: string;
  payment_details_json?: string;
  payment_details_list_json?: string;
  card_details_json?: string;
  converted_credit_slip_ids_json?: string;
  sale_date: string;
  notes: string;
  print_count: number;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface ShippingSlipRow {
  id: string;
  shipping_number: string;
  shipping_method: string;
  carrier_details: string;
  recipient_name: string;
  recipient_address: string;
  recipient_phone: string;
  tracking_number: string;
  product_id: string;
  product_code: string;
  product_name: string;
  invoice_id: string;
  bl_number: string;
  include_qr_code: number;
  qr_target_url: string;
  ship_date: string;
  status: string;
  notes: string;
  created_at: string;
  updated_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface PurchaseOrderRow {
  id: string;
  bc_number: string;
  order_date: string;
  supplier_id: string;
  supplier_name: string;
  devis_number: string;
  shipped_to: string;
  payment_method: string;
  items_json: string;
  total_ht: number;
  tva_rate: number;
  tva_amount: number;
  tax_extra: number;
  shipping_handling: number;
  other_amount: number;
  total_ttc: number;
  notes: string;
  created_at: string;
  updated_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface EntrySlipRow {
  id: string;
  be_number: string;
  entry_date: string;
  supplier_id: string;
  supplier_name: string;
  devis_number: string;
  bc_number: string;
  warehouse_id: string;
  warehouse_name: string;
  product_id: string;
  product_code: string;
  product_name: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface ExitSlipRow {
  id: string;
  bs_number: string;
  exit_date: string;
  bc_number: string;
  source_warehouse_id: string;
  source_warehouse_name: string;
  target_warehouse_id: string;
  target_warehouse_name: string;
  client_label: string;
  items_json: string;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface CashVoucherRow {
  id: string;
  bcss_number: string;
  voucher_date: string;
  direction: string;
  category: string;
  items_json: string;
  total_amount: number;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface CreditSlipRow {
  id: string;
  bcrt_number: string;
  slip_date: string;
  client_order_number: string;
  customer_id: string;
  customer_name: string;
  customer_address: string;
  customer_phone: string;
  items_json: string;
  total_amount: number;
  returned_amount: number;
  converted_invoice_id: string;
  converted_invoice_number: string;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface SalesQuoteRow {
  id: string;
  quote_number: string;
  quote_date: string;
  customer_id: string;
  customer_name: string;
  customer_address: string;
  customer_phone: string;
  items_json: string;
  total_price: number;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface ReturnSlipRow {
  id: string;
  return_number: string;
  return_type: string;
  return_date: string;
  source_document_id: string;
  source_document_number: string;
  customer_id: string;
  customer_name: string;
  customer_address: string;
  customer_phone: string;
  items_json: string;
  total_amount: number;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  location: string;
  address: string;
  phone: string;
  manager_name: string;
  notes: string;
  is_default: number;
  created_at: string;
  updated_at: string;
}

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  category: string;
  notes: string;
  facebook_url: string;
  instagram_url: string;
  website_url: string;
  created_at: string;
  updated_at: string;
}

interface SupplierPurchaseRow {
  id: string;
  supplier_id: string;
  product_id: string;
  product_code: string;
  product_name: string;
  category: string;
  warehouse_id: string;
  warehouse_name: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  purchase_date: string;
  payment_method: string;
  payment_breakdown_json?: string;
  payment_details_json?: string;
  payment_instruments_json?: string;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface SupplierGalleryRow {
  id: string;
  supplier_id: string;
  title: string;
  source: string;
  source_url: string;
  image_data: string;
  created_at: string;
}

interface InventoryAdjustmentRow {
  id: string;
  reference_number: string;
  adjustment_type: string;
  warehouse_id: string;
  warehouse_name: string;
  target_warehouse_id: string;
  target_warehouse_name: string;
  product_id: string;
  product_code: string;
  product_name: string;
  category: string;
  color: string;
  supplier_id: string;
  supplier_name: string;
  quantity_before: number;
  quantity_delta: number;
  quantity_after: number;
  unit_cost: number;
  total_value: number;
  reason: string;
  notes: string;
  adjustment_date: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface ProductHistoryRow {
  id: string;
  product_id: string;
  event_type: string;
  summary: string;
  details: string;
  quantity_delta: number;
  quantity_after: number;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface PaymentInstrumentRow {
  id: string;
  instrument_type: string;
  direction?: string;
  party_role?: string;
  source_type?: string;
  source_id?: string;
  invoice_id: string;
  invoice_number: string;
  bl_number: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  supplier_id?: string;
  supplier_name?: string;
  supplier_phone?: string;
  holder_name: string;
  bank_name: string;
  instrument_number: string;
  amount: number;
  receipt_date: string;
  due_date: string;
  status: string;
  notes: string;
  created_at: string;
  updated_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface BranchRow {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  manager_name: string;
  warehouse_id: string;
  warehouse_name: string;
  notes: string;
  is_active: number;
  is_default: number;
  created_at: string;
  updated_at: string;
}

interface AppUserRow {
  id: string;
  username: string;
  full_name: string;
  gender: string;
  password_hash: string;
  password_salt: string;
  is_admin: number;
  is_active: number;
  default_branch_id: string;
  permissions_json: string;
  created_at: string;
  updated_at: string;
}

interface AuthSessionRow {
  token: string;
  session_type: string;
  user_id: string;
  user_name: string;
  user_gender: string;
  is_admin: number;
  admin_unlocked: number;
  active_branch_id: string;
  active_branch_name: string;
  ip_address: string;
  user_agent: string;
  last_active_at: string;
  created_at: string;
  expires_at: string;
}

interface SecurityEventRow {
  id: string;
  event_type: string;
  severity: string;
  ip_address: string;
  user_agent: string;
  route_path: string;
  username: string;
  message: string;
  blocked: number;
  created_at: string;
}

const DATA_DIR = process.env.DATA_DIR?.trim()
  ? path.resolve(process.env.DATA_DIR.trim())
  : path.join(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'babsaida.db');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    length_cm REAL NOT NULL DEFAULT 0,
    width_cm REAL NOT NULL DEFAULT 0,
    height_cm REAL NOT NULL DEFAULT 0,
    thickness_cm REAL NOT NULL DEFAULT 0,
    pieces_count INTEGER NOT NULL DEFAULT 1,
    quantity INTEGER NOT NULL DEFAULT 1,
    reference_price REAL NOT NULL DEFAULT 0,
    expenses REAL NOT NULL DEFAULT 0,
    selling_price REAL NOT NULL DEFAULT 0,
    added_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS product_photos (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    photo_code TEXT UNIQUE NOT NULL,
    image_data TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS shop_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS meta_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL DEFAULT '',
    user_picture TEXT NOT NULL DEFAULT '',
    user_access_token TEXT NOT NULL,
    pages_json TEXT NOT NULL DEFAULT '[]',
    selected_page_id TEXT NOT NULL DEFAULT '',
    selected_ig_id TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'regular',
    notes TEXT NOT NULL DEFAULT '',
    facebook_url TEXT NOT NULL DEFAULT '',
    instagram_url TEXT NOT NULL DEFAULT '',
    website_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS customer_purchases (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    product_id TEXT NOT NULL DEFAULT '',
    product_code TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0,
    total_price REAL NOT NULL DEFAULT 0,
    purchase_date TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'cash',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS customer_gallery (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'upload',
    source_url TEXT NOT NULL DEFAULT '',
    image_data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS customer_credit_transactions (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    tx_type TEXT NOT NULL DEFAULT 'loan',
    amount REAL NOT NULL DEFAULT 0,
    tx_date TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'cash',
    reference TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_customer_credit_tx_cust ON customer_credit_transactions(customer_id);

  CREATE TABLE IF NOT EXISTS sales_invoices (
    id TEXT PRIMARY KEY,
    invoice_number TEXT UNIQUE NOT NULL,
    product_id TEXT NOT NULL,
    product_code TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL,
    customer_id TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0,
    total_price REAL NOT NULL DEFAULT 0,
    purchase_price REAL NOT NULL DEFAULT 0,
    payment_method TEXT NOT NULL DEFAULT 'cash',
    sale_date TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_instruments (
    id TEXT PRIMARY KEY,
    instrument_type TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'incoming',
    party_role TEXT NOT NULL DEFAULT 'client',
    source_type TEXT NOT NULL DEFAULT 'manual',
    source_id TEXT NOT NULL DEFAULT '',
    invoice_id TEXT NOT NULL DEFAULT '',
    invoice_number TEXT NOT NULL DEFAULT '',
    bl_number TEXT NOT NULL DEFAULT '',
    customer_id TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    supplier_id TEXT NOT NULL DEFAULT '',
    supplier_name TEXT NOT NULL DEFAULT '',
    supplier_phone TEXT NOT NULL DEFAULT '',
    holder_name TEXT NOT NULL DEFAULT '',
    bank_name TEXT NOT NULL DEFAULT '',
    instrument_number TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL DEFAULT 0,
    receipt_date TEXT NOT NULL DEFAULT '',
    due_date TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_payment_instruments_due ON payment_instruments(due_date);
  CREATE INDEX IF NOT EXISTS idx_payment_instruments_receipt ON payment_instruments(receipt_date);
  CREATE INDEX IF NOT EXISTS idx_payment_instruments_invoice ON payment_instruments(invoice_id);

  CREATE TABLE IF NOT EXISTS product_history (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    quantity_delta INTEGER NOT NULL DEFAULT 0,
    quantity_after INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS warehouses (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    manager_name TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'artisan',
    notes TEXT NOT NULL DEFAULT '',
    facebook_url TEXT NOT NULL DEFAULT '',
    instagram_url TEXT NOT NULL DEFAULT '',
    website_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS supplier_purchases (
    id TEXT PRIMARY KEY,
    supplier_id TEXT NOT NULL,
    product_id TEXT NOT NULL DEFAULT '',
    product_code TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    warehouse_id TEXT NOT NULL DEFAULT '',
    warehouse_name TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_cost REAL NOT NULL DEFAULT 0,
    total_cost REAL NOT NULL DEFAULT 0,
    purchase_date TEXT NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'cash',
    payment_breakdown_json TEXT NOT NULL DEFAULT '[]',
    payment_details_json TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS supplier_gallery (
    id TEXT PRIMARY KEY,
    supplier_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'upload',
    source_url TEXT NOT NULL DEFAULT '',
    image_data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS inventory_adjustments (
    id TEXT PRIMARY KEY,
    reference_number TEXT UNIQUE NOT NULL,
    adjustment_type TEXT NOT NULL DEFAULT 'deduction',
    warehouse_id TEXT NOT NULL DEFAULT '',
    warehouse_name TEXT NOT NULL DEFAULT '',
    target_warehouse_id TEXT NOT NULL DEFAULT '',
    target_warehouse_name TEXT NOT NULL DEFAULT '',
    product_id TEXT NOT NULL,
    product_code TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    supplier_id TEXT NOT NULL DEFAULT '',
    supplier_name TEXT NOT NULL DEFAULT '',
    quantity_before INTEGER NOT NULL DEFAULT 0,
    quantity_delta INTEGER NOT NULL DEFAULT 0,
    quantity_after INTEGER NOT NULL DEFAULT 0,
    unit_cost REAL NOT NULL DEFAULT 0,
    total_value REAL NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    adjustment_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS purchase_orders (
    id TEXT PRIMARY KEY,
    bc_number TEXT UNIQUE NOT NULL,
    order_date TEXT NOT NULL,
    supplier_id TEXT NOT NULL DEFAULT '',
    supplier_name TEXT NOT NULL DEFAULT '',
    devis_number TEXT NOT NULL DEFAULT '',
    shipped_to TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL DEFAULT 'cash',
    items_json TEXT NOT NULL DEFAULT '[]',
    total_ht REAL NOT NULL DEFAULT 0,
    tva_rate REAL NOT NULL DEFAULT 20,
    tva_amount REAL NOT NULL DEFAULT 0,
    tax_extra REAL NOT NULL DEFAULT 0,
    shipping_handling REAL NOT NULL DEFAULT 0,
    other_amount REAL NOT NULL DEFAULT 0,
    total_ttc REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS entry_slips (
    id TEXT PRIMARY KEY,
    be_number TEXT UNIQUE NOT NULL,
    entry_date TEXT NOT NULL,
    supplier_id TEXT NOT NULL DEFAULT '',
    supplier_name TEXT NOT NULL DEFAULT '',
    devis_number TEXT NOT NULL DEFAULT '',
    bc_number TEXT NOT NULL DEFAULT '',
    warehouse_id TEXT NOT NULL DEFAULT '',
    warehouse_name TEXT NOT NULL DEFAULT '',
    product_id TEXT NOT NULL DEFAULT '',
    product_code TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_cost REAL NOT NULL DEFAULT 0,
    total_cost REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exit_slips (
    id TEXT PRIMARY KEY,
    bs_number TEXT UNIQUE NOT NULL,
    exit_date TEXT NOT NULL,
    bc_number TEXT NOT NULL DEFAULT '',
    source_warehouse_id TEXT NOT NULL DEFAULT '',
    source_warehouse_name TEXT NOT NULL DEFAULT '',
    target_warehouse_id TEXT NOT NULL DEFAULT '',
    target_warehouse_name TEXT NOT NULL DEFAULT '',
    client_label TEXT NOT NULL DEFAULT '',
    items_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cash_vouchers (
    id TEXT PRIMARY KEY,
    bcss_number TEXT UNIQUE NOT NULL,
    voucher_date TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'out',
    category TEXT NOT NULL DEFAULT 'other',
    items_json TEXT NOT NULL DEFAULT '[]',
    total_amount REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS credit_slips (
    id TEXT PRIMARY KEY,
    bcrt_number TEXT UNIQUE NOT NULL,
    slip_date TEXT NOT NULL,
    client_order_number TEXT NOT NULL DEFAULT '',
    customer_id TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    customer_address TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    items_json TEXT NOT NULL DEFAULT '[]',
    total_amount REAL NOT NULL DEFAULT 0,
    returned_amount REAL NOT NULL DEFAULT 0,
    converted_invoice_id TEXT NOT NULL DEFAULT '',
    converted_invoice_number TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sales_quotes (
    id TEXT PRIMARY KEY,
    quote_number TEXT UNIQUE NOT NULL,
    quote_date TEXT NOT NULL,
    customer_id TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    customer_address TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    items_json TEXT NOT NULL DEFAULT '[]',
    total_price REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS return_slips (
    id TEXT PRIMARY KEY,
    return_number TEXT UNIQUE NOT NULL,
    return_type TEXT NOT NULL DEFAULT 'retour',
    return_date TEXT NOT NULL,
    source_document_id TEXT NOT NULL DEFAULT '',
    source_document_number TEXT NOT NULL DEFAULT '',
    customer_id TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    customer_address TEXT NOT NULL DEFAULT '',
    customer_phone TEXT NOT NULL DEFAULT '',
    items_json TEXT NOT NULL DEFAULT '[]',
    total_amount REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS branches (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    manager_name TEXT NOT NULL DEFAULT '',
    warehouse_id TEXT NOT NULL DEFAULT '',
    warehouse_name TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT 'male',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    default_branch_id TEXT NOT NULL DEFAULT '',
    permissions_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    session_type TEXT NOT NULL,
    user_id TEXT NOT NULL DEFAULT '',
    user_name TEXT NOT NULL DEFAULT '',
    user_gender TEXT NOT NULL DEFAULT 'male',
    is_admin INTEGER NOT NULL DEFAULT 0,
    admin_unlocked INTEGER NOT NULL DEFAULT 0,
    active_branch_id TEXT NOT NULL DEFAULT '',
    active_branch_name TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    last_active_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shipping_slips (
    id TEXT PRIMARY KEY,
    shipping_number TEXT UNIQUE NOT NULL,
    shipping_method TEXT NOT NULL,
    carrier_details TEXT NOT NULL DEFAULT '',
    recipient_name TEXT NOT NULL DEFAULT '',
    recipient_address TEXT NOT NULL DEFAULT '',
    recipient_phone TEXT NOT NULL DEFAULT '',
    tracking_number TEXT NOT NULL DEFAULT '',
    product_id TEXT NOT NULL DEFAULT '',
    product_code TEXT NOT NULL DEFAULT '',
    product_name TEXT NOT NULL DEFAULT '',
    invoice_id TEXT NOT NULL DEFAULT '',
    bl_number TEXT NOT NULL DEFAULT '',
    include_qr_code INTEGER NOT NULL DEFAULT 1,
    qr_target_url TEXT NOT NULL DEFAULT '',
    ship_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sync_workspaces (
    workspace_id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL,
    secret_salt TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_device_name TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS security_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    ip_address TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    route_path TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    blocked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_security_events_created ON security_events(created_at DESC);

  CREATE TABLE IF NOT EXISTS vendor_licenses (
    install_id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL DEFAULT '',
    edition TEXT NOT NULL DEFAULT 'ALPHA',
    status TEXT NOT NULL DEFAULT 'trial',
    plan TEXT NOT NULL DEFAULT 'TRIAL',
    expires_at TEXT NOT NULL DEFAULT '',
    trial_days INTEGER NOT NULL DEFAULT 7,
    license_code TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const authSessionColumns = (
  db.prepare('PRAGMA table_info(auth_sessions)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!authSessionColumns.includes('ip_address')) {
  db.exec("ALTER TABLE auth_sessions ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''");
}
if (!authSessionColumns.includes('user_agent')) {
  db.exec("ALTER TABLE auth_sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT ''");
}
if (!authSessionColumns.includes('last_active_at')) {
  db.exec("ALTER TABLE auth_sessions ADD COLUMN last_active_at TEXT NOT NULL DEFAULT ''");
}

const productTableColumns = (
  db.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!productTableColumns.includes('supplier')) {
  db.exec("ALTER TABLE products ADD COLUMN supplier TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('qr_token')) {
  db.exec("ALTER TABLE products ADD COLUMN qr_token TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('category')) {
  db.exec("ALTER TABLE products ADD COLUMN category TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('color')) {
  db.exec("ALTER TABLE products ADD COLUMN color TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('warehouse_id')) {
  db.exec("ALTER TABLE products ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('warehouse_name')) {
  db.exec("ALTER TABLE products ADD COLUMN warehouse_name TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('supplier_id')) {
  db.exec("ALTER TABLE products ADD COLUMN supplier_id TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('name_fr')) {
  db.exec("ALTER TABLE products ADD COLUMN name_fr TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('name_ar')) {
  db.exec("ALTER TABLE products ADD COLUMN name_ar TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('description_fr')) {
  db.exec("ALTER TABLE products ADD COLUMN description_fr TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('description_ar')) {
  db.exec("ALTER TABLE products ADD COLUMN description_ar TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('category_fr')) {
  db.exec("ALTER TABLE products ADD COLUMN category_fr TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('category_ar')) {
  db.exec("ALTER TABLE products ADD COLUMN category_ar TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('color_fr')) {
  db.exec("ALTER TABLE products ADD COLUMN color_fr TEXT NOT NULL DEFAULT ''");
}
if (!productTableColumns.includes('color_ar')) {
  db.exec("ALTER TABLE products ADD COLUMN color_ar TEXT NOT NULL DEFAULT ''");
}
db.exec("UPDATE products SET qr_token = 'GA-QR-' || code WHERE qr_token = ''");

const salesInvoiceTableColumns = (
  db.prepare('PRAGMA table_info(sales_invoices)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!salesInvoiceTableColumns.includes('items_json')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]'");
}
if (!salesInvoiceTableColumns.includes('category')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN category TEXT NOT NULL DEFAULT ''");
}
if (!salesInvoiceTableColumns.includes('warehouse_id')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN warehouse_id TEXT NOT NULL DEFAULT ''");
}
if (!salesInvoiceTableColumns.includes('warehouse_name')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN warehouse_name TEXT NOT NULL DEFAULT ''");
}
if (!salesInvoiceTableColumns.includes('print_count')) {
  db.exec('ALTER TABLE sales_invoices ADD COLUMN print_count INTEGER NOT NULL DEFAULT 0');
}
if (!salesInvoiceTableColumns.includes('document_type')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN document_type TEXT NOT NULL DEFAULT 'facture'");
}
if (!salesInvoiceTableColumns.includes('bl_number')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN bl_number TEXT NOT NULL DEFAULT ''");
}
if (!salesInvoiceTableColumns.includes('payment_breakdown_json')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN payment_breakdown_json TEXT NOT NULL DEFAULT '[]'");
}
if (!salesInvoiceTableColumns.includes('customer_address')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN customer_address TEXT NOT NULL DEFAULT ''");
}
if (!salesInvoiceTableColumns.includes('converted_credit_slip_ids_json')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN converted_credit_slip_ids_json TEXT NOT NULL DEFAULT '[]'");
}
if (!salesInvoiceTableColumns.includes('payment_details_json')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN payment_details_json TEXT NOT NULL DEFAULT '{}'");
}
if (!salesInvoiceTableColumns.includes('payment_details_list_json')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN payment_details_list_json TEXT NOT NULL DEFAULT '[]'");
}
if (!salesInvoiceTableColumns.includes('card_details_json')) {
  db.exec("ALTER TABLE sales_invoices ADD COLUMN card_details_json TEXT NOT NULL DEFAULT '{}'");
}

const customerTableColumns = (
  db.prepare('PRAGMA table_info(customers)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!customerTableColumns.includes('facebook_url')) {
  db.exec("ALTER TABLE customers ADD COLUMN facebook_url TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('instagram_url')) {
  db.exec("ALTER TABLE customers ADD COLUMN instagram_url TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('website_url')) {
  db.exec("ALTER TABLE customers ADD COLUMN website_url TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('credit_enabled')) {
  db.exec('ALTER TABLE customers ADD COLUMN credit_enabled INTEGER NOT NULL DEFAULT 0');
}
if (!customerTableColumns.includes('credit_limit_mad')) {
  db.exec('ALTER TABLE customers ADD COLUMN credit_limit_mad REAL NOT NULL DEFAULT 0');
}
if (!customerTableColumns.includes('credit_alert_threshold_pct')) {
  db.exec('ALTER TABLE customers ADD COLUMN credit_alert_threshold_pct INTEGER NOT NULL DEFAULT 80');
}
if (!customerTableColumns.includes('credit_conditions')) {
  db.exec("ALTER TABLE customers ADD COLUMN credit_conditions TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('collateral_check_number')) {
  db.exec("ALTER TABLE customers ADD COLUMN collateral_check_number TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('collateral_bank_name')) {
  db.exec("ALTER TABLE customers ADD COLUMN collateral_bank_name TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('collateral_holder_name')) {
  db.exec("ALTER TABLE customers ADD COLUMN collateral_holder_name TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('collateral_amount_mad')) {
  db.exec('ALTER TABLE customers ADD COLUMN collateral_amount_mad REAL NOT NULL DEFAULT 0');
}
if (!customerTableColumns.includes('collateral_issue_date')) {
  db.exec("ALTER TABLE customers ADD COLUMN collateral_issue_date TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('collateral_due_date')) {
  db.exec("ALTER TABLE customers ADD COLUMN collateral_due_date TEXT NOT NULL DEFAULT ''");
}
if (!customerTableColumns.includes('collateral_notes')) {
  db.exec("ALTER TABLE customers ADD COLUMN collateral_notes TEXT NOT NULL DEFAULT ''");
}

const customerPurchaseColumns = (
  db.prepare('PRAGMA table_info(customer_purchases)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!customerPurchaseColumns.includes('credit_amount')) {
  db.exec('ALTER TABLE customer_purchases ADD COLUMN credit_amount REAL NOT NULL DEFAULT 0');
}
if (!customerPurchaseColumns.includes('card_details_json')) {
  db.exec("ALTER TABLE customer_purchases ADD COLUMN card_details_json TEXT NOT NULL DEFAULT '{}'");
}
if (!customerPurchaseColumns.includes('payment_breakdown_json')) {
  db.exec("ALTER TABLE customer_purchases ADD COLUMN payment_breakdown_json TEXT NOT NULL DEFAULT '[]'");
}
if (!customerPurchaseColumns.includes('payment_instruments_json')) {
  db.exec("ALTER TABLE customer_purchases ADD COLUMN payment_instruments_json TEXT NOT NULL DEFAULT '[]'");
}

const customerCreditTxColumns = (
  db.prepare('PRAGMA table_info(customer_credit_transactions)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!customerCreditTxColumns.includes('payment_instruments_json')) {
  db.exec("ALTER TABLE customer_credit_transactions ADD COLUMN payment_instruments_json TEXT NOT NULL DEFAULT '[]'");
}

const supplierPurchaseColumns = (
  db.prepare('PRAGMA table_info(supplier_purchases)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!supplierPurchaseColumns.includes('payment_breakdown_json')) {
  db.exec("ALTER TABLE supplier_purchases ADD COLUMN payment_breakdown_json TEXT NOT NULL DEFAULT '[]'");
}
if (!supplierPurchaseColumns.includes('payment_details_json')) {
  db.exec("ALTER TABLE supplier_purchases ADD COLUMN payment_details_json TEXT NOT NULL DEFAULT ''");
}
if (!supplierPurchaseColumns.includes('payment_instruments_json')) {
  db.exec("ALTER TABLE supplier_purchases ADD COLUMN payment_instruments_json TEXT NOT NULL DEFAULT '[]'");
}

const paymentInstrumentColumns = (
  db.prepare('PRAGMA table_info(payment_instruments)').all() as Array<{ name: string }>
).map((col) => col.name);
if (!paymentInstrumentColumns.includes('direction')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN direction TEXT NOT NULL DEFAULT 'incoming'");
}
if (!paymentInstrumentColumns.includes('party_role')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN party_role TEXT NOT NULL DEFAULT 'client'");
}
if (!paymentInstrumentColumns.includes('source_type')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN source_type TEXT NOT NULL DEFAULT 'manual'");
}
if (!paymentInstrumentColumns.includes('source_id')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN source_id TEXT NOT NULL DEFAULT ''");
}
if (!paymentInstrumentColumns.includes('supplier_id')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN supplier_id TEXT NOT NULL DEFAULT ''");
}
if (!paymentInstrumentColumns.includes('supplier_name')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN supplier_name TEXT NOT NULL DEFAULT ''");
}
if (!paymentInstrumentColumns.includes('supplier_phone')) {
  db.exec("ALTER TABLE payment_instruments ADD COLUMN supplier_phone TEXT NOT NULL DEFAULT ''");
}
db.exec('CREATE INDEX IF NOT EXISTS idx_payment_instruments_source ON payment_instruments(source_type, source_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_payment_instruments_direction ON payment_instruments(direction)');

const AUDIT_TABLES = [
  'products',
  'product_history',
  'sales_invoices',
  'payment_instruments',
  'inventory_adjustments',
  'purchase_orders',
  'entry_slips',
  'exit_slips',
  'cash_vouchers',
  'credit_slips',
  'sales_quotes',
  'return_slips',
  'customer_purchases',
  'customer_credit_transactions',
  'supplier_purchases',
  'shipping_slips',
] as const;

for (const table of AUDIT_TABLES) {
  const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (col) => col.name
  );
  if (!cols.includes('created_by_user_id')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN created_by_user_id TEXT NOT NULL DEFAULT ''`);
  }
  if (!cols.includes('created_by_user_name')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN created_by_user_name TEXT NOT NULL DEFAULT ''`);
  }
  if (!cols.includes('branch_id')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN branch_id TEXT NOT NULL DEFAULT ''`);
  }
  if (!cols.includes('branch_name')) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN branch_name TEXT NOT NULL DEFAULT ''`);
  }
}

interface AuditContext {
  authenticated: boolean;
  token: string;
  rawToken: string;
  userId: string;
  userName: string;
  gender: UserGender;
  branchId: string;
  branchName: string;
  isAdmin: boolean;
  adminUnlocked: boolean;
  permissions: UserPermissions | null;
}

const auditContextStorage = new AsyncLocalStorage<AuditContext>();

function getCurrentAudit(): AuditContext {
  return (
    auditContextStorage.getStore() || {
      authenticated: false,
      token: '',
      rawToken: '',
      userId: '',
      userName: '',
      gender: 'male',
      branchId: '',
      branchName: '',
      isAdmin: false,
      adminUnlocked: false,
      permissions: null,
    }
  );
}

function stampAudit(table: (typeof AUDIT_TABLES)[number], rowId: string): void {
  const audit = getCurrentAudit();
  if (!rowId) return;
  if (!audit.userId && !audit.userName && !audit.branchId && !audit.branchName) return;
  db.prepare(
    `UPDATE ${table}
     SET created_by_user_id = ?, created_by_user_name = ?, branch_id = ?, branch_name = ?
     WHERE id = ?`
  ).run(audit.userId || '', audit.userName || '', audit.branchId || '', audit.branchName || '', rowId);
}

function hashSecret(plain: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, 64).toString('hex');
  return { hash, salt };
}

function verifySecret(plain: string, expectedHash: string, salt: string): boolean {
  if (!plain || !expectedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeRecoveryAnswer(raw: string): string {
  return normalizeRecoveryAnswerShared(raw);
}

function generateRecoveryKeyCode(): string {
  return generateOfflineRecoveryKey();
}

function normalizeVendorPublicKeySync(rawInput: string): {
  gapub: string;
  fingerprint: string;
} | null {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;
  let spkiBuf: Buffer | null = null;
  try {
    const compact = stripInvisibleChars(raw);
    if (compact.toUpperCase().startsWith(VENDOR_PUB_PREFIX)) {
      const payload = compact.slice(VENDOR_PUB_PREFIX.length);
      if (!/^[A-Za-z0-9_-]+$/.test(payload)) return null;
      spkiBuf = Buffer.from(payload, 'base64url');
    } else if (/BEGINPUBLICKEY/i.test(compact)) {
      const pemBody = raw
        .replace(/-----BEGIN PUBLIC KEY-----/gi, '')
        .replace(/-----END PUBLIC KEY-----/gi, '')
        .replace(/\s+/g, '');
      if (!pemBody) return null;
      spkiBuf = Buffer.from(pemBody, 'base64');
    } else if (/^[A-Za-z0-9+/=]+$/.test(compact) && compact.length > 60) {
      spkiBuf = Buffer.from(compact, 'base64');
    } else if (/^[A-Za-z0-9_-]+$/.test(compact) && compact.length > 60) {
      spkiBuf = Buffer.from(compact, 'base64url');
    }
  } catch {
    return null;
  }
  if (!spkiBuf || spkiBuf.length < 64 || spkiBuf.length > 256) return null;
  try {
    const keyObj = crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });
    if (
      keyObj.asymmetricKeyType !== 'ec' ||
      keyObj.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
    ) {
      return null;
    }
    const canonicalDer = keyObj.export({ format: 'der', type: 'spki' }) as Buffer;
    const hexDigest = crypto.createHash('sha256').update(canonicalDer).digest('hex').toUpperCase();
    return {
      gapub: `${VENDOR_PUB_PREFIX}${canonicalDer.toString('base64url')}`,
      fingerprint: `SHA256:${hexDigest.slice(0, 12)}`,
    };
  } catch {
    return null;
  }
}

function getOrCreateInstallId(): string {
  const existing = sanitizeInstallId(getShopSetting('vendor_install_id'));
  if (existing) return existing;
  const created = generateInstallId();
  setShopSetting('vendor_install_id', created);
  return created;
}

function getEffectiveVendorEdition(): string {
  const saved = getShopSetting('vendor_edition').trim();
  return saved ? sanitizeEditionLabel(saved) : getEnvEditionLabel();
}

function getEffectiveVendorPublicKeyInfo(): {
  gapub: string;
  fingerprint: string;
  pinnedByEnv: boolean;
} {
  const pinnedRaw = getPinnedVendorPublicKeyRaw();
  if (pinnedRaw) {
    const parsedPinned = normalizeVendorPublicKeySync(pinnedRaw);
    if (parsedPinned) {
      return {
        gapub: parsedPinned.gapub,
        fingerprint: parsedPinned.fingerprint,
        pinnedByEnv: true,
      };
    }
  }
  const savedRaw = getShopSetting('vendor_recovery_public_key');
  const parsedSaved = normalizeVendorPublicKeySync(savedRaw);
  if (parsedSaved) {
    return {
      gapub: parsedSaved.gapub,
      fingerprint: parsedSaved.fingerprint,
      pinnedByEnv: false,
    };
  }
  return { gapub: '', fingerprint: '', pinnedByEnv: false };
}

function getShopSetting(key: string): string {
  const row = db.prepare('SELECT value FROM shop_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? '';
}

function setShopSetting(key: string, value: string): void {
  db.prepare('INSERT OR REPLACE INTO shop_settings (key, value) VALUES (?, ?)').run(key, value);
}

const LAN_PAIR_COOKIE_NAME = 'babsaida_lan_pair';

function getServerTombstones(): SyncDeletionTombstone[] {
  const raw = getShopSetting('sync_tombstones_json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return pruneAndMergeTombstones(parsed as SyncDeletionTombstone[], []);
  } catch {
    return [];
  }
}

function saveServerTombstones(list: SyncDeletionTombstone[]): SyncDeletionTombstone[] {
  const pruned = pruneAndMergeTombstones(list, []);
  setShopSetting('sync_tombstones_json', JSON.stringify(pruned));
  return pruned;
}

function appendServerTombstone(
  entity: string,
  id: string,
  deletedAt = new Date().toISOString()
): void {
  const cleanEntity = String(entity || '').trim();
  const cleanId = String(id || '').trim();
  if (!cleanEntity || !cleanId) return;
  const current = getServerTombstones();
  current.push({ entity: cleanEntity, id: cleanId, deletedAt });
  saveServerTombstones(current);
}

function parseCookieMap(cookieHeader: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function getOrCreateLanSyncToken(): string {
  const existing = getShopSetting('lan_sync_token').trim();
  if (existing.length >= 16) return existing;
  const next = crypto.randomBytes(24).toString('base64url');
  setShopSetting('lan_sync_token', next);
  return next;
}

function isValidLanTokenCandidate(candidate: string): boolean {
  const clean = String(candidate || '').trim();
  if (!clean) return false;
  const expected = getOrCreateLanSyncToken();
  return safeEqualStrings(clean, expected);
}

function extractLanSyncHeaderToken(req: Request): string {
  const raw = req.headers['x-sync-token'];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

function extractLanPairCookie(req: Request): string {
  const cookies = parseCookieMap(req.headers.cookie);
  return (cookies[LAN_PAIR_COOKIE_NAME] || '').trim();
}

function getLanIpv4Addresses(): string[] {
  const ifaces = os.networkInterfaces();
  const candidates: string[] = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && info.address && !info.address.startsWith('169.254.')) {
        if (!candidates.includes(info.address)) {
          candidates.push(info.address);
        }
      }
    }
  }
  candidates.sort((a, b) => {
    const score = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
    return score(a) - score(b) || a.localeCompare(b);
  });
  return candidates;
}

function isAdminConfigured(): boolean {
  const hash = getShopSetting('admin_password_hash');
  const salt = getShopSetting('admin_password_salt');
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  return Boolean((hash && salt) || envPass);
}

function verifyAdminPassword(candidate: string): boolean {
  const trimmed = String(candidate || '');
  if (!trimmed) return false;
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass && safeEqualStrings(trimmed, envPass)) return true;
  const hash = getShopSetting('admin_password_hash');
  const salt = getShopSetting('admin_password_salt');
  return verifySecret(trimmed, hash, salt);
}

function isMultiUserActive(): boolean {
  const cntRow = db
    .prepare('SELECT COUNT(*) as cnt FROM app_users WHERE is_active = 1')
    .get() as { cnt: number };
  return (Number(cntRow?.cnt) || 0) > 0;
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  maxFailedAttempts: 5,
  lockoutMinutes: 15,
  sessionIdleMinutes: 120,
  blockSuspiciousProbes: true,
  requireStrongPasswords: false,
};

function normalizeSecurityPolicy(raw: unknown): SecurityPolicy {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    maxFailedAttempts: clamp(obj.maxFailedAttempts, DEFAULT_SECURITY_POLICY.maxFailedAttempts, 3, 20),
    lockoutMinutes: clamp(obj.lockoutMinutes, DEFAULT_SECURITY_POLICY.lockoutMinutes, 1, 1440),
    sessionIdleMinutes: clamp(obj.sessionIdleMinutes, DEFAULT_SECURITY_POLICY.sessionIdleMinutes, 5, 1440),
    blockSuspiciousProbes:
      typeof obj.blockSuspiciousProbes === 'boolean'
        ? obj.blockSuspiciousProbes
        : DEFAULT_SECURITY_POLICY.blockSuspiciousProbes,
    requireStrongPasswords:
      typeof obj.requireStrongPasswords === 'boolean'
        ? obj.requireStrongPasswords
        : DEFAULT_SECURITY_POLICY.requireStrongPasswords,
  };
}

function getSecurityPolicy(): SecurityPolicy {
  const raw = getShopSetting('security_policy_json');
  if (!raw) return { ...DEFAULT_SECURITY_POLICY };
  try {
    return normalizeSecurityPolicy(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SECURITY_POLICY };
  }
}

function saveSecurityPolicy(policy: SecurityPolicy): SecurityPolicy {
  const normalized = normalizeSecurityPolicy(policy);
  setShopSetting('security_policy_json', JSON.stringify(normalized));
  return normalized;
}

function isPasswordStrongEnough(password: string, requireStrong: boolean): boolean {
  if (password.length < 4) return false;
  if (!requireStrong) return true;
  return password.length >= 8 && /[A-Za-z\u0600-\u06FF]/.test(password) && /\d/.test(password);
}

function getClientIp(req: Request): string {
  const raw = String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
  if (raw.startsWith('::ffff:')) return raw.slice(7);
  return raw || 'unknown';
}

function sanitizeUntrustedObject(
  input: unknown,
  onForbiddenKey?: () => void
): unknown {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeUntrustedObject(item, onForbiddenKey));
  }
  if (typeof input === 'object') {
    const src = input as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(src)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        onForbiddenKey?.();
        continue;
      }
      clean[key] = sanitizeUntrustedObject(src[key], onForbiddenKey);
    }
    return clean;
  }
  return input;
}

function resolveConfinedPath(baseDir: string, fileName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('PATH_TRAVERSAL_BLOCKED');
  }
  return resolvedTarget;
}

function logSecurityEvent(params: {
  eventType: string;
  severity: SecuritySeverity;
  ipAddress?: string;
  userAgent?: string;
  routePath?: string;
  username?: string;
  message: string;
  blocked?: boolean;
}): void {
  try {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO security_events (
        id, event_type, severity, ip_address, user_agent, route_path, username, message, blocked, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.eventType.slice(0, 64),
      params.severity,
      (params.ipAddress || '').slice(0, 64),
      (params.userAgent || '').slice(0, 200),
      (params.routePath || '').slice(0, 200),
      (params.username || '').slice(0, 120),
      params.message.slice(0, 400),
      params.blocked ? 1 : 0,
      createdAt
    );
    db.prepare(
      `DELETE FROM security_events WHERE id NOT IN (
        SELECT id FROM security_events ORDER BY created_at DESC LIMIT 500
      )`
    ).run();
  } catch {
    // Never break request lifecycle if security logging fails
  }
}

function generateNextBranchCode(): string {
  const rows = db.prepare("SELECT code FROM branches WHERE code LIKE 'SUC%'").all() as Array<{
    code: string;
  }>;
  let maxNum = 0;
  for (const row of rows) {
    const suffix = row.code.slice(3);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number.parseInt(suffix, 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }
  return `SUC${String(maxNum + 1).padStart(4, '0')}`;
}

function mapBranchRow(row: BranchRow): Branch {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    address: row.address || '',
    phone: row.phone || '',
    managerName: row.manager_name || '',
    warehouseId: row.warehouse_id || '',
    warehouseName: row.warehouse_name || '',
    notes: row.notes || '',
    isActive: Boolean(row.is_active),
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAppUserRow(row: AppUserRow) {
  let parsedPerms: unknown = null;
  try {
    parsedPerms = JSON.parse(row.permissions_json || '{}');
  } catch {
    parsedPerms = null;
  }
  const isAdmin = Boolean(row.is_admin);
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    gender: (row.gender === 'female' ? 'female' : 'male') as UserGender,
    isAdmin,
    isActive: Boolean(row.is_active),
    defaultBranchId: row.default_branch_id || '',
    permissions: normalizeUserPermissions(parsedPerms, isAdmin),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface CustomerRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  category: string;
  notes: string;
  facebook_url: string;
  instagram_url: string;
  website_url: string;
  credit_enabled: number;
  credit_limit_mad: number;
  credit_alert_threshold_pct: number;
  credit_conditions: string;
  collateral_check_number: string;
  collateral_bank_name: string;
  collateral_holder_name: string;
  collateral_amount_mad: number;
  collateral_issue_date: string;
  collateral_due_date: string;
  collateral_notes: string;
  created_at: string;
  updated_at: string;
}

interface CustomerPurchaseRow {
  id: string;
  customer_id: string;
  product_id: string;
  product_code: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  credit_amount: number;
  purchase_date: string;
  payment_method: string;
  payment_breakdown_json?: string;
  payment_instruments_json?: string;
  card_details_json?: string;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface CustomerGalleryRow {
  id: string;
  customer_id: string;
  title: string;
  source: string;
  source_url: string;
  image_data: string;
  created_at: string;
}

interface CustomerCreditTransactionRow {
  id: string;
  customer_id: string;
  tx_type: string;
  amount: number;
  tx_date: string;
  payment_method: string;
  payment_instruments_json?: string;
  reference: string;
  notes: string;
  created_at: string;
  created_by_user_id?: string;
  created_by_user_name?: string;
  branch_id?: string;
  branch_name?: string;
}

interface StoredMetaPage {
  id: string;
  name: string;
  accessToken: string;
  pictureUrl?: string;
  igAccount?: {
    id: string;
    username: string;
    name?: string;
    profilePictureUrl?: string;
  };
}

interface MetaConnectionRow {
  id: string;
  user_id: string;
  user_name: string;
  user_picture: string;
  user_access_token: string;
  pages_json: string;
  selected_page_id: string;
  selected_ig_id: string;
  updated_at: string;
}

const tempMediaStore = new Map<
  string,
  { buffer: Buffer; mimeType: string; expiresAt: number }
>();

function pruneTempMedia(): void {
  const now = Date.now();
  for (const [token, entry] of tempMediaStore.entries()) {
    if (entry.expiresAt <= now) {
      tempMediaStore.delete(token);
    }
  }
  while (tempMediaStore.size >= 40) {
    const oldestKey = tempMediaStore.keys().next().value;
    if (!oldestKey) break;
    tempMediaStore.delete(oldestKey);
  }
}

function getBaseAppUrl(req?: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  if (req) {
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = rawProto === 'https' ? 'https' : 'http';
    const rawHost = String(req.get('host') || 'localhost:3000').trim();
    const host = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}

function decodeDataUrlToBuffer(dataUrl: string): { buffer: Buffer; mimeType: string } | null {
  const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/s.exec(dataUrl.trim());
  if (!match) return null;
  return {
    mimeType: match[1].trim(),
    buffer: Buffer.from(match[2], 'base64'),
  };
}

const DEFAULT_RATES_FROM_MAD: Record<string, number> = {
  MAD: 1,
  DH: 1,
  USD: 0.1,
  EUR: 0.1,
  TND: 0.3,
  DZD: 13.5,
};

async function getActiveRatesFromMad(): Promise<Record<string, number>> {
  return { ...DEFAULT_RATES_FROM_MAD };
}

function convertServerAmountFromMad(
  amountInMad: number,
  targetCurrency: string,
  rates: Record<string, number>
): number {
  const code = (targetCurrency || 'MAD').toUpperCase();
  const rate = rates[code] ?? DEFAULT_RATES_FROM_MAD[code] ?? 1;
  return Math.round((Number(amountInMad) || 0) * rate * 100) / 100;
}

function extractPrefixLetter(name: string): string {
  const normalized = name.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const match = normalized.match(/[A-Za-z0-9\u0600-\u06FF]/);
  if (!match) return 'A';
  const char = match[0];
  return /[a-z]/.test(char) ? char.toUpperCase() : char;
}

function generateNextProductCode(name: string, excludeProductId?: string): string {
  const prefix = extractPrefixLetter(name);
  const rows = db
    .prepare('SELECT id, code FROM products WHERE code LIKE ?')
    .all(`${prefix}%`) as Array<{ id: string; code: string }>;

  let maxNum = 0;
  for (const row of rows) {
    if (excludeProductId && row.id === excludeProductId) continue;
    const suffix = row.code.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number.parseInt(suffix, 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }
  const nextNum = maxNum + 1;
  return `${prefix}${String(nextNum).padStart(4, '0')}`;
}

function buildPhotoCode(productCode: string, index: number): string {
  return index === 0 ? productCode : `${productCode}-${index + 1}`;
}

function seedInitialData(): void {
  const seededFlag = db
    .prepare("SELECT value FROM shop_settings WHERE key = 'seeded'")
    .get() as { value: string } | undefined;

  if (seededFlag?.value === '1') return;

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as { cnt: number };
  if (countRow.cnt > 0) {
    db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('seeded', '1')").run();
    return;
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const initialItems = [
    {
      name: 'Lanterne Fassi en Cuivre Cisélé',
      description:
        "Lanterne octogonale ancienne en laiton et cuivre ajouré à motifs géométriques traditionnels de Fès, patine authentique d'époque.",
      supplier: 'Atelier Dinanderie Fès',
      lengthCm: 28,
      widthCm: 28,
      heightCm: 62,
      thicknessCm: 0.4,
      piecesCount: 1,
      quantity: 2,
      referencePrice: 1800,
      expenses: 250,
      sellingPrice: 3200,
      addedDate: today,
      image: '/src/assets/images/antique_copper_lantern_1794787509666.jpg',
    },
    {
      name: 'Coffre Berbère en Bois de Cèdre Sculpté',
      description:
        'Coffre de mariage ancien du Moyen-Atlas en bois de cèdre massif sculpté à la main, ferrures et moraillon en laiton oxydé.',
      supplier: 'Artisanat Moyen-Atlas',
      lengthCm: 94,
      widthCm: 48,
      heightCm: 52,
      thicknessCm: 2.5,
      piecesCount: 1,
      quantity: 1,
      referencePrice: 4500,
      expenses: 600,
      sellingPrice: 7800,
      addedDate: today,
      image: '/src/assets/images/antique_berber_chest_1794787509355.jpg',
    },
    {
      name: 'Plat Ancien en Céramique de Fès',
      description:
        'Grand plat décoratif ancien de Fès émaillé vert émeraude et bleu de cobalt, motif floral étoilé peint à la main.',
      supplier: 'Poterie Traditionnelle Fès',
      lengthCm: 42,
      widthCm: 42,
      heightCm: 8,
      thicknessCm: 1.2,
      piecesCount: 1,
      quantity: 3,
      referencePrice: 950,
      expenses: 120,
      sellingPrice: 1750,
      addedDate: today,
      image: '/src/assets/images/antique_fez_ceramic_1794787509914.jpg',
    },
    {
      name: 'Service à Thé Royal en Argent Ciselé',
      description:
        "Théière ancienne gravée à la main sur plateau circulaire ciselé en maillechort argenté, accompagnée de son sucrier d'époque.",
      supplier: 'Orfèvrerie Bab Guissa',
      lengthCm: 46,
      widthCm: 46,
      heightCm: 29,
      thicknessCm: 0.3,
      piecesCount: 3,
      quantity: 1,
      referencePrice: 2600,
      expenses: 300,
      sellingPrice: 4600,
      addedDate: today,
      image: '/src/assets/images/antique_silver_tea_service_1794787510384.jpg',
    },
  ];

  const insertProduct = db.prepare(`
    INSERT INTO products (
      id, code, qr_token, name, description, supplier,
      length_cm, width_cm, height_cm, thickness_cm, pieces_count,
      quantity, reference_price, expenses, selling_price,
      added_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPhoto = db.prepare(`
    INSERT INTO product_photos (id, product_id, photo_code, image_data, sort_order, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertHistory = db.prepare(`
    INSERT INTO product_history (id, product_id, event_type, summary, details, quantity_delta, quantity_after, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const transaction = db.transaction(() => {
    for (const item of initialItems) {
      const id = crypto.randomUUID();
      const code = generateNextProductCode(item.name);
      const qrToken = `GA-QR-${code}`;
      insertProduct.run(
        id,
        code,
        qrToken,
        item.name,
        item.description,
        item.supplier,
        item.lengthCm,
        item.widthCm,
        item.heightCm,
        item.thicknessCm,
        item.piecesCount,
        item.quantity,
        item.referencePrice,
        item.expenses,
        item.sellingPrice,
        item.addedDate,
        now,
        now
      );
      insertPhoto.run(crypto.randomUUID(), id, buildPhotoCode(code, 0), item.image, 0, now);
      insertHistory.run(
        crypto.randomUUID(),
        id,
        'created',
        `Fiche créée (${code})`,
        item.supplier ? `Fournisseur: ${item.supplier}` : '',
        item.quantity,
        item.quantity,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('seeded', '1')").run();
    db.prepare("INSERT OR IGNORE INTO shop_settings (key, value) VALUES ('currency', 'MAD')").run();
    db.prepare("INSERT OR IGNORE INTO shop_settings (key, value) VALUES ('custom_logo', '')").run();
    db.prepare("INSERT OR IGNORE INTO shop_settings (key, value) VALUES ('store_name', '')").run();
    db.prepare("INSERT OR IGNORE INTO shop_settings (key, value) VALUES ('whatsapp_phone', '')").run();
    db.prepare("INSERT OR IGNORE INTO shop_settings (key, value) VALUES ('public_app_url', '')").run();
  });

  transaction();
}

seedInitialData();

function backfillInitialProductHistory(): void {
  const existingProducts = db.prepare('SELECT * FROM products').all() as ProductRow[];
  const countStmt = db.prepare('SELECT COUNT(*) as cnt FROM product_history WHERE product_id = ?');
  const insertHist = db.prepare(
    `INSERT INTO product_history (id, product_id, event_type, summary, details, quantity_delta, quantity_after, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const row of existingProducts) {
    const cnt = (countStmt.get(row.id) as { cnt: number }).cnt;
    if (cnt === 0) {
      insertHist.run(
        crypto.randomUUID(),
        row.id,
        'created',
        `Fiche initialisée (${row.code})`,
        row.supplier ? `Fournisseur: ${row.supplier}` : '',
        row.quantity,
        row.quantity,
        row.created_at || new Date().toISOString()
      );
    }
  }
}

backfillInitialProductHistory();

function backfillBilingualProducts(): void {
  const rows = db.prepare('SELECT * FROM products').all() as ProductRow[];
  const updateStmt = db.prepare(
    `UPDATE products SET
      name_fr = ?,
      name_ar = ?,
      description_fr = ?,
      description_ar = ?,
      category_fr = ?,
      category_ar = ?,
      color_fr = ?,
      color_ar = ?
     WHERE id = ?`
  );
  const tx = db.transaction(() => {
    for (const row of rows) {
      const needsName = !row.name_fr || !row.name_ar;
      const needsDesc = Boolean(row.description) && (!row.description_fr || !row.description_ar);
      const needsCat = Boolean(row.category) && (!row.category_fr || !row.category_ar);
      const needsColor = Boolean(row.color) && (!row.color_fr || !row.color_ar);
      if (!needsName && !needsDesc && !needsCat && !needsColor) continue;

      const populated = populateBilingualProductFields({
        name: row.name || '',
        nameFr: row.name_fr || '',
        nameAr: row.name_ar || '',
        description: row.description || '',
        descriptionFr: row.description_fr || '',
        descriptionAr: row.description_ar || '',
        category: row.category || '',
        categoryFr: row.category_fr || '',
        categoryAr: row.category_ar || '',
        color: row.color || '',
        colorFr: row.color_fr || '',
        colorAr: row.color_ar || '',
        sellingPrice: row.selling_price || 0,
      });

      updateStmt.run(
        populated.nameFr || '',
        populated.nameAr || '',
        populated.descriptionFr || '',
        populated.descriptionAr || '',
        populated.categoryFr || '',
        populated.categoryAr || '',
        populated.colorFr || '',
        populated.colorAr || '',
        row.id
      );
    }
  });
  tx();
}

backfillBilingualProducts();

function logProductHistory(
  productId: string,
  eventType: string,
  summary: string,
  details: string,
  quantityDelta: number,
  quantityAfter: number,
  createdAt = new Date().toISOString()
): void {
  const audit = getCurrentAudit();
  db.prepare(
    `INSERT INTO product_history (
      id, product_id, event_type, summary, details, quantity_delta, quantity_after, created_at,
      created_by_user_id, created_by_user_name, branch_id, branch_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    productId,
    eventType,
    summary,
    details,
    quantityDelta,
    quantityAfter,
    createdAt,
    audit.userId || '',
    audit.userName || '',
    audit.branchId || '',
    audit.branchName || ''
  );
}

function ensureDefaultWarehouse(): WarehouseRow {
  const existingDefault = db
    .prepare('SELECT * FROM warehouses WHERE is_default = 1 LIMIT 1')
    .get() as WarehouseRow | undefined;
  if (existingDefault) return existingDefault;

  const first = db.prepare('SELECT * FROM warehouses ORDER BY created_at ASC LIMIT 1').get() as
    | WarehouseRow
    | undefined;
  if (first) {
    db.prepare('UPDATE warehouses SET is_default = 1 WHERE id = ?').run(first.id);
    return { ...first, is_default: 1 };
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO warehouses (
      id, code, name, location, address, phone, manager_name, notes, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, 'WH0001', 'Magasin Principal', 'Fès', '', '', '', '', now, now);

  return db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id) as WarehouseRow;
}

function ensureDefaultBranch(): BranchRow {
  const existingDefault = db
    .prepare('SELECT * FROM branches WHERE is_default = 1 AND is_active = 1 LIMIT 1')
    .get() as BranchRow | undefined;
  if (existingDefault) return existingDefault;

  const anyActive = db
    .prepare('SELECT * FROM branches WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1')
    .get() as BranchRow | undefined;
  if (anyActive) {
    db.prepare('UPDATE branches SET is_default = 1 WHERE id = ?').run(anyActive.id);
    return { ...anyActive, is_default: 1 };
  }

  const anyBranch = db.prepare('SELECT * FROM branches ORDER BY created_at ASC LIMIT 1').get() as
    | BranchRow
    | undefined;
  if (anyBranch) {
    db.prepare('UPDATE branches SET is_default = 1, is_active = 1 WHERE id = ?').run(anyBranch.id);
    return { ...anyBranch, is_default: 1, is_active: 1 };
  }

  const wh = ensureDefaultWarehouse();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO branches (
      id, code, name, address, phone, manager_name, warehouse_id, warehouse_name,
      notes, is_active, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`
  ).run(id, 'SUC0001', 'Succursale Principale', wh.address || '', wh.phone || '', wh.manager_name || '', wh.id, wh.name, '', now, now);
  return db.prepare('SELECT * FROM branches WHERE id = ?').get(id) as BranchRow;
}

const defaultWh = ensureDefaultWarehouse();
ensureDefaultBranch();
db.prepare("UPDATE products SET warehouse_id = ?, warehouse_name = ? WHERE warehouse_id = ''").run(
  defaultWh.id,
  defaultWh.name
);

function generateNextInvoiceNumber(dateStr?: string): string {
  const rows = db
    .prepare("SELECT invoice_number FROM sales_invoices WHERE invoice_number LIKE 'FAC%'")
    .all() as Array<{ invoice_number: string }>;
  return generateMonthlyDocNumber(
    'FAC',
    rows.map((r) => r.invoice_number),
    dateStr
  );
}

function getNextBlSeq(dateStr?: string): number {
  const row = db
    .prepare("SELECT value FROM shop_settings WHERE key = 'next_bl_seq'")
    .get() as { value: string } | undefined;
  const parsed = row ? Number.parseInt(row.value, 10) : NaN;
  if (Number.isFinite(parsed) && parsed >= 1) {
    return parsed;
  }
  const yymm = getYYMM(dateStr);
  const existing = db
    .prepare("SELECT invoice_number, bl_number FROM sales_invoices WHERE invoice_number LIKE 'BL%' OR bl_number LIKE 'BL%'")
    .all() as Array<{ invoice_number: string; bl_number: string }>;
  let maxNum = 0;
  for (const r of existing) {
    for (const candidate of [r.invoice_number, r.bl_number]) {
      if (!candidate) continue;
      if (candidate.startsWith(`BL${yymm}`)) {
        const n = extractSeqFromMonthlyNumber(candidate, 'BL');
        if (n && n > maxNum) maxNum = n;
      } else if (candidate.startsWith('BL-')) {
        const suffix = candidate.slice(3);
        if (/^\d+$/.test(suffix)) {
          const n = Number.parseInt(suffix, 10);
          if (n > maxNum) maxNum = n;
        }
      }
    }
  }
  return maxNum + 1;
}

function setNextBlSeq(seq: number): number {
  const clean = Math.max(1, Math.floor(Number(seq) || 1));
  db.prepare(
    "INSERT INTO shop_settings (key, value) VALUES ('next_bl_seq', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(String(clean));
  return clean;
}

function formatBlNumber(seq: number, dateStr?: string): string {
  return `BL${getYYMM(dateStr)}${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`;
}

function parseBlSequenceInput(raw: string | number | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string') {
    return extractSeqFromMonthlyNumber(raw, 'BL');
  }
  return null;
}

function allocateNextBlNumber(
  preferredBlOrSeq?: string | number,
  dateStr?: string
): { blNumber: string; nextSeq: number } {
  const startSeq = parseBlSequenceInput(preferredBlOrSeq) ?? getNextBlSeq(dateStr);
  let candidateSeq = startSeq;
  while (true) {
    const candidate = formatBlNumber(candidateSeq, dateStr);
    const conflict = db
      .prepare('SELECT id FROM sales_invoices WHERE invoice_number = ? OR bl_number = ?')
      .get(candidate, candidate) as { id: string } | undefined;
    if (!conflict) {
      setNextBlSeq(candidateSeq + 1);
      return { blNumber: candidate, nextSeq: candidateSeq + 1 };
    }
    candidateSeq += 1;
  }
}

function generateNextBcNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT bc_number FROM purchase_orders').all() as Array<{ bc_number: string }>;
  return generateMonthlyDocNumber('BC', rows.map((r) => r.bc_number), dateStr);
}

function generateNextBeNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT be_number FROM entry_slips').all() as Array<{ be_number: string }>;
  return generateMonthlyDocNumber('BE', rows.map((r) => r.be_number), dateStr);
}

function generateNextBsNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT bs_number FROM exit_slips').all() as Array<{ bs_number: string }>;
  return generateMonthlyDocNumber('BS', rows.map((r) => r.bs_number), dateStr);
}

function generateNextBcssNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT bcss_number FROM cash_vouchers').all() as Array<{ bcss_number: string }>;
  return generateMonthlyDocNumber('BCSS', rows.map((r) => r.bcss_number), dateStr);
}

function generateNextBcrtNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT bcrt_number FROM credit_slips').all() as Array<{ bcrt_number: string }>;
  return generateMonthlyDocNumber('BCRT', rows.map((r) => r.bcrt_number), dateStr);
}

function generateNextQuoteNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT quote_number FROM sales_quotes').all() as Array<{ quote_number: string }>;
  return generateMonthlyDocNumber('D', rows.map((r) => r.quote_number), dateStr);
}

function generateNextReturnNumber(
  returnType: 'retour' | 'retour_credit' | 'avoir',
  dateStr?: string
): string {
  const prefix = returnType === 'retour_credit' ? 'BRC' : returnType === 'avoir' ? 'BAV' : 'BR';
  const rows = db
    .prepare('SELECT return_number FROM return_slips WHERE return_type = ?')
    .all(returnType) as Array<{ return_number: string }>;
  return generateMonthlyDocNumber(prefix, rows.map((r) => r.return_number), dateStr);
}

function generateNextShippingNumber(dateStr?: string): string {
  const rows = db.prepare('SELECT shipping_number FROM shipping_slips').all() as Array<{
    shipping_number: string;
  }>;
  return generateMonthlyDocNumber('EXP', rows.map((r) => r.shipping_number), dateStr);
}

function generateNextWarehouseCode(): string {
  const rows = db.prepare("SELECT code FROM warehouses WHERE code LIKE 'WH%'").all() as Array<{ code: string }>;
  let maxNum = 0;
  for (const row of rows) {
    const suffix = row.code.slice(2);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number.parseInt(suffix, 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }
  return `WH${String(maxNum + 1).padStart(4, '0')}`;
}

function generateNextSupplierCode(): string {
  const rows = db.prepare("SELECT code FROM suppliers WHERE code LIKE 'FR%'").all() as Array<{ code: string }>;
  let maxNum = 0;
  for (const row of rows) {
    const suffix = row.code.slice(2);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number.parseInt(suffix, 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }
  return `FR${String(maxNum + 1).padStart(4, '0')}`;
}

function generateNextAdjustmentRef(): string {
  const rows = db
    .prepare("SELECT reference_number FROM inventory_adjustments WHERE reference_number LIKE 'ADJ-%'")
    .all() as Array<{ reference_number: string }>;
  let maxNum = 0;
  for (const row of rows) {
    const suffix = row.reference_number.slice(4);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number.parseInt(suffix, 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }
  return `ADJ-${String(maxNum + 1).padStart(4, '0')}`;
}

function mapWarehouseRow(row: WarehouseRow) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    location: row.location || '',
    address: row.address || '',
    phone: row.phone || '',
    managerName: row.manager_name || '',
    notes: row.notes || '',
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSuppliersWithPurchases(rows: SupplierRow[]) {
  const purchaseStmt = db.prepare(
    'SELECT * FROM supplier_purchases WHERE supplier_id = ? ORDER BY purchase_date DESC, created_at DESC'
  );
  const galleryStmt = db.prepare(
    'SELECT * FROM supplier_gallery WHERE supplier_id = ? ORDER BY created_at DESC'
  );
  return rows.map((row) => {
    const purchases = (purchaseStmt.all(row.id) as SupplierPurchaseRow[]).map((p) => {
      const paymentBreakdown = parsePaymentBreakdownJson(p.payment_breakdown_json);
      const paymentDetails = parseSupplierPaymentDetailsJson(
        p.payment_details_json,
        p.payment_method
      );
      const paymentInstruments = sanitizeServerInstrumentInputs(
        safeParseJsonArray(p.payment_instruments_json)
      );
      return {
        id: p.id,
        supplierId: p.supplier_id,
        productId: p.product_id || '',
        productCode: p.product_code,
        productName: p.product_name,
        category: p.category || '',
        warehouseId: p.warehouse_id || '',
        warehouseName: p.warehouse_name || '',
        quantity: p.quantity,
        unitCost: p.unit_cost,
        totalCost: p.total_cost,
        purchaseDate: p.purchase_date,
        paymentMethod: p.payment_method || 'cash',
        ...(paymentBreakdown.length > 0 ? { paymentBreakdown } : {}),
        ...(paymentDetails ? { paymentDetails } : {}),
        ...(paymentInstruments.length > 0 ? { paymentInstruments } : {}),
        notes: p.notes || '',
        createdAt: p.created_at,
        createdByUserId: p.created_by_user_id || '',
        createdByUserName: p.created_by_user_name || '',
        branchId: p.branch_id || '',
        branchName: p.branch_name || '',
      };
    });
    const gallery = (galleryStmt.all(row.id) as SupplierGalleryRow[]).map((g) => ({
      id: g.id,
      supplierId: g.supplier_id,
      title: g.title || '',
      source: g.source || 'upload',
      sourceUrl: g.source_url || '',
      imageData: g.image_data,
      createdAt: g.created_at,
    }));
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      phone: row.phone || '',
      address: row.address || '',
      city: row.city || '',
      category: row.category || 'artisan',
      notes: row.notes || '',
      facebookUrl: row.facebook_url || '',
      instagramUrl: row.instagram_url || '',
      websiteUrl: row.website_url || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      purchases,
      gallery,
    };
  });
}

function getSupplierSummary() {
  const suppliersCount = (db.prepare('SELECT COUNT(*) as cnt FROM suppliers').get() as { cnt: number }).cnt;
  const stats = db
    .prepare(
      'SELECT COUNT(*) as totalPurchases, COALESCE(SUM(total_cost), 0) as totalSpent FROM supplier_purchases'
    )
    .get() as { totalPurchases: number; totalSpent: number };
  return {
    totalSuppliers: suppliersCount,
    totalPurchases: Number(stats.totalPurchases) || 0,
    totalSpentMad: Number(stats.totalSpent) || 0,
  };
}

function mapAdjustmentRow(row: InventoryAdjustmentRow) {
  return {
    id: row.id,
    referenceNumber: row.reference_number,
    adjustmentType: row.adjustment_type || 'deduction',
    warehouseId: row.warehouse_id || '',
    warehouseName: row.warehouse_name || '',
    targetWarehouseId: row.target_warehouse_id || '',
    targetWarehouseName: row.target_warehouse_name || '',
    productId: row.product_id,
    productCode: row.product_code || '',
    productName: row.product_name,
    category: row.category || '',
    color: row.color || '',
    supplierId: row.supplier_id || '',
    supplierName: row.supplier_name || '',
    quantityBefore: Number(row.quantity_before) || 0,
    quantityDelta: Number(row.quantity_delta) || 0,
    quantityAfter: Number(row.quantity_after) || 0,
    unitCost: Number(row.unit_cost) || 0,
    totalValue: Number(row.total_value) || 0,
    reason: row.reason || '',
    notes: row.notes || '',
    adjustmentDate: row.adjustment_date,
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function parseInvoiceItemsJson(row: SalesInvoiceRow): SalesInvoiceItem[] {
  if (row.items_json && row.items_json.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(row.items_json) as SalesInvoiceItem[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // fallback below
    }
  }
  return [
    {
      productId: row.product_id,
      productCode: row.product_code,
      productName: row.product_name,
      category: row.category || '',
      warehouseId: row.warehouse_id || '',
      warehouseName: row.warehouse_name || '',
      quantity: Number(row.quantity) || 1,
      unitPrice: Number(row.unit_price) || 0,
      totalPrice: Number(row.total_price) || 0,
      purchasePrice: Number(row.purchase_price) || 0,
    },
  ];
}

const SERVER_TRANSFER_OR_AGENCY_METHODS = new Set([
  'wafacash',
  'cashplus',
  'chaabicash',
  'baridcash',
  'damancash',
  'transfer',
]);

function sanitizeServerPaymentDetails(
  raw: unknown,
  fallbackMethod?: string
): PaymentTransferDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const name = (
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name
      : typeof obj.fullName === 'string'
      ? obj.fullName
      : ''
  )
    .trim()
    .slice(0, 160);
  const address = (typeof obj.address === 'string' ? obj.address : '').trim().slice(0, 240);
  const phone = (typeof obj.phone === 'string' ? obj.phone : '').trim().slice(0, 64);
  const depositNumber = (
    typeof obj.depositNumber === 'string' && obj.depositNumber.trim()
      ? obj.depositNumber
      : typeof obj.referenceNumber === 'string'
      ? obj.referenceNumber
      : ''
  )
    .trim()
    .slice(0, 128);
  const methodCandidate =
    typeof obj.method === 'string' && SERVER_TRANSFER_OR_AGENCY_METHODS.has(obj.method)
      ? obj.method
      : fallbackMethod && SERVER_TRANSFER_OR_AGENCY_METHODS.has(fallbackMethod)
      ? fallbackMethod
      : undefined;

  if (!name && !address && !phone && !depositNumber) return undefined;
  return {
    ...(methodCandidate ? { method: methodCandidate as PaymentTransferDetails['method'] } : {}),
    name,
    fullName: name,
    address,
    phone,
    depositNumber,
  };
}

function isServerTransferDetailsComplete(details?: PaymentTransferDetails | null): boolean {
  if (!details) return false;
  return Boolean(
    details.name.trim() &&
      details.address.trim() &&
      details.phone.trim() &&
      details.depositNumber.trim()
  );
}

function parseSupplierPaymentDetailsJson(
  rawJson: string | undefined,
  fallbackMethod?: string
): PaymentTransferDetails | undefined {
  if (!rawJson || !rawJson.trim().startsWith('{')) return undefined;
  try {
    return sanitizeServerPaymentDetails(JSON.parse(rawJson), fallbackMethod);
  } catch {
    return undefined;
  }
}

function parsePaymentBreakdownJson(
  rawJson: string | undefined
): Array<{
  method: string;
  amount: number;
  cardDetails?: ServerCardTerminalDetails;
  transferDetails?: PaymentTransferDetails;
}> {
  if (!rawJson || !rawJson.trim().startsWith('[')) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.method === 'string' && Number.isFinite(Number(x.amount)))
      .map((x) => {
        const method = String(x.method);
        const cardDetails = method === 'card' ? sanitizeCardDetailsServer(x.cardDetails) : undefined;
        const transferDetails = SERVER_TRANSFER_OR_AGENCY_METHODS.has(method)
          ? sanitizeServerPaymentDetails(x.transferDetails, method)
          : undefined;
        return {
          method,
          amount: Math.round(Number(x.amount) * 100) / 100,
          ...(cardDetails ? { cardDetails } : {}),
          ...(transferDetails ? { transferDetails } : {}),
        };
      });
  } catch {
    return [];
  }
}

function parseStringArrayJson(rawJson: string | undefined): string[] {
  if (!rawJson || !rawJson.trim().startsWith('[')) return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

function safeParseJsonArray<T>(rawJson: string | undefined): T[] {
  if (!rawJson || !rawJson.trim().startsWith('[')) return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parsePaymentDetailsJson(rawJson: string | undefined): TransferPaymentDetails | undefined {
  if (!rawJson || !rawJson.trim().startsWith('{')) return undefined;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return undefined;
    const hasValues = ['fullName', 'name', 'address', 'phone', 'depositNumber', 'bankName', 'referenceNumber', 'notes'].some(
      (k) => typeof parsed[k] === 'string' && String(parsed[k]).trim().length > 0
    );
    if (!hasValues) return undefined;
    const rawMethod = typeof parsed.method === 'string' ? parsed.method : typeof parsed.provider === 'string' ? parsed.provider : 'transfer';
    return {
      method: rawMethod as TransferPaymentDetails['method'],
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : typeof parsed.name === 'string' ? parsed.name : '',
      address: typeof parsed.address === 'string' ? parsed.address : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      depositNumber:
        typeof parsed.depositNumber === 'string'
          ? parsed.depositNumber
          : typeof parsed.referenceNumber === 'string'
          ? parsed.referenceNumber
          : '',
      bankName: typeof parsed.bankName === 'string' ? parsed.bankName : '',
      transferDate: typeof parsed.transferDate === 'string' ? parsed.transferDate : '',
      amount: typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) ? parsed.amount : undefined,
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return undefined;
  }
}

function mapSalesInvoiceRow(row: SalesInvoiceRow) {
  const items = parseInvoiceItemsJson(row);
  const documentType = row.document_type === 'bl' ? 'bl' : 'facture';
  const blNumber = row.bl_number || (documentType === 'bl' ? row.invoice_number : '');
  let customerAddress = row.customer_address || '';
  if (!customerAddress && row.customer_id) {
    const cust = db
      .prepare('SELECT address, city FROM customers WHERE id = ?')
      .get(row.customer_id) as { address?: string; city?: string } | undefined;
    if (cust) {
      customerAddress = [cust.address, cust.city].filter(Boolean).join(', ');
    }
  }
  const paymentDetails = parsePaymentDetailsJson(row.payment_details_json);
  const paymentDetailsList = safeParseJsonArray<TransferPaymentDetails>(row.payment_details_list_json);
  const cardDetails = parseCardDetailsJsonServer(row.card_details_json);
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    documentType,
    blNumber,
    productId: row.product_id,
    productCode: row.product_code,
    productName: row.product_name,
    category: row.category || '',
    warehouseId: row.warehouse_id || '',
    warehouseName: row.warehouse_name || '',
    items,
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    customerAddress,
    customerPhone: row.customer_phone || '',
    quantity: row.quantity,
    unitPrice: row.unit_price,
    totalPrice: row.total_price,
    purchasePrice: row.purchase_price,
    paymentMethod: row.payment_method || 'cash',
    paymentBreakdown: parsePaymentBreakdownJson(row.payment_breakdown_json),
    paymentDetails,
    paymentDetailsList,
    ...(cardDetails ? { cardDetails } : {}),
    convertedCreditSlipIds: parseStringArrayJson(row.converted_credit_slip_ids_json),
    saleDate: row.sale_date,
    notes: row.notes || '',
    printCount: Number(row.print_count) || 0,
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

const VALID_SHIPPING_METHODS = new Set<ShippingMethod>([
  'ctm',
  'cashplus',
  'chaabicash',
  'wafacash',
  'amana',
  'public_transport',
  'transport_company',
]);

const VALID_SHIPPING_STATUSES = new Set<ShippingStatus>([
  'pending',
  'shipped',
  'delivered',
  'cancelled',
]);

function normalizeShippingMethod(raw: unknown): ShippingMethod {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value === 'other_carrier') return 'transport_company';
  if (VALID_SHIPPING_METHODS.has(value as ShippingMethod)) {
    return value as ShippingMethod;
  }
  return 'transport_company';
}

function normalizeShippingStatus(raw: unknown): ShippingStatus {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value === 'prepared') return 'pending';
  if (value === 'in_transit') return 'shipped';
  if (VALID_SHIPPING_STATUSES.has(value as ShippingStatus)) {
    return value as ShippingStatus;
  }
  return 'pending';
}

function mapShippingSlipRow(row: ShippingSlipRow) {
  return {
    id: row.id,
    shippingNumber: row.shipping_number,
    shippingMethod: normalizeShippingMethod(row.shipping_method),
    carrierDetails: row.carrier_details || '',
    recipientName: row.recipient_name || '',
    recipientAddress: row.recipient_address || '',
    recipientPhone: row.recipient_phone || '',
    trackingNumber: row.tracking_number || '',
    productId: row.product_id || '',
    productCode: row.product_code || '',
    productName: row.product_name || '',
    invoiceId: row.invoice_id || '',
    blNumber: row.bl_number || '',
    includeQrCode: Boolean(row.include_qr_code),
    qrTargetUrl: row.qr_target_url || '',
    shipDate: row.ship_date,
    status: normalizeShippingStatus(row.status),
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapPurchaseOrderRow(row: PurchaseOrderRow) {
  return {
    id: row.id,
    bcNumber: row.bc_number,
    orderDate: row.order_date,
    supplierId: row.supplier_id || '',
    supplierName: row.supplier_name || '',
    devisNumber: row.devis_number || '',
    shippedTo: row.shipped_to || '',
    paymentMethod: row.payment_method || 'cash',
    items: safeParseJsonArray(row.items_json),
    totalHt: Number(row.total_ht) || 0,
    tvaRate: Number(row.tva_rate) || 20,
    tvaAmount: Number(row.tva_amount) || 0,
    taxExtra: Number(row.tax_extra) || 0,
    shippingHandling: Number(row.shipping_handling) || 0,
    otherAmount: Number(row.other_amount) || 0,
    totalTtc: Number(row.total_ttc) || 0,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapEntrySlipRow(row: EntrySlipRow) {
  return {
    id: row.id,
    beNumber: row.be_number,
    entryDate: row.entry_date,
    supplierId: row.supplier_id || '',
    supplierName: row.supplier_name || '',
    devisNumber: row.devis_number || '',
    bcNumber: row.bc_number || '',
    warehouseId: row.warehouse_id || '',
    warehouseName: row.warehouse_name || '',
    productId: row.product_id || '',
    productCode: row.product_code || '',
    productName: row.product_name || '',
    quantity: Number(row.quantity) || 1,
    unitCost: Number(row.unit_cost) || 0,
    totalCost: Number(row.total_cost) || 0,
    notes: row.notes || '',
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapExitSlipRow(row: ExitSlipRow) {
  return {
    id: row.id,
    bsNumber: row.bs_number,
    exitDate: row.exit_date,
    bcNumber: row.bc_number || '',
    sourceWarehouseId: row.source_warehouse_id || '',
    sourceWarehouseName: row.source_warehouse_name || '',
    targetWarehouseId: row.target_warehouse_id || '',
    targetWarehouseName: row.target_warehouse_name || '',
    clientLabel: row.client_label || '',
    items: safeParseJsonArray(row.items_json),
    notes: row.notes || '',
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapCashVoucherRow(row: CashVoucherRow) {
  return {
    id: row.id,
    bcssNumber: row.bcss_number,
    voucherDate: row.voucher_date,
    direction: row.direction === 'in' ? 'in' : 'out',
    category: row.category || 'other',
    items: safeParseJsonArray(row.items_json),
    totalAmount: Number(row.total_amount) || 0,
    notes: row.notes || '',
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapCreditSlipRow(row: CreditSlipRow) {
  return {
    id: row.id,
    bcrtNumber: row.bcrt_number,
    slipDate: row.slip_date,
    clientOrderNumber: row.client_order_number || '',
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    customerAddress: row.customer_address || '',
    customerPhone: row.customer_phone || '',
    items: safeParseJsonArray(row.items_json),
    totalAmount: Number(row.total_amount) || 0,
    returnedAmount: Number(row.returned_amount) || 0,
    convertedInvoiceId: row.converted_invoice_id || '',
    convertedInvoiceNumber: row.converted_invoice_number || '',
    notes: row.notes || '',
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapSalesQuoteRow(row: SalesQuoteRow) {
  return {
    id: row.id,
    quoteNumber: row.quote_number,
    quoteDate: row.quote_date,
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    customerAddress: row.customer_address || '',
    customerPhone: row.customer_phone || '',
    items: safeParseJsonArray(row.items_json),
    totalPrice: Number(row.total_price) || 0,
    notes: row.notes || '',
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapReturnSlipRow(row: ReturnSlipRow) {
  const returnType =
    row.return_type === 'retour_credit' || row.return_type === 'avoir'
      ? row.return_type
      : 'retour';
  return {
    id: row.id,
    returnNumber: row.return_number,
    returnType,
    returnDate: row.return_date,
    sourceDocumentId: row.source_document_id || '',
    sourceDocumentNumber: row.source_document_number || '',
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    customerAddress: row.customer_address || '',
    customerPhone: row.customer_phone || '',
    items: safeParseJsonArray(row.items_json),
    totalAmount: Number(row.total_amount) || 0,
    notes: row.notes || '',
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

type ServerPortfolioSourceType =
  | 'pos_invoice'
  | 'customer_purchase'
  | 'customer_credit_tx'
  | 'supplier_purchase'
  | 'purchase_order'
  | 'manual';

interface ServerInstrumentInput {
  instrumentType: 'check' | 'bill_of_exchange' | 'card';
  direction?: 'incoming' | 'outgoing';
  partyRole?: 'client' | 'administration';
  holderName: string;
  customerPhone?: string;
  bankName: string;
  instrumentNumber: string;
  amount: number;
  blNumber?: string;
  receiptDate: string;
  dueDate: string;
  notes?: string;
}

function sanitizeServerInstrumentInputs(raw: unknown): ServerInstrumentInput[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set(['check', 'bill_of_exchange', 'card']);
  const out: ServerInstrumentInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const t = typeof obj.instrumentType === 'string' ? obj.instrumentType.trim() : '';
    if (!validTypes.has(t)) continue;
    const amount = Math.round((Number(obj.amount) || 0) * 100) / 100;
    out.push({
      instrumentType: t as ServerInstrumentInput['instrumentType'],
      ...(obj.direction === 'outgoing' || obj.direction === 'incoming'
        ? { direction: obj.direction }
        : {}),
      ...(obj.partyRole === 'administration' || obj.partyRole === 'client'
        ? { partyRole: obj.partyRole }
        : {}),
      holderName: typeof obj.holderName === 'string' ? obj.holderName.trim() : '',
      customerPhone: typeof obj.customerPhone === 'string' ? obj.customerPhone.trim() : '',
      bankName: typeof obj.bankName === 'string' ? obj.bankName.trim() : '',
      instrumentNumber: typeof obj.instrumentNumber === 'string' ? obj.instrumentNumber.trim() : '',
      amount,
      blNumber: typeof obj.blNumber === 'string' ? obj.blNumber.trim() : '',
      receiptDate: typeof obj.receiptDate === 'string' ? obj.receiptDate.trim() : '',
      dueDate: typeof obj.dueDate === 'string' ? obj.dueDate.trim() : '',
      notes: typeof obj.notes === 'string' ? obj.notes.trim() : '',
    });
  }
  return out;
}

function deleteLinkedPaymentInstrumentsOnServer(
  sourceType: ServerPortfolioSourceType,
  sourceId: string,
  now = new Date().toISOString()
): void {
  if (!sourceId) return;
  const rows = db
    .prepare(
      'SELECT id FROM payment_instruments WHERE (source_type = ? AND source_id = ?) OR invoice_id = ?'
    )
    .all(sourceType, sourceId, sourceId) as Array<{ id: string }>;
  if (rows.length === 0) return;
  db.prepare(
    'DELETE FROM payment_instruments WHERE (source_type = ? AND source_id = ?) OR invoice_id = ?'
  ).run(sourceType, sourceId, sourceId);
  for (const r of rows) {
    appendServerTombstone('paymentInstruments', r.id, now);
  }
}

function syncLinkedPaymentInstrumentsOnServer(params: {
  sourceType: ServerPortfolioSourceType;
  sourceId: string;
  direction: 'incoming' | 'outgoing';
  partyRole: 'client' | 'administration';
  invoiceId?: string;
  invoiceNumber?: string;
  blNumber?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  supplierId?: string;
  supplierName?: string;
  supplierPhone?: string;
  defaultDate: string;
  notes?: string;
  paymentMethod: string;
  paymentBreakdown?: Array<{ method: string; amount: number }>;
  totalAmountMad: number;
  explicitInstruments?: ServerInstrumentInput[];
  includeCard?: boolean;
  now?: string;
}): void {
  const now = params.now || new Date().toISOString();
  const trackedTypes = new Set<string>(
    params.includeCard ? ['check', 'bill_of_exchange', 'card'] : ['check', 'bill_of_exchange']
  );

  const rawExplicit = (params.explicitInstruments || []).filter(
    (inst) => trackedTypes.has(inst.instrumentType) && Number(inst.amount) > 0
  );
  const desired: ServerInstrumentInput[] = [...rawExplicit];

  if (params.paymentMethod === 'mixed' && Array.isArray(params.paymentBreakdown)) {
    for (const sp of params.paymentBreakdown) {
      if (trackedTypes.has(sp.method) && Number(sp.amount) > 0) {
        const exists = desired.some((d) => d.instrumentType === sp.method);
        if (!exists) {
          desired.push({
            instrumentType: sp.method as ServerInstrumentInput['instrumentType'],
            holderName:
              params.direction === 'outgoing'
                ? params.supplierName || 'Fournisseur'
                : params.customerName || 'Client',
            customerPhone:
              params.direction === 'outgoing' ? params.supplierPhone || '' : params.customerPhone || '',
            bankName: '',
            instrumentNumber: '',
            amount: Math.round(Number(sp.amount) * 100) / 100,
            blNumber: params.blNumber || params.invoiceNumber || '',
            receiptDate: params.defaultDate,
            dueDate: params.defaultDate,
            notes: params.notes || '',
          });
        }
      }
    }
  } else if (trackedTypes.has(params.paymentMethod) && params.totalAmountMad > 0) {
    const exists = desired.some((d) => d.instrumentType === params.paymentMethod);
    if (!exists) {
      desired.push({
        instrumentType: params.paymentMethod as ServerInstrumentInput['instrumentType'],
        holderName:
          params.direction === 'outgoing'
            ? params.supplierName || 'Fournisseur'
            : params.customerName || 'Client',
        customerPhone:
          params.direction === 'outgoing' ? params.supplierPhone || '' : params.customerPhone || '',
        bankName: '',
        instrumentNumber: '',
        amount: Math.round(params.totalAmountMad * 100) / 100,
        blNumber: params.blNumber || params.invoiceNumber || '',
        receiptDate: params.defaultDate,
        dueDate: params.defaultDate,
        notes: params.notes || '',
      });
    }
  }

  const existingRows = db
    .prepare(
      "SELECT * FROM payment_instruments WHERE (source_type = ? AND source_id = ?) OR (invoice_id = ? AND invoice_id != '') ORDER BY created_at ASC"
    )
    .all(params.sourceType, params.sourceId, params.sourceId) as PaymentInstrumentRow[];

  const usedExistingIds = new Set<string>();
  const partyName =
    params.direction === 'outgoing'
      ? params.supplierName || 'Fournisseur'
      : params.customerName || 'Client';
  const partyPhone =
    params.direction === 'outgoing' ? params.supplierPhone || '' : params.customerPhone || '';

  for (const inst of desired) {
    const recDate = (inst.receiptDate || params.defaultDate || now.slice(0, 10)).trim();
    const dueDate = (inst.dueDate || recDate).trim();
    const holderName = (inst.holderName || partyName).trim();
    const phone = (inst.customerPhone || partyPhone).trim();
    const blNum = (inst.blNumber || params.blNumber || params.invoiceNumber || '').trim();
    const invNum = (params.invoiceNumber || blNum).trim();
    const invId = (params.invoiceId || params.sourceId).trim();
    const notesVal = (inst.notes || params.notes || '').trim();
    const amt = Math.round((Number(inst.amount) || 0) * 100) / 100;

    const match = existingRows.find(
      (r) => !usedExistingIds.has(r.id) && r.instrument_type === inst.instrumentType
    );

    if (match) {
      usedExistingIds.add(match.id);
      db.prepare(
        `UPDATE payment_instruments SET
          instrument_type = ?, direction = ?, party_role = ?, source_type = ?, source_id = ?,
          invoice_id = ?, invoice_number = ?, bl_number = ?,
          customer_id = ?, customer_name = ?, customer_phone = ?,
          supplier_id = ?, supplier_name = ?, supplier_phone = ?,
          holder_name = ?, bank_name = ?, instrument_number = ?, amount = ?,
          receipt_date = ?, due_date = ?, notes = ?, updated_at = ?
        WHERE id = ?`
      ).run(
        inst.instrumentType,
        params.direction,
        params.partyRole,
        params.sourceType,
        params.sourceId,
        invId,
        invNum,
        blNum,
        params.customerId || '',
        params.direction === 'incoming' ? params.customerName || holderName : '',
        params.direction === 'incoming' ? phone : '',
        params.supplierId || '',
        params.direction === 'outgoing' ? params.supplierName || holderName : '',
        params.direction === 'outgoing' ? phone : '',
        holderName,
        inst.bankName.trim(),
        inst.instrumentNumber.trim(),
        amt,
        recDate,
        dueDate,
        notesVal,
        now,
        match.id
      );
    } else {
      const instId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO payment_instruments (
          id, instrument_type, direction, party_role, source_type, source_id,
          invoice_id, invoice_number, bl_number,
          customer_id, customer_name, customer_phone,
          supplier_id, supplier_name, supplier_phone,
          holder_name, bank_name, instrument_number, amount,
          receipt_date, due_date, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
      ).run(
        instId,
        inst.instrumentType,
        params.direction,
        params.partyRole,
        params.sourceType,
        params.sourceId,
        invId,
        invNum,
        blNum,
        params.customerId || '',
        params.direction === 'incoming' ? params.customerName || holderName : '',
        params.direction === 'incoming' ? phone : '',
        params.supplierId || '',
        params.direction === 'outgoing' ? params.supplierName || holderName : '',
        params.direction === 'outgoing' ? phone : '',
        holderName,
        inst.bankName.trim(),
        inst.instrumentNumber.trim(),
        amt,
        recDate,
        dueDate,
        notesVal,
        now,
        now
      );
      stampAudit('payment_instruments', instId);
    }
  }

  for (const old of existingRows) {
    if (!usedExistingIds.has(old.id)) {
      db.prepare('DELETE FROM payment_instruments WHERE id = ?').run(old.id);
      appendServerTombstone('paymentInstruments', old.id, now);
    }
  }
}

function mapPaymentInstrumentRow(row: PaymentInstrumentRow) {
  const direction = inferInstrumentDirection({
    direction: row.direction,
    partyRole: row.party_role,
    sourceType: row.source_type,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    notes: row.notes,
  });
  const partyRole = inferInstrumentPartyRole(direction, row.party_role);
  const sourceType = (row.source_type ||
    (row.invoice_id
      ? direction === 'outgoing'
        ? 'purchase_order'
        : 'pos_invoice'
      : 'manual')) as ServerPortfolioSourceType;

  return {
    id: row.id,
    instrumentType: (['check', 'bill_of_exchange', 'card'].includes(row.instrument_type)
      ? row.instrument_type
      : 'check') as 'check' | 'bill_of_exchange' | 'card',
    direction,
    partyRole,
    sourceType,
    sourceId: row.source_id || row.invoice_id || '',
    invoiceId: row.invoice_id || '',
    invoiceNumber: row.invoice_number || '',
    blNumber: row.bl_number || '',
    customerId: row.customer_id || '',
    customerName: row.customer_name || '',
    customerPhone: row.customer_phone || '',
    supplierId: row.supplier_id || '',
    supplierName: row.supplier_name || (direction === 'outgoing' ? row.customer_name || '' : ''),
    supplierPhone: row.supplier_phone || (direction === 'outgoing' ? row.customer_phone || '' : ''),
    holderName: row.holder_name || '',
    bankName: row.bank_name || '',
    instrumentNumber: row.instrument_number || '',
    amount: Number(row.amount) || 0,
    receiptDate: row.receipt_date || '',
    dueDate: row.due_date || '',
    status: (['pending', 'deposited', 'collected', 'bounced', 'cancelled'].includes(row.status)
      ? row.status
      : 'pending') as 'pending' | 'deposited' | 'collected' | 'bounced' | 'cancelled',
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function computePaymentPortfolioSummary(
  instruments: ReturnType<typeof mapPaymentInstrumentRow>[]
) {
  return computePortfolioSummaryShared(instruments);
}

function computePosSalesSummary(invoices: ReturnType<typeof mapSalesInvoiceRow>[]) {
  const today = new Date().toISOString().slice(0, 10);
  const totalRevenueMad = invoices.reduce((sum, inv) => sum + (Number(inv.totalPrice) || 0), 0);
  const totalCostMad = invoices.reduce((sum, inv) => {
    if (Array.isArray(inv.items) && inv.items.length > 0) {
      return (
        sum +
        inv.items.reduce(
          (s, item) => s + (Number(item.purchasePrice) || 0) * (Number(item.quantity) || 1),
          0
        )
      );
    }
    return sum + (Number(inv.purchasePrice) || 0) * (Number(inv.quantity) || 1);
  }, 0);
  const totalUnitsSold = invoices.reduce((sum, inv) => sum + (Number(inv.quantity) || 0), 0);
  const totalFormalInvoices = invoices.filter((inv) => inv.documentType === 'facture').length;
  const totalBlCount = invoices.filter((inv) => inv.documentType === 'bl').length;
  const todayBlCount = invoices.filter(
    (inv) =>
      (inv.saleDate || '').slice(0, 10) === today &&
      (inv.documentType === 'bl' || Boolean(inv.blNumber))
  ).length;
  return {
    totalInvoices: invoices.length,
    totalFormalInvoices,
    totalBlCount,
    todayBlCount,
    totalUnitsSold,
    totalRevenueMad,
    totalProfitMad: totalRevenueMad - totalCostMad,
    nextBlSeq: getNextBlSeq(),
  };
}

function mapProductHistoryRow(row: ProductHistoryRow) {
  return {
    id: row.id,
    productId: row.product_id,
    eventType: row.event_type,
    summary: row.summary,
    details: row.details || '',
    quantityDelta: row.quantity_delta,
    quantityAfter: row.quantity_after,
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id || '',
    createdByUserName: row.created_by_user_name || '',
    branchId: row.branch_id || '',
    branchName: row.branch_name || '',
  };
}

function mapProductsWithPhotos(rows: ProductRow[]) {
  const photosStmt = db.prepare(
    'SELECT * FROM product_photos WHERE product_id = ? ORDER BY sort_order ASC, created_at ASC'
  );
  return rows.map((row) => {
    const photos = (photosStmt.all(row.id) as PhotoRow[]).map((p) => ({
      id: p.id,
      productId: p.product_id,
      photoCode: p.photo_code,
      imageData: p.image_data,
      sortOrder: p.sort_order,
      createdAt: p.created_at,
    }));
    return {
      id: row.id,
      code: row.code,
      qrToken: row.qr_token || `GA-QR-${row.code}`,
      name: row.name,
      nameFr: row.name_fr || '',
      nameAr: row.name_ar || '',
      description: row.description,
      descriptionFr: row.description_fr || '',
      descriptionAr: row.description_ar || '',
      category: row.category || '',
      categoryFr: row.category_fr || '',
      categoryAr: row.category_ar || '',
      color: row.color || '',
      colorFr: row.color_fr || '',
      colorAr: row.color_ar || '',
      warehouseId: row.warehouse_id || '',
      warehouseName: row.warehouse_name || '',
      supplierId: row.supplier_id || '',
      supplier: row.supplier || '',
      lengthCm: row.length_cm,
      widthCm: row.width_cm,
      heightCm: row.height_cm,
      thicknessCm: row.thickness_cm,
      piecesCount: row.pieces_count,
      quantity: row.quantity,
      referencePrice: row.reference_price,
      expenses: row.expenses,
      sellingPrice: row.selling_price,
      addedDate: row.added_date,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      createdByUserId: row.created_by_user_id || '',
      createdByUserName: row.created_by_user_name || '',
      branchId: row.branch_id || '',
      branchName: row.branch_name || '',
      photos,
    };
  });
}

function resolveProductByQrInput(rawInput: string): ProductRow | undefined {
  let token = (rawInput || '').trim();
  if (!token) return undefined;

  try {
    if (/^https?:\/\//i.test(token)) {
      const parsed = new URL(token);
      let qrParam = parsed.searchParams.get('qr') || parsed.searchParams.get('code') || parsed.searchParams.get('product');
      if (!qrParam && parsed.hash) {
        const qIdx = parsed.hash.indexOf('?');
        if (qIdx >= 0) {
          const hp = new URLSearchParams(parsed.hash.slice(qIdx));
          qrParam = hp.get('qr') || hp.get('code') || hp.get('product');
        }
      }
      if (qrParam) token = qrParam.trim();
    } else if (token.includes('?qr=')) {
      const idx = token.indexOf('?qr=');
      const qEnd = token.indexOf('#', idx);
      const queryPart = qEnd >= 0 ? token.slice(idx, qEnd) : token.slice(idx);
      const params = new URLSearchParams(queryPart);
      const qrParam = params.get('qr');
      if (qrParam) token = qrParam.trim();
    }
  } catch {
    // keep raw token
  }

  if (token.toUpperCase().startsWith('GA-QR:')) {
    token = token.slice(6).trim();
  }
  token = token.replace(/\/+$/, '');
  const strippedCode = token.toUpperCase().startsWith('GA-QR-') ? token.slice(6).trim() : token;

  const byId = db.prepare('SELECT * FROM products WHERE id = ?').get(token) as ProductRow | undefined;
  if (byId) return byId;

  const byQrToken = db
    .prepare('SELECT * FROM products WHERE qr_token = ? COLLATE NOCASE')
    .get(token) as ProductRow | undefined;
  if (byQrToken) return byQrToken;

  const byCode = db
    .prepare('SELECT * FROM products WHERE code = ? COLLATE NOCASE')
    .get(strippedCode) as ProductRow | undefined;
  if (byCode) return byCode;

  const byPhoto = db
    .prepare(
      `SELECT p.* FROM products p
       JOIN product_photos ph ON ph.product_id = p.id
       WHERE ph.photo_code = ? COLLATE NOCASE
       LIMIT 1`
    )
    .get(strippedCode) as ProductRow | undefined;
  return byPhoto;
}

function buildProductDigitalFile(row: ProductRow, clientOnly = false) {
  const product = mapProductsWithPhotos([row])[0];
  if (clientOnly) {
    return {
      product: {
        ...product,
        referencePrice: 0,
        expenses: 0,
        supplier: '',
        supplierId: '',
        warehouseId: '',
        warehouseName: '',
        branchId: '',
        branchName: '',
        createdByUserId: '',
        createdByUserName: '',
      },
      invoices: [],
      shipments: [],
      history: [],
      salesStats: {
        totalUnitsSold: 0,
        totalRevenueMad: 0,
        totalInvoices: 0,
        lastSaleDate: '',
      },
    };
  }
  const allInvoiceRows = db
    .prepare('SELECT * FROM sales_invoices ORDER BY created_at DESC')
    .all() as SalesInvoiceRow[];
  const invoices = allInvoiceRows
    .map(mapSalesInvoiceRow)
    .filter(
      (inv) =>
        inv.productId === row.id ||
        (Array.isArray(inv.items) && inv.items.some((item) => item.productId === row.id))
    );
  const invoiceIds = new Set(invoices.map((inv) => inv.id));
  const allShipments = (
    db
      .prepare('SELECT * FROM shipping_slips ORDER BY ship_date DESC, created_at DESC')
      .all() as ShippingSlipRow[]
  ).map(mapShippingSlipRow);
  const normalizedCode = (row.code || '').trim().toLowerCase();
  const shipments = allShipments.filter(
    (sh) =>
      sh.productId === row.id ||
      (normalizedCode && (sh.productCode || '').trim().toLowerCase() === normalizedCode) ||
      (sh.invoiceId && invoiceIds.has(sh.invoiceId))
  );
  const history = (
    db
      .prepare('SELECT * FROM product_history WHERE product_id = ? ORDER BY created_at DESC')
      .all(row.id) as ProductHistoryRow[]
  ).map(mapProductHistoryRow);

  let totalUnitsSold = 0;
  let totalRevenueMad = 0;
  for (const inv of invoices) {
    const matchedItems = (inv.items || []).filter((item) => item.productId === row.id);
    if (matchedItems.length > 0) {
      for (const item of matchedItems) {
        totalUnitsSold += Number(item.quantity) || 0;
        totalRevenueMad += Number(item.totalPrice) || 0;
      }
    } else if (inv.productId === row.id) {
      totalUnitsSold += Number(inv.quantity) || 0;
      totalRevenueMad += Number(inv.totalPrice) || 0;
    }
  }
  const lastSaleDate = invoices[0]?.saleDate || '';

  return {
    product,
    invoices,
    shipments,
    history,
    salesStats: {
      totalUnitsSold,
      totalRevenueMad,
      totalInvoices: invoices.length,
      lastSaleDate,
    },
  };
}

function getInventorySummary() {
  const allProducts = db.prepare('SELECT quantity, reference_price, expenses, selling_price FROM products').all() as Array<{
    quantity: number;
    reference_price: number;
    expenses: number;
    selling_price: number;
  }>;

  let activeReferences = 0;
  let totalUnits = 0;
  let totalSellingValue = 0;
  let totalReferenceCost = 0;

  for (const item of allProducts) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty > 0) activeReferences += 1;
    totalUnits += qty;
    totalSellingValue += qty * (Number(item.selling_price) || 0);
    totalReferenceCost += qty * ((Number(item.reference_price) || 0) + (Number(item.expenses) || 0));
  }

  return {
    totalReferences: activeReferences,
    totalUnits,
    totalSellingValue,
    totalReferenceCost,
  };
}

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function toInt(value: unknown, fallback = 1): number {
  const num = Math.floor(Number(value));
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function generateNextCustomerCode(): string {
  const rows = db.prepare("SELECT code FROM customers WHERE code LIKE 'CL%'").all() as Array<{
    code: string;
  }>;
  let maxNum = 0;
  for (const row of rows) {
    const suffix = row.code.slice(2);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number.parseInt(suffix, 10);
      if (parsed > maxNum) maxNum = parsed;
    }
  }
  return `CL${String(maxNum + 1).padStart(4, '0')}`;
}

function mapCustomersWithPurchases(rows: CustomerRow[]) {
  const purchaseStmt = db.prepare(
    'SELECT * FROM customer_purchases WHERE customer_id = ? ORDER BY purchase_date DESC, created_at DESC'
  );
  const galleryStmt = db.prepare(
    'SELECT * FROM customer_gallery WHERE customer_id = ? ORDER BY created_at DESC'
  );
  const creditTxStmt = db.prepare(
    'SELECT * FROM customer_credit_transactions WHERE customer_id = ? ORDER BY tx_date DESC, created_at DESC'
  );
  return rows.map((row) => {
    const purchases = (purchaseStmt.all(row.id) as CustomerPurchaseRow[]).map((p) => {
      const cardDetails = parseCardDetailsJsonServer(p.card_details_json);
      const paymentBreakdown = parsePaymentBreakdownJson(p.payment_breakdown_json);
      const paymentInstruments = sanitizeServerInstrumentInputs(
        safeParseJsonArray(p.payment_instruments_json)
      );
      return {
        id: p.id,
        customerId: p.customer_id,
        productId: p.product_id || '',
        productCode: p.product_code,
        productName: p.product_name,
        quantity: p.quantity,
        unitPrice: p.unit_price,
        totalPrice: p.total_price,
        creditAmount: Number(p.credit_amount) || 0,
        purchaseDate: p.purchase_date,
        paymentMethod: p.payment_method || 'cash',
        ...(paymentBreakdown.length > 0 ? { paymentBreakdown } : {}),
        ...(paymentInstruments.length > 0 ? { paymentInstruments } : {}),
        ...(cardDetails ? { cardDetails } : {}),
        notes: p.notes || '',
        createdAt: p.created_at,
        createdByUserId: p.created_by_user_id || '',
        createdByUserName: p.created_by_user_name || '',
        branchId: p.branch_id || '',
        branchName: p.branch_name || '',
      };
    });
    const gallery = (galleryStmt.all(row.id) as CustomerGalleryRow[]).map((g) => ({
      id: g.id,
      customerId: g.customer_id,
      title: g.title || '',
      source: g.source || 'upload',
      sourceUrl: g.source_url || '',
      imageData: g.image_data,
      createdAt: g.created_at,
    }));
    const creditTransactions = (creditTxStmt.all(row.id) as CustomerCreditTransactionRow[]).map((tx) => {
      const paymentInstruments = sanitizeServerInstrumentInputs(
        safeParseJsonArray(tx.payment_instruments_json)
      );
      return {
        id: tx.id,
        customerId: tx.customer_id,
        txType: tx.tx_type === 'repayment' ? 'repayment' : 'loan',
        amount: Number(tx.amount) || 0,
        txDate: tx.tx_date,
        paymentMethod: tx.payment_method || 'cash',
        ...(paymentInstruments.length > 0 ? { paymentInstruments } : {}),
        reference: tx.reference || '',
        notes: tx.notes || '',
        createdAt: tx.created_at,
        createdByUserId: tx.created_by_user_id || '',
        createdByUserName: tx.created_by_user_name || '',
        branchId: tx.branch_id || '',
        branchName: tx.branch_name || '',
      };
    });
    const limitMad = Math.max(0, Number(row.credit_limit_mad) || 0);
    const thresholdPct = Number(row.credit_alert_threshold_pct);
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      phone: row.phone || '',
      address: row.address || '',
      city: row.city || '',
      category: row.category || 'regular',
      notes: row.notes || '',
      facebookUrl: row.facebook_url || '',
      instagramUrl: row.instagram_url || '',
      websiteUrl: row.website_url || '',
      creditEnabled: Boolean(row.credit_enabled) || limitMad > 0,
      creditLimitMad: limitMad,
      creditAlertThresholdPct:
        Number.isFinite(thresholdPct) && thresholdPct >= 50 && thresholdPct <= 99 ? thresholdPct : 80,
      creditConditions: row.credit_conditions || '',
      collateralCheckNumber: row.collateral_check_number || '',
      collateralBankName: row.collateral_bank_name || '',
      collateralHolderName: row.collateral_holder_name || '',
      collateralAmountMad: Math.max(0, Number(row.collateral_amount_mad) || 0),
      collateralIssueDate: row.collateral_issue_date || '',
      collateralDueDate: row.collateral_due_date || '',
      collateralNotes: row.collateral_notes || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      purchases,
      gallery,
      creditTransactions,
    };
  });
}

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIpAddress(normalized.slice(7));
  }
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('INVALID_PROTOCOL');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('FORBIDDEN_HOST');
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) throw new Error('FORBIDDEN_IP');
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIpAddress(r.address))) {
    throw new Error('FORBIDDEN_IP');
  }
  return parsed;
}

function resolveCustomerSourceUrlServer(
  rawInput: string,
  source: 'facebook' | 'instagram' | 'website'
): string | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed || /^(javascript|data|vbscript|file):/i.test(trimmed)) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (source === 'instagram' && !trimmed.includes('/') && !trimmed.includes('.')) {
    const handle = trimmed.replace(/^@+/, '').replace(/\s+/g, '');
    return handle ? `https://www.instagram.com/${encodeURIComponent(handle)}/` : null;
  }
  if (source === 'facebook' && !trimmed.includes('/') && !trimmed.includes('.')) {
    const slug = trimmed.replace(/^@+/, '');
    if (!slug || slug.includes(' ')) return null;
    return `https://www.facebook.com/${encodeURIComponent(slug)}`;
  }
  return `https://${trimmed}`;
}

function isLoginWallUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    /instagram\.com\/accounts\/login|facebook\.com\/login|mbasic\.facebook\.com\/login|facebook\.com\/checkpoint|instagram\.com\/challenge/.test(
      lower
    )
  );
}

async function safeFetchWithPublicRedirects(
  targetUrl: string,
  headers: Record<string, string>,
  timeoutMs = 10000,
  options?: { stopOnLoginRedirect?: boolean }
): Promise<{ response: globalThis.Response; finalUrl: string; loginWallRedirected?: boolean }> {
  let currentUrl = targetUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    const validated = await assertPublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(validated.toString(), {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return { response, finalUrl: validated.toString() };
        const nextUrl = new URL(location, validated.toString()).toString();
        if (options?.stopOnLoginRedirect && isLoginWallUrl(nextUrl)) {
          return { response, finalUrl: targetUrl, loginWallRedirected: true };
        }
        currentUrl = nextUrl;
        continue;
      }
      if (options?.stopOnLoginRedirect && isLoginWallUrl(validated.toString())) {
        return { response, finalUrl: targetUrl, loginWallRedirected: true };
      }
      return { response, finalUrl: validated.toString() };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('TOO_MANY_REDIRECTS');
}

async function fetchRemoteImageAsDataUrl(
  imageUrl: string,
  referer?: string,
  minBytes = 256
): Promise<{ dataUrl: string; mimeType: string } | null> {
  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/png,image/jpeg,image/*,*/*;q=0.8',
    };
    if (referer) headers.Referer = referer;
    const { response } = await safeFetchWithPublicRedirects(imageUrl, headers, 8000);
    if (!response.ok) return null;

    const rawCt = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!rawCt.startsWith('image/')) return null;
    if (rawCt === 'image/svg+xml') return null;

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength < minBytes || arrayBuf.byteLength > 6 * 1024 * 1024) {
      return null;
    }
    const base64 = Buffer.from(arrayBuf).toString('base64');
    return {
      dataUrl: `data:${rawCt};base64,${base64}`,
      mimeType: rawCt,
    };
  } catch {
    return null;
  }
}

function decodeHtmlEntitiesMinimal(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/gi, '/')
    .replace(/&#x3D;/gi, '=')
    .replace(/&#038;/g, '&')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/');
}

function isLikelyUiNoiseImageUrl(url: string): boolean {
  const lower = url.toLowerCase();
  if (lower.startsWith('data:')) return true;
  if (/\.svg(\?|$)/i.test(lower)) return true;
  if (
    /rsrc\.php|static\.xx\.fbcdn\.net\/rsrc|static\.cdninstagram\.com\/rsrc|favicon|1x1|pixel|spacer|blank\.gif|sprite|emoji/i.test(
      lower
    )
  ) {
    return true;
  }
  return false;
}

function extractCandidateImageUrlsFromHtml(
  html: string,
  baseUrl: string
): Array<{ imageUrl: string; title: string }> {
  const seen = new Set<string>();
  const results: Array<{ imageUrl: string; title: string }> = [];

  const pushUrl = (raw: string, title = '') => {
    const decoded = decodeHtmlEntitiesMinimal(raw).trim();
    if (!decoded || decoded.startsWith('data:')) return;
    try {
      const abs = new URL(decoded, baseUrl).toString();
      if (!/^https?:\/\//i.test(abs)) return;
      if (isLikelyUiNoiseImageUrl(abs)) return;
      if (seen.has(abs)) return;
      seen.add(abs);
      results.push({ imageUrl: abs, title: title.trim().slice(0, 120) });
    } catch {
      // ignore malformed url
    }
  };

  // 1. OpenGraph & Twitter meta images
  const metaTagRegex = /<meta\b[^>]*>/gi;
  let metaMatch: RegExpExecArray | null;
  while ((metaMatch = metaTagRegex.exec(html)) !== null) {
    const tag = metaMatch[0];
    const propMatch = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/content\s*=\s*["']([^"']+)["']/i);
    if (propMatch && contentMatch) {
      const prop = propMatch[1].toLowerCase();
      if (
        prop === 'og:image' ||
        prop === 'og:image:secure_url' ||
        prop === 'twitter:image' ||
        prop === 'twitter:image:src'
      ) {
        pushUrl(contentMatch[1], prop);
      }
    }
  }

  // 2. Embedded JSON photo URLs (Instagram / Facebook / Schema.org JSON-LD)
  const jsonFieldRegex =
    /"(?:display_url|profile_pic_url_hd|hd_src|image|thumbnail_src|full_picture|original_image_url)"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi;
  let jsonMatch: RegExpExecArray | null;
  while ((jsonMatch = jsonFieldRegex.exec(html)) !== null) {
    pushUrl(jsonMatch[1]);
  }

  // 3. <img> tags (src, data-src, data-lazy-src, srcset)
  const imgTagRegex = /<img\b[^>]*>/gi;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = imgTagRegex.exec(html)) !== null) {
    const tag = imgMatch[0];
    const altMatch = tag.match(/alt\s*=\s*["']([^"']*)["']/i);
    const alt = altMatch ? decodeHtmlEntitiesMinimal(altMatch[1]) : '';

    const dataSrcMatch = tag.match(/(?:data-src|data-lazy-src|data-original)\s*=\s*["']([^"']+)["']/i);
    const srcMatch = tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    const srcsetMatch = tag.match(/\bsrcset\s*=\s*["']([^"']+)["']/i);

    if (srcsetMatch) {
      const candidates = srcsetMatch[1]
        .split(',')
        .map((part) => part.trim().split(/\s+/)[0])
        .filter(Boolean);
      if (candidates.length > 0) {
        pushUrl(candidates[candidates.length - 1], alt);
      }
    }
    if (dataSrcMatch) pushUrl(dataSrcMatch[1], alt);
    if (srcMatch) pushUrl(srcMatch[1], alt);
  }

  // 4. <picture><source srcset="...">
  const sourceTagRegex = /<source\b[^>]*srcset\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let sourceMatch: RegExpExecArray | null;
  while ((sourceMatch = sourceTagRegex.exec(html)) !== null) {
    const candidates = sourceMatch[1]
      .split(',')
      .map((part) => part.trim().split(/\s+/)[0])
      .filter(Boolean);
    if (candidates.length > 0) {
      pushUrl(candidates[candidates.length - 1]);
    }
  }

  // 5. Inline CSS background-image: url(...)
  const bgRegex = /background-image\s*:\s*url\((["']?)(https?:\/\/[^)"'\s]+)\1\)/gi;
  let bgMatch: RegExpExecArray | null;
  while ((bgMatch = bgRegex.exec(html)) !== null) {
    pushUrl(bgMatch[2]);
  }

  return results.slice(0, 18);
}

function extractInstagramUsernameFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!/instagram\.com$/i.test(parsed.hostname.replace(/^www\./, ''))) return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return null;
    const first = segments[0];
    if (['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'direct'].includes(first.toLowerCase())) {
      return null;
    }
    return first.replace(/^@+/, '');
  } catch {
    return null;
  }
}

function extractFacebookSlugFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!/(facebook|fb)\.com$/i.test(parsed.hostname.replace(/^(www|m)\./, ''))) return null;
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return null;
    const first = segments[0];
    if (['login', 'watch', 'marketplace', 'groups', 'events', 'gaming', 'photo', 'story.php'].includes(first.toLowerCase())) {
      return null;
    }
    return first;
  } catch {
    return null;
  }
}

async function tryFetchViaConnectedMetaGraph(
  targetUrl: string,
  source: 'facebook' | 'instagram' | 'website',
  fallbackTitle: string
): Promise<Array<{ imageUrl: string; title: string }>> {
  if (source !== 'instagram' && source !== 'facebook') return [];
  const row = db
    .prepare("SELECT * FROM meta_connections WHERE id = 'primary'")
    .get() as MetaConnectionRow | undefined;
  if (!row || !row.pages_json) return [];

  let pages: StoredMetaPage[] = [];
  try {
    pages = JSON.parse(row.pages_json) as StoredMetaPage[];
  } catch {
    return [];
  }
  if (!Array.isArray(pages) || pages.length === 0) return [];

  const selectedPage =
    pages.find((p) => p.id === row.selected_page_id) ||
    pages.find((p) => p.igAccount) ||
    pages[0];
  if (!selectedPage?.accessToken) return [];

  const collected: Array<{ imageUrl: string; title: string }> = [];

  if (source === 'instagram') {
    const igPage = pages.find((p) => p.igAccount?.id === row.selected_ig_id) || pages.find((p) => p.igAccount);
    const username = extractInstagramUsernameFromUrl(targetUrl);
    if (!igPage?.igAccount?.id || !igPage.accessToken || !username) return [];

    try {
      const fields = `business_discovery.username(${encodeURIComponent(
        username
      )}){username,name,profile_picture_url,media.limit(12){id,caption,media_type,media_url,thumbnail_url,permalink}}`;
      const apiUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        igPage.igAccount.id
      )}?fields=${fields}&access_token=${encodeURIComponent(igPage.accessToken)}`;
      const res = await fetch(apiUrl);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        business_discovery?: {
          name?: string;
          username?: string;
          profile_picture_url?: string;
          media?: {
            data?: Array<{
              caption?: string;
              media_type?: string;
              media_url?: string;
              thumbnail_url?: string;
            }>;
          };
        };
      };
      const disc = data.business_discovery;
      if (!disc) return [];
      for (const m of disc.media?.data || []) {
        const imgUrl = m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url || m.thumbnail_url;
        if (imgUrl) {
          collected.push({
            imageUrl: imgUrl,
            title: (m.caption || disc.name || fallbackTitle).slice(0, 120),
          });
        }
      }
      if (disc.profile_picture_url && collected.length < 12) {
        collected.push({
          imageUrl: disc.profile_picture_url,
          title: disc.name || `@${username}`,
        });
      }
    } catch {
      return [];
    }
  } else if (source === 'facebook') {
    const slug = extractFacebookSlugFromUrl(targetUrl);
    if (!slug) return [];
    try {
      const apiUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(
        slug
      )}?fields=name,picture.type(large),posts.limit(12){full_picture,message}&access_token=${encodeURIComponent(
        selectedPage.accessToken
      )}`;
      const res = await fetch(apiUrl);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        name?: string;
        picture?: { data?: { url?: string } };
        posts?: { data?: Array<{ full_picture?: string; message?: string }> };
      };
      for (const p of data.posts?.data || []) {
        if (p.full_picture) {
          collected.push({
            imageUrl: p.full_picture,
            title: (p.message || data.name || fallbackTitle).slice(0, 120),
          });
        }
      }
      if (data.picture?.data?.url && collected.length < 12) {
        collected.push({
          imageUrl: data.picture.data.url,
          title: data.name || fallbackTitle,
        });
      }
    } catch {
      return [];
    }
  }

  return collected.slice(0, 12);
}

function getCustomerSummary() {
  const customersCount = (db.prepare('SELECT COUNT(*) as cnt FROM customers').get() as { cnt: number })
    .cnt;
  const stats = db
    .prepare(
      'SELECT COUNT(*) as totalPurchases, COALESCE(SUM(total_price), 0) as totalRevenue FROM customer_purchases'
    )
    .get() as { totalPurchases: number; totalRevenue: number };
  return {
    totalCustomers: customersCount,
    totalPurchases: Number(stats.totalPurchases) || 0,
    totalRevenueMad: Number(stats.totalRevenue) || 0,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (
      req.secure ||
      String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim()
        .toLowerCase() === 'https'
    ) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (process.env.NODE_ENV === 'production') {
      const isGuideAsset = req.path.startsWith('/guide-utilisateur');
      const scriptSrc = isGuideAsset ? "'self' 'unsafe-inline'" : "'self'";
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`
      );
    }
    next();
  });

  const SUSPICIOUS_PATH_RE =
    /(^|\/)(\.env|\.git|\.svn|\.hg|\.htaccess|\.htpasswd|wp-admin|wp-login\.php|wp-content|phpmyadmin|adminer|cgi-bin|etc\/passwd|proc\/self)(\/|$|\?)/i;
  const PATH_TRAVERSAL_RE = /(\.\.[\\/]|%2e%2e[%2f\\])/i;
  const SQLI_XSS_QUERY_RE =
    /((\%27|\')\s*(or|and|union)\s+)|(\bunion\s+(all\s+)?select\b)|(\bdrop\s+table\b)|(\bsleep\s*\(\s*\d+\s*\))|(<script\b|javascript:|onerror\s*=)/i;

  app.use((req: Request, res: Response, next: NextFunction) => {
    const policy = getSecurityPolicy();
    if (!policy.blockSuspiciousProbes) {
      next();
      return;
    }
    const rawUrl = req.originalUrl || req.url || '';
    let decodedUrl = rawUrl;
    try {
      decodedUrl = decodeURIComponent(rawUrl);
    } catch {
      decodedUrl = rawUrl;
    }
    const hitPath =
      SUSPICIOUS_PATH_RE.test(decodedUrl) ||
      PATH_TRAVERSAL_RE.test(rawUrl) ||
      PATH_TRAVERSAL_RE.test(decodedUrl);
    const qIdx = decodedUrl.indexOf('?');
    const queryPart = qIdx >= 0 ? decodedUrl.slice(qIdx) : '';
    const hitQuery = queryPart ? SQLI_XSS_QUERY_RE.test(queryPart) : false;

    if (hitPath || hitQuery) {
      const ip = getClientIp(req);
      logSecurityEvent({
        eventType: 'PROBE_BLOCKED',
        severity: 'high',
        ipAddress: ip,
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: rawUrl.slice(0, 200),
        message: hitPath
          ? `Sonde / chemin sensible bloqué (${req.method} ${req.path})`
          : `Tentative d'injection détectée dans la requête (${req.method} ${req.path})`,
        blocked: true,
      });
      res.status(403).json({ error: 'SUSPICIOUS_REQUEST_BLOCKED' });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '100mb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    let detected = false;
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      req.body = sanitizeUntrustedObject(req.body, () => {
        detected = true;
      });
    }
    if (req.query && typeof req.query === 'object') {
      const cleanQ = sanitizeUntrustedObject(req.query, () => {
        detected = true;
      }) as Request['query'];
      try {
        req.query = cleanQ;
      } catch {
        for (const k of ['__proto__', 'constructor', 'prototype']) {
          if (Object.hasOwn(req.query, k)) {
            delete (req.query as Record<string, unknown>)[k];
          }
        }
      }
    }
    if (detected) {
      logSecurityEvent({
        eventType: 'PROTOTYPE_POLLUTION_ATTEMPT',
        severity: 'high',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        message: 'Charge utile suspecte (__proto__/constructor/prototype) neutralisée.',
        blocked: true,
      });
    }
    next();
  });

  const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
  const API_RATE_WINDOW_MS = 60_000;
  const API_RATE_MAX_REQUESTS = 300;
  const apiRateWindowMap = new Map<
    string,
    { count: number; windowStart: number; lastLoggedAt: number }
  >();
  const authFailureMap = new Map<
    string,
    {
      failedCount: number;
      firstFailedAt: number;
      lockedUntilMs: number;
      lastIp: string;
      reason: string;
    }
  >();

  const getLockoutKeysForAuth = (
    req: Request,
    kind: 'admin' | 'user',
    target?: string
  ): string[] => {
    const ip = getClientIp(req);
    const keys = [`ip:${ip}`];
    if (kind === 'admin') {
      keys.push(`admin:${ip}`);
    } else if (target) {
      keys.push(`user:${ip}:${target.toLowerCase()}`);
    }
    return keys;
  };

  const getActiveLockoutRemainingSec = (keys: string[]): number => {
    const now = Date.now();
    let maxRemMs = 0;
    for (const key of keys) {
      const entry = authFailureMap.get(key);
      if (!entry) continue;
      if (entry.lockedUntilMs > now) {
        maxRemMs = Math.max(maxRemMs, entry.lockedUntilMs - now);
      } else if (entry.lockedUntilMs > 0 && entry.lockedUntilMs <= now) {
        authFailureMap.delete(key);
      }
    }
    return maxRemMs > 0 ? Math.ceil(maxRemMs / 1000) : 0;
  };

  const recordFailedAuthAttempt = (req: Request, keys: string[], reasonLabel: string) => {
    const policy = getSecurityPolicy();
    const now = Date.now();
    const ip = getClientIp(req);
    let triggeredLockout = false;
    for (const key of keys) {
      const prev = authFailureMap.get(key);
      const windowExpired =
        prev &&
        now - prev.firstFailedAt > policy.lockoutMinutes * 60_000 &&
        prev.lockedUntilMs <= now;
      const nextCount = !prev || windowExpired ? 1 : prev.failedCount + 1;
      const shouldLock = nextCount >= policy.maxFailedAttempts;
      const lockedUntilMs = shouldLock
        ? now + policy.lockoutMinutes * 60_000
        : prev?.lockedUntilMs || 0;
      if (shouldLock && (!prev || prev.lockedUntilMs <= now)) {
        triggeredLockout = true;
      }
      authFailureMap.set(key, {
        failedCount: nextCount,
        firstFailedAt: !prev || windowExpired ? now : prev.firstFailedAt,
        lockedUntilMs,
        lastIp: ip,
        reason: reasonLabel,
      });
    }
    logSecurityEvent({
      eventType: triggeredLockout ? 'BRUTE_FORCE_LOCKOUT' : 'LOGIN_FAILED',
      severity: triggeredLockout ? 'critical' : 'medium',
      ipAddress: ip,
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: reasonLabel,
      message: triggeredLockout
        ? `Blocage automatique déclenché après ${policy.maxFailedAttempts} échecs (${reasonLabel}).`
        : `Échec d'authentification (${reasonLabel}).`,
      blocked: triggeredLockout,
    });
  };

  const clearFailedAuthAttempts = (keys: string[]) => {
    for (const key of keys) {
      authFailureMap.delete(key);
    }
  };

  const extractBearerToken = (req: Request): string => {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return '';
    return auth.slice(7).trim();
  };

  const cleanupExpiredSessions = () => {
    const now = new Date().toISOString();
    db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
  };

  const resolveAuditContextForRequest = (req: Request): AuditContext => {
    cleanupExpiredSessions();
    const defBranch = ensureDefaultBranch();
    const rawToken = extractBearerToken(req);
    if (!rawToken) {
      return {
        authenticated: false,
        token: '',
        rawToken: '',
        userId: '',
        userName: '',
        gender: 'male',
        branchId: defBranch.id,
        branchName: defBranch.name,
        isAdmin: false,
        adminUnlocked: false,
        permissions: null,
      };
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = db
      .prepare('SELECT * FROM auth_sessions WHERE token = ?')
      .get(tokenHash) as AuthSessionRow | undefined;
    if (!session) {
      return {
        authenticated: false,
        token: '',
        rawToken: '',
        userId: '',
        userName: '',
        gender: 'male',
        branchId: defBranch.id,
        branchName: defBranch.name,
        isAdmin: false,
        adminUnlocked: false,
        permissions: null,
      };
    }

    const policy = getSecurityPolicy();
    const lastActiveMs = Date.parse(session.last_active_at || session.created_at);
    const nowMs = Date.now();
    if (Number.isFinite(lastActiveMs) && nowMs - lastActiveMs > policy.sessionIdleMinutes * 60_000) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(session.token);
      logSecurityEvent({
        eventType: 'SESSION_IDLE_EXPIRED',
        severity: 'low',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        username: session.user_name || session.user_id,
        message: `Session expirée après ${policy.sessionIdleMinutes} min d'inactivité.`,
        blocked: false,
      });
      return {
        authenticated: false,
        token: '',
        rawToken: '',
        userId: '',
        userName: '',
        gender: 'male',
        branchId: defBranch.id,
        branchName: defBranch.name,
        isAdmin: false,
        adminUnlocked: false,
        permissions: null,
      };
    }

    if (!Number.isFinite(lastActiveMs) || nowMs - lastActiveMs > 30_000) {
      db.prepare('UPDATE auth_sessions SET last_active_at = ? WHERE token = ?').run(
        new Date(nowMs).toISOString(),
        session.token
      );
    }

    let branchId = session.active_branch_id || defBranch.id;
    let branchName = session.active_branch_name || defBranch.name;
    if (branchId) {
      const bRow = db
        .prepare('SELECT id, name, is_active FROM branches WHERE id = ?')
        .get(branchId) as { id: string; name: string; is_active: number } | undefined;
      if (bRow && bRow.is_active) {
        branchId = bRow.id;
        branchName = bRow.name;
      } else {
        branchId = defBranch.id;
        branchName = defBranch.name;
      }
    }

    if (session.session_type === 'admin') {
      return {
        authenticated: true,
        token: session.token,
        rawToken,
        userId: session.user_id || 'admin',
        userName: session.user_name || 'Administrateur',
        gender: session.user_gender === 'female' ? 'female' : 'male',
        branchId,
        branchName,
        isAdmin: true,
        adminUnlocked: Boolean(session.admin_unlocked) || !isAdminConfigured(),
        permissions: createFullPermissions(),
      };
    }

    const userRow = session.user_id
      ? (db.prepare('SELECT * FROM app_users WHERE id = ?').get(session.user_id) as
          | AppUserRow
          | undefined)
      : undefined;
    if (!userRow || !userRow.is_active) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(session.token);
      return {
        authenticated: false,
        token: '',
        rawToken: '',
        userId: '',
        userName: '',
        gender: 'male',
        branchId: defBranch.id,
        branchName: defBranch.name,
        isAdmin: false,
        adminUnlocked: false,
        permissions: null,
      };
    }

    const mappedUser = mapAppUserRow(userRow);
    return {
      authenticated: true,
      token: session.token,
      rawToken,
      userId: mappedUser.id,
      userName: mappedUser.fullName,
      gender: mappedUser.gender,
      branchId,
      branchName,
      isAdmin: mappedUser.isAdmin,
      adminUnlocked: Boolean(session.admin_unlocked),
      permissions: mappedUser.permissions,
    };
  };

  const buildAuthStatusPayload = (ctx: AuditContext) => {
    const defBranch = ensureDefaultBranch();
    const branches = (
      db
        .prepare('SELECT * FROM branches WHERE is_active = 1 ORDER BY is_default DESC, created_at ASC')
        .all() as BranchRow[]
    ).map(mapBranchRow);
    const activeUsers = (
      db
        .prepare('SELECT * FROM app_users WHERE is_active = 1 ORDER BY is_admin DESC, full_name ASC')
        .all() as AppUserRow[]
    ).map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      gender: (u.gender === 'female' ? 'female' : 'male') as UserGender,
      defaultBranchId: u.default_branch_id || defBranch.id,
      isAdmin: Boolean(u.is_admin),
    }));

    const activeUserRecord =
      ctx.authenticated && ctx.userId && ctx.userId !== 'admin'
        ? (() => {
            const row = db
              .prepare('SELECT * FROM app_users WHERE id = ?')
              .get(ctx.userId) as AppUserRow | undefined;
            return row ? mapAppUserRow(row) : null;
          })()
        : ctx.authenticated && ctx.isAdmin
          ? {
              id: 'admin',
              username: 'admin',
              fullName: ctx.userName || 'Administrateur',
              gender: ctx.gender,
              isAdmin: true,
              isActive: true,
              defaultBranchId: ctx.branchId || defBranch.id,
              permissions: createFullPermissions(),
              createdAt: '',
              updatedAt: '',
            }
          : null;

    const installId = getOrCreateInstallId();
    const edition = getEffectiveVendorEdition();
    const vendorKeyInfo = getEffectiveVendorPublicKeyInfo();
    const license = evaluateServerLicenseState();

    return {
      adminConfigured: isAdminConfigured(),
      adminRecoveryQuestion: getShopSetting('admin_recovery_question'),
      multiUserActive: activeUsers.length > 0,
      authenticated: ctx.authenticated,
      adminUnlocked: ctx.adminUnlocked || !isAdminConfigured(),
      activeUser: activeUserRecord,
      activeBranchId: ctx.branchId || defBranch.id,
      activeBranchName: ctx.branchName || defBranch.name,
      branches,
      usersSummary: activeUsers,
      installId,
      edition,
      vendorRecoveryConfigured: Boolean(vendorKeyInfo.gapub),
      vendorRecoveryPublicKey: vendorKeyInfo.gapub,
      vendorRecoveryFingerprint: vendorKeyInfo.fingerprint,
      vendorPublicKeyPinnedByEnv: vendorKeyInfo.pinnedByEnv,
      vendorSupportWhatsapp: getShopSetting('vendor_support_whatsapp'),
      license,
    };
  };

  const createSessionRow = (params: {
    sessionType: 'admin' | 'user';
    userId: string;
    userName: string;
    gender: UserGender;
    isAdmin: boolean;
    adminUnlocked: boolean;
    branchId: string;
    branchName: string;
    req?: Request;
  }): { rawToken: string; tokenHash: string } => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    const ipAddress = params.req ? getClientIp(params.req) : '';
    const userAgent = params.req ? String(params.req.headers['user-agent'] || '').slice(0, 200) : '';
    db.prepare(
      `INSERT INTO auth_sessions (
        token, session_type, user_id, user_name, user_gender,
        is_admin, admin_unlocked, active_branch_id, active_branch_name,
        ip_address, user_agent, last_active_at, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      tokenHash,
      params.sessionType,
      params.userId,
      params.userName,
      params.gender,
      params.isAdmin ? 1 : 0,
      params.adminUnlocked ? 1 : 0,
      params.branchId,
      params.branchName,
      ipAddress,
      userAgent,
      nowIso,
      nowIso,
      expiresAt
    );
    return { rawToken, tokenHash };
  };

  const isPublicApiRoute = (method: string, routePath: string): boolean => {
    if (method === 'GET' && routePath === '/health') return true;
    if (method === 'GET' && routePath === '/settings') return true;
    if (method === 'GET' && routePath === '/products/by-qr') return true;
    if (method === 'GET' && /^\/products\/[^/]+\/digital-file$/.test(routePath)) return true;
    if (method === 'GET' && routePath.startsWith('/media/temp/')) return true;
    if (method === 'GET' && (routePath === '/license/status' || routePath === '/license/check')) {
      return true;
    }
    if (routePath === '/vendor/licenses' || routePath.startsWith('/vendor/licenses/')) {
      return true;
    }
    if (routePath === '/auth/status' && method === 'GET') return true;
    if (
      method === 'POST' &&
      [
        '/auth/login',
        '/auth/logout',
        '/auth/admin/setup',
        '/auth/admin/unlock',
        '/auth/admin/lock',
        '/auth/admin/recover',
        '/auth/admin/vendor-challenge',
        '/auth/admin/vendor-recover',
        '/auth/admin/login',
        '/license/activate',
        '/license/sync-check',
        '/sync/push',
        '/sync/pull',
      ].includes(routePath)
    ) {
      return true;
    }
    return false;
  };

  const isLicenseExemptApiRoute = (method: string, routePath: string): boolean => {
    if (
      method === 'GET' &&
      (routePath === '/health' || routePath === '/settings' || routePath === '/auth/status')
    ) {
      return true;
    }
    if (routePath.startsWith('/license/')) return true;
    if (routePath === '/vendor/licenses' || routePath.startsWith('/vendor/licenses/')) return true;
    if (routePath.startsWith('/auth/')) return true;
    if (routePath.startsWith('/sync/')) return true;
    return false;
  };

  function getEffectiveRemoteLicenseUrlInfo(): { url: string; pinnedByEnv: boolean } {
    const envUrl = getEnvRemoteLicenseUrl();
    if (envUrl) return { url: envUrl, pinnedByEnv: true };
    const saved = getShopSetting('license_remote_url').trim();
    return { url: saved, pinnedByEnv: false };
  }

  function verifyVendorLicenseCodeNode(params: {
    rawCode: string;
    publicKeyInput?: string;
    currentInstallId: string;
    currentEdition?: string;
    nowUnix?: number;
  }):
    | {
        ok: true;
        normalizedToken: string;
        edition: string;
        targetId: string;
        plan: 'TRIAL_EXT' | 'FULL' | 'SUB';
        exp: number;
        issued: number;
        nonce: string;
        expiresAt: string;
        issuedAt: string;
      }
    | {
        ok: false;
        reason: LicenseVerifyErrorReason;
        apiError: string;
      } {
    const parsed = parseVendorLicenseCode(params.rawCode);
    if (!parsed) {
      return { ok: false, reason: 'FORMAT', apiError: mapLicenseVerifyReasonToApiError('FORMAT') };
    }

    const effectivePubRaw = (
      params.publicKeyInput ||
      getEffectiveVendorPublicKeyInfo().gapub ||
      ''
    ).trim();
    const parsedPub = effectivePubRaw ? normalizeVendorPublicKeySync(effectivePubRaw) : null;
    if (!parsedPub) {
      return { ok: false, reason: 'NO_KEY', apiError: mapLicenseVerifyReasonToApiError('NO_KEY') };
    }

    const canonical = buildVendorLicenseCanonicalMessage({
      edition: parsed.edition,
      targetId: parsed.targetId,
      plan: parsed.plan,
      exp: parsed.exp,
      issued: parsed.issued,
      nonce: parsed.nonce,
    });

    try {
      const spkiDer = Buffer.from(parsedPub.gapub.slice(VENDOR_PUB_PREFIX.length), 'base64url');
      const keyObj = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
      const sigOk = crypto.verify(
        'sha256',
        Buffer.from(canonical, 'utf8'),
        { key: keyObj, dsaEncoding: 'ieee-p1363' },
        Buffer.from(parsed.sigBytes)
      );
      if (!sigOk) {
        return {
          ok: false,
          reason: 'INVALID_SIGNATURE',
          apiError: mapLicenseVerifyReasonToApiError('INVALID_SIGNATURE'),
        };
      }
    } catch {
      return {
        ok: false,
        reason: 'INVALID_SIGNATURE',
        apiError: mapLicenseVerifyReasonToApiError('INVALID_SIGNATURE'),
      };
    }

    const currentEdition = sanitizeEditionLabel(params.currentEdition || getEffectiveVendorEdition());
    if (parsed.edition !== '*' && parsed.edition !== currentEdition) {
      return {
        ok: false,
        reason: 'EDITION_MISMATCH',
        apiError: mapLicenseVerifyReasonToApiError('EDITION_MISMATCH'),
      };
    }

    const cleanInstall = params.currentInstallId.trim().toUpperCase();
    if (parsed.targetId !== '*' && parsed.targetId !== 'ANY' && parsed.targetId !== cleanInstall) {
      return {
        ok: false,
        reason: 'INSTALL_MISMATCH',
        apiError: mapLicenseVerifyReasonToApiError('INSTALL_MISMATCH'),
      };
    }

    const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
    if (parsed.exp > 0 && nowUnix >= parsed.exp) {
      return {
        ok: false,
        reason: 'EXPIRED',
        apiError: mapLicenseVerifyReasonToApiError('EXPIRED'),
      };
    }

    return {
      ok: true,
      normalizedToken: parsed.normalizedToken,
      edition: parsed.edition,
      targetId: parsed.targetId,
      plan: parsed.plan,
      exp: parsed.exp,
      issued: parsed.issued,
      nonce: parsed.nonce,
      expiresAt: parsed.exp > 0 ? new Date(parsed.exp * 1000).toISOString() : '',
      issuedAt: new Date(parsed.issued * 1000).toISOString(),
    };
  }

  function evaluateServerLicenseState(): LicenseInfo {
    const installId = getOrCreateInstallId();
    const edition = getEffectiveVendorEdition();
    const vendorKeyInfo = getEffectiveVendorPublicKeyInfo();
    const publicKeyConfigured = Boolean(vendorKeyInfo.gapub);
    const remoteInfo = getEffectiveRemoteLicenseUrlInfo();
    const enforcementActive = Boolean(publicKeyConfigured || remoteInfo.url);

    const wallNowMs = Date.now();
    const wallNowIso = new Date(wallNowMs).toISOString();

    let trialStartedAt = getShopSetting('license_trial_started_at').trim();
    let trialStartedMs = trialStartedAt ? Date.parse(trialStartedAt) : NaN;
    if (!Number.isFinite(trialStartedMs)) {
      trialStartedAt = wallNowIso;
      trialStartedMs = wallNowMs;
      setShopSetting('license_trial_started_at', trialStartedAt);
    }

    const lastSeenRaw = (
      getShopSetting('license_trial_last_seen_at') || getShopSetting('license_last_seen_at')
    ).trim();
    const parsedLastSeenMs = lastSeenRaw ? Date.parse(lastSeenRaw) : NaN;
    const lastSeenMs = Number.isFinite(parsedLastSeenMs) ? parsedLastSeenMs : trialStartedMs;

    const clockTampered = wallNowMs < lastSeenMs - 3_600_000;
    const effectiveNowMs = Math.max(wallNowMs, lastSeenMs, trialStartedMs);
    const effectiveNowUnix = Math.floor(effectiveNowMs / 1000);

    if (!clockTampered && wallNowMs > lastSeenMs) {
      setShopSetting('license_trial_last_seen_at', wallNowIso);
    }

    const remoteStatusRaw = getShopSetting('license_remote_status').trim().toLowerCase();
    const remoteStatus: LicenseInfo['remoteStatus'] = (
      ['active', 'trial', 'suspended', 'expired', 'unreachable'].includes(remoteStatusRaw)
        ? remoteStatusRaw
        : ''
    ) as LicenseInfo['remoteStatus'];
    const remotePlanRaw = getShopSetting('license_remote_plan').trim().toUpperCase();
    const remoteExpiresAt = getShopSetting('license_remote_expires_at').trim();
    const remoteTrialDaysRaw = getShopSetting('license_remote_trial_days').trim();
    const remoteMessage = getShopSetting('license_remote_message').trim();
    const remoteLastCheckedAt = getShopSetting('license_remote_last_checked_at').trim();
    const supportWhatsapp = getShopSetting('vendor_support_whatsapp').trim();
    const activatedAt = getShopSetting('license_activated_at').trim();

    const savedTrialDays = Number(getShopSetting('license_trial_days').trim());
    const trialDays = clampTrialDays(
      remoteTrialDaysRaw ||
        (Number.isFinite(savedTrialDays) && savedTrialDays >= 1
          ? savedTrialDays
          : getEnvTrialDays()),
      7
    );
    if (!getShopSetting('license_trial_days').trim()) {
      setShopSetting('license_trial_days', String(getEnvTrialDays()));
    }

    const baseTrialEndsMs = trialStartedMs + trialDays * 86_400_000;
    const rawOfflineCode = (
      getShopSetting('license_offline_token') || getShopSetting('license_activation_token')
    ).trim();

    const offlineCheck =
      rawOfflineCode && publicKeyConfigured
        ? verifyVendorLicenseCodeNode({
            rawCode: rawOfflineCode,
            publicKeyInput: vendorKeyInfo.gapub,
            currentInstallId: installId,
            currentEdition: edition,
            nowUnix: effectiveNowUnix,
          })
        : null;

    if (!enforcementActive) {
      const remMs = baseTrialEndsMs - effectiveNowMs;
      return {
        enforcementActive: false,
        status: 'unconfigured',
        plan: 'TRIAL',
        mode: 'none',
        installId,
        edition,
        trialDays,
        trialStartedAt: new Date(trialStartedMs).toISOString(),
        trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
        daysRemaining: Math.max(0, Math.ceil(remMs / 86_400_000)),
        hoursRemaining: Math.max(0, Math.ceil(remMs / 3_600_000)),
        expiresAt: new Date(baseTrialEndsMs).toISOString(),
        activatedAt,
        remoteUrl: remoteInfo.url,
        remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
        remoteStatus,
        remoteMessage,
        remoteLastCheckedAt,
        clockTampered,
        supportWhatsapp,
        publicKeyConfigured,
      };
    }

    if (remoteStatus === 'suspended') {
      return {
        enforcementActive: true,
        status: 'suspended',
        plan: (['TRIAL', 'TRIAL_EXT', 'FULL', 'SUB'].includes(remotePlanRaw)
          ? remotePlanRaw
          : 'TRIAL') as LicensePlanKind,
        mode: remoteInfo.url ? 'online_remote' : 'trial',
        installId,
        edition,
        trialDays,
        trialStartedAt: new Date(trialStartedMs).toISOString(),
        trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
        daysRemaining: 0,
        hoursRemaining: 0,
        expiresAt: remoteExpiresAt,
        activatedAt,
        licenseNonce: offlineCheck?.ok ? offlineCheck.nonce : undefined,
        remoteUrl: remoteInfo.url,
        remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
        remoteStatus,
        remoteMessage,
        remoteLastCheckedAt,
        clockTampered,
        supportWhatsapp,
        publicKeyConfigured,
      };
    }

    if (offlineCheck?.ok && (offlineCheck.plan === 'FULL' || offlineCheck.plan === 'SUB')) {
      const isLifetime = offlineCheck.plan === 'FULL' && offlineCheck.exp === 0;
      const expMs = offlineCheck.exp > 0 ? offlineCheck.exp * 1000 : 0;
      const remMs = isLifetime ? 0 : Math.max(0, expMs - effectiveNowMs);
      const status: LicenseStatusKind =
        offlineCheck.plan === 'FULL' ? 'licensed_full' : 'licensed_sub';
      return {
        enforcementActive: true,
        status,
        plan: offlineCheck.plan,
        mode: remoteInfo.url && remoteStatus === 'active' ? 'combined' : 'offline_code',
        installId,
        edition,
        trialDays,
        trialStartedAt: new Date(trialStartedMs).toISOString(),
        trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
        daysRemaining: isLifetime ? 9999 : Math.max(1, Math.ceil(remMs / 86_400_000)),
        hoursRemaining: isLifetime ? 9999 * 24 : Math.max(1, Math.ceil(remMs / 3_600_000)),
        expiresAt: offlineCheck.expiresAt,
        activatedAt: activatedAt || offlineCheck.issuedAt,
        licenseNonce: offlineCheck.nonce,
        remoteUrl: remoteInfo.url,
        remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
        remoteStatus,
        remoteMessage,
        remoteLastCheckedAt,
        clockTampered,
        supportWhatsapp,
        publicKeyConfigured,
      };
    }

    const remoteCheckedMs = remoteLastCheckedAt ? Date.parse(remoteLastCheckedAt) : NaN;
    const remoteWithinGrace =
      Boolean(remoteInfo.url) &&
      Number.isFinite(remoteCheckedMs) &&
      effectiveNowMs - remoteCheckedMs <= 7 * 86_400_000;
    const remoteExpMs = remoteExpiresAt ? Date.parse(remoteExpiresAt) : NaN;
    const remoteNotExpired =
      !remoteExpiresAt || (Number.isFinite(remoteExpMs) && remoteExpMs > effectiveNowMs);

    if (remoteInfo.url && remoteStatus === 'active' && remoteWithinGrace && remoteNotExpired) {
      const resolvedPlan: LicensePlanKind = remotePlanRaw === 'SUB' ? 'SUB' : 'FULL';
      const isLifetimeRemote = resolvedPlan === 'FULL' && !remoteExpiresAt;
      const remMs =
        !isLifetimeRemote && Number.isFinite(remoteExpMs)
          ? Math.max(0, remoteExpMs - effectiveNowMs)
          : 0;
      return {
        enforcementActive: true,
        status: resolvedPlan === 'SUB' ? 'licensed_sub' : 'licensed_full',
        plan: resolvedPlan,
        mode: 'online_remote',
        installId,
        edition,
        trialDays,
        trialStartedAt: new Date(trialStartedMs).toISOString(),
        trialEndsAt: new Date(baseTrialEndsMs).toISOString(),
        daysRemaining:
          isLifetimeRemote || !Number.isFinite(remoteExpMs)
            ? 9999
            : Math.max(1, Math.ceil(remMs / 86_400_000)),
        hoursRemaining:
          isLifetimeRemote || !Number.isFinite(remoteExpMs)
            ? 9999 * 24
            : Math.max(1, Math.ceil(remMs / 3_600_000)),
        expiresAt: remoteExpiresAt,
        activatedAt: activatedAt || remoteLastCheckedAt,
        remoteUrl: remoteInfo.url,
        remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
        remoteStatus,
        remoteMessage,
        remoteLastCheckedAt,
        clockTampered,
        supportWhatsapp,
        publicKeyConfigured,
      };
    }

    const extMs = offlineCheck?.ok && offlineCheck.plan === 'TRIAL_EXT' ? offlineCheck.exp * 1000 : 0;
    const effectiveTrialEndsMs = Math.max(baseTrialEndsMs, extMs);
    const hasTrialExt = extMs > baseTrialEndsMs;
    const remMs = effectiveTrialEndsMs - effectiveNowMs;
    const trialExpired = remoteStatus === 'expired' || clockTampered || remMs <= 0;

    return {
      enforcementActive: true,
      status: trialExpired ? 'expired' : 'trial',
      plan: hasTrialExt ? 'TRIAL_EXT' : 'TRIAL',
      mode: remoteInfo.url
        ? hasTrialExt
          ? 'combined'
          : 'trial'
        : hasTrialExt
          ? 'offline_code'
          : 'trial',
      installId,
      edition,
      trialDays,
      trialStartedAt: new Date(trialStartedMs).toISOString(),
      trialEndsAt: new Date(effectiveTrialEndsMs).toISOString(),
      daysRemaining: trialExpired ? 0 : Math.max(1, Math.ceil(remMs / 86_400_000)),
      hoursRemaining: trialExpired ? 0 : Math.max(1, Math.ceil(remMs / 3_600_000)),
      expiresAt: new Date(effectiveTrialEndsMs).toISOString(),
      activatedAt: hasTrialExt ? activatedAt || (offlineCheck?.ok ? offlineCheck.issuedAt : '') || '' : activatedAt,
      licenseNonce: offlineCheck?.ok ? offlineCheck.nonce : undefined,
      remoteUrl: remoteInfo.url,
      remoteUrlPinnedByEnv: remoteInfo.pinnedByEnv,
      remoteStatus,
      remoteMessage,
      remoteLastCheckedAt,
      clockTampered,
      supportWhatsapp,
      publicKeyConfigured,
    };
  }

  async function assertSafeOutboundLicenseUrlNode(rawUrl: string): Promise<URL> {
    return assertPublicHttpUrl(rawUrl);
  }

  async function syncRemoteLicenseStatusNode(): Promise<LicenseInfo> {
    const remoteInfo = getEffectiveRemoteLicenseUrlInfo();
    if (!remoteInfo.url) {
      return evaluateServerLicenseState();
    }

    const installId = getOrCreateInstallId();
    const edition = getEffectiveVendorEdition();
    const nowIso = new Date().toISOString();

    try {
      let currentUrl = await assertSafeOutboundLicenseUrlNode(remoteInfo.url);
      if (!currentUrl.pathname.toLowerCase().endsWith('.json')) {
        currentUrl.searchParams.set('installId', installId);
        currentUrl.searchParams.set('edition', edition);
      }

      let response: globalThis.Response | null = null;
      for (let hop = 0; hop < 3; hop += 1) {
        const res = await fetch(currentUrl.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location) throw new Error('EMPTY_REDIRECT');
          const nextUrl = new URL(location, currentUrl);
          currentUrl = await assertSafeOutboundLicenseUrlNode(nextUrl.toString());
          continue;
        }
        response = res;
        break;
      }

      if (!response || !response.ok) {
        throw new Error(`HTTP_${response?.status || 0}`);
      }

      const rawText = await response.text();
      if (rawText.length > 512_000) {
        throw new Error('REMOTE_PAYLOAD_TOO_LARGE');
      }
      const json = JSON.parse(rawText) as Record<string, unknown>;

      let entry: Record<string, unknown> = json;
      let defaultTrialDays = json.defaultTrialDays;

      if (json.clients && typeof json.clients === 'object' && !Array.isArray(json.clients)) {
        const clientsMap = json.clients as Record<string, unknown>;
        const matched = (clientsMap[installId] ||
          clientsMap['*'] ||
          clientsMap['ALL'] ||
          {}) as Record<string, unknown>;
        entry = matched;
      } else if (Array.isArray(json.licenses)) {
        const arr = json.licenses as Array<Record<string, unknown>>;
        const matched =
          arr.find((r) => String(r?.installId || r?.id || '').trim().toUpperCase() === installId) ||
          arr.find((r) => String(r?.installId || r?.id || '').trim() === '*');
        entry = matched || {};
      }

      const serverTimeRaw =
        (typeof entry.serverTime === 'string' && entry.serverTime) ||
        (typeof json.serverTime === 'string' && json.serverTime) ||
        response.headers.get('date') ||
        '';
      if (serverTimeRaw) {
        const srvMs = Date.parse(serverTimeRaw);
        const curLastSeen = Date.parse(
          getShopSetting('license_trial_last_seen_at') ||
            getShopSetting('license_trial_started_at') ||
            '0'
        );
        if (Number.isFinite(srvMs) && (!Number.isFinite(curLastSeen) || srvMs > curLastSeen)) {
          setShopSetting('license_trial_last_seen_at', new Date(srvMs).toISOString());
        }
      }

      const nextStatusRaw = String(entry.status || 'trial').trim().toLowerCase();
      const nextStatus = ['active', 'trial', 'suspended', 'expired'].includes(nextStatusRaw)
        ? nextStatusRaw
        : 'trial';
      const nextPlan = String(entry.plan || 'TRIAL').trim().toUpperCase().slice(0, 24);
      const nextExpiresAt =
        typeof entry.expiresAt === 'string' ? entry.expiresAt.trim().slice(0, 48) : '';
      const nextTrialDaysVal = entry.trialDays ?? defaultTrialDays;
      const nextTrialDays =
        nextTrialDaysVal !== undefined && nextTrialDaysVal !== null && String(nextTrialDaysVal).trim()
          ? String(clampTrialDays(nextTrialDaysVal, 7))
          : '';
      const nextMessage =
        typeof entry.message === 'string' ? entry.message.trim().slice(0, 240) : '';

      const remoteCode =
        typeof entry.licenseCode === 'string'
          ? entry.licenseCode
          : typeof entry.token === 'string'
            ? entry.token
            : '';
      if (remoteCode.trim()) {
        const check = verifyVendorLicenseCodeNode({
          rawCode: remoteCode,
          currentInstallId: installId,
          currentEdition: edition,
        });
        if (check.ok) {
          setShopSetting('license_offline_token', check.normalizedToken);
          setShopSetting('license_activated_at', nowIso);
        }
      }

      const tx = db.transaction(() => {
        setShopSetting('license_remote_status', nextStatus);
        setShopSetting('license_remote_plan', nextPlan);
        setShopSetting('license_remote_expires_at', nextExpiresAt);
        setShopSetting('license_remote_trial_days', nextTrialDays);
        setShopSetting('license_remote_message', nextMessage);
        setShopSetting('license_remote_last_checked_at', nowIso);
        setShopSetting('license_remote_fail_count', '0');
      });
      tx();
    } catch (err) {
      const failCount = Number(getShopSetting('license_remote_fail_count') || '0') + 1;
      const errMsg = err instanceof Error ? err.message : 'UNREACHABLE';
      setShopSetting('license_remote_status', 'unreachable');
      setShopSetting('license_remote_message', errMsg.slice(0, 180));
      setShopSetting('license_remote_fail_count', String(failCount));
    }

    return evaluateServerLicenseState();
  }

  // Initialize install ID & trial state at boot
  evaluateServerLicenseState();

  const hasPermissionForRoute = (
    method: string,
    routePath: string,
    perms: UserPermissions
  ): boolean => {
    if (method === 'DELETE') {
      if (
        routePath.startsWith('/auth/') ||
        routePath.startsWith('/branches/') ||
        routePath.startsWith('/users/')
      ) {
        return true;
      }
      return Boolean(perms.canDeleteRecords);
    }
    if (method === 'POST' && (routePath === '/pos/sales' || routePath === '/pos/bl-sequence')) {
      return Boolean(perms.canCreateSales);
    }
    if (method === 'POST' && /^\/pos\/sales\/[^/]+\/convert$/.test(routePath)) {
      return Boolean(perms.canConvertBl);
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/products' ||
        routePath === '/products/import' ||
        routePath.startsWith('/products/'))
    ) {
      return Boolean(perms.canManageProducts);
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/warehouses' || routePath.startsWith('/warehouses/'))
    ) {
      return Boolean(perms.visibleSections?.warehouses);
    }
    if (method === 'POST' && routePath === '/adjustments') {
      return Boolean(perms.visibleSections?.adjustments || perms.canManageProducts);
    }
    if (method === 'POST' && routePath === '/exit-slips') {
      return Boolean(perms.canManageExitSlips);
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/purchase-orders' || routePath === '/entry-slips')
    ) {
      return Boolean(perms.canManagePurchases);
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/suppliers' || routePath.startsWith('/suppliers/'))
    ) {
      return Boolean(perms.visibleSections?.suppliers || perms.canManagePurchases);
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/customers' || routePath.startsWith('/customers/'))
    ) {
      return Boolean(perms.visibleSections?.customers || perms.canCreateSales);
    }
    if (method === 'POST' && (routePath === '/credit-slips' || routePath.startsWith('/credit-slips/'))) {
      return Boolean(perms.canManageCreditSlips);
    }
    if (method === 'POST' && routePath === '/sales-quotes') {
      return Boolean(perms.canManageQuotes);
    }
    if (method === 'POST' && routePath === '/return-slips') {
      return Boolean(perms.canManageReturns);
    }
    if (method === 'POST' && routePath === '/cash-vouchers') {
      return Boolean(perms.canManageCashVouchers);
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/shipments' || routePath.startsWith('/shipments/'))
    ) {
      return Boolean(
        perms.canManageShipments || perms.visibleSections?.shipments || perms.canCreateSales
      );
    }
    if (
      (method === 'POST' || method === 'PUT') &&
      (routePath === '/payment-instruments' || routePath.startsWith('/payment-instruments/'))
    ) {
      return Boolean(perms.visibleSections?.portfolio || perms.canCreateSales);
    }
    if (method === 'POST' && routePath === '/auth/switch-branch') {
      return Boolean(perms.canSwitchBranch);
    }
    if (method === 'GET' && routePath === '/backup/export-zip') {
      return Boolean(perms.visibleSections?.settings);
    }
    if (routePath === '/sync/lan-status' || routePath === '/sync/lan-config') {
      return Boolean(perms.visibleSections?.settings);
    }
    if (routePath === '/tpe/status' || routePath === '/tpe/readers') {
      return Boolean(
        perms.canCreateSales ||
          perms.visibleSections?.caisse ||
          perms.visibleSections?.settings ||
          perms.visibleSections?.customers
      );
    }
    if (routePath.startsWith('/tpe/')) {
      return Boolean(
        perms.canCreateSales ||
          perms.visibleSections?.caisse ||
          perms.visibleSections?.customers
      );
    }
    if (method === 'GET' && routePath.startsWith('/export/')) {
      return Boolean(
        perms.visibleSections?.reports ||
          perms.visibleSections?.inventory ||
          perms.visibleSections?.settings
      );
    }
    return true;
  };

  let syncServerRevision = 1;
  const syncSseClients = new Set<Response>();
  const broadcastSyncRevision = () => {
    syncServerRevision += 1;
    const payload = JSON.stringify({
      rev: syncServerRevision,
      ts: new Date().toISOString(),
    });
    for (const client of syncSseClients) {
      try {
        client.write(`data: ${payload}\n\n`);
      } catch {
        syncSseClients.delete(client);
      }
    }
  };

  const mainServerPort = Number(process.env.PORT) || 3000;
  let lanServerInstance: http.Server | null = null;
  let lanServerActivePort = 0;
  let lanServerLastError = '';

  const clampLanPort = (raw: unknown): number => {
    const n = Math.trunc(Number(raw));
    if (!Number.isFinite(n) || n < 1024 || n > 65535) return 3789;
    if (n === mainServerPort) return n === 3789 ? 3790 : 3789;
    return n;
  };

  const stopLanHttpServer = async (): Promise<void> => {
    const existing = lanServerInstance;
    lanServerInstance = null;
    lanServerActivePort = 0;
    if (!existing) return;
    await new Promise<void>((resolve) => {
      try {
        existing.close(() => resolve());
      } catch {
        resolve();
      }
    });
  };

  const startLanHttpServer = async (requestedPort: number): Promise<void> => {
    const targetPort = clampLanPort(requestedPort);
    if (lanServerInstance && lanServerInstance.listening && lanServerActivePort === targetPort) {
      lanServerLastError = '';
      return;
    }
    await stopLanHttpServer();
    await new Promise<void>((resolve) => {
      const server = http.createServer(app);
      const onStartupError = (err: Error) => {
        lanServerLastError = err.message || 'LAN_SERVER_ERROR';
        lanServerInstance = null;
        lanServerActivePort = 0;
        resolve();
      };
      server.once('error', onStartupError);
      server.listen(targetPort, '0.0.0.0', () => {
        server.removeListener('error', onStartupError);
        server.on('error', (err) => {
          lanServerLastError = err.message || 'LAN_SERVER_ERROR';
        });
        lanServerInstance = server;
        lanServerActivePort = targetPort;
        lanServerLastError = '';
        resolve();
      });
    });
  };

  const buildLanSyncStatusPayload = (): LanSyncStatus => {
    const enabled = getShopSetting('lan_sync_enabled') === '1';
    const port = lanServerActivePort || clampLanPort(getShopSetting('lan_sync_port') || 3789);
    const token = getOrCreateLanSyncToken();
    const ips = getLanIpv4Addresses();
    const running = Boolean(lanServerInstance && lanServerInstance.listening);
    return {
      supported: true,
      enabled,
      running,
      port,
      actualPort: running ? lanServerActivePort : 0,
      token,
      ips,
      urls: ips.map((ip) => `http://${ip}:${port}`),
      pairUrls: ips.map((ip) => `http://${ip}:${port}/?lanPair=${encodeURIComponent(token)}`),
      error: lanServerLastError || undefined,
    };
  };

  const SYNC_TRANSPORT_ROUTES = new Set([
    '/sync/ping',
    '/sync/snapshot',
    '/sync/apply-merged',
    '/sync/merge',
    '/sync/events',
  ]);

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const rateEntry = apiRateWindowMap.get(ip);
    if (!rateEntry || now - rateEntry.windowStart >= API_RATE_WINDOW_MS) {
      apiRateWindowMap.set(ip, { count: 1, windowStart: now, lastLoggedAt: 0 });
    } else {
      rateEntry.count += 1;
      if (rateEntry.count > API_RATE_MAX_REQUESTS) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((rateEntry.windowStart + API_RATE_WINDOW_MS - now) / 1000)
        );
        if (now - rateEntry.lastLoggedAt > 15_000) {
          rateEntry.lastLoggedAt = now;
          logSecurityEvent({
            eventType: 'RATE_LIMIT_EXCEEDED',
            severity: 'high',
            ipAddress: ip,
            userAgent: String(req.headers['user-agent'] || ''),
            routePath: req.path,
            message: `Rafale excessive de requêtes API bloquée (${rateEntry.count} req/min).`,
            blocked: true,
          });
        }
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({ error: 'RATE_LIMITED', retryAfterSeconds });
        return;
      }
    }

    const method = req.method.toUpperCase();
    const routePath = req.path || '/';
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const isLegacySyncRoute = routePath === '/sync/push' || routePath === '/sync/pull';
    const isSyncTransportRoute = SYNC_TRANSPORT_ROUTES.has(routePath);
    const suppliedSyncToken = extractLanSyncHeaderToken(req);

    if (isSyncTransportRoute && suppliedSyncToken && !isValidLanTokenCandidate(suppliedSyncToken)) {
      res.status(401).json({ error: 'SYNC_INVALID_TOKEN' });
      return;
    }

    const hasValidSyncHeaderToken =
      isSyncTransportRoute && Boolean(suppliedSyncToken) && isValidLanTokenCandidate(suppliedSyncToken);
    const hasValidLanCookie =
      isSyncTransportRoute && isValidLanTokenCandidate(extractLanPairCookie(req));

    if (isLegacySyncRoute || isSyncTransportRoute) {
      if (originHeader && (isLegacySyncRoute || method === 'OPTIONS' || hasValidSyncHeaderToken)) {
        res.setHeader('Access-Control-Allow-Origin', originHeader);
        res.setHeader('Vary', 'Origin');
      }
      if (method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Token, Authorization');
        res.status(204).end();
        return;
      }
      if (hasValidSyncHeaderToken) {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Token, Authorization');
      }
    }

    const bypassOriginCheck = isLegacySyncRoute || hasValidSyncHeaderToken;
    if (
      !bypassOriginCheck &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
      originHeader &&
      originHeader !== 'null'
    ) {
      try {
        const parsedOriginHost = new URL(originHeader).host.toLowerCase();
        const reqHost = String(req.get('host') || '').trim().toLowerCase();
        const envAppHost = (() => {
          const env = (process.env.APP_URL || '').trim();
          if (!env) return '';
          try {
            return new URL(env).host.toLowerCase();
          } catch {
            return '';
          }
        })();
        const isLocalOrigin =
          parsedOriginHost.startsWith('localhost:') ||
          parsedOriginHost === 'localhost' ||
          parsedOriginHost.startsWith('127.0.0.1:');
        const allowedOrigin =
          (reqHost && parsedOriginHost === reqHost) ||
          (envAppHost && parsedOriginHost === envAppHost) ||
          (isLocalOrigin && (!reqHost || reqHost.startsWith('localhost:') || reqHost.startsWith('127.0.0.1:')));
        if (!allowedOrigin) {
          logSecurityEvent({
            eventType: 'CSRF_ORIGIN_MISMATCH',
            severity: 'high',
            ipAddress: ip,
            userAgent: String(req.headers['user-agent'] || ''),
            routePath,
            message: `Origine externe refusée : ${originHeader}`,
            blocked: true,
          });
          res.status(403).json({ error: 'FORBIDDEN_ORIGIN' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'FORBIDDEN_ORIGIN' });
        return;
      }
    }

    const ctx = resolveAuditContextForRequest(req);
    const multiUser = isMultiUserActive();
    const adminConf = isAdminConfigured();
    const syncAuthorized = hasValidSyncHeaderToken || hasValidLanCookie;

    if (!isPublicApiRoute(method, routePath) && !syncAuthorized) {
      if (multiUser && !ctx.authenticated) {
        res.status(401).json({ error: 'AUTH_REQUIRED' });
        return;
      }

      const isAdminOnlyRoute =
        (method === 'PUT' && routePath === '/settings') ||
        (routePath === '/auth/admin/update' && method === 'PUT') ||
        (routePath === '/auth/admin/vendor-settings' && method === 'PUT') ||
        (routePath === '/auth/admin/vendor-config' && method === 'PUT') ||
        ((method === 'POST' || method === 'PUT' || method === 'DELETE') &&
          (routePath === '/branches' || routePath.startsWith('/branches/'))) ||
        (routePath === '/users' || routePath.startsWith('/users/')) ||
        routePath.startsWith('/security/') ||
        (method === 'POST' && (routePath.startsWith('/backup/restore-zip') || routePath === '/backup/merge-zip'));

      if (isAdminOnlyRoute || (method === 'PUT' && routePath === '/license/public-key')) {
        const hasAdminAccess = adminConf ? ctx.adminUnlocked : !multiUser || ctx.isAdmin;
        if (!hasAdminAccess) {
          logSecurityEvent({
            eventType: 'ADMIN_ACCESS_DENIED',
            severity: 'high',
            ipAddress: ip,
            userAgent: String(req.headers['user-agent'] || ''),
            routePath,
            username: ctx.userName || 'anonymous',
            message: `Accès administrateur refusé sur ${method} ${routePath}.`,
            blocked: true,
          });
          res.status(403).json({ error: 'ADMIN_REQUIRED' });
          return;
        }
      }

      if (ctx.authenticated && !ctx.isAdmin && ctx.permissions) {
        if (!hasPermissionForRoute(method, routePath, ctx.permissions)) {
          logSecurityEvent({
            eventType: 'PERMISSION_DENIED',
            severity: 'medium',
            ipAddress: ip,
            userAgent: String(req.headers['user-agent'] || ''),
            routePath,
            username: ctx.userName,
            message: `Action non autorisée refusée pour ${ctx.userName} sur ${method} ${routePath}.`,
            blocked: true,
          });
          res.status(403).json({ error: 'FORBIDDEN_PERMISSION' });
          return;
        }
      }
    }

    if (!isLicenseExemptApiRoute(method, routePath)) {
      const lic = evaluateServerLicenseState();
      if (lic.enforcementActive && (lic.status === 'expired' || lic.status === 'suspended')) {
        res.status(402).json({
          error: lic.status === 'suspended' ? 'LICENSE_SUSPENDED' : 'LICENSE_EXPIRED',
          license: lic,
        });
        return;
      }
    }

    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
      !routePath.startsWith('/sync/') &&
      !routePath.startsWith('/auth/') &&
      !routePath.startsWith('/license/') &&
      !routePath.startsWith('/security/') &&
      !routePath.startsWith('/backup/')
    ) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          broadcastSyncRevision();
        }
      });
    }

    auditContextStorage.run(ctx, () => next());
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // --- Auth, Admin Lock, Multi-Branch & Multi-User Routes ---
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    res.json(buildAuthStatusPayload(getCurrentAudit()));
  });

  app.post('/api/auth/admin/setup', (req: Request, res: Response) => {
    if (isAdminConfigured()) {
      res.status(409).json({ error: 'ADMIN_ALREADY_CONFIGURED' });
      return;
    }
    const body = req.body as {
      password?: string;
      recoveryQuestion?: string;
      recoveryAnswer?: string;
    };
    const password = typeof body?.password === 'string' ? body.password : '';
    const recoveryQuestion =
      typeof body?.recoveryQuestion === 'string' ? body.recoveryQuestion.trim().slice(0, 160) : '';
    const recoveryAnswer = normalizeRecoveryAnswer(body?.recoveryAnswer || '');

    const policy = getSecurityPolicy();
    if (password.length < 4) {
      res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
      return;
    }
    if (!isPasswordStrongEnough(password, policy.requireStrongPasswords)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }
    if (!recoveryQuestion || !recoveryAnswer) {
      res.status(400).json({ error: 'RECOVERY_QA_REQUIRED' });
      return;
    }

    const pwdHashed = hashSecret(password);
    const ansHashed = hashSecret(recoveryAnswer);
    const recoveryKey = generateRecoveryKeyCode();
    const keyHashed = hashSecret(recoveryKey.toUpperCase());

    const tx = db.transaction(() => {
      setShopSetting('admin_password_hash', pwdHashed.hash);
      setShopSetting('admin_password_salt', pwdHashed.salt);
      setShopSetting('admin_recovery_question', recoveryQuestion);
      setShopSetting('admin_recovery_answer_hash', ansHashed.hash);
      setShopSetting('admin_recovery_answer_salt', ansHashed.salt);
      setShopSetting('admin_recovery_key_hash', keyHashed.hash);
      setShopSetting('admin_recovery_key_salt', keyHashed.salt);
    });
    tx();

    const cur = getCurrentAudit();
    let tokenHash = cur.token;
    let rawToken = cur.rawToken;
    if (tokenHash) {
      db.prepare('UPDATE auth_sessions SET admin_unlocked = 1 WHERE token = ?').run(tokenHash);
    } else {
      const defBranch = ensureDefaultBranch();
      const createdSession = createSessionRow({
        sessionType: 'admin',
        userId: 'admin',
        userName: 'Administrateur',
        gender: 'male',
        isAdmin: true,
        adminUnlocked: true,
        branchId: defBranch.id,
        branchName: defBranch.name,
        req,
      });
      tokenHash = createdSession.tokenHash;
      rawToken = createdSession.rawToken;
    }

    logSecurityEvent({
      eventType: 'ADMIN_SETUP',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: 'Administrateur',
      message: 'Protection Administrateur initialisée.',
      blocked: false,
    });

    const updatedCtx: AuditContext = {
      ...cur,
      authenticated: true,
      token: tokenHash,
      rawToken,
      userId: cur.userId || 'admin',
      userName: cur.userName || 'Administrateur',
      isAdmin: cur.userId ? cur.isAdmin : true,
      adminUnlocked: true,
    };

    res.status(201).json({
      ok: true,
      token: rawToken,
      recoveryKey,
      auth: buildAuthStatusPayload(updatedCtx),
    });
  });

  app.post('/api/auth/admin/unlock', (req: Request, res: Response) => {
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'ADMIN_NOT_CONFIGURED' });
      return;
    }
    const lockKeys = getLockoutKeysForAuth(req, 'admin');
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }

    const body = req.body as { password?: string };
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!verifyAdminPassword(password)) {
      recordFailedAuthAttempt(req, lockKeys, 'admin:unlock');
      res.status(401).json({ error: 'INVALID_ADMIN_PASSWORD' });
      return;
    }

    clearFailedAuthAttempts(lockKeys);
    const cur = getCurrentAudit();
    let tokenHash = cur.token;
    let rawToken = cur.rawToken;
    if (tokenHash && cur.authenticated) {
      db.prepare('UPDATE auth_sessions SET admin_unlocked = 1 WHERE token = ?').run(tokenHash);
    } else {
      const defBranch = ensureDefaultBranch();
      const createdSession = createSessionRow({
        sessionType: 'admin',
        userId: 'admin',
        userName: 'Administrateur',
        gender: 'male',
        isAdmin: true,
        adminUnlocked: true,
        branchId: cur.branchId || defBranch.id,
        branchName: cur.branchName || defBranch.name,
        req,
      });
      tokenHash = createdSession.tokenHash;
      rawToken = createdSession.rawToken;
    }

    logSecurityEvent({
      eventType: 'ADMIN_UNLOCKED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: cur.userName || 'Administrateur',
      message: 'Session Administrateur déverrouillée.',
      blocked: false,
    });

    const nextCtx: AuditContext = {
      ...cur,
      authenticated: true,
      token: tokenHash,
      rawToken,
      userId: cur.authenticated && cur.userId ? cur.userId : 'admin',
      userName: cur.authenticated && cur.userName ? cur.userName : 'Administrateur',
      isAdmin: cur.authenticated ? cur.isAdmin : true,
      adminUnlocked: true,
    };

    res.json({
      ok: true,
      token: rawToken,
      auth: buildAuthStatusPayload(nextCtx),
    });
  });

  app.post('/api/auth/admin/login', (req: Request, res: Response) => {
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'ADMIN_NOT_CONFIGURED' });
      return;
    }
    const lockKeys = getLockoutKeysForAuth(req, 'admin');
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }

    const body = req.body as { password?: string; branchId?: string };
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!verifyAdminPassword(password)) {
      recordFailedAuthAttempt(req, lockKeys, 'admin:login');
      res.status(401).json({ error: 'INVALID_ADMIN_PASSWORD' });
      return;
    }

    clearFailedAuthAttempts(lockKeys);
    const defBranch = ensureDefaultBranch();
    const requestedBranch =
      typeof body?.branchId === 'string' && body.branchId.trim()
        ? (db
            .prepare('SELECT * FROM branches WHERE id = ? AND is_active = 1')
            .get(body.branchId.trim()) as BranchRow | undefined)
        : undefined;
    const branch = requestedBranch || defBranch;

    const { rawToken, tokenHash } = createSessionRow({
      sessionType: 'admin',
      userId: 'admin',
      userName: 'Administrateur',
      gender: 'male',
      isAdmin: true,
      adminUnlocked: true,
      branchId: branch.id,
      branchName: branch.name,
      req,
    });

    logSecurityEvent({
      eventType: 'ADMIN_LOGIN',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: 'Administrateur',
      message: `Connexion Administrateur réussie (${branch.name}).`,
      blocked: false,
    });

    const nextCtx: AuditContext = {
      authenticated: true,
      token: tokenHash,
      rawToken,
      userId: 'admin',
      userName: 'Administrateur',
      gender: 'male',
      branchId: branch.id,
      branchName: branch.name,
      isAdmin: true,
      adminUnlocked: true,
      permissions: createFullPermissions(),
    };

    res.json({
      ok: true,
      token: rawToken,
      auth: buildAuthStatusPayload(nextCtx),
    });
  });

  app.post('/api/auth/admin/lock', (_req: Request, res: Response) => {
    const cur = getCurrentAudit();
    if (cur.token) {
      const session = db
        .prepare('SELECT session_type FROM auth_sessions WHERE token = ?')
        .get(cur.token) as { session_type: string } | undefined;
      if (session?.session_type === 'admin' && !isMultiUserActive()) {
        db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(cur.token);
        const defBranch = ensureDefaultBranch();
        res.json({
          ok: true,
          token: '',
          auth: buildAuthStatusPayload({
            authenticated: false,
            token: '',
            rawToken: '',
            userId: '',
            userName: '',
            gender: 'male',
            branchId: defBranch.id,
            branchName: defBranch.name,
            isAdmin: false,
            adminUnlocked: false,
            permissions: null,
          }),
        });
        return;
      }
      db.prepare('UPDATE auth_sessions SET admin_unlocked = 0 WHERE token = ?').run(cur.token);
    }
    res.json({
      ok: true,
      token: cur.rawToken,
      auth: buildAuthStatusPayload({ ...cur, adminUnlocked: false }),
    });
  });

  app.post('/api/auth/admin/recover', async (req: Request, res: Response) => {
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'ADMIN_NOT_CONFIGURED' });
      return;
    }
    const lockKeys = getLockoutKeysForAuth(req, 'admin');
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }

    const body = req.body as {
      method?: 'security_question' | 'recovery_key';
      answer?: string;
      recoveryKey?: string;
      newPassword?: string;
    };
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const policy = getSecurityPolicy();
    if (newPassword.length < 4) {
      res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
      return;
    }
    if (!isPasswordStrongEnough(newPassword, policy.requireStrongPasswords)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }

    let verified = false;
    if (body?.method === 'recovery_key' || (body?.recoveryKey && !body?.answer)) {
      const keyCandidate = normalizeOfflineRecoveryKey(body?.recoveryKey || '');
      verified = verifySecret(
        keyCandidate,
        getShopSetting('admin_recovery_key_hash'),
        getShopSetting('admin_recovery_key_salt')
      );
    } else {
      const ansCandidate = normalizeRecoveryAnswer(body?.answer || '');
      verified = verifySecret(
        ansCandidate,
        getShopSetting('admin_recovery_answer_hash'),
        getShopSetting('admin_recovery_answer_salt')
      );
    }

    if (!verified) {
      recordFailedAuthAttempt(req, lockKeys, 'admin:recover');
      res.status(401).json({ error: 'INVALID_RECOVERY_PROOF' });
      return;
    }

    clearFailedAuthAttempts(lockKeys);
    const pwdHashed = hashSecret(newPassword);
    const newRecoveryKey = generateRecoveryKeyCode();
    const keyHashed = hashSecret(newRecoveryKey.toUpperCase());

    const tx = db.transaction(() => {
      setShopSetting('admin_password_hash', pwdHashed.hash);
      setShopSetting('admin_password_salt', pwdHashed.salt);
      setShopSetting('admin_recovery_key_hash', keyHashed.hash);
      setShopSetting('admin_recovery_key_salt', keyHashed.salt);
      setShopSetting('vendor_active_challenge_hash', '');
      setShopSetting('vendor_active_challenge_exp', '');
      setShopSetting('vendor_active_challenge_edition', '');
      db.prepare('DELETE FROM auth_sessions').run();
    });
    tx();

    const cur = getCurrentAudit();
    const defBranch = ensureDefaultBranch();
    const createdSession = createSessionRow({
      sessionType: 'admin',
      userId: 'admin',
      userName: 'Administrateur',
      gender: 'male',
      isAdmin: true,
      adminUnlocked: true,
      branchId: cur.branchId || defBranch.id,
      branchName: cur.branchName || defBranch.name,
      req,
    });
    const tokenHash = createdSession.tokenHash;
    const rawToken = createdSession.rawToken;

    logSecurityEvent({
      eventType: 'ADMIN_RECOVERED',
      severity: 'medium',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: 'Administrateur',
      message: 'Mot de passe Administrateur réinitialisé via récupération (sessions révoquées).',
      blocked: false,
    });

    res.json({
      ok: true,
      token: rawToken,
      recoveryKey: newRecoveryKey,
      auth: buildAuthStatusPayload({
        ...cur,
        authenticated: true,
        token: tokenHash,
        rawToken,
        userId: 'admin',
        userName: 'Administrateur',
        isAdmin: true,
        adminUnlocked: true,
      }),
    });
  });

  app.post('/api/auth/admin/vendor-challenge', async (req: Request, res: Response) => {
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'ADMIN_NOT_CONFIGURED' });
      return;
    }
    const lockKeys = getLockoutKeysForAuth(req, 'admin');
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }
    const vendorKeyInfo = getEffectiveVendorPublicKeyInfo();
    if (!vendorKeyInfo.gapub) {
      res.status(400).json({ error: 'VENDOR_RECOVERY_NOT_CONFIGURED' });
      return;
    }
    const installId = getOrCreateInstallId();
    const edition = getEffectiveVendorEdition();
    const created = await createVendorRecoveryChallenge({ edition, installId });

    const tx = db.transaction(() => {
      setShopSetting('vendor_active_challenge_hash', created.nonceHash);
      setShopSetting('vendor_active_challenge_exp', String(created.exp));
      setShopSetting('vendor_active_challenge_edition', created.edition);
    });
    tx();

    logSecurityEvent({
      eventType: 'VENDOR_CHALLENGE_CREATED',
      severity: 'medium',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: 'Administrateur',
      message: `Demande d'assistance éditeur générée (${created.edition} · ${created.installId}).`,
      blocked: false,
    });

    res.json({
      ok: true,
      challengeCode: created.challengeCode,
      edition: created.edition,
      installId: created.installId,
      expiresAt: created.expiresAt,
    });
  });

  app.post('/api/auth/admin/vendor-recover', async (req: Request, res: Response) => {
    if (!isAdminConfigured()) {
      res.status(400).json({ error: 'ADMIN_NOT_CONFIGURED' });
      return;
    }
    const lockKeys = getLockoutKeysForAuth(req, 'admin');
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }

    const vendorKeyInfo = getEffectiveVendorPublicKeyInfo();
    if (!vendorKeyInfo.gapub) {
      res.status(400).json({ error: 'VENDOR_RECOVERY_NOT_CONFIGURED' });
      return;
    }

    const body = req.body as { unlockCode?: string; newPassword?: string };
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const policy = getSecurityPolicy();
    if (newPassword.length < 4) {
      res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
      return;
    }
    if (!isPasswordStrongEnough(newPassword, policy.requireStrongPasswords)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }

    const installId = getOrCreateInstallId();
    const storedNonceHash = getShopSetting('vendor_active_challenge_hash').trim();
    const storedExp = Number(getShopSetting('vendor_active_challenge_exp').trim() || '0');
    const storedEdition = getShopSetting('vendor_active_challenge_edition').trim() || getEffectiveVendorEdition();

    const verification = await verifyVendorUnlockCode({
      rawUnlockCode: String(body?.unlockCode || ''),
      publicKeyInput: vendorKeyInfo.gapub,
      storedEdition,
      storedInstallId: installId,
      storedNonceHash,
      storedExp,
    });

    if (verification.ok === false) {
      recordFailedAuthAttempt(req, lockKeys, 'admin:vendor-recover');
      logSecurityEvent({
        eventType: 'VENDOR_RECOVER_FAILED',
        severity: 'high',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        username: 'Administrateur',
        message: `Échec déblocage assistance éditeur (${verification.errorCode}).`,
        blocked: true,
      });
      const status =
        verification.errorCode === 'format_invalid' || verification.errorCode === 'challenge_missing'
          ? 400
          : 401;
      res.status(status).json({ error: verification.errorCode });
      return;
    }

    clearFailedAuthAttempts(lockKeys);
    const pwdHashed = hashSecret(newPassword);
    const newRecoveryKey = generateRecoveryKeyCode();
    const keyHashed = hashSecret(newRecoveryKey.toUpperCase());

    const tx = db.transaction(() => {
      setShopSetting('admin_password_hash', pwdHashed.hash);
      setShopSetting('admin_password_salt', pwdHashed.salt);
      setShopSetting('admin_recovery_key_hash', keyHashed.hash);
      setShopSetting('admin_recovery_key_salt', keyHashed.salt);
      setShopSetting('vendor_active_challenge_hash', '');
      setShopSetting('vendor_active_challenge_exp', '');
      setShopSetting('vendor_active_challenge_edition', '');
      db.prepare('DELETE FROM auth_sessions').run();
    });
    tx();

    const cur = getCurrentAudit();
    const defBranch = ensureDefaultBranch();
    const createdSession = createSessionRow({
      sessionType: 'admin',
      userId: 'admin',
      userName: 'Administrateur',
      gender: 'male',
      isAdmin: true,
      adminUnlocked: true,
      branchId: cur.branchId || defBranch.id,
      branchName: cur.branchName || defBranch.name,
      req,
    });

    logSecurityEvent({
      eventType: 'VENDOR_ADMIN_RECOVERED',
      severity: 'medium',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: 'Administrateur',
      message: 'Mot de passe Administrateur réinitialisé via Assistance Éditeur ECDSA P-256.',
      blocked: false,
    });

    res.json({
      ok: true,
      token: createdSession.rawToken,
      recoveryKey: newRecoveryKey,
      auth: buildAuthStatusPayload({
        ...cur,
        authenticated: true,
        token: createdSession.tokenHash,
        rawToken: createdSession.rawToken,
        userId: 'admin',
        userName: 'Administrateur',
        isAdmin: true,
        adminUnlocked: true,
      }),
    });
  });

  app.put('/api/auth/admin/vendor-settings', (req: Request, res: Response) => {
    const body = req.body as {
      currentPassword?: string;
      publicKey?: string;
      edition?: string;
      supportWhatsapp?: string;
    };
    const curPwd = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    if (isAdminConfigured() && !verifyAdminPassword(curPwd)) {
      logSecurityEvent({
        eventType: 'ADMIN_UPDATE_DENIED',
        severity: 'high',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        username: getCurrentAudit().userName || 'Administrateur',
        message: 'Mise à jour Assistance Éditeur refusée (mot de passe Admin invalide).',
        blocked: true,
      });
      res.status(401).json({ error: 'INVALID_ADMIN_PASSWORD' });
      return;
    }

    const vendorInfo = getEffectiveVendorPublicKeyInfo();
    let normalizedPubKeyToSave: string | undefined;
    if (!vendorInfo.pinnedByEnv && typeof body?.publicKey === 'string') {
      const trimmedPub = body.publicKey.trim();
      if (!trimmedPub) {
        normalizedPubKeyToSave = '';
      } else {
        const parsed = normalizeVendorPublicKeySync(trimmedPub);
        if (!parsed) {
          res.status(400).json({ error: 'INVALID_VENDOR_PUBLIC_KEY' });
          return;
        }
        normalizedPubKeyToSave = parsed.gapub;
      }
    }

    const tx = db.transaction(() => {
      if (normalizedPubKeyToSave !== undefined) {
        setShopSetting('vendor_recovery_public_key', normalizedPubKeyToSave);
      }
      if (typeof body?.edition === 'string') {
        setShopSetting('vendor_edition', sanitizeEditionLabel(body.edition));
      }
      if (typeof body?.supportWhatsapp === 'string') {
        const cleanWa = body.supportWhatsapp.replace(/[^0-9+]/g, '').slice(0, 24);
        setShopSetting('vendor_support_whatsapp', cleanWa);
      }
    });
    tx();

    logSecurityEvent({
      eventType: 'ADMIN_SECURITY_UPDATED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: getCurrentAudit().userName || 'Administrateur',
      message: 'Paramètres Assistance Éditeur (ECDSA P-256) mis à jour.',
      blocked: false,
    });

    res.json({
      ok: true,
      auth: buildAuthStatusPayload(getCurrentAudit()),
    });
  });

  app.put('/api/auth/admin/update', (req: Request, res: Response) => {
    const body = req.body as {
      currentPassword?: string;
      newPassword?: string;
      recoveryQuestion?: string;
      recoveryAnswer?: string;
      regenerateRecoveryKey?: boolean;
    };
    const curPwd = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const hasSensitiveChanges = Boolean(
      (typeof body?.newPassword === 'string' && body.newPassword.length > 0) ||
        (typeof body?.recoveryQuestion === 'string' && body.recoveryQuestion.trim()) ||
        (typeof body?.recoveryAnswer === 'string' && normalizeRecoveryAnswer(body.recoveryAnswer)) ||
        body?.regenerateRecoveryKey
    );
    if (isAdminConfigured() && (hasSensitiveChanges || curPwd) && !verifyAdminPassword(curPwd)) {
      logSecurityEvent({
        eventType: 'ADMIN_UPDATE_DENIED',
        severity: 'high',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        username: getCurrentAudit().userName || 'Administrateur',
        message: 'Modification de sécurité refusée (mot de passe actuel manquant ou invalide).',
        blocked: true,
      });
      res.status(401).json({ error: 'INVALID_ADMIN_PASSWORD' });
      return;
    }
    const policy = getSecurityPolicy();
    if (typeof body?.newPassword === 'string' && body.newPassword.length > 0) {
      if (body.newPassword.length < 4) {
        res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
        return;
      }
      if (!isPasswordStrongEnough(body.newPassword, policy.requireStrongPasswords)) {
        res.status(400).json({ error: 'WEAK_PASSWORD' });
        return;
      }
      const hashed = hashSecret(body.newPassword);
      setShopSetting('admin_password_hash', hashed.hash);
      setShopSetting('admin_password_salt', hashed.salt);
    }
    if (typeof body?.recoveryQuestion === 'string' && body.recoveryQuestion.trim()) {
      setShopSetting('admin_recovery_question', body.recoveryQuestion.trim().slice(0, 160));
    }
    if (typeof body?.recoveryAnswer === 'string' && normalizeRecoveryAnswer(body.recoveryAnswer)) {
      const ansHashed = hashSecret(normalizeRecoveryAnswer(body.recoveryAnswer));
      setShopSetting('admin_recovery_answer_hash', ansHashed.hash);
      setShopSetting('admin_recovery_answer_salt', ansHashed.salt);
    }
    let recoveryKey: string | undefined;
    if (body?.regenerateRecoveryKey) {
      recoveryKey = generateRecoveryKeyCode();
      const keyHashed = hashSecret(recoveryKey.toUpperCase());
      setShopSetting('admin_recovery_key_hash', keyHashed.hash);
      setShopSetting('admin_recovery_key_salt', keyHashed.salt);
    }

    logSecurityEvent({
      eventType: 'ADMIN_SECURITY_UPDATED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: getCurrentAudit().userName || 'Administrateur',
      message: 'Paramètres de sécurité Administrateur mis à jour.',
      blocked: false,
    });

    res.json({
      ok: true,
      recoveryKey,
      auth: buildAuthStatusPayload(getCurrentAudit()),
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = req.body as {
      userId?: string;
      username?: string;
      password?: string;
      branchId?: string;
    };
    const password = typeof body?.password === 'string' ? body.password : '';
    const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const targetLabel = username || userId || 'unknown';
    const lockKeys = getLockoutKeysForAuth(req, 'user', targetLabel);
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }

    const userRow = userId
      ? (db
          .prepare('SELECT * FROM app_users WHERE id = ? AND is_active = 1')
          .get(userId) as AppUserRow | undefined)
      : username
        ? (db
            .prepare(
              'SELECT * FROM app_users WHERE (LOWER(username) = LOWER(?) OR LOWER(full_name) = LOWER(?)) AND is_active = 1 LIMIT 1'
            )
            .get(username, username) as AppUserRow | undefined)
        : undefined;

    if (!userRow || !verifySecret(password, userRow.password_hash, userRow.password_salt)) {
      recordFailedAuthAttempt(req, lockKeys, userRow?.full_name || targetLabel);
      res.status(401).json({ error: 'INVALID_CREDENTIALS' });
      return;
    }

    clearFailedAuthAttempts(lockKeys);
    const mappedUser = mapAppUserRow(userRow);
    const defBranch = ensureDefaultBranch();
    const targetBranchId =
      (typeof body?.branchId === 'string' && body.branchId.trim()) ||
      mappedUser.defaultBranchId ||
      defBranch.id;
    const branchRow =
      (db
        .prepare('SELECT * FROM branches WHERE id = ? AND is_active = 1')
        .get(targetBranchId) as BranchRow | undefined) || defBranch;

    const cur = getCurrentAudit();
    if (cur.token) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(cur.token);
    }

    const { rawToken, tokenHash } = createSessionRow({
      sessionType: 'user',
      userId: mappedUser.id,
      userName: mappedUser.fullName,
      gender: mappedUser.gender,
      isAdmin: mappedUser.isAdmin,
      adminUnlocked: false,
      branchId: branchRow.id,
      branchName: branchRow.name,
      req,
    });

    logSecurityEvent({
      eventType: 'USER_LOGIN',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: mappedUser.fullName,
      message: `Connexion utilisateur ${mappedUser.fullName} (${branchRow.name}).`,
      blocked: false,
    });

    const nextCtx: AuditContext = {
      authenticated: true,
      token: tokenHash,
      rawToken,
      userId: mappedUser.id,
      userName: mappedUser.fullName,
      gender: mappedUser.gender,
      branchId: branchRow.id,
      branchName: branchRow.name,
      isAdmin: mappedUser.isAdmin,
      adminUnlocked: false,
      permissions: mappedUser.permissions,
    };

    res.json({
      ok: true,
      token: rawToken,
      auth: buildAuthStatusPayload(nextCtx),
    });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    const cur = getCurrentAudit();
    if (cur.token) {
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(cur.token);
    }
    const defBranch = ensureDefaultBranch();
    res.json({
      ok: true,
      auth: buildAuthStatusPayload({
        authenticated: false,
        token: '',
        rawToken: '',
        userId: '',
        userName: '',
        gender: 'male',
        branchId: defBranch.id,
        branchName: defBranch.name,
        isAdmin: false,
        adminUnlocked: false,
        permissions: null,
      }),
    });
  });

  app.post('/api/auth/switch-branch', (req: Request, res: Response) => {
    const body = req.body as { branchId?: string };
    const branchId = typeof body?.branchId === 'string' ? body.branchId.trim() : '';
    const branch = branchId
      ? (db
          .prepare('SELECT * FROM branches WHERE id = ? AND is_active = 1')
          .get(branchId) as BranchRow | undefined)
      : undefined;
    if (!branch) {
      res.status(404).json({ error: 'Branch not found' });
      return;
    }
    const cur = getCurrentAudit();
    if (cur.token) {
      db.prepare(
        'UPDATE auth_sessions SET active_branch_id = ?, active_branch_name = ? WHERE token = ?'
      ).run(branch.id, branch.name, cur.token);
    }
    res.json({
      ok: true,
      auth: buildAuthStatusPayload({
        ...cur,
        branchId: branch.id,
        branchName: branch.name,
      }),
    });
  });

  // --- Admin Intrusion Shield & Security Monitoring Routes ---
  const buildSecurityOverviewPayload = (currentTokenHash: string): SecurityOverview => {
    cleanupExpiredSessions();
    const policy = getSecurityPolicy();
    const nowMs = Date.now();
    const lockouts: SecurityLockoutEntry[] = [];
    for (const [key, entry] of authFailureMap.entries()) {
      if (entry.lockedUntilMs > nowMs) {
        lockouts.push({
          key,
          reason: entry.reason || key,
          failedCount: entry.failedCount,
          lockedUntil: new Date(entry.lockedUntilMs).toISOString(),
          lastIp: entry.lastIp,
        });
      }
    }

    const sessionRows = db
      .prepare('SELECT * FROM auth_sessions ORDER BY created_at DESC LIMIT 100')
      .all() as AuthSessionRow[];
    const activeSessions: SecurityActiveSession[] = sessionRows.map((s) => ({
      sessionIdPrefix: s.token.slice(0, 10),
      sessionType: s.session_type === 'admin' ? 'admin' : 'user',
      userName: s.user_name || s.user_id || 'Utilisateur',
      branchName: s.active_branch_name || '',
      ipAddress: s.ip_address || '—',
      userAgent: s.user_agent || '',
      createdAt: s.created_at,
      lastActiveAt: s.last_active_at || s.created_at,
      expiresAt: s.expires_at,
      isCurrent: Boolean(currentTokenHash && s.token === currentTokenHash),
    }));

    const since24h = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const blockedCountRow = db
      .prepare('SELECT COUNT(*) as cnt FROM security_events WHERE blocked = 1 AND created_at >= ?')
      .get(since24h) as { cnt: number };

    const eventRows = db
      .prepare('SELECT * FROM security_events ORDER BY created_at DESC LIMIT 60')
      .all() as SecurityEventRow[];
    const recentEvents: SecurityEvent[] = eventRows.map((r) => ({
      id: r.id,
      eventType: r.event_type,
      severity: (['low', 'medium', 'high', 'critical'].includes(r.severity)
        ? r.severity
        : 'medium') as SecuritySeverity,
      ipAddress: r.ip_address || '',
      userAgent: r.user_agent || '',
      routePath: r.route_path || '',
      username: r.username || '',
      message: r.message || '',
      blocked: Boolean(r.blocked),
      createdAt: r.created_at,
    }));

    return {
      policy,
      lockedCount: lockouts.length,
      blockedCount24h: Number(blockedCountRow?.cnt) || 0,
      activeSessionsCount: activeSessions.length,
      lockouts,
      activeSessions,
      recentEvents,
    };
  };

  app.get('/api/security/overview', (_req: Request, res: Response) => {
    const cur = getCurrentAudit();
    res.json(buildSecurityOverviewPayload(cur.token));
  });

  app.put('/api/security/policy', (req: Request, res: Response) => {
    const nextPolicy = saveSecurityPolicy(req.body as SecurityPolicy);
    const cur = getCurrentAudit();
    logSecurityEvent({
      eventType: 'SECURITY_POLICY_UPDATED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: cur.userName || 'Administrateur',
      message: `Politique mise à jour : max ${nextPolicy.maxFailedAttempts} tentatives, blocage ${nextPolicy.lockoutMinutes} min.`,
      blocked: false,
    });
    res.json({ ok: true, policy: nextPolicy, overview: buildSecurityOverviewPayload(cur.token) });
  });

  app.post('/api/security/lockouts/clear', (req: Request, res: Response) => {
    const body = req.body as { key?: string };
    const key = typeof body?.key === 'string' ? body.key.trim() : '';
    const cur = getCurrentAudit();
    if (key) {
      authFailureMap.delete(key);
    } else {
      authFailureMap.clear();
    }
    logSecurityEvent({
      eventType: 'LOCKOUT_CLEARED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: cur.userName || 'Administrateur',
      message: key ? `Blocage levé pour ${key}.` : 'Tous les blocages temporaires ont été levés.',
      blocked: false,
    });
    res.json({ ok: true, overview: buildSecurityOverviewPayload(cur.token) });
  });

  app.post('/api/security/sessions/revoke', (req: Request, res: Response) => {
    const body = req.body as {
      sessionIdPrefix?: string;
      sessionPrefix?: string;
      all?: boolean;
      keepCurrent?: boolean;
    };
    const cur = getCurrentAudit();
    const rawPrefix = body?.sessionIdPrefix ?? body?.sessionPrefix;
    const prefix = typeof rawPrefix === 'string' ? rawPrefix.trim() : '';
    let revokedCount = 0;

    if (body?.all) {
      if (body.keepCurrent && cur.token) {
        const result = db.prepare('DELETE FROM auth_sessions WHERE token != ?').run(cur.token);
        revokedCount = result.changes;
      } else {
        const result = db.prepare('DELETE FROM auth_sessions').run();
        revokedCount = result.changes;
      }
    } else if (/^[a-f0-9]{6,64}$/i.test(prefix)) {
      const result = db.prepare('DELETE FROM auth_sessions WHERE token LIKE ?').run(`${prefix}%`);
      revokedCount = result.changes;
    } else {
      res.status(400).json({ error: 'INVALID_SESSION_SELECTOR' });
      return;
    }

    logSecurityEvent({
      eventType: 'SESSIONS_REVOKED',
      severity: 'medium',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: cur.userName || 'Administrateur',
      message: body?.all
        ? `Verrouillage d'urgence : ${revokedCount} session(s) révoquée(s).`
        : `${revokedCount} session révoquée (${prefix}...).`,
      blocked: false,
    });

    res.json({
      ok: true,
      revoked: revokedCount,
      revokedCount,
      overview: buildSecurityOverviewPayload(cur.token),
    });
  });

  app.delete('/api/security/events', (req: Request, res: Response) => {
    const cur = getCurrentAudit();
    db.prepare('DELETE FROM security_events').run();
    logSecurityEvent({
      eventType: 'SECURITY_LOG_CLEARED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: cur.userName || 'Administrateur',
      message: 'Journal des événements de sécurité réinitialisé par l’administrateur.',
      blocked: false,
    });
    res.json({ ok: true, overview: buildSecurityOverviewPayload(cur.token) });
  });

  // --- Branches Management ---
  app.get('/api/branches', (_req: Request, res: Response) => {
    ensureDefaultBranch();
    const rows = db
      .prepare('SELECT * FROM branches ORDER BY is_default DESC, created_at ASC')
      .all() as BranchRow[];
    res.json({ branches: rows.map(mapBranchRow) });
  });

  app.post('/api/branches', (req: Request, res: Response) => {
    const body = req.body as {
      code?: string;
      name?: string;
      address?: string;
      phone?: string;
      managerName?: string;
      warehouseId?: string;
      notes?: string;
      isActive?: boolean;
      isDefault?: boolean;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Branch name is required' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    let code =
      typeof body?.code === 'string' && body.code.trim()
        ? body.code.trim().toUpperCase().slice(0, 24)
        : generateNextBranchCode();
    if (db.prepare('SELECT id FROM branches WHERE code = ?').get(code)) {
      code = generateNextBranchCode();
    }

    let warehouseId = typeof body?.warehouseId === 'string' ? body.warehouseId.trim() : '';
    let warehouseName = '';
    if (warehouseId) {
      const wh = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(warehouseId) as
        | { id: string; name: string }
        | undefined;
      if (wh) {
        warehouseName = wh.name;
      } else {
        warehouseId = '';
      }
    }

    const isActive = body?.isActive === false ? 0 : 1;
    const isDefault = Boolean(body?.isDefault) ? 1 : 0;

    const tx = db.transaction(() => {
      if (isDefault) {
        db.prepare('UPDATE branches SET is_default = 0').run();
      }
      db.prepare(
        `INSERT INTO branches (
          id, code, name, address, phone, manager_name, warehouse_id, warehouse_name,
          notes, is_active, is_default, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        code,
        name,
        typeof body?.address === 'string' ? body.address.trim() : '',
        typeof body?.phone === 'string' ? body.phone.trim() : '',
        typeof body?.managerName === 'string' ? body.managerName.trim() : '',
        warehouseId,
        warehouseName,
        typeof body?.notes === 'string' ? body.notes.trim() : '',
        isActive,
        isDefault,
        now,
        now
      );
    });
    tx();

    const row = db.prepare('SELECT * FROM branches WHERE id = ?').get(id) as BranchRow;
    res.status(201).json({ branch: mapBranchRow(row) });
  });

  app.put('/api/branches/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM branches WHERE id = ?').get(req.params.id) as
      | BranchRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Branch not found' });
      return;
    }

    const body = req.body as {
      name?: string;
      address?: string;
      phone?: string;
      managerName?: string;
      warehouseId?: string;
      notes?: string;
      isActive?: boolean;
      isDefault?: boolean;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Branch name is required' });
      return;
    }

    let warehouseId =
      typeof body?.warehouseId === 'string' ? body.warehouseId.trim() : existing.warehouse_id;
    let warehouseName = existing.warehouse_name;
    if (warehouseId) {
      const wh = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(warehouseId) as
        | { id: string; name: string }
        | undefined;
      if (wh) {
        warehouseName = wh.name;
      } else {
        warehouseId = '';
        warehouseName = '';
      }
    } else {
      warehouseName = '';
    }

    const now = new Date().toISOString();
    const isDefault =
      body?.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.is_default;
    const isActive =
      isDefault === 1
        ? 1
        : body?.isActive !== undefined
          ? body.isActive
            ? 1
            : 0
          : existing.is_active;

    const tx = db.transaction(() => {
      if (isDefault) {
        db.prepare('UPDATE branches SET is_default = 0').run();
      }
      db.prepare(
        `UPDATE branches SET
          name = ?, address = ?, phone = ?, manager_name = ?,
          warehouse_id = ?, warehouse_name = ?, notes = ?,
          is_active = ?, is_default = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        name,
        typeof body?.address === 'string' ? body.address.trim() : existing.address,
        typeof body?.phone === 'string' ? body.phone.trim() : existing.phone,
        typeof body?.managerName === 'string' ? body.managerName.trim() : existing.manager_name,
        warehouseId,
        warehouseName,
        typeof body?.notes === 'string' ? body.notes.trim() : existing.notes,
        isActive,
        isDefault,
        now,
        existing.id
      );
      db.prepare('UPDATE auth_sessions SET active_branch_name = ? WHERE active_branch_id = ?').run(
        name,
        existing.id
      );
    });
    tx();

    const updated = db.prepare('SELECT * FROM branches WHERE id = ?').get(existing.id) as BranchRow;
    res.json({ branch: mapBranchRow(updated) });
  });

  app.delete('/api/branches/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM branches WHERE id = ?').get(req.params.id) as
      | BranchRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Branch not found' });
      return;
    }
    const countRow = db.prepare('SELECT COUNT(*) as cnt FROM branches').get() as { cnt: number };
    if ((Number(countRow?.cnt) || 0) <= 1) {
      res.status(400).json({ error: 'CANNOT_DELETE_LAST_BRANCH' });
      return;
    }

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM branches WHERE id = ?').run(existing.id);
      const fallback = ensureDefaultBranch();
      db.prepare('UPDATE app_users SET default_branch_id = ? WHERE default_branch_id = ?').run(
        fallback.id,
        existing.id
      );
      db.prepare(
        'UPDATE auth_sessions SET active_branch_id = ?, active_branch_name = ? WHERE active_branch_id = ?'
      ).run(fallback.id, fallback.name, existing.id);
    });
    tx();
    appendServerTombstone('branches', existing.id);
    res.json({ ok: true });
  });

  // --- Users Management (Unlimited Users with RBAC & Section Visibility) ---
  app.get('/api/users', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM app_users ORDER BY is_admin DESC, created_at ASC')
      .all() as AppUserRow[];
    res.json({ users: rows.map(mapAppUserRow) });
  });

  app.post('/api/users', (req: Request, res: Response) => {
    const body = req.body as {
      username?: string;
      fullName?: string;
      gender?: string;
      password?: string;
      isAdmin?: boolean;
      isActive?: boolean;
      defaultBranchId?: string;
      permissions?: UserPermissions;
    };
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
    const rawUsername = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!fullName) {
      res.status(400).json({ error: 'Full name is required' });
      return;
    }
    if (password.length < 4) {
      res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
      return;
    }
    if (!isPasswordStrongEnough(password, getSecurityPolicy().requireStrongPasswords)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }

    let username =
      rawUsername ||
      fullName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.|\.$/g, '') ||
      `user${Date.now()}`;
    let suffix = 2;
    const baseUsername = username;
    while (db.prepare('SELECT id FROM app_users WHERE LOWER(username) = LOWER(?)').get(username)) {
      username = `${baseUsername}${suffix}`;
      suffix += 1;
    }

    const defBranch = ensureDefaultBranch();
    const branchId =
      typeof body?.defaultBranchId === 'string' && body.defaultBranchId.trim()
        ? body.defaultBranchId.trim()
        : defBranch.id;
    const gender: UserGender = body?.gender === 'female' ? 'female' : 'male';
    const isAdmin = Boolean(body?.isAdmin);
    const isActive = body?.isActive === false ? 0 : 1;
    const perms = normalizeUserPermissions(body?.permissions, isAdmin);
    const hashed = hashSecret(password);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.prepare(
      `INSERT INTO app_users (
        id, username, full_name, gender, password_hash, password_salt,
        is_admin, is_active, default_branch_id, permissions_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      username,
      fullName,
      gender,
      hashed.hash,
      hashed.salt,
      isAdmin ? 1 : 0,
      isActive,
      branchId,
      JSON.stringify(perms),
      now,
      now
    );

    const created = db.prepare('SELECT * FROM app_users WHERE id = ?').get(id) as AppUserRow;
    res.status(201).json({ user: mapAppUserRow(created) });
  });

  app.put('/api/users/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM app_users WHERE id = ?').get(req.params.id) as
      | AppUserRow
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const body = req.body as {
      username?: string;
      fullName?: string;
      gender?: string;
      password?: string;
      isAdmin?: boolean;
      isActive?: boolean;
      defaultBranchId?: string;
      permissions?: UserPermissions;
    };
    const fullName =
      typeof body?.fullName === 'string' && body.fullName.trim()
        ? body.fullName.trim()
        : existing.full_name;
    let username =
      typeof body?.username === 'string' && body.username.trim()
        ? body.username.trim()
        : existing.username;
    const conflict = db
      .prepare('SELECT id FROM app_users WHERE LOWER(username) = LOWER(?) AND id != ?')
      .get(username, existing.id);
    if (conflict) {
      res.status(409).json({ error: 'USERNAME_TAKEN' });
      return;
    }

    const gender: UserGender =
      body?.gender !== undefined
        ? body.gender === 'female'
          ? 'female'
          : 'male'
        : existing.gender === 'female'
          ? 'female'
          : 'male';
    const isAdmin = body?.isAdmin !== undefined ? Boolean(body.isAdmin) : Boolean(existing.is_admin);
    const isActive =
      body?.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;
    const defaultBranchId =
      typeof body?.defaultBranchId === 'string'
        ? body.defaultBranchId.trim()
        : existing.default_branch_id;
    const perms = normalizeUserPermissions(
      body?.permissions ?? JSON.parse(existing.permissions_json || '{}'),
      isAdmin
    );

    let pwdHash = existing.password_hash;
    let pwdSalt = existing.password_salt;
    if (typeof body?.password === 'string' && body.password.length > 0) {
      if (body.password.length < 4) {
        res.status(400).json({ error: 'PASSWORD_TOO_SHORT' });
        return;
      }
      if (!isPasswordStrongEnough(body.password, getSecurityPolicy().requireStrongPasswords)) {
        res.status(400).json({ error: 'WEAK_PASSWORD' });
        return;
      }
      const nextPwd = hashSecret(body.password);
      pwdHash = nextPwd.hash;
      pwdSalt = nextPwd.salt;
    }

    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE app_users SET
          username = ?, full_name = ?, gender = ?, password_hash = ?, password_salt = ?,
          is_admin = ?, is_active = ?, default_branch_id = ?, permissions_json = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        username,
        fullName,
        gender,
        pwdHash,
        pwdSalt,
        isAdmin ? 1 : 0,
        isActive,
        defaultBranchId,
        JSON.stringify(perms),
        now,
        existing.id
      );
      if (!isActive) {
        db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(existing.id);
      } else {
        db.prepare(
          'UPDATE auth_sessions SET user_name = ?, user_gender = ?, is_admin = ? WHERE user_id = ?'
        ).run(fullName, gender, isAdmin ? 1 : 0, existing.id);
      }
    });
    tx();

    const updated = db.prepare('SELECT * FROM app_users WHERE id = ?').get(existing.id) as AppUserRow;
    res.json({ user: mapAppUserRow(updated) });
  });

  app.delete('/api/users/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT id FROM app_users WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(req.params.id);
      db.prepare('DELETE FROM app_users WHERE id = ?').run(req.params.id);
    });
    tx();
    appendServerTombstone('users', req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/next-code', (req: Request, res: Response) => {
    const name = typeof req.query.name === 'string' ? req.query.name : '';
    const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : undefined;
    const code = generateNextProductCode(name, excludeId);
    res.json({ code });
  });

  app.get('/api/products', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    let rows: ProductRow[];

    if (q) {
      const pattern = `%${q}%`;
      rows = db
        .prepare(
          `SELECT DISTINCT p.* FROM products p
           LEFT JOIN product_photos ph ON ph.product_id = p.id
           WHERE p.name LIKE ? COLLATE NOCASE
              OR p.name_fr LIKE ? COLLATE NOCASE
              OR p.name_ar LIKE ? COLLATE NOCASE
              OR p.code LIKE ? COLLATE NOCASE
              OR p.supplier LIKE ? COLLATE NOCASE
              OR p.category LIKE ? COLLATE NOCASE
              OR p.category_fr LIKE ? COLLATE NOCASE
              OR p.category_ar LIKE ? COLLATE NOCASE
              OR p.color LIKE ? COLLATE NOCASE
              OR p.color_fr LIKE ? COLLATE NOCASE
              OR p.color_ar LIKE ? COLLATE NOCASE
              OR p.warehouse_name LIKE ? COLLATE NOCASE
              OR p.qr_token LIKE ? COLLATE NOCASE
              OR ph.photo_code LIKE ? COLLATE NOCASE
           ORDER BY p.created_at DESC`
        )
        .all(
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern
        ) as ProductRow[];
    } else {
      rows = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all() as ProductRow[];
    }

    res.json({
      products: mapProductsWithPhotos(rows),
      summary: getInventorySummary(),
    });
  });

  app.post('/api/products', (req: Request, res: Response) => {
    const body = req.body as ProductInput;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const customCode =
      typeof body.code === 'string' && body.code.trim()
        ? ensureUniqueProductCode(body.code)
        : '';
    const code = customCode || generateNextProductCode(name);
    const qrToken = `GA-QR-${code}`;
    const addedDate =
      typeof body.addedDate === 'string' && body.addedDate.trim() ? body.addedDate.trim() : now.slice(0, 10);
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const color = typeof body.color === 'string' ? body.color.trim() : '';
    let supplierId = typeof body.supplierId === 'string' ? body.supplierId.trim() : '';
    let supplier = typeof body.supplier === 'string' ? body.supplier.trim() : '';
    if (supplierId) {
      const supRow = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(supplierId) as
        | { id: string; name: string }
        | undefined;
      if (supRow) {
        if (!supplier) supplier = supRow.name;
      } else {
        supplierId = '';
      }
    }

    let warehouseId = typeof body.warehouseId === 'string' ? body.warehouseId.trim() : '';
    let warehouseName = typeof body.warehouseName === 'string' ? body.warehouseName.trim() : '';
    if (warehouseId) {
      const whRow = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(warehouseId) as
        | { id: string; name: string }
        | undefined;
      if (whRow) {
        warehouseName = whRow.name;
      } else {
        warehouseId = '';
      }
    }
    if (!warehouseId) {
      const def = ensureDefaultWarehouse();
      warehouseId = def.id;
      if (!warehouseName) warehouseName = def.name;
    }

    const initialQty = toInt(body.quantity, 1);
    const photos = Array.isArray(body.photos) ? body.photos.filter((p) => p && typeof p.imageData === 'string' && p.imageData) : [];
    const bilingual = populateBilingualProductFields({
      name,
      nameFr: typeof body.nameFr === 'string' ? body.nameFr : '',
      nameAr: typeof body.nameAr === 'string' ? body.nameAr : '',
      description: typeof body.description === 'string' ? body.description.trim() : '',
      descriptionFr: typeof body.descriptionFr === 'string' ? body.descriptionFr : '',
      descriptionAr: typeof body.descriptionAr === 'string' ? body.descriptionAr : '',
      category,
      categoryFr: typeof body.categoryFr === 'string' ? body.categoryFr : '',
      categoryAr: typeof body.categoryAr === 'string' ? body.categoryAr : '',
      color,
      colorFr: typeof body.colorFr === 'string' ? body.colorFr : '',
      colorAr: typeof body.colorAr === 'string' ? body.colorAr : '',
      sellingPrice: toNumber(body.sellingPrice, 0),
    });

    const insertProduct = db.prepare(`
      INSERT INTO products (
        id, code, qr_token, name, name_fr, name_ar,
        description, description_fr, description_ar,
        category, category_fr, category_ar,
        color, color_fr, color_ar,
        warehouse_id, warehouse_name, supplier_id, supplier,
        length_cm, width_cm, height_cm, thickness_cm, pieces_count,
        quantity, reference_price, expenses, selling_price,
        added_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertPhoto = db.prepare(`
      INSERT INTO product_photos (id, product_id, photo_code, image_data, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const transaction = db.transaction(() => {
      insertProduct.run(
        id,
        code,
        qrToken,
        bilingual.name,
        bilingual.nameFr || '',
        bilingual.nameAr || '',
        bilingual.description,
        bilingual.descriptionFr || '',
        bilingual.descriptionAr || '',
        bilingual.category || '',
        bilingual.categoryFr || '',
        bilingual.categoryAr || '',
        bilingual.color || '',
        bilingual.colorFr || '',
        bilingual.colorAr || '',
        warehouseId,
        warehouseName,
        supplierId,
        supplier,
        toNumber(body.lengthCm, 0),
        toNumber(body.widthCm, 0),
        toNumber(body.heightCm, 0),
        toNumber(body.thicknessCm, 0),
        Math.max(1, toInt(body.piecesCount, 1)),
        initialQty,
        toNumber(body.referencePrice, 0),
        toNumber(body.expenses, 0),
        toNumber(body.sellingPrice, 0),
        addedDate,
        now,
        now
      );

      photos.forEach((photo, idx) => {
        insertPhoto.run(
          crypto.randomUUID(),
          id,
          buildPhotoCode(code, idx),
          photo.imageData,
          idx,
          now
        );
      });

      const detailsParts = [
        warehouseName ? `${warehouseName}` : '',
        supplier ? `${supplier}` : '',
        color ? `${color}` : '',
      ].filter(Boolean);

      logProductHistory(
        id,
        'created',
        `Article créé (${code})`,
        detailsParts.join(' · '),
        initialQty,
        initialQty,
        now
      );
      stampAudit('products', id);
    });

    transaction();

    let createdEntrySlip = null as ReturnType<typeof mapEntrySlipRow> | null;
    const shouldCreateEntrySlip =
      body.createEntrySlip === true ||
      Boolean(
        (typeof body.entryBeNumber === 'string' && body.entryBeNumber.trim()) ||
          (typeof body.entryBcNumber === 'string' && body.entryBcNumber.trim()) ||
          (typeof body.entryDevisNumber === 'string' && body.entryDevisNumber.trim()) ||
          (typeof body.entryDate === 'string' && body.entryDate.trim())
      );

    if (shouldCreateEntrySlip) {
      const entryDate =
        typeof body.entryDate === 'string' && body.entryDate.trim() ? body.entryDate.trim() : addedDate;
      let beNumber =
        typeof body.entryBeNumber === 'string' && body.entryBeNumber.trim()
          ? body.entryBeNumber.trim().toUpperCase()
          : generateNextBeNumber(entryDate);
      const conflict = db.prepare('SELECT id FROM entry_slips WHERE be_number = ?').get(beNumber);
      if (conflict) {
        beNumber = generateNextBeNumber(entryDate);
      }
      const entrySlipId = crypto.randomUUID();
      const unitCost = Math.round((toNumber(body.referencePrice, 0) + toNumber(body.expenses, 0)) * 100) / 100;
      const totalCost = Math.round(unitCost * initialQty * 100) / 100;
      db.prepare(
        `INSERT INTO entry_slips (
          id, be_number, entry_date, supplier_id, supplier_name,
          devis_number, bc_number, warehouse_id, warehouse_name,
          product_id, product_code, product_name, quantity, unit_cost, total_cost, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        entrySlipId,
        beNumber,
        entryDate,
        supplierId,
        supplier,
        typeof body.entryDevisNumber === 'string' ? body.entryDevisNumber.trim() : '',
        typeof body.entryBcNumber === 'string' ? body.entryBcNumber.trim() : '',
        warehouseId,
        warehouseName,
        id,
        code,
        bilingual.name,
        initialQty,
        unitCost,
        totalCost,
        '',
        now
      );
      stampAudit('entry_slips', entrySlipId);
      const entryRow = db.prepare('SELECT * FROM entry_slips WHERE id = ?').get(entrySlipId) as EntrySlipRow;
      createdEntrySlip = mapEntrySlipRow(entryRow);
    }

    const createdRow = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow;
    res.status(201).json({
      product: mapProductsWithPhotos([createdRow])[0],
      entrySlip: createdEntrySlip,
      summary: getInventorySummary(),
    });
  });

  app.put('/api/products/:id', (req: Request, res: Response) => {
    const productId = req.params.id;
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as ProductRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const body = req.body as ProductInput;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const now = new Date().toISOString();
    const explicitCode =
      typeof body.code === 'string' && body.code.trim()
        ? sanitizeCustomProductCode(body.code)
        : '';
    const isAutoFormatCode = /^[A-Z]\d{4}$/.test(existing.code);
    const shouldRegen =
      Boolean(body.regenerateCode) ||
      (isAutoFormatCode && extractPrefixLetter(name) !== extractPrefixLetter(existing.name));
    const code =
      explicitCode && explicitCode !== existing.code
        ? ensureUniqueProductCode(explicitCode, productId)
        : shouldRegen
          ? generateNextProductCode(name, productId)
          : existing.code;
    const qrToken =
      code !== existing.code ? `GA-QR-${code}` : existing.qr_token || `GA-QR-${code}`;
    const category =
      typeof body.category === 'string' ? body.category.trim() : existing.category || '';
    const color =
      typeof body.color === 'string' ? body.color.trim() : existing.color || '';
    let supplierId =
      typeof body.supplierId === 'string' ? body.supplierId.trim() : existing.supplier_id || '';
    let supplier =
      typeof body.supplier === 'string' ? body.supplier.trim() : existing.supplier || '';
    if (supplierId) {
      const supRow = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(supplierId) as
        | { id: string; name: string }
        | undefined;
      if (supRow) {
        if (!supplier) supplier = supRow.name;
      } else {
        supplierId = '';
      }
    }

    let warehouseId =
      typeof body.warehouseId === 'string' ? body.warehouseId.trim() : existing.warehouse_id || '';
    let warehouseName =
      typeof body.warehouseName === 'string' ? body.warehouseName.trim() : existing.warehouse_name || '';
    if (warehouseId) {
      const whRow = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(warehouseId) as
        | { id: string; name: string }
        | undefined;
      if (whRow) {
        warehouseName = whRow.name;
      } else {
        warehouseId = '';
      }
    }
    if (!warehouseId) {
      const def = ensureDefaultWarehouse();
      warehouseId = def.id;
      if (!warehouseName) warehouseName = def.name;
    }

    const nextQty = toInt(body.quantity, 1);
    const qtyDelta = nextQty - existing.quantity;

    const addedDate =
      typeof body.addedDate === 'string' && body.addedDate.trim() ? body.addedDate.trim() : existing.added_date;

    const photos = Array.isArray(body.photos) ? body.photos.filter((p) => p && typeof p.imageData === 'string' && p.imageData) : [];
    const bilingual = populateBilingualProductFields({
      name,
      nameFr: typeof body.nameFr === 'string' ? body.nameFr : '',
      nameAr: typeof body.nameAr === 'string' ? body.nameAr : '',
      description: typeof body.description === 'string' ? body.description.trim() : '',
      descriptionFr: typeof body.descriptionFr === 'string' ? body.descriptionFr : '',
      descriptionAr: typeof body.descriptionAr === 'string' ? body.descriptionAr : '',
      category,
      categoryFr: typeof body.categoryFr === 'string' ? body.categoryFr : '',
      categoryAr: typeof body.categoryAr === 'string' ? body.categoryAr : '',
      color,
      colorFr: typeof body.colorFr === 'string' ? body.colorFr : '',
      colorAr: typeof body.colorAr === 'string' ? body.colorAr : '',
      sellingPrice: toNumber(body.sellingPrice, 0),
    });

    const updateProduct = db.prepare(`
      UPDATE products SET
        code = ?,
        qr_token = ?,
        name = ?,
        name_fr = ?,
        name_ar = ?,
        description = ?,
        description_fr = ?,
        description_ar = ?,
        category = ?,
        category_fr = ?,
        category_ar = ?,
        color = ?,
        color_fr = ?,
        color_ar = ?,
        warehouse_id = ?,
        warehouse_name = ?,
        supplier_id = ?,
        supplier = ?,
        length_cm = ?,
        width_cm = ?,
        height_cm = ?,
        thickness_cm = ?,
        pieces_count = ?,
        quantity = ?,
        reference_price = ?,
        expenses = ?,
        selling_price = ?,
        added_date = ?,
        updated_at = ?
      WHERE id = ?
    `);

    const deletePhotos = db.prepare('DELETE FROM product_photos WHERE product_id = ?');
    const insertPhoto = db.prepare(`
      INSERT INTO product_photos (id, product_id, photo_code, image_data, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const transaction = db.transaction(() => {
      updateProduct.run(
        code,
        qrToken,
        bilingual.name,
        bilingual.nameFr || '',
        bilingual.nameAr || '',
        bilingual.description,
        bilingual.descriptionFr || '',
        bilingual.descriptionAr || '',
        bilingual.category || '',
        bilingual.categoryFr || '',
        bilingual.categoryAr || '',
        bilingual.color || '',
        bilingual.colorFr || '',
        bilingual.colorAr || '',
        warehouseId,
        warehouseName,
        supplierId,
        supplier,
        toNumber(body.lengthCm, 0),
        toNumber(body.widthCm, 0),
        toNumber(body.heightCm, 0),
        toNumber(body.thicknessCm, 0),
        Math.max(1, toInt(body.piecesCount, 1)),
        nextQty,
        toNumber(body.referencePrice, 0),
        toNumber(body.expenses, 0),
        toNumber(body.sellingPrice, 0),
        addedDate,
        now,
        productId
      );

      deletePhotos.run(productId);
      photos.forEach((photo, idx) => {
        insertPhoto.run(
          crypto.randomUUID(),
          productId,
          buildPhotoCode(code, idx),
          photo.imageData,
          idx,
          now
        );
      });

      const eventType = qtyDelta > 0 ? 'restocked' : 'updated';
      const detailParts: string[] = [];
      if (warehouseName && warehouseName !== existing.warehouse_name) detailParts.push(warehouseName);
      if (supplier && supplier !== existing.supplier) detailParts.push(supplier);
      if (qtyDelta !== 0) detailParts.push(`${existing.quantity} → ${nextQty}`);
      logProductHistory(
        productId,
        eventType,
        qtyDelta > 0 ? `+${qtyDelta}` : code,
        detailParts.join(' · '),
        qtyDelta,
        nextQty,
        now
      );
    });

    transaction();

    const updatedRow = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as ProductRow;
    res.json({
      product: mapProductsWithPhotos([updatedRow])[0],
      summary: getInventorySummary(),
    });
  });

  app.post('/api/products/import', (req: Request, res: Response) => {
    const body = req.body as { items?: ProductInput[]; mode?: 'skip' | 'update' };
    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0) {
      res.status(400).json({ error: 'No items provided' });
      return;
    }
    if (items.length > 5000) {
      res.status(400).json({ error: 'IMPORT_TOO_MANY_ROWS' });
      return;
    }

    const mode = body?.mode === 'update' ? 'update' : 'skip';
    const now = new Date().toISOString();
    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const defWh = ensureDefaultWarehouse();

    const selectByCode = db.prepare('SELECT * FROM products WHERE UPPER(code) = UPPER(?)');
    const selectWhByName = db.prepare('SELECT * FROM warehouses WHERE UPPER(name) = UPPER(?) LIMIT 1');
    const insertProduct = db.prepare(`
      INSERT INTO products (
        id, code, qr_token, name, name_fr, name_ar,
        description, description_fr, description_ar,
        category, category_fr, category_ar,
        color, color_fr, color_ar,
        warehouse_id, warehouse_name, supplier_id, supplier,
        length_cm, width_cm, height_cm, thickness_cm, pieces_count,
        quantity, reference_price, expenses, selling_price,
        added_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateProduct = db.prepare(`
      UPDATE products SET
        name = ?,
        name_fr = ?,
        name_ar = ?,
        description = ?,
        description_fr = ?,
        description_ar = ?,
        category = ?,
        category_fr = ?,
        category_ar = ?,
        color = ?,
        color_fr = ?,
        color_ar = ?,
        warehouse_id = ?,
        warehouse_name = ?,
        supplier = ?,
        length_cm = ?,
        width_cm = ?,
        height_cm = ?,
        thickness_cm = ?,
        pieces_count = ?,
        quantity = ?,
        reference_price = ?,
        expenses = ?,
        selling_price = ?,
        added_date = ?,
        updated_at = ?
      WHERE id = ?
    `);

    const tx = db.transaction(() => {
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const cleanCode = sanitizeCustomProductCode(rawItem.code || '');
        const cleanName = (typeof rawItem.name === 'string' ? rawItem.name.trim() : '') || cleanCode;
        if (!cleanName) {
          skippedCount += 1;
          continue;
        }

        const existingRow = cleanCode
          ? (selectByCode.get(cleanCode) as ProductRow | undefined)
          : undefined;

        const rawWhName = typeof rawItem.warehouseName === 'string' ? rawItem.warehouseName.trim() : '';
        const matchedWh = rawWhName ? (selectWhByName.get(rawWhName) as WarehouseRow | undefined) : undefined;
        const resolvedWhId = matchedWh?.id || (typeof rawItem.warehouseId === 'string' && rawItem.warehouseId.trim() ? rawItem.warehouseId.trim() : defWh.id);
        const resolvedWhName = matchedWh?.name || rawWhName || defWh.name;

        if (existingRow) {
          if (mode === 'skip') {
            skippedCount += 1;
            continue;
          }

          const nextQty =
            typeof rawItem.quantity === 'number' && Number.isFinite(rawItem.quantity)
              ? Math.max(0, Math.floor(rawItem.quantity))
              : existingRow.quantity;
          const qtyDelta = nextQty - existingRow.quantity;
          const bilingual = populateBilingualProductFields({
            name: cleanName,
            nameFr: typeof rawItem.nameFr === 'string' ? rawItem.nameFr : '',
            nameAr: typeof rawItem.nameAr === 'string' ? rawItem.nameAr : '',
            description:
              typeof rawItem.description === 'string'
                ? rawItem.description.trim()
                : existingRow.description,
            descriptionFr: typeof rawItem.descriptionFr === 'string' ? rawItem.descriptionFr : '',
            descriptionAr: typeof rawItem.descriptionAr === 'string' ? rawItem.descriptionAr : '',
            category:
              typeof rawItem.category === 'string' ? rawItem.category.trim() : existingRow.category,
            categoryFr: typeof rawItem.categoryFr === 'string' ? rawItem.categoryFr : '',
            categoryAr: typeof rawItem.categoryAr === 'string' ? rawItem.categoryAr : '',
            color: typeof rawItem.color === 'string' ? rawItem.color.trim() : existingRow.color,
            colorFr: typeof rawItem.colorFr === 'string' ? rawItem.colorFr : '',
            colorAr: typeof rawItem.colorAr === 'string' ? rawItem.colorAr : '',
            sellingPrice:
              typeof rawItem.sellingPrice === 'number'
                ? toNumber(rawItem.sellingPrice, 0)
                : existingRow.selling_price,
          });

          updateProduct.run(
            bilingual.name,
            bilingual.nameFr || '',
            bilingual.nameAr || '',
            bilingual.description,
            bilingual.descriptionFr || '',
            bilingual.descriptionAr || '',
            bilingual.category || '',
            bilingual.categoryFr || '',
            bilingual.categoryAr || '',
            bilingual.color || '',
            bilingual.colorFr || '',
            bilingual.colorAr || '',
            resolvedWhId || existingRow.warehouse_id,
            resolvedWhName || existingRow.warehouse_name,
            typeof rawItem.supplier === 'string' ? rawItem.supplier.trim() : existingRow.supplier,
            typeof rawItem.lengthCm === 'number' ? toNumber(rawItem.lengthCm, 0) : existingRow.length_cm,
            typeof rawItem.widthCm === 'number' ? toNumber(rawItem.widthCm, 0) : existingRow.width_cm,
            typeof rawItem.heightCm === 'number' ? toNumber(rawItem.heightCm, 0) : existingRow.height_cm,
            typeof rawItem.thicknessCm === 'number'
              ? toNumber(rawItem.thicknessCm, 0)
              : existingRow.thickness_cm,
            typeof rawItem.piecesCount === 'number'
              ? Math.max(1, toInt(rawItem.piecesCount, 1))
              : existingRow.pieces_count,
            nextQty,
            typeof rawItem.referencePrice === 'number'
              ? toNumber(rawItem.referencePrice, 0)
              : existingRow.reference_price,
            typeof rawItem.expenses === 'number' ? toNumber(rawItem.expenses, 0) : existingRow.expenses,
            typeof rawItem.sellingPrice === 'number'
              ? toNumber(rawItem.sellingPrice, 0)
              : existingRow.selling_price,
            typeof rawItem.addedDate === 'string' && rawItem.addedDate.trim()
              ? rawItem.addedDate.trim()
              : existingRow.added_date,
            now,
            existingRow.id
          );

          logProductHistory(
            existingRow.id,
            qtyDelta > 0 ? 'restocked' : 'updated',
            `Excel (${existingRow.code})`,
            qtyDelta !== 0 ? `${existingRow.quantity} → ${nextQty}` : '',
            qtyDelta,
            nextQty,
            now
          );
          updatedCount += 1;
          continue;
        }

        const id = crypto.randomUUID();
        const finalCode = cleanCode || generateNextProductCode(cleanName);
        const qrToken = `GA-QR-${finalCode}`;
        const initialQty = Math.max(0, toInt(rawItem.quantity, 1));
        const supplier = typeof rawItem.supplier === 'string' ? rawItem.supplier.trim() : '';
        const category = typeof rawItem.category === 'string' ? rawItem.category.trim() : '';
        const color = typeof rawItem.color === 'string' ? rawItem.color.trim() : '';
        const bilingual = populateBilingualProductFields({
          name: cleanName,
          nameFr: typeof rawItem.nameFr === 'string' ? rawItem.nameFr : '',
          nameAr: typeof rawItem.nameAr === 'string' ? rawItem.nameAr : '',
          description: typeof rawItem.description === 'string' ? rawItem.description.trim() : '',
          descriptionFr: typeof rawItem.descriptionFr === 'string' ? rawItem.descriptionFr : '',
          descriptionAr: typeof rawItem.descriptionAr === 'string' ? rawItem.descriptionAr : '',
          category,
          categoryFr: typeof rawItem.categoryFr === 'string' ? rawItem.categoryFr : '',
          categoryAr: typeof rawItem.categoryAr === 'string' ? rawItem.categoryAr : '',
          color,
          colorFr: typeof rawItem.colorFr === 'string' ? rawItem.colorFr : '',
          colorAr: typeof rawItem.colorAr === 'string' ? rawItem.colorAr : '',
          sellingPrice: toNumber(rawItem.sellingPrice, 0),
        });
        const addedDate =
          typeof rawItem.addedDate === 'string' && rawItem.addedDate.trim()
            ? rawItem.addedDate.trim()
            : now.slice(0, 10);

        insertProduct.run(
          id,
          finalCode,
          qrToken,
          bilingual.name,
          bilingual.nameFr || '',
          bilingual.nameAr || '',
          bilingual.description,
          bilingual.descriptionFr || '',
          bilingual.descriptionAr || '',
          bilingual.category || '',
          bilingual.categoryFr || '',
          bilingual.categoryAr || '',
          bilingual.color || '',
          bilingual.colorFr || '',
          bilingual.colorAr || '',
          resolvedWhId,
          resolvedWhName,
          '',
          supplier,
          toNumber(rawItem.lengthCm, 0),
          toNumber(rawItem.widthCm, 0),
          toNumber(rawItem.heightCm, 0),
          toNumber(rawItem.thicknessCm, 0),
          Math.max(1, toInt(rawItem.piecesCount, 1)),
          initialQty,
          toNumber(rawItem.referencePrice, 0),
          toNumber(rawItem.expenses, 0),
          toNumber(rawItem.sellingPrice, 0),
          addedDate,
          now,
          now
        );

        logProductHistory(
          id,
          'created',
          `Excel (${finalCode})`,
          supplier || resolvedWhName || '',
          initialQty,
          initialQty,
          now
        );
        stampAudit('products', id);
        addedCount += 1;
      }
    });

    tx();

    const rows = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all() as ProductRow[];
    res.status(201).json({
      addedCount,
      updatedCount,
      skippedCount,
      products: mapProductsWithPhotos(rows),
      summary: getInventorySummary(),
    });
  });

  app.get('/api/products/by-qr', (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const logScan = req.query.logScan === '1';
    const ctx = getCurrentAudit();
    const clientOnly =
      req.query.clientOnly === '1' ||
      (!ctx.authenticated && (isMultiUserActive() || isAdminConfigured()));
    const row = resolveProductByQrInput(code);
    if (!row) {
      res.status(404).json({ error: 'Product not found for QR code' });
      return;
    }
    if (logScan && !clientOnly) {
      logProductHistory(
        row.id,
        'qr_scanned',
        `QR (${row.code})`,
        '',
        0,
        row.quantity
      );
    }
    res.json(buildProductDigitalFile(row, clientOnly));
  });

  app.get('/api/products/:id/digital-file', (req: Request, res: Response) => {
    const ctx = getCurrentAudit();
    const clientOnly =
      req.query.clientOnly === '1' ||
      (!ctx.authenticated && (isMultiUserActive() || isAdminConfigured()));
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id) as ProductRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    if (req.query.logScan === '1' && !clientOnly) {
      logProductHistory(
        row.id,
        'qr_scanned',
        `QR (${row.code})`,
        '',
        0,
        row.quantity
      );
    }
    res.json(buildProductDigitalFile(row, clientOnly));
  });

  app.get('/api/pos/sales', (_req: Request, res: Response) => {
    const rows = db.prepare('SELECT * FROM sales_invoices ORDER BY created_at DESC').all() as SalesInvoiceRow[];
    const invoices = rows.map(mapSalesInvoiceRow);
    res.json({
      invoices,
      summary: computePosSalesSummary(invoices),
    });
  });

  app.post('/api/pos/bl-sequence', (req: Request, res: Response) => {
    const body = req.body as { nextSeq?: number; blNumber?: string };
    const parsed = parseBlSequenceInput(body?.nextSeq ?? body?.blNumber);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid BL sequence number' });
      return;
    }
    const nextBlSeq = setNextBlSeq(parsed);
    res.json({ nextBlSeq, blNumber: formatBlNumber(nextBlSeq) });
  });

  app.post('/api/pos/sales', (req: Request, res: Response) => {
    const body = req.body as {
      productId?: string;
      qrCode?: string;
      quantity?: number;
      unitPrice?: number;
      items?: Array<{ productId?: string; quantity?: number; unitPrice?: number; discountPercent?: number }>;
      customerId?: string;
      customerName?: string;
      customerAddress?: string;
      customerPhone?: string;
      paymentMethod?: string;
      paymentBreakdown?: Array<{ method?: string; amount?: number }>;
      paymentDetails?: TransferPaymentDetails;
      paymentDetailsList?: TransferPaymentDetails[];
      paymentInstruments?: Array<{
        instrumentType?: string;
        holderName?: string;
        customerPhone?: string;
        bankName?: string;
        instrumentNumber?: string;
        amount?: number;
        blNumber?: string;
        receiptDate?: string;
        dueDate?: string;
        notes?: string;
      }>;
      documentType?: string;
      blNumber?: string;
      saleDate?: string;
      notes?: string;
      source?: string;
    };

    const rawLineItems =
      Array.isArray(body?.items) && body.items.length > 0
        ? body.items
        : body?.productId || body?.qrCode
          ? [{ productId: body.productId, qrCode: body.qrCode, quantity: body.quantity, unitPrice: body.unitPrice, discountPercent: 0 }]
          : [];

    if (rawLineItems.length === 0) {
      res.status(400).json({ error: 'At least one product item is required' });
      return;
    }

    const resolvedItems: Array<{
      productRow: ProductRow;
      quantity: number;
      unitPrice: number;
      discountPercent: number;
      totalPrice: number;
      purchasePrice: number;
    }> = [];

    const accumulatedQtyByProduct = new Map<string, number>();

    for (const rawItem of rawLineItems) {
      const targetRow =
        typeof rawItem?.productId === 'string' && rawItem.productId.trim()
          ? (db.prepare('SELECT * FROM products WHERE id = ?').get(rawItem.productId.trim()) as ProductRow | undefined)
          : typeof (rawItem as { qrCode?: string })?.qrCode === 'string'
            ? resolveProductByQrInput((rawItem as { qrCode?: string }).qrCode!.trim())
            : undefined;

      if (!targetRow) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }

      const saleQty = Math.max(1, toInt(rawItem.quantity, 1));
      const runningNeeded = (accumulatedQtyByProduct.get(targetRow.id) || 0) + saleQty;
      if (targetRow.quantity < runningNeeded) {
        res.status(409).json({
          error: 'OUT_OF_STOCK',
          productCode: targetRow.code,
          availableQuantity: targetRow.quantity,
        });
        return;
      }
      accumulatedQtyByProduct.set(targetRow.id, runningNeeded);

      const unitPrice =
        typeof rawItem.unitPrice === 'number' && Number.isFinite(rawItem.unitPrice) && rawItem.unitPrice >= 0
          ? rawItem.unitPrice
          : targetRow.selling_price;
      const discountPercent =
        typeof rawItem.discountPercent === 'number' && Number.isFinite(rawItem.discountPercent)
          ? Math.max(0, Math.min(100, rawItem.discountPercent))
          : 0;
      const totalPrice = Math.round(saleQty * unitPrice * (1 - discountPercent / 100) * 100) / 100;
      const purchasePrice = (Number(targetRow.reference_price) || 0) + (Number(targetRow.expenses) || 0);

      resolvedItems.push({
        productRow: targetRow,
        quantity: saleQty,
        unitPrice,
        discountPercent,
        totalPrice,
        purchasePrice,
      });
    }

    const now = new Date().toISOString();
    const saleDate =
      typeof body.saleDate === 'string' && body.saleDate.trim() ? body.saleDate.trim() : now.slice(0, 10);
    const validPayments = new Set([
      'cash',
      'transfer',
      'check',
      'bill_of_exchange',
      'card',
      'credit',
      'wafacash',
      'cashplus',
      'chaabicash',
      'baridcash',
      'damancash',
      'mixed',
      'other',
    ]);
    const paymentMethod =
      typeof body.paymentMethod === 'string' && validPayments.has(body.paymentMethod)
        ? body.paymentMethod
        : 'cash';

    const bodyCardDetails = sanitizeCardDetailsServer((body as { cardDetails?: unknown }).cardDetails);
    const cleanBreakdown = Array.isArray(body.paymentBreakdown)
      ? body.paymentBreakdown
          .filter(
            (entry) =>
              entry &&
              typeof entry.method === 'string' &&
              validPayments.has(entry.method) &&
              Number(entry.amount) > 0
          )
          .map((entry) => {
            const splitCard =
              entry.method === 'card'
                ? sanitizeCardDetailsServer((entry as { cardDetails?: unknown }).cardDetails) || bodyCardDetails
                : undefined;
            return {
              method: String(entry.method),
              amount: Math.round(Number(entry.amount) * 100) / 100,
              ...(splitCard ? { cardDetails: splitCard } : {}),
            };
          })
      : [];
    const cleanPaymentDetails =
      body.paymentDetails && typeof body.paymentDetails === 'object' ? body.paymentDetails : null;
    const cleanPaymentDetailsList = Array.isArray(body.paymentDetailsList)
      ? body.paymentDetailsList.filter((d) => d && typeof d === 'object')
      : [];
    const primaryCardDetails =
      bodyCardDetails || cleanBreakdown.find((b) => b.method === 'card' && b.cardDetails)?.cardDetails;

    if (paymentMethod === 'card') {
      if (!isCardDetailsAcceptedServer(primaryCardDetails)) {
        res.status(400).json({ error: 'CARD_PAYMENT_REQUIRED' });
        return;
      }
    } else if (paymentMethod === 'mixed') {
      const cardSplits = cleanBreakdown.filter((b) => b.method === 'card' && b.amount > 0);
      for (const cs of cardSplits) {
        if (!isCardDetailsAcceptedServer(cs.cardDetails || primaryCardDetails)) {
          res.status(400).json({ error: 'CARD_PAYMENT_REQUIRED' });
          return;
        }
      }
    }

    let customerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
    let customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    let customerAddress = typeof body.customerAddress === 'string' ? body.customerAddress.trim() : '';
    let customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';

    if (customerId) {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as CustomerRow | undefined;
      if (cust) {
        if (!customerName) customerName = cust.name;
        if (!customerPhone) customerPhone = cust.phone;
        if (!customerAddress) {
          customerAddress = [cust.address, cust.city].filter(Boolean).join(', ');
        }
      } else {
        customerId = '';
      }
    }

    const invoiceId = crypto.randomUUID();
    const documentType = body.documentType === 'facture' ? 'facture' : 'bl';
    let invoiceNumber = '';
    let blNumber = '';
    if (documentType === 'bl') {
      const alloc = allocateNextBlNumber(body.blNumber, saleDate);
      blNumber = alloc.blNumber;
      invoiceNumber = alloc.blNumber;
    } else {
      invoiceNumber = generateNextInvoiceNumber(saleDate);
      blNumber = typeof body.blNumber === 'string' ? body.blNumber.trim() : '';
    }
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    const invoiceItems: SalesInvoiceItem[] = resolvedItems.map((entry) => ({
      productId: entry.productRow.id,
      productCode: entry.productRow.code,
      productName: entry.productRow.name,
      category: entry.productRow.category || '',
      color: entry.productRow.color || '',
      warehouseId: entry.productRow.warehouse_id || '',
      warehouseName: entry.productRow.warehouse_name || '',
      supplier: entry.productRow.supplier || '',
      quantity: entry.quantity,
      unitPrice: entry.unitPrice,
      discountPercent: entry.discountPercent,
      totalPrice: entry.totalPrice,
      purchasePrice: entry.purchasePrice,
    }));

    const totalQuantity = invoiceItems.reduce((sum, i) => sum + i.quantity, 0);
    const grandTotalPrice = Math.round(invoiceItems.reduce((sum, i) => sum + i.totalPrice, 0) * 100) / 100;
    const avgUnitPrice = totalQuantity > 0 ? Math.round((grandTotalPrice / totalQuantity) * 100) / 100 : 0;
    const totalPurchaseCost = invoiceItems.reduce((sum, i) => sum + i.purchasePrice * i.quantity, 0);
    const avgPurchaseCost = totalQuantity > 0 ? Math.round((totalPurchaseCost / totalQuantity) * 100) / 100 : 0;
    const primaryItem = resolvedItems[0].productRow;
    const summaryCode =
      invoiceItems.length === 1
        ? primaryItem.code
        : invoiceItems.map((i) => i.productCode).join(', ');
    const summaryName =
      invoiceItems.length === 1
        ? primaryItem.name
        : `${primaryItem.name} (+${invoiceItems.length - 1})`;

    const finalBreakdown =
      cleanBreakdown.length > 0
        ? cleanBreakdown
        : [{ method: paymentMethod === 'mixed' ? 'cash' : paymentMethod, amount: grandTotalPrice }];

    const creditSplitMad =
      paymentMethod === 'credit'
        ? grandTotalPrice
        : paymentMethod === 'mixed'
          ? Math.round(
              finalBreakdown
                .filter((b) => b.method === 'credit')
                .reduce((sum, b) => sum + (Number(b.amount) || 0), 0) * 100
            ) / 100
          : 0;

    const tx = db.transaction(() => {
      let allocatedCreditSoFar = 0;
      resolvedItems.forEach((entry, entryIdx) => {
        const fresh = db
          .prepare('SELECT quantity FROM products WHERE id = ?')
          .get(entry.productRow.id) as { quantity: number };
        const nextQty = Math.max(0, fresh.quantity - entry.quantity);
        db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
          nextQty,
          now,
          entry.productRow.id
        );

        let itemCreditMad = 0;
        if (creditSplitMad > 0 && grandTotalPrice > 0) {
          if (entryIdx === resolvedItems.length - 1) {
            itemCreditMad = Math.max(
              0,
              Math.round((creditSplitMad - allocatedCreditSoFar) * 100) / 100
            );
          } else {
            itemCreditMad =
              Math.round(((entry.totalPrice / grandTotalPrice) * creditSplitMad) * 100) / 100;
            allocatedCreditSoFar = Math.round((allocatedCreditSoFar + itemCreditMad) * 100) / 100;
          }
        }

        if (customerId) {
          const cpId = crypto.randomUUID();
          db.prepare(
            `INSERT INTO customer_purchases (
              id, customer_id, product_id, product_code, product_name,
              quantity, unit_price, total_price, credit_amount, purchase_date, payment_method, card_details_json, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            cpId,
            customerId,
            entry.productRow.id,
            entry.productRow.code,
            entry.productRow.name,
            entry.quantity,
            entry.unitPrice,
            entry.totalPrice,
            itemCreditMad,
            saleDate,
            paymentMethod,
            JSON.stringify(primaryCardDetails || {}),
            notes ? `${invoiceNumber} · ${notes}` : invoiceNumber,
            now
          );
          stampAudit('customer_purchases', cpId);
        }

        logProductHistory(
          entry.productRow.id,
          'sold',
          `${invoiceNumber} (-${entry.quantity})`,
          customerName ? `${customerName} · ${entry.totalPrice} MAD` : `${entry.totalPrice} MAD`,
          -entry.quantity,
          nextQty,
          now
        );

        logProductHistory(
          entry.productRow.id,
          'invoice_created',
          `${invoiceNumber}`,
          `${entry.totalPrice} MAD · ${paymentMethod}`,
          0,
          nextQty,
          now
        );
      });

      if (customerId) {
        db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, customerId);
      }

      db.prepare(
        `INSERT INTO sales_invoices (
          id, invoice_number, document_type, bl_number, product_id, product_code, product_name,
          category, warehouse_id, warehouse_name, items_json,
          customer_id, customer_name, customer_address, customer_phone,
          quantity, unit_price, total_price, purchase_price,
          payment_method, payment_breakdown_json, payment_details_json, payment_details_list_json,
          card_details_json, converted_credit_slip_ids_json, sale_date, notes, print_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, 0, ?)`
      ).run(
        invoiceId,
        invoiceNumber,
        documentType,
        blNumber,
        primaryItem.id,
        summaryCode,
        summaryName,
        primaryItem.category || '',
        primaryItem.warehouse_id || '',
        primaryItem.warehouse_name || '',
        JSON.stringify(invoiceItems),
        customerId,
        customerName,
        customerAddress,
        customerPhone,
        totalQuantity,
        avgUnitPrice,
        grandTotalPrice,
        avgPurchaseCost,
        paymentMethod,
        JSON.stringify(finalBreakdown),
        JSON.stringify(cleanPaymentDetails || {}),
        JSON.stringify(cleanPaymentDetailsList),
        JSON.stringify(primaryCardDetails || {}),
        saleDate,
        notes,
        now
      );
      stampAudit('sales_invoices', invoiceId);

      const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'pos_invoice',
        sourceId: invoiceId,
        direction: 'incoming',
        partyRole: 'client',
        invoiceId,
        invoiceNumber,
        blNumber: blNumber || invoiceNumber,
        customerId,
        customerName: customerName || 'Client de passage',
        customerPhone,
        defaultDate: saleDate,
        notes,
        paymentMethod,
        paymentBreakdown: finalBreakdown,
        totalAmountMad: grandTotalPrice,
        explicitInstruments: explicitInsts,
        includeCard: true,
        now,
      });
    });

    tx();

    const updatedRow = db.prepare('SELECT * FROM products WHERE id = ?').get(primaryItem.id) as ProductRow;
    const invoiceRow = db
      .prepare('SELECT * FROM sales_invoices WHERE id = ?')
      .get(invoiceId) as SalesInvoiceRow;

    res.status(201).json({
      invoice: mapSalesInvoiceRow(invoiceRow),
      digitalFile: buildProductDigitalFile(updatedRow),
      summary: getInventorySummary(),
      nextBlSeq: getNextBlSeq(),
    });
  });

  app.post('/api/pos/sales/:invoiceId/convert', (req: Request, res: Response) => {
    const invoice = db
      .prepare('SELECT * FROM sales_invoices WHERE id = ?')
      .get(req.params.invoiceId) as SalesInvoiceRow | undefined;
    if (!invoice) {
      res.status(404).json({ error: 'BL not found' });
      return;
    }
    if (invoice.document_type === 'facture') {
      res.json({ invoice: mapSalesInvoiceRow(invoice) });
      return;
    }

    const originalBlNumber = invoice.bl_number || invoice.invoice_number;
    const formalNumber = generateNextInvoiceNumber(invoice.sale_date);
    const now = new Date().toISOString();
    const lineItems = parseInvoiceItemsJson(invoice);

    const tx = db.transaction(() => {
      db.prepare(
        "UPDATE sales_invoices SET invoice_number = ?, document_type = 'facture', bl_number = ? WHERE id = ?"
      ).run(formalNumber, originalBlNumber, invoice.id);
      db.prepare(
        'UPDATE payment_instruments SET invoice_number = ?, bl_number = ?, updated_at = ? WHERE invoice_id = ?'
      ).run(formalNumber, originalBlNumber, now, invoice.id);

      for (const item of lineItems) {
        const prod = db.prepare('SELECT quantity FROM products WHERE id = ?').get(item.productId) as
          | { quantity: number }
          | undefined;
        logProductHistory(
          item.productId,
          'invoice_created',
          `${formalNumber} (${originalBlNumber})`,
          `${item.totalPrice} MAD`,
          0,
          prod?.quantity ?? 0,
          now
        );
      }
    });

    tx();
    const updated = db.prepare('SELECT * FROM sales_invoices WHERE id = ?').get(invoice.id) as SalesInvoiceRow;
    res.json({ invoice: mapSalesInvoiceRow(updated) });
  });

  app.post('/api/pos/sales/:invoiceId/print', (req: Request, res: Response) => {
    const invoice = db
      .prepare('SELECT * FROM sales_invoices WHERE id = ?')
      .get(req.params.invoiceId) as SalesInvoiceRow | undefined;
    if (!invoice) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const nextCount = (Number(invoice.print_count) || 0) + 1;
    db.prepare('UPDATE sales_invoices SET print_count = ? WHERE id = ?').run(nextCount, invoice.id);
    const updated = db.prepare('SELECT * FROM sales_invoices WHERE id = ?').get(invoice.id) as SalesInvoiceRow;
    res.json({ invoice: mapSalesInvoiceRow(updated) });
  });

  app.delete('/api/pos/sales/:invoiceId', (req: Request, res: Response) => {
    const invoice = db
      .prepare('SELECT * FROM sales_invoices WHERE id = ?')
      .get(req.params.invoiceId) as SalesInvoiceRow | undefined;
    if (!invoice) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }

    const lineItems = parseInvoiceItemsJson(invoice);
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM sales_invoices WHERE id = ?').run(invoice.id);
      deleteLinkedPaymentInstrumentsOnServer('pos_invoice', invoice.id, now);
      for (const item of lineItems) {
        const product = db
          .prepare('SELECT * FROM products WHERE id = ?')
          .get(item.productId) as ProductRow | undefined;
        if (product) {
          const qtyToRestore = Number(item.quantity) || 1;
          const restoredQty = product.quantity + qtyToRestore;
          db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
            restoredQty,
            now,
            product.id
          );
          logProductHistory(
            product.id,
            'restocked',
            `${invoice.invoice_number} (+${qtyToRestore})`,
            `+${qtyToRestore}`,
            qtyToRestore,
            restoredQty,
            now
          );
        }
      }
    });

    tx();
    appendServerTombstone('salesInvoices', invoice.id, now);
    res.json({ ok: true, summary: getInventorySummary() });
  });

  app.get('/api/payment-instruments', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM payment_instruments ORDER BY due_date ASC, receipt_date DESC, created_at DESC')
      .all() as PaymentInstrumentRow[];
    const instruments = rows.map(mapPaymentInstrumentRow);
    res.json({
      instruments,
      summary: computePaymentPortfolioSummary(instruments),
    });
  });

  app.post('/api/payment-instruments', (req: Request, res: Response) => {
    const body = req.body as {
      instrumentType?: string;
      direction?: string;
      partyRole?: string;
      sourceType?: string;
      sourceId?: string;
      invoiceId?: string;
      invoiceNumber?: string;
      blNumber?: string;
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      supplierId?: string;
      supplierName?: string;
      supplierPhone?: string;
      holderName?: string;
      bankName?: string;
      instrumentNumber?: string;
      amount?: number;
      receiptDate?: string;
      dueDate?: string;
      status?: string;
      notes?: string;
    };

    const validTypes = new Set(['check', 'bill_of_exchange', 'card']);
    const validStatuses = new Set(['pending', 'deposited', 'collected', 'bounced', 'cancelled']);
    const instrumentType =
      typeof body?.instrumentType === 'string' && validTypes.has(body.instrumentType)
        ? body.instrumentType
        : 'check';
    const amount = Math.round(toNumber(body?.amount, 0) * 100) / 100;
    if (amount <= 0) {
      res.status(400).json({ error: 'Amount must be greater than 0' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const receiptDate =
      typeof body?.receiptDate === 'string' && body.receiptDate.trim()
        ? body.receiptDate.trim()
        : now.slice(0, 10);
    const dueDate =
      typeof body?.dueDate === 'string' && body.dueDate.trim()
        ? body.dueDate.trim()
        : receiptDate;
    const status =
      typeof body?.status === 'string' && validStatuses.has(body.status)
        ? body.status
        : 'pending';

    const supplierId = typeof body?.supplierId === 'string' ? body.supplierId.trim() : '';
    const supplierNameRaw = typeof body?.supplierName === 'string' ? body.supplierName.trim() : '';
    const supplierPhone = typeof body?.supplierPhone === 'string' ? body.supplierPhone.trim() : '';
    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
    const customerNameRaw = typeof body?.customerName === 'string' ? body.customerName.trim() : '';
    const customerPhoneRaw = typeof body?.customerPhone === 'string' ? body.customerPhone.trim() : '';
    const direction = inferInstrumentDirection({
      direction: body?.direction,
      partyRole: body?.partyRole,
      sourceType: body?.sourceType,
      supplierId,
      supplierName: supplierNameRaw,
      notes: body?.notes,
    });
    const partyRole = inferInstrumentPartyRole(direction, body?.partyRole);
    const validSourceTypes = new Set([
      'pos_invoice',
      'customer_purchase',
      'customer_credit_tx',
      'supplier_purchase',
      'purchase_order',
      'manual',
    ]);
    const sourceType =
      typeof body?.sourceType === 'string' && validSourceTypes.has(body.sourceType)
        ? body.sourceType
        : 'manual';
    const sourceId = typeof body?.sourceId === 'string' ? body.sourceId.trim() : '';

    const holderName = typeof body?.holderName === 'string' ? body.holderName.trim() : '';
    const customerName =
      direction === 'incoming'
        ? customerNameRaw || holderName
        : customerNameRaw;
    const supplierName =
      direction === 'outgoing'
        ? supplierNameRaw || holderName
        : supplierNameRaw;

    db.prepare(
      `INSERT INTO payment_instruments (
        id, instrument_type, direction, party_role, source_type, source_id,
        invoice_id, invoice_number, bl_number,
        customer_id, customer_name, customer_phone,
        supplier_id, supplier_name, supplier_phone,
        holder_name, bank_name, instrument_number, amount,
        receipt_date, due_date, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      instrumentType,
      direction,
      partyRole,
      sourceType,
      sourceId,
      typeof body?.invoiceId === 'string' ? body.invoiceId.trim() : '',
      typeof body?.invoiceNumber === 'string' ? body.invoiceNumber.trim() : '',
      typeof body?.blNumber === 'string' ? body.blNumber.trim() : '',
      customerId,
      customerName,
      customerPhoneRaw || (direction === 'outgoing' ? supplierPhone : ''),
      supplierId,
      supplierName,
      supplierPhone || (direction === 'outgoing' ? customerPhoneRaw : ''),
      holderName,
      typeof body?.bankName === 'string' ? body.bankName.trim() : '',
      typeof body?.instrumentNumber === 'string' ? body.instrumentNumber.trim() : '',
      amount,
      receiptDate,
      dueDate,
      status,
      typeof body?.notes === 'string' ? body.notes.trim() : '',
      now,
      now
    );
    stampAudit('payment_instruments', id);

    const created = db
      .prepare('SELECT * FROM payment_instruments WHERE id = ?')
      .get(id) as PaymentInstrumentRow;
    const allRows = db
      .prepare('SELECT * FROM payment_instruments ORDER BY due_date ASC, receipt_date DESC')
      .all() as PaymentInstrumentRow[];
    res.status(201).json({
      instrument: mapPaymentInstrumentRow(created),
      summary: computePaymentPortfolioSummary(allRows.map(mapPaymentInstrumentRow)),
    });
  });

  app.put('/api/payment-instruments/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM payment_instruments WHERE id = ?')
      .get(req.params.id) as PaymentInstrumentRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Payment instrument not found' });
      return;
    }

    const body = req.body as {
      instrumentType?: string;
      direction?: string;
      partyRole?: string;
      sourceType?: string;
      sourceId?: string;
      blNumber?: string;
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      supplierId?: string;
      supplierName?: string;
      supplierPhone?: string;
      holderName?: string;
      bankName?: string;
      instrumentNumber?: string;
      amount?: number;
      receiptDate?: string;
      dueDate?: string;
      status?: string;
      notes?: string;
    };

    const validTypes = new Set(['check', 'bill_of_exchange', 'card']);
    const validStatuses = new Set(['pending', 'deposited', 'collected', 'bounced', 'cancelled']);
    const instrumentType =
      typeof body?.instrumentType === 'string' && validTypes.has(body.instrumentType)
        ? body.instrumentType
        : existing.instrument_type;
    const status =
      typeof body?.status === 'string' && validStatuses.has(body.status)
        ? body.status
        : existing.status;
    const amount =
      typeof body?.amount === 'number' && Number.isFinite(body.amount) && body.amount > 0
        ? Math.round(body.amount * 100) / 100
        : existing.amount;

    const nextSupplierId = typeof body?.supplierId === 'string' ? body.supplierId.trim() : existing.supplier_id;
    const nextSupplierName = typeof body?.supplierName === 'string' ? body.supplierName.trim() : existing.supplier_name;
    const nextSupplierPhone = typeof body?.supplierPhone === 'string' ? body.supplierPhone.trim() : existing.supplier_phone;
    const nextCustomerId = typeof body?.customerId === 'string' ? body.customerId.trim() : existing.customer_id;
    const nextCustomerName = typeof body?.customerName === 'string' ? body.customerName.trim() : existing.customer_name;
    const nextCustomerPhone = typeof body?.customerPhone === 'string' ? body.customerPhone.trim() : existing.customer_phone;
    const nextNotes = typeof body?.notes === 'string' ? body.notes.trim() : existing.notes;
    const direction = inferInstrumentDirection({
      direction: typeof body?.direction === 'string' ? body.direction : existing.direction,
      partyRole: typeof body?.partyRole === 'string' ? body.partyRole : existing.party_role,
      sourceType: typeof body?.sourceType === 'string' ? body.sourceType : existing.source_type,
      supplierId: nextSupplierId,
      supplierName: nextSupplierName,
      notes: nextNotes,
    });
    const partyRole = inferInstrumentPartyRole(
      direction,
      typeof body?.partyRole === 'string' ? body.partyRole : existing.party_role
    );
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE payment_instruments SET
        instrument_type = ?, direction = ?, party_role = ?,
        bl_number = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
        supplier_id = ?, supplier_name = ?, supplier_phone = ?,
        holder_name = ?, bank_name = ?, instrument_number = ?, amount = ?,
        receipt_date = ?, due_date = ?, status = ?, notes = ?, updated_at = ?
      WHERE id = ?`
    ).run(
      instrumentType,
      direction,
      partyRole,
      typeof body?.blNumber === 'string' ? body.blNumber.trim() : existing.bl_number,
      nextCustomerId,
      nextCustomerName,
      nextCustomerPhone,
      nextSupplierId,
      nextSupplierName,
      nextSupplierPhone,
      typeof body?.holderName === 'string' ? body.holderName.trim() : existing.holder_name,
      typeof body?.bankName === 'string' ? body.bankName.trim() : existing.bank_name,
      typeof body?.instrumentNumber === 'string'
        ? body.instrumentNumber.trim()
        : existing.instrument_number,
      amount,
      typeof body?.receiptDate === 'string' && body.receiptDate.trim()
        ? body.receiptDate.trim()
        : existing.receipt_date,
      typeof body?.dueDate === 'string' && body.dueDate.trim()
        ? body.dueDate.trim()
        : existing.due_date,
      status,
      nextNotes,
      now,
      existing.id
    );

    const updated = db
      .prepare('SELECT * FROM payment_instruments WHERE id = ?')
      .get(existing.id) as PaymentInstrumentRow;
    const allRows = db
      .prepare('SELECT * FROM payment_instruments ORDER BY due_date ASC, receipt_date DESC')
      .all() as PaymentInstrumentRow[];
    res.json({
      instrument: mapPaymentInstrumentRow(updated),
      summary: computePaymentPortfolioSummary(allRows.map(mapPaymentInstrumentRow)),
    });
  });

  app.delete('/api/payment-instruments/:id', (req: Request, res: Response) => {
    const result = db.prepare('DELETE FROM payment_instruments WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Payment instrument not found' });
      return;
    }
    appendServerTombstone('paymentInstruments', req.params.id);
    const allRows = db
      .prepare('SELECT * FROM payment_instruments ORDER BY due_date ASC, receipt_date DESC')
      .all() as PaymentInstrumentRow[];
    res.json({
      ok: true,
      summary: computePaymentPortfolioSummary(allRows.map(mapPaymentInstrumentRow)),
    });
  });

  app.delete('/api/products/:id', (req: Request, res: Response) => {
    const result = db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    appendServerTombstone('products', req.params.id);
    res.json({ ok: true, summary: getInventorySummary() });
  });

  const parseSavedPrinters = (rawJson: string | undefined) => {
    if (!rawJson) return [];
    try {
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string')
        .map((item) => ({
          id: String(item.id).slice(0, 64),
          name: String(item.name).trim().slice(0, 80),
          mode: ['pdf_system', 'thermal_bt', 'browser'].includes(item.mode) ? item.mode : 'pdf_system',
          paper: ['a4', 'label_50x30', 'label_40x30', 'roll_58', 'roll_80'].includes(item.paper)
            ? item.paper
            : 'a4',
          isBluetooth: Boolean(item.isBluetooth),
        }));
    } catch {
      return [];
    }
  };

  const buildSettingsPayload = () => {
    const rows = db.prepare('SELECT key, value FROM shop_settings').all() as Array<{ key: string; value: string }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      customLogo: map.get('custom_logo') ?? '',
      storeName: map.get('store_name') ?? '',
      currency: map.get('currency') || 'MAD',
      facebookHandle: map.get('facebook_handle') ?? '',
      instagramHandle: map.get('instagram_handle') ?? '',
      whatsappPhone: map.get('whatsapp_phone') ?? '',
      companyAddress: map.get('company_address') ?? '',
      companyMobile: map.get('company_mobile') ?? '',
      companyPhone: map.get('company_phone') ?? '',
      companyWebsite: map.get('company_website') ?? '',
      companyRc: map.get('company_rc') ?? '',
      companyIce: map.get('company_ice') ?? '',
      companyIf: map.get('company_if') ?? '',
      companyCnss: map.get('company_cnss') ?? '',
      printerMode: map.get('printer_mode') || 'pdf_system',
      printerPaper: map.get('printer_paper') || 'a4',
      printerName: map.get('printer_name') ?? '',
      printerLinked: map.get('printer_linked') === '1',
      savedPrinters: parseSavedPrinters(map.get('saved_printers_json')),
      activePrinterId: map.get('active_printer_id') ?? '',
      publicAppUrl: map.get('public_app_url') ?? '',
      autoBackupEnabled: map.get('auto_backup_enabled') !== '0',
      autoBackupTime: normalizeBackupTime(map.get('auto_backup_time')),
      lastAutoBackupAt: map.get('last_auto_backup_at') ?? '',
      scannerEnabled: map.get('scanner_enabled') !== '0',
      scannerMode: ['hybrid', 'hid_keyboard', 'usb_serial', 'camera_only'].includes(
        String(map.get('scanner_mode') || '')
      )
        ? (map.get('scanner_mode') as 'hybrid' | 'hid_keyboard' | 'usb_serial' | 'camera_only')
        : 'hybrid',
      scannerDeviceName: map.get('scanner_device_name') ?? '',
      scannerSuffixKey: ['enter', 'tab', 'none'].includes(
        String(map.get('scanner_suffix_key') || '')
      )
        ? (map.get('scanner_suffix_key') as 'enter' | 'tab' | 'none')
        : 'enter',
      scannerAzertyFix: map.get('scanner_azerty_fix') === '1',
      scannerInterKeyMs: Math.min(300, Math.max(20, Number(map.get('scanner_inter_key_ms')) || 80)),
      scannerMinLength: Math.min(32, Math.max(2, Number(map.get('scanner_min_length')) || 3)),
      scannerPrefixStrip: map.get('scanner_prefix_strip') ?? '',
      scannerSuffixStrip: map.get('scanner_suffix_strip') ?? '',
      scannerSoundBeep: map.get('scanner_sound_beep') !== '0',
      scannerContinuousScan: map.get('scanner_continuous_scan') !== '0',
      scannerSerialBaudRate: [4800, 9600, 19200, 38400, 57600, 115200].includes(
        Number(map.get('scanner_serial_baud_rate'))
      )
        ? Number(map.get('scanner_serial_baud_rate'))
        : 9600,
      adminConfigured: isAdminConfigured(),
      adminRecoveryQuestion: map.get('admin_recovery_question') ?? '',
      syncEnabled: map.get('sync_enabled') === '1',
      syncServerUrl: map.get('sync_server_url') ?? '',
      syncWorkspaceId: map.get('sync_workspace_id') ?? '',
      syncWorkspaceSecret: map.get('sync_workspace_secret') ?? '',
      syncDeviceName: map.get('sync_device_name') ?? '',
      lastSyncAt: map.get('last_sync_at') ?? '',
      autoSyncEnabled: map.get('auto_sync_enabled') === '1',
      tpeProvider: [
        'manual_tpe',
        'stripe_terminal',
        'sumup_cloud',
        'square_terminal',
        'concert_serial',
        'concert_local',
      ].includes(String(map.get('tpe_provider') || ''))
        ? (map.get('tpe_provider') as ServerTpeProviderKind)
        : 'manual_tpe',
      tpeReaderId: map.get('tpe_reader_id') ?? '',
      tpeReaderLabel: map.get('tpe_reader_label') ?? '',
      tpeCurrency: (map.get('tpe_currency') || map.get('currency') || 'MAD').toUpperCase(),
      tpeSerialBaudRate: Number(map.get('tpe_serial_baud_rate')) === 115200 ? 115200 : 9600,
    };
  };

  app.get('/api/settings', (_req: Request, res: Response) => {
    const payload = buildSettingsPayload();
    const ctx = getCurrentAudit();
    if (!ctx.authenticated && (isMultiUserActive() || isAdminConfigured())) {
      res.json({
        ...payload,
        syncServerUrl: '',
        syncWorkspaceId: '',
        syncWorkspaceSecret: '',
        syncDeviceName: '',
        adminRecoveryQuestion: '',
      });
      return;
    }
    res.json(payload);
  });

  app.put('/api/settings', (req: Request, res: Response) => {
    const body = req.body as {
      customLogo?: string;
      storeName?: string;
      currency?: string;
      facebookHandle?: string;
      instagramHandle?: string;
      whatsappPhone?: string;
      companyAddress?: string;
      companyMobile?: string;
      companyPhone?: string;
      companyWebsite?: string;
      companyRc?: string;
      companyIce?: string;
      companyIf?: string;
      companyCnss?: string;
      printerMode?: string;
      printerPaper?: string;
      printerName?: string;
      printerLinked?: boolean;
      savedPrinters?: Array<{
        id?: string;
        name?: string;
        mode?: string;
        paper?: string;
        isBluetooth?: boolean;
      }>;
      activePrinterId?: string;
      publicAppUrl?: string;
      autoBackupEnabled?: boolean;
      autoBackupTime?: string;
      lastAutoBackupAt?: string;
      scannerEnabled?: boolean;
      scannerMode?: string;
      scannerDeviceName?: string;
      scannerSuffixKey?: string;
      scannerAzertyFix?: boolean;
      scannerInterKeyMs?: number;
      scannerMinLength?: number;
      scannerPrefixStrip?: string;
      scannerSuffixStrip?: string;
      scannerSoundBeep?: boolean;
      scannerContinuousScan?: boolean;
      scannerSerialBaudRate?: number;
      syncEnabled?: boolean;
      syncServerUrl?: string;
      syncWorkspaceId?: string;
      syncWorkspaceSecret?: string;
      syncDeviceName?: string;
      lastSyncAt?: string;
      autoSyncEnabled?: boolean;
      tpeProvider?: string;
      tpeReaderId?: string;
      tpeReaderLabel?: string;
      tpeCurrency?: string;
      tpeSerialBaudRate?: number;
    };
    if (typeof body.customLogo === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('custom_logo', ?)").run(body.customLogo);
    }
    if (typeof body.storeName === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('store_name', ?)").run(
        body.storeName.trim().slice(0, 80)
      );
    }
    if (typeof body.currency === 'string' && body.currency.trim()) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('currency', ?)").run(
        body.currency.trim().slice(0, 8)
      );
    }
    if (typeof body.facebookHandle === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('facebook_handle', ?)").run(
        body.facebookHandle.trim().slice(0, 120)
      );
    }
    if (typeof body.instagramHandle === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('instagram_handle', ?)").run(
        body.instagramHandle.trim().slice(0, 120)
      );
    }
    if (typeof body.whatsappPhone === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('whatsapp_phone', ?)").run(
        body.whatsappPhone.trim().slice(0, 40)
      );
    }
    if (typeof body.companyAddress === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_address', ?)").run(
        body.companyAddress.trim().slice(0, 240)
      );
    }
    if (typeof body.companyMobile === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_mobile', ?)").run(
        body.companyMobile.trim().slice(0, 40)
      );
    }
    if (typeof body.companyPhone === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_phone', ?)").run(
        body.companyPhone.trim().slice(0, 40)
      );
    }
    if (typeof body.companyWebsite === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_website', ?)").run(
        body.companyWebsite.trim().slice(0, 240)
      );
    }
    if (typeof body.companyRc === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_rc', ?)").run(
        body.companyRc.trim().slice(0, 60)
      );
    }
    if (typeof body.companyIce === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_ice', ?)").run(
        body.companyIce.trim().slice(0, 60)
      );
    }
    if (typeof body.companyIf === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_if', ?)").run(
        body.companyIf.trim().slice(0, 60)
      );
    }
    if (typeof body.companyCnss === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('company_cnss', ?)").run(
        body.companyCnss.trim().slice(0, 60)
      );
    }
    if (typeof body.printerMode === 'string' && ['pdf_system', 'thermal_bt', 'browser'].includes(body.printerMode)) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('printer_mode', ?)").run(
        body.printerMode
      );
    }
    if (
      typeof body.printerPaper === 'string' &&
      ['a4', 'label_50x30', 'label_40x30', 'roll_58', 'roll_80'].includes(body.printerPaper)
    ) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('printer_paper', ?)").run(
        body.printerPaper
      );
    }
    if (typeof body.printerName === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('printer_name', ?)").run(
        body.printerName.trim().slice(0, 80)
      );
    }
    if (typeof body.printerLinked === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('printer_linked', ?)").run(
        body.printerLinked ? '1' : '0'
      );
    }
    if (Array.isArray(body.savedPrinters)) {
      const sanitized = body.savedPrinters
        .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim())
        .map((p) => ({
          id: String(p.id).slice(0, 64),
          name: String(p.name).trim().slice(0, 80),
          mode: ['pdf_system', 'thermal_bt', 'browser'].includes(String(p.mode)) ? p.mode : 'pdf_system',
          paper: ['a4', 'label_50x30', 'label_40x30', 'roll_58', 'roll_80'].includes(String(p.paper))
            ? p.paper
            : 'a4',
          isBluetooth: Boolean(p.isBluetooth),
        }));
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('saved_printers_json', ?)").run(
        JSON.stringify(sanitized)
      );
    }
    if (typeof body.activePrinterId === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('active_printer_id', ?)").run(
        body.activePrinterId.trim().slice(0, 64)
      );
    }
    if (typeof body.publicAppUrl === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('public_app_url', ?)").run(
        body.publicAppUrl.trim().replace(/\/+$/, '').slice(0, 240)
      );
    }
    if (typeof body.autoBackupEnabled === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('auto_backup_enabled', ?)").run(
        body.autoBackupEnabled ? '1' : '0'
      );
    }
    if (typeof body.autoBackupTime === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('auto_backup_time', ?)").run(
        normalizeBackupTime(body.autoBackupTime)
      );
    }
    if (typeof body.lastAutoBackupAt === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('last_auto_backup_at', ?)").run(
        body.lastAutoBackupAt.trim().slice(0, 64)
      );
    }
    if (typeof body.scannerEnabled === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_enabled', ?)").run(
        body.scannerEnabled ? '1' : '0'
      );
    }
    if (
      typeof body.scannerMode === 'string' &&
      ['hybrid', 'hid_keyboard', 'usb_serial', 'camera_only'].includes(body.scannerMode)
    ) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_mode', ?)").run(
        body.scannerMode
      );
    }
    if (typeof body.scannerDeviceName === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_device_name', ?)").run(
        body.scannerDeviceName.trim().slice(0, 80)
      );
    }
    if (
      typeof body.scannerSuffixKey === 'string' &&
      ['enter', 'tab', 'none'].includes(body.scannerSuffixKey)
    ) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_suffix_key', ?)").run(
        body.scannerSuffixKey
      );
    }
    if (typeof body.scannerAzertyFix === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_azerty_fix', ?)").run(
        body.scannerAzertyFix ? '1' : '0'
      );
    }
    if (typeof body.scannerInterKeyMs === 'number' && Number.isFinite(body.scannerInterKeyMs)) {
      const clamped = Math.min(300, Math.max(20, Math.round(body.scannerInterKeyMs)));
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_inter_key_ms', ?)").run(
        String(clamped)
      );
    }
    if (typeof body.scannerMinLength === 'number' && Number.isFinite(body.scannerMinLength)) {
      const clamped = Math.min(32, Math.max(2, Math.round(body.scannerMinLength)));
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_min_length', ?)").run(
        String(clamped)
      );
    }
    if (typeof body.scannerPrefixStrip === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_prefix_strip', ?)").run(
        body.scannerPrefixStrip.slice(0, 24)
      );
    }
    if (typeof body.scannerSuffixStrip === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_suffix_strip', ?)").run(
        body.scannerSuffixStrip.slice(0, 24)
      );
    }
    if (typeof body.scannerSoundBeep === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_sound_beep', ?)").run(
        body.scannerSoundBeep ? '1' : '0'
      );
    }
    if (typeof body.scannerContinuousScan === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_continuous_scan', ?)").run(
        body.scannerContinuousScan ? '1' : '0'
      );
    }
    if (
      typeof body.scannerSerialBaudRate === 'number' &&
      [4800, 9600, 19200, 38400, 57600, 115200].includes(body.scannerSerialBaudRate)
    ) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('scanner_serial_baud_rate', ?)").run(
        String(body.scannerSerialBaudRate)
      );
    }
    if (typeof body.syncEnabled === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('sync_enabled', ?)").run(
        body.syncEnabled ? '1' : '0'
      );
    }
    if (typeof body.syncServerUrl === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('sync_server_url', ?)").run(
        body.syncServerUrl.trim().replace(/\/+$/, '').slice(0, 240)
      );
    }
    if (typeof body.syncWorkspaceId === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('sync_workspace_id', ?)").run(
        body.syncWorkspaceId.trim().slice(0, 80)
      );
    }
    if (typeof body.syncWorkspaceSecret === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('sync_workspace_secret', ?)").run(
        body.syncWorkspaceSecret.trim().slice(0, 120)
      );
    }
    if (typeof body.syncDeviceName === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('sync_device_name', ?)").run(
        body.syncDeviceName.trim().slice(0, 80)
      );
    }
    if (typeof body.lastSyncAt === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('last_sync_at', ?)").run(
        body.lastSyncAt.trim().slice(0, 64)
      );
    }
    if (typeof body.autoSyncEnabled === 'boolean') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('auto_sync_enabled', ?)").run(
        body.autoSyncEnabled ? '1' : '0'
      );
    }
    if (
      typeof body.tpeProvider === 'string' &&
      [
        'manual_tpe',
        'stripe_terminal',
        'sumup_cloud',
        'square_terminal',
        'concert_serial',
        'concert_local',
      ].includes(body.tpeProvider)
    ) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('tpe_provider', ?)").run(
        body.tpeProvider
      );
    }
    if (typeof body.tpeReaderId === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('tpe_reader_id', ?)").run(
        body.tpeReaderId.trim().slice(0, 120)
      );
    }
    if (typeof body.tpeReaderLabel === 'string') {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('tpe_reader_label', ?)").run(
        body.tpeReaderLabel.trim().slice(0, 120)
      );
    }
    if (typeof body.tpeCurrency === 'string' && body.tpeCurrency.trim()) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('tpe_currency', ?)").run(
        body.tpeCurrency.trim().toUpperCase().slice(0, 8)
      );
    }
    if (typeof body.tpeSerialBaudRate === 'number' && [9600, 115200].includes(body.tpeSerialBaudRate)) {
      db.prepare("INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('tpe_serial_baud_rate', ?)").run(
        String(body.tpeSerialBaudRate)
      );
    }
    res.json(buildSettingsPayload());
  });

  // ===========================================================================
  // TPE (Payment Terminals) API — Auth & RBAC Protected, SSRF-Safe & PCI-Masked
  // ===========================================================================
  app.get('/api/tpe/status', (_req: Request, res: Response) => {
    res.json(getTpeProviderStatus());
  });

  app.get('/api/tpe/readers', async (req: Request, res: Response) => {
    const provider = String(req.query.provider || 'manual_tpe') as ServerTpeProviderKind;
    try {
      const readers = await listTpeReaders(provider);
      res.json({ readers });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch TPE readers',
      });
    }
  });

  app.post('/api/tpe/charge', async (req: Request, res: Response) => {
    const body = req.body as {
      provider?: string;
      amount?: number;
      currency?: string;
      readerId?: string;
    };
    const provider = String(body?.provider || '') as ServerTpeProviderKind;
    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Invalid TPE charge amount' });
      return;
    }
    try {
      const session = await initiateTpeCharge({
        provider,
        amount,
        currency: typeof body.currency === 'string' && body.currency.trim() ? body.currency.trim() : 'EUR',
        readerId: typeof body.readerId === 'string' ? body.readerId.trim() : undefined,
      });
      res.json(session);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to start TPE charge',
      });
    }
  });

  app.get('/api/tpe/charge/:sessionId', async (req: Request, res: Response) => {
    try {
      const session = await pollTpeCharge(String(req.params.sessionId || ''));
      res.json(session);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'TPE session not found',
      });
    }
  });

  app.post('/api/tpe/cancel', async (req: Request, res: Response) => {
    const body = req.body as { sessionId?: string };
    const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
    if (!sessionId) {
      res.status(400).json({ error: 'sessionId is required' });
      return;
    }
    try {
      const session = await cancelTpeCharge(sessionId);
      res.json(session);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'TPE session not found',
      });
    }
  });

  const collectFullBackupPayload = (uiPreferences?: {
    lang?: 'fr' | 'ar' | 'en' | 'es';
    theme?: 'light' | 'dark';
  }): AppFullBackupPayload => {
    const productRows = db
      .prepare('SELECT * FROM products ORDER BY created_at ASC')
      .all() as ProductRow[];
    const products = mapProductsWithPhotos(productRows) as AppFullBackupPayload['products'];
    const productHistory = (
      db
        .prepare('SELECT * FROM product_history ORDER BY created_at ASC')
        .all() as ProductHistoryRow[]
    ).map(mapProductHistoryRow) as AppFullBackupPayload['productHistory'];
    const warehouses = (
      db
        .prepare('SELECT * FROM warehouses ORDER BY is_default DESC, created_at ASC')
        .all() as WarehouseRow[]
    ).map(mapWarehouseRow);
    const suppliers = mapSuppliersWithPurchases(
      db.prepare('SELECT * FROM suppliers ORDER BY created_at ASC').all() as SupplierRow[]
    ) as AppFullBackupPayload['suppliers'];
    const customers = mapCustomersWithPurchases(
      db.prepare('SELECT * FROM customers ORDER BY created_at ASC').all() as CustomerRow[]
    ) as AppFullBackupPayload['customers'];
    const salesInvoices = (
      db.prepare('SELECT * FROM sales_invoices ORDER BY created_at ASC').all() as SalesInvoiceRow[]
    ).map(mapSalesInvoiceRow) as AppFullBackupPayload['salesInvoices'];
    const paymentInstruments = (
      db
        .prepare('SELECT * FROM payment_instruments ORDER BY created_at ASC')
        .all() as PaymentInstrumentRow[]
    ).map(mapPaymentInstrumentRow);
    const inventoryAdjustments = (
      db
        .prepare('SELECT * FROM inventory_adjustments ORDER BY created_at ASC')
        .all() as InventoryAdjustmentRow[]
    ).map(mapAdjustmentRow) as AppFullBackupPayload['inventoryAdjustments'];
    const purchaseOrders = (
      db.prepare('SELECT * FROM purchase_orders ORDER BY created_at ASC').all() as PurchaseOrderRow[]
    ).map(mapPurchaseOrderRow) as NonNullable<AppFullBackupPayload['purchaseOrders']>;
    const entrySlips = (
      db.prepare('SELECT * FROM entry_slips ORDER BY created_at ASC').all() as EntrySlipRow[]
    ).map(mapEntrySlipRow) as NonNullable<AppFullBackupPayload['entrySlips']>;
    const exitSlips = (
      db.prepare('SELECT * FROM exit_slips ORDER BY created_at ASC').all() as ExitSlipRow[]
    ).map(mapExitSlipRow) as NonNullable<AppFullBackupPayload['exitSlips']>;
    const cashVouchers = (
      db.prepare('SELECT * FROM cash_vouchers ORDER BY created_at ASC').all() as CashVoucherRow[]
    ).map(mapCashVoucherRow) as NonNullable<AppFullBackupPayload['cashVouchers']>;
    const creditSlips = (
      db.prepare('SELECT * FROM credit_slips ORDER BY created_at ASC').all() as CreditSlipRow[]
    ).map(mapCreditSlipRow) as NonNullable<AppFullBackupPayload['creditSlips']>;
    const salesQuotes = (
      db.prepare('SELECT * FROM sales_quotes ORDER BY created_at ASC').all() as SalesQuoteRow[]
    ).map(mapSalesQuoteRow) as NonNullable<AppFullBackupPayload['salesQuotes']>;
    const returnSlips = (
      db.prepare('SELECT * FROM return_slips ORDER BY created_at ASC').all() as ReturnSlipRow[]
    ).map(mapReturnSlipRow) as NonNullable<AppFullBackupPayload['returnSlips']>;
    const shippingSlips = (
      db.prepare('SELECT * FROM shipping_slips ORDER BY created_at ASC').all() as ShippingSlipRow[]
    ).map(mapShippingSlipRow) as NonNullable<AppFullBackupPayload['shippingSlips']>;
    const settingsPayload = buildSettingsPayload() as AppFullBackupPayload['settings'];
    const rawShopSettings = db
      .prepare("SELECT key, value FROM shop_settings WHERE key NOT LIKE 'license_%' ORDER BY key ASC")
      .all() as Array<{ key: string; value: string }>;
    const metaConnections = (
      db.prepare('SELECT * FROM meta_connections').all() as MetaConnectionRow[]
    ).map((m) => ({
      id: m.id,
      userId: m.user_id,
      userName: m.user_name || '',
      userPicture: m.user_picture || '',
      userAccessToken: m.user_access_token,
      pagesJson: m.pages_json || '[]',
      selectedPageId: m.selected_page_id || '',
      selectedIgId: m.selected_ig_id || '',
      updatedAt: m.updated_at || '',
    }));

    const branches = (
      db.prepare('SELECT * FROM branches ORDER BY is_default DESC, created_at ASC').all() as BranchRow[]
    ).map(mapBranchRow);
    const users: AppUserBackupRecord[] = (
      db.prepare('SELECT * FROM app_users ORDER BY is_admin DESC, created_at ASC').all() as AppUserRow[]
    ).map((u) => ({
      ...mapAppUserRow(u),
      passwordHash: u.password_hash,
      passwordSalt: u.password_salt,
    }));

    const adminPasswordHash = getShopSetting('admin_password_hash');
    const adminPasswordSalt = getShopSetting('admin_password_salt');
    const adminSecurity: AdminSecurityBackupRecord = {
      adminConfigured: Boolean(adminPasswordHash && adminPasswordSalt),
      adminPasswordHash,
      adminPasswordSalt,
      adminRecoveryQuestion: getShopSetting('admin_recovery_question'),
      adminRecoveryAnswerHash: getShopSetting('admin_recovery_answer_hash'),
      adminRecoveryAnswerSalt: getShopSetting('admin_recovery_answer_salt'),
    };

    const baseData: Omit<AppFullBackupPayload, 'manifest'> = {
      products,
      productHistory,
      warehouses,
      branches,
      users,
      adminSecurity,
      suppliers,
      customers,
      salesInvoices,
      paymentInstruments,
      inventoryAdjustments,
      purchaseOrders,
      entrySlips,
      exitSlips,
      cashVouchers,
      creditSlips,
      salesQuotes,
      returnSlips,
      shippingSlips,
      settings: settingsPayload,
      rawShopSettings,
      metaConnections,
      uiPreferences,
    };

    return {
      manifest: createBackupManifest(baseData),
      ...baseData,
    };
  };

  const restoreFullBackupToSqlite = (
    payload: AppFullBackupPayload,
    options?: { restoreAdminSecurity?: boolean }
  ) => {
    const restoreAdminSecurity = options?.restoreAdminSecurity === true;
    const now = new Date().toISOString();
    const safeStr = (v: unknown, fallback = ''): string => {
      if (typeof v === 'string') return v;
      if (v === null || v === undefined) return fallback;
      if (typeof v === 'object') {
        try {
          return JSON.stringify(v);
        } catch {
          return fallback;
        }
      }
      return String(v);
    };
    const safeNum = (v: unknown, fallback = 0): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    const safeInt = (v: unknown, fallback = 0): number => {
      const n = Math.trunc(Number(v));
      return Number.isFinite(n) ? n : fallback;
    };
    const ensureUnique = (used: Set<string>, candidate: unknown, prefix: string): string => {
      let base = safeStr(candidate).trim();
      if (!base) base = `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
      let next = base;
      let idx = 2;
      while (used.has(next)) {
        next = `${base}-${idx}`;
        idx += 1;
      }
      used.add(next);
      return next;
    };
    const restoreAudit = (
      table: (typeof AUDIT_TABLES)[number],
      rowId: string,
      record: {
        createdByUserId?: unknown;
        createdByUserName?: unknown;
        branchId?: unknown;
        branchName?: unknown;
      }
    ) => {
      const uid = safeStr(record?.createdByUserId);
      const uname = safeStr(record?.createdByUserName);
      const bid = safeStr(record?.branchId);
      const bname = safeStr(record?.branchName);
      if (!uid && !uname && !bid && !bname) return;
      db.prepare(
        `UPDATE ${table}
         SET created_by_user_id = ?, created_by_user_name = ?, branch_id = ?, branch_name = ?
         WHERE id = ?`
      ).run(uid, uname, bid, bname, rowId);
    };

    const tx = db.transaction(() => {
      if (restoreAdminSecurity) {
        db.prepare('DELETE FROM auth_sessions').run();
      }
      db.prepare('DELETE FROM app_users').run();
      db.prepare('DELETE FROM branches').run();
      db.prepare('DELETE FROM shipping_slips').run();
      db.prepare('DELETE FROM return_slips').run();
      db.prepare('DELETE FROM sales_quotes').run();
      db.prepare('DELETE FROM credit_slips').run();
      db.prepare('DELETE FROM cash_vouchers').run();
      db.prepare('DELETE FROM exit_slips').run();
      db.prepare('DELETE FROM entry_slips').run();
      db.prepare('DELETE FROM purchase_orders').run();
      db.prepare('DELETE FROM product_photos').run();
      db.prepare('DELETE FROM product_history').run();
      db.prepare('DELETE FROM customer_purchases').run();
      db.prepare('DELETE FROM customer_gallery').run();
      db.prepare('DELETE FROM customer_credit_transactions').run();
      db.prepare('DELETE FROM supplier_purchases').run();
      db.prepare('DELETE FROM supplier_gallery').run();
      db.prepare('DELETE FROM inventory_adjustments').run();
      db.prepare('DELETE FROM payment_instruments').run();
      db.prepare('DELETE FROM sales_invoices').run();
      db.prepare('DELETE FROM products').run();
      db.prepare('DELETE FROM customers').run();
      db.prepare('DELETE FROM suppliers').run();
      const allShopSettingsBefore = db
        .prepare('SELECT key, value FROM shop_settings')
        .all() as Array<{ key: string; value: string }>;
      const preservedLocalSettings = allShopSettingsBefore.filter((row) =>
        restoreAdminSecurity
          ? row.key.startsWith('license_')
          : isLocalDeviceOnlySettingKey(row.key)
      );
      db.prepare('DELETE FROM warehouses').run();
      db.prepare('DELETE FROM shop_settings').run();
      db.prepare('DELETE FROM meta_connections').run();
      const restorePreservedStmt = db.prepare(
        'INSERT OR REPLACE INTO shop_settings (key, value) VALUES (?, ?)'
      );
      for (const pRow of preservedLocalSettings) {
        restorePreservedStmt.run(pRow.key, pRow.value);
      }

      const usedWhIds = new Set<string>();
      const usedWhCodes = new Set<string>();
      const insertWarehouse = db.prepare(
        `INSERT INTO warehouses (id, code, name, location, address, phone, manager_name, notes, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const w of payload.warehouses || []) {
        if (!w || typeof w !== 'object') continue;
        const wId = ensureUnique(usedWhIds, w.id, 'wh');
        const wCode = ensureUnique(usedWhCodes, w.code || `WH-${wId.slice(0, 6)}`, 'WH');
        insertWarehouse.run(
          wId,
          wCode,
          safeStr(w.name, 'Magasin Principal') || 'Magasin Principal',
          safeStr(w.location),
          safeStr(w.address),
          safeStr(w.phone),
          safeStr(w.managerName),
          safeStr(w.notes),
          w.isDefault ? 1 : 0,
          safeStr(w.createdAt, now) || now,
          safeStr(w.updatedAt, now) || now
        );
      }

      const usedSupIds = new Set<string>();
      const usedSupCodes = new Set<string>();
      const usedSupPurchaseIds = new Set<string>();
      const usedSupGalleryIds = new Set<string>();
      const insertSupplier = db.prepare(
        `INSERT INTO suppliers (id, code, name, phone, address, city, category, notes, facebook_url, instagram_url, website_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertSupplierPurchase = db.prepare(
        `INSERT INTO supplier_purchases (id, supplier_id, product_id, product_code, product_name, category, warehouse_id, warehouse_name, quantity, unit_cost, total_cost, purchase_date, payment_method, payment_breakdown_json, payment_details_json, payment_instruments_json, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertSupplierGallery = db.prepare(
        `INSERT INTO supplier_gallery (id, supplier_id, title, source, source_url, image_data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of payload.suppliers || []) {
        if (!s || typeof s !== 'object') continue;
        const sId = ensureUnique(usedSupIds, s.id, 'sup');
        const sCode = ensureUnique(usedSupCodes, s.code || `FR-${sId.slice(0, 6)}`, 'FR');
        insertSupplier.run(
          sId,
          sCode,
          safeStr(s.name),
          safeStr(s.phone),
          safeStr(s.address),
          safeStr(s.city),
          safeStr(s.category, 'artisan') || 'artisan',
          safeStr(s.notes),
          safeStr(s.facebookUrl),
          safeStr(s.instagramUrl),
          safeStr(s.websiteUrl),
          safeStr(s.createdAt, now) || now,
          safeStr(s.updatedAt, now) || now
        );
        for (const sp of s.purchases || []) {
          if (!sp || typeof sp !== 'object') continue;
          const spMethod = safeStr(sp.paymentMethod, 'cash') || 'cash';
          const spBreakdown = Array.isArray(sp.paymentBreakdown)
            ? parsePaymentBreakdownJson(JSON.stringify(sp.paymentBreakdown))
            : [];
          const spDetails =
            sanitizeServerPaymentDetails(sp.paymentDetails, spMethod) ||
            spBreakdown.find((b) => b.transferDetails)?.transferDetails;
          const spInstruments = sanitizeServerInstrumentInputs(
            (sp as { paymentInstruments?: unknown }).paymentInstruments
          );
          insertSupplierPurchase.run(
            ensureUnique(usedSupPurchaseIds, sp.id, 'sp'),
            sId,
            safeStr(sp.productId),
            safeStr(sp.productCode),
            safeStr(sp.productName),
            safeStr(sp.category),
            safeStr(sp.warehouseId),
            safeStr(sp.warehouseName),
            Math.max(0, safeInt(sp.quantity, 1)),
            safeNum(sp.unitCost, 0),
            safeNum(sp.totalCost, 0),
            safeStr(sp.purchaseDate, now.slice(0, 10)) || now.slice(0, 10),
            spMethod,
            JSON.stringify(spBreakdown),
            spDetails ? JSON.stringify(spDetails) : '',
            JSON.stringify(spInstruments),
            safeStr(sp.notes),
            safeStr(sp.createdAt, now) || now
          );
        }
        for (const sg of s.gallery || []) {
          if (!sg || typeof sg !== 'object') continue;
          insertSupplierGallery.run(
            ensureUnique(usedSupGalleryIds, sg.id, 'sg'),
            sId,
            safeStr(sg.title),
            safeStr(sg.source, 'upload') || 'upload',
            safeStr(sg.sourceUrl),
            safeStr(sg.imageData),
            safeStr(sg.createdAt, now) || now
          );
        }
      }

      const usedCustIds = new Set<string>();
      const usedCustCodes = new Set<string>();
      const usedCustPurchaseIds = new Set<string>();
      const usedCustGalleryIds = new Set<string>();
      const usedCustCreditTxIds = new Set<string>();
      const insertCustomer = db.prepare(
        `INSERT INTO customers (
          id, code, name, phone, address, city, category, notes,
          facebook_url, instagram_url, website_url,
          credit_enabled, credit_limit_mad, credit_alert_threshold_pct, credit_conditions,
          collateral_check_number, collateral_bank_name, collateral_holder_name,
          collateral_amount_mad, collateral_issue_date, collateral_due_date, collateral_notes,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertCustomerPurchase = db.prepare(
        `INSERT INTO customer_purchases (
          id, customer_id, product_id, product_code, product_name,
          quantity, unit_price, total_price, credit_amount, purchase_date,
          payment_method, payment_breakdown_json, payment_instruments_json, card_details_json, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertCustomerGallery = db.prepare(
        `INSERT INTO customer_gallery (id, customer_id, title, source, source_url, image_data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      const insertCustomerCreditTx = db.prepare(
        `INSERT INTO customer_credit_transactions (id, customer_id, tx_type, amount, tx_date, payment_method, payment_instruments_json, reference, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const c of payload.customers || []) {
        if (!c || typeof c !== 'object') continue;
        const cId = ensureUnique(usedCustIds, c.id, 'cust');
        const cCode = ensureUnique(usedCustCodes, c.code || `CL-${cId.slice(0, 6)}`, 'CL');
        insertCustomer.run(
          cId,
          cCode,
          safeStr(c.name),
          safeStr(c.phone),
          safeStr(c.address),
          safeStr(c.city),
          safeStr(c.category, 'regular') || 'regular',
          safeStr(c.notes),
          safeStr(c.facebookUrl),
          safeStr(c.instagramUrl),
          safeStr(c.websiteUrl),
          c.creditEnabled ? 1 : 0,
          safeNum(c.creditLimitMad, 0),
          safeNum(c.creditAlertThresholdPct, 80),
          safeStr(c.creditConditions),
          safeStr(c.collateralCheckNumber),
          safeStr(c.collateralBankName),
          safeStr(c.collateralHolderName),
          safeNum(c.collateralAmountMad, 0),
          safeStr(c.collateralIssueDate),
          safeStr(c.collateralDueDate),
          safeStr(c.collateralNotes),
          safeStr(c.createdAt, now) || now,
          safeStr(c.updatedAt, now) || now
        );
        for (const cp of c.purchases || []) {
          if (!cp || typeof cp !== 'object') continue;
          const sanitizedPurchaseCard = sanitizeCardDetailsServer((cp as { cardDetails?: unknown }).cardDetails);
          const cpBreakdown = Array.isArray((cp as { paymentBreakdown?: unknown }).paymentBreakdown)
            ? parsePaymentBreakdownJson(JSON.stringify((cp as { paymentBreakdown?: unknown }).paymentBreakdown))
            : [];
          const cpInstruments = sanitizeServerInstrumentInputs(
            (cp as { paymentInstruments?: unknown }).paymentInstruments
          );
          insertCustomerPurchase.run(
            ensureUnique(usedCustPurchaseIds, cp.id, 'cp'),
            cId,
            safeStr(cp.productId),
            safeStr(cp.productCode),
            safeStr(cp.productName),
            Math.max(0, safeInt(cp.quantity, 1)),
            safeNum(cp.unitPrice, 0),
            safeNum(cp.totalPrice, 0),
            safeNum(cp.creditAmount, 0),
            safeStr(cp.purchaseDate, now.slice(0, 10)) || now.slice(0, 10),
            safeStr(cp.paymentMethod, 'cash') || 'cash',
            JSON.stringify(cpBreakdown),
            JSON.stringify(cpInstruments),
            JSON.stringify(sanitizedPurchaseCard || {}),
            safeStr(cp.notes),
            safeStr(cp.createdAt, now) || now
          );
        }
        for (const cg of c.gallery || []) {
          if (!cg || typeof cg !== 'object') continue;
          insertCustomerGallery.run(
            ensureUnique(usedCustGalleryIds, cg.id, 'cg'),
            cId,
            safeStr(cg.title),
            safeStr(cg.source, 'upload') || 'upload',
            safeStr(cg.sourceUrl),
            safeStr(cg.imageData),
            safeStr(cg.createdAt, now) || now
          );
        }
        for (const txRow of c.creditTransactions || []) {
          if (!txRow || typeof txRow !== 'object') continue;
          const ctxInstruments = sanitizeServerInstrumentInputs(
            (txRow as { paymentInstruments?: unknown }).paymentInstruments
          );
          insertCustomerCreditTx.run(
            ensureUnique(usedCustCreditTxIds, txRow.id, 'ctx'),
            cId,
            txRow.txType === 'repayment' ? 'repayment' : 'loan',
            safeNum(txRow.amount, 0),
            safeStr(txRow.txDate, now.slice(0, 10)) || now.slice(0, 10),
            safeStr(txRow.paymentMethod, 'cash') || 'cash',
            JSON.stringify(ctxInstruments),
            safeStr(txRow.reference),
            safeStr(txRow.notes),
            safeStr(txRow.createdAt, now) || now
          );
        }
      }

      const usedProdIds = new Set<string>();
      const usedProdCodes = new Set<string>();
      const usedPhotoIds = new Set<string>();
      const usedPhotoCodes = new Set<string>();
      const insertProduct = db.prepare(
        `INSERT INTO products (
          id, code, qr_token, name, name_fr, name_ar,
          description, description_fr, description_ar,
          category, category_fr, category_ar,
          color, color_fr, color_ar,
          warehouse_id, warehouse_name, supplier_id, supplier,
          length_cm, width_cm, height_cm, thickness_cm, pieces_count,
          quantity, reference_price, expenses, selling_price,
          added_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertProductPhoto = db.prepare(
        `INSERT INTO product_photos (id, product_id, photo_code, image_data, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const productIdMap = new Map<string, string>();
      for (const p of payload.products || []) {
        if (!p || typeof p !== 'object') continue;
        const origId = safeStr(p.id).trim();
        const pId = ensureUnique(usedProdIds, origId, 'prod');
        if (origId) productIdMap.set(origId, pId);
        productIdMap.set(pId, pId);
        const pCode = ensureUnique(usedProdCodes, p.code, 'P');
        insertProduct.run(
          pId,
          pCode,
          safeStr(p.qrToken) || `GA-QR-${pCode}`,
          safeStr(p.name),
          safeStr(p.nameFr),
          safeStr(p.nameAr),
          safeStr(p.description),
          safeStr(p.descriptionFr),
          safeStr(p.descriptionAr),
          safeStr(p.category),
          safeStr(p.categoryFr),
          safeStr(p.categoryAr),
          safeStr(p.color),
          safeStr(p.colorFr),
          safeStr(p.colorAr),
          safeStr(p.warehouseId),
          safeStr(p.warehouseName),
          safeStr(p.supplierId),
          safeStr(p.supplier),
          safeNum(p.lengthCm, 0),
          safeNum(p.widthCm, 0),
          safeNum(p.heightCm, 0),
          safeNum(p.thicknessCm, 0),
          Math.max(1, safeInt(p.piecesCount, 1)),
          Math.max(0, safeInt(p.quantity, 0)),
          safeNum(p.referencePrice, 0),
          safeNum(p.expenses, 0),
          safeNum(p.sellingPrice, 0),
          safeStr(p.addedDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(p.createdAt, now) || now,
          safeStr(p.updatedAt, now) || now
        );
        const photos = Array.isArray(p.photos) ? p.photos : [];
        for (let idx = 0; idx < photos.length; idx += 1) {
          const ph = photos[idx];
          if (!ph || typeof ph !== 'object') continue;
          const phId = ensureUnique(usedPhotoIds, ph.id, 'ph');
          const phCode = ensureUnique(usedPhotoCodes, ph.photoCode || buildPhotoCode(pCode, idx), buildPhotoCode(pCode, idx));
          insertProductPhoto.run(
            phId,
            pId,
            phCode,
            safeStr(ph.imageData),
            Number.isFinite(Number(ph.sortOrder)) ? safeInt(ph.sortOrder, idx) : idx,
            safeStr(ph.createdAt, now) || now
          );
        }
      }

      const usedHistoryIds = new Set<string>();
      const insertHistory = db.prepare(
        `INSERT INTO product_history (id, product_id, event_type, summary, details, quantity_delta, quantity_after, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const h of payload.productHistory || []) {
        if (!h || typeof h !== 'object') continue;
        const mappedProdId = productIdMap.get(safeStr(h.productId).trim());
        if (!mappedProdId) continue;
        insertHistory.run(
          ensureUnique(usedHistoryIds, h.id, 'hist'),
          mappedProdId,
          safeStr(h.eventType, 'updated') || 'updated',
          safeStr(h.summary),
          safeStr(h.details),
          safeInt(h.quantityDelta, 0),
          safeInt(h.quantityAfter, 0),
          safeStr(h.createdAt, now) || now
        );
      }

      const usedInvIds = new Set<string>();
      const usedInvNums = new Set<string>();
      const insertInvoice = db.prepare(
        `INSERT INTO sales_invoices (
          id, invoice_number, document_type, bl_number,
          product_id, product_code, product_name, category,
          warehouse_id, warehouse_name, items_json,
          customer_id, customer_name, customer_address, customer_phone,
          quantity, unit_price, total_price, purchase_price,
          payment_method, payment_breakdown_json, payment_details_json, payment_details_list_json,
          card_details_json, converted_credit_slip_ids_json, sale_date, notes, print_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const inv of payload.salesInvoices || []) {
        if (!inv || typeof inv !== 'object') continue;
        const sanitizedInvCard = sanitizeCardDetailsServer((inv as { cardDetails?: unknown }).cardDetails);
        const sanitizedBreakdown = Array.isArray(inv.paymentBreakdown)
          ? inv.paymentBreakdown.map((b) =>
              b && typeof b === 'object' && (b as { method?: string }).method === 'card'
                ? {
                    ...(b as unknown as Record<string, unknown>),
                    cardDetails: sanitizeCardDetailsServer((b as { cardDetails?: unknown }).cardDetails),
                  }
                : b
            )
          : [];
        insertInvoice.run(
          ensureUnique(usedInvIds, inv.id, 'inv'),
          ensureUnique(usedInvNums, inv.invoiceNumber, 'FAC'),
          inv.documentType === 'bl' ? 'bl' : 'facture',
          safeStr(inv.blNumber),
          safeStr(inv.productId),
          safeStr(inv.productCode),
          safeStr(inv.productName),
          safeStr(inv.category),
          safeStr(inv.warehouseId),
          safeStr(inv.warehouseName),
          JSON.stringify(Array.isArray(inv.items) ? inv.items : []),
          safeStr(inv.customerId),
          safeStr(inv.customerName),
          safeStr(inv.customerAddress),
          safeStr(inv.customerPhone),
          Math.max(1, safeInt(inv.quantity, 1)),
          safeNum(inv.unitPrice, 0),
          safeNum(inv.totalPrice, 0),
          safeNum(inv.purchasePrice, 0),
          safeStr(inv.paymentMethod, 'cash') || 'cash',
          JSON.stringify(sanitizedBreakdown),
          JSON.stringify(inv.paymentDetails && typeof inv.paymentDetails === 'object' ? inv.paymentDetails : {}),
          JSON.stringify(Array.isArray(inv.paymentDetailsList) ? inv.paymentDetailsList : []),
          JSON.stringify(sanitizedInvCard || {}),
          JSON.stringify(Array.isArray(inv.convertedCreditSlipIds) ? inv.convertedCreditSlipIds : []),
          safeStr(inv.saleDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(inv.notes),
          Math.max(0, safeInt(inv.printCount, 0)),
          safeStr(inv.createdAt, now) || now
        );
      }

      const usedInstIds = new Set<string>();
      const insertInstrument = db.prepare(
        `INSERT INTO payment_instruments (
          id, instrument_type, direction, party_role, source_type, source_id,
          invoice_id, invoice_number, bl_number,
          customer_id, customer_name, customer_phone,
          supplier_id, supplier_name, supplier_phone,
          holder_name, bank_name, instrument_number, amount,
          receipt_date, due_date, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const inst of payload.paymentInstruments || []) {
        if (!inst || typeof inst !== 'object') continue;
        const rawRec = inst as unknown as Record<string, unknown>;
        const instDir = inferInstrumentDirection({
          direction: safeStr(rawRec.direction),
          partyRole: safeStr(rawRec.partyRole),
          sourceType: safeStr(rawRec.sourceType),
          supplierId: safeStr(rawRec.supplierId),
          supplierName: safeStr(rawRec.supplierName),
          notes: safeStr(inst.notes),
        });
        const instRole = inferInstrumentPartyRole(instDir, safeStr(rawRec.partyRole));
        insertInstrument.run(
          ensureUnique(usedInstIds, inst.id, 'inst'),
          safeStr(inst.instrumentType, 'check') || 'check',
          instDir,
          instRole,
          safeStr(rawRec.sourceType, 'manual') || 'manual',
          safeStr(rawRec.sourceId),
          safeStr(inst.invoiceId),
          safeStr(inst.invoiceNumber),
          safeStr(inst.blNumber),
          safeStr(inst.customerId),
          safeStr(inst.customerName),
          safeStr(inst.customerPhone),
          safeStr(rawRec.supplierId),
          safeStr(rawRec.supplierName),
          safeStr(rawRec.supplierPhone),
          safeStr(inst.holderName),
          safeStr(inst.bankName),
          safeStr(inst.instrumentNumber),
          safeNum(inst.amount, 0),
          safeStr(inst.receiptDate),
          safeStr(inst.dueDate),
          safeStr(inst.status, 'pending') || 'pending',
          safeStr(inst.notes),
          safeStr(inst.createdAt, now) || now,
          safeStr(inst.updatedAt, now) || now
        );
      }

      const usedAdjIds = new Set<string>();
      const usedAdjRefs = new Set<string>();
      const insertAdjustment = db.prepare(
        `INSERT INTO inventory_adjustments (
          id, reference_number, adjustment_type,
          warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name,
          product_id, product_code, product_name, category, color,
          supplier_id, supplier_name,
          quantity_before, quantity_delta, quantity_after, unit_cost, total_value,
          reason, notes, adjustment_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const adj of payload.inventoryAdjustments || []) {
        if (!adj || typeof adj !== 'object') continue;
        insertAdjustment.run(
          ensureUnique(usedAdjIds, adj.id, 'adj'),
          ensureUnique(usedAdjRefs, adj.referenceNumber, 'ADJ'),
          safeStr(adj.adjustmentType, 'deduction') || 'deduction',
          safeStr(adj.warehouseId),
          safeStr(adj.warehouseName),
          safeStr(adj.targetWarehouseId),
          safeStr(adj.targetWarehouseName),
          safeStr(adj.productId),
          safeStr(adj.productCode),
          safeStr(adj.productName),
          safeStr(adj.category),
          safeStr(adj.color),
          safeStr(adj.supplierId),
          safeStr(adj.supplierName),
          safeInt(adj.quantityBefore, 0),
          safeInt(adj.quantityDelta, 0),
          safeInt(adj.quantityAfter, 0),
          safeNum(adj.unitCost, 0),
          safeNum(adj.totalValue, 0),
          safeStr(adj.reason),
          safeStr(adj.notes),
          safeStr(adj.adjustmentDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(adj.createdAt, now) || now
        );
      }

      const usedPoIds = new Set<string>();
      const usedPoNums = new Set<string>();
      const insertPo = db.prepare(
        `INSERT INTO purchase_orders (
          id, bc_number, order_date, supplier_id, supplier_name, devis_number, shipped_to,
          payment_method, items_json, total_ht, tva_rate, tva_amount, tax_extra,
          shipping_handling, other_amount, total_ttc, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const po of payload.purchaseOrders || []) {
        if (!po || typeof po !== 'object') continue;
        insertPo.run(
          ensureUnique(usedPoIds, po.id, 'po'),
          ensureUnique(usedPoNums, po.bcNumber, 'BC'),
          safeStr(po.orderDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(po.supplierId),
          safeStr(po.supplierName),
          safeStr(po.devisNumber),
          safeStr(po.shippedTo),
          safeStr(po.paymentMethod, 'cash') || 'cash',
          JSON.stringify(Array.isArray(po.items) ? po.items : []),
          safeNum(po.totalHt, 0),
          safeNum(po.tvaRate, 20),
          safeNum(po.tvaAmount, 0),
          safeNum(po.taxExtra, 0),
          safeNum(po.shippingHandling, 0),
          safeNum(po.otherAmount, 0),
          safeNum(po.totalTtc, 0),
          safeStr(po.notes),
          safeStr(po.createdAt, now) || now,
          safeStr(po.updatedAt, now) || now
        );
      }

      const usedBeIds = new Set<string>();
      const usedBeNums = new Set<string>();
      const insertBe = db.prepare(
        `INSERT INTO entry_slips (
          id, be_number, entry_date, supplier_id, supplier_name, devis_number, bc_number,
          warehouse_id, warehouse_name, product_id, product_code, product_name,
          quantity, unit_cost, total_cost, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const be of payload.entrySlips || []) {
        if (!be || typeof be !== 'object') continue;
        insertBe.run(
          ensureUnique(usedBeIds, be.id, 'be'),
          ensureUnique(usedBeNums, be.beNumber, 'BE'),
          safeStr(be.entryDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(be.supplierId),
          safeStr(be.supplierName),
          safeStr(be.devisNumber),
          safeStr(be.bcNumber),
          safeStr(be.warehouseId),
          safeStr(be.warehouseName),
          safeStr(be.productId),
          safeStr(be.productCode),
          safeStr(be.productName),
          Math.max(1, safeInt(be.quantity, 1)),
          safeNum(be.unitCost, 0),
          safeNum(be.totalCost, 0),
          safeStr(be.notes),
          safeStr(be.createdAt, now) || now
        );
      }

      const usedBsIds = new Set<string>();
      const usedBsNums = new Set<string>();
      const insertBs = db.prepare(
        `INSERT INTO exit_slips (
          id, bs_number, exit_date, bc_number, source_warehouse_id, source_warehouse_name,
          target_warehouse_id, target_warehouse_name, client_label, items_json, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const bs of payload.exitSlips || []) {
        if (!bs || typeof bs !== 'object') continue;
        insertBs.run(
          ensureUnique(usedBsIds, bs.id, 'bs'),
          ensureUnique(usedBsNums, bs.bsNumber, 'BS'),
          safeStr(bs.exitDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(bs.bcNumber),
          safeStr(bs.sourceWarehouseId),
          safeStr(bs.sourceWarehouseName),
          safeStr(bs.targetWarehouseId),
          safeStr(bs.targetWarehouseName),
          safeStr(bs.clientLabel),
          JSON.stringify(Array.isArray(bs.items) ? bs.items : []),
          safeStr(bs.notes),
          safeStr(bs.createdAt, now) || now
        );
      }

      const usedBcssIds = new Set<string>();
      const usedBcssNums = new Set<string>();
      const insertBcss = db.prepare(
        `INSERT INTO cash_vouchers (
          id, bcss_number, voucher_date, direction, category, items_json, total_amount, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const cv of payload.cashVouchers || []) {
        if (!cv || typeof cv !== 'object') continue;
        insertBcss.run(
          ensureUnique(usedBcssIds, cv.id, 'bcss'),
          ensureUnique(usedBcssNums, cv.bcssNumber, 'BCSS'),
          safeStr(cv.voucherDate, now.slice(0, 10)) || now.slice(0, 10),
          cv.direction === 'in' ? 'in' : 'out',
          safeStr(cv.category, 'other') || 'other',
          JSON.stringify(Array.isArray(cv.items) ? cv.items : []),
          safeNum(cv.totalAmount, 0),
          safeStr(cv.notes),
          safeStr(cv.createdAt, now) || now
        );
      }

      const usedBcrtIds = new Set<string>();
      const usedBcrtNums = new Set<string>();
      const insertBcrt = db.prepare(
        `INSERT INTO credit_slips (
          id, bcrt_number, slip_date, client_order_number, customer_id, customer_name,
          customer_address, customer_phone, items_json, total_amount, returned_amount,
          converted_invoice_id, converted_invoice_number, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const cs of payload.creditSlips || []) {
        if (!cs || typeof cs !== 'object') continue;
        insertBcrt.run(
          ensureUnique(usedBcrtIds, cs.id, 'bcrt'),
          ensureUnique(usedBcrtNums, cs.bcrtNumber, 'BCRT'),
          safeStr(cs.slipDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(cs.clientOrderNumber),
          safeStr(cs.customerId),
          safeStr(cs.customerName),
          safeStr(cs.customerAddress),
          safeStr(cs.customerPhone),
          JSON.stringify(Array.isArray(cs.items) ? cs.items : []),
          safeNum(cs.totalAmount, 0),
          safeNum(cs.returnedAmount, 0),
          safeStr(cs.convertedInvoiceId),
          safeStr(cs.convertedInvoiceNumber),
          safeStr(cs.notes),
          safeStr(cs.createdAt, now) || now
        );
      }

      const usedQuoteIds = new Set<string>();
      const usedQuoteNums = new Set<string>();
      const insertQuote = db.prepare(
        `INSERT INTO sales_quotes (
          id, quote_number, quote_date, customer_id, customer_name, customer_address,
          customer_phone, items_json, total_price, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const q of payload.salesQuotes || []) {
        if (!q || typeof q !== 'object') continue;
        insertQuote.run(
          ensureUnique(usedQuoteIds, q.id, 'quote'),
          ensureUnique(usedQuoteNums, q.quoteNumber, 'D'),
          safeStr(q.quoteDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(q.customerId),
          safeStr(q.customerName),
          safeStr(q.customerAddress),
          safeStr(q.customerPhone),
          JSON.stringify(Array.isArray(q.items) ? q.items : []),
          safeNum(q.totalPrice, 0),
          safeStr(q.notes),
          safeStr(q.createdAt, now) || now
        );
      }

      const usedRetIds = new Set<string>();
      const usedRetNums = new Set<string>();
      const insertReturn = db.prepare(
        `INSERT INTO return_slips (
          id, return_number, return_type, return_date, source_document_id, source_document_number,
          customer_id, customer_name, customer_address, customer_phone, items_json, total_amount, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const ret of payload.returnSlips || []) {
        if (!ret || typeof ret !== 'object') continue;
        insertReturn.run(
          ensureUnique(usedRetIds, ret.id, 'ret'),
          ensureUnique(usedRetNums, ret.returnNumber, 'BR'),
          safeStr(ret.returnType, 'retour') || 'retour',
          safeStr(ret.returnDate, now.slice(0, 10)) || now.slice(0, 10),
          safeStr(ret.sourceDocumentId),
          safeStr(ret.sourceDocumentNumber),
          safeStr(ret.customerId),
          safeStr(ret.customerName),
          safeStr(ret.customerAddress),
          safeStr(ret.customerPhone),
          JSON.stringify(Array.isArray(ret.items) ? ret.items : []),
          safeNum(ret.totalAmount, 0),
          safeStr(ret.notes),
          safeStr(ret.createdAt, now) || now
        );
      }

      const usedShipIds = new Set<string>();
      const usedShipNums = new Set<string>();
      const insertShip = db.prepare(
        `INSERT INTO shipping_slips (
          id, shipping_number, shipping_method, carrier_details,
          recipient_name, recipient_address, recipient_phone, tracking_number,
          product_id, product_code, product_name, invoice_id, bl_number,
          include_qr_code, qr_target_url, ship_date, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const sh of payload.shippingSlips || []) {
        if (!sh || typeof sh !== 'object') continue;
        insertShip.run(
          ensureUnique(usedShipIds, sh.id, 'ship'),
          ensureUnique(usedShipNums, sh.shippingNumber, 'EXP'),
          normalizeShippingMethod(sh.shippingMethod),
          safeStr(sh.carrierDetails),
          safeStr(sh.recipientName),
          safeStr(sh.recipientAddress),
          safeStr(sh.recipientPhone),
          safeStr(sh.trackingNumber),
          safeStr(sh.productId),
          safeStr(sh.productCode),
          safeStr(sh.productName),
          safeStr(sh.invoiceId),
          safeStr(sh.blNumber),
          sh.includeQrCode === false ? 0 : 1,
          safeStr(sh.qrTargetUrl),
          safeStr(sh.shipDate, now.slice(0, 10)) || now.slice(0, 10),
          normalizeShippingStatus(sh.status),
          safeStr(sh.notes),
          safeStr(sh.createdAt, now) || now,
          safeStr(sh.updatedAt, now) || now
        );
      }

      const insertSetting = db.prepare(
        'INSERT OR REPLACE INTO shop_settings (key, value) VALUES (?, ?)'
      );
      for (const entry of payload.rawShopSettings || []) {
        if (!entry || typeof entry !== 'object') continue;
        const k = safeStr(entry.key).trim();
        if (!k || k.startsWith('license_')) continue;
        if (!restoreAdminSecurity && isLocalDeviceOnlySettingKey(k)) continue;
        insertSetting.run(k, safeStr(entry.value));
      }
      const s = payload.settings;
      if (s && typeof s === 'object') {
        insertSetting.run('custom_logo', safeStr(s.customLogo));
        insertSetting.run('store_name', safeStr(s.storeName));
        insertSetting.run('currency', safeStr(s.currency, 'MAD') || 'MAD');
        insertSetting.run('facebook_handle', safeStr(s.facebookHandle));
        insertSetting.run('instagram_handle', safeStr(s.instagramHandle));
        insertSetting.run('whatsapp_phone', safeStr(s.whatsappPhone));
        insertSetting.run('company_address', safeStr(s.companyAddress));
        insertSetting.run('company_mobile', safeStr(s.companyMobile));
        insertSetting.run('company_phone', safeStr(s.companyPhone));
        insertSetting.run('company_website', safeStr(s.companyWebsite));
        insertSetting.run('company_rc', safeStr(s.companyRc));
        insertSetting.run('company_ice', safeStr(s.companyIce));
        insertSetting.run('company_if', safeStr(s.companyIf));
        insertSetting.run('company_cnss', safeStr(s.companyCnss));
        if (restoreAdminSecurity) {
          insertSetting.run('printer_mode', safeStr(s.printerMode, 'pdf_system') || 'pdf_system');
          insertSetting.run('printer_paper', safeStr(s.printerPaper, 'a4') || 'a4');
          insertSetting.run('printer_name', safeStr(s.printerName));
          insertSetting.run('printer_linked', s.printerLinked ? '1' : '0');
          insertSetting.run('saved_printers_json', JSON.stringify(Array.isArray(s.savedPrinters) ? s.savedPrinters : []));
          insertSetting.run('active_printer_id', safeStr(s.activePrinterId));
        }
        insertSetting.run('public_app_url', safeStr(s.publicAppUrl));
        insertSetting.run('auto_backup_enabled', s.autoBackupEnabled !== false ? '1' : '0');
        insertSetting.run('auto_backup_time', normalizeBackupTime(safeStr(s.autoBackupTime)));
        insertSetting.run('last_auto_backup_at', safeStr(s.lastAutoBackupAt));
        insertSetting.run('scanner_enabled', s.scannerEnabled !== false ? '1' : '0');
        insertSetting.run(
          'scanner_mode',
          ['hybrid', 'hid_keyboard', 'usb_serial', 'camera_only'].includes(safeStr(s.scannerMode))
            ? safeStr(s.scannerMode)
            : 'hybrid'
        );
        insertSetting.run('scanner_device_name', safeStr(s.scannerDeviceName));
        insertSetting.run(
          'scanner_suffix_key',
          ['enter', 'tab', 'none'].includes(safeStr(s.scannerSuffixKey))
            ? safeStr(s.scannerSuffixKey)
            : 'enter'
        );
        insertSetting.run('scanner_azerty_fix', s.scannerAzertyFix ? '1' : '0');
        insertSetting.run(
          'scanner_inter_key_ms',
          String(Math.min(300, Math.max(20, Math.round(Number(s.scannerInterKeyMs) || 80))))
        );
        insertSetting.run(
          'scanner_min_length',
          String(Math.min(32, Math.max(2, Math.round(Number(s.scannerMinLength) || 3))))
        );
        insertSetting.run('scanner_prefix_strip', safeStr(s.scannerPrefixStrip).slice(0, 24));
        insertSetting.run('scanner_suffix_strip', safeStr(s.scannerSuffixStrip).slice(0, 24));
        insertSetting.run('scanner_sound_beep', s.scannerSoundBeep !== false ? '1' : '0');
        insertSetting.run('scanner_continuous_scan', s.scannerContinuousScan !== false ? '1' : '0');
        insertSetting.run(
          'scanner_serial_baud_rate',
          String(
            [4800, 9600, 19200, 38400, 57600, 115200].includes(Number(s.scannerSerialBaudRate))
              ? Number(s.scannerSerialBaudRate)
              : 9600
          )
        );
        if (restoreAdminSecurity) {
          insertSetting.run('sync_enabled', s.syncEnabled ? '1' : '0');
          insertSetting.run('sync_server_url', safeStr(s.syncServerUrl));
          insertSetting.run('sync_workspace_id', safeStr(s.syncWorkspaceId));
          insertSetting.run('sync_workspace_secret', safeStr(s.syncWorkspaceSecret));
          insertSetting.run('sync_device_name', safeStr(s.syncDeviceName));
          insertSetting.run('last_sync_at', safeStr(s.lastSyncAt));
          insertSetting.run('auto_sync_enabled', s.autoSyncEnabled ? '1' : '0');
        }
      }
      if (restoreAdminSecurity && payload.adminSecurity && typeof payload.adminSecurity === 'object') {
        const sec = payload.adminSecurity;
        if (sec.adminPasswordHash && sec.adminPasswordSalt) {
          insertSetting.run('admin_password_hash', safeStr(sec.adminPasswordHash));
          insertSetting.run('admin_password_salt', safeStr(sec.adminPasswordSalt));
          insertSetting.run('admin_recovery_question', safeStr(sec.adminRecoveryQuestion));
          insertSetting.run('admin_recovery_answer_hash', safeStr(sec.adminRecoveryAnswerHash));
          insertSetting.run('admin_recovery_answer_salt', safeStr(sec.adminRecoveryAnswerSalt));
        }
      }
      for (const pRow of preservedLocalSettings) {
        insertSetting.run(pRow.key, pRow.value);
      }
      insertSetting.run('seeded', '1');

      const insertMeta = db.prepare(
        `INSERT OR REPLACE INTO meta_connections (id, user_id, user_name, user_picture, user_access_token, pages_json, selected_page_id, selected_ig_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const m of payload.metaConnections || []) {
        if (!m || typeof m !== 'object') continue;
        insertMeta.run(
          safeStr(m.id, 'primary') || 'primary',
          safeStr(m.userId),
          safeStr(m.userName),
          safeStr(m.userPicture),
          safeStr(m.userAccessToken),
          safeStr(m.pagesJson, '[]') || '[]',
          safeStr(m.selectedPageId),
          safeStr(m.selectedIgId),
          safeStr(m.updatedAt, now) || now
        );
      }

      const usedBranchIds = new Set<string>();
      const usedBranchCodes = new Set<string>();
      const insertBranch = db.prepare(
        `INSERT INTO branches (
          id, code, name, address, phone, manager_name, warehouse_id, warehouse_name,
          notes, is_active, is_default, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const b of payload.branches || []) {
        if (!b || typeof b !== 'object') continue;
        const bId = ensureUnique(usedBranchIds, b.id, 'suc');
        const bCode = ensureUnique(usedBranchCodes, b.code || `SUC-${bId.slice(0, 6)}`, 'SUC');
        insertBranch.run(
          bId,
          bCode,
          safeStr(b.name, 'Succursale Principale') || 'Succursale Principale',
          safeStr(b.address),
          safeStr(b.phone),
          safeStr(b.managerName),
          safeStr(b.warehouseId),
          safeStr(b.warehouseName),
          safeStr(b.notes),
          b.isActive === false ? 0 : 1,
          b.isDefault ? 1 : 0,
          safeStr(b.createdAt, now) || now,
          safeStr(b.updatedAt, now) || now
        );
      }

      const usedUserIds = new Set<string>();
      const usedUsernames = new Set<string>();
      const insertUser = db.prepare(
        `INSERT INTO app_users (
          id, username, full_name, gender, password_hash, password_salt,
          is_admin, is_active, default_branch_id, permissions_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const u of payload.users || []) {
        if (!u || typeof u !== 'object') continue;
        const uId = ensureUnique(usedUserIds, u.id, 'usr');
        const uName = ensureUnique(usedUsernames, u.username || u.fullName || uId, 'user');
        const isAdmin = Boolean(u.isAdmin);
        const perms = normalizeUserPermissions(u.permissions, isAdmin);
        insertUser.run(
          uId,
          uName,
          safeStr(u.fullName, uName) || uName,
          u.gender === 'female' ? 'female' : 'male',
          safeStr(u.passwordHash),
          safeStr(u.passwordSalt),
          isAdmin ? 1 : 0,
          u.isActive === false ? 0 : 1,
          safeStr(u.defaultBranchId),
          JSON.stringify(perms),
          safeStr(u.createdAt, now) || now,
          safeStr(u.updatedAt, now) || now
        );
      }

      for (const p of payload.products || []) {
        if (p?.id) {
          const mappedId = productIdMap.get(safeStr(p.id).trim()) || safeStr(p.id).trim();
          restoreAudit('products', mappedId, p);
        }
      }
      for (const h of payload.productHistory || []) {
        if (h?.id) restoreAudit('product_history', safeStr(h.id).trim(), h);
      }
      for (const inv of payload.salesInvoices || []) {
        if (inv?.id) restoreAudit('sales_invoices', safeStr(inv.id).trim(), inv);
      }
      for (const inst of payload.paymentInstruments || []) {
        if (inst?.id) restoreAudit('payment_instruments', safeStr(inst.id).trim(), inst);
      }
      for (const adj of payload.inventoryAdjustments || []) {
        if (adj?.id) restoreAudit('inventory_adjustments', safeStr(adj.id).trim(), adj);
      }
      for (const po of payload.purchaseOrders || []) {
        if (po?.id) restoreAudit('purchase_orders', safeStr(po.id).trim(), po);
      }
      for (const be of payload.entrySlips || []) {
        if (be?.id) restoreAudit('entry_slips', safeStr(be.id).trim(), be);
      }
      for (const bs of payload.exitSlips || []) {
        if (bs?.id) restoreAudit('exit_slips', safeStr(bs.id).trim(), bs);
      }
      for (const cv of payload.cashVouchers || []) {
        if (cv?.id) restoreAudit('cash_vouchers', safeStr(cv.id).trim(), cv);
      }
      for (const cs of payload.creditSlips || []) {
        if (cs?.id) restoreAudit('credit_slips', safeStr(cs.id).trim(), cs);
      }
      for (const sq of payload.salesQuotes || []) {
        if (sq?.id) restoreAudit('sales_quotes', safeStr(sq.id).trim(), sq);
      }
      for (const rs of payload.returnSlips || []) {
        if (rs?.id) restoreAudit('return_slips', safeStr(rs.id).trim(), rs);
      }
      for (const sh of payload.shippingSlips || []) {
        if (sh?.id) restoreAudit('shipping_slips', safeStr(sh.id).trim(), sh);
      }
    });
    tx();
    ensureDefaultWarehouse();
    ensureDefaultBranch();
  };

  const mergeBackupPayloads = (
    local: AppFullBackupPayload,
    remote: AppFullBackupPayload
  ): AppFullBackupPayload => {
    const res = mergeAppPayloadsBidirectional(local, remote, [], []);
    return res.mergedPayload;
  };

  const RESTORE_TMP_DIR = path.join(DATA_DIR, 'restore-tmp');
  fs.mkdirSync(RESTORE_TMP_DIR, { recursive: true });
  const sanitizeUploadId = (raw: unknown): string => {
    const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
    return cleaned.length >= 8 && cleaned.length <= 80 ? cleaned : '';
  };

  app.get('/api/backup/export-zip', async (req: Request, res: Response) => {
    try {
      const langParam =
        req.query.lang === 'ar'
          ? 'ar'
          : req.query.lang === 'en'
          ? 'en'
          : req.query.lang === 'es'
          ? 'es'
          : req.query.lang === 'fr'
          ? 'fr'
          : undefined;
      const themeParam =
        req.query.theme === 'dark' ? 'dark' : req.query.theme === 'light' ? 'light' : undefined;
      const isAuto = req.query.auto === '1';

      if (isAuto) {
        db.prepare(
          "INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('last_auto_backup_at', ?)"
        ).run(new Date().toISOString());
      }

      const payload = collectFullBackupPayload(
        langParam || themeParam ? { lang: langParam, theme: themeParam } : undefined
      );
      const zipBytes = await generateBackupZipUint8Array(payload);
      const filename = buildBackupFilename();

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(zipBytes));
    } catch (err) {
      console.error('Failed to generate ZIP backup:', err);
      res.status(500).json({ error: 'Failed to generate ZIP backup' });
    }
  });

  app.post('/api/backup/restore-zip-init', (_req: Request, res: Response) => {
    const uploadId = crypto.randomUUID();
    const tmpFile = resolveConfinedPath(RESTORE_TMP_DIR, `${uploadId}.zip`);
    fs.writeFileSync(tmpFile, Buffer.alloc(0));
    res.json({ uploadId });
  });

  app.post(
    '/api/backup/restore-zip-chunk',
    express.raw({
      type: '*/*',
      limit: '16mb',
    }),
    (req: Request, res: Response) => {
      const uploadId = sanitizeUploadId(req.headers['x-upload-id'] || req.query.uploadId);
      if (!uploadId) {
        res.status(400).json({ error: 'Missing uploadId' });
        return;
      }
      const tmpFile = resolveConfinedPath(RESTORE_TMP_DIR, `${uploadId}.zip`);
      if (!fs.existsSync(tmpFile)) {
        res.status(404).json({ error: 'Upload session not found' });
        return;
      }
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Invalid chunk payload' });
        return;
      }
      fs.appendFileSync(tmpFile, req.body);
      res.json({ ok: true, bytes: req.body.byteLength });
    }
  );

  app.post('/api/backup/restore-zip-commit', async (req: Request, res: Response) => {
    const uploadId = sanitizeUploadId((req.body as { uploadId?: unknown })?.uploadId);
    if (!uploadId) {
      res.status(400).json({ error: 'Missing uploadId' });
      return;
    }
    const tmpFile = resolveConfinedPath(RESTORE_TMP_DIR, `${uploadId}.zip`);
    if (!fs.existsSync(tmpFile)) {
      res.status(404).json({ error: 'Upload session not found' });
      return;
    }
    try {
      const fileBuf = fs.readFileSync(tmpFile);
      fs.unlinkSync(tmpFile);
      if (fileBuf.byteLength < 22) {
        res.status(400).json({ error: 'INVALID_BACKUP_ARCHIVE' });
        return;
      }
      const payload = await parseBackupZip(new Uint8Array(fileBuf));
      restoreFullBackupToSqlite(payload, { restoreAdminSecurity: true });
      broadcastSyncRevision();
      res.json({
        ok: true,
        manifest: payload.manifest,
        settings: buildSettingsPayload(),
        uiPreferences: payload.uiPreferences || null,
      });
    } catch (err) {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {
        // ignore cleanup error
      }
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'INVALID_BACKUP_ARCHIVE') {
        res.status(400).json({ error: 'INVALID_BACKUP_ARCHIVE' });
        return;
      }
      console.error('Failed to restore chunked ZIP backup:', err);
      res.status(500).json({ error: msg || 'Failed to restore ZIP backup' });
    }
  });

  app.post(
    '/api/backup/restore-zip',
    express.raw({
      type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      limit: '250mb',
    }),
    async (req: Request, res: Response) => {
      try {
        let zipBytes: Uint8Array | null = null;
        if (Buffer.isBuffer(req.body)) {
          zipBytes = new Uint8Array(req.body);
        } else if (
          req.body &&
          typeof req.body === 'object' &&
          typeof (req.body as { archiveBase64?: unknown }).archiveBase64 === 'string'
        ) {
          zipBytes = new Uint8Array(
            Buffer.from((req.body as { archiveBase64: string }).archiveBase64, 'base64')
          );
        }
        if (!zipBytes || zipBytes.byteLength < 22) {
          res.status(400).json({ error: 'INVALID_BACKUP_ARCHIVE' });
          return;
        }
        const payload = await parseBackupZip(zipBytes);
        restoreFullBackupToSqlite(payload, { restoreAdminSecurity: true });
        broadcastSyncRevision();
        res.json({
          ok: true,
          manifest: payload.manifest,
          settings: buildSettingsPayload(),
          uiPreferences: payload.uiPreferences || null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'INVALID_BACKUP_ARCHIVE') {
          res.status(400).json({ error: 'INVALID_BACKUP_ARCHIVE' });
          return;
        }
        console.error('Failed to restore ZIP backup:', err);
        res.status(500).json({ error: msg || 'Failed to restore ZIP backup' });
      }
    }
  );

  app.post(
    '/api/backup/merge-zip',
    express.raw({
      type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      limit: '250mb',
    }),
    async (req: Request, res: Response) => {
      try {
        let zipBytes: Uint8Array | null = null;
        if (Buffer.isBuffer(req.body)) {
          zipBytes = new Uint8Array(req.body);
        } else if (
          req.body &&
          typeof req.body === 'object' &&
          typeof (req.body as { archiveBase64?: unknown }).archiveBase64 === 'string'
        ) {
          zipBytes = new Uint8Array(
            Buffer.from((req.body as { archiveBase64: string }).archiveBase64, 'base64')
          );
        }
        if (!zipBytes || zipBytes.byteLength < 22) {
          res.status(400).json({ error: 'INVALID_BACKUP_ARCHIVE' });
          return;
        }
        const remotePayload = await parseBackupZip(zipBytes);
        const localPayload = collectFullBackupPayload();
        const localTombstones = getServerTombstones();
        const mergeResult = mergeAppPayloadsBidirectional(
          localPayload,
          remotePayload,
          localTombstones,
          []
        );
        restoreFullBackupToSqlite(mergeResult.mergedPayload, { restoreAdminSecurity: false });
        const savedTombstones = saveServerTombstones(mergeResult.tombstones);
        const now = new Date().toISOString();
        setShopSetting('last_sync_at', now);
        broadcastSyncRevision();
        res.json({
          ok: true,
          updatedAt: now,
          stats: mergeResult.stats,
          manifest: mergeResult.mergedPayload.manifest,
          settings: buildSettingsPayload(),
          tombstoneCount: savedTombstones.length,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'INVALID_BACKUP_ARCHIVE') {
          res.status(400).json({ error: 'INVALID_BACKUP_ARCHIVE' });
          return;
        }
        console.error('Failed to merge ZIP backup:', err);
        res.status(500).json({ error: msg || 'Failed to merge ZIP backup' });
      }
    }
  );

  // Meta (Facebook & Instagram) OAuth + Graph API Publishing
  app.get('/api/auth/meta/status', (req: Request, res: Response) => {
    const configured = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
    const callbackUrl = `${getBaseAppUrl(req)}/auth/meta/callback`;
    const row = db
      .prepare("SELECT * FROM meta_connections WHERE id = 'primary'")
      .get() as MetaConnectionRow | undefined;

    if (!row) {
      res.json({
        configured,
        callbackUrl,
        connected: false,
        pages: [],
      });
      return;
    }

    let pages: StoredMetaPage[] = [];
    try {
      pages = JSON.parse(row.pages_json) as StoredMetaPage[];
    } catch {
      pages = [];
    }

    res.json({
      configured,
      callbackUrl,
      connected: true,
      userName: row.user_name,
      userPicture: row.user_picture,
      pages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        pictureUrl: p.pictureUrl,
        igAccount: p.igAccount,
      })),
      selectedPageId: row.selected_page_id,
      selectedIgId: row.selected_ig_id,
    });
  });

  app.get('/api/auth/meta/url', (req: Request, res: Response) => {
    const clientId = (process.env.META_APP_ID || '').trim();
    const clientSecret = (process.env.META_APP_SECRET || '').trim();
    const callbackUrl = `${getBaseAppUrl(req)}/auth/meta/callback`;

    if (!clientId || !clientSecret) {
      res.status(400).json({
        error: 'META_OAUTH_NOT_CONFIGURED',
        callbackUrl,
      });
      return;
    }

    // Prune stale states older than 15 minutes
    db.prepare('DELETE FROM oauth_states WHERE created_at < ?').run(Date.now() - 15 * 60 * 1000);
    const state = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO oauth_states (state, created_at) VALUES (?, ?)').run(state, Date.now());

    res.cookie('meta_oauth_state', state, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: 15 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      state,
      response_type: 'code',
      scope:
        'public_profile,pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish',
    });

    res.json({
      url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`,
      callbackUrl,
    });
  });

  const handleMetaOAuthCallback = async (req: Request, res: Response) => {
    const sendPopupResult = (payload: { type: 'META_OAUTH_SUCCESS' | 'META_OAUTH_ERROR'; error?: string }) => {
      const safeJson = JSON.stringify(payload);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
  <body style="font-family:sans-serif;padding:24px;text-align:center;background:#F7FAF8;color:#0B1F16;">
    <script>
      if (window.opener) {
        window.opener.postMessage(${safeJson}, window.location.origin);
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
    <p>${payload.type === 'META_OAUTH_SUCCESS' ? 'Connexion réussie. Vous pouvez fermer cette fenêtre.' : 'Erreur de connexion Meta.'}</p>
  </body>
</html>`);
    };

    const oauthError = typeof req.query.error_description === 'string'
      ? req.query.error_description
      : typeof req.query.error === 'string'
        ? req.query.error
        : '';
    if (oauthError) {
      sendPopupResult({ type: 'META_OAUTH_ERROR', error: oauthError });
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    if (!code || !state) {
      sendPopupResult({ type: 'META_OAUTH_ERROR', error: 'Missing OAuth code or state' });
      return;
    }

    const stateRow = db
      .prepare('SELECT state FROM oauth_states WHERE state = ?')
      .get(state) as { state: string } | undefined;
    db.prepare('DELETE FROM oauth_states WHERE state = ?').run(state);

    if (!stateRow) {
      sendPopupResult({ type: 'META_OAUTH_ERROR', error: 'Invalid or expired OAuth state' });
      return;
    }

    const clientId = (process.env.META_APP_ID || '').trim();
    const clientSecret = (process.env.META_APP_SECRET || '').trim();
    const redirectUri = `${getBaseAppUrl(req)}/auth/meta/callback`;

    if (!clientId || !clientSecret) {
      sendPopupResult({ type: 'META_OAUTH_ERROR', error: 'META_OAUTH_NOT_CONFIGURED' });
      return;
    }

    try {
      const tokenParams = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
      });
      const tokenRes = await fetch(
        `https://graph.facebook.com/v21.0/oauth/access_token?${tokenParams.toString()}`
      );
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        error?: { message?: string };
      };
      if (!tokenRes.ok || !tokenJson.access_token) {
        sendPopupResult({
          type: 'META_OAUTH_ERROR',
          error: tokenJson.error?.message || 'Failed to exchange OAuth token',
        });
        return;
      }

      let accessToken = tokenJson.access_token;

      // Exchange for a 60-day long-lived user token when supported
      try {
        const longParams = new URLSearchParams({
          grant_type: 'fb_exchange_token',
          client_id: clientId,
          client_secret: clientSecret,
          fb_exchange_token: accessToken,
        });
        const longRes = await fetch(
          `https://graph.facebook.com/v21.0/oauth/access_token?${longParams.toString()}`
        );
        if (longRes.ok) {
          const longJson = (await longRes.json()) as { access_token?: string };
          if (longJson.access_token) accessToken = longJson.access_token;
        }
      } catch {
        // Keep short-lived token if exchange fails
      }

      const meRes = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id,name,picture.type(normal)&access_token=${encodeURIComponent(
          accessToken
        )}`
      );
      const meJson = (await meRes.json()) as {
        id?: string;
        name?: string;
        picture?: { data?: { url?: string } };
      };

      const pagesRes = await fetch(
        `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}&access_token=${encodeURIComponent(
          accessToken
        )}`
      );
      const pagesJson = (await pagesRes.json()) as {
        data?: Array<{
          id: string;
          name: string;
          access_token: string;
          picture?: { data?: { url?: string } };
          instagram_business_account?: {
            id: string;
            username?: string;
            name?: string;
            profile_picture_url?: string;
          };
        }>;
      };

      const pages: StoredMetaPage[] = (pagesJson.data || []).map((p) => ({
        id: p.id,
        name: p.name,
        accessToken: p.access_token,
        pictureUrl: p.picture?.data?.url,
        igAccount: p.instagram_business_account
          ? {
              id: p.instagram_business_account.id,
              username:
                p.instagram_business_account.username ||
                p.instagram_business_account.name ||
                p.name,
              name: p.instagram_business_account.name,
              profilePictureUrl: p.instagram_business_account.profile_picture_url,
            }
          : undefined,
      }));

      const firstPageId = pages[0]?.id || '';
      const firstIgId = pages.find((p) => p.igAccount)?.igAccount?.id || '';
      const now = new Date().toISOString();

      db.prepare(
        `INSERT OR REPLACE INTO meta_connections (
          id, user_id, user_name, user_picture, user_access_token,
          pages_json, selected_page_id, selected_ig_id, updated_at
        ) VALUES ('primary', ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        meJson.id || 'meta-user',
        meJson.name || 'Meta Account',
        meJson.picture?.data?.url || '',
        accessToken,
        JSON.stringify(pages),
        firstPageId,
        firstIgId,
        now
      );

      res.cookie('meta_linked', '1', {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 60 * 24 * 60 * 60 * 1000,
      });

      sendPopupResult({ type: 'META_OAUTH_SUCCESS' });
    } catch (err) {
      sendPopupResult({
        type: 'META_OAUTH_ERROR',
        error: err instanceof Error ? err.message : 'Meta OAuth failed',
      });
    }
  };

  app.get(['/auth/meta/callback', '/auth/meta/callback/'], (req: Request, res: Response) => {
    void handleMetaOAuthCallback(req, res);
  });

  app.post('/api/auth/meta/select', (req: Request, res: Response) => {
    const body = req.body as { selectedPageId?: string; selectedIgId?: string };
    const existing = db
      .prepare("SELECT * FROM meta_connections WHERE id = 'primary'")
      .get() as MetaConnectionRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Not connected' });
      return;
    }

    const nextPageId =
      typeof body.selectedPageId === 'string' ? body.selectedPageId : existing.selected_page_id;
    const nextIgId =
      typeof body.selectedIgId === 'string' ? body.selectedIgId : existing.selected_ig_id;

    db.prepare(
      "UPDATE meta_connections SET selected_page_id = ?, selected_ig_id = ?, updated_at = ? WHERE id = 'primary'"
    ).run(nextPageId, nextIgId, new Date().toISOString());

    res.json({ ok: true, selectedPageId: nextPageId, selectedIgId: nextIgId });
  });

  app.post('/api/auth/meta/disconnect', (_req: Request, res: Response) => {
    db.prepare("DELETE FROM meta_connections WHERE id = 'primary'").run();
    res.clearCookie('meta_linked', { httpOnly: true, secure: true, sameSite: 'none' });
    res.json({ ok: true });
  });

  app.get('/api/media/temp/:token', (req: Request, res: Response) => {
    pruneTempMedia();
    const token = String(req.params.token || '');
    if (!/^[a-f0-9-]{16,80}$/i.test(token)) {
      res.status(404).end();
      return;
    }
    const entry = tempMediaStore.get(token);
    if (!entry) {
      res.status(404).end();
      return;
    }
    const total = entry.buffer.length;
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(parts[0], 10);
      const end = parts[1] ? Number.parseInt(parts[1], 10) : total - 1;
      if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end && end < total) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        res.end(entry.buffer.subarray(start, end + 1));
        return;
      }
    }

    res.setHeader('Content-Length', String(total));
    res.end(entry.buffer);
  });

  app.post('/api/social/publish/facebook', async (req: Request, res: Response) => {
    const row = db
      .prepare("SELECT * FROM meta_connections WHERE id = 'primary'")
      .get() as MetaConnectionRow | undefined;
    if (!row) {
      res.status(401).json({ error: 'Facebook account not linked' });
      return;
    }

    let pages: StoredMetaPage[] = [];
    try {
      pages = JSON.parse(row.pages_json) as StoredMetaPage[];
    } catch {
      pages = [];
    }

    const body = req.body as {
      message?: string;
      mediaDataUrl?: string;
      mediaType?: 'image' | 'video' | 'none';
      pageId?: string;
    };
    const targetPageId = body.pageId || row.selected_page_id || pages[0]?.id;
    const targetPage = pages.find((p) => p.id === targetPageId);
    if (!targetPage || !targetPage.accessToken) {
      res.status(400).json({
        error: 'No Facebook Page found on your linked Meta account.',
      });
      return;
    }

    const message = (body.message || '').trim();
    const decoded =
      body.mediaType !== 'none' && typeof body.mediaDataUrl === 'string' && body.mediaDataUrl
        ? decodeDataUrlToBuffer(body.mediaDataUrl)
        : null;

    try {
      let graphRes: globalThis.Response;
      if (decoded && (body.mediaType === 'video' || decoded.mimeType.startsWith('video/'))) {
        const form = new FormData();
        form.append('access_token', targetPage.accessToken);
        if (message) form.append('description', message);
        const ext = decoded.mimeType.includes('webm') ? 'webm' : 'mp4';
        form.append(
          'source',
          new Blob([new Uint8Array(decoded.buffer)], { type: decoded.mimeType }),
          `product.${ext}`
        );
        graphRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(targetPage.id)}/videos`,
          { method: 'POST', body: form }
        );
      } else if (decoded) {
        const form = new FormData();
        form.append('access_token', targetPage.accessToken);
        if (message) form.append('caption', message);
        const ext = decoded.mimeType === 'image/png' ? 'png' : 'jpg';
        form.append(
          'source',
          new Blob([new Uint8Array(decoded.buffer)], { type: decoded.mimeType }),
          `product.${ext}`
        );
        graphRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(targetPage.id)}/photos`,
          { method: 'POST', body: form }
        );
      } else {
        const params = new URLSearchParams({
          access_token: targetPage.accessToken,
          message,
        });
        graphRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(targetPage.id)}/feed`,
          { method: 'POST', body: params }
        );
      }

      const graphJson = (await graphRes.json()) as {
        id?: string;
        post_id?: string;
        error?: { message?: string };
      };
      if (!graphRes.ok || (!graphJson.id && !graphJson.post_id)) {
        res.status(400).json({
          error: graphJson.error?.message || 'Facebook Graph API publish failed',
        });
        return;
      }

      const postId = graphJson.post_id || graphJson.id || '';
      res.json({
        ok: true,
        postId,
        postUrl: postId ? `https://www.facebook.com/${postId}` : 'https://www.facebook.com/',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Facebook publish error',
      });
    }
  });

  app.post('/api/social/publish/instagram', async (req: Request, res: Response) => {
    const row = db
      .prepare("SELECT * FROM meta_connections WHERE id = 'primary'")
      .get() as MetaConnectionRow | undefined;
    if (!row) {
      res.status(401).json({ error: 'Instagram account not linked' });
      return;
    }

    let pages: StoredMetaPage[] = [];
    try {
      pages = JSON.parse(row.pages_json) as StoredMetaPage[];
    } catch {
      pages = [];
    }

    const body = req.body as {
      caption?: string;
      mediaDataUrl?: string;
      publishMode?: 'post' | 'reel';
      shareToFeed?: boolean;
      igAccountId?: string;
    };

    const targetIgId =
      body.igAccountId || row.selected_ig_id || pages.find((p) => p.igAccount)?.igAccount?.id;
    const owningPage = pages.find((p) => p.igAccount?.id === targetIgId);
    const accessToken = owningPage?.accessToken || row.user_access_token;

    if (!targetIgId || !accessToken) {
      res.status(400).json({
        error:
          'No Instagram Business/Creator account linked to your Facebook Pages was found.',
      });
      return;
    }

    const decoded =
      typeof body.mediaDataUrl === 'string' ? decodeDataUrlToBuffer(body.mediaDataUrl) : null;
    if (!decoded) {
      res.status(400).json({ error: 'Missing or invalid media payload' });
      return;
    }

    pruneTempMedia();
    const token = crypto.randomUUID();
    tempMediaStore.set(token, {
      buffer: decoded.buffer,
      mimeType: decoded.mimeType,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const publicMediaUrl = `${getBaseAppUrl(req)}/api/media/temp/${token}`;
    const caption = (body.caption || '').trim();
    const isReel = body.publishMode === 'reel';

    try {
      const containerParams = new URLSearchParams({
        access_token: accessToken,
        caption,
      });

      if (isReel) {
        containerParams.set('media_type', 'REELS');
        containerParams.set('video_url', publicMediaUrl);
        containerParams.set('share_to_feed', body.shareToFeed === false ? 'false' : 'true');
      } else {
        containerParams.set('image_url', publicMediaUrl);
      }

      const containerRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(targetIgId)}/media`,
        { method: 'POST', body: containerParams }
      );
      const containerJson = (await containerRes.json()) as {
        id?: string;
        error?: { message?: string };
      };

      if (!containerRes.ok || !containerJson.id) {
        tempMediaStore.delete(token);
        res.status(400).json({
          error: containerJson.error?.message || 'Instagram media container creation failed',
        });
        return;
      }

      const creationId = containerJson.id;
      const maxAttempts = isReel ? 15 : 5;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        await new Promise((r) => setTimeout(r, isReel ? 1800 : 800));
        const statusRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(
            creationId
          )}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
        );
        if (statusRes.ok) {
          const statusJson = (await statusRes.json()) as {
            status_code?: string;
            status?: string;
          };
          if (statusJson.status_code === 'FINISHED' || statusJson.status_code === 'PUBLISHED') {
            break;
          }
          if (statusJson.status_code === 'ERROR' || statusJson.status_code === 'EXPIRED') {
            tempMediaStore.delete(token);
            res.status(400).json({
              error: `Instagram processing failed (${statusJson.status || statusJson.status_code})`,
            });
            return;
          }
        }
      }

      const publishParams = new URLSearchParams({
        creation_id: creationId,
        access_token: accessToken,
      });
      const publishRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(targetIgId)}/media_publish`,
        { method: 'POST', body: publishParams }
      );
      const publishJson = (await publishRes.json()) as {
        id?: string;
        error?: { message?: string };
      };

      tempMediaStore.delete(token);

      if (!publishRes.ok || !publishJson.id) {
        res.status(400).json({
          error: publishJson.error?.message || 'Instagram publish failed',
        });
        return;
      }

      let permalink = 'https://www.instagram.com/';
      try {
        const linkRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(
            publishJson.id
          )}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`
        );
        if (linkRes.ok) {
          const linkJson = (await linkRes.json()) as { permalink?: string };
          if (linkJson.permalink) permalink = linkJson.permalink;
        }
      } catch {
        // fallback to instagram.com
      }

      res.json({ ok: true, mediaId: publishJson.id, permalink });
    } catch (err) {
      tempMediaStore.delete(token);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Instagram publish error',
      });
    }
  });

  app.get('/api/exchange-rates', async (_req: Request, res: Response) => {
    const rates = await getActiveRatesFromMad();
    res.json({ base: 'MAD', rates });
  });

  app.get('/api/export/excel', async (req: Request, res: Response) => {
    const lang =
      req.query.lang === 'ar'
        ? 'ar'
        : req.query.lang === 'en'
        ? 'en'
        : req.query.lang === 'es'
        ? 'es'
        : 'fr';
    const settingsRow = db.prepare("SELECT value FROM shop_settings WHERE key = 'currency'").get() as
      | { value: string }
      | undefined;
    const currency = settingsRow?.value || 'MAD';
    const rates = await getActiveRatesFromMad();

    const rows = db.prepare('SELECT * FROM products ORDER BY code ASC').all() as ProductRow[];
    const products = mapProductsWithPhotos(rows).map((item) => localizeProduct(item, lang));
    const summary = getInventorySummary();

    const headers =
      lang === 'ar'
        ? [
            'الرمز',
            'رمز QR',
            'اسم المنتج',
            'الفئة',
            'اللون',
            'المستودع / المتجر',
            'المورد',
            'الوصف',
            'الطول (سم)',
            'العرض (سم)',
            'الارتفاع (سم)',
            'السماكة (سم)',
            'عدد القطع',
            'الكمية',
            `السعر المرجعي (${currency})`,
            `المصاريف (${currency})`,
            `سعر البيع (${currency})`,
            `القيمة الإجمالية (${currency})`,
            'عدد الصور',
            'تاريخ الإضافة',
          ]
        : lang === 'en'
        ? [
            'Code',
            'QR Code',
            'Name',
            'Category',
            'Color',
            'Warehouse',
            'Supplier',
            'Description',
            'Length (cm)',
            'Width (cm)',
            'Height (cm)',
            'Thickness (cm)',
            'Pieces Count',
            'Quantity',
            `Reference Price (${currency})`,
            `Expenses (${currency})`,
            `Selling Price (${currency})`,
            `Total Value (${currency})`,
            'Photos Count',
            'Date Added',
          ]
        : lang === 'es'
        ? [
            'Código',
            'Código QR',
            'Nombre',
            'Categoría',
            'Color',
            'Almacén',
            'Proveedor',
            'Descripción',
            'Largo (cm)',
            'Ancho (cm)',
            'Alto (cm)',
            'Grosor (cm)',
            'N.º de piezas',
            'Cantidad',
            `Precio de compra (${currency})`,
            `Gastos (${currency})`,
            `Precio de venta (${currency})`,
            `Valor total (${currency})`,
            'N.º de fotos',
            'Fecha de alta',
          ]
        : [
            'Code',
            'Code QR',
            'Nom',
            'Catégorie',
            'Couleur',
            'Entrepôt',
            'Fournisseur',
            'Description',
            'Longueur (cm)',
            'Largeur (cm)',
            'Hauteur (cm)',
            'Épaisseur (cm)',
            'Nombre de pièces',
            'Quantité',
            `Prix de référence (${currency})`,
            `Frais (${currency})`,
            `Prix de vente (${currency})`,
            `Valeur totale (${currency})`,
            'Nombre de photos',
            "Date d'ajout",
          ];

    const sheetRows: Array<Array<string | number>> = [headers];
    let totalPhotos = 0;

    for (const item of products) {
      totalPhotos += item.photos.length;
      sheetRows.push([
        item.code,
        item.qrToken || `GA-QR-${item.code}`,
        item.name,
        item.category || '',
        item.color || '',
        item.warehouseName || '',
        item.supplier || '',
        item.description || '',
        item.lengthCm,
        item.widthCm,
        item.heightCm,
        item.thicknessCm,
        item.piecesCount,
        item.quantity,
        convertServerAmountFromMad(item.referencePrice, currency, rates),
        convertServerAmountFromMad(item.expenses, currency, rates),
        convertServerAmountFromMad(item.sellingPrice, currency, rates),
        convertServerAmountFromMad(item.sellingPrice * item.quantity, currency, rates),
        item.photos.length,
        item.addedDate,
      ]);
    }

    sheetRows.push([
      lang === 'ar' ? 'المجموع' : 'TOTAL',
      '',
      lang === 'ar'
        ? `${summary.totalReferences} أصناف`
        : lang === 'en'
        ? `${summary.totalReferences} references`
        : lang === 'es'
        ? `${summary.totalReferences} referencias`
        : `${summary.totalReferences} références`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      summary.totalUnits,
      convertServerAmountFromMad(summary.totalReferenceCost, currency, rates),
      '',
      '',
      convertServerAmountFromMad(summary.totalSellingValue, currency, rates),
      totalPhotos,
      '',
    ]);

    const workbook = XLSX.utils.book_new();
    if (lang === 'ar') {
      workbook.Workbook = { Views: [{ RTL: true }] };
    }

    const worksheet = XLSX.utils.aoa_to_sheet(sheetRows);
    worksheet['!cols'] = [
      { wch: 12 },
      { wch: 16 },
      { wch: 30 },
      { wch: 18 },
      { wch: 16 },
      { wch: 22 },
      { wch: 22 },
      { wch: 40 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
      { wch: 12 },
      { wch: 22 },
      { wch: 16 },
      { wch: 20 },
      { wch: 22 },
      { wch: 14 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Gestion Antiquites');

    const raw = XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx',
      compression: true,
    }) as Buffer;
    const buffer = Buffer.from(raw);
    const dateStamp = new Date().toISOString().slice(0, 10);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="gestion-antiquites-${dateStamp}.xlsx"`
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  });

  // Customer Management & Purchase History Routes
  app.get('/api/customers', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    let rows: CustomerRow[];
    if (q && category && category !== 'all') {
      const pattern = `%${q}%`;
      rows = db
        .prepare(
          `SELECT DISTINCT c.* FROM customers c
           LEFT JOIN customer_purchases cp ON cp.customer_id = c.id
           WHERE c.category = ?
             AND (
               c.name LIKE ? COLLATE NOCASE
               OR c.code LIKE ? COLLATE NOCASE
               OR c.phone LIKE ? COLLATE NOCASE
               OR c.city LIKE ? COLLATE NOCASE
               OR c.address LIKE ? COLLATE NOCASE
               OR c.facebook_url LIKE ? COLLATE NOCASE
               OR c.instagram_url LIKE ? COLLATE NOCASE
               OR c.website_url LIKE ? COLLATE NOCASE
               OR cp.product_name LIKE ? COLLATE NOCASE
               OR cp.product_code LIKE ? COLLATE NOCASE
             )
           ORDER BY c.created_at DESC`
        )
        .all(
          category,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern
        ) as CustomerRow[];
    } else if (q) {
      const pattern = `%${q}%`;
      rows = db
        .prepare(
          `SELECT DISTINCT c.* FROM customers c
           LEFT JOIN customer_purchases cp ON cp.customer_id = c.id
           WHERE c.name LIKE ? COLLATE NOCASE
              OR c.code LIKE ? COLLATE NOCASE
              OR c.phone LIKE ? COLLATE NOCASE
              OR c.city LIKE ? COLLATE NOCASE
              OR c.address LIKE ? COLLATE NOCASE
              OR c.facebook_url LIKE ? COLLATE NOCASE
              OR c.instagram_url LIKE ? COLLATE NOCASE
              OR c.website_url LIKE ? COLLATE NOCASE
              OR cp.product_name LIKE ? COLLATE NOCASE
              OR cp.product_code LIKE ? COLLATE NOCASE
           ORDER BY c.created_at DESC`
        )
        .all(
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern,
          pattern
        ) as CustomerRow[];
    } else if (category && category !== 'all') {
      rows = db
        .prepare('SELECT * FROM customers WHERE category = ? ORDER BY created_at DESC')
        .all(category) as CustomerRow[];
    } else {
      rows = db.prepare('SELECT * FROM customers ORDER BY created_at DESC').all() as CustomerRow[];
    }

    res.json({
      customers: mapCustomersWithPurchases(rows),
      summary: getCustomerSummary(),
    });
  });

  app.post('/api/customers', (req: Request, res: Response) => {
    const body = req.body as {
      name?: string;
      phone?: string;
      address?: string;
      city?: string;
      category?: string;
      notes?: string;
      facebookUrl?: string;
      instagramUrl?: string;
      websiteUrl?: string;
      creditEnabled?: boolean;
      creditLimitMad?: number;
      creditAlertThresholdPct?: number;
      creditConditions?: string;
      collateralCheckNumber?: string;
      collateralBankName?: string;
      collateralHolderName?: string;
      collateralAmountMad?: number;
      collateralIssueDate?: string;
      collateralDueDate?: string;
      collateralNotes?: string;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Customer name is required' });
      return;
    }

    const validCategories = new Set(['seller', 'hobbyist', 'regular', 'other']);
    const category =
      typeof body.category === 'string' && validCategories.has(body.category)
        ? body.category
        : 'regular';
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const code = generateNextCustomerCode();
    const creditLimitMad = Math.max(0, Math.round(toNumber(body.creditLimitMad, 0) * 100) / 100);
    const creditEnabled = Boolean(body.creditEnabled) || creditLimitMad > 0 ? 1 : 0;
    const rawThreshold = Math.round(toNumber(body.creditAlertThresholdPct, 80));
    const creditAlertThresholdPct =
      Number.isFinite(rawThreshold) && rawThreshold >= 50 && rawThreshold <= 99 ? rawThreshold : 80;
    const collateralAmountMad = Math.max(
      0,
      Math.round(toNumber(body.collateralAmountMad, 0) * 100) / 100
    );

    db.prepare(
      `INSERT INTO customers (
        id, code, name, phone, address, city, category, notes,
        facebook_url, instagram_url, website_url,
        credit_enabled, credit_limit_mad, credit_alert_threshold_pct, credit_conditions,
        collateral_check_number, collateral_bank_name, collateral_holder_name,
        collateral_amount_mad, collateral_issue_date, collateral_due_date, collateral_notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      code,
      name,
      typeof body.phone === 'string' ? body.phone.trim() : '',
      typeof body.address === 'string' ? body.address.trim() : '',
      typeof body.city === 'string' ? body.city.trim() : '',
      category,
      typeof body.notes === 'string' ? body.notes.trim() : '',
      typeof body.facebookUrl === 'string' ? body.facebookUrl.trim().slice(0, 240) : '',
      typeof body.instagramUrl === 'string' ? body.instagramUrl.trim().slice(0, 240) : '',
      typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 240) : '',
      creditEnabled,
      creditLimitMad,
      creditAlertThresholdPct,
      typeof body.creditConditions === 'string' ? body.creditConditions.trim().slice(0, 500) : '',
      typeof body.collateralCheckNumber === 'string'
        ? body.collateralCheckNumber.trim().slice(0, 120)
        : '',
      typeof body.collateralBankName === 'string'
        ? body.collateralBankName.trim().slice(0, 140)
        : '',
      typeof body.collateralHolderName === 'string'
        ? body.collateralHolderName.trim().slice(0, 140)
        : '',
      collateralAmountMad,
      typeof body.collateralIssueDate === 'string' ? body.collateralIssueDate.trim().slice(0, 30) : '',
      typeof body.collateralDueDate === 'string' ? body.collateralDueDate.trim().slice(0, 30) : '',
      typeof body.collateralNotes === 'string' ? body.collateralNotes.trim().slice(0, 500) : '',
      now,
      now
    );

    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as CustomerRow;
    res.status(201).json({
      customer: mapCustomersWithPurchases([row])[0],
      summary: getCustomerSummary(),
    });
  });

  app.put('/api/customers/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const body = req.body as {
      name?: string;
      phone?: string;
      address?: string;
      city?: string;
      category?: string;
      notes?: string;
      facebookUrl?: string;
      instagramUrl?: string;
      websiteUrl?: string;
      creditEnabled?: boolean;
      creditLimitMad?: number;
      creditAlertThresholdPct?: number;
      creditConditions?: string;
      collateralCheckNumber?: string;
      collateralBankName?: string;
      collateralHolderName?: string;
      collateralAmountMad?: number;
      collateralIssueDate?: string;
      collateralDueDate?: string;
      collateralNotes?: string;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Customer name is required' });
      return;
    }

    const validCategories = new Set(['seller', 'hobbyist', 'regular', 'other']);
    const category =
      typeof body.category === 'string' && validCategories.has(body.category)
        ? body.category
        : existing.category;
    const now = new Date().toISOString();
    const creditLimitMad =
      body.creditLimitMad !== undefined
        ? Math.max(0, Math.round(toNumber(body.creditLimitMad, 0) * 100) / 100)
        : Number(existing.credit_limit_mad) || 0;
    const creditEnabled =
      body.creditEnabled !== undefined
        ? Boolean(body.creditEnabled) || creditLimitMad > 0
          ? 1
          : 0
        : existing.credit_enabled || (creditLimitMad > 0 ? 1 : 0);
    const rawThreshold =
      body.creditAlertThresholdPct !== undefined
        ? Math.round(toNumber(body.creditAlertThresholdPct, 80))
        : Number(existing.credit_alert_threshold_pct) || 80;
    const creditAlertThresholdPct =
      Number.isFinite(rawThreshold) && rawThreshold >= 50 && rawThreshold <= 99 ? rawThreshold : 80;
    const collateralAmountMad =
      body.collateralAmountMad !== undefined
        ? Math.max(0, Math.round(toNumber(body.collateralAmountMad, 0) * 100) / 100)
        : Number(existing.collateral_amount_mad) || 0;

    db.prepare(
      `UPDATE customers SET
        name = ?, phone = ?, address = ?, city = ?, category = ?, notes = ?,
        facebook_url = ?, instagram_url = ?, website_url = ?,
        credit_enabled = ?, credit_limit_mad = ?, credit_alert_threshold_pct = ?, credit_conditions = ?,
        collateral_check_number = ?, collateral_bank_name = ?, collateral_holder_name = ?,
        collateral_amount_mad = ?, collateral_issue_date = ?, collateral_due_date = ?, collateral_notes = ?,
        updated_at = ?
       WHERE id = ?`
    ).run(
      name,
      typeof body.phone === 'string' ? body.phone.trim() : '',
      typeof body.address === 'string' ? body.address.trim() : '',
      typeof body.city === 'string' ? body.city.trim() : '',
      category,
      typeof body.notes === 'string' ? body.notes.trim() : '',
      typeof body.facebookUrl === 'string' ? body.facebookUrl.trim().slice(0, 240) : '',
      typeof body.instagramUrl === 'string' ? body.instagramUrl.trim().slice(0, 240) : '',
      typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 240) : '',
      creditEnabled,
      creditLimitMad,
      creditAlertThresholdPct,
      typeof body.creditConditions === 'string'
        ? body.creditConditions.trim().slice(0, 500)
        : existing.credit_conditions || '',
      typeof body.collateralCheckNumber === 'string'
        ? body.collateralCheckNumber.trim().slice(0, 120)
        : existing.collateral_check_number || '',
      typeof body.collateralBankName === 'string'
        ? body.collateralBankName.trim().slice(0, 140)
        : existing.collateral_bank_name || '',
      typeof body.collateralHolderName === 'string'
        ? body.collateralHolderName.trim().slice(0, 140)
        : existing.collateral_holder_name || '',
      collateralAmountMad,
      typeof body.collateralIssueDate === 'string'
        ? body.collateralIssueDate.trim().slice(0, 30)
        : existing.collateral_issue_date || '',
      typeof body.collateralDueDate === 'string'
        ? body.collateralDueDate.trim().slice(0, 30)
        : existing.collateral_due_date || '',
      typeof body.collateralNotes === 'string'
        ? body.collateralNotes.trim().slice(0, 500)
        : existing.collateral_notes || '',
      now,
      req.params.id
    );

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow;
    res.json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.delete('/api/customers/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT id FROM customers WHERE id = ?').get(req.params.id) as
      | { id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const now = new Date().toISOString();
    const purchaseIds = (
      db.prepare('SELECT id FROM customer_purchases WHERE customer_id = ?').all(req.params.id) as Array<{ id: string }>
    ).map((r) => r.id);
    const creditTxIds = (
      db
        .prepare('SELECT id FROM customer_credit_transactions WHERE customer_id = ?')
        .all(req.params.id) as Array<{ id: string }>
    ).map((r) => r.id);

    const tx = db.transaction(() => {
      for (const pid of purchaseIds) {
        deleteLinkedPaymentInstrumentsOnServer('customer_purchase', pid, now);
        appendServerTombstone('customer_purchases', pid, now);
      }
      for (const txId of creditTxIds) {
        deleteLinkedPaymentInstrumentsOnServer('customer_credit_tx', txId, now);
        appendServerTombstone('customer_credit_transactions', txId, now);
      }
      db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
    });
    tx();
    appendServerTombstone('customers', req.params.id, now);
    res.json({ ok: true, summary: getCustomerSummary() });
  });

  app.post('/api/customers/:id/purchases', (req: Request, res: Response) => {
    const customer = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow | undefined;
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const body = req.body as {
      productId?: string;
      productCode?: string;
      productName?: string;
      quantity?: number;
      unitPrice?: number;
      creditAmount?: number;
      purchaseDate?: string;
      paymentMethod?: string;
      paymentBreakdown?: Array<{ method?: string; amount?: number }>;
      paymentInstruments?: unknown;
      cardDetails?: unknown;
      notes?: string;
    };
    const productName = typeof body?.productName === 'string' ? body.productName.trim() : '';
    if (!productName) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const qty = Math.max(1, toInt(body.quantity, 1));
    const unitPrice = toNumber(body.unitPrice, 0);
    const totalPrice = Math.round(qty * unitPrice * 100) / 100;
    const purchaseDate =
      typeof body.purchaseDate === 'string' && body.purchaseDate.trim()
        ? body.purchaseDate.trim()
        : now.slice(0, 10);
    const validSplitPayments = new Set([
      'cash',
      'transfer',
      'check',
      'bill_of_exchange',
      'card',
      'credit',
      'wafacash',
      'cashplus',
      'chaabicash',
      'baridcash',
      'damancash',
      'other',
    ]);
    const validPayments = new Set([...validSplitPayments, 'mixed']);
    const paymentMethod =
      typeof body.paymentMethod === 'string' && validPayments.has(body.paymentMethod)
        ? body.paymentMethod
        : 'cash';
    const cleanBreakdown: PosPaymentSplit[] =
      paymentMethod === 'mixed' && Array.isArray(body.paymentBreakdown)
        ? body.paymentBreakdown
            .filter(
              (entry) =>
                entry &&
                typeof entry.method === 'string' &&
                validSplitPayments.has(entry.method) &&
                Number(entry.amount) > 0
            )
            .map((entry) => ({
              method: String(entry.method) as PosPaymentSplit['method'],
              amount: Math.round(Number(entry.amount) * 100) / 100,
            }))
        : [];
    if (paymentMethod === 'mixed' && cleanBreakdown.length < 2) {
      res.status(400).json({ error: 'MIXED_PAYMENT_MIN_TWO_REQUIRED' });
      return;
    }
    const sanitizedCard = paymentMethod === 'card' ? sanitizeCardDetailsServer(body.cardDetails) : undefined;
    if (paymentMethod === 'card' && !isCardDetailsAcceptedServer(sanitizedCard)) {
      res.status(400).json({ error: 'CARD_PAYMENT_REQUIRED' });
      return;
    }
    const creditFromMixed =
      paymentMethod === 'mixed'
        ? Math.round(
            cleanBreakdown
              .filter((b) => b.method === 'credit')
              .reduce((s, b) => s + b.amount, 0) * 100
          ) / 100
        : 0;
    const creditAmount =
      paymentMethod === 'credit'
        ? totalPrice
        : paymentMethod === 'mixed'
          ? Math.min(
              totalPrice,
              Math.max(creditFromMixed, Math.max(0, Math.round(toNumber(body.creditAmount, 0) * 100) / 100))
            )
          : Math.min(totalPrice, Math.max(0, Math.round(toNumber(body.creditAmount, 0) * 100) / 100));

    const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
    const notesStr = typeof body.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO customer_purchases (
          id, customer_id, product_id, product_code, product_name,
          quantity, unit_price, total_price, credit_amount, purchase_date, payment_method,
          payment_breakdown_json, payment_instruments_json, card_details_json, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        customer.id,
        typeof body.productId === 'string' ? body.productId.trim() : '',
        typeof body.productCode === 'string' ? body.productCode.trim() : '',
        productName,
        qty,
        unitPrice,
        totalPrice,
        creditAmount,
        purchaseDate,
        paymentMethod,
        JSON.stringify(cleanBreakdown),
        JSON.stringify(explicitInsts),
        JSON.stringify(sanitizedCard || {}),
        notesStr,
        now
      );
      stampAudit('customer_purchases', id);

      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'customer_purchase',
        sourceId: id,
        direction: 'incoming',
        partyRole: 'client',
        invoiceNumber: typeof body.productCode === 'string' && body.productCode.trim() ? body.productCode.trim() : productName,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        defaultDate: purchaseDate,
        notes: notesStr || productName,
        paymentMethod,
        paymentBreakdown: cleanBreakdown,
        totalAmountMad: totalPrice,
        explicitInstruments: explicitInsts,
        includeCard: false,
        now,
      });

      db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, customer.id);
    });
    tx();

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(customer.id) as CustomerRow;
    res.status(201).json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.put('/api/customers/:id/purchases/:purchaseId', (req: Request, res: Response) => {
    const customer = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow | undefined;
    const existingPurchase = db
      .prepare('SELECT * FROM customer_purchases WHERE id = ? AND customer_id = ?')
      .get(req.params.purchaseId, req.params.id) as CustomerPurchaseRow | undefined;
    if (!customer || !existingPurchase) {
      res.status(404).json({ error: 'Purchase record not found' });
      return;
    }

    const body = req.body as {
      productId?: string;
      productCode?: string;
      productName?: string;
      quantity?: number;
      unitPrice?: number;
      creditAmount?: number;
      purchaseDate?: string;
      paymentMethod?: string;
      paymentBreakdown?: Array<{ method?: string; amount?: number }>;
      paymentInstruments?: unknown;
      cardDetails?: unknown;
      notes?: string;
    };
    const productName = typeof body?.productName === 'string' ? body.productName.trim() : '';
    if (!productName) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const qty = Math.max(1, toInt(body.quantity, 1));
    const unitPrice = toNumber(body.unitPrice, 0);
    const totalPrice = Math.round(qty * unitPrice * 100) / 100;
    const purchaseDate =
      typeof body.purchaseDate === 'string' && body.purchaseDate.trim()
        ? body.purchaseDate.trim()
        : existingPurchase.purchase_date;
    const validSplitPayments = new Set([
      'cash',
      'transfer',
      'check',
      'bill_of_exchange',
      'card',
      'credit',
      'wafacash',
      'cashplus',
      'chaabicash',
      'baridcash',
      'damancash',
      'other',
    ]);
    const validPayments = new Set([...validSplitPayments, 'mixed']);
    const paymentMethod =
      typeof body.paymentMethod === 'string' && validPayments.has(body.paymentMethod)
        ? body.paymentMethod
        : existingPurchase.payment_method;
    const cleanBreakdown: PosPaymentSplit[] =
      paymentMethod === 'mixed' && Array.isArray(body.paymentBreakdown)
        ? body.paymentBreakdown
            .filter(
              (entry) =>
                entry &&
                typeof entry.method === 'string' &&
                validSplitPayments.has(entry.method) &&
                Number(entry.amount) > 0
            )
            .map((entry) => ({
              method: String(entry.method) as PosPaymentSplit['method'],
              amount: Math.round(Number(entry.amount) * 100) / 100,
            }))
        : [];
    if (paymentMethod === 'mixed' && cleanBreakdown.length < 2) {
      res.status(400).json({ error: 'MIXED_PAYMENT_MIN_TWO_REQUIRED' });
      return;
    }
    const sanitizedCard =
      paymentMethod === 'card'
        ? sanitizeCardDetailsServer(body.cardDetails) || parseCardDetailsJsonServer(existingPurchase.card_details_json)
        : undefined;
    if (paymentMethod === 'card' && !isCardDetailsAcceptedServer(sanitizedCard)) {
      res.status(400).json({ error: 'CARD_PAYMENT_REQUIRED' });
      return;
    }
    const creditFromMixed =
      paymentMethod === 'mixed'
        ? Math.round(
            cleanBreakdown
              .filter((b) => b.method === 'credit')
              .reduce((s, b) => s + b.amount, 0) * 100
          ) / 100
        : 0;
    const creditAmount =
      paymentMethod === 'credit'
        ? totalPrice
        : paymentMethod === 'mixed'
          ? Math.min(
              totalPrice,
              Math.max(creditFromMixed, Math.max(0, Math.round(toNumber(body.creditAmount, 0) * 100) / 100))
            )
          : Math.min(totalPrice, Math.max(0, Math.round(toNumber(body.creditAmount, 0) * 100) / 100));
    const now = new Date().toISOString();
    const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
    const notesStr = typeof body.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE customer_purchases SET
          product_id = ?, product_code = ?, product_name = ?,
          quantity = ?, unit_price = ?, total_price = ?, credit_amount = ?,
          purchase_date = ?, payment_method = ?, payment_breakdown_json = ?,
          payment_instruments_json = ?, card_details_json = ?, notes = ?
         WHERE id = ? AND customer_id = ?`
      ).run(
        typeof body.productId === 'string' ? body.productId.trim() : '',
        typeof body.productCode === 'string' ? body.productCode.trim() : '',
        productName,
        qty,
        unitPrice,
        totalPrice,
        creditAmount,
        purchaseDate,
        paymentMethod,
        JSON.stringify(cleanBreakdown),
        JSON.stringify(explicitInsts),
        JSON.stringify(sanitizedCard || {}),
        notesStr,
        req.params.purchaseId,
        req.params.id
      );

      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'customer_purchase',
        sourceId: req.params.purchaseId,
        direction: 'incoming',
        partyRole: 'client',
        invoiceNumber: typeof body.productCode === 'string' && body.productCode.trim() ? body.productCode.trim() : productName,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        defaultDate: purchaseDate,
        notes: notesStr || productName,
        paymentMethod,
        paymentBreakdown: cleanBreakdown,
        totalAmountMad: totalPrice,
        explicitInstruments: explicitInsts,
        includeCard: false,
        now,
      });

      db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    });
    tx();

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow;
    res.json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.delete('/api/customers/:id/purchases/:purchaseId', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT id FROM customer_purchases WHERE id = ? AND customer_id = ?')
      .get(req.params.purchaseId, req.params.id) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Purchase record not found' });
      return;
    }

    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM customer_purchases WHERE id = ? AND customer_id = ?').run(
        req.params.purchaseId,
        req.params.id
      );
      deleteLinkedPaymentInstrumentsOnServer('customer_purchase', req.params.purchaseId, now);
      db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    });
    tx();
    appendServerTombstone('customer_purchases', req.params.purchaseId, now);

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow;
    res.json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.post('/api/customers/:id/credit-transactions', (req: Request, res: Response) => {
    const customer = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow | undefined;
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const body = req.body as {
      txType?: string;
      amount?: number;
      txDate?: string;
      paymentMethod?: string;
      paymentInstruments?: unknown;
      reference?: string;
      notes?: string;
    };
    const txType = body?.txType === 'repayment' ? 'repayment' : 'loan';
    const amount = Math.round(toNumber(body?.amount, 0) * 100) / 100;
    if (!(amount > 0)) {
      res.status(400).json({ error: 'Valid amount greater than 0 is required' });
      return;
    }

    const now = new Date().toISOString();
    const txDate =
      typeof body.txDate === 'string' && body.txDate.trim()
        ? body.txDate.trim().slice(0, 30)
        : now.slice(0, 10);
    const validPayments = new Set([
      'cash',
      'transfer',
      'check',
      'bill_of_exchange',
      'card',
      'credit',
      'wafacash',
      'cashplus',
      'chaabicash',
      'baridcash',
      'damancash',
      'other',
    ]);
    const paymentMethod =
      typeof body.paymentMethod === 'string' && validPayments.has(body.paymentMethod)
        ? body.paymentMethod
        : 'cash';

    const creditTxId = crypto.randomUUID();
    const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
    const refStr = typeof body.reference === 'string' ? body.reference.trim().slice(0, 140) : '';
    const notesStr = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO customer_credit_transactions (
          id, customer_id, tx_type, amount, tx_date, payment_method, payment_instruments_json, reference, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        creditTxId,
        customer.id,
        txType,
        amount,
        txDate,
        paymentMethod,
        JSON.stringify(explicitInsts),
        refStr,
        notesStr,
        now
      );
      stampAudit('customer_credit_transactions', creditTxId);

      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'customer_credit_tx',
        sourceId: creditTxId,
        direction: 'incoming',
        partyRole: 'client',
        invoiceNumber: refStr || `${txType === 'repayment' ? 'Remboursement' : 'Crédit'} ${customer.code}`,
        blNumber: refStr,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        defaultDate: txDate,
        notes: notesStr || refStr,
        paymentMethod,
        totalAmountMad: amount,
        explicitInstruments: explicitInsts,
        includeCard: false,
        now,
      });

      db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, customer.id);
    });
    tx();

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(customer.id) as CustomerRow;
    res.status(201).json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.delete('/api/customers/:id/credit-transactions/:txId', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT id FROM customer_credit_transactions WHERE id = ? AND customer_id = ?')
      .get(req.params.txId, req.params.id) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Credit transaction not found' });
      return;
    }

    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM customer_credit_transactions WHERE id = ? AND customer_id = ?').run(
        req.params.txId,
        req.params.id
      );
      deleteLinkedPaymentInstrumentsOnServer('customer_credit_tx', req.params.txId, now);
      db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    });
    tx();
    appendServerTombstone('customer_credit_transactions', req.params.txId, now);

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow;
    res.json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.post('/api/customers/:id/gallery', async (req: Request, res: Response) => {
    const body = req.body as {
      items?: Array<{
        title?: string;
        source?: string;
        sourceUrl?: string;
        imageData?: string;
        imageUrl?: string;
      }>;
      title?: string;
      source?: string;
      sourceUrl?: string;
      imageData?: string;
      imageUrl?: string;
      customerSnapshot?: {
        code?: string;
        name?: string;
        phone?: string;
        address?: string;
        city?: string;
        category?: string;
        notes?: string;
        facebookUrl?: string;
        instagramUrl?: string;
        websiteUrl?: string;
      };
    };

    let customer = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow | undefined;
    if (!customer && typeof body?.customerSnapshot?.name === 'string' && body.customerSnapshot.name.trim()) {
      const snap = body.customerSnapshot;
      const snapName = snap.name!.trim();
      const nowSnap = new Date().toISOString();
      const validCategories = new Set(['seller', 'hobbyist', 'regular', 'other']);
      const snapCategory =
        typeof snap.category === 'string' && validCategories.has(snap.category)
          ? snap.category
          : 'regular';
      const snapCode =
        typeof snap.code === 'string' && snap.code.trim()
          ? snap.code.trim()
          : generateNextCustomerCode();
      db.prepare(
        `INSERT OR IGNORE INTO customers (
          id, code, name, phone, address, city, category, notes, facebook_url, instagram_url, website_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        req.params.id,
        snapCode,
        snapName,
        (snap.phone || '').trim(),
        (snap.address || '').trim(),
        (snap.city || '').trim(),
        snapCategory,
        (snap.notes || '').trim(),
        (snap.facebookUrl || '').trim().slice(0, 240),
        (snap.instagramUrl || '').trim().slice(0, 240),
        (snap.websiteUrl || '').trim().slice(0, 240),
        nowSnap,
        nowSnap
      );
      customer = db
        .prepare('SELECT * FROM customers WHERE id = ?')
        .get(req.params.id) as CustomerRow | undefined;
    }
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const rawItems = Array.isArray(body?.items)
      ? body.items
      : body?.imageData || body?.imageUrl
        ? [body]
        : [];

    if (rawItems.length === 0) {
      res.status(400).json({ error: 'No images provided' });
      return;
    }

    const validSources = new Set(['facebook', 'instagram', 'website', 'upload']);
    const insertStmt = db.prepare(
      `INSERT INTO customer_gallery (id, customer_id, title, source, source_url, image_data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    let addedCount = 0;
    const now = new Date().toISOString();

    for (const item of rawItems.slice(0, 20)) {
      const source =
        typeof item.source === 'string' && validSources.has(item.source) ? item.source : 'upload';
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 140) : '';
      const sourceUrl = typeof item.sourceUrl === 'string' ? item.sourceUrl.trim().slice(0, 500) : '';

      let finalImageData = '';
      if (
        typeof item.imageData === 'string' &&
        (item.imageData.startsWith('data:image/') || item.imageData.startsWith('data:video/')) &&
        item.imageData.length <=
          (item.imageData.startsWith('data:video/') ? 85 * 1024 * 1024 : 8 * 1024 * 1024)
      ) {
        finalImageData = item.imageData;
      } else if (typeof item.imageUrl === 'string' && item.imageUrl.trim()) {
        const downloaded = await fetchRemoteImageAsDataUrl(item.imageUrl.trim(), sourceUrl || undefined, 64);
        if (downloaded) {
          finalImageData = downloaded.dataUrl;
        }
      }

      if (!finalImageData) continue;

      insertStmt.run(
        crypto.randomUUID(),
        customer.id,
        title || customer.name,
        source,
        sourceUrl || (typeof item.imageUrl === 'string' ? item.imageUrl.trim().slice(0, 500) : ''),
        finalImageData,
        now
      );
      addedCount += 1;
    }

    if (addedCount === 0) {
      res.status(400).json({ error: 'No valid images could be saved' });
      return;
    }

    db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, customer.id);
    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(customer.id) as CustomerRow;
    res.status(201).json({
      customer: mapCustomersWithPurchases([updated])[0],
      addedCount,
      summary: getCustomerSummary(),
    });
  });

  app.delete('/api/customers/:id/gallery/:imageId', (req: Request, res: Response) => {
    const result = db
      .prepare('DELETE FROM customer_gallery WHERE id = ? AND customer_id = ?')
      .run(req.params.imageId, req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Gallery image not found' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    appendServerTombstone('customer_gallery', req.params.imageId, now);

    const updated = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(req.params.id) as CustomerRow;
    res.json({
      customer: mapCustomersWithPurchases([updated])[0],
      summary: getCustomerSummary(),
    });
  });

  app.get('/api/export/customers/excel', async (req: Request, res: Response) => {
    const lang =
      req.query.lang === 'ar'
        ? 'ar'
        : req.query.lang === 'en'
        ? 'en'
        : req.query.lang === 'es'
        ? 'es'
        : 'fr';
    const customerId = typeof req.query.customerId === 'string' ? req.query.customerId.trim() : '';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';

    const settingsRow = db.prepare("SELECT value FROM shop_settings WHERE key = 'currency'").get() as
      | { value: string }
      | undefined;
    const currency = settingsRow?.value || 'MAD';
    const rates = await getActiveRatesFromMad();

    const rows = customerId
      ? (db.prepare('SELECT * FROM customers WHERE id = ?').all(customerId) as CustomerRow[])
      : (db.prepare('SELECT * FROM customers ORDER BY code ASC').all() as CustomerRow[]);

    const customers = mapCustomersWithPurchases(rows).map((cust) => ({
      ...cust,
      purchases: cust.purchases.filter((p) => {
        if (startDate && p.purchaseDate < startDate) return false;
        if (endDate && p.purchaseDate > endDate) return false;
        return true;
      }),
    }));

    const catLabel = (cat: string) => {
      if (lang === 'ar') {
        if (cat === 'seller') return 'بائع / تاجر';
        if (cat === 'hobbyist') return 'هاوٍ / جامع تحف';
        if (cat === 'regular') return 'عميل دائم';
        return 'أخرى';
      }
      if (lang === 'en') {
        if (cat === 'seller') return 'Seller / Reseller';
        if (cat === 'hobbyist') return 'Hobbyist / Collector';
        if (cat === 'regular') return 'Regular customer';
        return 'Other';
      }
      if (lang === 'es') {
        if (cat === 'seller') return 'Vendedor / Revendedor';
        if (cat === 'hobbyist') return 'Coleccionista / Aficionado';
        if (cat === 'regular') return 'Cliente habitual';
        return 'Otro';
      }
      if (cat === 'seller') return 'Vendeur / Revendeur';
      if (cat === 'hobbyist') return 'Amateur / Collectionneur';
      if (cat === 'regular') return 'Client régulier';
      return 'Autre';
    };

    const payLabel = (method: string) => {
      if (lang === 'ar') {
        if (method === 'cash') return 'نقداً';
        if (method === 'transfer') return 'تحويل بنكي';
        if (method === 'check') return 'شيك';
        if (method === 'card') return 'بطاقة بنكية';
        return 'أخرى';
      }
      if (lang === 'en') {
        if (method === 'cash') return 'Cash';
        if (method === 'transfer') return 'Bank transfer';
        if (method === 'check') return 'Check';
        if (method === 'card') return 'Credit card';
        return 'Other';
      }
      if (lang === 'es') {
        if (method === 'cash') return 'Efectivo';
        if (method === 'transfer') return 'Transferencia';
        if (method === 'check') return 'Cheque';
        if (method === 'card') return 'Tarjeta bancaria';
        return 'Otro';
      }
      if (method === 'cash') return 'Espèces';
      if (method === 'transfer') return 'Virement';
      if (method === 'check') return 'Chèque';
      if (method === 'card') return 'Carte bancaire';
      return 'Autre';
    };

    const profileHeaders =
      lang === 'ar'
        ? [
            'رمز العميل',
            'الاسم الكامل',
            'الفئة',
            'رقم الهاتف',
            'المدينة',
            'العنوان',
            'فيسبوك',
            'إنستغرام',
            'الموقع الإلكتروني',
            'عدد المشتريات',
            `إجمالي المشتريات (${currency})`,
            'آخر شراء',
            'ملاحظات',
          ]
        : lang === 'en'
        ? [
            'Customer Code',
            'Full Name',
            'Category',
            'Phone',
            'City',
            'Address',
            'Facebook',
            'Instagram',
            'Website',
            'Purchases Count',
            `Total Spent (${currency})`,
            'Last Purchase',
            'Notes',
          ]
        : lang === 'es'
        ? [
            'Código Cliente',
            'Nombre completo',
            'Categoría',
            'Teléfono',
            'Ciudad',
            'Dirección',
            'Facebook',
            'Instagram',
            'Sitio web',
            'N.º de compras',
            `Total gastado (${currency})`,
            'Última compra',
            'Notas',
          ]
        : [
            'Code Client',
            'Nom complet',
            'Catégorie',
            'Téléphone',
            'Ville',
            'Adresse',
            'Facebook',
            'Instagram',
            'Site web',
            "Nb d'achats",
            `Total acheté (${currency})`,
            'Dernier achat',
            'Notes',
          ];

    const profileRows: Array<Array<string | number>> = [profileHeaders];
    let grandPurchasesCount = 0;
    let grandRevenueMad = 0;

    for (const cust of customers) {
      const totalMad = cust.purchases.reduce((sum, p) => sum + (Number(p.totalPrice) || 0), 0);
      const lastDate =
        cust.purchases
          .map((p) => p.purchaseDate)
          .filter(Boolean)
          .sort()
          .pop() || '';
      grandPurchasesCount += cust.purchases.length;
      grandRevenueMad += totalMad;

      profileRows.push([
        cust.code,
        cust.name,
        catLabel(cust.category),
        cust.phone || '',
        cust.city || '',
        cust.address || '',
        cust.facebookUrl || '',
        cust.instagramUrl || '',
        cust.websiteUrl || '',
        cust.purchases.length,
        convertServerAmountFromMad(totalMad, currency, rates),
        lastDate,
        cust.notes || '',
      ]);
    }

    profileRows.push([
      lang === 'ar' ? 'المجموع' : 'TOTAL',
      lang === 'ar'
        ? `${customers.length} عملاء`
        : lang === 'en'
        ? `${customers.length} customer(s)`
        : lang === 'es'
        ? `${customers.length} cliente(s)`
        : `${customers.length} client(s)`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      grandPurchasesCount,
      convertServerAmountFromMad(grandRevenueMad, currency, rates),
      '',
      '',
    ]);

    const purchaseHeaders =
      lang === 'ar'
        ? [
            'رمز العميل',
            'اسم العميل',
            'رقم الهاتف',
            'المدينة',
            'الفئة',
            'تاريخ الشراء',
            'رمز المنتج',
            'اسم المنتج',
            'الكمية',
            `سعر الوحدة (${currency})`,
            `المجموع (${currency})`,
            'طريقة الدفع',
            'تفاصيل',
          ]
        : lang === 'en'
        ? [
            'Customer Code',
            'Customer Name',
            'Phone',
            'City',
            'Category',
            'Purchase Date',
            'Product Code',
            'Product Name',
            'Quantity',
            `Unit Price (${currency})`,
            `Total (${currency})`,
            'Payment',
            'Details',
          ]
        : lang === 'es'
        ? [
            'Código Cliente',
            'Nombre Cliente',
            'Teléfono',
            'Ciudad',
            'Categoría',
            'Fecha de compra',
            'Código Producto',
            'Nombre Producto',
            'Cantidad',
            `Precio unitario (${currency})`,
            `Total (${currency})`,
            'Pago',
            'Detalles',
          ]
        : [
            'Code Client',
            'Nom Client',
            'Téléphone',
            'Ville',
            'Catégorie',
            "Date d'achat",
            'Code Produit',
            'Nom Produit',
            'Quantité',
            `Prix unitaire (${currency})`,
            `Total (${currency})`,
            'Paiement',
            'Détails',
          ];

    const purchaseRows: Array<Array<string | number>> = [purchaseHeaders];
    let totalQty = 0;
    let totalPurchasesMad = 0;

    for (const cust of customers) {
      for (const p of cust.purchases) {
        totalQty += Number(p.quantity) || 0;
        totalPurchasesMad += Number(p.totalPrice) || 0;
        purchaseRows.push([
          cust.code,
          cust.name,
          cust.phone || '',
          cust.city || '',
          catLabel(cust.category),
          p.purchaseDate,
          p.productCode || '',
          p.productName,
          p.quantity,
          convertServerAmountFromMad(p.unitPrice, currency, rates),
          convertServerAmountFromMad(p.totalPrice, currency, rates),
          payLabel(p.paymentMethod),
          p.notes || '',
        ]);
      }
    }

    purchaseRows.push([
      lang === 'ar' ? 'المجموع' : 'TOTAL',
      '',
      '',
      '',
      '',
      '',
      '',
      lang === 'ar'
        ? `${grandPurchasesCount} عمليات`
        : lang === 'en'
        ? `${grandPurchasesCount} purchase(s)`
        : lang === 'es'
        ? `${grandPurchasesCount} compra(s)`
        : `${grandPurchasesCount} achat(s)`,
      totalQty,
      '',
      convertServerAmountFromMad(totalPurchasesMad, currency, rates),
      '',
      '',
    ]);

    const workbook = XLSX.utils.book_new();
    if (lang === 'ar') {
      workbook.Workbook = { Views: [{ RTL: true }] };
    }

    const profileSheet = XLSX.utils.aoa_to_sheet(profileRows);
    profileSheet['!cols'] = [
      { wch: 13 },
      { wch: 24 },
      { wch: 22 },
      { wch: 18 },
      { wch: 16 },
      { wch: 30 },
      { wch: 24 },
      { wch: 22 },
      { wch: 26 },
      { wch: 14 },
      { wch: 20 },
      { wch: 14 },
      { wch: 30 },
    ];

    const purchaseSheet = XLSX.utils.aoa_to_sheet(purchaseRows);
    purchaseSheet['!cols'] = [
      { wch: 13 },
      { wch: 22 },
      { wch: 18 },
      { wch: 15 },
      { wch: 20 },
      { wch: 14 },
      { wch: 13 },
      { wch: 28 },
      { wch: 10 },
      { wch: 18 },
      { wch: 18 },
      { wch: 16 },
      { wch: 28 },
    ];

    XLSX.utils.book_append_sheet(
      workbook,
      profileSheet,
      lang === 'ar' ? 'ملفات العملاء' : lang === 'en' ? 'Customer Profiles' : lang === 'es' ? 'Fichas Clientes' : 'Profils Clients'
    );
    XLSX.utils.book_append_sheet(
      workbook,
      purchaseSheet,
      lang === 'ar' ? 'سجل المشتريات' : lang === 'en' ? 'Purchase History' : lang === 'es' ? 'Historial Compras' : 'Historique Achats'
    );

    const raw = XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx',
      compression: true,
    }) as Buffer;
    const buffer = Buffer.from(raw);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileLabel = customers.length === 1 && customerId ? customers[0].code.toLowerCase() : 'tous';

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="clients-achats-${fileLabel}-${dateStamp}.xlsx"`
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  });

  // Warehouse Routes
  app.get('/api/warehouses', (_req: Request, res: Response) => {
    ensureDefaultWarehouse();
    const rows = db
      .prepare('SELECT * FROM warehouses ORDER BY is_default DESC, created_at ASC')
      .all() as WarehouseRow[];
    res.json({ warehouses: rows.map(mapWarehouseRow) });
  });

  app.post('/api/warehouses', (req: Request, res: Response) => {
    const body = req.body as {
      name?: string;
      location?: string;
      address?: string;
      phone?: string;
      managerName?: string;
      notes?: string;
      isDefault?: boolean;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Warehouse name is required' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const code = generateNextWarehouseCode();
    const isDefault = Boolean(body.isDefault) ? 1 : 0;

    const tx = db.transaction(() => {
      if (isDefault) {
        db.prepare('UPDATE warehouses SET is_default = 0').run();
      }
      db.prepare(
        `INSERT INTO warehouses (
          id, code, name, location, address, phone, manager_name, notes, is_default, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        code,
        name,
        typeof body.location === 'string' ? body.location.trim() : '',
        typeof body.address === 'string' ? body.address.trim() : '',
        typeof body.phone === 'string' ? body.phone.trim() : '',
        typeof body.managerName === 'string' ? body.managerName.trim() : '',
        typeof body.notes === 'string' ? body.notes.trim() : '',
        isDefault,
        now,
        now
      );
    });
    tx();

    const row = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id) as WarehouseRow;
    res.status(201).json({ warehouse: mapWarehouseRow(row) });
  });

  app.put('/api/warehouses/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM warehouses WHERE id = ?')
      .get(req.params.id) as WarehouseRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Warehouse not found' });
      return;
    }

    const body = req.body as {
      name?: string;
      location?: string;
      address?: string;
      phone?: string;
      managerName?: string;
      notes?: string;
      isDefault?: boolean;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Warehouse name is required' });
      return;
    }

    const now = new Date().toISOString();
    const isDefault = body.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.is_default;

    const tx = db.transaction(() => {
      if (isDefault) {
        db.prepare('UPDATE warehouses SET is_default = 0').run();
      }
      db.prepare(
        `UPDATE warehouses SET
          name = ?, location = ?, address = ?, phone = ?, manager_name = ?, notes = ?, is_default = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        name,
        typeof body.location === 'string' ? body.location.trim() : '',
        typeof body.address === 'string' ? body.address.trim() : '',
        typeof body.phone === 'string' ? body.phone.trim() : '',
        typeof body.managerName === 'string' ? body.managerName.trim() : '',
        typeof body.notes === 'string' ? body.notes.trim() : '',
        isDefault,
        now,
        req.params.id
      );
      db.prepare('UPDATE products SET warehouse_name = ? WHERE warehouse_id = ?').run(name, req.params.id);
    });
    tx();

    const updated = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(req.params.id) as WarehouseRow;
    res.json({ warehouse: mapWarehouseRow(updated) });
  });

  app.delete('/api/warehouses/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM warehouses WHERE id = ?')
      .get(req.params.id) as WarehouseRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Warehouse not found' });
      return;
    }
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM warehouses WHERE id = ?').run(req.params.id);
      const def = ensureDefaultWarehouse();
      db.prepare('UPDATE products SET warehouse_id = ?, warehouse_name = ? WHERE warehouse_id = ?').run(
        def.id,
        def.name,
        req.params.id
      );
    });
    tx();
    appendServerTombstone('warehouses', req.params.id);
    res.json({ ok: true });
  });

  // Supplier Management Routes
  app.get('/api/suppliers', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    let rows: SupplierRow[];
    if (q && category && category !== 'all') {
      const pattern = `%${q}%`;
      rows = db
        .prepare(
          `SELECT DISTINCT s.* FROM suppliers s
           LEFT JOIN supplier_purchases sp ON sp.supplier_id = s.id
           WHERE s.category = ?
             AND (
               s.name LIKE ? COLLATE NOCASE
               OR s.code LIKE ? COLLATE NOCASE
               OR s.phone LIKE ? COLLATE NOCASE
               OR s.city LIKE ? COLLATE NOCASE
               OR s.address LIKE ? COLLATE NOCASE
               OR sp.product_name LIKE ? COLLATE NOCASE
               OR sp.product_code LIKE ? COLLATE NOCASE
             )
           ORDER BY s.created_at DESC`
        )
        .all(category, pattern, pattern, pattern, pattern, pattern, pattern, pattern) as SupplierRow[];
    } else if (q) {
      const pattern = `%${q}%`;
      rows = db
        .prepare(
          `SELECT DISTINCT s.* FROM suppliers s
           LEFT JOIN supplier_purchases sp ON sp.supplier_id = s.id
           WHERE s.name LIKE ? COLLATE NOCASE
              OR s.code LIKE ? COLLATE NOCASE
              OR s.phone LIKE ? COLLATE NOCASE
              OR s.city LIKE ? COLLATE NOCASE
              OR s.address LIKE ? COLLATE NOCASE
              OR sp.product_name LIKE ? COLLATE NOCASE
              OR sp.product_code LIKE ? COLLATE NOCASE
           ORDER BY s.created_at DESC`
        )
        .all(pattern, pattern, pattern, pattern, pattern, pattern, pattern) as SupplierRow[];
    } else if (category && category !== 'all') {
      rows = db
        .prepare('SELECT * FROM suppliers WHERE category = ? ORDER BY created_at DESC')
        .all(category) as SupplierRow[];
    } else {
      rows = db.prepare('SELECT * FROM suppliers ORDER BY created_at DESC').all() as SupplierRow[];
    }

    res.json({
      suppliers: mapSuppliersWithPurchases(rows),
      summary: getSupplierSummary(),
    });
  });

  app.post('/api/suppliers', (req: Request, res: Response) => {
    const body = req.body as {
      name?: string;
      phone?: string;
      address?: string;
      city?: string;
      category?: string;
      notes?: string;
      facebookUrl?: string;
      instagramUrl?: string;
      websiteUrl?: string;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Supplier name is required' });
      return;
    }

    const validCategories = new Set(['artisan', 'wholesaler', 'collector', 'other']);
    const category =
      typeof body.category === 'string' && validCategories.has(body.category) ? body.category : 'artisan';
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const code = generateNextSupplierCode();

    db.prepare(
      `INSERT INTO suppliers (
        id, code, name, phone, address, city, category, notes, facebook_url, instagram_url, website_url, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      code,
      name,
      typeof body.phone === 'string' ? body.phone.trim() : '',
      typeof body.address === 'string' ? body.address.trim() : '',
      typeof body.city === 'string' ? body.city.trim() : '',
      category,
      typeof body.notes === 'string' ? body.notes.trim() : '',
      typeof body.facebookUrl === 'string' ? body.facebookUrl.trim().slice(0, 240) : '',
      typeof body.instagramUrl === 'string' ? body.instagramUrl.trim().slice(0, 240) : '',
      typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 240) : '',
      now,
      now
    );

    const row = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as SupplierRow;
    res.status(201).json({
      supplier: mapSuppliersWithPurchases([row])[0],
      summary: getSupplierSummary(),
    });
  });

  app.put('/api/suppliers/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM suppliers WHERE id = ?')
      .get(req.params.id) as SupplierRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }

    const body = req.body as {
      name?: string;
      phone?: string;
      address?: string;
      city?: string;
      category?: string;
      notes?: string;
      facebookUrl?: string;
      instagramUrl?: string;
      websiteUrl?: string;
    };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'Supplier name is required' });
      return;
    }

    const validCategories = new Set(['artisan', 'wholesaler', 'collector', 'other']);
    const category =
      typeof body.category === 'string' && validCategories.has(body.category)
        ? body.category
        : existing.category;
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE suppliers SET
          name = ?, phone = ?, address = ?, city = ?, category = ?, notes = ?, facebook_url = ?, instagram_url = ?, website_url = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        name,
        typeof body.phone === 'string' ? body.phone.trim() : '',
        typeof body.address === 'string' ? body.address.trim() : '',
        typeof body.city === 'string' ? body.city.trim() : '',
        category,
        typeof body.notes === 'string' ? body.notes.trim() : '',
        typeof body.facebookUrl === 'string' ? body.facebookUrl.trim().slice(0, 240) : '',
        typeof body.instagramUrl === 'string' ? body.instagramUrl.trim().slice(0, 240) : '',
        typeof body.websiteUrl === 'string' ? body.websiteUrl.trim().slice(0, 240) : '',
        now,
        req.params.id
      );
      db.prepare('UPDATE products SET supplier = ? WHERE supplier_id = ?').run(name, req.params.id);
    });
    tx();

    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id) as SupplierRow;
    res.json({
      supplier: mapSuppliersWithPurchases([updated])[0],
      summary: getSupplierSummary(),
    });
  });

  app.delete('/api/suppliers/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT id FROM suppliers WHERE id = ?').get(req.params.id) as
      | { id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    const now = new Date().toISOString();
    const purchaseIds = (
      db.prepare('SELECT id FROM supplier_purchases WHERE supplier_id = ?').all(req.params.id) as Array<{ id: string }>
    ).map((r) => r.id);
    const tx = db.transaction(() => {
      for (const pid of purchaseIds) {
        deleteLinkedPaymentInstrumentsOnServer('supplier_purchase', pid, now);
        appendServerTombstone('supplier_purchases', pid, now);
      }
      db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
    });
    tx();
    appendServerTombstone('suppliers', req.params.id, now);
    res.json({ ok: true, summary: getSupplierSummary() });
  });

  app.post('/api/suppliers/:id/purchases', (req: Request, res: Response) => {
    const supplier = db
      .prepare('SELECT * FROM suppliers WHERE id = ?')
      .get(req.params.id) as SupplierRow | undefined;
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }

    const body = req.body as {
      productId?: string;
      productCode?: string;
      productName?: string;
      category?: string;
      warehouseId?: string;
      warehouseName?: string;
      quantity?: number;
      unitCost?: number;
      purchaseDate?: string;
      paymentMethod?: string;
      paymentBreakdown?: Array<{ method?: string; amount?: number; transferDetails?: unknown }>;
      paymentDetails?: unknown;
      paymentInstruments?: unknown;
      notes?: string;
    };
    const productName = typeof body?.productName === 'string' ? body.productName.trim() : '';
    if (!productName) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const qty = Math.max(1, toInt(body.quantity, 1));
    const unitCost = toNumber(body.unitCost, 0);
    const totalCost = Math.round(qty * unitCost * 100) / 100;
    const purchaseDate =
      typeof body.purchaseDate === 'string' && body.purchaseDate.trim()
        ? body.purchaseDate.trim()
        : now.slice(0, 10);
    const validSplitPayments = new Set([
      'cash',
      'wafacash',
      'cashplus',
      'chaabicash',
      'baridcash',
      'damancash',
      'transfer',
      'check',
      'bill_of_exchange',
      'card',
      'credit',
      'other',
    ]);
    const validPayments = new Set([...validSplitPayments, 'mixed']);
    const paymentMethod =
      typeof body.paymentMethod === 'string' && validPayments.has(body.paymentMethod)
        ? body.paymentMethod
        : 'cash';

    const cleanBreakdown: PosPaymentSplit[] =
      paymentMethod === 'mixed' && Array.isArray(body.paymentBreakdown)
        ? body.paymentBreakdown
            .filter(
              (entry) =>
                entry &&
                typeof entry.method === 'string' &&
                validSplitPayments.has(entry.method) &&
                Number(entry.amount) > 0
            )
            .map((entry) => {
              const methodStr = String(entry.method);
              const td = SERVER_TRANSFER_OR_AGENCY_METHODS.has(methodStr)
                ? sanitizeServerPaymentDetails(entry.transferDetails, methodStr)
                : undefined;
              return {
                method: methodStr as PosPaymentSplit['method'],
                amount: Math.round(Number(entry.amount) * 100) / 100,
                ...(td ? { transferDetails: td } : {}),
              };
            })
        : [];

    if (paymentMethod === 'mixed') {
      if (cleanBreakdown.length < 2) {
        res.status(400).json({ error: 'MIXED_PAYMENT_MIN_TWO_REQUIRED' });
        return;
      }
      for (const sp of cleanBreakdown) {
        if (
          SERVER_TRANSFER_OR_AGENCY_METHODS.has(sp.method) &&
          !isServerTransferDetailsComplete(sp.transferDetails)
        ) {
          res.status(400).json({ error: 'TRANSFER_DETAILS_REQUIRED', method: sp.method });
          return;
        }
      }
    } else if (SERVER_TRANSFER_OR_AGENCY_METHODS.has(paymentMethod)) {
      const singleDetails = sanitizeServerPaymentDetails(body.paymentDetails, paymentMethod);
      if (!isServerTransferDetailsComplete(singleDetails)) {
        res.status(400).json({ error: 'TRANSFER_DETAILS_REQUIRED', method: paymentMethod });
        return;
      }
    }

    const sanitizedPaymentDetails =
      paymentMethod === 'mixed'
        ? sanitizeServerPaymentDetails(body.paymentDetails) ||
          cleanBreakdown.find((sp) => sp.transferDetails)?.transferDetails
        : SERVER_TRANSFER_OR_AGENCY_METHODS.has(paymentMethod)
        ? sanitizeServerPaymentDetails(body.paymentDetails, paymentMethod)
        : undefined;

    const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
    const notesStr = typeof body.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO supplier_purchases (
          id, supplier_id, product_id, product_code, product_name,
          category, warehouse_id, warehouse_name,
          quantity, unit_cost, total_cost, purchase_date, payment_method,
          payment_breakdown_json, payment_details_json, payment_instruments_json, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        supplier.id,
        typeof body.productId === 'string' ? body.productId.trim() : '',
        typeof body.productCode === 'string' ? body.productCode.trim() : '',
        productName,
        typeof body.category === 'string' ? body.category.trim() : '',
        typeof body.warehouseId === 'string' ? body.warehouseId.trim() : '',
        typeof body.warehouseName === 'string' ? body.warehouseName.trim() : '',
        qty,
        unitCost,
        totalCost,
        purchaseDate,
        paymentMethod,
        JSON.stringify(cleanBreakdown),
        sanitizedPaymentDetails ? JSON.stringify(sanitizedPaymentDetails) : '',
        JSON.stringify(explicitInsts),
        notesStr,
        now
      );
      stampAudit('supplier_purchases', id);

      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'supplier_purchase',
        sourceId: id,
        direction: 'outgoing',
        partyRole: 'administration',
        invoiceNumber: typeof body.productCode === 'string' && body.productCode.trim() ? body.productCode.trim() : productName,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierPhone: supplier.phone || '',
        defaultDate: purchaseDate,
        notes: notesStr || `Achat fournisseur · ${productName}`,
        paymentMethod,
        paymentBreakdown: cleanBreakdown,
        totalAmountMad: totalCost,
        explicitInstruments: explicitInsts,
        includeCard: false,
        now,
      });

      db.prepare('UPDATE suppliers SET updated_at = ? WHERE id = ?').run(now, supplier.id);
    });
    tx();

    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplier.id) as SupplierRow;
    res.status(201).json({
      supplier: mapSuppliersWithPurchases([updated])[0],
      summary: getSupplierSummary(),
    });
  });

  app.put('/api/suppliers/:id/purchases/:purchaseId', (req: Request, res: Response) => {
    const supplier = db
      .prepare('SELECT * FROM suppliers WHERE id = ?')
      .get(req.params.id) as SupplierRow | undefined;
    const existing = db
      .prepare('SELECT * FROM supplier_purchases WHERE id = ? AND supplier_id = ?')
      .get(req.params.purchaseId, req.params.id) as SupplierPurchaseRow | undefined;
    if (!supplier || !existing) {
      res.status(404).json({ error: 'Purchase record not found' });
      return;
    }

    const body = req.body as {
      productId?: string;
      productCode?: string;
      productName?: string;
      category?: string;
      warehouseId?: string;
      warehouseName?: string;
      quantity?: number;
      unitCost?: number;
      purchaseDate?: string;
      paymentMethod?: string;
      paymentBreakdown?: Array<{ method?: string; amount?: number; transferDetails?: unknown }>;
      paymentDetails?: unknown;
      paymentInstruments?: unknown;
      notes?: string;
    };
    const productName = typeof body?.productName === 'string' ? body.productName.trim() : '';
    if (!productName) {
      res.status(400).json({ error: 'Product name is required' });
      return;
    }

    const qty = Math.max(1, toInt(body.quantity, 1));
    const unitCost = toNumber(body.unitCost, 0);
    const totalCost = Math.round(qty * unitCost * 100) / 100;
    const purchaseDate =
      typeof body.purchaseDate === 'string' && body.purchaseDate.trim()
        ? body.purchaseDate.trim()
        : existing.purchase_date;
    const validSplitPayments = new Set([
      'cash',
      'wafacash',
      'cashplus',
      'chaabicash',
      'baridcash',
      'damancash',
      'transfer',
      'check',
      'bill_of_exchange',
      'card',
      'credit',
      'other',
    ]);
    const validPayments = new Set([...validSplitPayments, 'mixed']);
    const paymentMethod =
      typeof body.paymentMethod === 'string' && validPayments.has(body.paymentMethod)
        ? body.paymentMethod
        : existing.payment_method;

    const cleanBreakdown: PosPaymentSplit[] =
      paymentMethod === 'mixed' && Array.isArray(body.paymentBreakdown)
        ? body.paymentBreakdown
            .filter(
              (entry) =>
                entry &&
                typeof entry.method === 'string' &&
                validSplitPayments.has(entry.method) &&
                Number(entry.amount) > 0
            )
            .map((entry) => {
              const methodStr = String(entry.method);
              const td = SERVER_TRANSFER_OR_AGENCY_METHODS.has(methodStr)
                ? sanitizeServerPaymentDetails(entry.transferDetails, methodStr)
                : undefined;
              return {
                method: methodStr as PosPaymentSplit['method'],
                amount: Math.round(Number(entry.amount) * 100) / 100,
                ...(td ? { transferDetails: td } : {}),
              };
            })
        : [];

    if (paymentMethod === 'mixed') {
      if (cleanBreakdown.length < 2) {
        res.status(400).json({ error: 'MIXED_PAYMENT_MIN_TWO_REQUIRED' });
        return;
      }
      for (const sp of cleanBreakdown) {
        if (
          SERVER_TRANSFER_OR_AGENCY_METHODS.has(sp.method) &&
          !isServerTransferDetailsComplete(sp.transferDetails)
        ) {
          res.status(400).json({ error: 'TRANSFER_DETAILS_REQUIRED', method: sp.method });
          return;
        }
      }
    } else if (SERVER_TRANSFER_OR_AGENCY_METHODS.has(paymentMethod)) {
      const singleDetails = sanitizeServerPaymentDetails(body.paymentDetails, paymentMethod);
      if (!isServerTransferDetailsComplete(singleDetails)) {
        res.status(400).json({ error: 'TRANSFER_DETAILS_REQUIRED', method: paymentMethod });
        return;
      }
    }

    const sanitizedPaymentDetails =
      paymentMethod === 'mixed'
        ? sanitizeServerPaymentDetails(body.paymentDetails) ||
          cleanBreakdown.find((sp) => sp.transferDetails)?.transferDetails
        : SERVER_TRANSFER_OR_AGENCY_METHODS.has(paymentMethod)
        ? sanitizeServerPaymentDetails(body.paymentDetails, paymentMethod)
        : undefined;

    const now = new Date().toISOString();
    const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
    const notesStr = typeof body.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE supplier_purchases SET
          product_id = ?, product_code = ?, product_name = ?,
          category = ?, warehouse_id = ?, warehouse_name = ?,
          quantity = ?, unit_cost = ?, total_cost = ?,
          purchase_date = ?, payment_method = ?,
          payment_breakdown_json = ?, payment_details_json = ?, payment_instruments_json = ?, notes = ?
         WHERE id = ? AND supplier_id = ?`
      ).run(
        typeof body.productId === 'string' ? body.productId.trim() : '',
        typeof body.productCode === 'string' ? body.productCode.trim() : '',
        productName,
        typeof body.category === 'string' ? body.category.trim() : existing.category,
        typeof body.warehouseId === 'string' ? body.warehouseId.trim() : existing.warehouse_id,
        typeof body.warehouseName === 'string' ? body.warehouseName.trim() : existing.warehouse_name,
        qty,
        unitCost,
        totalCost,
        purchaseDate,
        paymentMethod,
        JSON.stringify(cleanBreakdown),
        sanitizedPaymentDetails ? JSON.stringify(sanitizedPaymentDetails) : '',
        JSON.stringify(explicitInsts),
        notesStr,
        req.params.purchaseId,
        req.params.id
      );

      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'supplier_purchase',
        sourceId: req.params.purchaseId,
        direction: 'outgoing',
        partyRole: 'administration',
        invoiceNumber: typeof body.productCode === 'string' && body.productCode.trim() ? body.productCode.trim() : productName,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierPhone: supplier.phone || '',
        defaultDate: purchaseDate,
        notes: notesStr || `Achat fournisseur · ${productName}`,
        paymentMethod,
        paymentBreakdown: cleanBreakdown,
        totalAmountMad: totalCost,
        explicitInstruments: explicitInsts,
        includeCard: false,
        now,
      });

      db.prepare('UPDATE suppliers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    });
    tx();

    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id) as SupplierRow;
    res.json({
      supplier: mapSuppliersWithPurchases([updated])[0],
      summary: getSupplierSummary(),
    });
  });

  app.delete('/api/suppliers/:id/purchases/:purchaseId', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT id FROM supplier_purchases WHERE id = ? AND supplier_id = ?')
      .get(req.params.purchaseId, req.params.id) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Purchase record not found' });
      return;
    }
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM supplier_purchases WHERE id = ? AND supplier_id = ?').run(
        req.params.purchaseId,
        req.params.id
      );
      deleteLinkedPaymentInstrumentsOnServer('supplier_purchase', req.params.purchaseId, now);
      db.prepare('UPDATE suppliers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    });
    tx();
    appendServerTombstone('supplier_purchases', req.params.purchaseId, now);
    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id) as SupplierRow;
    res.json({
      supplier: mapSuppliersWithPurchases([updated])[0],
      summary: getSupplierSummary(),
    });
  });

  app.post('/api/suppliers/:id/gallery', async (req: Request, res: Response) => {
    const body = req.body as {
      items?: Array<{
        title?: string;
        source?: string;
        sourceUrl?: string;
        imageData?: string;
        imageUrl?: string;
      }>;
      title?: string;
      source?: string;
      sourceUrl?: string;
      imageData?: string;
      imageUrl?: string;
    };

    const supplier = db
      .prepare('SELECT * FROM suppliers WHERE id = ?')
      .get(req.params.id) as SupplierRow | undefined;
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }

    const rawItems = Array.isArray(body?.items)
      ? body.items
      : body?.imageData || body?.imageUrl
        ? [body]
        : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'No media provided' });
      return;
    }

    const validSources = new Set(['facebook', 'instagram', 'website', 'upload']);
    const insertStmt = db.prepare(
      `INSERT INTO supplier_gallery (id, supplier_id, title, source, source_url, image_data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    let addedCount = 0;
    const now = new Date().toISOString();

    for (const item of rawItems.slice(0, 20)) {
      const source =
        typeof item.source === 'string' && validSources.has(item.source) ? item.source : 'upload';
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 140) : '';
      const sourceUrl = typeof item.sourceUrl === 'string' ? item.sourceUrl.trim().slice(0, 500) : '';

      let finalImageData = '';
      if (
        typeof item.imageData === 'string' &&
        (item.imageData.startsWith('data:image/') || item.imageData.startsWith('data:video/')) &&
        item.imageData.length <=
          (item.imageData.startsWith('data:video/') ? 85 * 1024 * 1024 : 8 * 1024 * 1024)
      ) {
        finalImageData = item.imageData;
      } else if (typeof item.imageUrl === 'string' && item.imageUrl.trim()) {
        const downloaded = await fetchRemoteImageAsDataUrl(item.imageUrl.trim(), sourceUrl || undefined, 64);
        if (downloaded) finalImageData = downloaded.dataUrl;
      }
      if (!finalImageData) continue;

      insertStmt.run(
        crypto.randomUUID(),
        supplier.id,
        title || supplier.name,
        source,
        sourceUrl || (typeof item.imageUrl === 'string' ? item.imageUrl.trim().slice(0, 500) : ''),
        finalImageData,
        now
      );
      addedCount += 1;
    }

    if (addedCount === 0) {
      res.status(400).json({ error: 'No valid media could be saved' });
      return;
    }

    db.prepare('UPDATE suppliers SET updated_at = ? WHERE id = ?').run(now, supplier.id);
    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplier.id) as SupplierRow;
    res.status(201).json({
      supplier: mapSuppliersWithPurchases([updated])[0],
      addedCount,
      summary: getSupplierSummary(),
    });
  });

  app.delete('/api/suppliers/:id/gallery/:imageId', (req: Request, res: Response) => {
    const result = db
      .prepare('DELETE FROM supplier_gallery WHERE id = ? AND supplier_id = ?')
      .run(req.params.imageId, req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Gallery item not found' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE suppliers SET updated_at = ? WHERE id = ?').run(now, req.params.id);
    appendServerTombstone('supplier_gallery', req.params.imageId, now);
    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id) as SupplierRow;
    res.json({
      supplier: mapSuppliersWithPurchases([updated])[0],
      summary: getSupplierSummary(),
    });
  });

  // Inventory Deductions & Adjustments Routes
  app.get('/api/adjustments', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM inventory_adjustments ORDER BY adjustment_date DESC, created_at DESC')
      .all() as InventoryAdjustmentRow[];
    res.json({ adjustments: rows.map(mapAdjustmentRow) });
  });

  app.post('/api/adjustments', (req: Request, res: Response) => {
    const body = req.body as {
      adjustmentType?: string;
      warehouseId?: string;
      targetWarehouseId?: string;
      productId?: string;
      quantityDelta?: number;
      supplierId?: string;
      reason?: string;
      notes?: string;
      adjustmentDate?: string;
    };

    const productId = typeof body?.productId === 'string' ? body.productId.trim() : '';
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as ProductRow | undefined;
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const validTypes = new Set(['deduction', 'restock', 'damage', 'loss', 'transfer', 'correction']);
    const adjustmentType =
      typeof body.adjustmentType === 'string' && validTypes.has(body.adjustmentType)
        ? body.adjustmentType
        : 'deduction';

    const rawDelta = Math.trunc(Number(body.quantityDelta) || 0);
    if (rawDelta === 0) {
      res.status(400).json({ error: 'Non-zero quantity delta is required' });
      return;
    }

    let signedDelta = rawDelta;
    if (adjustmentType === 'deduction' || adjustmentType === 'damage' || adjustmentType === 'loss') {
      signedDelta = -Math.abs(rawDelta);
    } else if (adjustmentType === 'restock') {
      signedDelta = Math.abs(rawDelta);
    }

    const qtyBefore = Number(product.quantity) || 0;
    const qtyAfter =
      adjustmentType === 'transfer' ? qtyBefore : Math.max(0, qtyBefore + signedDelta);
    const effectiveDelta = adjustmentType === 'transfer' ? 0 : qtyAfter - qtyBefore;

    let warehouseId = typeof body.warehouseId === 'string' && body.warehouseId.trim() ? body.warehouseId.trim() : product.warehouse_id;
    let warehouseName = product.warehouse_name || '';
    if (warehouseId) {
      const wh = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(warehouseId) as
        | { id: string; name: string }
        | undefined;
      if (wh) warehouseName = wh.name;
    }

    let targetWarehouseId = typeof body.targetWarehouseId === 'string' ? body.targetWarehouseId.trim() : '';
    let targetWarehouseName = '';
    if (adjustmentType === 'transfer' && targetWarehouseId) {
      const twh = db.prepare('SELECT id, name FROM warehouses WHERE id = ?').get(targetWarehouseId) as
        | { id: string; name: string }
        | undefined;
      if (twh) {
        targetWarehouseName = twh.name;
      } else {
        targetWarehouseId = '';
      }
    }

    let supplierId = typeof body.supplierId === 'string' && body.supplierId.trim() ? body.supplierId.trim() : product.supplier_id || '';
    let supplierName = product.supplier || '';
    if (supplierId) {
      const sup = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(supplierId) as
        | { id: string; name: string }
        | undefined;
      if (sup) supplierName = sup.name;
    }

    const unitCost = (Number(product.reference_price) || 0) + (Number(product.expenses) || 0);
    const totalValue = Math.round(Math.abs(rawDelta) * unitCost * 100) / 100;
    const now = new Date().toISOString();
    const adjustmentDate =
      typeof body.adjustmentDate === 'string' && body.adjustmentDate.trim()
        ? body.adjustmentDate.trim()
        : now.slice(0, 10);
    const id = crypto.randomUUID();
    const refNumber = generateNextAdjustmentRef();
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO inventory_adjustments (
          id, reference_number, adjustment_type,
          warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name,
          product_id, product_code, product_name, category, color,
          supplier_id, supplier_name,
          quantity_before, quantity_delta, quantity_after, unit_cost, total_value,
          reason, notes, adjustment_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        refNumber,
        adjustmentType,
        warehouseId,
        warehouseName,
        targetWarehouseId,
        targetWarehouseName,
        product.id,
        product.code,
        product.name,
        product.category || '',
        product.color || '',
        supplierId,
        supplierName,
        qtyBefore,
        adjustmentType === 'transfer' ? Math.abs(rawDelta) : effectiveDelta,
        qtyAfter,
        unitCost,
        totalValue,
        reason,
        notes,
        adjustmentDate,
        now
      );
      stampAudit('inventory_adjustments', id);

      if (adjustmentType === 'transfer' && targetWarehouseId && targetWarehouseName) {
        db.prepare(
          'UPDATE products SET warehouse_id = ?, warehouse_name = ?, updated_at = ? WHERE id = ?'
        ).run(targetWarehouseId, targetWarehouseName, now, product.id);
        logProductHistory(
          product.id,
          'transferred',
          `${refNumber} (${targetWarehouseName})`,
          `${warehouseName} → ${targetWarehouseName}${reason ? ` · ${reason}` : ''}`,
          0,
          qtyAfter,
          now
        );
      } else {
        db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
          qtyAfter,
          now,
          product.id
        );
        logProductHistory(
          product.id,
          'adjusted',
          `${refNumber} (${effectiveDelta >= 0 ? `+${effectiveDelta}` : effectiveDelta})`,
          `${reason || adjustmentType}${warehouseName ? ` · ${warehouseName}` : ''}`,
          effectiveDelta,
          qtyAfter,
          now
        );
      }
    });

    tx();

    const created = db
      .prepare('SELECT * FROM inventory_adjustments WHERE id = ?')
      .get(id) as InventoryAdjustmentRow;
    res.status(201).json({
      adjustment: mapAdjustmentRow(created),
      summary: getInventorySummary(),
    });
  });

  app.delete('/api/adjustments/:id', (req: Request, res: Response) => {
    const existing = db
      .prepare('SELECT * FROM inventory_adjustments WHERE id = ?')
      .get(req.params.id) as InventoryAdjustmentRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Adjustment not found' });
      return;
    }
    db.prepare('DELETE FROM inventory_adjustments WHERE id = ?').run(req.params.id);
    appendServerTombstone('inventoryAdjustments', req.params.id);
    res.json({ ok: true });
  });

  // --- Purchase Orders (BC) ---
  app.get('/api/purchase-orders', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM purchase_orders ORDER BY order_date DESC, created_at DESC')
      .all() as PurchaseOrderRow[];
    res.json({ purchaseOrders: rows.map(mapPurchaseOrderRow) });
  });

  app.post('/api/purchase-orders', (req: Request, res: Response) => {
    const body = req.body as {
      bcNumber?: string;
      orderDate?: string;
      supplierId?: string;
      supplierName?: string;
      devisNumber?: string;
      shippedTo?: string;
      paymentMethod?: string;
      items?: Array<{
        productId?: string;
        productCode?: string;
        supplierCode?: string;
        productName?: string;
        unit?: string;
        quantity?: number;
        unitPrice?: number;
      }>;
      tvaRate?: number;
      taxExtra?: number;
      shippingHandling?: number;
      otherAmount?: number;
      notes?: string;
      paymentInstrument?: {
        instrumentType?: string;
        holderName?: string;
        bankName?: string;
        instrumentNumber?: string;
        amount?: number;
        receiptDate?: string;
        dueDate?: string;
        notes?: string;
      };
    };

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems
      .filter((it) => it && typeof it.productName === 'string' && it.productName.trim())
      .map((it) => {
        const qty = Math.max(1, toInt(it.quantity, 1));
        const unitPrice = Math.max(0, toNumber(it.unitPrice, 0));
        return {
          productId: typeof it.productId === 'string' ? it.productId.trim() : '',
          productCode: typeof it.productCode === 'string' ? it.productCode.trim() : '',
          supplierCode: typeof it.supplierCode === 'string' ? it.supplierCode.trim() : '',
          productName: String(it.productName).trim(),
          unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim() : 'u',
          quantity: qty,
          unitPrice: Math.round(unitPrice * 100) / 100,
          totalPrice: Math.round(qty * unitPrice * 100) / 100,
        };
      });

    if (items.length === 0) {
      res.status(400).json({ error: 'At least one purchase order item is required' });
      return;
    }

    const now = new Date().toISOString();
    const orderDate =
      typeof body?.orderDate === 'string' && body.orderDate.trim() ? body.orderDate.trim() : now.slice(0, 10);
    let supplierId = typeof body?.supplierId === 'string' ? body.supplierId.trim() : '';
    let supplierName = typeof body?.supplierName === 'string' ? body.supplierName.trim() : '';
    let supplierPhone = '';
    if (supplierId) {
      const sup = db.prepare('SELECT id, name, phone FROM suppliers WHERE id = ?').get(supplierId) as
        | { id: string; name: string; phone: string }
        | undefined;
      if (sup) {
        if (!supplierName) supplierName = sup.name;
        supplierPhone = sup.phone || '';
      } else {
        supplierId = '';
      }
    }

    const subtotalLines = Math.round(items.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
    const tvaRate = toNumber(body?.tvaRate, 20);
    const taxExtra = Math.max(0, Math.round(toNumber(body?.taxExtra, 0) * 100) / 100);
    const shippingHandling = Math.max(0, Math.round(toNumber(body?.shippingHandling, 0) * 100) / 100);
    const otherAmount = Math.max(0, Math.round(toNumber(body?.otherAmount, 0) * 100) / 100);
    const totalTtc = Math.round((subtotalLines + taxExtra + shippingHandling + otherAmount) * 100) / 100;
    const tvaAmount = Math.round(totalTtc * (tvaRate / 100) * 100) / 100;
    const totalHt = Math.round((totalTtc - tvaAmount) * 100) / 100;
    const paymentMethod = typeof body?.paymentMethod === 'string' && body.paymentMethod.trim() ? body.paymentMethod.trim() : 'cash';

    let bcNumber =
      typeof body?.bcNumber === 'string' && body.bcNumber.trim()
        ? body.bcNumber.trim().toUpperCase()
        : generateNextBcNumber(orderDate);
    if (db.prepare('SELECT id FROM purchase_orders WHERE bc_number = ?').get(bcNumber)) {
      bcNumber = generateNextBcNumber(orderDate);
    }

    const id = crypto.randomUUID();
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';
    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO purchase_orders (
          id, bc_number, order_date, supplier_id, supplier_name, devis_number, shipped_to,
          payment_method, items_json, total_ht, tva_rate, tva_amount, tax_extra,
          shipping_handling, other_amount, total_ttc, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        bcNumber,
        orderDate,
        supplierId,
        supplierName,
        typeof body?.devisNumber === 'string' ? body.devisNumber.trim() : '',
        typeof body?.shippedTo === 'string' ? body.shippedTo.trim() : '',
        paymentMethod,
        JSON.stringify(items),
        totalHt,
        tvaRate,
        tvaAmount,
        taxExtra,
        shippingHandling,
        otherAmount,
        totalTtc,
        notes,
        now,
        now
      );
      stampAudit('purchase_orders', id);

      if (paymentMethod === 'check' || paymentMethod === 'bill_of_exchange') {
        const inst = body?.paymentInstrument;
        const explicitList: ServerInstrumentInput[] = [
          {
            instrumentType: paymentMethod,
            direction: 'outgoing',
            partyRole: 'administration',
            holderName: inst?.holderName?.trim() || supplierName || 'Fournisseur',
            customerPhone: supplierPhone,
            bankName: inst?.bankName?.trim() || '',
            instrumentNumber: inst?.instrumentNumber?.trim() || '',
            amount: Math.round((toNumber(inst?.amount, totalTtc) || totalTtc) * 100) / 100,
            blNumber: bcNumber,
            receiptDate: inst?.receiptDate?.trim() || orderDate,
            dueDate: inst?.dueDate?.trim() || inst?.receiptDate?.trim() || orderDate,
            notes: `BC fournisseur ${bcNumber}${inst?.notes ? ` · ${inst.notes.trim()}` : ''}`,
          },
        ];
        syncLinkedPaymentInstrumentsOnServer({
          sourceType: 'purchase_order',
          sourceId: id,
          direction: 'outgoing',
          partyRole: 'administration',
          invoiceId: id,
          invoiceNumber: bcNumber,
          blNumber: bcNumber,
          supplierId,
          supplierName: supplierName || 'Fournisseur',
          supplierPhone,
          defaultDate: orderDate,
          notes: `BC fournisseur ${bcNumber}`,
          paymentMethod,
          totalAmountMad: totalTtc,
          explicitInstruments: explicitList,
          includeCard: false,
          now,
        });
      }
    });
    tx();

    const created = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(id) as PurchaseOrderRow;
    res.status(201).json({ purchaseOrder: mapPurchaseOrderRow(created) });
  });

  app.delete('/api/purchase-orders/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(req.params.id) as PurchaseOrderRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Purchase order not found' });
      return;
    }
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM purchase_orders WHERE id = ?').run(req.params.id);
      deleteLinkedPaymentInstrumentsOnServer('purchase_order', req.params.id, now);
    });
    tx();
    appendServerTombstone('purchaseOrders', req.params.id, now);
    res.json({ ok: true });
  });

  // --- Entry Slips (BE) ---
  app.get('/api/entry-slips', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM entry_slips ORDER BY entry_date DESC, created_at DESC')
      .all() as EntrySlipRow[];
    res.json({ entrySlips: rows.map(mapEntrySlipRow) });
  });

  app.post('/api/entry-slips', (req: Request, res: Response) => {
    const body = req.body as {
      beNumber?: string;
      entryDate?: string;
      supplierId?: string;
      supplierName?: string;
      devisNumber?: string;
      bcNumber?: string;
      warehouseId?: string;
      warehouseName?: string;
      productId?: string;
      productCode?: string;
      productName?: string;
      quantity?: number;
      unitCost?: number;
      notes?: string;
      incrementStock?: boolean;
    };

    const now = new Date().toISOString();
    const entryDate =
      typeof body?.entryDate === 'string' && body.entryDate.trim() ? body.entryDate.trim() : now.slice(0, 10);
    let beNumber =
      typeof body?.beNumber === 'string' && body.beNumber.trim()
        ? body.beNumber.trim().toUpperCase()
        : generateNextBeNumber(entryDate);
    if (db.prepare('SELECT id FROM entry_slips WHERE be_number = ?').get(beNumber)) {
      beNumber = generateNextBeNumber(entryDate);
    }

    const quantity = Math.max(1, toInt(body?.quantity, 1));
    const unitCost = Math.max(0, Math.round(toNumber(body?.unitCost, 0) * 100) / 100);
    const totalCost = Math.round(quantity * unitCost * 100) / 100;
    const productId = typeof body?.productId === 'string' ? body.productId.trim() : '';
    let productCode = typeof body?.productCode === 'string' ? body.productCode.trim() : '';
    let productName = typeof body?.productName === 'string' ? body.productName.trim() : '';
    const warehouseId = typeof body?.warehouseId === 'string' ? body.warehouseId.trim() : '';
    const warehouseName = typeof body?.warehouseName === 'string' ? body.warehouseName.trim() : '';
    const id = crypto.randomUUID();

    const tx = db.transaction(() => {
      if (productId) {
        const prod = db
          .prepare('SELECT id, code, name, quantity, warehouse_id, warehouse_name FROM products WHERE id = ?')
          .get(productId) as
          | {
              id: string;
              code: string;
              name: string;
              quantity: number;
              warehouse_id: string;
              warehouse_name: string;
            }
          | undefined;
        if (prod) {
          if (!productCode) productCode = prod.code;
          if (!productName) productName = prod.name;
          if (body?.incrementStock) {
            const nextQty = Math.max(0, (Number(prod.quantity) || 0) + quantity);
            db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
              nextQty,
              now,
              prod.id
            );
            logProductHistory(
              prod.id,
              'restocked',
              `Entrée ${beNumber} (+${quantity})`,
              [warehouseName || prod.warehouse_name, body?.supplierName].filter(Boolean).join(' · '),
              quantity,
              nextQty,
              now
            );
          }
        }
      }

      db.prepare(
        `INSERT INTO entry_slips (
          id, be_number, entry_date, supplier_id, supplier_name, devis_number, bc_number,
          warehouse_id, warehouse_name, product_id, product_code, product_name,
          quantity, unit_cost, total_cost, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        beNumber,
        entryDate,
        typeof body?.supplierId === 'string' ? body.supplierId.trim() : '',
        typeof body?.supplierName === 'string' ? body.supplierName.trim() : '',
        typeof body?.devisNumber === 'string' ? body.devisNumber.trim() : '',
        typeof body?.bcNumber === 'string' ? body.bcNumber.trim() : '',
        warehouseId,
        warehouseName,
        productId,
        productCode,
        productName,
        quantity,
        unitCost,
        totalCost,
        typeof body?.notes === 'string' ? body.notes.trim() : '',
        now
      );
      stampAudit('entry_slips', id);
    });
    tx();

    const created = db.prepare('SELECT * FROM entry_slips WHERE id = ?').get(id) as EntrySlipRow;
    res.status(201).json({ entrySlip: mapEntrySlipRow(created) });
  });

  app.delete('/api/entry-slips/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT id FROM entry_slips WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Entry slip not found' });
      return;
    }
    db.prepare('DELETE FROM entry_slips WHERE id = ?').run(req.params.id);
    appendServerTombstone('entrySlips', req.params.id);
    res.json({ ok: true });
  });

  // --- Exit Slips (BS - Transferts d'entrepôts) ---
  app.get('/api/exit-slips', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM exit_slips ORDER BY exit_date DESC, created_at DESC')
      .all() as ExitSlipRow[];
    res.json({ exitSlips: rows.map(mapExitSlipRow) });
  });

  app.post('/api/exit-slips', (req: Request, res: Response) => {
    const body = req.body as {
      bsNumber?: string;
      exitDate?: string;
      bcNumber?: string;
      sourceWarehouseId?: string;
      targetWarehouseId?: string;
      clientLabel?: string;
      items?: Array<{ productId?: string; unit?: string; quantity?: number }>;
      notes?: string;
    };

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'At least one item is required' });
      return;
    }

    const sourceWh = body?.sourceWarehouseId
      ? (db.prepare('SELECT * FROM warehouses WHERE id = ?').get(body.sourceWarehouseId) as WarehouseRow | undefined)
      : undefined;
    const targetWh = body?.targetWarehouseId
      ? (db.prepare('SELECT * FROM warehouses WHERE id = ?').get(body.targetWarehouseId) as WarehouseRow | undefined)
      : undefined;

    const now = new Date().toISOString();
    const exitDate =
      typeof body?.exitDate === 'string' && body.exitDate.trim() ? body.exitDate.trim() : now.slice(0, 10);
    let bsNumber =
      typeof body?.bsNumber === 'string' && body.bsNumber.trim()
        ? body.bsNumber.trim().toUpperCase()
        : generateNextBsNumber(exitDate);
    if (db.prepare('SELECT id FROM exit_slips WHERE bs_number = ?').get(bsNumber)) {
      bsNumber = generateNextBsNumber(exitDate);
    }

    const resolvedItems: Array<{
      productRow: ProductRow;
      unit: string;
      quantity: number;
    }> = [];

    for (const item of rawItems) {
      const prod =
        typeof item?.productId === 'string'
          ? (db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId.trim()) as ProductRow | undefined)
          : undefined;
      if (!prod) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      const qty = Math.max(1, toInt(item.quantity, 1));
      if (prod.quantity < qty) {
        res.status(409).json({
          error: 'OUT_OF_STOCK',
          productCode: prod.code,
          availableQuantity: prod.quantity,
        });
        return;
      }
      resolvedItems.push({
        productRow: prod,
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'u',
        quantity: qty,
      });
    }

    const id = crypto.randomUUID();
    const clientLabel =
      typeof body?.clientLabel === 'string' && body.clientLabel.trim()
        ? body.clientLabel.trim()
        : targetWh?.name
          ? `Entrepôts ${targetWh.name}`
          : '';
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO exit_slips (
          id, bs_number, exit_date, bc_number,
          source_warehouse_id, source_warehouse_name,
          target_warehouse_id, target_warehouse_name,
          client_label, items_json, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        bsNumber,
        exitDate,
        typeof body?.bcNumber === 'string' ? body.bcNumber.trim() : '',
        sourceWh?.id || resolvedItems[0].productRow.warehouse_id || '',
        sourceWh?.name || resolvedItems[0].productRow.warehouse_name || '',
        targetWh?.id || '',
        targetWh?.name || clientLabel,
        clientLabel,
        JSON.stringify(
          resolvedItems.map((entry) => ({
            productId: entry.productRow.id,
            productCode: entry.productRow.code,
            productName: entry.productRow.name,
            unit: entry.unit,
            quantity: entry.quantity,
          }))
        ),
        notes,
        now
      );
      stampAudit('exit_slips', id);

      for (const entry of resolvedItems) {
        const prod = entry.productRow;
        const unitCost = (Number(prod.reference_price) || 0) + (Number(prod.expenses) || 0);
        const totalValue = Math.round(entry.quantity * unitCost * 100) / 100;
        const refNumber = generateNextAdjustmentRef();

        if (targetWh) {
          const adjId = crypto.randomUUID();
          db.prepare(
            'UPDATE products SET warehouse_id = ?, warehouse_name = ?, updated_at = ? WHERE id = ?'
          ).run(targetWh.id, targetWh.name, now, prod.id);
          db.prepare(
            `INSERT INTO inventory_adjustments (
              id, reference_number, adjustment_type,
              warehouse_id, warehouse_name, target_warehouse_id, target_warehouse_name,
              product_id, product_code, product_name, category, color,
              supplier_id, supplier_name,
              quantity_before, quantity_delta, quantity_after, unit_cost, total_value,
              reason, notes, adjustment_date, created_at
            ) VALUES (?, ?, 'transfer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            adjId,
            refNumber,
            sourceWh?.id || prod.warehouse_id || '',
            sourceWh?.name || prod.warehouse_name || '',
            targetWh.id,
            targetWh.name,
            prod.id,
            prod.code,
            prod.name,
            prod.category || '',
            prod.color || '',
            prod.supplier_id || '',
            prod.supplier || '',
            prod.quantity,
            entry.quantity,
            prod.quantity,
            unitCost,
            totalValue,
            bsNumber,
            notes,
            exitDate,
            now
          );
          stampAudit('inventory_adjustments', adjId);
          logProductHistory(
            prod.id,
            'transferred',
            `${bsNumber} (${targetWh.name})`,
            `${sourceWh?.name || prod.warehouse_name || ''} → ${targetWh.name} · Qté ${entry.quantity}`,
            0,
            prod.quantity,
            now
          );
        } else {
          const nextQty = Math.max(0, prod.quantity - entry.quantity);
          db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(nextQty, now, prod.id);
          logProductHistory(
            prod.id,
            'adjusted',
            `${bsNumber} (-${entry.quantity})`,
            clientLabel || notes,
            -entry.quantity,
            nextQty,
            now
          );
        }
      }
    });
    tx();

    const created = db.prepare('SELECT * FROM exit_slips WHERE id = ?').get(id) as ExitSlipRow;
    res.status(201).json({
      exitSlip: mapExitSlipRow(created),
      summary: getInventorySummary(),
    });
  });

  app.delete('/api/exit-slips/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM exit_slips WHERE id = ?').get(req.params.id) as ExitSlipRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Exit slip not found' });
      return;
    }
    db.prepare('DELETE FROM exit_slips WHERE id = ?').run(req.params.id);
    appendServerTombstone('exitSlips', req.params.id);
    res.json({ ok: true });
  });

  // --- Cash Vouchers (BCSS) ---
  app.get('/api/cash-vouchers', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM cash_vouchers ORDER BY voucher_date DESC, created_at DESC')
      .all() as CashVoucherRow[];
    res.json({ cashVouchers: rows.map(mapCashVoucherRow) });
  });

  app.post('/api/cash-vouchers', (req: Request, res: Response) => {
    const body = req.body as {
      bcssNumber?: string;
      voucherDate?: string;
      direction?: string;
      category?: string;
      items?: Array<{ quantity?: number; designation?: string; amount?: number }>;
      notes?: string;
    };

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems
      .filter((it) => it && typeof it.designation === 'string' && it.designation.trim())
      .map((it) => {
        const qty = Math.max(1, toInt(it.quantity, 1));
        const amount = Math.max(0, Math.round(toNumber(it.amount, 0) * 100) / 100);
        return {
          quantity: qty,
          designation: String(it.designation).trim(),
          amount,
          total: Math.round(qty * amount * 100) / 100,
        };
      });

    if (items.length === 0) {
      res.status(400).json({ error: 'At least one cash voucher line is required' });
      return;
    }

    const now = new Date().toISOString();
    const voucherDate =
      typeof body?.voucherDate === 'string' && body.voucherDate.trim() ? body.voucherDate.trim() : now.slice(0, 10);
    let bcssNumber =
      typeof body?.bcssNumber === 'string' && body.bcssNumber.trim()
        ? body.bcssNumber.trim().toUpperCase()
        : generateNextBcssNumber(voucherDate);
    if (db.prepare('SELECT id FROM cash_vouchers WHERE bcss_number = ?').get(bcssNumber)) {
      bcssNumber = generateNextBcssNumber(voucherDate);
    }

    const validCategories = new Set([
      'electricity',
      'phone',
      'supplier',
      'rent',
      'transport',
      'return',
      'avoir',
      'other',
    ]);
    const category =
      typeof body?.category === 'string' && validCategories.has(body.category)
        ? body.category
        : 'other';
    const direction = body?.direction === 'in' ? 'in' : 'out';
    const totalAmount = Math.round(items.reduce((s, x) => s + x.total, 0) * 100) / 100;
    const id = crypto.randomUUID();

    db.prepare(
      `INSERT INTO cash_vouchers (
        id, bcss_number, voucher_date, direction, category, items_json, total_amount, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      bcssNumber,
      voucherDate,
      direction,
      category,
      JSON.stringify(items),
      totalAmount,
      typeof body?.notes === 'string' ? body.notes.trim() : '',
      now
    );
    stampAudit('cash_vouchers', id);

    const created = db.prepare('SELECT * FROM cash_vouchers WHERE id = ?').get(id) as CashVoucherRow;
    res.status(201).json({ cashVoucher: mapCashVoucherRow(created) });
  });

  app.delete('/api/cash-vouchers/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM cash_vouchers WHERE id = ?').get(req.params.id) as CashVoucherRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Cash voucher not found' });
      return;
    }
    db.prepare('DELETE FROM cash_vouchers WHERE id = ?').run(req.params.id);
    appendServerTombstone('cashVouchers', req.params.id);
    res.json({ ok: true });
  });

  // --- Credit Slips (BCRT) & Convert to Invoice ---
  app.get('/api/credit-slips', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM credit_slips ORDER BY slip_date DESC, created_at DESC')
      .all() as CreditSlipRow[];
    res.json({ creditSlips: rows.map(mapCreditSlipRow) });
  });

  app.post('/api/credit-slips', (req: Request, res: Response) => {
    const body = req.body as {
      bcrtNumber?: string;
      slipDate?: string;
      clientOrderNumber?: string;
      customerId?: string;
      items?: Array<{ productId?: string; unit?: string; quantity?: number; unitPrice?: number }>;
      notes?: string;
    };

    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
    const customer = customerId
      ? (db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as CustomerRow | undefined)
      : undefined;
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    if (!customer.credit_enabled && Number(customer.credit_limit_mad) <= 0) {
      res.status(403).json({ error: 'CREDIT_NOT_AUTHORIZED' });
      return;
    }

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'At least one item is required' });
      return;
    }

    const resolvedItems: Array<{
      productRow: ProductRow;
      unit: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      purchasePrice: number;
    }> = [];
    const neededQty = new Map<string, number>();

    for (const rawItem of rawItems) {
      const prod =
        typeof rawItem?.productId === 'string'
          ? (db.prepare('SELECT * FROM products WHERE id = ?').get(rawItem.productId.trim()) as ProductRow | undefined)
          : undefined;
      if (!prod) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      const qty = Math.max(1, toInt(rawItem.quantity, 1));
      const nextNeeded = (neededQty.get(prod.id) || 0) + qty;
      if (prod.quantity < nextNeeded) {
        res.status(409).json({
          error: 'OUT_OF_STOCK',
          productCode: prod.code,
          availableQuantity: prod.quantity,
        });
        return;
      }
      neededQty.set(prod.id, nextNeeded);
      const unitPrice =
        typeof rawItem.unitPrice === 'number' && Number.isFinite(rawItem.unitPrice) && rawItem.unitPrice >= 0
          ? rawItem.unitPrice
          : prod.selling_price;
      resolvedItems.push({
        productRow: prod,
        unit: typeof rawItem.unit === 'string' && rawItem.unit.trim() ? rawItem.unit.trim() : 'u',
        quantity: qty,
        unitPrice: Math.round(unitPrice * 100) / 100,
        totalPrice: Math.round(qty * unitPrice * 100) / 100,
        purchasePrice: (Number(prod.reference_price) || 0) + (Number(prod.expenses) || 0),
      });
    }

    const now = new Date().toISOString();
    const slipDate =
      typeof body?.slipDate === 'string' && body.slipDate.trim() ? body.slipDate.trim() : now.slice(0, 10);
    let bcrtNumber =
      typeof body?.bcrtNumber === 'string' && body.bcrtNumber.trim()
        ? body.bcrtNumber.trim().toUpperCase()
        : generateNextBcrtNumber(slipDate);
    if (db.prepare('SELECT id FROM credit_slips WHERE bcrt_number = ?').get(bcrtNumber)) {
      bcrtNumber = generateNextBcrtNumber(slipDate);
    }

    const id = crypto.randomUUID();
    const totalAmount = Math.round(resolvedItems.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
    const customerAddress = [customer.address, customer.city].filter(Boolean).join(', ');
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      for (const entry of resolvedItems) {
        const fresh = db
          .prepare('SELECT quantity FROM products WHERE id = ?')
          .get(entry.productRow.id) as { quantity: number };
        const nextQty = Math.max(0, fresh.quantity - entry.quantity);
        db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
          nextQty,
          now,
          entry.productRow.id
        );
        logProductHistory(
          entry.productRow.id,
          'sold',
          `${bcrtNumber} (-${entry.quantity})`,
          `${customer.name} · Bon de crédit · ${entry.totalPrice} MAD`,
          -entry.quantity,
          nextQty,
          now
        );
      }

      db.prepare(
        `INSERT INTO credit_slips (
          id, bcrt_number, slip_date, client_order_number,
          customer_id, customer_name, customer_address, customer_phone,
          items_json, total_amount, returned_amount, converted_invoice_id, converted_invoice_number, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', '', ?, ?)`
      ).run(
        id,
        bcrtNumber,
        slipDate,
        typeof body?.clientOrderNumber === 'string' ? body.clientOrderNumber.trim() : '',
        customer.id,
        customer.name,
        customerAddress,
        customer.phone || '',
        JSON.stringify(
          resolvedItems.map((entry) => ({
            productId: entry.productRow.id,
            productCode: entry.productRow.code,
            productName: entry.productRow.name,
            unit: entry.unit,
            quantity: entry.quantity,
            returnedQuantity: 0,
            unitPrice: entry.unitPrice,
            totalPrice: entry.totalPrice,
            purchasePrice: entry.purchasePrice,
          }))
        ),
        totalAmount,
        notes,
        now
      );
      stampAudit('credit_slips', id);

      const creditTxId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO customer_credit_transactions (
          id, customer_id, tx_type, amount, tx_date, payment_method, reference, notes, created_at
        ) VALUES (?, ?, 'loan', ?, ?, 'credit', ?, ?, ?)`
      ).run(
        creditTxId,
        customer.id,
        totalAmount,
        slipDate,
        bcrtNumber,
        notes || `Bon de crédit ${bcrtNumber}`,
        now
      );
      stampAudit('customer_credit_transactions', creditTxId);
      db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, customer.id);
    });
    tx();

    const created = db.prepare('SELECT * FROM credit_slips WHERE id = ?').get(id) as CreditSlipRow;
    res.status(201).json({
      creditSlip: mapCreditSlipRow(created),
      summary: getInventorySummary(),
    });
  });

  app.post('/api/credit-slips/convert-to-invoice', (req: Request, res: Response) => {
    const body = req.body as {
      customerId?: string;
      creditSlipIds?: string[];
      startDate?: string;
      endDate?: string;
      paymentMethod?: string;
      paymentBreakdown?: Array<{ method?: string; amount?: number }>;
      paymentInstruments?: unknown;
      saleDate?: string;
      notes?: string;
    };

    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
    const customer = customerId
      ? (db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as CustomerRow | undefined)
      : undefined;
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const allCustomerSlips = db
      .prepare('SELECT * FROM credit_slips WHERE customer_id = ? ORDER BY slip_date ASC, created_at ASC')
      .all(customerId) as CreditSlipRow[];

    const requestedIds = Array.isArray(body?.creditSlipIds)
      ? new Set(body.creditSlipIds.map((x) => String(x)))
      : null;
    const startDate = typeof body?.startDate === 'string' ? body.startDate.trim() : '';
    const endDate = typeof body?.endDate === 'string' ? body.endDate.trim() : '';

    const eligibleSlips = allCustomerSlips.filter((s) => {
      if (s.converted_invoice_id) return false;
      if (requestedIds && requestedIds.size > 0 && !requestedIds.has(s.id)) return false;
      if (startDate && s.slip_date < startDate) return false;
      if (endDate && s.slip_date > endDate) return false;
      return Math.max(0, Number(s.total_amount) - Number(s.returned_amount)) > 0;
    });

    if (eligibleSlips.length === 0) {
      res.status(400).json({ error: 'NO_ELIGIBLE_CREDIT_SLIPS' });
      return;
    }

    const invoiceItems: SalesInvoiceItem[] = [];
    for (const slip of eligibleSlips) {
      const items = safeParseJsonArray<{
        productId: string;
        productCode: string;
        productName: string;
        quantity: number;
        returnedQuantity?: number;
        unitPrice: number;
        totalPrice: number;
        purchasePrice: number;
      }>(slip.items_json);
      for (const item of items) {
        const netQty = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQuantity) || 0));
        if (netQty <= 0) continue;
        const unitPrice = Number(item.unitPrice) || 0;
        invoiceItems.push({
          productId: item.productId,
          productCode: item.productCode,
          productName: item.productName,
          quantity: netQty,
          unitPrice,
          discountPercent: 0,
          totalPrice: Math.round(netQty * unitPrice * 100) / 100,
          purchasePrice: Number(item.purchasePrice) || 0,
        });
      }
    }

    if (invoiceItems.length === 0) {
      res.status(400).json({ error: 'ALL_ITEMS_RETURNED' });
      return;
    }

    const now = new Date().toISOString();
    const saleDate =
      typeof body?.saleDate === 'string' && body.saleDate.trim() ? body.saleDate.trim() : now.slice(0, 10);
    const invoiceId = crypto.randomUUID();
    const invoiceNumber = generateNextInvoiceNumber(saleDate);
    const totalQuantity = invoiceItems.reduce((s, i) => s + i.quantity, 0);
    const grandTotalPrice = Math.round(invoiceItems.reduce((s, i) => s + i.totalPrice, 0) * 100) / 100;
    const avgUnitPrice = totalQuantity > 0 ? Math.round((grandTotalPrice / totalQuantity) * 100) / 100 : 0;
    const totalCost = invoiceItems.reduce((s, i) => s + i.purchasePrice * i.quantity, 0);
    const avgCost = totalQuantity > 0 ? Math.round((totalCost / totalQuantity) * 100) / 100 : 0;
    const customerAddress = [customer.address, customer.city].filter(Boolean).join(', ');
    const slipIds = eligibleSlips.map((s) => s.id);
    const slipNumbers = eligibleSlips.map((s) => s.bcrt_number).join(', ');
    const paymentMethod = typeof body?.paymentMethod === 'string' && body.paymentMethod.trim() ? body.paymentMethod.trim() : 'credit';
    const cleanBreakdown: PosPaymentSplit[] =
      paymentMethod === 'mixed' && Array.isArray(body.paymentBreakdown)
        ? body.paymentBreakdown
            .filter((b) => b && typeof b.method === 'string' && Number(b.amount) > 0)
            .map((b) => ({
              method: String(b.method) as PosPaymentSplit['method'],
              amount: Math.round(Number(b.amount) * 100) / 100,
            }))
        : [{ method: paymentMethod as PosPaymentSplit['method'], amount: grandTotalPrice }];
    const explicitInsts = sanitizeServerInstrumentInputs(body.paymentInstruments);
    const notes = typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : `Regroupement crédit: ${slipNumbers}`;

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO sales_invoices (
          id, invoice_number, document_type, bl_number, product_id, product_code, product_name,
          category, warehouse_id, warehouse_name, items_json,
          customer_id, customer_name, customer_address, customer_phone,
          quantity, unit_price, total_price, purchase_price,
          payment_method, payment_breakdown_json, converted_credit_slip_ids_json, sale_date, notes, print_count, created_at
        ) VALUES (?, ?, 'facture', ?, ?, ?, ?, '', '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        invoiceId,
        invoiceNumber,
        slipNumbers,
        invoiceItems[0].productId,
        invoiceItems.map((i) => i.productCode).join(', '),
        invoiceItems.length === 1 ? invoiceItems[0].productName : `${invoiceItems[0].productName} (+${invoiceItems.length - 1})`,
        JSON.stringify(invoiceItems),
        customer.id,
        customer.name,
        customerAddress,
        customer.phone || '',
        totalQuantity,
        avgUnitPrice,
        grandTotalPrice,
        avgCost,
        paymentMethod,
        JSON.stringify(cleanBreakdown),
        JSON.stringify(slipIds),
        saleDate,
        notes,
        now
      );
      stampAudit('sales_invoices', invoiceId);

      for (const slipId of slipIds) {
        db.prepare(
          'UPDATE credit_slips SET converted_invoice_id = ?, converted_invoice_number = ? WHERE id = ?'
        ).run(invoiceId, invoiceNumber, slipId);
      }

      syncLinkedPaymentInstrumentsOnServer({
        sourceType: 'pos_invoice',
        sourceId: invoiceId,
        direction: 'incoming',
        partyRole: 'client',
        invoiceId,
        invoiceNumber,
        blNumber: slipNumbers,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        defaultDate: saleDate,
        notes,
        paymentMethod,
        paymentBreakdown: cleanBreakdown,
        totalAmountMad: grandTotalPrice,
        explicitInstruments: explicitInsts,
        includeCard: true,
        now,
      });
    });
    tx();

    const invoiceRow = db.prepare('SELECT * FROM sales_invoices WHERE id = ?').get(invoiceId) as SalesInvoiceRow;
    const updatedSlips = db
      .prepare('SELECT * FROM credit_slips ORDER BY slip_date DESC, created_at DESC')
      .all() as CreditSlipRow[];
    res.status(201).json({
      invoice: mapSalesInvoiceRow(invoiceRow),
      creditSlips: updatedSlips.map(mapCreditSlipRow),
    });
  });

  app.delete('/api/credit-slips/:id', (req: Request, res: Response) => {
    const slip = db.prepare('SELECT * FROM credit_slips WHERE id = ?').get(req.params.id) as CreditSlipRow | undefined;
    if (!slip) {
      res.status(404).json({ error: 'Credit slip not found' });
      return;
    }
    const items = safeParseJsonArray<{ productId: string; quantity: number; returnedQuantity?: number }>(slip.items_json);
    const linkedCreditTxIds = (
      db.prepare('SELECT id FROM customer_credit_transactions WHERE reference = ?').all(slip.bcrt_number) as Array<{
        id: string;
      }>
    ).map((r) => r.id);
    const now = new Date().toISOString();
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM credit_slips WHERE id = ?').run(slip.id);
      db.prepare('DELETE FROM customer_credit_transactions WHERE reference = ?').run(slip.bcrt_number);
      for (const item of items) {
        const netToRestore = Math.max(0, (Number(item.quantity) || 0) - (Number(item.returnedQuantity) || 0));
        if (netToRestore <= 0) continue;
        const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId) as ProductRow | undefined;
        if (prod) {
          const nextQty = prod.quantity + netToRestore;
          db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(nextQty, now, prod.id);
          logProductHistory(prod.id, 'restocked', `${slip.bcrt_number} (+${netToRestore})`, '', netToRestore, nextQty, now);
        }
      }
    });
    tx();
    appendServerTombstone('creditSlips', slip.id, now);
    for (const txId of linkedCreditTxIds) {
      appendServerTombstone('customer_credit_transactions', txId, now);
    }
    res.json({ ok: true, summary: getInventorySummary() });
  });

  // --- Sales Quotes (Devis - Zero stock & zero caisse impact) ---
  app.get('/api/sales-quotes', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM sales_quotes ORDER BY quote_date DESC, created_at DESC')
      .all() as SalesQuoteRow[];
    res.json({ salesQuotes: rows.map(mapSalesQuoteRow) });
  });

  app.post('/api/sales-quotes', (req: Request, res: Response) => {
    const body = req.body as {
      quoteNumber?: string;
      quoteDate?: string;
      customerId?: string;
      customerName?: string;
      customerAddress?: string;
      customerPhone?: string;
      items?: Array<{
        productId?: string;
        productCode?: string;
        productName?: string;
        unit?: string;
        quantity?: number;
        unitPrice?: number;
        discountPercent?: number;
      }>;
      notes?: string;
    };

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems
      .filter((it) => it && typeof it.productName === 'string' && it.productName.trim())
      .map((it) => {
        const qty = Math.max(1, toInt(it.quantity, 1));
        const unitPrice = Math.max(0, Math.round(toNumber(it.unitPrice, 0) * 100) / 100);
        const discountPercent = Math.max(0, Math.min(100, toNumber(it.discountPercent, 0)));
        const totalPrice = Math.round(qty * unitPrice * (1 - discountPercent / 100) * 100) / 100;
        return {
          productId: typeof it.productId === 'string' ? it.productId.trim() : '',
          productCode: typeof it.productCode === 'string' ? it.productCode.trim() : '',
          productName: String(it.productName).trim(),
          unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim() : 'u',
          quantity: qty,
          unitPrice,
          discountPercent,
          totalPrice,
        };
      });

    if (items.length === 0) {
      res.status(400).json({ error: 'At least one quote item is required' });
      return;
    }

    const now = new Date().toISOString();
    const quoteDate =
      typeof body?.quoteDate === 'string' && body.quoteDate.trim() ? body.quoteDate.trim() : now.slice(0, 10);
    let quoteNumber =
      typeof body?.quoteNumber === 'string' && body.quoteNumber.trim()
        ? body.quoteNumber.trim().toUpperCase()
        : generateNextQuoteNumber(quoteDate);
    if (db.prepare('SELECT id FROM sales_quotes WHERE quote_number = ?').get(quoteNumber)) {
      quoteNumber = generateNextQuoteNumber(quoteDate);
    }

    let customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
    let customerName = typeof body?.customerName === 'string' ? body.customerName.trim() : '';
    let customerAddress = typeof body?.customerAddress === 'string' ? body.customerAddress.trim() : '';
    let customerPhone = typeof body?.customerPhone === 'string' ? body.customerPhone.trim() : '';
    if (customerId) {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as CustomerRow | undefined;
      if (cust) {
        if (!customerName) customerName = cust.name;
        if (!customerPhone) customerPhone = cust.phone;
        if (!customerAddress) customerAddress = [cust.address, cust.city].filter(Boolean).join(', ');
      } else {
        customerId = '';
      }
    }

    const totalPrice = Math.round(items.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO sales_quotes (
        id, quote_number, quote_date, customer_id, customer_name, customer_address,
        customer_phone, items_json, total_price, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      quoteNumber,
      quoteDate,
      customerId,
      customerName,
      customerAddress,
      customerPhone,
      JSON.stringify(items),
      totalPrice,
      typeof body?.notes === 'string' ? body.notes.trim() : '',
      now
    );
    stampAudit('sales_quotes', id);

    const created = db.prepare('SELECT * FROM sales_quotes WHERE id = ?').get(id) as SalesQuoteRow;
    res.status(201).json({ salesQuote: mapSalesQuoteRow(created) });
  });

  app.delete('/api/sales-quotes/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM sales_quotes WHERE id = ?').get(req.params.id) as SalesQuoteRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }
    db.prepare('DELETE FROM sales_quotes WHERE id = ?').run(req.params.id);
    appendServerTombstone('salesQuotes', req.params.id);
    res.json({ ok: true });
  });

  // --- Return Slips (BR, BRC, BAV) ---
  app.get('/api/return-slips', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM return_slips ORDER BY return_date DESC, created_at DESC')
      .all() as ReturnSlipRow[];
    res.json({ returnSlips: rows.map(mapReturnSlipRow) });
  });

  app.post('/api/return-slips', (req: Request, res: Response) => {
    const body = req.body as {
      returnType?: string;
      returnDate?: string;
      sourceDocumentId?: string;
      items?: Array<{ productId?: string; unit?: string; quantity?: number; unitPrice?: number }>;
      notes?: string;
    };

    const returnType: 'retour' | 'retour_credit' | 'avoir' =
      body?.returnType === 'retour_credit'
        ? 'retour_credit'
        : body?.returnType === 'avoir'
          ? 'avoir'
          : 'retour';

    const sourceId = typeof body?.sourceDocumentId === 'string' ? body.sourceDocumentId.trim() : '';
    if (!sourceId) {
      res.status(400).json({ error: 'Source document ID is required' });
      return;
    }

    let sourceDocNumber = '';
    let customerId = '';
    let customerName = '';
    let customerAddress = '';
    let customerPhone = '';
    let sourceItems: Array<{ productId: string; productCode: string; productName: string; quantity: number; unitPrice: number }> = [];
    let creditSlipRow: CreditSlipRow | undefined;

    if (returnType === 'retour_credit') {
      creditSlipRow = db.prepare('SELECT * FROM credit_slips WHERE id = ?').get(sourceId) as CreditSlipRow | undefined;
      if (!creditSlipRow) {
        res.status(404).json({ error: 'Source BCRT credit slip not found' });
        return;
      }
      sourceDocNumber = creditSlipRow.bcrt_number;
      customerId = creditSlipRow.customer_id;
      customerName = creditSlipRow.customer_name;
      customerAddress = creditSlipRow.customer_address;
      customerPhone = creditSlipRow.customer_phone;
      sourceItems = safeParseJsonArray(creditSlipRow.items_json);
    } else {
      const inv = db.prepare('SELECT * FROM sales_invoices WHERE id = ?').get(sourceId) as SalesInvoiceRow | undefined;
      if (!inv) {
        res.status(404).json({ error: 'Source document not found' });
        return;
      }
      if (returnType === 'retour' && inv.document_type !== 'bl' && !inv.bl_number) {
        res.status(400).json({ error: 'RETOUR_REQUIRES_BL' });
        return;
      }
      if (returnType === 'avoir' && inv.document_type !== 'facture') {
        res.status(400).json({ error: 'AVOIR_REQUIRES_FACTURE' });
        return;
      }
      sourceDocNumber = inv.invoice_number;
      customerId = inv.customer_id || '';
      customerName = inv.customer_name || '';
      customerAddress = inv.customer_address || '';
      customerPhone = inv.customer_phone || '';
      sourceItems = parseInvoiceItemsJson(inv);
    }

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items = rawItems
      .filter((it) => it && typeof it.productId === 'string' && it.productId.trim() && toInt(it.quantity, 0) > 0)
      .map((it) => {
        const pid = String(it.productId).trim();
        const match = sourceItems.find((s) => s.productId === pid);
        const prod = db.prepare('SELECT id, code, name, selling_price FROM products WHERE id = ?').get(pid) as
          | { id: string; code: string; name: string; selling_price: number }
          | undefined;
        const qty = Math.max(1, toInt(it.quantity, 1));
        const unitPrice = Math.max(
          0,
          Math.round(toNumber(it.unitPrice, match?.unitPrice ?? prod?.selling_price ?? 0) * 100) / 100
        );
        return {
          productId: pid,
          productCode: match?.productCode || prod?.code || '',
          productName: match?.productName || prod?.name || '',
          unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim() : 'u',
          quantity: qty,
          unitPrice,
          totalPrice: Math.round(qty * unitPrice * 100) / 100,
        };
      });

    if (items.length === 0) {
      res.status(400).json({ error: 'At least one return item is required' });
      return;
    }

    const now = new Date().toISOString();
    const returnDate =
      typeof body?.returnDate === 'string' && body.returnDate.trim() ? body.returnDate.trim() : now.slice(0, 10);
    const returnNumber = generateNextReturnNumber(returnType, returnDate);
    const totalAmount = Math.round(items.reduce((s, x) => s + x.totalPrice, 0) * 100) / 100;
    const id = crypto.randomUUID();
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO return_slips (
          id, return_number, return_type, return_date, source_document_id, source_document_number,
          customer_id, customer_name, customer_address, customer_phone, items_json, total_amount, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        returnNumber,
        returnType,
        returnDate,
        sourceId,
        sourceDocNumber,
        customerId,
        customerName,
        customerAddress,
        customerPhone,
        JSON.stringify(items),
        totalAmount,
        notes,
        now
      );
      stampAudit('return_slips', id);

      for (const item of items) {
        const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId) as ProductRow | undefined;
        if (prod) {
          const nextQty = prod.quantity + item.quantity;
          db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(nextQty, now, prod.id);
          logProductHistory(
            prod.id,
            'restocked',
            `${returnNumber} (+${item.quantity})`,
            `${sourceDocNumber}${customerName ? ` · ${customerName}` : ''}`,
            item.quantity,
            nextQty,
            now
          );
        }
      }

      if (returnType === 'retour_credit' && creditSlipRow) {
        const updatedSlipItems = safeParseJsonArray<Record<string, unknown>>(creditSlipRow.items_json).map((line) => {
          const retMatch = items.find((i) => i.productId === line.productId);
          if (!retMatch) return line;
          const prevRet = Number(line.returnedQuantity) || 0;
          const maxQty = Number(line.quantity) || 0;
          return {
            ...line,
            returnedQuantity: Math.min(maxQty, prevRet + retMatch.quantity),
          };
        });
        const newReturnedAmount = Math.min(
          Number(creditSlipRow.total_amount) || 0,
          Math.round(((Number(creditSlipRow.returned_amount) || 0) + totalAmount) * 100) / 100
        );
        db.prepare('UPDATE credit_slips SET returned_amount = ?, items_json = ? WHERE id = ?').run(
          newReturnedAmount,
          JSON.stringify(updatedSlipItems),
          creditSlipRow.id
        );
        if (customerId) {
          const retTxId = crypto.randomUUID();
          db.prepare(
            `INSERT INTO customer_credit_transactions (
              id, customer_id, tx_type, amount, tx_date, payment_method, reference, notes, created_at
            ) VALUES (?, ?, 'repayment', ?, ?, 'other', ?, ?, ?)`
          ).run(
            retTxId,
            customerId,
            totalAmount,
            returnDate,
            returnNumber,
            `Retour crédit ${returnNumber} (${sourceDocNumber})`,
            now
          );
          stampAudit('customer_credit_transactions', retTxId);
          db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(now, customerId);
        }
      }
    });
    tx();

    const created = db.prepare('SELECT * FROM return_slips WHERE id = ?').get(id) as ReturnSlipRow;
    res.status(201).json({
      returnSlip: mapReturnSlipRow(created),
      summary: getInventorySummary(),
    });
  });

  app.delete('/api/return-slips/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM return_slips WHERE id = ?').get(req.params.id) as ReturnSlipRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Return slip not found' });
      return;
    }
    db.prepare('DELETE FROM return_slips WHERE id = ?').run(req.params.id);
    appendServerTombstone('returnSlips', req.params.id);
    res.json({ ok: true });
  });

  // --- Shipments (Expédition) Routes ---
  app.get('/api/shipments', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT * FROM shipping_slips ORDER BY ship_date DESC, created_at DESC')
      .all() as ShippingSlipRow[];
    res.json({ shipments: rows.map(mapShippingSlipRow) });
  });

  app.post('/api/shipments', (req: Request, res: Response) => {
    const body = req.body as {
      shippingNumber?: string;
      shippingMethod?: string;
      carrierDetails?: string;
      recipientName?: string;
      recipientAddress?: string;
      recipientPhone?: string;
      trackingNumber?: string;
      productId?: string;
      productCode?: string;
      productName?: string;
      invoiceId?: string;
      blNumber?: string;
      includeQrCode?: boolean;
      qrTargetUrl?: string;
      shipDate?: string;
      status?: string;
      notes?: string;
    };
    const recipientName = typeof body?.recipientName === 'string' ? body.recipientName.trim() : '';
    if (!recipientName) {
      res.status(400).json({ error: 'RECIPIENT_NAME_REQUIRED' });
      return;
    }
    const now = new Date().toISOString();
    const shipDate =
      typeof body?.shipDate === 'string' && body.shipDate.trim() ? body.shipDate.trim() : now.slice(0, 10);
    const id = crypto.randomUUID();
    const customNum = typeof body?.shippingNumber === 'string' ? body.shippingNumber.trim() : '';
    const shippingNumber = customNum || generateNextShippingNumber(shipDate);
    const shippingMethod = normalizeShippingMethod(body?.shippingMethod);
    const status = normalizeShippingStatus(body?.status);

    db.prepare(
      `INSERT INTO shipping_slips (
        id, shipping_number, shipping_method, carrier_details,
        recipient_name, recipient_address, recipient_phone, tracking_number,
        product_id, product_code, product_name, invoice_id, bl_number,
        include_qr_code, qr_target_url, ship_date, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      shippingNumber,
      shippingMethod,
      typeof body?.carrierDetails === 'string' ? body.carrierDetails.trim() : '',
      recipientName,
      typeof body?.recipientAddress === 'string' ? body.recipientAddress.trim() : '',
      typeof body?.recipientPhone === 'string' ? body.recipientPhone.trim() : '',
      typeof body?.trackingNumber === 'string' ? body.trackingNumber.trim() : '',
      typeof body?.productId === 'string' ? body.productId.trim() : '',
      typeof body?.productCode === 'string' ? body.productCode.trim() : '',
      typeof body?.productName === 'string' ? body.productName.trim() : '',
      typeof body?.invoiceId === 'string' ? body.invoiceId.trim() : '',
      typeof body?.blNumber === 'string' ? body.blNumber.trim() : '',
      body?.includeQrCode === false ? 0 : 1,
      typeof body?.qrTargetUrl === 'string' ? body.qrTargetUrl.trim() : '',
      shipDate,
      status,
      typeof body?.notes === 'string' ? body.notes.trim() : '',
      now,
      now
    );
    stampAudit('shipping_slips', id);
    const created = db.prepare('SELECT * FROM shipping_slips WHERE id = ?').get(id) as ShippingSlipRow;
    res.status(201).json({ shipment: mapShippingSlipRow(created) });
  });

  app.put('/api/shipments/:id', (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM shipping_slips WHERE id = ?').get(req.params.id) as ShippingSlipRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Shipment not found' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const now = new Date().toISOString();
    const shippingMethod =
      body.shippingMethod !== undefined
        ? normalizeShippingMethod(body.shippingMethod)
        : normalizeShippingMethod(existing.shipping_method);
    const status =
      body.status !== undefined
        ? normalizeShippingStatus(body.status)
        : normalizeShippingStatus(existing.status);

    db.prepare(
      `UPDATE shipping_slips SET
        shipping_method = ?, carrier_details = ?,
        recipient_name = ?, recipient_address = ?, recipient_phone = ?, tracking_number = ?,
        product_id = ?, product_code = ?, product_name = ?, invoice_id = ?, bl_number = ?,
        include_qr_code = ?, qr_target_url = ?, ship_date = ?, status = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      shippingMethod,
      typeof body.carrierDetails === 'string' ? body.carrierDetails.trim() : existing.carrier_details,
      typeof body.recipientName === 'string' && body.recipientName.trim()
        ? body.recipientName.trim()
        : existing.recipient_name,
      typeof body.recipientAddress === 'string' ? body.recipientAddress.trim() : existing.recipient_address,
      typeof body.recipientPhone === 'string' ? body.recipientPhone.trim() : existing.recipient_phone,
      typeof body.trackingNumber === 'string' ? body.trackingNumber.trim() : existing.tracking_number,
      typeof body.productId === 'string' ? body.productId.trim() : existing.product_id,
      typeof body.productCode === 'string' ? body.productCode.trim() : existing.product_code,
      typeof body.productName === 'string' ? body.productName.trim() : existing.product_name,
      typeof body.invoiceId === 'string' ? body.invoiceId.trim() : existing.invoice_id,
      typeof body.blNumber === 'string' ? body.blNumber.trim() : existing.bl_number,
      typeof body.includeQrCode === 'boolean' ? (body.includeQrCode ? 1 : 0) : existing.include_qr_code,
      typeof body.qrTargetUrl === 'string' ? body.qrTargetUrl.trim() : existing.qr_target_url,
      typeof body.shipDate === 'string' && body.shipDate.trim() ? body.shipDate.trim() : existing.ship_date,
      status,
      typeof body.notes === 'string' ? body.notes.trim() : existing.notes,
      now,
      existing.id
    );
    const updated = db.prepare('SELECT * FROM shipping_slips WHERE id = ?').get(existing.id) as ShippingSlipRow;
    res.json({ shipment: mapShippingSlipRow(updated) });
  });

  app.delete('/api/shipments/:id', (req: Request, res: Response) => {
    const result = db.prepare('DELETE FROM shipping_slips WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Shipment not found' });
      return;
    }
    appendServerTombstone('shippingSlips', req.params.id);
    res.json({ ok: true });
  });

  // --- Multi-Device Bidirectional Sync, SSE & Shop LAN Server Routes ---
  app.get('/api/sync/ping', (_req: Request, res: Response) => {
    const payload = collectFullBackupPayload();
    const nowIso = new Date().toISOString();
    res.json({
      ok: true,
      rev: syncServerRevision,
      revision: syncServerRevision,
      ts: nowIso,
      serverTime: nowIso,
      deviceLabel: getShopSetting('sync_device_name').trim() || os.hostname() || 'PC Boutique',
      storeName: getShopSetting('store_name'),
      totalProducts: payload.products?.length || 0,
      records: countPayloadRecords(payload),
    });
  });

  app.get('/api/sync/snapshot', (_req: Request, res: Response) => {
    const payload = collectFullBackupPayload();
    const tombstones = getServerTombstones();
    const envelope: SyncEnvelopePayload = {
      format: 'gestion-antiquites-sync',
      version: 1,
      exportedAt: new Date().toISOString(),
      deviceId: getOrCreateInstallId(),
      deviceLabel: getShopSetting('sync_device_name').trim() || os.hostname() || 'PC Boutique',
      payload,
      tombstones,
    };
    res.json(envelope);
  });

  app.post('/api/sync/apply-merged', (req: Request, res: Response) => {
    const body = req.body as {
      payload?: AppFullBackupPayload;
      tombstones?: SyncDeletionTombstone[];
    };
    if (!body?.payload || typeof body.payload !== 'object') {
      res.status(400).json({ error: 'INVALID_SYNC_SNAPSHOT' });
      return;
    }
    restoreFullBackupToSqlite(body.payload, { restoreAdminSecurity: false });
    const mergedTombstones = pruneAndMergeTombstones(
      getServerTombstones(),
      Array.isArray(body.tombstones) ? body.tombstones : []
    );
    saveServerTombstones(mergedTombstones);
    const now = new Date().toISOString();
    setShopSetting('last_sync_at', now);
    broadcastSyncRevision();
    res.json({
      ok: true,
      updatedAt: now,
      rev: syncServerRevision,
      settings: buildSettingsPayload(),
    });
  });

  app.get('/api/sync/collect', (_req: Request, res: Response) => {
    const snapshot = collectFullBackupPayload();
    res.json({ ok: true, snapshot, tombstones: getServerTombstones(), rev: syncServerRevision });
  });

  app.post('/api/sync/merge', (req: Request, res: Response) => {
    const body = req.body as {
      format?: string;
      payload?: AppFullBackupPayload;
      tombstones?: SyncDeletionTombstone[];
      envelope?: SyncEnvelopePayload;
      snapshot?: AppFullBackupPayload;
    };
    const remoteEnvelope =
      body?.format === 'gestion-antiquites-sync' && body.payload
        ? (body as SyncEnvelopePayload)
        : body?.envelope?.payload
          ? body.envelope
          : null;
    const remotePayload = remoteEnvelope?.payload || body?.snapshot;
    if (!remotePayload || typeof remotePayload !== 'object') {
      res.status(400).json({ error: 'INVALID_SYNC_SNAPSHOT' });
      return;
    }
    const remoteTombstones = Array.isArray(remoteEnvelope?.tombstones)
      ? remoteEnvelope!.tombstones
      : Array.isArray(body?.tombstones)
        ? body.tombstones
        : [];
    const localPayload = collectFullBackupPayload();
    const localTombstones = getServerTombstones();
    const mergeResult = mergeAppPayloadsBidirectional(
      localPayload,
      remotePayload,
      localTombstones,
      remoteTombstones
    );
    restoreFullBackupToSqlite(mergeResult.mergedPayload, { restoreAdminSecurity: false });
    const savedTombstones = saveServerTombstones(mergeResult.tombstones);
    const now = new Date().toISOString();
    setShopSetting('last_sync_at', now);
    broadcastSyncRevision();
    const freshSnapshot = collectFullBackupPayload();
    const responseEnvelope: SyncEnvelopePayload = {
      format: 'gestion-antiquites-sync',
      version: 1,
      exportedAt: now,
      deviceId: getOrCreateInstallId(),
      deviceLabel: getShopSetting('sync_device_name').trim() || os.hostname() || 'PC Boutique',
      payload: freshSnapshot,
      tombstones: savedTombstones,
    };
    res.json({
      ok: true,
      updatedAt: now,
      rev: syncServerRevision,
      stats: mergeResult.stats,
      payload: freshSnapshot,
      tombstones: savedTombstones,
      envelope: responseEnvelope,
      snapshot: freshSnapshot,
      settings: buildSettingsPayload(),
    });
  });

  app.get('/api/sync/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    syncSseClients.add(res);
    res.write(`data: ${JSON.stringify({ connected: true, rev: syncServerRevision })}\n\n`);

    const keepAliveTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAliveTimer);
        syncSseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAliveTimer);
      syncSseClients.delete(res);
    });
  });

  app.get('/api/sync/lan-status', (_req: Request, res: Response) => {
    res.json(buildLanSyncStatusPayload());
  });

  app.post('/api/sync/lan-config', async (req: Request, res: Response) => {
    const body = req.body as {
      enabled?: boolean;
      port?: number;
      deviceLabel?: string;
      regenerateToken?: boolean;
    };
    if (typeof body?.deviceLabel === 'string') {
      setShopSetting('sync_device_name', body.deviceLabel.trim().slice(0, 64));
    }
    if (body?.regenerateToken === true) {
      setShopSetting('lan_sync_token', crypto.randomBytes(24).toString('base64url'));
    } else {
      getOrCreateLanSyncToken();
    }
    const targetPort =
      body?.port !== undefined
        ? clampLanPort(body.port)
        : clampLanPort(getShopSetting('lan_sync_port') || 3789);
    setShopSetting('lan_sync_port', String(targetPort));

    const nextEnabled =
      typeof body?.enabled === 'boolean'
        ? body.enabled
        : getShopSetting('lan_sync_enabled') === '1';
    setShopSetting('lan_sync_enabled', nextEnabled ? '1' : '0');

    if (nextEnabled) {
      await startLanHttpServer(targetPort);
    } else {
      await stopLanHttpServer();
    }

    res.json(buildLanSyncStatusPayload());
  });

  app.post('/api/sync/push', (req: Request, res: Response) => {
    const body = req.body as {
      workspaceId?: string;
      workspaceSecret?: string;
      deviceName?: string;
      snapshot?: AppFullBackupPayload;
    };
    const workspaceId = typeof body?.workspaceId === 'string' ? body.workspaceId.trim() : '';
    const workspaceSecret = typeof body?.workspaceSecret === 'string' ? body.workspaceSecret.trim() : '';
    const deviceName = typeof body?.deviceName === 'string' ? body.deviceName.trim().slice(0, 80) : '';
    if (!workspaceId || workspaceSecret.length < 4 || !body?.snapshot) {
      res.status(400).json({ error: 'INVALID_SYNC_REQUEST' });
      return;
    }
    const now = new Date().toISOString();
    const existingRow = db
      .prepare('SELECT * FROM sync_workspaces WHERE workspace_id = ?')
      .get(workspaceId) as
      | {
          workspace_id: string;
          secret_hash: string;
          secret_salt: string;
          payload_json: string;
          updated_at: string;
          last_device_name: string;
        }
      | undefined;

    if (!existingRow) {
      const hashed = hashSecret(workspaceSecret);
      const localWorkspaceId = getShopSetting('sync_workspace_id');
      let merged = body.snapshot;
      if (localWorkspaceId === workspaceId) {
        merged = mergeBackupPayloads(collectFullBackupPayload(), body.snapshot);
        restoreFullBackupToSqlite(merged);
      }
      db.prepare(
        `INSERT INTO sync_workspaces (workspace_id, secret_hash, secret_salt, payload_json, updated_at, last_device_name)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(workspaceId, hashed.hash, hashed.salt, JSON.stringify(merged), now, deviceName);
      res.json({ ok: true, updatedAt: now, snapshot: merged, lastDeviceName: deviceName });
      return;
    }

    if (!verifySecret(workspaceSecret, existingRow.secret_hash, existingRow.secret_salt)) {
      res.status(401).json({ error: 'INVALID_SYNC_SECRET' });
      return;
    }

    let storedPayload: AppFullBackupPayload = body.snapshot;
    try {
      storedPayload = JSON.parse(existingRow.payload_json) as AppFullBackupPayload;
    } catch {
      storedPayload = body.snapshot;
    }
    let merged = mergeBackupPayloads(storedPayload, body.snapshot);
    const localWorkspaceId = getShopSetting('sync_workspace_id');
    if (localWorkspaceId === workspaceId) {
      merged = mergeBackupPayloads(collectFullBackupPayload(), merged);
      restoreFullBackupToSqlite(merged);
      setShopSetting('last_sync_at', now);
    }
    db.prepare(
      'UPDATE sync_workspaces SET payload_json = ?, updated_at = ?, last_device_name = ? WHERE workspace_id = ?'
    ).run(JSON.stringify(merged), now, deviceName || existingRow.last_device_name, workspaceId);

    res.json({ ok: true, updatedAt: now, snapshot: merged, lastDeviceName: deviceName });
  });

  app.post('/api/sync/pull', (req: Request, res: Response) => {
    const body = req.body as { workspaceId?: string; workspaceSecret?: string };
    const workspaceId = typeof body?.workspaceId === 'string' ? body.workspaceId.trim() : '';
    const workspaceSecret = typeof body?.workspaceSecret === 'string' ? body.workspaceSecret.trim() : '';
    if (!workspaceId || !workspaceSecret) {
      res.status(400).json({ error: 'INVALID_SYNC_REQUEST' });
      return;
    }
    const existingRow = db
      .prepare('SELECT * FROM sync_workspaces WHERE workspace_id = ?')
      .get(workspaceId) as
      | {
          workspace_id: string;
          secret_hash: string;
          secret_salt: string;
          payload_json: string;
          updated_at: string;
          last_device_name: string;
        }
      | undefined;

    if (!existingRow) {
      const localWorkspaceId = getShopSetting('sync_workspace_id');
      if (localWorkspaceId === workspaceId) {
        const localSnap = collectFullBackupPayload();
        res.json({ ok: true, snapshot: localSnap, updatedAt: new Date().toISOString(), lastDeviceName: getShopSetting('sync_device_name') });
        return;
      }
      res.status(404).json({ error: 'SYNC_WORKSPACE_NOT_FOUND' });
      return;
    }
    if (!verifySecret(workspaceSecret, existingRow.secret_hash, existingRow.secret_salt)) {
      res.status(401).json({ error: 'INVALID_SYNC_SECRET' });
      return;
    }
    try {
      const snapshot = JSON.parse(existingRow.payload_json) as AppFullBackupPayload;
      res.json({
        ok: true,
        snapshot,
        updatedAt: existingRow.updated_at,
        lastDeviceName: existingRow.last_device_name,
      });
    } catch {
      res.status(500).json({ error: 'CORRUPTED_SYNC_WORKSPACE' });
    }
  });

  // --- Trial, Hybrid Licensing & Central Vendor Server Routes ---
  app.put('/api/auth/admin/vendor-config', async (req: Request, res: Response) => {
    const body = req.body as {
      currentPassword?: string;
      publicKey?: string;
      edition?: string;
      supportWhatsapp?: string;
      remoteLicenseUrl?: string;
      trialDays?: number;
    };
    const curPwd = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    if (isAdminConfigured() && !verifyAdminPassword(curPwd)) {
      logSecurityEvent({
        eventType: 'ADMIN_UPDATE_DENIED',
        severity: 'high',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        username: getCurrentAudit().userName || 'Administrateur',
        message: 'Mise à jour configuration Licence Éditeur refusée (mot de passe Admin invalide).',
        blocked: true,
      });
      res.status(401).json({ error: 'INVALID_ADMIN_PASSWORD' });
      return;
    }

    const vendorInfo = getEffectiveVendorPublicKeyInfo();
    let normalizedPubKeyToSave: string | undefined;
    if (!vendorInfo.pinnedByEnv && typeof body?.publicKey === 'string') {
      const trimmedPub = body.publicKey.trim();
      if (!trimmedPub) {
        normalizedPubKeyToSave = '';
      } else {
        const parsed = normalizeVendorPublicKeySync(trimmedPub);
        if (!parsed) {
          res.status(400).json({ error: 'INVALID_VENDOR_PUBLIC_KEY' });
          return;
        }
        normalizedPubKeyToSave = parsed.gapub;
      }
    }

    const remoteInfo = getEffectiveRemoteLicenseUrlInfo();
    let remoteUrlToSave: string | undefined;
    if (!remoteInfo.pinnedByEnv && typeof body?.remoteLicenseUrl === 'string') {
      const trimmedUrl = body.remoteLicenseUrl.trim().slice(0, 500);
      if (!trimmedUrl) {
        remoteUrlToSave = '';
      } else {
        try {
          const validated = await assertSafeOutboundLicenseUrlNode(trimmedUrl);
          remoteUrlToSave = validated.toString();
        } catch {
          res.status(400).json({ error: 'INVALID_REMOTE_LICENSE_URL' });
          return;
        }
      }
    }

    const tx = db.transaction(() => {
      if (normalizedPubKeyToSave !== undefined) {
        setShopSetting('vendor_recovery_public_key', normalizedPubKeyToSave);
      }
      if (typeof body?.edition === 'string') {
        setShopSetting('vendor_edition', sanitizeEditionLabel(body.edition));
      }
      if (typeof body?.supportWhatsapp === 'string') {
        const cleanWa = body.supportWhatsapp.replace(/[^0-9+]/g, '').slice(0, 24);
        setShopSetting('vendor_support_whatsapp', cleanWa);
      }
      if (remoteUrlToSave !== undefined) {
        setShopSetting('license_remote_url', remoteUrlToSave);
      }
      if (body?.trialDays !== undefined && body?.trialDays !== null) {
        setShopSetting('license_trial_days', String(clampTrialDays(body.trialDays, 7)));
      }
    });
    tx();

    logSecurityEvent({
      eventType: 'ADMIN_SECURITY_UPDATED',
      severity: 'low',
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: getCurrentAudit().userName || 'Administrateur',
      message: 'Configuration licence / essai éditeur mise à jour.',
      blocked: false,
    });

    res.json({
      ok: true,
      auth: buildAuthStatusPayload(getCurrentAudit()),
      license: evaluateServerLicenseState(),
    });
  });

  app.get('/api/license/status', (_req: Request, res: Response) => {
    try {
      const license = evaluateServerLicenseState();
      res.json({ ok: true, license });
    } catch {
      res.status(500).json({ error: 'LICENSE_STATUS_ERROR' });
    }
  });

  app.put('/api/license/public-key', (req: Request, res: Response) => {
    const body = req.body as { publicKeyB64?: string };
    const parsed = normalizeVendorPublicKeySync(body?.publicKeyB64 || '');
    if (!parsed) {
      res.status(400).json({ error: 'INVALID_PUBLIC_KEY' });
      return;
    }
    const existing = getEffectiveVendorPublicKeyInfo();
    if (existing.pinnedByEnv) {
      res.status(409).json({ error: 'PUBLIC_KEY_LOCKED_BY_ENV' });
      return;
    }
    if (existing.gapub && existing.gapub !== parsed.gapub) {
      res.status(409).json({ error: 'PUBLIC_KEY_ALREADY_SET' });
      return;
    }
    setShopSetting('vendor_recovery_public_key', parsed.gapub);
    res.json({ ok: true, publicKeyB64: parsed.gapub });
  });

  app.post('/api/license/activate', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const lockKeys = [`ip:${ip}`, `license:${ip}`];
    const retryAfterSeconds = getActiveLockoutRemainingSec(lockKeys);
    if (retryAfterSeconds > 0) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({ error: 'RATE_LIMITED_LOCKOUT', retryAfterSeconds });
      return;
    }

    const body = req.body as { licenseCode?: string; token?: string; publicKeyB64?: string };
    const rawCode =
      typeof body?.licenseCode === 'string'
        ? body.licenseCode
        : typeof body?.token === 'string'
          ? body.token
          : '';
    const cleanedCode = stripInvisibleChars(rawCode);
    if (!cleanedCode) {
      recordFailedAuthAttempt(req, lockKeys, 'license:activate');
      res.status(400).json({ error: 'LICENSE_INVALID_FORMAT' });
      return;
    }

    const vendorInfo = getEffectiveVendorPublicKeyInfo();
    const candidatePub = vendorInfo.gapub || String(body?.publicKeyB64 || '').trim();
    if (!candidatePub) {
      res.status(400).json({ error: 'VENDOR_RECOVERY_NOT_CONFIGURED' });
      return;
    }

    const installId = getOrCreateInstallId();
    const edition = getEffectiveVendorEdition();
    const currentLicense = evaluateServerLicenseState();
    const lastSeenMs = Date.parse(
      getShopSetting('license_trial_last_seen_at') || currentLicense.trialStartedAt
    );
    const nowMs = Date.now();
    const effectiveNowUnix = Math.floor(
      Math.max(nowMs, Number.isFinite(lastSeenMs) ? lastSeenMs : nowMs) / 1000
    );

    const verification = verifyVendorLicenseCodeNode({
      rawCode: cleanedCode,
      publicKeyInput: candidatePub,
      currentInstallId: installId,
      currentEdition: edition,
      nowUnix: effectiveNowUnix,
    });

    if (verification.ok === false) {
      recordFailedAuthAttempt(req, lockKeys, `license:${verification.reason}`);
      res.status(400).json({ error: verification.apiError });
      return;
    }

    clearFailedAuthAttempts(lockKeys);
    const nowIso = new Date(nowMs).toISOString();
    const normalizedPub = normalizeVendorPublicKeySync(candidatePub);
    const tx = db.transaction(() => {
      setShopSetting('license_offline_token', verification.normalizedToken);
      setShopSetting('license_activation_token', verification.normalizedToken);
      setShopSetting('license_activated_at', nowIso);
      if (!vendorInfo.gapub && normalizedPub) {
        setShopSetting('vendor_recovery_public_key', normalizedPub.gapub);
      }
      if (
        getShopSetting('license_remote_status').trim().toLowerCase() === 'expired' &&
        (verification.plan === 'FULL' || verification.plan === 'SUB')
      ) {
        setShopSetting('license_remote_status', '');
      }
    });
    tx();

    logSecurityEvent({
      eventType: 'LICENSE_ACTIVATED',
      severity: 'low',
      ipAddress: ip,
      userAgent: String(req.headers['user-agent'] || ''),
      routePath: req.path,
      username: getCurrentAudit().userName || 'Administrateur',
      message: `Licence activée (${verification.plan} · nonce ${verification.nonce}).`,
      blocked: false,
    });

    res.json({ ok: true, license: evaluateServerLicenseState() });
  });

  app.post('/api/license/sync-check', async (_req: Request, res: Response) => {
    try {
      const license = await syncRemoteLicenseStatusNode();
      res.json({ ok: true, license });
    } catch {
      res.status(500).json({ error: 'LICENSE_SYNC_ERROR', license: evaluateServerLicenseState() });
    }
  });

  const requireVendorMasterToken = (req: Request, res: Response): boolean => {
    const masterToken = (process.env.VENDOR_MASTER_TOKEN || '').trim();
    if (!masterToken) {
      res.status(503).json({ error: 'VENDOR_MASTER_TOKEN_NOT_CONFIGURED' });
      return false;
    }
    const authHeader = String(req.headers.authorization || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const headerToken = String(req.headers['x-vendor-token'] || '').trim();
    const candidate = bearer || headerToken;
    if (!candidate || !safeEqualStrings(candidate, masterToken)) {
      logSecurityEvent({
        eventType: 'VENDOR_API_UNAUTHORIZED',
        severity: 'high',
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
        routePath: req.path,
        message: 'Tentative non autorisée sur /api/vendor/licenses.',
        blocked: true,
      });
      res.status(401).json({ error: 'UNAUTHORIZED_VENDOR_TOKEN' });
      return false;
    }
    return true;
  };

  interface VendorLicenseRow {
    install_id: string;
    client_name: string;
    edition: string;
    status: string;
    plan: string;
    expires_at: string;
    trial_days: number;
    license_code: string;
    message: string;
    notes: string;
    created_at: string;
    updated_at: string;
  }

  app.get('/api/license/check', (req: Request, res: Response) => {
    const rawId = typeof req.query.installId === 'string' ? req.query.installId : '';
    const installId = sanitizeInstallId(rawId);
    if (!installId) {
      res.status(400).json({ error: 'INVALID_INSTALL_ID' });
      return;
    }
    const edition = sanitizeEditionLabel(
      typeof req.query.edition === 'string' ? req.query.edition : getEnvEditionLabel()
    );
    const nowIso = new Date().toISOString();
    let row = db
      .prepare('SELECT * FROM vendor_licenses WHERE install_id = ?')
      .get(installId) as VendorLicenseRow | undefined;

    if (!row) {
      const defDays = getEnvTrialDays();
      const trialExpIso = new Date(Date.now() + defDays * 86_400_000).toISOString();
      db.prepare(
        `INSERT INTO vendor_licenses (
          install_id, client_name, edition, status, plan, expires_at, trial_days,
          license_code, message, notes, created_at, updated_at
        ) VALUES (?, '', ?, 'trial', 'TRIAL', ?, ?, '', '', '', ?, ?)`
      ).run(installId, edition, trialExpIso, defDays, nowIso, nowIso);
      row = db
        .prepare('SELECT * FROM vendor_licenses WHERE install_id = ?')
        .get(installId) as VendorLicenseRow;
    }

    if (row.status === 'active' && row.expires_at) {
      const expMs = Date.parse(row.expires_at);
      if (Number.isFinite(expMs) && Date.now() >= expMs) {
        db.prepare("UPDATE vendor_licenses SET status = 'expired', updated_at = ? WHERE install_id = ?").run(
          nowIso,
          installId
        );
        row = { ...row, status: 'expired', updated_at: nowIso };
      }
    }

    res.json({
      installId: row.install_id,
      edition: row.edition,
      status: row.status,
      plan: row.plan,
      expiresAt: row.expires_at,
      trialDays: row.trial_days,
      licenseCode: row.license_code,
      message: row.message,
      serverTime: nowIso,
    });
  });

  app.get('/api/vendor/licenses', (req: Request, res: Response) => {
    if (!requireVendorMasterToken(req, res)) return;
    const rows = db
      .prepare('SELECT * FROM vendor_licenses ORDER BY updated_at DESC LIMIT 500')
      .all() as VendorLicenseRow[];
    res.json({
      ok: true,
      licenses: rows.map((r) => ({
        installId: r.install_id,
        clientName: r.client_name,
        edition: r.edition,
        status: r.status,
        plan: r.plan,
        expiresAt: r.expires_at,
        trialDays: r.trial_days,
        licenseCode: r.license_code,
        message: r.message,
        notes: r.notes,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  });

  app.post('/api/vendor/licenses', (req: Request, res: Response) => {
    if (!requireVendorMasterToken(req, res)) return;

    const body = req.body as Record<string, unknown>;
    const rawId = String(body?.installId || body?.targetId || '');
    const installId = sanitizeInstallId(rawId);
    if (!installId) {
      res.status(400).json({ error: 'INVALID_INSTALL_ID' });
      return;
    }

    const clientName =
      typeof body?.clientName === 'string' ? body.clientName.trim().slice(0, 120) : '';
    const edition = sanitizeEditionLabel(
      typeof body?.edition === 'string' ? body.edition : getEnvEditionLabel()
    );
    const statusRaw = String(body?.status || 'active').trim().toLowerCase();
    const status = ['trial', 'active', 'suspended', 'expired'].includes(statusRaw)
      ? statusRaw
      : 'active';
    const planRaw = String(body?.plan || 'FULL').trim().toUpperCase();
    const plan = ['TRIAL', 'TRIAL_EXT', 'FULL', 'SUB'].includes(planRaw) ? planRaw : 'FULL';
    const expiresAt = typeof body?.expiresAt === 'string' ? body.expiresAt.trim().slice(0, 48) : '';
    const trialDays = clampTrialDays(body?.trialDays ?? getEnvTrialDays(), 7);
    const rawLicCode =
      typeof body?.licenseCode === 'string'
        ? body.licenseCode
        : typeof body?.token === 'string'
          ? body.token
          : '';
    const licenseCode = stripInvisibleChars(rawLicCode).slice(0, 600);
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 240) : '';
    const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 240) : '';
    const nowIso = new Date().toISOString();

    const existing = db
      .prepare('SELECT created_at FROM vendor_licenses WHERE install_id = ?')
      .get(installId) as { created_at: string } | undefined;
    const createdAt = existing?.created_at || nowIso;

    db.prepare(
      `INSERT INTO vendor_licenses (
        install_id, client_name, edition, status, plan, expires_at, trial_days,
        license_code, message, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(install_id) DO UPDATE SET
        client_name = excluded.client_name,
        edition = excluded.edition,
        status = excluded.status,
        plan = excluded.plan,
        expires_at = excluded.expires_at,
        trial_days = excluded.trial_days,
        license_code = excluded.license_code,
        message = excluded.message,
        notes = excluded.notes,
        updated_at = excluded.updated_at`
    ).run(
      installId,
      clientName,
      edition,
      status,
      plan,
      expiresAt,
      trialDays,
      licenseCode,
      message,
      notes,
      createdAt,
      nowIso
    );

    res.json({
      ok: true,
      entry: {
        installId,
        clientName,
        edition,
        status,
        plan,
        expiresAt,
        trialDays,
        licenseCode,
        message,
        notes,
        createdAt,
        updatedAt: nowIso,
      },
    });
  });

  app.delete('/api/vendor/licenses/:installId', (req: Request, res: Response) => {
    if (!requireVendorMasterToken(req, res)) return;
    const installId = sanitizeInstallId(String(req.params.installId || ''));
    if (!installId) {
      res.status(400).json({ error: 'INVALID_INSTALL_ID' });
      return;
    }
    db.prepare('DELETE FROM vendor_licenses WHERE install_id = ?').run(installId);
    res.json({ ok: true, installId });
  });

  app.get('/', (req: Request, res: Response, next: NextFunction) => {
    const rawPair = typeof req.query.lanPair === 'string' ? req.query.lanPair.trim() : '';
    if (!rawPair) {
      next();
      return;
    }
    if (isValidLanTokenCandidate(rawPair)) {
      const secureFlag = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader(
        'Set-Cookie',
        `${LAN_PAIR_COOKIE_NAME}=${encodeURIComponent(rawPair)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secureFlag}`
      );
    }
    res.redirect(302, '/');
  });

  const guideAppRoot = process.env.APP_ROOT?.trim()
    ? path.resolve(process.env.APP_ROOT.trim())
    : process.cwd();
  const guideDocsDir = path.join(guideAppRoot, 'docs', 'guide-utilisateur');
  const guideDistDir = path.join(guideAppRoot, 'dist', 'guide-utilisateur');
  const guideStaticDir = fs.existsSync(guideDocsDir)
    ? guideDocsDir
    : fs.existsSync(guideDistDir)
      ? guideDistDir
      : null;
  if (guideStaticDir) {
    app.use(
      '/guide-utilisateur',
      express.static(guideStaticDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
  }

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const appRoot = process.env.APP_ROOT?.trim()
      ? path.resolve(process.env.APP_ROOT.trim())
      : process.cwd();
    // Serve generated/seeded local images in production builds
    app.use('/src/assets/images', express.static(path.join(appRoot, 'src', 'assets', 'images')));
    const distPath = path.join(appRoot, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  let serverAutoBackupInFlight = false;

  const toLocalDateStr = (d: Date) => {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const runServerAutoBackupIfDue = async () => {
    if (serverAutoBackupInFlight) return;
    try {
      const enabledRow = db
        .prepare("SELECT value FROM shop_settings WHERE key = 'auto_backup_enabled'")
        .get() as { value: string } | undefined;
      if (enabledRow?.value === '0') return;

      const timeRow = db
        .prepare("SELECT value FROM shop_settings WHERE key = 'auto_backup_time'")
        .get() as { value: string } | undefined;
      const targetTime = normalizeBackupTime(timeRow?.value);

      const now = new Date();
      const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (nowHHMM < targetTime) return;

      const lastRow = db
        .prepare("SELECT value FROM shop_settings WHERE key = 'server_last_auto_backup_at'")
        .get() as { value: string } | undefined;
      const todayKey = toLocalDateStr(now);
      if (lastRow?.value) {
        const lastDate = new Date(lastRow.value);
        if (!Number.isNaN(lastDate.getTime()) && toLocalDateStr(lastDate) === todayKey) {
          return;
        }
      }

      serverAutoBackupInFlight = true;
      const payload = collectFullBackupPayload();
      const zipBytes = await generateBackupZipUint8Array(payload);
      const filename = buildBackupFilename(now, 'sauvegarde-auto');
      fs.writeFileSync(resolveConfinedPath(BACKUPS_DIR, filename), Buffer.from(zipBytes));
      db.prepare(
        "INSERT OR REPLACE INTO shop_settings (key, value) VALUES ('server_last_auto_backup_at', ?)"
      ).run(now.toISOString());

      // Keep only the most recent 14 automatic server archives
      const archiveFiles = fs
        .readdirSync(BACKUPS_DIR)
        .filter((f) => f.endsWith('.zip'))
        .sort();
      while (archiveFiles.length > 14) {
        const oldest = archiveFiles.shift();
        if (oldest) {
          fs.unlinkSync(resolveConfinedPath(BACKUPS_DIR, oldest));
        }
      }
    } catch (err) {
      console.error('Automatic server backup check failed:', err);
    } finally {
      serverAutoBackupInFlight = false;
    }
  };

  setInterval(() => {
    void runServerAutoBackupIfDue();
  }, 60_000);
  setTimeout(() => {
    void runServerAutoBackupIfDue();
  }, 5000);

  if (getShopSetting('lan_sync_enabled') === '1') {
    const savedLanPort = clampLanPort(getShopSetting('lan_sync_port') || 3789);
    await startLanHttpServer(savedLanPort);
  }

  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST?.trim() || '0.0.0.0';
  app.listen(port, host, () => {
    console.log(`Gestion Antiquités server listening on ${host}:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
