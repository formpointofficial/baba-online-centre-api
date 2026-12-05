const express = require("express");
const router = express.Router();

const {
  createInquiry,
  getAllInquiriesAdmin,
  updateInquiryStatusAdmin
} = require("../controllers/inquiryController");
const adminAuthMiddleware = require("../middleware/adminAuthMiddleware");

// Public Customer Endpoint
router.post("/", createInquiry);

// Protected Admin Endpoints
router.get("/admin/all", adminAuthMiddleware, getAllInquiriesAdmin);
router.patch("/admin/:id/status", adminAuthMiddleware, updateInquiryStatusAdmin);

module.exports = router;