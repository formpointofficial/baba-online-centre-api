const db = require("../db");
const fs = require("fs");
const path = require("path");

const ALLOWED_STATUSES = [
  "pending",
  "confirmed",
  "printing",
  "ready",
  "completed",
  "cancelled"
];

const placeOrder = async (req, res) => {
  let connection;

  const cleanupUploadedFiles = () => {
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        try {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
          }
        } catch (fileError) {
          console.error("File Cleanup Error:", fileError.message);
        }
      }
    }
  };

  try {
    const {
      selectedService,
      customerName,
      mobileNumber,
      email,
      upiUtr,
      orderNotes,
      printType,
      printTechnology,
      paperSize,
      printSide,
      copies,
      totalPages,
      totalSheets,
      photoSize,
      bindingType
    } = req.body;

    if (!selectedService || !customerName?.trim() || !mobileNumber) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Please provide all required details."
      });
    }

    if (!/^\d{10}$/.test(mobileNumber.trim())) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit mobile number."
      });
    }

    if (!req.files || req.files.length === 0) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Please upload at least one file."
      });
    }

    const copyCount = Number(copies);
    if (!Number.isInteger(copyCount) || copyCount < 1 || copyCount > 1000) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Invalid number of copies."
      });
    }

    const getSingleValue = (value) => {
      if (Array.isArray(value)) {
        const uniqueValues = [...new Set(value.map(String))];
        if (uniqueValues.length !== 1) return NaN;
        return uniqueValues[0];
      }
      return value;
    };

    const pageCount = Number(getSingleValue(totalPages));
    const sheetCount = Number(getSingleValue(totalSheets));

    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      !Number.isInteger(sheetCount) ||
      sheetCount < 1
    ) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Invalid PDF page or sheet count."
      });
    }

    let ratePerPage = 0;

    if (selectedService === "Document Printing") {
      if (
        !["Black & White", "Colour"].includes(printType) ||
        !["A4", "A3"].includes(paperSize) ||
        !["Single Side", "Both Side"].includes(printSide)
      ) {
        cleanupUploadedFiles();
        return res.status(400).json({
          success: false,
          message: "Invalid printing options."
        });
      }

      if (paperSize === "A4") {
        if (printType === "Black & White") {
          ratePerPage = printSide === "Both Side" ? 0.5 : 1;
        } else {
          ratePerPage = printSide === "Both Side" ? 2 : 3;
        }
      } else {
        ratePerPage = printType === "Black & White" ? 5 : 10;
      }
    }

    const [shopRows] = await db.query(
      `SELECT advance_percentage, accept_orders
       FROM shop_settings
       ORDER BY id ASC
       LIMIT 1`
    );

    const shopCfg = shopRows[0] || {};
    if (shopCfg.accept_orders !== undefined && Number(shopCfg.accept_orders) !== 1) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Online orders are currently paused."
      });
    }

    const rawAdvPct = Number(shopCfg.advance_percentage);
    const advancePercentage =
      Number.isFinite(rawAdvPct) && rawAdvPct >= 0 && rawAdvPct <= 100
        ? rawAdvPct
        : 25;

    const estimatedTotal = Number((pageCount * copyCount * ratePerPage).toFixed(2));
    const advanceAmount = Number(
      ((estimatedTotal * advancePercentage) / 100).toFixed(2)
    );
    const remainingAmount = Number(
      Math.max(0, estimatedTotal - advanceAmount).toFixed(2)
    );

    const cleanUtr = String(upiUtr || "").trim();
    if (advanceAmount > 0 && cleanUtr.length < 6) {
      cleanupUploadedFiles();
      return res.status(400).json({
        success: false,
        message: "Please enter a valid UPI UTR / Transaction ID for the advance payment."
      });
    }

    const advanceStatus = advanceAmount > 0 ? "pending_verification" : "verified";

    connection = await db.getConnection();
    await connection.beginTransaction();

    const cleanMobile = mobileNumber.trim();
    const cleanName = customerName.trim();

    const [existingCustomers] = await connection.query(
      `SELECT id FROM customers
       WHERE mobile = ?
       ORDER BY id ASC
       LIMIT 1`,
      [cleanMobile]
    );

    let customerId;

    if (existingCustomers.length > 0) {
      customerId = existingCustomers[0].id;
      await connection.query(
        `UPDATE customers
         SET full_name = ?, email = ?
         WHERE id = ?`,
        [cleanName, email?.trim() || null, customerId]
      );
    } else {
      const [customerResult] = await connection.query(
        `INSERT INTO customers (full_name, mobile, email)
         VALUES (?, ?, ?)`,
        [cleanName, cleanMobile, email?.trim() || null]
      );
      customerId = customerResult.insertId;
    }

    const [services] = await connection.query(
      `SELECT id FROM services
       WHERE name = ? AND is_active = TRUE
       LIMIT 1`,
      [selectedService]
    );

    if (services.length === 0) {
      throw new Error("Selected service is not available.");
    }

    const serviceId = services[0].id;
    const orderNumber =
      "BOC-" +
      Date.now() +
      "-" +
      Math.floor(1000 + Math.random() * 9000);

    const [orderResult] = await connection.query(
      `INSERT INTO orders
      (
        order_number,
        customer_id,
        status,
        total_amount,
        advance_amount,
        remaining_amount,
        upi_utr,
        advance_status,
        notes
      )
      VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?)`,
      [
        orderNumber,
        customerId,
        estimatedTotal,
        advanceAmount,
        remainingAmount,
        cleanUtr || null,
        advanceStatus,
        orderNotes?.trim() || null
      ]
    );

    const orderId = orderResult.insertId;

    await connection.query(
      `INSERT INTO order_items
      (
        order_id,
        service_id,
        print_type,
        print_technology,
        paper_size,
        print_side,
        photo_size,
        binding_type,
        copies,
        rate_per_page,
        total_pages,
        total_sheets
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        serviceId,
        printType || null,
        printTechnology || null,
        paperSize || null,
        printSide || null,
        photoSize || null,
        bindingType || null,
        copyCount,
        ratePerPage,
        pageCount,
        sheetCount
      ]
    );

    for (const file of req.files) {
      await connection.query(
        `INSERT INTO order_files
        (
          order_id,
          original_name,
          stored_name,
          mime_type,
          file_size,
          storage_path
        )
        VALUES (?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          file.originalname,
          file.filename,
          file.mimetype,
          file.size,
          file.path
        ]
      );
    }

    await connection.commit();

    return res.status(201).json({
      success: true,
      message: "Your order has been placed successfully!",
      order: {
        orderId,
        orderNumber,
        status: "pending",
        totalAmount: estimatedTotal,
        advanceAmount,
        remainingAmount,
        upiUtr: cleanUtr || null,
        advanceStatus
      }
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Rollback Error:", rollbackError.message);
      }
    }

    cleanupUploadedFiles();
    console.error("Place Order Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to place your order. Please try again."
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

const trackOrder = async (req, res) => {
  try {
    const { orderNumber, mobileNumber } = req.body;

    if (!orderNumber || !mobileNumber) {
      return res.status(400).json({
        success: false,
        message: "Order ID and mobile number are required."
      });
    }

    const [orders] = await db.query(
      `SELECT
        o.order_number,
        o.status,
        o.total_amount,
        o.advance_amount,
        o.remaining_amount,
        o.upi_utr,
        o.advance_status,
        o.created_at,
        c.full_name,
        oi.copies,
        oi.print_type,
        oi.print_technology,
        oi.paper_size,
        oi.print_side,
        oi.rate_per_page,
        oi.total_pages,
        oi.total_sheets,
        s.name AS service_name
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      LEFT JOIN order_items oi ON o.id = oi.order_id
      LEFT JOIN services s ON oi.service_id = s.id
      WHERE o.order_number = ?
      AND c.mobile = ?
      LIMIT 1`,
      [orderNumber.trim(), mobileNumber.trim()]
    );

    if (orders.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found. Please check your details."
      });
    }

    return res.status(200).json({
      success: true,
      order: orders[0]
    });
  } catch (error) {
    console.error("Track Order Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to track order. Please try again."
    });
  }
};

// Admin - Get All Orders
const getAllOrders = async (req, res) => {
  try {
    const [orders] = await db.query(
      `SELECT
        o.id,
        o.order_number,
        o.status,
        o.total_amount,
        o.advance_amount,
        o.remaining_amount,
        o.upi_utr,
        o.advance_status,
        o.notes,
        o.created_at,
        c.full_name AS customer_name,
        c.mobile,
        c.email,
        (
          SELECT s.name
          FROM order_items oi
          LEFT JOIN services s ON oi.service_id = s.id
          WHERE oi.order_id = o.id
          ORDER BY oi.id ASC
          LIMIT 1
        ) AS service_name,
        (
          SELECT COALESCE(SUM(oi.copies), 0)
          FROM order_items oi
          WHERE oi.order_id = o.id
        ) AS total_copies,
        (
          SELECT COALESCE(SUM(oi.total_pages), 0)
          FROM order_items oi
          WHERE oi.order_id = o.id
        ) AS total_pages,
        (
          SELECT COUNT(*)
          FROM order_files ofiles
          WHERE ofiles.order_id = o.id
        ) AS total_files
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      ORDER BY o.created_at DESC`
    );

    return res.status(200).json({
      success: true,
      totalOrders: orders.length,
      orders
    });
  } catch (error) {
    console.error("Get All Orders Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch orders."
    });
  }
};

// Admin - Get Single Order Details (Order + Customer + Items + Files)
const getOrderById = async (req, res) => {
  try {
    const orderId = Number(req.params.id);

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID."
      });
    }

    const [orders] = await db.query(
      `SELECT
        o.id,
        o.order_number,
        o.customer_id,
        o.status,
        o.total_amount,
        o.advance_amount,
        o.remaining_amount,
        o.upi_utr,
        o.advance_status,
        o.notes,
        o.created_at,
        o.updated_at,
        c.full_name AS customer_name,
        c.mobile,
        c.email
      FROM orders o
      LEFT JOIN customers c ON o.customer_id = c.id
      WHERE o.id = ?
      LIMIT 1`,
      [orderId]
    );

    if (orders.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found."
      });
    }

    const [items] = await db.query(
      `SELECT
        oi.*,
        s.name AS service_name
      FROM order_items oi
      LEFT JOIN services s ON oi.service_id = s.id
      WHERE oi.order_id = ?
      ORDER BY oi.id ASC`,
      [orderId]
    );

    const [files] = await db.query(
      `SELECT
        id,
        order_id,
        original_name,
        stored_name,
        mime_type,
        file_size,
        created_at
      FROM order_files
      WHERE order_id = ?
      ORDER BY id ASC`,
      [orderId]
    );

    return res.status(200).json({
      success: true,
      order: orders[0],
      items,
      files
    });
  } catch (error) {
    console.error("Get Order By ID Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch order details."
    });
  }
};

// Admin - Update Order Status & Amounts
const updateOrderAdmin = async (req, res) => {
  try {
    const orderId = Number(req.params.id);
    const { status, total_amount, advance_amount, advance_status, notes } =
      req.body;

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID."
      });
    }

    const [existing] = await db.query(
      `SELECT id, status, total_amount, advance_amount, advance_status, notes
       FROM orders
       WHERE id = ?
       LIMIT 1`,
      [orderId]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Order not found."
      });
    }

    const currentOrder = existing[0];
    const nextStatus =
      status !== undefined ? String(status).trim() : currentOrder.status;

    if (!ALLOWED_STATUSES.includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed: ${ALLOWED_STATUSES.join(", ")}`
      });
    }

    const nextTotal =
      total_amount !== undefined && total_amount !== ""
        ? Number(total_amount)
        : Number(currentOrder.total_amount);

    const nextAdvance =
      advance_amount !== undefined && advance_amount !== ""
        ? Number(advance_amount)
        : Number(currentOrder.advance_amount);

    if (
      Number.isNaN(nextTotal) ||
      nextTotal < 0 ||
      Number.isNaN(nextAdvance) ||
      nextAdvance < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Amounts must be valid non-negative numbers."
      });
    }

    const roundedTotal = Number(nextTotal.toFixed(2));
    let roundedAdvance = Number(nextAdvance.toFixed(2));
    let roundedRemaining = Number(
      Math.max(0, roundedTotal - roundedAdvance).toFixed(2)
    );
    let nextAdvanceStatus =
      advance_status &&
      ["unpaid", "pending_verification", "verified"].includes(advance_status)
        ? advance_status
        : currentOrder.advance_status || "pending_verification";

    if (nextStatus === "completed") {
      roundedAdvance = roundedTotal;
      roundedRemaining = 0;
      nextAdvanceStatus = "verified";
    } else if (nextStatus === "cancelled") {
      roundedRemaining = 0;
    }

    const nextNotes =
      notes !== undefined ? notes?.trim() || null : currentOrder.notes;

    await db.query(
      `UPDATE orders
       SET
         status = ?,
         total_amount = ?,
         advance_amount = ?,
         remaining_amount = ?,
         advance_status = ?,
         notes = ?
       WHERE id = ?`,
      [
        nextStatus,
        roundedTotal,
        roundedAdvance,
        roundedRemaining,
        nextAdvanceStatus,
        nextNotes,
        orderId
      ]
    );

    const [updatedRows] = await db.query(
      `SELECT * FROM orders WHERE id = ? LIMIT 1`,
      [orderId]
    );

    return res.status(200).json({
      success: true,
      message: "Order updated successfully.",
      order: updatedRows[0]
    });
  } catch (error) {
    console.error("Update Order Admin Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update order."
    });
  }
};

// Admin - Download / View Uploaded Order File Safely
const downloadOrderFile = async (req, res) => {
  try {
    const fileId = Number(req.params.fileId);

    if (!Number.isInteger(fileId) || fileId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid file ID."
      });
    }

    const [rows] = await db.query(
      `SELECT id, original_name, stored_name, mime_type, storage_path
       FROM order_files
       WHERE id = ?
       LIMIT 1`,
      [fileId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "File record not found."
      });
    }

    const fileRecord = rows[0];
    const uploadsRoot = path.resolve(__dirname, "../uploads");
    const resolvedPath = fileRecord.storage_path
      ? path.resolve(fileRecord.storage_path)
      : path.resolve(uploadsRoot, fileRecord.stored_name || "");

    if (
      !resolvedPath.startsWith(uploadsRoot + path.sep) &&
      resolvedPath !== uploadsRoot
    ) {
      return res.status(403).json({
        success: false,
        message: "Access to file path denied."
      });
    }

    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({
        success: false,
        message: "Uploaded file not found on disk."
      });
    }

    if (fileRecord.mime_type) {
      res.type(fileRecord.mime_type);
    }

    return res.download(resolvedPath, fileRecord.original_name);
  } catch (error) {
    console.error("Download Order File Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to download file."
    });
  }
};

// Public - Get Shop Config for Customer Order Page
const getShopConfig = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT
        shop_name,
        phone,
        email,
        address,
        opening_hours,
        advance_percentage,
        max_file_size_mb,
        accept_orders,
        rate_card_note
       FROM shop_settings
       ORDER BY id ASC
       LIMIT 1`
    );

    const config = rows[0] || {
      shop_name: "Baba Online Centre",
      phone: "",
      email: "",
      address: "",
      opening_hours: "Mon - Sat: 9:00 AM - 8:00 PM",
      advance_percentage: 25,
      max_file_size_mb: 10,
      accept_orders: 1,
      rate_card_note:
        "These are our standard rates. Final price may vary based on design, size, paper quality and quantity."
    };

    return res.status(200).json({
      success: true,
      config
    });
  } catch (error) {
    console.error("Get Shop Config Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to load shop configuration."
    });
  }
};

module.exports = {
  placeOrder,
  trackOrder,
  getAllOrders,
  getOrderById,
  updateOrderAdmin,
  downloadOrderFile,
  getShopConfig
};