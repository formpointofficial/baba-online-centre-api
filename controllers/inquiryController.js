const db = require("../db");

// Public - Submit Inquiry or Suggestion
const createInquiry = async (req, res) => {
  try {
    const { entry_type, customer_name, mobile, subject, message } = req.body;

    const cleanType = entry_type === "suggestion" ? "suggestion" : "inquiry";
    const cleanName = String(customer_name || "").trim();
    const cleanMobile = String(mobile || "").replace(/\D/g, "").slice(0, 10);
    const cleanSubject =
      String(subject || "").trim() ||
      (cleanType === "suggestion"
        ? "Service / Website Suggestion"
        : "General Inquiry");
    const cleanMessage = String(message || "").trim();

    if (!cleanName || cleanMobile.length !== 10 || !cleanMessage) {
      return res.status(400).json({
        success: false,
        message: "Name, valid 10-digit mobile number, and message are required."
      });
    }

    const [result] = await db.query(
      `INSERT INTO inquiries (entry_type, customer_name, mobile, subject, message, status)
       VALUES (?, ?, ?, ?, ?, 'new')`,
      [cleanType, cleanName, cleanMobile, cleanSubject, cleanMessage]
    );

    return res.status(201).json({
      success: true,
      message:
        cleanType === "suggestion"
          ? "Thank you! Your suggestion has been saved."
          : "Thank you! Your inquiry has been received.",
      inquiry: {
        id: result.insertId,
        entry_type: cleanType,
        customer_name: cleanName,
        mobile: cleanMobile,
        subject: cleanSubject,
        status: "new"
      }
    });
  } catch (error) {
    console.error("Create Inquiry Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to submit your message right now."
    });
  }
};

// Admin - Get All Inquiries & Suggestions
const getAllInquiriesAdmin = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id, entry_type, customer_name, mobile, subject, message, status, created_at
       FROM inquiries
       ORDER BY created_at DESC, id DESC`
    );

    return res.status(200).json({
      success: true,
      inquiries: rows
    });
  } catch (error) {
    console.error("Get Inquiries Admin Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to load inquiries."
    });
  }
};

// Admin - Mark Inquiry/Suggestion Reviewed or New
const updateInquiryStatusAdmin = async (req, res) => {
  try {
    const inquiryId = Number(req.params.id);
    const nextStatus = req.body?.status === "reviewed" ? "reviewed" : "new";

    if (!Number.isInteger(inquiryId) || inquiryId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid inquiry ID."
      });
    }

    const [existing] = await db.query(
      `SELECT id FROM inquiries WHERE id = ? LIMIT 1`,
      [inquiryId]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Record not found."
      });
    }

    await db.query(`UPDATE inquiries SET status = ? WHERE id = ?`, [
      nextStatus,
      inquiryId
    ]);

    return res.status(200).json({
      success: true,
      message: "Status updated.",
      status: nextStatus
    });
  } catch (error) {
    console.error("Update Inquiry Status Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to update status."
    });
  }
};

module.exports = {
  createInquiry,
  getAllInquiriesAdmin,
  updateInquiryStatusAdmin
};