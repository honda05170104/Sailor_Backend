import {
  backfillPosBlackBirthdayGifts,
  backfillPosGoldBirthdayGifts,
} from '../manager/services/promotion.service.js';

function summarize(label, results) {
  const counts = {};
  for (const row of results) {
    counts[row.action] = (counts[row.action] || 0) + 1;
  }
  console.log(`[062] ${label} ${JSON.stringify(counts)}`);
  for (const row of results) {
    console.log(
      `[062] ${label} ${row.action} ${row.mobile || row.userId} ${row.displayName || ''}`.trim()
    );
  }
}

export default {
  name: '062_redeem_pos_birthday_gifts',
  async up() {
    const gold = await backfillPosGoldBirthdayGifts();
    summarize('gold', gold);
    const black = await backfillPosBlackBirthdayGifts();
    summarize('black', black);
  },
};
