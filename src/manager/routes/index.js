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
import * as speciesController from "../controllers/species.controller.js";
import * as messageController from "../controllers/message.controller.js";
import * as dashboardController from "../controllers/dashboard.controller.js";
import * as importedOrderController from "../controllers/imported-order.controller.js";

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

router.get("/dashboard", managerAuth("canViewDashboard"), dashboardController.get);

router.get("/branches", managerAuth("canViewBranches"), branchController.list);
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

router.get("/species", managerAuth("canManageSpecies"), speciesController.list);
router.post("/species", managerAuth("canManageSpecies"), speciesController.create);
router.get(
  "/species/reviews",
  managerAuth("canReviewSpecies"),
  speciesController.listReviews
);
router.post(
  "/species/reviews/:id/approve",
  managerAuth("canReviewSpecies"),
  speciesController.approveReview
);
router.post(
  "/species/reviews/:id/reject",
  managerAuth("canReviewSpecies"),
  speciesController.rejectReview
);
router.post(
  "/species/:id/delete",
  managerAuth("canManageSpecies"),
  speciesController.remove
);
router.post(
  "/species/:id",
  managerAuth("canManageSpecies"),
  speciesController.update
);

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
