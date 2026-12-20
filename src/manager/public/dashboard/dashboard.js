const { requireAuth, api, showToast, escapeHtml } = window.Manager;

const monthInput = document.getElementById("dashboard-month");
const board = document.getElementById("dashboard-board");
let report = null;

function todayTaipei() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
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

function metricCard(label, value, sub, tone) {
  return `<article class="metric-card">
    <p class="metric-label">${escapeHtml(label)}</p>
    <p class="metric-value metric-${tone}">${value}</p>
    <p class="metric-sub">${escapeHtml(sub)}</p>
  </article>`;
}

function topOrderPerson(order) {
  return order.memberName || order.customerName || (order.userId ? "會員" : "未對應會員");
}

function topOrderWhen(order) {
  const text = String(order.orderedAt || order.orderDate || "");
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/.exec(text);
  if (!match) return text;
  const day = `${Number(match[2])}/${Number(match[3])}`;
  return match[4] ? `${day} ${match[4]}:${match[5]}` : day;
}

function topOrderMeta(order) {
  const parts = [order.storeName || "", topOrderWhen(order)].filter(Boolean);
  return parts.join("｜") || "—";
}

function topOrderRow(order) {
  const href = order.userId ? `/manager/members/${order.userId}` : "";
  const clickable = href
    ? ` class="top-order-row clickable" data-href="${escapeHtml(href)}" role="link" tabindex="0"`
    : ' class="top-order-row"';
  return `<li${clickable}>
    <span class="top-order-rank">${escapeHtml(order.rank)}</span>
    <div class="top-order-main">
      <p class="top-order-store">${escapeHtml(topOrderPerson(order))}</p>
      <p class="top-order-meta">${escapeHtml(topOrderMeta(order))}</p>
    </div>
    <p class="top-order-amount">${escapeHtml(formatMoney(order.amount))}</p>
  </li>`;
}

function topOrdersSection(orders) {
  const list = Array.isArray(orders) ? orders : [];
  const body = list.length
    ? `<ol class="top-order-list">${list.map((order) => topOrderRow(order)).join("")}</ol>`
    : '<p class="hint">本月尚無訂單</p>';
  return `<section class="dash-section top-order-section">
      <h3>單筆排行</h3>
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
        <p class="metric-sub">會員</p>
      </div>
    </div>
    <div class="bar-list">${tiers}</div>
  </article>`;
}

function dailyNewMembersSection(series, todayDate) {
  const list = Array.isArray(series) ? series : [];
  if (!list.length) return "";

  const total = list.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
  const peak = Math.max(...list.map((item) => Number(item.count) || 0), 0);
  const elapsedDays = list.filter((item) => !todayDate || item.date <= todayDate).length || list.length;
  const avg = elapsedDays > 0 ? (total / elapsedDays).toFixed(1) : "0.0";

  const bars = list
    .map((item) => {
      const count = Number(item.count) || 0;
      const dayNum = Number(String(item.date || "").slice(8, 10)) || "";
      const md = String(item.date || "").slice(5).replace("-", "/");
      const isToday = todayDate && item.date === todayDate;
      const isFuture = todayDate && item.date > todayDate;
      const heightPct = peak > 0 && count > 0 ? Math.max((count / peak) * 100, 6) : 0;
      const cls = [
        "daily-bar-col",
        isToday ? "is-today" : "",
        isFuture ? "is-future" : "",
        count === 0 ? "is-zero" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<div class="${cls}" title="${escapeHtml(`${md}：新增 ${formatCount(count)} 人`)}">
        <span class="daily-bar-val">${count > 0 ? escapeHtml(formatCount(count)) : ""}</span>
        <div class="daily-bar-track">
          <span class="daily-bar-fill" style="height:${heightPct}%"></span>
        </div>
        <span class="daily-bar-day">${escapeHtml(dayNum)}</span>
      </div>`;
    })
    .join("");

  return `<section class="dash-section">
      <div class="daily-head">
        <h3>每日新增人數</h3>
        <p class="daily-summary">本月共 <strong>${escapeHtml(formatCount(total))}</strong> 人｜日均 <strong>${escapeHtml(avg)}</strong> 人｜單日最高 <strong>${escapeHtml(formatCount(peak))}</strong> 人</p>
      </div>
      <article class="metric-card daily-chart-card">
        <div class="daily-chart-scroll">
          <div class="daily-chart">${bars}</div>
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
        ${metricCard("總會員數", escapeHtml(formatCount(total?.memberTotal)), "目前全部會員", "blue")}
        ${metricCard("本月營業額", escapeHtml(formatMoney(total?.revenue)), "所選月份", "pink")}
      </div>
    </section>
    ${dailyNewMembersSection(data.dailyNewMembers, data.date)}
    <section class="dash-section">
      <h3>分店細項</h3>
      <div class="store-grid">${stores.map((store) => storeCard(store)).join("")}</div>
    </section>
    ${topOrdersSection(data.topOrders)}`;
}

function csvCell(value) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function exportReport() {
  if (!report) {
    showToast("請先載入總覽", "error");
    return;
  }
  const tiers = report.total?.tiers || report.stores?.[0]?.tiers || [];
  const headers = ["分店", "累積營業額", ...tiers.map((tier) => tier.name || "會員"), "合計", "新增人數", "今日新增客人"];
  const rows = [report.total, ...(report.stores || [])].filter(Boolean).map((card) => [
    card.name,
    Math.round(Number(card.revenue) || 0),
    ...(card.tiers || []).map((tier) => Number(tier.count) || 0),
    Number(card.memberTotal) || 0,
    Number(card.newMembers) || 0,
    Number(card.todayNewMembers) || 0,
  ]);
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `總覽-${(report.from || "").slice(0, 7)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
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
  monthInput.value = todayTaipei().slice(0, 7);
  monthInput.addEventListener("change", () => {
    loadDashboard();
  });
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
