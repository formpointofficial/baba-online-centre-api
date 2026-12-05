const express = require("express");
const router = express.Router();

const {
  placeOrder,
  trackOrder,
  getShopConfig,
  getAllOrders,
  getOrderById,
  downloadOrderFile,
  updateOrderAdmin
} = require("../controllers/orderController");

const adminAuthMiddleware = require("../middleware/adminAuthMiddleware");
const upload = require("../middleware/uploadMiddleware");

// Customer Routes
router.post("/", upload.array("files", 10), placeOrder);
router.post("/track", trackOrder);

// Protected Admin Order Routes
router.get("/admin/all", adminAuthMiddleware, getAllOrders);
router.get("/admin/files/:fileId", adminAuthMiddleware, downloadOrderFile);
router.get("/admin/:id", adminAuthMiddleware, getOrderById);
router.patch("/admin/:id", adminAuthMiddleware, updateOrderAdmin);

// Public Customer Routes
router.get("/shop-config", getShopConfig);
router.post("/", upload.array("files", 10), placeOrder);
router.post("/track", trackOrder);

module.exports = router;