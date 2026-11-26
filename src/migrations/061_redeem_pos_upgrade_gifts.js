import {
  backfillPosBlackUpgradeGifts,
  backfillPosGoldUpgradeGifts,
} from '../manager/services/promotion.service.js';

function summarize(label, results) {
  const counts = {};
  for (const row of results) {
    counts[row.action] = (counts[row.action] || 0) + 1;
  }
  console.log(`[061] ${label} ${JSON.stringify(counts)}`);
  for (const row of results) {
    console.log(
      `[061] ${label} ${row.action} ${row.mobile || row.userId} ${row.displayName || ''}`.trim()
    );
  }
}

export default {
  name: '061_redeem_pos_upgrade_gifts',
  async up() {
    const gold = await backfillPosGoldUpgradeGifts();
    summarize('gold', gold);
    const black = await backfillPosBlackUpgradeGifts();
    summarize('black', black);
  },
};
