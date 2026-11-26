/**
 * Manager authScope keys — Booking-System style boolean flags on PermissionTemplate.
 * Superuser templates bypass checks via isSuperUser.
 */

export const AUTH_SCOPE_KEYS = Object.freeze([
  'canManageManagers',
  'canManagePermissionTemplates',
  'canEditSettings',
  'canViewDashboard',
  'canManageMembers',
  'canAdjustMemberBalance',
  'canIssueCoupons',
  'canUseCoupons',
  'canBroadcastMessages',
  'canManageCoupons',
  'canManagePromotions',
  'canManageSpecies',
  'canReviewSpecies',
  'canManageTags',
  'canViewBranches',
  'canImportOrders',
  'canViewImportedOrders',
  'canViewVips',
  'canEditVips',
  // Phase 2 / 3 (seeded false for staff; owner/super can enable later)
  'canManageInventory',
  'canAdjustStock',
  'canCreateOrders',
  'canViewSalesReport',
]);

export const AUTH_SCOPE_LABELS = Object.freeze({
  canManageManagers: '管理者帳號',
  canManagePermissionTemplates: '權限範本',
  canEditSettings: '系統設定',
  canViewDashboard: '總覽',
  canManageMembers: '會員管理',
  canAdjustMemberBalance: '調整點數／儲值',
  canIssueCoupons: '發放優惠券',
  canUseCoupons: '核銷優惠券',
  canBroadcastMessages: '群發訊息',
  canManageCoupons: '優惠券設定',
  canManagePromotions: '優惠活動',
  canManageSpecies: '物種',
  canReviewSpecies: '物種送審',
  canManageTags: '標籤',
  canViewBranches: '分店',
  canImportOrders: '匯入訂單',
  canViewImportedOrders: '匯入紀錄',
  canViewVips: '查看 VIP 規則',
  canEditVips: '編輯 VIP 規則',
  canManageInventory: '庫存／商品',
  canAdjustStock: '調整庫存',
  canCreateOrders: '開單結帳',
  canViewSalesReport: '業績報表',
});

export function emptyAuthScope(value = false) {
  return Object.fromEntries(AUTH_SCOPE_KEYS.map((key) => [key, value]));
}

export function normalizeAuthScope(input = {}) {
  const scope = emptyAuthScope(false);
  for (const key of AUTH_SCOPE_KEYS) {
    if (input[key] === true || input[key] === 'true') scope[key] = true;
  }
  return scope;
}

/** Default templates seeded for Sailor (name is unique). */
export const DEFAULT_PERMISSION_TEMPLATES = Object.freeze([
  {
    name: '店長',
    description: '門市營運：會員、行銷、物種、匯入；不可管帳號與權限範本',
    isSuperUser: false,
    authScope: normalizeAuthScope({
      ...emptyAuthScope(true),
      canManageManagers: false,
      canManagePermissionTemplates: false,
      canEditSettings: false,
      canEditVips: false,
    }),
  },
  {
    name: '店員',
    description: '日常查詢、核銷、匯入與開單；不可改規則與群發',
    isSuperUser: false,
    authScope: normalizeAuthScope({
      canViewDashboard: true,
      canManageMembers: true,
      canUseCoupons: true,
      canViewBranches: true,
      canImportOrders: true,
      canViewImportedOrders: true,
      canViewVips: true,
      canCreateOrders: true,
      canViewSalesReport: true,
      canManageInventory: true,
    }),
  },
]);

/** Fixed permissions for a store POS login. Not a permission template. */
export const STORE_POS_SCOPE = Object.freeze(
  normalizeAuthScope({
    canViewDashboard: true,
    canManageMembers: true,
    canAdjustMemberBalance: true,
    canIssueCoupons: true,
    canUseCoupons: true,
    canViewBranches: true,
    canImportOrders: true,
    canViewImportedOrders: true,
    canViewVips: true,
    canCreateOrders: true,
    canViewSalesReport: true,
    canManageInventory: true,
  }),
);

/** Map legacy Manager.type → default template name. */
export const TYPE_TO_TEMPLATE_NAME = Object.freeze({
  owner: '店長',
  staff: '店員',
});
