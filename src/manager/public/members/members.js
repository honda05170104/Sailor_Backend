(function () {
  const M = window.Manager;
  if (!M) return;

  const {
    api,
    escapeHtml,
    requireAuth,
    vipName,
    lineStatusHtml,
    formatDate,
    formatVipExpiry,
    registeredStoreLabel,
  } = M;

  let cachedUsers = [];
  let memberPage = 1;

  function renderPager(data) {
    const pager = document.getElementById("member-pager");
    const total = Number(data.total) || 0;
    const page = Number(data.page) || 1;
    const pageCount = Number(data.pageCount) || 1;

    if (!total) {
      pager.classList.add("hidden");
      return;
    }

    pager.classList.remove("hidden");
    document.getElementById("member-page-label").textContent =
      `第 ${page} / ${pageCount} 頁，共 ${total} 筆`;
    document.getElementById("member-prev").disabled = page <= 1;
    document.getElementById("member-next").disabled = page >= pageCount;
  }

  function hasMemberFilter() {
    return Boolean(
      document.getElementById("member-search").value.trim() ||
        document.getElementById("member-line-filter").value ||
        document.getElementById("member-vip-filter").value ||
        document.getElementById("member-store-filter").value ||
        document.getElementById("member-pet-filter")?.value ||
        document.getElementById("member-min-spend").value.trim(),
    );
  }

  function renderMembers(users) {
    const rows = document.getElementById("member-rows");
    cachedUsers = users;

    if (!users.length) {
      rows.innerHTML = `<tr><td colspan="10" class="empty">${
        hasMemberFilter() ? "找不到符合的會員" : "尚無會員資料"
      }</td></tr>`;
      return;
    }

    rows.innerHTML = users
      .map((user) => {
        const avatar = user.avatarUrl
          ? `<img class="avatar" src="${escapeHtml(user.avatarUrl)}" alt="" />`
          : `<span class="avatar"></span>`;
        return `<tr class="clickable" data-href="/manager/members/${escapeHtml(user.id)}">
        <td>${avatar}</td>
        <td>${escapeHtml(user.mobile || "—")}</td>
        <td>${escapeHtml(user.displayName || "—")}</td>
        <td>${escapeHtml(registeredStoreLabel(user))}</td>
        <td>${escapeHtml(formatDate(user.createdAt))}</td>
        <td>${escapeHtml(vipName(user))}</td>
        <td>${escapeHtml(formatVipExpiry(user))}</td>
        <td>${escapeHtml(user.totalSpend ?? 0)}</td>
        <td>${lineStatusHtml(user)}</td>
        <td>${escapeHtml(formatDate(user.lastUsedAt))}</td>
      </tr>`;
      })
      .join("");
  }

  async function loadMembers(page = memberPage) {
    memberPage = page;
    const q = document.getElementById("member-search").value.trim();
    const line = document.getElementById("member-line-filter").value;
    const vip = document.getElementById("member-vip-filter").value;
    const store = document.getElementById("member-store-filter").value;
    const hasPet = document.getElementById("member-pet-filter")?.value || "";
    const minSpend = document.getElementById("member-min-spend").value.trim();
    const sort = document.getElementById("member-sort").value;
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (line) params.set("line", line);
    if (vip) params.set("vip", vip);
    if (store) params.set("store", store);
    if (hasPet) params.set("hasPet", hasPet);
    if (minSpend) params.set("minSpend", minSpend);
    if (sort) params.set("sort", sort);
    if (memberPage > 1) params.set("page", String(memberPage));
    const query = params.toString();
    const data = await api(`/users${query ? `?${query}` : ""}`);
    memberPage = data.page || 1;
    renderMembers(data.users || []);
    renderPager(data);
  }

  function searchMembers() {
    return loadMembers(1);
  }

  window.loadMembers = searchMembers;

  function storeOptionLabel(store) {
    const name = String(store?.name || "").trim();
    const dash = name.lastIndexOf("-");
    return dash >= 0 ? name.slice(dash + 1) : name || "分店";
  }

  function fillStoreOptions(stores) {
    const select = document.getElementById("member-store-filter");
    const current = select.value;
    select.innerHTML =
      '<option value="">全部分店</option>' +
      stores
        .map(
          (store) =>
            `<option value="${escapeHtml(store.storeId)}">${escapeHtml(storeOptionLabel(store))}</option>`,
        )
        .join("") +
      '<option value="none">未註冊</option>';
    if (current) select.value = current;
  }

  function fillVipOptions(vips) {
    const select = document.getElementById("member-vip-filter");
    const current = select.value;
    select.innerHTML =
      '<option value="">全部等級</option>' +
      vips
        .map(
          (vip) =>
            `<option value="${escapeHtml(vip.slug)}">${escapeHtml(vip.name)}</option>`
        )
        .join("");
    if (current) select.value = current;
  }

  document.getElementById("member-search-btn").addEventListener("click", () => {
    searchMembers();
  });

  document.getElementById("member-line-filter").addEventListener("change", () => {
    searchMembers();
  });

  document.getElementById("member-vip-filter").addEventListener("change", () => {
    searchMembers();
  });

  document.getElementById("member-store-filter").addEventListener("change", () => {
    searchMembers();
  });

  document.getElementById("member-pet-filter")?.addEventListener("change", () => {
    searchMembers();
  });

  document.getElementById("member-sort").addEventListener("change", () => {
    searchMembers();
  });

  let minSpendTimer = null;
  document.getElementById("member-min-spend").addEventListener("input", () => {
    clearTimeout(minSpendTimer);
    minSpendTimer = setTimeout(() => {
      searchMembers();
    }, 300);
  });

  document.getElementById("member-prev").addEventListener("click", () => {
    if (memberPage > 1) loadMembers(memberPage - 1);
  });

  document.getElementById("member-next").addEventListener("click", () => {
    loadMembers(memberPage + 1);
  });

  document.getElementById("member-search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchMembers();
    }
  });

  let memberSearchTimer = null;
  document.getElementById("member-search").addEventListener("input", () => {
    clearTimeout(memberSearchTimer);
    memberSearchTimer = setTimeout(() => {
      searchMembers();
    }, 300);
  });

  document.getElementById("member-rows").addEventListener("click", (event) => {
    const row = event.target.closest("tr[data-href]");
    if (row?.dataset.href) location.href = row.dataset.href;
  });

  async function init() {
    const manager = await requireAuth();
    if (!manager) return;

    try {
      const [vipData, branchData] = await Promise.all([api("/vips"), api("/branches")]);
      fillVipOptions(vipData.vips || []);
      fillStoreOptions(branchData.branches || []);
      const urlHasPet = new URLSearchParams(location.search).get("hasPet");
      const petSelect = document.getElementById("member-pet-filter");
      if (petSelect && (urlHasPet === "yes" || urlHasPet === "no")) {
        petSelect.value = urlHasPet;
      }
      await loadMembers();
    } catch {
      /* page data failed independently of auth */
    }
  }

  init();
})();
