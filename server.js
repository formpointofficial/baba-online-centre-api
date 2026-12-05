const express = require("express");
const cors = require("cors");
const db = require("./db");
const serviceRoutes = require("./routes/serviceRoutes");
const orderRoutes = require("./routes/orderRoutes");
const adminRoutes = require("./routes/adminRoutes");
const inquiryRoutes = require("./routes/inquiryRoutes");
require("dotenv").config();

const app = express();

const envOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

const allowedOrigins = [
  "https://babaonlinecenter.com",
  "https://www.babaonlinecenter.com",
  "https://agent-6b146ad723c363885bbe4d--baba-online-centre.netlify.app",
  "http://localhost:5173",
  "http://localhost:3000",
  ...envOrigins
];

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;

  try {
    const { hostname, protocol } = new URL(origin);
    if (protocol === "https:" && hostname.endsWith(".netlify.app")) {
      return true;
    }
  } catch (_) {
    return false;
  }

  return false;
}

app.use(
  cors({
    origin: function (origin, callback) {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Home API
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Baba Online Centre API is running!"
  });
});

// MySQL Connection Test
app.get("/api/test-db", async (req, res) => {
  try {
    const [result] = await db.query("SELECT 1 AS connected");

    res.json({
      success: true,
      message: "MySQL Database Connected Successfully!",
      database: process.env.DB_NAME,
      result
    });
  } catch (error) {
    console.error("Database Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Database Connection Failed"
    });
  }
});

// API Routes
app.use("/api/orders", orderRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/inquiries", inquiryRoutes);
app.use("/api/services", serviceRoutes);

// Global Error Handler
app.use((error, req, res, next) => {
  console.error("Server Error:", error.message);

  if (error.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({
      success: false,
      message: "Each file must be smaller than 10 MB."
    });
  }

  if (error.code === "LIMIT_FILE_COUNT") {
    return res.status(400).json({
      success: false,
      message: "Maximum 10 files are allowed."
    });
  }

  if ((error.message || "").includes("Only PDF")) {
    return res.status(400).json({
      success: false,
      message: error.message
    });
  }

  if ((error.message || "").includes("Not allowed by CORS")) {
    return res.status(403).json({
      success: false,
      message: "Origin not allowed by CORS policy."
    });
  }

  res.status(500).json({
    success: false,
    message: "Something went wrong on the server."
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Baba Online Centre Server running on port ${PORT}`);
});