import { getStoreById } from '../../data/stores.js';

function env(name) {
  return String(process.env[name] || '').trim();
}

function truthy(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

export function isEcpayStage() {
  return truthy(process.env.ECPAY_STAGE ?? 'true');
}

function readCreds(prefix) {
  return {
    merchantId: env(`${prefix}_MERCHANT_ID`),
    hashKey: env(`${prefix}_HASH_KEY`),
    hashIV: env(`${prefix}_HASH_IV`),
  };
}

function resolveCreds(storeId, kind) {
  const n = Number(storeId);
  const storePrefix = `ECPAY_STORE_${n}_${kind}`;
  const storeCreds = readCreds(storePrefix);
  if (storeCreds.merchantId && storeCreds.hashKey && storeCreds.hashIV) {
    return storeCreds;
  }

  const shared = readCreds(`ECPAY_${kind}`);
  if (shared.merchantId && shared.hashKey && shared.hashIV) {
    return shared;
  }

  return null;
}

/**
 * Per-store ECPay payment + invoice credentials.
 * Prefer ECPAY_STORE_{n}_PAYMENT_* / _INVOICE_*; fall back to shared ECPAY_PAYMENT_* / ECPAY_INVOICE_*.
 */
export function getEcpayConfig(storeId) {
  const store = getStoreById(storeId);
  if (!store) {
    throw new Error(`找不到分店 storeId=${storeId}`);
  }

  const payment = resolveCreds(store.storeId, 'PAYMENT');
  const invoice = resolveCreds(store.storeId, 'INVOICE');
  if (!payment) {
    throw new Error(`分店 ${store.storeId} 尚未設定綠界金流參數`);
  }
  if (!invoice) {
    throw new Error(`分店 ${store.storeId} 尚未設定綠界發票參數`);
  }

  const stage = isEcpayStage();
  const notifyUrl = env('ECPAY_PAYMENT_NOTIFY_URL');
  const clientBackUrl = env('ECPAY_CLIENT_BACK_URL');
  const orderResultUrl = env('ECPAY_ORDER_RESULT_URL');

  return {
    storeId: store.storeId,
    storeName: store.name,
    taxId: store.taxId || '',
    invoiceTitle: store.invoiceTitle || store.name || '',
    address: store.address || '',
    phone: store.phone || '',
    stage,
    payment,
    invoice,
    notifyUrl,
    clientBackUrl,
    orderResultUrl,
    paymentCheckoutUrl: stage
      ? 'https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5'
      : 'https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5',
    invoiceBaseUrl: stage
      ? 'https://einvoice-stage.ecpay.com.tw'
      : 'https://einvoice.ecpay.com.tw',
  };
}
