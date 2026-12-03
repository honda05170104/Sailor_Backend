/** One-time gift when a black-card member first saves a pet. */
export const FIRST_PET_GIFT = {
  key: 'pet-first',
  type: 'pet',
  amount: 100,
  expireDays: 60,
  couponName: '寵物生日禮｜折抵 $100',
  couponDescription: '黑卡會員首次填寫我的寵物（含生日）即贈，每位限一次，無低消。',
  promotionName: '寵物生日禮',
  promotionDescription:
    '黑卡會員首次新增寵物並填寫生日時自動發放 100 元優惠券；可新增多隻寵物，僅第一隻發放。',
  couponId: '7a96b19f24ebb49b9046b706',
  promotionId: '7a96b19f24ebb49b9046b717',
};

/**
 * Annual gift on the first pet's birthday month (Asia/Taipei, 1st of month).
 * Black card only; only the first pet qualifies.
 */
export const PET_BIRTHDAY_GIFT = {
  key: 'pet-birthday',
  type: 'pet',
  amount: 100,
  expireDays: 30,
  couponName: '寵物生日禮｜折抵 $100',
  couponDescription: '黑卡會員第一隻寵物生日當月 1 號自動發放，每年一次，無低消。',
  promotionName: '寵物生日禮',
  promotionDescription:
    '黑卡會員第一隻寵物生日當月 1 號凌晨自動發放 100 元優惠券，每年一次；僅第一隻寵物適用。',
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
