const {
  api,
  escapeHtml,
  requireAuth,
  bindModalDismiss,
  vipName,
  genderLabel,
  lineStatusHtml,
  registeredStoreLabel,
  couponTypeLabel,
  couponValueText,
  couponSourceLabel,
  formatDay,
  formatVipExpiry,
  formatDate,
  branchName,
  COUPON_STATUS_LABELS,
} = window.Manager;

const memberCouponForm = document.getElementById("member-coupon-form");
const memberCouponModal = document.getElementById("member-coupon-modal");
const memberCouponModalError = document.getElementById("member-coupon-modal-error");
const memberEditForm = document.getElementById("member-edit-form");
const memberEditModal = document.getElementById("member-edit-modal");
const memberEditError = document.getElementById("member-edit-error");
const memberFeedForm = document.getElementById("member-feed-form");
const memberFeedModal = document.getElementById("member-feed-modal");
const memberFeedError = document.getElementById("member-feed-error");
const memberCreditForm = document.getElementById("member-credit-form");
const memberCreditModal = document.getElementById("member-credit-modal");
const memberCreditError = document.getElementById("member-credit-error");
const memberAccountForm = document.getElementById("member-account-form");
const memberAccountError = document.getElementById("member-account-error");
const memberTagCreate = document.getElementById("member-tag-create");
const memberTagCreateError = document.getElementById("member-tag-create-error");
let currentMember = null;

function memberIdFromPath() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const match = path.match(/^\/manager\/members\/([^/]+)$/);
  return match ? match[1] : null;
}

function hideMemberTagCreate() {
  memberTagCreate.classList.add("hidden");
  memberTagCreateError.textContent = "";
  document.getElementById("member-tag-new-name").value = "";
  document.getElementById("member-tag-new-desc").value = "";
}

function selectedMemberTagIds() {
  return [...memberAccountForm.querySelectorAll('input[name="tagIds"]:checked')].map(
    (input) => input.value
  );
}

function renderMemberTagOptions(tags, selected) {
  const options = document.getElementById("member-tag-options");
  const selectedSet = new Set((selected || []).map(String));

  if (!tags.length) {
    options.innerHTML = '<p class="muted">尚無標籤，請先新增。</p>';
    return;
  }

  options.innerHTML = tags
    .map((tag) => {
      const on = selectedSet.has(String(tag.id));
      return `<label class="tag-chip${on ? " is-on" : ""}">
          <input type="checkbox" name="tagIds" value="${escapeHtml(tag.id)}" ${
            on ? "checked" : ""
          } />
          ${escapeHtml(tag.name)}
        </label>`;
    })
    .join("");
}

function fillVipSelect(vips, selectedId) {
  const select = memberEditForm.vipId;
  const current = selectedId ? String(selectedId) : "";
  select.innerHTML =
    '<option value="">請選擇等級</option>' +
    vips
      .map(
        (vip) =>
          `<option value="${escapeHtml(vip.id)}" data-rank="${escapeHtml(
            vip.rank ?? ""
          )}" data-slug="${escapeHtml(vip.slug || "")}" ${
            String(vip.id) === current ? "selected" : ""
          }>${escapeHtml(vip.name)}</option>`
      )
      .join("");
}

async function fetchTags() {
  const data = await api("/tags");
  return data.tags || [];
}

async function fetchVips() {
  const data = await api("/vips");
  return data.vips || [];
}

async function fetchCoupons() {
  const data = await api("/coupons");
  return data.coupons || [];
}

function closeMemberCouponModal() {
  memberCouponModal.classList.add("hidden");
}

async function openMemberCouponModal() {
  memberCouponModalError.textContent = "";
  memberCouponForm.reset();
  const coupons = await fetchCoupons();
  const enabled = coupons.filter((coupon) => coupon.enabled !== false);
  const select = memberCouponForm.couponId;
  select.innerHTML =
    '<option value="">請選擇優惠券</option>' +
    enabled
      .map(
        (coupon) =>
          `<option value="${escapeHtml(coupon.id)}">${escapeHtml(
            coupon.name
          )}（${escapeHtml(couponValueText(coupon))}）</option>`
      )
      .join("");
  if (!enabled.length) {
    memberCouponModalError.textContent = "請先到優惠券頁新增並啟用券種";
  }
  memberCouponModal.classList.remove("hidden");
}

async function openMemberEditModal() {
  memberEditError.textContent = "";
  const user = currentMember || {};
  memberEditForm.displayName.value = user.displayName || "";
  memberEditForm.mobile.value = user.mobile || "";
  memberEditForm.birthday.value = user.birthday || "";
  memberEditForm.gender.value = user.gender || "";
  const vips = await fetchVips();
  fillVipSelect(vips, user.vip?.id || user.vip);
  memberEditModal.classList.remove("hidden");
}

function closeMemberEditModal() {
  memberEditModal.classList.add("hidden");
}

async function fillAccountForm(user) {
  document.getElementById("member-prepaid-feed").textContent = user.prepaidFeed ?? 0;
  document.getElementById("member-stored-credit").textContent = user.storedCredit ?? 0;
  const tags = await fetchTags();
  renderMemberTagOptions(
    tags,
    (user.tags || []).map((tag) => tag.id)
  );
}

async function openMemberFeedModal() {
  memberFeedError.textContent = "";
  memberFeedForm.prepaidFeed.value = currentMember?.prepaidFeed ?? 0;
  memberFeedModal.classList.remove("hidden");
}

function closeMemberFeedModal() {
  memberFeedModal.classList.add("hidden");
}

async function openMemberCreditModal() {
  memberCreditError.textContent = "";
  memberCreditForm.reset();
  memberCreditForm.amount.value = "";
  setCreditDirection("add");
  document.getElementById("credit-current-balance").textContent =
    currentMember?.storedCredit ?? 0;
  memberCreditModal.classList.remove("hidden");
}

function setCreditDirection(direction) {
  const next = direction === "subtract" ? "subtract" : "add";
  document.getElementById("credit-direction").value = next;
  document.querySelectorAll(".credit-tab").forEach((tab) => {
    const active = tab.dataset.direction === next;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.getElementById("credit-submit-btn").textContent =
    next === "subtract" ? "扣除" : "增加";
}

function closeMemberCreditModal() {
  memberCreditModal.classList.add("hidden");
}

function renderMemberCoupons(coupons) {
  const rows = document.getElementById("member-coupon-rows");
  document.getElementById("member-coupon-error").textContent = "";

  if (!coupons.length) {
    rows.innerHTML = '<p class="muted coupon-empty">尚未持有優惠券</p>';
    return;
  }

  rows.innerHTML = coupons
    .map((coupon) => {
      const canUse = coupon.status === "available";
      const statusClass =
        coupon.status === "available"
          ? "is-available"
          : coupon.status === "used"
            ? "is-used"
            : "is-expired";
      return `<article class="coupon-card ${statusClass}">
        <div class="coupon-card-top">
          <div class="coupon-card-meta">
            <span class="coupon-card-source">${escapeHtml(couponSourceLabel(coupon))}</span>
            <span class="coupon-card-status">${escapeHtml(COUPON_STATUS_LABELS[coupon.status] || coupon.status)}</span>
          </div>
          ${
            canUse
              ? `<button class="ghost" type="button" data-use-coupon="${escapeHtml(coupon.id)}" data-use-name="${escapeHtml(coupon.name)}">核銷</button>`
              : ""
          }
        </div>
        <h4 class="coupon-card-name">${escapeHtml(coupon.name)}</h4>
        <p class="coupon-card-value">${escapeHtml(couponTypeLabel(coupon.type))} ${escapeHtml(couponValueText(coupon))}</p>
        <p class="coupon-card-expire">到期 ${escapeHtml(formatDay(coupon.expiresAt))}</p>
      </article>`;
    })
    .join("");
}

function renderMemberPets(pets) {
  const box = document.getElementById("member-pets");
  const list = Array.isArray(pets) ? pets : [];
  if (!list.length) {
    box.innerHTML = '<p class="muted">尚未填寫</p>';
    return;
  }

  box.innerHTML = `<div class="pet-list">${list
    .map((pet) => {
      const photos = Array.isArray(pet.photoUrls) && pet.photoUrls.length
        ? pet.photoUrls
        : pet.photoUrl
          ? [pet.photoUrl]
          : [];
      const gallery = photos.length
        ? `<div class="pet-photos">${photos
            .map(
              (url) =>
                `<img class="pet-photo" src="${escapeHtml(url)}" alt="" />`
            )
            .join("")}</div>`
        : `<div class="pet-photos"><span class="muted">無照片</span></div>`;
      return `<article class="pet-card">
        ${gallery}
        <div class="pet-meta">
          <strong>${escapeHtml(pet.name || "未命名")}</strong>
          <span>${escapeHtml(
            pet.species === "其他" && pet.speciesNote
              ? `其他（${pet.speciesNote}）`
              : pet.species || [pet.animal, pet.kind].filter(Boolean).join(" · ") || "—"
          )}</span>
          <span>${escapeHtml(pet.birthday || "—")}</span>
        </div>
      </article>`;
    })
    .join("")}</div>`;
}

function renderMemberDetail(user, transactions, coupons, pets) {
  currentMember = user;
  document.getElementById("member-name").textContent = user.displayName || "會員詳情";
  document.getElementById("member-mobile").textContent = user.mobile || "—";
  document.getElementById("member-line").innerHTML = lineStatusHtml(user);
  document.getElementById("member-store").textContent = registeredStoreLabel(user);
  document.getElementById("member-created-at").textContent = formatDate(user.createdAt);
  document.getElementById("member-last-used").textContent = formatDate(user.lastUsedAt);
  document.getElementById("member-birthday").textContent = user.birthday || "—";
  document.getElementById("member-gender").textContent = genderLabel(user.gender);
  document.getElementById("member-vip").textContent = vipName(user);
  document.getElementById("member-vip-expires").textContent = formatVipExpiry(user);
  document.getElementById("member-spend").textContent = user.totalSpend ?? 0;

  renderMemberCoupons(coupons || []);
  renderMemberPets(pets);

  const avatarEl = document.getElementById("member-avatar");
  if (user.avatarUrl) {
    avatarEl.outerHTML = `<img class="avatar-lg" id="member-avatar" src="${escapeHtml(user.avatarUrl)}" alt="" />`;
  } else {
    avatarEl.outerHTML = `<span class="avatar-lg" id="member-avatar"></span>`;
  }

  const rows = document.getElementById("transaction-rows");
  if (!transactions.length) {
    rows.innerHTML = '<tr><td colspan="7" class="empty">尚無交易紀錄</td></tr>';
    return;
  }

  rows.innerHTML = transactions
    .map((tx) => {
      return `<tr>
        <td>${escapeHtml(tx.txnNo || "—")}</td>
        <td>${escapeHtml(branchName(tx))}</td>
        <td>${transactionItemsHtml(tx.items || [])}</td>
        <td>${escapeHtml(tx.totalAmount ?? 0)}</td>
        <td>${escapeHtml(tx.paymentMethod || "—")}</td>
        <td>${escapeHtml(tx.orderStatusLabel || tx.orderStatus || "—")}</td>
        <td>${escapeHtml(formatDate(tx.orderedAt || tx.createdAt || tx.importedAt))}</td>
      </tr>`;
    })
    .join("");
}

const BALANCE_ITEM_NAMES = new Set([
  "點數增加",
  "點數扣除",
  "點數兌換",
  "點數回饋",
  "現金回饋",
  "儲值金增加",
  "儲值金扣除",
]);

function itemSubtotal(item) {
  const subtotal = Number(item.subtotal) || 0;
  if (subtotal) return subtotal;
  return (Number(item.unitPrice) || 0) * (Number(item.quantity) || 0);
}

function itemDetailHtml(item) {
  const name = item.name || "未命名";
  const subtotal = itemSubtotal(item);
  if (BALANCE_ITEM_NAMES.has(name)) {
    return `<li>
      <span class="tx-item-name">${escapeHtml(name)}</span>
      <span class="tx-item-qty"></span>
      <span class="tx-item-subtotal">${subtotal ? escapeHtml(subtotal) : ""}</span>
    </li>`;
  }
  return `<li>
    <span class="tx-item-name">${escapeHtml(name)}</span>
    <span class="tx-item-qty">${escapeHtml(item.unitPrice ?? 0)} × ${escapeHtml(item.quantity ?? 0)}</span>
    <span class="tx-item-subtotal">${escapeHtml(subtotal)}</span>
  </li>`;
}

function transactionItemsHtml(items) {
  if (!items.length) return "無品項";
  return `<div class="tx-items"><ul>${items.map(itemDetailHtml).join("")}</ul></div>`;
}

async function loadMemberDetail(id) {
  try {
    const data = await api(`/users/${id}`);
    renderMemberDetail(
      data.user,
      data.transactions || [],
      data.coupons || [],
      data.pets || []
    );
    try {
      await fillAccountForm(data.user);
    } catch (error) {
      memberAccountError.textContent = error.message;
    }
  } catch (error) {
    document.getElementById("member-name").textContent = "找不到會員";
    document.getElementById("transaction-rows").innerHTML =
      `<tr><td colspan="6" class="empty">${escapeHtml(error.message)}</td></tr>`;
  }
}

document.getElementById("member-coupon-issue-btn").addEventListener("click", async () => {
    try {
      await openMemberCouponModal();
    } catch (error) {
      document.getElementById("member-coupon-error").textContent = error.message;
    }
  });

  document.getElementById("member-coupon-cancel-btn").addEventListener("click", () => {
    closeMemberCouponModal();
  });

  bindModalDismiss(memberCouponModal, closeMemberCouponModal);

  memberCouponForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    memberCouponModalError.textContent = "";

    if (!currentMember?.id) {
      memberCouponModalError.textContent = "找不到會員";
      return;
    }

    try {
      await api(`/users/${currentMember.id}/coupons`, {
        method: "POST",
        toast: "優惠券已發放",
        body: JSON.stringify({
          couponId: memberCouponForm.couponId.value,
        }),
      });
      closeMemberCouponModal();
      await loadMemberDetail(currentMember.id);
    } catch (error) {
      memberCouponModalError.textContent = error.message;
    }
  });

  document.getElementById("member-coupon-rows").addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-use-coupon]");
    if (!btn) return;

    const name = btn.dataset.useName || "這張優惠券";
    if (!confirm(`確定核銷「${name}」？`)) return;

    document.getElementById("member-coupon-error").textContent = "";
    try {
      await api(`/user-coupons/${btn.dataset.useCoupon}/use`, {
        method: "POST",
        toast: "優惠券已核銷",
      });
      if (currentMember?.id) await loadMemberDetail(currentMember.id);
    } catch (error) {
      document.getElementById("member-coupon-error").textContent = error.message;
    }
  });

  document.getElementById("member-tag-add-btn").addEventListener("click", () => {
    memberTagCreateError.textContent = "";
    memberTagCreate.classList.toggle("hidden");
  });

  memberTagCreate.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName !== "TEXTAREA") {
      event.preventDefault();
    }
  });

  document.getElementById("member-tag-create-cancel").addEventListener("click", () => {
    hideMemberTagCreate();
  });

  document.getElementById("member-tag-create-save").addEventListener("click", async () => {
    memberTagCreateError.textContent = "";
    const name = document.getElementById("member-tag-new-name").value.trim();
    if (!name) {
      memberTagCreateError.textContent = "請輸入名稱";
      return;
    }

    try {
      const data = await api("/tags", {
        method: "POST",
        toast: "標籤已新增",
        body: JSON.stringify({
          name,
          description: document.getElementById("member-tag-new-desc").value,
        }),
      });
      const selected = selectedMemberTagIds();
      if (data.tag?.id) selected.push(data.tag.id);
      hideMemberTagCreate();
      const tags = await fetchTags();
      renderMemberTagOptions(tags, selected);
    } catch (error) {
      memberTagCreateError.textContent = error.message;
    }
  });

  document.getElementById("member-edit-open-btn").addEventListener("click", async () => {
    try {
      await openMemberEditModal();
    } catch (error) {
      memberEditError.textContent = error.message;
      memberEditModal.classList.remove("hidden");
    }
  });

  document.getElementById("member-edit-cancel-btn").addEventListener("click", () => {
    closeMemberEditModal();
  });

bindModalDismiss(memberEditModal, closeMemberEditModal);
bindModalDismiss(memberFeedModal, closeMemberFeedModal);
bindModalDismiss(memberCreditModal, closeMemberCreditModal);

document.getElementById("member-tag-options").addEventListener("change", (event) => {
  const input = event.target.closest('input[name="tagIds"]');
  if (!input) return;
  input.closest(".tag-chip")?.classList.toggle("is-on", input.checked);
});

document.getElementById("member-feed-open-btn").addEventListener("click", async () => {
  try {
    await openMemberFeedModal();
  } catch (error) {
    memberFeedError.textContent = error.message;
    memberFeedModal.classList.remove("hidden");
  }
});

document.getElementById("member-feed-cancel-btn").addEventListener("click", () => {
  closeMemberFeedModal();
});

memberFeedForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  memberFeedError.textContent = "";

  if (!currentMember?.id) {
    memberFeedError.textContent = "找不到會員";
    return;
  }

  const prepaidFeed = Number(memberFeedForm.prepaidFeed.value);
  if (prepaidFeed === (currentMember.prepaidFeed ?? 0)) {
    closeMemberFeedModal();
    return;
  }

  try {
    await api(`/users/${currentMember.id}`, {
      method: "POST",
      toast: "餌料寄杯已更新",
      body: JSON.stringify({ prepaidFeed }),
    });
    closeMemberFeedModal();
    await loadMemberDetail(currentMember.id);
  } catch (error) {
    memberFeedError.textContent = error.message;
  }
});

document.getElementById("member-credit-open-btn").addEventListener("click", async () => {
  try {
    await openMemberCreditModal();
  } catch (error) {
    memberCreditError.textContent = error.message;
    memberCreditModal.classList.remove("hidden");
  }
});

document.getElementById("member-credit-cancel-btn").addEventListener("click", () => {
  closeMemberCreditModal();
});

document.querySelectorAll(".credit-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    setCreditDirection(tab.dataset.direction);
  });
});

memberCreditForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  memberCreditError.textContent = "";

  if (!currentMember?.id) {
    memberCreditError.textContent = "找不到會員";
    return;
  }

  const amount = Number(memberCreditForm.amount.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    memberCreditError.textContent = "請輸入大於 0 的金額";
    return;
  }

  const direction = document.getElementById("credit-direction").value;
  const delta = direction === "subtract" ? -amount : amount;

  try {
    await api(`/users/${currentMember.id}`, {
      method: "POST",
      toast: direction === "subtract" ? "已扣除點數" : "已增加點數",
      body: JSON.stringify({
        storedCreditDelta: delta,
      }),
    });
    closeMemberCreditModal();
    await loadMemberDetail(currentMember.id);
  } catch (error) {
    memberCreditError.textContent = error.message;
  }
});

memberAccountForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  memberAccountError.textContent = "";

  if (!currentMember?.id) {
    memberAccountError.textContent = "找不到會員";
    return;
  }

  try {
    await api(`/users/${currentMember.id}/tags`, {
      method: "POST",
      toast: "標籤已更新",
      body: JSON.stringify({
        tagIds: selectedMemberTagIds(),
      }),
    });
    await loadMemberDetail(currentMember.id);
  } catch (error) {
    memberAccountError.textContent = error.message;
  }
});

memberEditForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  memberEditError.textContent = "";

  if (!currentMember?.id) {
    memberEditError.textContent = "找不到會員";
    return;
  }

  try {
    const body = {
      displayName: memberEditForm.displayName.value,
      mobile: memberEditForm.mobile.value,
      birthday: memberEditForm.birthday.value,
      gender: memberEditForm.gender.value,
      vipId: memberEditForm.vipId.value,
    };

    await api(`/users/${currentMember.id}`, {
      method: "POST",
      toast: "會員資料已更新",
      body: JSON.stringify(body),
    });
    closeMemberEditModal();
    await loadMemberDetail(currentMember.id);
  } catch (error) {
    memberEditError.textContent = error.message;
  }
});

function bindMemberBackLink() {
  const back = document.querySelector(".page-head .back");
  if (!back) return;
  try {
    const referrer = new URL(document.referrer);
    if (referrer.origin === location.origin && referrer.pathname.replace(/\/+$/, "") === "/manager/dashboard") {
      back.href = "/manager/dashboard";
      back.textContent = "← 總覽";
    }
  } catch {
    /* keep the default members list back link */
  }
}

function bindScreenshotButton() {
  const btn = document.getElementById("member-screenshot-btn");
  if (!btn) return;

  btn.addEventListener("click", async () => {
    if (typeof window.html2canvas !== "function") {
      window.Manager.showToast?.("截圖套件載入失敗，請重新整理後再試", "error");
      return;
    }

    const target = document.querySelector("main");
    if (!target) return;

    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "產生截圖中…";

    try {
      const bg = getComputedStyle(document.body).backgroundColor || "#f6f2ec";
      const canvas = await window.html2canvas(target, {
        scale: 2,
        useCORS: true,
        backgroundColor: bg,
        windowWidth: target.scrollWidth,
        windowHeight: target.scrollHeight,
        ignoreElements: (el) => el.id === "member-screenshot-btn",
      });

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("無法產生圖片");

      const rawName = (currentMember?.displayName || currentMember?.mobile || memberIdFromPath() || "member")
        .replace(/[\\/:*?"<>|\s]+/g, "_");
      const today = new Date().toISOString().slice(0, 10);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `會員詳情_${rawName}_${today}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.Manager.showToast?.("已下載截圖");
    } catch {
      window.Manager.showToast?.("截圖失敗，請稍後再試", "error");
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });
}

async function init() {
  const manager = await requireAuth();
  if (!manager) return;
  bindMemberBackLink();
  bindScreenshotButton();

  const memberId = memberIdFromPath();
  if (!memberId) {
    location.replace("/manager/members");
    return;
  }

  try {
    await loadMemberDetail(memberId);
  } catch {
    /* page data failed independently of auth */
  }
}

init();
