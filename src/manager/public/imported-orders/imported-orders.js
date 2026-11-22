const { api, escapeHtml, requireAuth, formatDate, bindModalDismiss, showToast } = window.Manager;

const branchSelect = document.getElementById("import-branch");
const dateInput = document.getElementById("import-date");
const summary = document.getElementById("import-summary");
const rows = document.getElementById("import-rows");
const title = document.getElementById("import-title");
const backLink = document.getElementById("import-back");
const listToolbar = document.getElementById("import-list-toolbar");
const listPanel = document.getElementById("import-list-panel");
const detailPanel = document.getElementById("import-detail-panel");
const detailSummary = document.getElementById("import-detail-summary");
const detailRows = document.getElementById("import-detail-rows");
const importForm = document.getElementById("import-form");
const importModal = document.getElementById("import-modal");
const importError = document.getElementById("import-error");
const importBlockModal = document.getElementById("import-block-modal");
const importBlockMessage = document.getElementById("import-block-message");
const importDeleteModal = document.getElementById("import-delete-modal");
const importDeleteMessage = document.getElementById("import-delete-message");
const importDeleteBtn = document.getElementById("import-delete-btn");
const importDeleteConfirm = document.getElementById("import-delete-confirm");
let branches = [];
let pendingDelete = null;

function todayTaipei() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
}

function shiftDate(value, days) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  base.setDate(base.getDate() + days);
  const month = String(base.getMonth() + 1).padStart(2, "0");
  const day = String(base.getDate()).padStart(2, "0");
  return `${base.getFullYear()}-${month}-${day}`;
}

function storeLabel(store) {
  const name = String(store?.name || "").trim();
  if (!name) return "—";
  const dash = name.lastIndexOf("-");
  return dash >= 0 ? name.slice(dash + 1) : name;
}

function formatOrderNoTime(orderNo) {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(
    String(orderNo || "").trim()
  );
  if (!match) return orderNo || "—";
  return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}`;
}

function itemSubtotal(item) {
  const subtotal = Number(item.subtotal) || 0;
  if (subtotal) return subtotal;
  return (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
}

function itemsHtml(items) {
  if (!items.length) return "無品項";
  return `<ul class="import-items">${items
    .map((item) => {
      const name = item.name || "未命名";
      const subtotal = itemSubtotal(item);
      return `<li>
        <span>${escapeHtml(name)}</span>
        <span class="import-item-qty">${escapeHtml(item.unitPrice ?? 0)} × ${escapeHtml(item.quantity ?? 0)}</span>
        <span>${escapeHtml(subtotal)}</span>
      </li>`;
    })
    .join("")}</ul>`;
}

function fillBranchSelect(list) {
  const current = branchSelect.value;
  branchSelect.innerHTML =
    '<option value="">全部分店</option>' +
    list
      .map(
        (branch) =>
          `<option value="${escapeHtml(branch.id)}">${escapeHtml(storeLabel(branch))}</option>`
      )
      .join("");
  if (current) branchSelect.value = current;
}

function fillImportBranchSelect(list) {
  const select = importForm.branchId;
  const current = select.value;
  select.innerHTML =
    '<option value="">請選擇分店</option>' +
    list
      .map(
        (branch) =>
          `<option value="${escapeHtml(branch.id)}">${escapeHtml(branch.name)}</option>`
      )
      .join("");
  if (current) select.value = current;
}

function openImportModal() {
  importError.textContent = "";
  importForm.reset();
  fillImportBranchSelect(branches);
  const orderDate = dateInput.value;
  const hint = document.getElementById("import-hint");
  hint.textContent = orderDate
    ? `交易日期 ${orderDate}。支援 CSV、TXT、XLSX。會用客戶電話對應會員，有電話但還沒註冊會先建立會員。`
    : "請先在外面選擇交易日期。";
  if (branchSelect.value) importForm.branchId.value = branchSelect.value;
  importModal.classList.remove("hidden");
  if (!branches.length) importError.textContent = "尚無分店，請先到分店頁新增";
}

function closeImportModal() {
  importModal.classList.add("hidden");
}

function storeNameById(branchId) {
  const branch = branches.find((item) => item.id === branchId);
  return storeLabel(branch) || "這間店";
}

function duplicateImportMessage(branchId, orderDate) {
  return `${storeNameById(branchId)} ${orderDate} 已經有匯入紀錄，不能再匯入`;
}

function showImportBlocked(branchId, orderDate) {
  importBlockMessage.textContent = duplicateImportMessage(branchId, orderDate);
  importBlockModal.classList.remove("hidden");
}

function closeImportBlocked() {
  importBlockModal.classList.add("hidden");
}

async function dayAlreadyImported(branchId, orderDate) {
  const params = new URLSearchParams({ branchId, date: orderDate });
  const data = await api(`/imported-orders?${params}`);
  return (data.orderImports || []).length > 0;
}

function selectedImportId() {
  return new URLSearchParams(location.search).get("id") || "";
}

function showList() {
  title.textContent = "匯入紀錄";
  backLink.classList.add("hidden");
  importDeleteBtn.classList.add("hidden");
  listToolbar.classList.remove("hidden");
  listPanel.classList.remove("hidden");
  detailPanel.classList.add("hidden");
}

function showDetail() {
  backLink.classList.remove("hidden");
  importDeleteBtn.classList.remove("hidden");
  listToolbar.classList.add("hidden");
  listPanel.classList.add("hidden");
  detailPanel.classList.remove("hidden");
}

function renderBatches(batches) {
  showList();
  if (!batches.length) {
    rows.innerHTML = '<tr><td colspan="9" class="empty">這天沒有匯入紀錄</td></tr>';
    summary.textContent = "這天沒有匯入紀錄";
    return;
  }

  summary.textContent = `共 ${batches.length} 筆匯入`;
  rows.innerHTML = batches
    .map(
      (batch) => `<tr class="clickable" data-id="${escapeHtml(batch.id)}">
        <td>${escapeHtml(batch.orderDate || "—")}</td>
        <td>${escapeHtml(storeLabel(batch.branch))}</td>
        <td>${escapeHtml(batch.totalOrders ?? 0)}</td>
        <td>${escapeHtml(batch.imported ?? 0)}</td>
        <td>${escapeHtml(batch.skippedNoMobile ?? 0)}</td>
        <td>${escapeHtml(batch.skippedDuplicate ?? 0)}</td>
        <td>${escapeHtml(batch.skippedVoided ?? 0)}</td>
        <td>${escapeHtml(formatDate(batch.importedAt || batch.createdAt))}</td>
        <td class="import-delete">
          <button class="ghost danger" type="button" data-delete-import="${escapeHtml(batch.id)}" data-delete-label="${escapeHtml(`${batch.orderDate || ""} ${storeLabel(batch.branch)}`.trim())}">刪除</button>
        </td>
      </tr>`
    )
    .join("");
}

function renderDetail(batch, orders) {
  showDetail();
  title.textContent = `${storeLabel(batch.branch)}｜${batch.orderDate || "—"}`;
  detailSummary.textContent = [
    `匯入時間 ${formatDate(batch.importedAt || batch.createdAt)}`,
    `總訂單 ${batch.totalOrders ?? 0}`,
    `成功轉交易 ${batch.imported ?? 0}`,
    `沒電話 ${batch.skippedNoMobile ?? 0}`,
    `重複 ${batch.skippedDuplicate ?? 0}`,
    `作廢 ${batch.skippedVoided ?? 0}`,
  ].join("｜");

  if (!orders.length) {
    detailRows.innerHTML = '<tr><td colspan="6" class="empty">這批沒有訂單細項</td></tr>';
    return;
  }

  const ordered = [...orders].sort((a, b) =>
    String(b.orderNo || "").localeCompare(String(a.orderNo || ""))
  );
  detailRows.innerHTML = ordered
    .map(
      (order) => `<tr>
        <td>${escapeHtml(formatOrderNoTime(order.orderNo))}</td>
        <td>${escapeHtml(order.externalOrderId || "—")}</td>
        <td>${escapeHtml(order.customerName || "—")}</td>
        <td>${escapeHtml(order.customerMobile || "—")}</td>
        <td>${itemsHtml(order.items || [])}</td>
        <td>${escapeHtml(order.totalAmount ?? 0)}</td>
      </tr>`
    )
    .join("");
}

async function loadBatches() {
  const params = new URLSearchParams();
  if (branchSelect.value) params.set("branchId", branchSelect.value);
  if (dateInput.value) params.set("date", dateInput.value);
  const query = params.toString();
  const data = await api(`/imported-orders${query ? `?${query}` : ""}`);
  renderBatches(data.orderImports || []);
}

async function loadDetail(id) {
  const data = await api(`/imported-orders/${id}`);
  renderDetail(data.orderImport || {}, data.importedOrders || []);
}

function openDetail(id) {
  const url = new URL(location.href);
  url.searchParams.set("id", id);
  history.pushState({ id }, "", url);
  return loadDetail(id);
}

function closeDetail(push) {
  const url = new URL(location.href);
  url.searchParams.delete("id");
  if (push) history.pushState({}, "", url);
  return loadBatches();
}

async function loadPage() {
  const id = selectedImportId();
  if (id) {
    await loadDetail(id);
    return;
  }
  await loadBatches();
}

async function init() {
  const manager = await requireAuth();
  if (!manager) return;

  dateInput.value = todayTaipei();

  try {
    const data = await api("/branches");
    branches = data.branches || [];
    fillBranchSelect(branches);
    await loadPage();
  } catch (error) {
    rows.innerHTML = `<tr><td colspan="9" class="empty">${escapeHtml(error.message)}</td></tr>`;
    summary.textContent = error.message;
  }

  document.getElementById("import-search-btn").addEventListener("click", () => {
    closeDetail(true).catch((error) => {
      rows.innerHTML = `<tr><td colspan="9" class="empty">${escapeHtml(error.message)}</td></tr>`;
      summary.textContent = error.message;
    });
  });

  dateInput.addEventListener("change", () => {
    closeDetail(true).catch(() => {});
  });

  document.getElementById("import-date-prev").addEventListener("click", () => {
    dateInput.value = shiftDate(dateInput.value || todayTaipei(), -1);
    closeDetail(true).catch(() => {});
  });
  document.getElementById("import-date-next").addEventListener("click", () => {
    dateInput.value = shiftDate(dateInput.value || todayTaipei(), 1);
    closeDetail(true).catch(() => {});
  });
  branchSelect.addEventListener("change", () => {
    closeDetail(true).catch(() => {});
  });

  function openDeleteConfirm(id, label) {
    pendingDelete = { id, label };
    importDeleteMessage.textContent = `${label} 的匯入會刪掉，這次轉進去的交易也會一起刪掉，會員的消費和點數會重算。`;
    importDeleteModal.classList.remove("hidden");
  }

  function closeDeleteConfirm() {
    pendingDelete = null;
    importDeleteConfirm.disabled = false;
    importDeleteModal.classList.add("hidden");
  }

  rows.addEventListener("click", (event) => {
    const deleteBtn = event.target.closest("[data-delete-import]");
    if (deleteBtn) {
      event.stopPropagation();
      openDeleteConfirm(deleteBtn.dataset.deleteImport, deleteBtn.dataset.deleteLabel || "這筆");
      return;
    }
    const row = event.target.closest("tr[data-id]");
    if (!row?.dataset.id) return;
    openDetail(row.dataset.id).catch((error) => {
      rows.innerHTML = `<tr><td colspan="9" class="empty">${escapeHtml(error.message)}</td></tr>`;
      summary.textContent = error.message;
    });
  });

  importDeleteBtn.addEventListener("click", () => {
    const id = selectedImportId();
    if (!id) return;
    openDeleteConfirm(id, title.textContent || "這筆");
  });
  document.getElementById("import-delete-cancel").addEventListener("click", closeDeleteConfirm);
  bindModalDismiss(importDeleteModal, closeDeleteConfirm);
  importDeleteConfirm.addEventListener("click", async () => {
    const target = pendingDelete;
    if (!target?.id) return;
    importDeleteConfirm.disabled = true;
    try {
      await api(`/imported-orders/${target.id}/delete`, {
        method: "POST",
        toast: "已刪除匯入",
      });
      closeDeleteConfirm();
      if (selectedImportId() === target.id) {
        await closeDetail(true);
      } else {
        await loadBatches();
      }
    } catch (error) {
      importDeleteConfirm.disabled = false;
      showToast(error.message, "error");
    }
  });

  backLink.addEventListener("click", (event) => {
    event.preventDefault();
    closeDetail(true).catch(() => {});
  });

  window.addEventListener("popstate", () => {
    loadPage().catch(() => {});
  });

  document.getElementById("import-open-btn").addEventListener("click", async () => {
    const branchId = branchSelect.value;
    const orderDate = dateInput.value;
    if (branchId && orderDate) {
      try {
        if (await dayAlreadyImported(branchId, orderDate)) {
          showImportBlocked(branchId, orderDate);
          return;
        }
      } catch (error) {
        showToast(error.message, "error");
        return;
      }
    }
    openImportModal();
  });
  document.getElementById("import-cancel-btn").addEventListener("click", () => {
    closeImportModal();
  });
  bindModalDismiss(importModal, closeImportModal);
  document.getElementById("import-block-ok").addEventListener("click", () => {
    closeImportBlocked();
  });
  bindModalDismiss(importBlockModal, closeImportBlocked);

  importForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    importError.textContent = "";

    const file = importForm.file.files[0];
    const branchId = importForm.branchId.value;
    const orderDate = dateInput.value;
    if (!branchId) {
      importError.textContent = "請選擇分店";
      return;
    }
    if (!orderDate) {
      importError.textContent = "請先在外面選擇交易日期";
      return;
    }
    if (!file) {
      importError.textContent = "請選擇檔案";
      return;
    }

    try {
      if (await dayAlreadyImported(branchId, orderDate)) {
        showImportBlocked(branchId, orderDate);
        return;
      }
    } catch (error) {
      importError.textContent = error.message;
      return;
    }

    try {
      const body = new FormData();
      body.append("branchId", branchId);
      body.append("orderDate", orderDate);
      body.append("file", file);
      await api("/transactions/import", {
        method: "POST",
        toast: "匯入完成",
        body,
      });
      closeImportModal();
      if (selectedImportId()) {
        await closeDetail(true);
      } else {
        await loadBatches();
      }
    } catch (error) {
      if (String(error.message || "").includes("已經有匯入紀錄")) {
        showImportBlocked(branchId, orderDate);
        return;
      }
      importError.textContent = error.message;
    }
  });
}

init();
