import mongoose from "mongoose";

const DEFAULT_HOURS_LABEL = "營業時間";
const DEFAULT_HOURS = "13:00-22:00";

/** Fixed store list — not stored in MongoDB. Keep ids stable for transaction refs. */
export const STORES = [
  {
    id: "6a96ac0932cbbe5c8e26b42b",
    storeId: 1,
    name: "水手兩棲爬蟲•異寵-台北大同店",
    address: "台北市大同區重慶北路三段270號",
    phone: "02 2585 5883",
    lineUrl: "https://lin.ee/nKeJvy2",
  },
  {
    id: "6ab374b9daf4b209977af834",
    storeId: 2,
    name: "水手兩棲爬蟲•異寵-新北永和店",
    address: "新北市永和區仁愛路271 號",
    phone: "02 2922 5585",
    lineUrl: "https://lin.ee/y9T5YYa",
  },
  {
    id: "6ab374b9daf4b209977af835",
    storeId: 3,
    name: "水手X寵公-台北南港店",
    address: "臺北市南港區南港路二段20巷5號B1",
    phone: "02 2651 2131",
    lineUrl: "https://lin.ee/PBdBnkf",
  },
  {
    id: "6a96ac0f32cbbe5c8e26b432",
    storeId: 4,
    name: "水手X寵公-桃園大興店",
    address: "桃園市桃園區中寧里大興西路二段120號",
    phone: "03 215 1745",
    lineUrl: "https://lin.ee/KY5mOAN",
  },
  {
    id: "6a96abff32cbbe5c8e26b41f",
    storeId: 5,
    name: "水手兩棲爬蟲•異寵-台中南屯店",
    address: "台中市南屯區田心里五權西路二段380號",
    phone: "04 2475 0068",
    lineUrl: "https://lin.ee/55Zo3S2",
  },
  {
    id: "6ab374b9daf4b209977af836",
    storeId: 6,
    name: "水手兩棲爬蟲•異寵-彰化田尾店",
    address: "彰化縣田尾鄉中山路一段217號",
    phone: "04 883 6682",
    hoursLabel: "營業日期",
    hours: "本店採不定期公休，建議到訪前確認",
    lineUrl: "https://lin.ee/tvY9Teu",
  },
  {
    id: "6ab374b9daf4b209977af837",
    storeId: 7,
    name: "水手X寵公-台南安南店",
    address: "臺南市安南區鳳凰里北安路三段179號",
    phone: "06 245 0255",
    lineUrl: "https://lin.ee/UBL2twj",
  },
  {
    id: "6ab374b9daf4b209977af838",
    storeId: 8,
    name: "水手X寵公-高雄美術店",
    address: "高雄市鼓山區龍水里明誠四路112號1F",
    phone: "07 586 6090",
    lineUrl: "https://lin.ee/haZB1yM",
  },
  {
    id: "334d942e5f98e6585ea1b74c",
    storeId: 9,
    name: "展覽",
    address: "",
    phone: "",
    lineUrl: "",
    visible: false,
  },
].map((store) => ({
  hoursLabel: DEFAULT_HOURS_LABEL,
  hours: DEFAULT_HOURS,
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
  if (!raw || raw === "all") return undefined;
  if (raw === "true" || raw === "1" || raw === "yes" || raw === "on")
    return true;
  if (raw === "false" || raw === "0" || raw === "no" || raw === "off")
    return false;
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
  if (typeof id === "object" && id.name != null && id.id != null) {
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
  const storeId = Number(String(value ?? "").trim());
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
    name: store.name || "",
    address: store.address || "",
    phone: store.phone || "",
    lineUrl: store.lineUrl || "",
    hoursLabel: store.hoursLabel || "",
    hours: store.hours || "",
    visible: store.visible !== false,
  };
}

export function defaultStore() {
  return requireStore(STORES[0].id);
}
