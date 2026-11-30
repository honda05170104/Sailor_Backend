import mongoose from 'mongoose';
import { getStoreById } from '../data/stores.js';
import {
  TRANSACTION_ORDER_STATUSES,
  DEFAULT_TRANSACTION_ORDER_STATUS,
  INVOICE_TYPE_VALUES,
  normalizeOrderStatus,
  orderStatusLabel,
  paymentMethodLabel,
  invoiceTypeLabel,
} from '../services/transactions.js';

const transactionItemSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    sku: { type: String, trim: true, default: '' },
    barcode: { type: String, trim: true, default: '' },
    unitPrice: { type: Number, default: 0 },
    quantity: { type: Number, default: 0 },
    subtotal: { type: Number, default: 0 },
  },
  { _id: false }
);

const transactionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    branch: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    /** Sailor-generated order number shown in admin. */
    txnNo: {
      type: String,
      trim: true,
      required: true,
      unique: true,
      index: true,
    },
    pickupNo: { type: String, trim: true, default: '' },
    /** External / imported POS order number (not shown as 訂單編號). */
    orderNo: { type: String, trim: true, default: '', index: true },
    customerName: { type: String, trim: true, default: '' },
    customerMobile: { type: String, trim: true, default: '', index: true },
    source: { type: String, trim: true, default: '' },
    orderStatus: {
      type: String,
      enum: TRANSACTION_ORDER_STATUSES,
      default: DEFAULT_TRANSACTION_ORDER_STATUS,
      index: true,
    },
    paymentStatus: { type: String, trim: true, default: '' },
    shippingStatus: { type: String, trim: true, default: '' },
    tags: { type: String, trim: true, default: '' },
    /** New checkout uses cash/transfer/card. Imports keep free text. */
    paymentMethod: { type: String, trim: true, default: '' },
    totalAmount: { type: Number, default: 0 },
    /** Coupon discount applied at POS checkout (NT$). */
    discountAmount: { type: Number, default: 0, min: 0 },
    /** Points (storedCredit) redeemed at POS checkout (NT$). */
    pointsUsed: { type: Number, default: 0, min: 0 },
    userCoupon: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'UserCoupon',
      default: null,
    },
    /** carrier = 載具, paper = 紙本發票. Empty on older imported rows. */
    invoiceType: {
      type: String,
      trim: true,
      default: '',
      enum: [...INVOICE_TYPE_VALUES, ''],
    },
    /** Carrier barcode or paper invoice number. */
    invoice: { type: String, trim: true, default: '' },
    staff: { type: String, trim: true, default: '' },
    note: { type: String, trim: true, default: '' },
    externalOrderId: { type: String, trim: true, default: '', index: true },
    /** Raw import record this transaction was converted from. */
    importedOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportedOrder',
      default: null,
      index: true,
    },
    items: { type: [transactionItemSchema], default: [] },
    importedAt: { type: Date, default: Date.now },
    /** Original sale time. POS orders parse orderNo (YYYYMMDD-HHMMSS, Asia/Taipei). */
    orderedAt: { type: Date, default: null },
    /** When points cashback was applied; null = pending daily cashback job. */
    cashbackAt: { type: Date, default: null, index: true },
    /** Points granted from this spend order (0 if none / not yet processed). */
    cashbackPoints: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, versionKey: false }
);

transactionSchema.index({ branch: 1, externalOrderId: 1 }, { unique: true });
transactionSchema.index({ user: 1, orderedAt: -1 });

transactionSchema.methods.toSafeJSON = function toSafeJSON() {
  const store = getStoreById(this.branch);
  const orderStatus = normalizeOrderStatus(this.orderStatus);

  return {
    id: this._id,
    user: this.user,
    branch: store || (this.branch ? { id: this.branch, name: '—' } : null),
    txnNo: this.txnNo || '',
    pickupNo: this.pickupNo,
    orderNo: this.orderNo,
    customerName: this.customerName,
    customerMobile: this.customerMobile,
    source: this.source,
    orderStatus,
    orderStatusLabel: orderStatusLabel(orderStatus),
    paymentStatus: this.paymentStatus,
    shippingStatus: this.shippingStatus,
    tags: this.tags,
    paymentMethod: this.paymentMethod,
    paymentMethodLabel:
      paymentMethodLabel(this.paymentMethod) || this.paymentMethod || '',
    totalAmount: this.totalAmount,
    discountAmount: this.discountAmount || 0,
    pointsUsed: this.pointsUsed || 0,
    userCoupon: this.userCoupon || null,
    invoiceType: this.invoiceType || '',
    invoiceTypeLabel: invoiceTypeLabel(this.invoiceType) || '',
    invoice: this.invoice,
    staff: this.staff,
    note: this.note,
    externalOrderId: this.externalOrderId,
    importedOrder: this.importedOrder || null,
    items: this.items,
    importedAt: this.importedAt,
    orderedAt: this.orderedAt || null,
    cashbackAt: this.cashbackAt || null,
    cashbackPoints: this.cashbackPoints || 0,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export default mongoose.model('Transaction', transactionSchema);
