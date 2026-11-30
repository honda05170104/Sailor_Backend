import mongoose from 'mongoose';

const DEFAULT_HOURS_LABEL = '營業時間';
const DEFAULT_HOURS = '13:00-22:00';

/** Fixed store list — not stored in MongoDB. Keep ids stable for transaction refs. */
/** Seller tax IDs — replace placeholders with real 統編 before production. */
export const STORES = [
  {
    id: '6a96ac0932cbbe5c8e26b42b',
    storeId: 1,
    name: '水手兩棲爬蟲•異寵-台北大同店',
    invoiceTitle: '水手兩棲爬蟲•異寵-台北大同店',
    taxId: '00000001',
    address: '臺北市大同區鄰江里',
    phone: '02 2585 5883',
    lineUrl: 'https://lin.ee/nKeJvy2',
  },
  {
    id: '6ab374b9daf4b209977af834',
    storeId: 2,
    name: '水手兩棲爬蟲•異寵-新北永和店',
    invoiceTitle: '水手兩棲爬蟲•異寵-新北永和店',
    taxId: '00000002',
    address: '新北市永和區保安里',
    phone: '02 2922 5585',
    lineUrl: 'https://lin.ee/y9T5YYa',
  },
  {
    id: '6ab374b9daf4b209977af835',
    storeId: 3,
    name: '水手X寵公-台北南港店',
    invoiceTitle: '水手X寵公-台北南港店',
    taxId: '00000003',
    address: '南港路二段20巷5號B1',
    phone: '02 2651 2131',
    lineUrl: 'https://lin.ee/PBdBnkf',
    /** POS checkout skips payment/invoice step. */
    posPaymentStep: false,
  },
  {
    id: '6a96ac0f32cbbe5c8e26b432',
    storeId: 4,
    name: '水手X寵公-桃園大興店',
    invoiceTitle: '水手X寵公-桃園大興店',
    taxId: '00000004',
    address: '桃園市桃園區中寧里',
    phone: '03 215 1745',
    lineUrl: 'https://lin.ee/KY5mOAN',
    posPaymentStep: false,
  },
  {
    id: '6a96abff32cbbe5c8e26b41f',
    storeId: 5,
    name: '水手兩棲爬蟲•異寵-台中南屯店',
    invoiceTitle: '水手兩棲爬蟲•異寵-台中南屯店',
    taxId: '00000005',
    address: '台中市南屯區田心里五權西路二段380號',
    phone: '04 2475 0068',
    lineUrl: 'https://lin.ee/55Zo3S2',
  },
  {
    id: '6ab374b9daf4b209977af836',
    storeId: 6,
    name: '水手兩棲爬蟲•異寵-彰化田尾店',
    invoiceTitle: '水手兩棲爬蟲•異寵-彰化田尾店',
    taxId: '00000006',
    address: '彰化縣田尾鄉中山路一段217號',
    phone: '04 883 6682',
    hoursLabel: '營業日期',
    hours: '本店採不定期公休，建議到訪前確認',
    lineUrl: 'https://lin.ee/tvY9Teu',
  },
  {
    id: '6ab374b9daf4b209977af837',
    storeId: 7,
    name: '水手X寵公-台南安南店',
    invoiceTitle: '水手X寵公-台南安南店',
    taxId: '00000007',
    address: '臺南市安南區鳳凰里北安路三段179號',
    phone: '06 245 0255',
    lineUrl: 'https://lin.ee/UBL2twj',
    posPaymentStep: false,
  },
  {
    id: '6ab374b9daf4b209977af838',
    storeId: 8,
    name: '水手X寵公-高雄美術店',
    invoiceTitle: '水手X寵公-高雄美術店',
    taxId: '00000008',
    address: '高雄市鼓山區龍水里明誠四路112號1F',
    phone: '07 586 6090',
    lineUrl: 'https://lin.ee/haZB1yM',
    posPaymentStep: false,
  },
  {
    id: '334d942e5f98e6585ea1b74c',
    storeId: 9,
    name: '展覽',
    invoiceTitle: '展覽',
    taxId: '00000009',
    address: '',
    phone: '',
    lineUrl: '',
    posPaymentStep: false,
    visible: false,
  },
].map((store) => ({
  hoursLabel: DEFAULT_HOURS_LABEL,
  hours: DEFAULT_HOURS,
  posPaymentStep: true,
  visible: true,
  ...store,
}));

const storeById = new Map(STORES.map((store) => [String(store.id), store]));
const storeByStoreId = new Map(STORES.map((store) => [store.storeId, store]));

export function parseStoreListVisible(value) {
  if (value == null) return undefined;
  const raw = String(Array.isArray(value) ? value[0] : value)
    .trim()
    .toLowerCase();
  if (!raw || raw === 'all') return undefined;
  if (raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on') return true;
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') return false;
  return undefined;
}

export function listStores({ visible } = {}) {
  const stores = STORES.map(toStoreJSON);
  if (visible === true) return stores.filter((store) => store.visible);
  if (visible === false) return stores.filter((store) => !store.visible);
  return stores;
}

export function getStoreById(id) {
  if (id == null) return null;
  if (typeof id === 'object' && id.name != null && id.id != null) {
    return toStoreJSON(id);
  }
  const key = String(id?._id || id);
  const byId = storeById.get(key);
  if (byId) return byId;

  const storeId = Number(key);
  if (Number.isInteger(storeId) && storeId > 0) {
    return storeByStoreId.get(storeId) || null;
  }
  return null;
}

/** Store number from a LIFF link, or null if it is not one of ours. */
export function parseStoreNumber(value) {
  const storeId = Number(String(value ?? '').trim());
  if (!Number.isInteger(storeId)) return null;
  return storeByStoreId.has(storeId) ? storeId : null;
}

export function requireStore(id) {
  const store = getStoreById(id);
  if (!store) return null;
  return {
    ...store,
    _id: new mongoose.Types.ObjectId(store.id),
  };
}

export function toStoreJSON(store) {
  if (!store) return null;
  return {
    id: String(store.id || store._id),
    storeId: store.storeId,
    name: store.name || '',
    invoiceTitle: store.invoiceTitle || store.name || '',
    taxId: store.taxId || '',
    address: store.address || '',
    phone: store.phone || '',
    lineUrl: store.lineUrl || '',
    hoursLabel: store.hoursLabel || '',
    hours: store.hours || '',
    posPaymentStep: store.posPaymentStep !== false,
    visible: store.visible !== false,
  };
}

export function defaultStore() {
  return requireStore(STORES[0].id);
}
