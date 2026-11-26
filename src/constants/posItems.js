/** POS line-item names that trigger import logic. Must match the POS export exactly. */
export const PosItem = Object.freeze({
  /** Welcome coupon used in store: record the join coupon as used. */
  JOIN_GIFT: '新客入會禮',
  /** Gold upgrade coupon used in store: record the gold upgrade coupon as used. */
  GOLD_UPGRADE_GIFT: '會員金卡升等禮',
  /** Black upgrade coupon used in store: record the black upgrade coupon as used. */
  BLACK_UPGRADE_GIFT: '會員黑卡升等禮',
  /** Gold birthday coupon used in store: record the gold birthday coupon as used. */
  GOLD_BIRTHDAY_GIFT: '會員金卡生日禮',
  /** Black birthday coupon used in store: record the black birthday coupon as used. */
  BLACK_BIRTHDAY_GIFT: '會員黑卡生日禮',
  /** Legacy member converted in store: upgrade to black. */
  LEGACY_TO_BLACK: '舊會員轉黑卡',
  /** Points used or added in store: line subtotal adjusts stored points. */
  POINT_DISCOUNT: '點數折扣',
});

export function isPosItem(item, name) {
  return String(item?.name || '').trim() === name;
}

export function orderHasPosItem(order, name) {
  return (order?.items || []).some((item) => isPosItem(item, name));
}
