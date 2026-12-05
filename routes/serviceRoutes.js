
const express = require("express");
const router = express.Router();
const db = require("../db");

// Get All Active Services
router.get("/", async (req, res) => {
  try {
    const [services] = await db.query(
      "SELECT id, name, slug, description FROM services WHERE is_active = TRUE ORDER BY id ASC"
    );

    res.status(200).json({
      success: true,
      count: services.length,
      services
    });

  } catch (error) {
    console.error("Services API Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to fetch services"
    });
  }
});

module.exports = router;
