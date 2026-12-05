
const express = require("express");
const router = express.Router();

const {
  registerAdmin,
  loginAdmin,
  getDashboardStats,
  getAllCustomers,
  getAllServicesAdmin,
createServiceAdmin,
updateServiceAdmin,
getPublicRateCard,
getAllRateCardsAdmin,
createRateCardAdmin,
updateRateCardAdmin,
deleteRateCardAdmin,
getAdminSettings,
updateShopSettings,
updateAdminProfile


} = require("../controllers/adminController");

const adminAuthMiddleware = require("../middleware/adminAuthMiddleware");

// First Admin Registration
router.post("/register", registerAdmin);

// Admin Login
router.post("/login", loginAdmin);

// Protected Admin Dashboard
router.get(
  "/dashboard-stats",
  adminAuthMiddleware,
  getDashboardStats
);

router.get("/customers", adminAuthMiddleware, getAllCustomers);

// Protected Admin Services Routes
router.get("/services", adminAuthMiddleware, getAllServicesAdmin);
router.post("/services", adminAuthMiddleware, createServiceAdmin);
router.patch("/services/:id", adminAuthMiddleware, updateServiceAdmin);

// Public Rate Card Route (Customer Page ke liye)
router.get("/rate-card/public", getPublicRateCard);

// Protected Admin Rate Card Routes
router.get("/rate-card", adminAuthMiddleware, getAllRateCardsAdmin);
router.post("/rate-card", adminAuthMiddleware, createRateCardAdmin);
router.patch("/rate-card/:id", adminAuthMiddleware, updateRateCardAdmin);
router.delete("/rate-card/:id", adminAuthMiddleware, deleteRateCardAdmin);

// Protected Admin Settings Routes
router.get("/settings", adminAuthMiddleware, getAdminSettings);
router.put("/settings/shop", adminAuthMiddleware, updateShopSettings);
router.put("/settings/profile", adminAuthMiddleware, updateAdminProfile);

module.exports = router;
