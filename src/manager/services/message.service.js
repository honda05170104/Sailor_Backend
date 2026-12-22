import User from '../../models/User.js';
import AppError from '../../utils/AppError.js';
import { ErrorCode } from '../../constants/codes.js';
import { multicastText, multicastCoupon } from '../../services/lineMessaging.js';
import { buildMemberFilter } from './member.service.js';
import Coupon from '../../models/Coupon.js';

const TEXT_LIMIT = 5000;

/** Group recipients by registeredStore so each store sends via its own LINE OA token. */
async function resolveRecipientGroups({ q, line, vip, userIds }) {
  if (userIds && Array.isArray(userIds) && userIds.length > 0) {
    const ids = [...new Set(userIds.map((id) => String(id || '').trim()).filter(Boolean))];
    const users = await User.find({ lineUserId: { $in: ids } })
      .select('lineUserId registeredStore')
      .lean();
    const storeByLineId = new Map(
      users.map((user) => [String(user.lineUserId), user.registeredStore ?? null])
    );

    const groups = new Map();
    for (const id of ids) {
      const storeId = storeByLineId.get(id) ?? null;
      const key = storeId == null ? 'default' : String(storeId);
      if (!groups.has(key)) groups.set(key, { storeId, ids: [] });
      groups.get(key).ids.push(id);
    }
    return { groups, matched: ids.length, skipped: 0 };
  }

  const users = await User.find(buildMemberFilter(q, line, vip))
    .select('lineUserId registeredStore')
    .lean();

  const groups = new Map();
  let withLine = 0;
  for (const user of users) {
    const lineUserId = String(user.lineUserId || '').trim();
    if (!lineUserId) continue;
    withLine += 1;
    const storeId = user.registeredStore ?? null;
    const key = storeId == null ? 'default' : String(storeId);
    if (!groups.has(key)) groups.set(key, { storeId, ids: [] });
    groups.get(key).ids.push(lineUserId);
  }
  return { groups, matched: users.length, skipped: users.length - withLine };
}

async function sendByStore(groups, send) {
  let sent = 0;
  for (const { storeId, ids } of groups.values()) {
    try {
      const result = await send(ids, { storeId });
      sent += result.sent;
    } catch (error) {
      throw new AppError(
        sent
          ? `已送出 ${sent} 人，其餘失敗：${error.message}`
          : error.message,
        error.code || ErrorCode.BAD_REQUEST
      );
    }
  }
  return { sent };
}

export async function broadcastMessage({ q, line, vip, text, userIds } = {}) {
  const message = String(text || '').trim();

  if (!message) {
    throw new AppError(
      { field: 'text', message: '請輸入訊息內容' },
      ErrorCode.BAD_REQUEST
    );
  }

  if (message.length > TEXT_LIMIT) {
    throw new AppError(
      { field: 'text', message: `訊息最多 ${TEXT_LIMIT} 字` },
      ErrorCode.BAD_REQUEST
    );
  }

  const { groups, matched, skipped } = await resolveRecipientGroups({
    q,
    line,
    vip,
    userIds,
  });
  if (!groups.size) {
    throw new AppError('沒有可發送的會員', ErrorCode.BAD_REQUEST);
  }

  const result = await sendByStore(groups, (ids, options) =>
    multicastText(ids, message, options)
  );

  return {
    matched,
    sent: result.sent,
    skipped,
  };
}

export async function broadcastCoupon({ q, line, vip, couponId, userIds } = {}) {
  if (!couponId) {
    throw new AppError(
      { field: 'couponId', message: '請選擇優惠券' },
      ErrorCode.BAD_REQUEST
    );
  }

  const coupon = await Coupon.findById(couponId);
  if (!coupon) {
    throw new AppError('優惠券不存在', ErrorCode.NOT_FOUND);
  }

  const { groups, matched, skipped } = await resolveRecipientGroups({
    q,
    line,
    vip,
    userIds,
  });
  if (!groups.size) {
    throw new AppError('沒有可發送的會員', ErrorCode.BAD_REQUEST);
  }

  const result = await sendByStore(groups, (ids, options) =>
    multicastCoupon(ids, coupon.toSafeJSON(), `您收到新的優惠券：${coupon.name}`, options)
  );

  return {
    matched,
    sent: result.sent,
    skipped,
    couponName: coupon.name,
  };
}
