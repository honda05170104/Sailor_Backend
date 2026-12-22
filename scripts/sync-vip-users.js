/**
 * Sync VIP for explicit user ids (or from /tmp/vip-audit.json missed list).
 * Usage: node scripts/sync-vip-users.js [userId ...]
 */
import 'dotenv/config';
import fs from 'fs';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import {
  syncUserVip,
  getYearSpend,
  getMaxSingleSpend,
  vipSpendSinceDate,
  getVipById,
} from '../src/services/vip.js';

async function main() {
  await mongoose.connect(
    process.env.MONGODB_URI,
    process.env.DB_NAME ? { dbName: process.env.DB_NAME } : undefined
  );

  let ids = process.argv.slice(2).filter(Boolean);
  if (!ids.length) {
    const auditPath = '/tmp/vip-audit.json';
    if (!fs.existsSync(auditPath)) {
      throw new Error('Pass user ids or provide /tmp/vip-audit.json');
    }
    const audit = JSON.parse(fs.readFileSync(auditPath, 'utf8'));
    ids = (audit.missed || []).map((row) => row.id);
  }

  const results = [];
  for (const id of ids) {
    const user = await User.findById(id);
    if (!user) {
      results.push({ id, error: 'not found' });
      continue;
    }
    const before = getVipById(user.vip)?.slug || 'normal';
    const synced = await syncUserVip(user);
    const after = getVipById(synced?.vip)?.slug || synced?.vip?.slug || 'normal';
    const yearSpend = await getYearSpend(user._id);
    const maxSingle = await getMaxSingleSpend(user._id, {
      since: vipSpendSinceDate(new Date()),
      until: new Date(),
    });
    results.push({
      id,
      mobile: user.mobile || '',
      name: user.displayName || '',
      before,
      after,
      changed: Boolean(synced?.changed),
      upgraded: Boolean(synced?.upgraded),
      yearSpend: Math.round(yearSpend),
      maxSingle: Math.round(maxSingle),
      upgradeGift: synced?.upgraded ? 'issued_if_eligible' : null,
    });
  }

  process.stdout.write(`${JSON.stringify({ count: results.length, results }, null, 2)}\n`);
  await mongoose.disconnect();
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exit(1);
});
