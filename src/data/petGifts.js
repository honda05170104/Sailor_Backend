/**
 * Legacy one-time fill gift — no longer issued on create.
 * Kept so old claims / coupon templates remain readable.
 */
export const FIRST_PET_GIFT = {
  key: 'pet-first',
  type: 'pet',
  amount: 100,
  expireDays: 60,
  couponName: '寵物生日禮｜折抵 $100',
  couponDescription: '（已停用即時發放）舊版首次填寫我的寵物贈禮。',
  promotionName: '寵物生日禮（即時發放・已停用）',
  promotionDescription:
    '已停用：填寫寵物當下不再發券。改由「寵物生日禮」在建檔滿一年後、生日當月發放。',
  couponId: '7a96b19f24ebb49b9046b706',
  promotionId: '7a96b19f24ebb49b9046b717',
};

/**
 * Annual gift on the first pet's birthday month (Asia/Taipei, 1st of month).
 * Black card only; first pet must be registered for at least 1 year.
 */
export const PET_BIRTHDAY_GIFT = {
  key: 'pet-birthday',
  type: 'pet',
  amount: 100,
  expireDays: 30,
  couponName: '寵物生日禮｜折抵 $100',
  couponDescription:
    '黑卡會員第一隻寵物建檔滿一年後，生日當月 1 號自動發放，每年一次，無低消。',
  promotionName: '寵物生日禮',
  promotionDescription:
    '黑卡會員填寫我的寵物後不即時發券；第一隻寵物建檔滿一年起，於生日當月 1 號凌晨發放 100 元優惠券，每年一次。',
  couponId: '7a96b19f24ebb49b9046b707',
  promotionId: '7a96b19f24ebb49b9046b718',
};

const PET_GIFTS = [FIRST_PET_GIFT, PET_BIRTHDAY_GIFT];

export function petGiftPromotions() {
  return PET_GIFTS.map((gift) => ({ ...gift }));
}

export function petGiftPromotion(key) {
  return PET_GIFTS.find((gift) => gift.key === String(key || '')) || null;
}
