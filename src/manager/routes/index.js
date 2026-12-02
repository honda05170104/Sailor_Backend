import express from "express";
import managerAuth from "../../middleware/managerAuth.js";
import {
  requireAnyPermission,
} from "../../middleware/requirePermission.js";
import * as managerController from "../controllers/manager.controller.js";
import * as managerAccountController from "../controllers/manager-account.controller.js";
import * as permissionTemplateController from "../controllers/permission-template.controller.js";
import * as branchController from "../controllers/branch.controller.js";
import * as memberController from "../controllers/member.controller.js";
import * as transactionController from "../controllers/transaction.controller.js";
import * as vipController from "../controllers/vip.controller.js";
import * as tagController from "../controllers/tag.controller.js";
import * as couponController from "../controllers/coupon.controller.js";
import * as configController from "../controllers/config.controller.js";
import * as promotionController from "../controllers/promotion.controller.js";
import * as messageController from "../controllers/message.controller.js";
import * as dashboardController from "../controllers/dashboard.controller.js";
import * as importedOrderController from "../controllers/imported-order.controller.js";
import * as employeeController from "../controllers/employee.controller.js";
import * as productController from "../controllers/product.controller.js";
import * as inventoryController from "../controllers/inventory.controller.js";
import * as checkoutController from "../controllers/checkout.controller.js";

const router = express.Router();

router.post("/login", managerController.login);
router.post("/logout", managerAuth(), managerController.logout);
router.get("/me", managerAuth(), managerController.me);

router.get(
  "/permission-templates",
  managerAuth(),
  requireAnyPermission(
    "canManagePermissionTemplates",
    "canManageManagers"
  ),
  permissionTemplateController.list
);
router.get(
  "/permission-templates/:id",
  managerAuth("canManagePermissionTemplates"),
  permissionTemplateController.get
);
router.post(
  "/permission-templates",
  managerAuth("canManagePermissionTemplates"),
  permissionTemplateController.create
);
router.post(
  "/permission-templates/:id",
  managerAuth("canManagePermissionTemplates"),
  permissionTemplateController.update
);
router.post(
  "/permission-templates/:id/delete",
  managerAuth("canManagePermissionTemplates"),
  permissionTemplateController.remove
);

router.get(
  "/managers",
  managerAuth("canManageManagers"),
  managerAccountController.list
);
router.post(
  "/managers",
  managerAuth("canManageManagers"),
  managerAccountController.create
);
router.post(
  "/managers/:id",
  managerAuth("canManageManagers"),
  managerAccountController.update
);
router.post(
  "/managers/:id/delete",
  managerAuth("canManageManagers"),
  managerAccountController.remove
);

router.post("/employees/identify", managerAuth(), employeeController.identify);
router.get("/employees", managerAuth("canManageManagers"), employeeController.list);
router.post("/employees", managerAuth("canManageManagers"), employeeController.create);
router.post(
  "/employees/:id",
  managerAuth("canManageManagers"),
  employeeController.update
);
router.post(
  "/employees/:id/delete",
  managerAuth("canManageManagers"),
  employeeController.remove
);

router.get("/dashboard", managerAuth("canViewDashboard"), dashboardController.get);

router.get("/branches", managerAuth("canViewBranches"), branchController.list);
router.get("/products/:id/stock", managerAuth("canManageInventory"), inventoryController.get);
router.post("/products/:id/stock/inbound", managerAuth("canAdjustStock"), inventoryController.inbound);
router.post("/products/:id/stock/transfer", managerAuth("canAdjustStock"), inventoryController.transfer);
router.post("/products/:id/stock/adjust", managerAuth("canAdjustStock"), inventoryController.adjust);
router.get("/transactions/today", managerAuth("canCreateOrders"), checkoutController.today);
router.get(
  "/checkout/categories",
  managerAuth("canCreateOrders"),
  checkoutController.categories
);
router.get("/checkout/variants", managerAuth("canCreateOrders"), checkoutController.search);
router.post("/checkout", managerAuth("canCreateOrders"), checkoutController.create);
router.get(
  "/products/overview",
  managerAuth("canManageInventory"),
  productController.overview
);
router.get(
  "/products/categories",
  managerAuth("canManageInventory"),
  productController.categories
);
router.get(
  "/products/category-tree",
  managerAuth("canManageInventory"),
  productController.categoryTree
);
router.post(
  "/products/category-tree",
  managerAuth("canManageInventory"),
  productController.replaceCategoryTree
);
router.post(
  "/products/categories",
  managerAuth("canManageInventory"),
  productController.createCategory
);
router.post(
  "/products/categories/:id",
  managerAuth("canManageInventory"),
  productController.updateCategory
);
router.post(
  "/products/categories/:id/delete",
  managerAuth("canManageInventory"),
  productController.deleteCategory
);
router.get("/products", managerAuth("canManageInventory"), productController.list);
router.post("/products", managerAuth("canManageInventory"), productController.create);
router.get("/products/:id", managerAuth("canManageInventory"), productController.get);
router.post("/products/:id", managerAuth("canManageInventory"), productController.update);
router.post(
  "/products/:id/delete",
  managerAuth("canManageInventory"),
  productController.remove
);
router.get(
  "/imported-orders",
  managerAuth("canViewImportedOrders"),
  importedOrderController.list
);
router.get(
  "/imported-orders/:id",
  managerAuth("canViewImportedOrders"),
  importedOrderController.get
);
router.post(
  "/imported-orders/:id/delete",
  managerAuth("canImportOrders"),
  importedOrderController.remove
);
router.get("/users", managerAuth("canManageMembers"), memberController.list);
router.get("/users/:id", managerAuth("canManageMembers"), memberController.get);
router.post("/users/:id", managerAuth("canManageMembers"), memberController.update);
router.post("/users/:id/tags", managerAuth("canManageTags"), memberController.setTags);
router.post(
  "/users/:id/coupons",
  managerAuth("canIssueCoupons"),
  couponController.issue
);
router.post(
  "/user-coupons/:id/use",
  managerAuth("canUseCoupons"),
  couponController.use
);
router.post(
  "/transactions/import",
  managerAuth("canImportOrders"),
  transactionController.uploadImportFile,
  transactionController.importOrders
);
router.get("/vips", managerAuth("canViewVips"), vipController.list);
router.get("/tags", managerAuth("canManageMembers"), tagController.list);
router.post("/tags", managerAuth("canManageTags"), tagController.create);
router.post("/tags/:id", managerAuth("canManageTags"), tagController.update);
router.get(
  "/coupons",
  managerAuth(),
  requireAnyPermission("canManageCoupons", "canIssueCoupons"),
  couponController.list
);
router.post("/coupons", managerAuth("canManageCoupons"), couponController.create);
router.post("/coupons/:id", managerAuth("canManageCoupons"), couponController.update);
router.post(
  "/coupons/:id/delete",
  managerAuth("canManageCoupons"),
  couponController.remove
);

router.get("/config", managerAuth("canEditSettings"), configController.get);
router.post("/config", managerAuth("canEditSettings"), configController.update);

router.get(
  "/promotions",
  managerAuth("canManagePromotions"),
  promotionController.list
);
router.post(
  "/promotions/:id",
  managerAuth("canManagePromotions"),
  promotionController.update
);

router.post(
  "/messages/broadcast",
  managerAuth("canBroadcastMessages"),
  messageController.broadcast
);
router.post(
  "/messages/broadcast-coupon",
  managerAuth("canBroadcastMessages"),
  messageController.broadcastCoupon
);

export default router;
