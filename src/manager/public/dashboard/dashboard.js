const { requireAuth, api, showToast, escapeHtml } = window.Manager;

const monthInput = document.getElementById("dashboard-month");
const prevMonthBtn = document.getElementById("dashboard-prev-month");
const nextMonthBtn = document.getElementById("dashboard-next-month");
const board = document.getElementById("dashboard-board");
let report = null;

function todayTaipei() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
}

function currentMonthValue() {
  return todayTaipei().slice(0, 7);
}

function shiftMonth(monthValue, delta) {
  const [year, monthNumber] = String(monthValue || currentMonthValue())
    .split("-")
    .map(Number);
  if (!year || !monthNumber) return currentMonthValue();
  const shifted = new Date(year, monthNumber - 1 + delta, 1);
  const mm = String(shifted.getMonth() + 1).padStart(2, "0");
  return `${shifted.getFullYear()}-${mm}`;
}

function syncMonthNav() {
  if (!nextMonthBtn) return;
  nextMonthBtn.disabled = (monthInput.value || currentMonthValue()) >= currentMonthValue();
}

function goMonth(delta) {
  if (!monthInput.value) monthInput.value = currentMonthValue();
  const next = shiftMonth(monthInput.value, delta);
  if (delta > 0 && next > currentMonthValue()) return;
  monthInput.value = next;
  syncMonthNav();
  loadDashboard();
}

function monthBounds(month) {
  const [year, monthNumber] = String(month || "").split("-").map(Number);
  if (!year || !monthNumber) return null;
  const lastDay = new Date(year, monthNumber, 0).getDate();
  const mm = String(monthNumber).padStart(2, "0");
  return {
    from: `${year}-${mm}-01`,
    to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

function formatMoney(value) {
  return new Intl.NumberFormat("zh-TW", {
    style: "currency",
    currency: "TWD",
    maximumFractionDigits: 0,
  }).format(Math.round(Number(value) || 0));
}

function formatCount(value) {
  return Number(value || 0).toLocaleString("zh-TW");
}

function shareWidth(part, whole) {
  const total = Number(whole) || 0;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (Number(part) || 0) / total * 100));
}

function metricCard(label, value, sub, tone, href = "") {
  const clickable = href
    ? ` class="metric-card clickable" data-href="${escapeHtml(href)}" role="link" tabindex="0"`
    : ' class="metric-card"';
  return `<article${clickable}>
    <p class="metric-label">${escapeHtml(label)}</p>
    <p class="metric-value metric-${tone}">${value}</p>
    <p class="metric-sub">${escapeHtml(sub)}</p>
  </article>`;
}

function topOrderPerson(order) {
  return order.memberName || order.customerName || (order.userId ? "會員" : "未對應會員");
}

function topMonthlySpenderRow(item) {
  const href = item.userId ? `/manager/members/${item.userId}` : "";
  const clickable = href
    ? ` class="top-order-row clickable" data-href="${escapeHtml(href)}" role="link" tabindex="0"`
    : ' class="top-order-row"';
  const person = topOrderPerson(item);
  const metaParts = [item.storeName || "", `${formatCount(item.orderCount)} 筆`].filter(Boolean);
  return `<li${clickable}>
    <span class="top-order-rank">${escapeHtml(item.rank)}</span>
    <div class="top-order-main">
      <p class="top-order-store">${escapeHtml(person)}</p>
      <p class="top-order-meta">${escapeHtml(metaParts.join("｜"))}</p>
    </div>
    <p class="top-order-amount">${escapeHtml(formatMoney(item.totalSpend))}</p>
  </li>`;
}

function topMonthlySpendersSection(spenders) {
  const list = Array.isArray(spenders) ? spenders : [];
  const body = list.length
    ? `<ol class="top-order-list">${list.map((item) => topMonthlySpenderRow(item)).join("")}</ol>`
    : '<p class="hint">本月尚無會員消費紀錄</p>';
  return `<section class="dash-section top-order-section">
      <h3>當月消費排行</h3>
      <article class="metric-card top-order-card">${body}</article>
    </section>`;
}

function topFrequentCustomerRow(item) {
  const href = item.userId ? `/manager/members/${item.userId}` : "";
  const clickable = href
    ? ` class="top-order-row clickable" data-href="${escapeHtml(href)}" role="link" tabindex="0"`
    : ' class="top-order-row"';
  const person = topOrderPerson(item);
  const metaParts = [item.storeName || "", `累積 ${formatMoney(item.totalSpend)}`].filter(Boolean);
  return `<li${clickable}>
    <span class="top-order-rank">${escapeHtml(item.rank)}</span>
    <div class="top-order-main">
      <p class="top-order-store">${escapeHtml(person)}</p>
      <p class="top-order-meta">${escapeHtml(metaParts.join("｜"))}</p>
    </div>
    <p class="top-order-amount">${escapeHtml(`${formatCount(item.orderCount)} 次`)}</p>
  </li>`;
}

function topFrequentCustomersSection(customers) {
  const list = Array.isArray(customers) ? customers : [];
  const body = list.length
    ? `<ol class="top-order-list">${list.map((item) => topFrequentCustomerRow(item)).join("")}</ol>`
    : '<p class="hint">本月尚無會員消費紀錄</p>';
  return `<section class="dash-section top-order-section">
      <h3>消費次數排行</h3>
      <article class="metric-card top-order-card">${body}</article>
    </section>`;
}

function storeCard(store) {
  const peak = Math.max(...(store.tiers || []).map((tier) => Number(tier.count) || 0), 0);
  const tiers = (store.tiers || [])
    .map((tier) => {
      const count = Number(tier.count) || 0;
      const width = count > 0 ? Math.max(peak ? shareWidth(count, peak) : 0, 8) : 0;
      return `<div class="bar-line">
        <span class="bar-name">${escapeHtml(tier.name || "會員")}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${width}%"></span></span>
        <span class="bar-num">${escapeHtml(formatCount(count))}</span>
      </div>`;
    })
    .join("");
  return `<article class="metric-card store-card">
    <p class="metric-label">${escapeHtml(store.name || "分店")}</p>
    <div class="store-headline">
      <div>
        <p class="metric-value metric-pink">${escapeHtml(formatMoney(store.revenue))}</p>
        <p class="metric-sub">本月營業額</p>
      </div>
      <div class="store-members">
        <p class="metric-value">${escapeHtml(formatCount(store.memberTotal))}</p>
        <p class="metric-sub">有效會員</p>
      </div>
    </div>
    <div class="bar-list">${tiers}</div>
  </article>`;
}

function formatCompactMoney(value) {
  const num = Math.round(Number(value) || 0);
  if (num >= 10000) return `${(num / 10000).toFixed(1).replace(/\.0$/, "")}萬`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(num);
}

function dailyLineChartSection({
  title,
  summaryHtml,
  series,
  todayDate,
  valueKey,
  tone = "green",
  gradId,
  formatAxis,
  formatPoint,
  formatTooltip,
  ariaLabel,
}) {
  const list = Array.isArray(series) ? series : [];
  if (!list.length) return "";

  const peak = Math.max(...list.map((item) => Number(item[valueKey]) || 0), 0);
  const width = 920;
  const height = 238;
  const pad = { top: 28, right: 20, bottom: 46, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const yMax = Math.max(peak, 4);
  const stepX = list.length > 1 ? plotW / (list.length - 1) : 0;
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  const strokeColor = tone === "pink" ? "#f27b9b" : "#2fce7e";

  const points = list.map((item, idx) => {
    const val = Number(item[valueKey]) || 0;
    const x = pad.left + idx * stepX;
    const y = pad.top + plotH - (val / yMax) * plotH;
    const dayNum = Number(String(item.date || "").slice(8, 10)) || "";
    const md = String(item.date || "").slice(5).replace("-", "/");
    const wdIndex = new Date(`${item.date}T00:00:00+08:00`).getDay();
    const weekday = Number.isInteger(wdIndex) ? weekdays[wdIndex] : "";
    const isWeekend = wdIndex === 0 || wdIndex === 6;
    const isToday = Boolean(todayDate && item.date === todayDate);
    const isFuture = Boolean(todayDate && item.date > todayDate);
    return { item, x, y, val, dayNum, md, weekday, isWeekend, isToday, isFuture };
  });

  const activePoints = points.filter((p) => !p.isFuture);
  const linePath = activePoints
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const baselineY = (pad.top + plotH).toFixed(1);
  const areaPath = activePoints.length
    ? `${linePath} L${activePoints[activePoints.length - 1].x.toFixed(1)},${baselineY} L${activePoints[0].x.toFixed(1)},${baselineY} Z`
    : "";

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const val = Math.round(yMax * ratio);
    const y = pad.top + plotH - ratio * plotH;
    return `<g class="daily-grid-row">
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" class="daily-grid-line" />
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="daily-axis-y">${escapeHtml(formatAxis(val))}</text>
    </g>`;
  });

  const xLabels = points.map((p) => {
    const dayCls = ["daily-axis-x", p.isToday ? "is-today" : "", p.isFuture ? "is-future" : ""]
      .filter(Boolean)
      .join(" ");
    const wdCls = [
      "daily-axis-wd",
      p.isToday ? "is-today" : "",
      p.isFuture ? "is-future" : "",
      p.isWeekend ? "is-weekend" : "",
    ]
      .filter(Boolean)
      .join(" ");
    return `<g>
      <text x="${p.x.toFixed(1)}" y="${height - 22}" text-anchor="middle" class="${dayCls}">${escapeHtml(p.dayNum)}</text>
      <text x="${p.x.toFixed(1)}" y="${height - 7}" text-anchor="middle" class="${wdCls}">${escapeHtml(p.weekday)}</text>
    </g>`;
  });

  const dots = activePoints.map((p) => {
    const cls = ["daily-point", `tone-${tone}`, p.isToday ? "is-today" : ""].filter(Boolean).join(" ");
    const valLabel = p.val > 0
      ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" class="daily-point-val">${escapeHtml(formatPoint(p.val))}</text>`
      : "";
    return `<g class="${cls}">
      <title>${escapeHtml(formatTooltip(p))}</title>
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="10" class="daily-point-hit" />
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.isToday ? 5 : 3.8}" class="daily-point-dot" />
      ${valLabel}
    </g>`;
  });

  return `<section class="dash-section">
      <div class="daily-head">
        <h3>${escapeHtml(title)}</h3>
        <p class="daily-summary">${summaryHtml}</p>
      </div>
      <article class="metric-card daily-chart-card">
        <div class="daily-chart-scroll">
          <svg class="daily-line-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(ariaLabel)}">
            <defs>
              <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.24" />
                <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
              </linearGradient>
            </defs>
            ${ticks.join("")}
            ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ""}
            ${linePath ? `<path d="${linePath}" class="daily-line-path tone-${tone}" />` : ""}
            ${xLabels.join("")}
            ${dots.join("")}
          </svg>
        </div>
      </article>
    </section>`;
}

function dailyNewMembersSection(series, todayDate) {
  const list = Array.isArray(series) ? series : [];
  if (!list.length) return "";
  const total = list.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
  const peak = Math.max(...list.map((item) => Number(item.count) || 0), 0);
  const elapsedDays = list.filter((item) => !todayDate || item.date <= todayDate).length || list.length;
  const avg = elapsedDays > 0 ? (total / elapsedDays).toFixed(1) : "0.0";

  return dailyLineChartSection({
    title: "每日新增人數",
    summaryHtml: `本月共 <strong>${escapeHtml(formatCount(total))}</strong> 人｜日均 <strong>${escapeHtml(avg)}</strong> 人｜單日最高 <strong>${escapeHtml(formatCount(peak))}</strong> 人`,
    series: list,
    todayDate,
    valueKey: "count",
    tone: "green",
    gradId: "dailyMembersGrad",
    formatAxis: (v) => formatCount(v),
    formatPoint: (v) => formatCount(v),
    formatTooltip: (p) => `${p.md}（${p.weekday}）：新增 ${formatCount(p.val)} 人`,
    ariaLabel: "當月每日新增人數折線圖",
  });
}

function dailyRevenueSection(series, todayDate) {
  const list = Array.isArray(series) ? series : [];
  if (!list.length) return "";
  const total = list.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0);
  const totalOrders = list.reduce((sum, item) => sum + (Number(item.orders) || 0), 0);
  const peak = Math.max(...list.map((item) => Number(item.revenue) || 0), 0);
  const activeDays = list.filter((item) => (Number(item.orders) || 0) > 0).length || 1;
  const avgDay = Math.round(total / activeDays);
  const aov = totalOrders > 0 ? Math.round(total / totalOrders) : 0;

  return dailyLineChartSection({
    title: "每日營業額",
    summaryHtml: `本月共 <strong>${escapeHtml(formatMoney(total))}</strong>｜日均 <strong>${escapeHtml(formatMoney(avgDay))}</strong>｜單日最高 <strong>${escapeHtml(formatMoney(peak))}</strong>｜共 <strong>${escapeHtml(formatCount(totalOrders))}</strong> 筆（客單 ${escapeHtml(formatMoney(aov))}）`,
    series: list,
    todayDate,
    valueKey: "revenue",
    tone: "pink",
    gradId: "dailyRevenueGrad",
    formatAxis: (v) => formatCompactMoney(v),
    formatPoint: (v) => formatCompactMoney(v),
    formatTooltip: (p) => `${p.md}（${p.weekday}）：${formatMoney(p.val)}（${formatCount(p.item.orders)} 筆）`,
    ariaLabel: "當月每日營業額折線圖",
  });
}

function pointsSection(points) {
  if (!points) return "";
  const pt = points || {};

  return `<section class="dash-section">
      <h3>點數總覽</h3>
      <article class="metric-card">
        <div class="points-stat-grid is-three">
          <div class="points-stat-item">
            <p class="points-stat-label">本月回饋發放</p>
            <p class="points-stat-val tone-green">+${escapeHtml(formatCount(pt.issued))}</p>
          </div>
          <div class="points-stat-item">
            <p class="points-stat-label">本月門市折抵</p>
            <p class="points-stat-val tone-pink">-${escapeHtml(formatCount(pt.redeemed))}</p>
          </div>
          <div class="points-stat-item">
            <p class="points-stat-label">目前未兌換總點數</p>
            <p class="points-stat-val tone-blue">${escapeHtml(formatCount(pt.unredeemedTotal))}</p>
          </div>
        </div>
      </article>
    </section>`;
}

function couponAnalyticsSection(summary) {
  if (!summary) return "";
  const items = Array.isArray(summary.items) ? summary.items : [];
  const monthRate = `${((Number(summary.monthUsedRate) || 0) * 100).toFixed(1)}%`;

  const rowsHtml = items.length
    ? `<div class="coupon-table-wrap">
        <table class="coupon-table">
          <thead>
            <tr>
              <th>優惠券名稱</th>
              <th class="num">本月發放</th>
              <th class="num">本月核銷</th>
              <th class="num">目前待使用</th>
              <th class="num">累計核銷 / 發放</th>
              <th class="rate-col">累計核銷率</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map((item) => {
                const pct = Math.max(0, Math.min(100, (Number(item.usedRate) || 0) * 100));
                return `<tr>
                  <td class="coupon-name">${escapeHtml(item.name)}</td>
                  <td class="num">${escapeHtml(formatCount(item.monthIssued))}</td>
                  <td class="num">${escapeHtml(formatCount(item.monthUsed))}</td>
                  <td class="num">${escapeHtml(formatCount(item.available))}</td>
                  <td class="num">${escapeHtml(formatCount(item.totalUsed))} / ${escapeHtml(formatCount(item.totalIssued))}</td>
                  <td class="rate-col">
                    <div class="coupon-rate-cell">
                      <span class="bar-track"><span class="bar-fill" style="width:${pct.toFixed(1)}%"></span></span>
                      <span class="coupon-rate-num">${pct.toFixed(1)}%</span>
                    </div>
                  </td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`
    : '<p class="hint">尚無優惠券發放紀錄</p>';

  return `<section class="dash-section">
      <h3>優惠券分析</h3>
      <article class="metric-card">
        <div class="coupon-kpi-grid">
          <div class="points-stat-item">
            <p class="points-stat-label">本月發放</p>
            <p class="points-stat-val tone-blue">${escapeHtml(formatCount(summary.monthIssued))} <small>張</small></p>
          </div>
          <div class="points-stat-item">
            <p class="points-stat-label">本月核銷</p>
            <p class="points-stat-val tone-green">${escapeHtml(formatCount(summary.monthUsed))} <small>張</small></p>
          </div>
          <div class="points-stat-item">
            <p class="points-stat-label">本月核銷率</p>
            <p class="points-stat-val tone-pink">${escapeHtml(monthRate)}</p>
          </div>
          <div class="points-stat-item">
            <p class="points-stat-label">目前待使用</p>
            <p class="points-stat-val">${escapeHtml(formatCount(summary.available))} <small>張</small></p>
          </div>
        </div>
        ${rowsHtml}
      </article>
    </section>`;
}

function petSection(summary) {
  if (!summary) return "";
  const speciesList = Array.isArray(summary.speciesBreakdown) ? summary.speciesBreakdown : [];
  const chipsHtml = speciesList.length
    ? `<div class="pet-species-list">${speciesList
        .map(
          (item) =>
            `<span class="pet-species-chip">${escapeHtml(item.species)} <strong>${escapeHtml(formatCount(item.count))}</strong></span>`
        )
        .join("")}</div>`
    : '<p class="hint">尚無寵物資料</p>';

  return `<section class="dash-section">
      <div class="daily-head">
        <h3>寵物統計</h3>
        <a class="pet-link-btn" href="/manager/members?hasPet=yes">查看填寫會員 →</a>
      </div>
      <article class="metric-card">
        <div class="pet-stat-grid">
          <div class="points-stat-item">
            <p class="points-stat-label">填寫會員數</p>
            <p class="points-stat-val tone-blue">${escapeHtml(formatCount(summary.memberCount))} <small>人</small></p>
          </div>
          ${chipsHtml}
        </div>
      </article>
    </section>`;
}

function formatPercent(value) {
  return `${((Number(value) || 0) * 100).toFixed(1)}%`;
}

const PROFILE_GENDERS = [
  { key: "male", label: "男", cls: "male" },
  { key: "female", label: "女", cls: "female" },
  { key: "undisclosed", label: "不願透露", cls: "other" },
  { key: "unknown", label: "未填性別", cls: "unknown" },
];

function memberProfileSection(profile) {
  if (!profile) return "";
  const total = Number(profile.total) || 0;
  if (!total) {
    return `<section class="dash-section">
      <h3>會員輪廓</h3>
      <article class="metric-card"><p class="hint">尚無完成註冊的會員資料</p></article>
    </section>`;
  }

  const genders = profile.genders || {};
  const male = Number(genders.male) || 0;
  const female = Number(genders.female) || 0;
  const genderList = PROFILE_GENDERS.filter(
    (item) => item.key !== "unknown" || Number(genders.unknown) > 0
  );

  const genderSegs = genderList
    .map((item) => {
      const width = shareWidth(genders[item.key], total);
      return width > 0
        ? `<span class="mix-seg profile-${item.cls}" style="width:${width.toFixed(1)}%"></span>`
        : "";
    })
    .join("");

  const genderItems = genderList
    .map((item) => {
      const count = Number(genders[item.key]) || 0;
      return `<div class="mix-item">
        <p class="mix-item-label"><span class="mix-dot profile-${item.cls}"></span>${escapeHtml(item.label)}</p>
        <p class="mix-item-val">${escapeHtml(formatCount(count))} <small>人（${escapeHtml(formatPercent(count / total))}）</small></p>
      </div>`;
    })
    .join("");

  const ratio = male && female ? `${(male / female).toFixed(2)} : 1` : "—";
  const bands = Array.isArray(profile.ageBands) ? profile.ageBands : [];
  const peak = Math.max(...bands.map((band) => Number(band.total) || 0), 0);

  const bandRows = bands
    .map((band) => {
      const bandTotal = Number(band.total) || 0;
      const segs = PROFILE_GENDERS.map((item) => {
        const width = peak ? ((Number(band[item.key]) || 0) / peak) * 100 : 0;
        return width > 0
          ? `<span class="mix-seg profile-${item.cls}" style="width:${width.toFixed(2)}%"></span>`
          : "";
      }).join("");
      const bandMale = Number(band.male) || 0;
      const bandFemale = Number(band.female) || 0;
      const femaleShare = bandMale + bandFemale > 0 ? bandFemale / (bandMale + bandFemale) : 0;
      const title = `男 ${formatCount(bandMale)}・女 ${formatCount(bandFemale)}・其他 ${formatCount(
        bandTotal - bandMale - bandFemale
      )}`;
      return `<div class="profile-age-row" title="${escapeHtml(title)}">
        <span class="profile-age-label">${escapeHtml(band.label)}</span>
        <span class="profile-age-track">${segs}</span>
        <span class="profile-age-num">${escapeHtml(formatCount(bandTotal))}<small>${escapeHtml(formatPercent(bandTotal / total))}</small></span>
        <span class="profile-age-female">女 ${escapeHtml(formatPercent(femaleShare))}</span>
      </div>`;
    })
    .join("");

  return `<section class="dash-section">
      <div class="daily-head">
        <h3>會員輪廓</h3>
        <p class="daily-summary">
          完成註冊會員 <strong>${escapeHtml(formatCount(total))}</strong> 人 ・ 平均 <strong>${escapeHtml(profile.averageAge)}</strong> 歲 ・ 中位數 <strong>${escapeHtml(profile.medianAge)}</strong> 歲
        </p>
      </div>
      <div class="profile-grid">
        <article class="metric-card customer-mix-card">
          <div class="mix-bar-group">
            <div class="mix-bar-head">
              <span>男女比</span>
              <span>男 : 女 <strong>${escapeHtml(ratio)}</strong></span>
            </div>
            <div class="mix-bar-track" role="img" aria-label="男女比">${genderSegs}</div>
          </div>
          <div class="customer-mix-grid">${genderItems}</div>
        </article>
        <article class="metric-card">
          <div class="mix-bar-head">
            <span>年齡層分布</span>
            <span class="profile-age-legend">
              <span><span class="mix-dot profile-male"></span>男</span>
              <span><span class="mix-dot profile-female"></span>女</span>
              <span><span class="mix-dot profile-other"></span>其他</span>
            </span>
          </div>
          <div class="profile-age-list">${bandRows}</div>
        </article>
      </div>
    </section>`;
}

function customerMixSection(mix) {
  if (!mix) return "";
  const nc = mix.newCustomer || {};
  const rc = mix.returningCustomer || {};
  const totalMembers = Number(mix.totalMembers) || 0;
  const totalOrders = (Number(nc.orders) || 0) + (Number(rc.orders) || 0);
  if (!totalMembers && !totalOrders) return "";

  const newPct = (Number(nc.memberShare) || 0) * 100;
  const retPct = (Number(rc.memberShare) || 0) * 100;

  return `<section class="dash-section">
      <div class="daily-head">
        <h3>新舊客分析</h3>
        <p class="daily-summary">
          有留電話消費會員 <strong>${escapeHtml(formatCount(totalMembers))}</strong> 人（以本月前是否曾消費區分首購與回購）
        </p>
      </div>
      <article class="metric-card customer-mix-card">
        <div class="customer-mix-bars">
          <div class="mix-bar-group">
            <div class="mix-bar-head">
              <span>新舊客比例</span>
              <span>新客 <strong>${escapeHtml(formatPercent(nc.memberShare))}</strong> ・ 舊客 <strong>${escapeHtml(formatPercent(rc.memberShare))}</strong></span>
            </div>
            <div class="mix-bar-track" role="img" aria-label="新舊客比例">
              <span class="mix-seg mix-seg-new" style="width:${newPct.toFixed(1)}%"></span>
              <span class="mix-seg mix-seg-ret" style="width:${retPct.toFixed(1)}%"></span>
            </div>
          </div>
        </div>
        <div class="customer-mix-grid">
          <div class="mix-item">
            <p class="mix-item-label"><span class="mix-dot mix-dot-new"></span>新客（本月首購）</p>
            <p class="mix-item-val tone-green">${escapeHtml(formatCount(nc.count))} <small>人（${escapeHtml(formatPercent(nc.memberShare))}）</small></p>
            <p class="mix-item-sub">營業額 ${escapeHtml(formatMoney(nc.revenue))} ・ ${escapeHtml(formatCount(nc.orders))} 筆 ・ 客單 ${escapeHtml(formatMoney(nc.avgOrderValue))}</p>
          </div>
          <div class="mix-item">
            <p class="mix-item-label"><span class="mix-dot mix-dot-ret"></span>舊客（歷史回購）</p>
            <p class="mix-item-val tone-blue">${escapeHtml(formatCount(rc.count))} <small>人（${escapeHtml(formatPercent(rc.memberShare))}）</small></p>
            <p class="mix-item-sub">營業額 ${escapeHtml(formatMoney(rc.revenue))} ・ ${escapeHtml(formatCount(rc.orders))} 筆 ・ 客單 ${escapeHtml(formatMoney(rc.avgOrderValue))}</p>
          </div>
        </div>
      </article>
    </section>`;
}

function renderDashboard(data) {
  report = data;
  const total = data.total;
  const stores = data.stores || [];
  if (!total && !stores.length) {
    board.innerHTML = '<p class="hint">沒有分店資料</p>';
    return;
  }

  board.innerHTML = `<section class="dash-section">
      <h3>總統計</h3>
      <div class="metric-grid">
        ${metricCard("今日新增", escapeHtml(formatCount(total?.todayNewMembers)), "今天新註冊", "green")}
        ${metricCard("有效會員數", escapeHtml(formatCount(total?.memberTotal)), "有填電話號碼", "blue")}
        ${metricCard("本月營業額", escapeHtml(formatMoney(total?.revenue)), "所選月份", "pink")}
      </div>
    </section>
    ${dailyNewMembersSection(data.dailyNewMembers, data.date)}
    ${dailyRevenueSection(data.dailyRevenue, data.date)}
    ${customerMixSection(data.customerMix)}
    ${memberProfileSection(data.memberProfile)}
    ${pointsSection(data.pointsSummary)}
    ${couponAnalyticsSection(data.couponSummary)}
    ${petSection(data.petSummary)}
    <section class="dash-section">
      <h3>分店細項</h3>
      <div class="store-grid">${stores.map((store) => storeCard(store)).join("")}</div>
    </section>
    <div class="top-order-pair">
      ${topMonthlySpendersSection(data.topMonthlySpenders)}
      ${topFrequentCustomersSection(data.topFrequentCustomers)}
    </div>`;
}

async function exportReport() {
  if (!report) {
    showToast("請先載入總覽", "error");
    return;
  }
  if (typeof window.html2canvas !== "function" || !window.jspdf?.jsPDF) {
    showToast("PDF 工具載入中，請稍後再試", "error");
    return;
  }

  const exportBtn = document.getElementById("dashboard-export");
  const mainEl = document.querySelector(".dashboard-main");
  const titleEl = mainEl?.querySelector(".page-head h2");
  const monthLabel = (report.from || monthInput.value || "").slice(0, 7);
  const originalBtnText = exportBtn ? exportBtn.textContent : "";
  const originalTitle = titleEl ? titleEl.textContent : "";

  if (exportBtn) {
    exportBtn.disabled = true;
    exportBtn.textContent = "產生 PDF 中…";
  }

  try {
    if (titleEl && monthLabel) titleEl.textContent = `總覽（${monthLabel}）`;
    mainEl?.classList.add("is-exporting");
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    const canvas = await window.html2canvas(mainEl, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#f4f7fb",
      windowWidth: Math.max(mainEl.scrollWidth, 1200),
    });

    const imgData = canvas.toDataURL("image/png");
    const { jsPDF } = window.jspdf;
    const pdfWidth = canvas.width / 2;
    const pdfHeight = canvas.height / 2;
    const orientation = pdfWidth >= pdfHeight ? "landscape" : "portrait";
    const pdf = new jsPDF({
      orientation,
      unit: "px",
      format: [pdfWidth, pdfHeight],
      hotfixes: ["px_scaling"],
    });
    pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, pdfHeight, undefined, "FAST");
    pdf.save(`總覽-${monthLabel || todayTaipei().slice(0, 7)}.pdf`);
    showToast("已匯出 PDF");
  } catch (error) {
    showToast(error?.message || "匯出 PDF 失敗", "error");
  } finally {
    mainEl?.classList.remove("is-exporting");
    if (titleEl) titleEl.textContent = originalTitle;
    if (exportBtn) {
      exportBtn.disabled = false;
      exportBtn.textContent = originalBtnText || "匯出報表";
    }
  }
}

async function loadDashboard() {
  const range = monthBounds(monthInput.value);
  if (!range) return;
  const params = new URLSearchParams(range);
  try {
    const data = await api(`/dashboard?${params}`);
    renderDashboard(data);
  } catch (error) {
    board.innerHTML = `<p class="hint">${escapeHtml(error.message || "讀取失敗")}</p>`;
    showToast(error.message || "讀取失敗", "error");
  }
}

function openTopOrderMember(row) {
  if (row?.dataset.href) location.href = row.dataset.href;
}

requireAuth().then((manager) => {
  if (!manager) return;
  monthInput.value = currentMonthValue();
  syncMonthNav();
  monthInput.addEventListener("change", () => {
    syncMonthNav();
    loadDashboard();
  });
  prevMonthBtn?.addEventListener("click", () => goMonth(-1));
  nextMonthBtn?.addEventListener("click", () => goMonth(1));
  document.getElementById("dashboard-export").addEventListener("click", () => {
    exportReport();
  });
  board.addEventListener("click", (event) => {
    openTopOrderMember(event.target.closest("[data-href]"));
  });
  board.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const row = event.target.closest("[data-href]");
    if (!row) return;
    event.preventDefault();
    openTopOrderMember(row);
  });
  loadDashboard();
});
