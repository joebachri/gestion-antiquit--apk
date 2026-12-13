export type Language = 'fr' | 'ar' | 'en' | 'es';

export interface ProductPhoto {
  id: string;
  productId: string;
  photoCode: string;
  imageData: string;
  sortOrder: number;
  createdAt: string;
}

export interface Product {
  id: string;
  code: string;
  qrToken?: string;
  name: string;
  nameFr?: string;
  nameAr?: string;
  description: string;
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
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  thicknessCm: number;
  piecesCount: number;
  quantity: number;
  referencePrice: number;
  expenses: number;
  sellingPrice: number;
  addedDate: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
  photos: ProductPhoto[];
}

export interface InventorySummary {
  totalReferences: number;
  totalUnits: number;
  totalSellingValue: number;
  totalReferenceCost: number;
}

export type PrinterMode = 'pdf_system' | 'thermal_bt' | 'browser';
export type PrinterPaperFormat = 'a4' | 'label_50x30' | 'label_40x30' | 'roll_58' | 'roll_80';

export interface SavedPrinterProfile {
  id: string;
  name: string;
  mode: PrinterMode;
  paper: PrinterPaperFormat;
  isBluetooth?: boolean;
}

export type BarcodeScannerMode = 'hybrid' | 'hid_keyboard' | 'usb_serial' | 'camera_only';
export type BarcodeScannerSuffix = 'enter' | 'tab' | 'none';

export interface ShopSettings {
  customLogo: string;
  storeName?: string;
  currency: string;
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
  printerMode?: PrinterMode;
  printerPaper?: PrinterPaperFormat;
  printerName?: string;
  printerLinked?: boolean;
  savedPrinters?: SavedPrinterProfile[];
  activePrinterId?: string;
  publicAppUrl?: string;
  autoBackupEnabled?: boolean;
  autoBackupTime?: string;
  lastAutoBackupAt?: string;
  scannerEnabled?: boolean;
  scannerMode?: BarcodeScannerMode;
  scannerDeviceName?: string;
  scannerSuffixKey?: BarcodeScannerSuffix;
  scannerAzertyFix?: boolean;
  scannerInterKeyMs?: number;
  scannerMinLength?: number;
  scannerPrefixStrip?: string;
  scannerSuffixStrip?: string;
  scannerSoundBeep?: boolean;
  scannerContinuousScan?: boolean;
  scannerSerialBaudRate?: number;
  adminConfigured?: boolean;
  adminRecoveryQuestion?: string;
  syncEnabled?: boolean;
  syncServerUrl?: string;
  syncWorkspaceId?: string;
  syncWorkspaceSecret?: string;
  syncDeviceName?: string;
  lastSyncAt?: string;
  autoSyncEnabled?: boolean;
  tpeProvider?: TpeProviderKind;
  tpeReaderId?: string;
  tpeReaderLabel?: string;
  tpeCurrency?: string;
  tpeSerialBaudRate?: number;
}

export type CardTransactionStatus = 'accepted' | 'declined' | 'pending' | 'cancelled';

export type CardBrand =
  | 'visa'
  | 'mastercard'
  | 'cb'
  | 'amex'
  | 'maestro'
  | 'discover'
  | 'diners'
  | 'unionpay'
  | 'other';

export type TpeProviderKind =
  | 'manual_tpe'
  | 'stripe_terminal'
  | 'sumup_cloud'
  | 'square_terminal'
  | 'concert_serial'
  | 'concert_local';

export interface CardTerminalDetails {
  status: CardTransactionStatus;
  authorizationCode: string;
  transactionReference: string;
  cardBrand: CardBrand;
  cardBrandLabel?: string;
  maskedPanLast4: string;
  terminalId?: string;
  provider?: TpeProviderKind;
  aid?: string;
  capturedAt?: string;
}

export interface TpeReaderInfo {
  id: string;
  label: string;
  provider: TpeProviderKind;
  status: 'online' | 'offline' | 'unknown';
  serialNumber?: string;
}

export interface TpeProviderAvailability {
  provider: TpeProviderKind;
  configured: boolean;
  label: string;
  mode: 'cloud' | 'serial' | 'lan' | 'manual';
}

export interface TpeStatusResponse {
  providers: TpeProviderAvailability[];
  webSerialSupported?: boolean;
}

export interface TpeChargeSession {
  sessionId: string;
  provider: TpeProviderKind;
  status: CardTransactionStatus;
  amount: number;
  currency: string;
  cardDetails?: CardTerminalDetails;
  errorMessage?: string;
}

export interface ProductPayload {
  code?: string;
  name: string;
  nameFr?: string;
  nameAr?: string;
  description: string;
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
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  thicknessCm: number;
  piecesCount: number;
  quantity: number;
  referencePrice: number;
  expenses: number;
  sellingPrice: number;
  addedDate: string;
  photos: Array<{ id?: string; imageData: string }>;
  regenerateCode?: boolean;
  entryBeNumber?: string;
  entryBcNumber?: string;
  entryDevisNumber?: string;
  entryDate?: string;
  createEntrySlip?: boolean;
  printEntrySlip?: boolean;
}

export type ExcelImportMode = 'skip' | 'update';

export interface ExcelImportResult {
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  products: Product[];
  summary: InventorySummary;
}

export type ProductHistoryEventType =
  | 'created'
  | 'updated'
  | 'qr_scanned'
  | 'sold'
  | 'restocked'
  | 'invoice_created'
  | 'adjusted'
  | 'transferred';

export interface ProductHistoryEvent {
  id: string;
  productId: string;
  eventType: ProductHistoryEventType;
  summary: string;
  details: string;
  quantityDelta: number;
  quantityAfter: number;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export type PosDocumentType = 'bl' | 'facture';

export interface PosPaymentSplit {
  method: Exclude<PurchasePaymentMethod, 'mixed'>;
  amount: number;
  cardDetails?: CardTerminalDetails;
  transferDetails?: PaymentTransferDetails;
}

export interface PosSummary {
  totalInvoices: number;
  totalFormalInvoices: number;
  totalBlCount: number;
  todayBlCount: number;
  totalUnitsSold: number;
  totalRevenueMad: number;
  totalProfitMad: number;
  nextBlSeq: number;
}

export interface PosInvoiceItem {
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

export interface PosInvoice {
  id: string;
  invoiceNumber: string;
  documentType?: PosDocumentType;
  blNumber?: string;
  productId: string;
  productCode: string;
  productName: string;
  category?: string;
  warehouseId?: string;
  warehouseName?: string;
  items?: PosInvoiceItem[];
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  purchasePrice: number;
  paymentMethod: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentDetails?: TransferPaymentDetails;
  paymentDetailsList?: TransferPaymentDetails[];
  cardDetails?: CardTerminalDetails;
  saleDate: string;
  notes: string;
  printCount?: number;
  convertedCreditSlipIds?: string[];
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface PosSaleItemPayload {
  productId: string;
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
}

export interface PosSalePayload {
  productId?: string;
  quantity?: number;
  unitPrice?: number;
  items?: PosSaleItemPayload[];
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  paymentMethod?: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentInstruments?: PosSaleInstrumentInput[];
  paymentDetails?: TransferPaymentDetails;
  paymentDetailsList?: TransferPaymentDetails[];
  cardDetails?: CardTerminalDetails;
  documentType?: PosDocumentType;
  blNumber?: string;
  saleDate?: string;
  notes?: string;
  source?: 'qr_scan' | 'pos_manual';
}

export interface ProductDigitalFile {
  product: Product;
  invoices: PosInvoice[];
  shipments?: ShippingSlip[];
  history: ProductHistoryEvent[];
  salesStats: {
    totalUnitsSold: number;
    totalRevenueMad: number;
    totalInvoices: number;
    lastSaleDate: string;
  };
  snapshotExtras?: {
    storeName?: string;
    whatsappPhone?: string;
  };
}

export interface MetaIgAccount {
  id: string;
  username: string;
  name?: string;
  profilePictureUrl?: string;
}

export interface MetaPageAccount {
  id: string;
  name: string;
  pictureUrl?: string;
  igAccount?: MetaIgAccount;
}

export interface MetaAuthStatus {
  configured: boolean;
  callbackUrl: string;
  connected: boolean;
  userName?: string;
  userPicture?: string;
  pages: MetaPageAccount[];
  selectedPageId?: string;
  selectedIgId?: string;
}

export interface FacebookPublishPayload {
  message: string;
  mediaDataUrl?: string;
  mediaType?: 'image' | 'video' | 'none';
  pageId?: string;
}

export interface InstagramPublishPayload {
  caption: string;
  mediaDataUrl: string;
  publishMode: 'post' | 'reel';
  shareToFeed?: boolean;
  location?: string;
  igAccountId?: string;
}

export type CustomerCategory = 'seller' | 'hobbyist' | 'regular' | 'other';

export type CashAgencyPaymentMethod =
  | 'wafacash'
  | 'cashplus'
  | 'chaabicash'
  | 'baridcash'
  | 'damancash';

export type MoneyTransferProvider = CashAgencyPaymentMethod;

export interface PaymentTransferDetails {
  method?: CashAgencyPaymentMethod | 'transfer';
  name: string;
  fullName?: string;
  address: string;
  phone: string;
  depositNumber: string;
}

export type PurchasePaymentMethod =
  | 'cash'
  | 'transfer'
  | 'check'
  | 'bill_of_exchange'
  | 'card'
  | 'wafacash'
  | 'cashplus'
  | 'chaabicash'
  | 'baridcash'
  | 'damancash'
  | 'credit'
  | 'mixed'
  | 'other';

export interface TransferPaymentDetails {
  method: MoneyTransferProvider | 'transfer';
  fullName: string;
  address: string;
  phone: string;
  depositNumber: string;
  bankName?: string;
  transferDate?: string;
  amount?: number;
  notes?: string;
}

export type PaymentInstrumentType = 'check' | 'bill_of_exchange' | 'card';

export type PaymentInstrumentStatus =
  | 'pending'
  | 'deposited'
  | 'collected'
  | 'bounced'
  | 'cancelled';

export type PaymentInstrumentDirection = 'incoming' | 'outgoing';

export type PaymentInstrumentPartyRole = 'client' | 'administration';

export type PaymentInstrumentSourceType =
  | 'pos_invoice'
  | 'customer_purchase'
  | 'customer_credit_tx'
  | 'supplier_purchase'
  | 'purchase_order'
  | 'manual';

export type PortfolioAlertSeverity = 'bounced' | 'overdue' | 'today' | 'due_soon';

export interface PortfolioDueAlert {
  id: string;
  instrument: PaymentInstrument;
  severity: PortfolioAlertSeverity;
  daysDelta: number;
}

export interface PosSaleInstrumentInput {
  instrumentType: PaymentInstrumentType;
  direction?: PaymentInstrumentDirection;
  partyRole?: PaymentInstrumentPartyRole;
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

export interface PaymentInstrument {
  id: string;
  instrumentType: PaymentInstrumentType;
  direction?: PaymentInstrumentDirection;
  partyRole?: PaymentInstrumentPartyRole;
  sourceType?: PaymentInstrumentSourceType;
  sourceId?: string;
  invoiceId: string;
  invoiceNumber: string;
  blNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  supplierId?: string;
  supplierName?: string;
  supplierPhone?: string;
  holderName: string;
  bankName: string;
  instrumentNumber: string;
  amount: number;
  receiptDate: string;
  dueDate: string;
  status: PaymentInstrumentStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface PaymentInstrumentPayload {
  instrumentType: PaymentInstrumentType;
  direction?: PaymentInstrumentDirection;
  partyRole?: PaymentInstrumentPartyRole;
  sourceType?: PaymentInstrumentSourceType;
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
  holderName: string;
  bankName: string;
  instrumentNumber: string;
  amount: number;
  receiptDate: string;
  dueDate: string;
  status?: PaymentInstrumentStatus;
  notes?: string;
}

export interface PaymentPortfolioSummary {
  totalCount: number;
  pendingCount: number;
  pendingAmountMad: number;
  dueSoonCount: number;
  dueSoonAmountMad: number;
  collectedCount: number;
  collectedAmountMad: number;
  bouncedCount: number;
  bouncedAmountMad: number;
  incomingPendingCount?: number;
  incomingPendingAmountMad?: number;
  outgoingPendingCount?: number;
  outgoingPendingAmountMad?: number;
  incomingDueSoonCount?: number;
  incomingDueSoonAmountMad?: number;
  outgoingDueSoonCount?: number;
  outgoingDueSoonAmountMad?: number;
  incomingCollectedCount?: number;
  incomingCollectedAmountMad?: number;
  outgoingCollectedCount?: number;
  outgoingCollectedAmountMad?: number;
  incomingBouncedCount?: number;
  incomingBouncedAmountMad?: number;
  outgoingBouncedCount?: number;
  outgoingBouncedAmountMad?: number;
  overdueCount?: number;
  overdueAmountMad?: number;
  todayCount?: number;
  todayAmountMad?: number;
  urgentCount?: number;
}

export type CustomerImageSource = 'facebook' | 'instagram' | 'website' | 'upload';

export interface CustomerGalleryImage {
  id: string;
  customerId: string;
  title: string;
  source: CustomerImageSource;
  sourceUrl: string;
  imageData: string;
  createdAt: string;
}

export interface CustomerGalleryPayload {
  title?: string;
  source: CustomerImageSource;
  sourceUrl?: string;
  imageData?: string;
  imageUrl?: string;
}

export type CustomerCreditTransactionType = 'loan' | 'repayment';

export interface CustomerCreditTransaction {
  id: string;
  customerId: string;
  txType: CustomerCreditTransactionType;
  amount: number;
  txDate: string;
  paymentMethod: PurchasePaymentMethod;
  paymentInstruments?: PosSaleInstrumentInput[];
  reference: string;
  notes: string;
  createdAt: string;
}

export interface CustomerCreditTransactionPayload {
  txType: CustomerCreditTransactionType;
  amount: number;
  txDate?: string;
  paymentMethod?: PurchasePaymentMethod;
  paymentInstruments?: PosSaleInstrumentInput[];
  reference?: string;
  notes?: string;
}

export interface CustomerPurchase {
  id: string;
  customerId: string;
  productId?: string;
  productCode: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  creditAmount?: number;
  purchaseDate: string;
  paymentMethod: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentInstruments?: PosSaleInstrumentInput[];
  cardDetails?: CardTerminalDetails;
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  category: CustomerCategory;
  notes: string;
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
  createdAt: string;
  updatedAt: string;
  purchases: CustomerPurchase[];
  gallery: CustomerGalleryImage[];
  creditTransactions?: CustomerCreditTransaction[];
}

export interface CustomerSummary {
  totalCustomers: number;
  totalPurchases: number;
  totalRevenueMad: number;
}

export interface CustomerPayload {
  name: string;
  phone: string;
  address: string;
  city: string;
  category: CustomerCategory;
  notes: string;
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
}

export interface CustomerPurchasePayload {
  productId?: string;
  productCode: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  creditAmount?: number;
  purchaseDate: string;
  paymentMethod: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentInstruments?: PosSaleInstrumentInput[];
  cardDetails?: CardTerminalDetails;
  notes: string;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  location: string;
  address: string;
  phone: string;
  managerName: string;
  notes: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WarehousePayload {
  name: string;
  location: string;
  address: string;
  phone: string;
  managerName: string;
  notes: string;
  isDefault?: boolean;
}

export type SupplierCategory = 'artisan' | 'wholesaler' | 'collector' | 'other';

export interface SupplierGalleryImage {
  id: string;
  supplierId: string;
  title: string;
  source: CustomerImageSource;
  sourceUrl: string;
  imageData: string;
  createdAt: string;
}

export interface SupplierGalleryPayload {
  title?: string;
  source: CustomerImageSource;
  sourceUrl?: string;
  imageData?: string;
  imageUrl?: string;
}

export interface SupplierPurchase {
  id: string;
  supplierId: string;
  productId?: string;
  productCode: string;
  productName: string;
  category?: string;
  warehouseId?: string;
  warehouseName?: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  purchaseDate: string;
  paymentMethod: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentDetails?: PaymentTransferDetails;
  paymentInstruments?: PosSaleInstrumentInput[];
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  category: SupplierCategory;
  notes: string;
  facebookUrl?: string;
  instagramUrl?: string;
  websiteUrl?: string;
  createdAt: string;
  updatedAt: string;
  purchases: SupplierPurchase[];
  gallery: SupplierGalleryImage[];
}

export interface SupplierSummary {
  totalSuppliers: number;
  totalPurchases: number;
  totalSpentMad: number;
}

export interface SupplierPayload {
  name: string;
  phone: string;
  address: string;
  city: string;
  category: SupplierCategory;
  notes: string;
  facebookUrl?: string;
  instagramUrl?: string;
  websiteUrl?: string;
}

export interface SupplierPurchasePayload {
  productId?: string;
  productCode: string;
  productName: string;
  category?: string;
  warehouseId?: string;
  warehouseName?: string;
  quantity: number;
  unitCost: number;
  purchaseDate: string;
  paymentMethod: PurchasePaymentMethod;
  paymentBreakdown?: PosPaymentSplit[];
  paymentDetails?: PaymentTransferDetails;
  paymentInstruments?: PosSaleInstrumentInput[];
  notes: string;
}

export type AdjustmentType =
  | 'deduction'
  | 'restock'
  | 'damage'
  | 'loss'
  | 'transfer'
  | 'correction';

export interface InventoryAdjustment {
  id: string;
  referenceNumber: string;
  adjustmentType: AdjustmentType;
  warehouseId: string;
  warehouseName: string;
  targetWarehouseId: string;
  targetWarehouseName: string;
  productId: string;
  productCode: string;
  productName: string;
  category: string;
  color: string;
  supplierId: string;
  supplierName: string;
  quantityBefore: number;
  quantityDelta: number;
  quantityAfter: number;
  unitCost: number;
  totalValue: number;
  reason: string;
  notes: string;
  adjustmentDate: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface InventoryAdjustmentPayload {
  adjustmentType: AdjustmentType;
  warehouseId?: string;
  targetWarehouseId?: string;
  productId: string;
  quantityDelta: number;
  supplierId?: string;
  reason: string;
  notes?: string;
  adjustmentDate?: string;
}

export type ReportType =
  | 'invoice_single'
  | 'invoices_aggregate'
  | 'inventory'
  | 'customers'
  | 'suppliers'
  | 'purchases'
  | 'sales'
  | 'products'
  | 'product_single'
  | 'warehouses'
  | 'cash_register_summary';

export interface ReportFilters {
  reportType: ReportType;
  startDate?: string;
  endDate?: string;
  timeOfDay?: 'all' | 'morning' | 'afternoon';
  warehouseId?: string;
  category?: string;
  productId?: string;
  customerId?: string;
  supplierId?: string;
  invoiceId?: string;
  isCopy?: boolean;
}

export interface PurchaseOrderLineItem {
  productId?: string;
  productCode?: string;
  supplierCode?: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface PurchaseOrder {
  id: string;
  bcNumber: string;
  orderDate: string;
  supplierId: string;
  supplierName: string;
  devisNumber: string;
  shippedTo: string;
  paymentMethod: PurchasePaymentMethod;
  items: PurchaseOrderLineItem[];
  totalHt: number;
  tvaRate: number;
  tvaAmount: number;
  taxExtra: number;
  shippingHandling: number;
  otherAmount: number;
  totalTtc: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface PurchaseOrderPayload {
  bcNumber?: string;
  orderDate: string;
  supplierId?: string;
  supplierName: string;
  devisNumber?: string;
  shippedTo?: string;
  paymentMethod: PurchasePaymentMethod;
  items: PurchaseOrderLineItem[];
  tvaRate?: number;
  taxExtra?: number;
  shippingHandling?: number;
  otherAmount?: number;
  notes?: string;
  paymentInstrument?: PosSaleInstrumentInput;
}

export interface EntrySlip {
  id: string;
  beNumber: string;
  entryDate: string;
  supplierId: string;
  supplierName: string;
  devisNumber: string;
  bcNumber: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface EntrySlipPayload {
  beNumber?: string;
  entryDate: string;
  supplierId?: string;
  supplierName?: string;
  devisNumber?: string;
  bcNumber?: string;
  warehouseId?: string;
  warehouseName?: string;
  productId?: string;
  productCode?: string;
  productName?: string;
  quantity: number;
  unitCost?: number;
  notes?: string;
  incrementStock?: boolean;
}

export interface ExitSlipLineItem {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  quantity: number;
}

export interface ExitSlip {
  id: string;
  bsNumber: string;
  exitDate: string;
  bcNumber: string;
  sourceWarehouseId: string;
  sourceWarehouseName: string;
  targetWarehouseId: string;
  targetWarehouseName: string;
  clientLabel: string;
  items: ExitSlipLineItem[];
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface ExitSlipPayload {
  bsNumber?: string;
  exitDate: string;
  bcNumber?: string;
  sourceWarehouseId: string;
  targetWarehouseId?: string;
  clientLabel?: string;
  items: ExitSlipLineItem[];
  notes?: string;
}

export type CashVoucherDirection = 'out' | 'in';

export type CashExpenseCategory =
  | 'electricity'
  | 'phone'
  | 'supplier'
  | 'rent'
  | 'transport'
  | 'return'
  | 'avoir'
  | 'other';

export interface CashVoucherLineItem {
  quantity: number;
  designation: string;
  amount: number;
  total: number;
}

export interface CashVoucher {
  id: string;
  bcssNumber: string;
  voucherDate: string;
  direction: CashVoucherDirection;
  category: CashExpenseCategory;
  items: CashVoucherLineItem[];
  totalAmount: number;
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface CashVoucherPayload {
  bcssNumber?: string;
  voucherDate: string;
  direction: CashVoucherDirection;
  category: CashExpenseCategory;
  items: CashVoucherLineItem[];
  notes?: string;
}

export interface CreditSlipLineItem {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  quantity: number;
  returnedQuantity?: number;
  unitPrice: number;
  totalPrice: number;
  purchasePrice: number;
}

export interface CreditSlip {
  id: string;
  bcrtNumber: string;
  slipDate: string;
  clientOrderNumber: string;
  customerId: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  items: CreditSlipLineItem[];
  totalAmount: number;
  returnedAmount: number;
  convertedInvoiceId?: string;
  convertedInvoiceNumber?: string;
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface CreditSlipPayload {
  bcrtNumber?: string;
  slipDate: string;
  clientOrderNumber?: string;
  customerId: string;
  items: Array<{
    productId: string;
    unit?: string;
    quantity: number;
    unitPrice: number;
  }>;
  notes?: string;
}

export interface SalesQuoteLineItem {
  productId?: string;
  productCode?: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  totalPrice: number;
}

export interface SalesQuote {
  id: string;
  quoteNumber: string;
  quoteDate: string;
  customerId: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  items: SalesQuoteLineItem[];
  totalPrice: number;
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface SalesQuotePayload {
  quoteNumber?: string;
  quoteDate: string;
  customerId?: string;
  customerName?: string;
  customerAddress?: string;
  customerPhone?: string;
  items: SalesQuoteLineItem[];
  notes?: string;
}

export type ReturnSlipType = 'retour' | 'retour_credit' | 'avoir';

export interface ReturnSlipLineItem {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ReturnSlip {
  id: string;
  returnNumber: string;
  returnType: ReturnSlipType;
  returnDate: string;
  sourceDocumentId: string;
  sourceDocumentNumber: string;
  customerId: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  items: ReturnSlipLineItem[];
  totalAmount: number;
  notes: string;
  createdAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface ReturnSlipPayload {
  returnType: ReturnSlipType;
  returnDate: string;
  sourceDocumentId: string;
  items: Array<{
    productId: string;
    unit?: string;
    quantity: number;
    unitPrice: number;
  }>;
  notes?: string;
}

export type ShippingMethod =
  | 'ctm'
  | 'cashplus'
  | 'chaabicash'
  | 'wafacash'
  | 'amana'
  | 'public_transport'
  | 'transport_company';

export type ShippingStatus = 'pending' | 'shipped' | 'delivered' | 'cancelled';

export interface ShippingSlip {
  id: string;
  shippingNumber: string;
  shippingMethod: ShippingMethod;
  carrierDetails: string;
  recipientName: string;
  recipientAddress: string;
  recipientPhone: string;
  trackingNumber: string;
  productId: string;
  productCode: string;
  productName: string;
  invoiceId: string;
  blNumber: string;
  includeQrCode: boolean;
  qrTargetUrl?: string;
  shipDate: string;
  status: ShippingStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  createdByUserId?: string;
  createdByUserName?: string;
  branchId?: string;
  branchName?: string;
}

export interface ShippingSlipPayload {
  shippingNumber?: string;
  shippingMethod: ShippingMethod;
  carrierDetails?: string;
  recipientName: string;
  recipientAddress: string;
  recipientPhone: string;
  trackingNumber: string;
  productId?: string;
  productCode?: string;
  productName?: string;
  invoiceId?: string;
  blNumber?: string;
  includeQrCode?: boolean;
  qrTargetUrl?: string;
  shipDate: string;
  status?: ShippingStatus;
  notes?: string;
}

export interface AppFullBackupManifest {
  format: 'gestion-antiquites-full-backup';
  version: number;
  exportedAt: string;
  appName: string;
  counts: {
    products: number;
    productHistory: number;
    warehouses: number;
    suppliers: number;
    supplierPurchases: number;
    customers: number;
    customerPurchases: number;
    customerCreditTransactions: number;
    salesInvoices: number;
    paymentInstruments: number;
    inventoryAdjustments: number;
    purchaseOrders?: number;
    entrySlips?: number;
    exitSlips?: number;
    cashVouchers?: number;
    creditSlips?: number;
    salesQuotes?: number;
    returnSlips?: number;
    shippingSlips?: number;
    branches?: number;
    users?: number;
  };
}

export interface BackupMetaConnectionRecord {
  id: string;
  userId: string;
  userName: string;
  userPicture: string;
  userAccessToken: string;
  pagesJson: string;
  selectedPageId: string;
  selectedIgId: string;
  updatedAt: string;
}

export type UserGender = 'male' | 'female';

export type AppSectionKey =
  | 'inventory'
  | 'addProduct'
  | 'caisse'
  | 'invoices'
  | 'portfolio'
  | 'shipments'
  | 'qrScanner'
  | 'customers'
  | 'suppliers'
  | 'purchases'
  | 'adjustments'
  | 'warehouses'
  | 'reports'
  | 'calculator'
  | 'downloads'
  | 'settings';

export interface UserPermissions {
  visibleSections: Record<AppSectionKey, boolean>;
  canCreateSales: boolean;
  canConvertBl: boolean;
  canManageReturns: boolean;
  canManageCreditSlips: boolean;
  canManageQuotes: boolean;
  canManageCashVouchers: boolean;
  canManagePurchases: boolean;
  canManageExitSlips: boolean;
  canManageShipments: boolean;
  canManageProducts: boolean;
  canDeleteRecords: boolean;
  canViewPurchasePrices: boolean;
  canSwitchBranch: boolean;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  managerName: string;
  warehouseId: string;
  warehouseName: string;
  notes: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BranchPayload {
  code?: string;
  name: string;
  address: string;
  phone: string;
  managerName: string;
  warehouseId?: string;
  notes: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export interface AppUser {
  id: string;
  username: string;
  fullName: string;
  gender: UserGender;
  isAdmin: boolean;
  isActive: boolean;
  defaultBranchId: string;
  permissions: UserPermissions;
  createdAt: string;
  updatedAt: string;
}

export interface AppUserBackupRecord extends AppUser {
  passwordHash?: string;
  passwordSalt?: string;
}

export interface AppUserPayload {
  username?: string;
  fullName: string;
  gender: UserGender;
  password?: string;
  isAdmin?: boolean;
  isActive?: boolean;
  defaultBranchId?: string;
  permissions: UserPermissions;
}

export interface PublicUserSummary {
  id: string;
  username: string;
  fullName: string;
  gender: UserGender;
  defaultBranchId: string;
  isAdmin: boolean;
}

export interface AuthSessionInfo {
  adminConfigured: boolean;
  adminRecoveryQuestion: string;
  multiUserActive: boolean;
  authenticated: boolean;
  adminUnlocked: boolean;
  activeUser: AppUser | null;
  activeBranchId: string;
  activeBranchName: string;
  branches: Branch[];
  usersSummary: PublicUserSummary[];
  installId: string;
  edition: string;
  vendorRecoveryConfigured: boolean;
  vendorRecoveryPublicKey: string;
  vendorRecoveryFingerprint: string;
  vendorPublicKeyPinnedByEnv: boolean;
  vendorSupportWhatsapp: string;
  license?: LicenseInfo;
}

export interface AdminSecurityBackupRecord {
  adminConfigured?: boolean;
  adminPasswordHash?: string;
  adminPasswordSalt?: string;
  adminRecoveryQuestion?: string;
  adminRecoveryAnswerHash?: string;
  adminRecoveryAnswerSalt?: string;
}

export interface SyncDeletionTombstone {
  entity: string;
  id: string;
  deletedAt: string;
}

export interface SyncMergeStats {
  added: number;
  updated: number;
  deleted: number;
  totalRecords: number;
}

export interface AppFullBackupPayload {
  manifest: AppFullBackupManifest;
  products: Product[];
  productHistory: ProductHistoryEvent[];
  warehouses: Warehouse[];
  suppliers: Supplier[];
  customers: Customer[];
  salesInvoices: PosInvoice[];
  paymentInstruments: PaymentInstrument[];
  inventoryAdjustments: InventoryAdjustment[];
  purchaseOrders?: PurchaseOrder[];
  entrySlips?: EntrySlip[];
  exitSlips?: ExitSlip[];
  cashVouchers?: CashVoucher[];
  creditSlips?: CreditSlip[];
  salesQuotes?: SalesQuote[];
  returnSlips?: ReturnSlip[];
  shippingSlips?: ShippingSlip[];
  branches?: Branch[];
  users?: AppUserBackupRecord[];
  adminSecurity?: AdminSecurityBackupRecord;
  settings: ShopSettings;
  rawShopSettings: Array<{ key: string; value: string }>;
  metaConnections?: BackupMetaConnectionRecord[];
  uiPreferences?: {
    lang?: Language;
    theme?: 'light' | 'dark';
  };
}

export interface SyncEnvelopePayload {
  format: 'gestion-antiquites-sync';
  version: 1;
  exportedAt: string;
  deviceId: string;
  deviceLabel: string;
  payload: AppFullBackupPayload;
  tombstones: SyncDeletionTombstone[];
}

export interface LanSyncStatus {
  supported: boolean;
  enabled: boolean;
  running: boolean;
  port: number;
  actualPort: number;
  token: string;
  ips: string[];
  urls: string[];
  pairUrls: string[];
  error?: string;
}

export type SecuritySeverity = 'low' | 'medium' | 'high' | 'critical';

export interface SecurityEvent {
  id: string;
  eventType: string;
  severity: SecuritySeverity;
  ipAddress: string;
  userAgent: string;
  routePath: string;
  username: string;
  message: string;
  blocked: boolean;
  createdAt: string;
}

export interface SecurityPolicy {
  maxFailedAttempts: number;
  lockoutMinutes: number;
  sessionIdleMinutes: number;
  blockSuspiciousProbes: boolean;
  requireStrongPasswords: boolean;
}

export interface SecurityActiveSession {
  sessionIdPrefix: string;
  sessionType: 'admin' | 'user';
  userName: string;
  branchName: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface SecurityLockoutEntry {
  key: string;
  reason: string;
  failedCount: number;
  lockedUntil: string;
  lastIp: string;
}

export interface SecurityOverview {
  policy: SecurityPolicy;
  lockedCount: number;
  blockedCount24h: number;
  activeSessionsCount: number;
  lockouts: SecurityLockoutEntry[];
  activeSessions: SecurityActiveSession[];
  recentEvents: SecurityEvent[];
}

export type LicensePlan = 'trial' | 'monthly' | 'yearly' | 'lifetime';

export type LicenseStatusMode = 'trial_active' | 'licensed_active' | 'expired_read_only';

export interface SignedLicensePayload {
  v: 1;
  deviceId: string;
  plan: 'monthly' | 'yearly' | 'lifetime';
  issuedAt: string;
  expiresAt: string | null;
  licenseId: string;
  licenseeName: string;
}

export interface VendorKeyBundle {
  v: 1;
  publicKeyB64: string;
  encryptedPrivateKey: string;
  salt: string;
  iv: string;
  createdAt: string;
}

export interface LicenseStatusInfo {
  deviceId: string;
  trialStartedAt: string;
  trialDays: number;
  trialExpiresAt: string;
  lastSeenAt: string;
  clockTampered: boolean;
  mode: LicenseStatusMode;
  plan: LicensePlan;
  isReadOnly: boolean;
  daysRemaining: number;
  licenseExpiresAt: string | null;
  licenseeName: string;
  licenseId: string;
  publicKeyConfigured: boolean;
  publicKeySource: 'env' | 'settings' | 'none';
  publicKeyB64: string;
  activatedAt: string;
}

export type LicensePlanKind = 'TRIAL' | 'TRIAL_EXT' | 'FULL' | 'SUB';

export type LicenseStatusKind =
  | 'trial'
  | 'licensed_full'
  | 'licensed_sub'
  | 'expired'
  | 'suspended'
  | 'unconfigured';

export interface LicenseInfo {
  enforcementActive: boolean;
  status: LicenseStatusKind;
  plan: LicensePlanKind;
  mode: 'none' | 'trial' | 'offline_code' | 'online_remote' | 'combined';
  installId: string;
  edition: string;
  trialDays: number;
  trialStartedAt: string;
  trialEndsAt: string;
  daysRemaining: number;
  hoursRemaining: number;
  expiresAt: string;
  activatedAt: string;
  licenseNonce?: string;
  remoteUrl: string;
  remoteUrlPinnedByEnv: boolean;
  remoteStatus: '' | 'active' | 'trial' | 'suspended' | 'expired' | 'unreachable';
  remoteMessage: string;
  remoteLastCheckedAt: string;
  clockTampered?: boolean;
  supportWhatsapp?: string;
  publicKeyConfigured: boolean;
}


