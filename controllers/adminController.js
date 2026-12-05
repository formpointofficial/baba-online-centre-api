
const db = require("../db");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

// Create First Admin Account
const registerAdmin = async (req, res) => {
  try {
    const { fullName, email, password } = req.body;

    const setupKey = req.headers["x-admin-setup-key"];

    // Verify setup key
    if (!setupKey || setupKey !== process.env.ADMIN_SETUP_KEY) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized admin registration."
      });
    }

    // Validate input
    if (!fullName || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters long."
      });
    }

    // Allow only the first admin to register
    const [admins] = await db.query(
      "SELECT id FROM admins LIMIT 1"
    );

    if (admins.length > 0) {
      return res.status(403).json({
        success: false,
        message: "Admin account already exists."
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await db.query(
      "INSERT INTO admins (full_name, email, password) VALUES (?, ?, ?)",
      [fullName.trim(), email.trim().toLowerCase(), hashedPassword]
    );

    return res.status(201).json({
      success: true,
      message: "Admin account created successfully."
    });

  } catch (error) {
    console.error("Admin Registration Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to create admin account."
    });
  }
};


// Admin Login
const loginAdmin = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required."
      });
    }

    // Find Admin
    const [admins] = await db.query(
      "SELECT id, full_name, email, password FROM admins WHERE email = ? LIMIT 1",
      [email.trim().toLowerCase()]
    );

    if (admins.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password."
      });
    }

    const admin = admins[0];

    // Verify Password
    const isPasswordValid = await bcrypt.compare(
      password,
      admin.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password."
      });
    }

    // Generate JWT Token
    const token = jwt.sign(
      {
        id: admin.id,
        email: admin.email,
        role: "admin"
      },
      process.env.JWT_SECRET,
      {
        expiresIn: process.env.JWT_EXPIRES_IN || "1d"
      }
    );

    return res.status(200).json({
      success: true,
      message: "Admin login successful.",
      token,
      admin: {
        id: admin.id,
        fullName: admin.full_name,
        email: admin.email
      }
    });

  } catch (error) {
    console.error("Admin Login Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to login. Please try again."
    });
  }
};


// Admin Dashboard Statistics
const getDashboardStats = async (req, res) => {
  try {
    const [
      [orderCount],
      [customerCount],
      [pendingCount],
      [revenue],
      [recentOrders]
    ] = await Promise.all([
      db.query(
        "SELECT COUNT(*) AS totalOrders FROM orders"
      ),

      db.query(
        "SELECT COUNT(*) AS totalCustomers FROM customers"
      ),

      db.query(
        "SELECT COUNT(*) AS pendingOrders FROM orders WHERE status = 'pending'"
      ),

      db.query(
        "SELECT COALESCE(SUM(total_amount), 0) AS totalRevenue FROM orders"
      ),

      db.query(
        `SELECT
          o.order_number,
          o.status,
          o.total_amount,
          o.created_at,
          c.full_name AS customer_name,
          c.mobile
        FROM orders o
        JOIN customers c ON o.customer_id = c.id
        ORDER BY o.created_at DESC
        LIMIT 5`
      )
    ]);

    return res.status(200).json({
      success: true,
      stats: {
        totalOrders: orderCount[0].totalOrders,
        totalCustomers: customerCount[0].totalCustomers,
        pendingOrders: pendingCount[0].pendingOrders,
        totalRevenue: Number(revenue[0].totalRevenue)
      },
      recentOrders
    });

  } catch (error) {
    console.error("Dashboard Stats Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch dashboard data."
    });
  }
};

// Admin - Get All Customers with Order & Billing Summary
const getAllCustomers = async (req, res) => {
  try {
    const [customers] = await db.query(
      `SELECT
        c.id,
        c.full_name,
        c.mobile,
        c.email,
        c.created_at,
        COUNT(o.id) AS total_orders,
        SUM(CASE WHEN o.status = 'pending' THEN 1 ELSE 0 END) AS pending_orders,
        COALESCE(SUM(o.total_amount), 0) AS total_spent,
        COALESCE(SUM(o.remaining_amount), 0) AS total_due,
        MAX(o.created_at) AS last_order_at
      FROM customers c
      LEFT JOIN orders o ON o.customer_id = c.id
      GROUP BY c.id, c.full_name, c.mobile, c.email, c.created_at
      ORDER BY COALESCE(MAX(o.created_at), c.created_at) DESC`
    );

    return res.status(200).json({
      success: true,
      totalCustomers: customers.length,
      customers
    });
  } catch (error) {
    console.error("Get All Customers Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch customers."
    });
  }
};

const createSlug = (text = "") =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");

// Admin - Get All Services
const getAllServicesAdmin = async (req, res) => {
  try {
    const [services] = await db.query(
      `SELECT
        s.id,
        s.name,
        s.slug,
        s.description,
        s.is_active,
        s.created_at,
        COUNT(oi.id) AS total_orders
      FROM services s
      LEFT JOIN order_items oi ON oi.service_id = s.id
      GROUP BY s.id, s.name, s.slug, s.description, s.is_active, s.created_at
      ORDER BY s.id ASC`
    );

    return res.status(200).json({
      success: true,
      totalServices: services.length,
      services
    });
  } catch (error) {
    console.error("Get All Services Admin Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch services."
    });
  }
};

// Admin - Create New Service
const createServiceAdmin = async (req, res) => {
  try {
    const { name, slug, description, is_active } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        message: "Service name is required."
      });
    }

    const cleanName = String(name).trim();
    const generatedSlug = createSlug(slug && String(slug).trim() ? slug : cleanName);

    if (!generatedSlug) {
      return res.status(400).json({
        success: false,
        message: "Valid service slug could not be generated."
      });
    }

    const [existingSlug] = await db.query(
      `SELECT id FROM services WHERE slug = ? LIMIT 1`,
      [generatedSlug]
    );

    if (existingSlug.length > 0) {
      return res.status(409).json({
        success: false,
        message: "A service with this slug already exists."
      });
    }

    const activeFlag =
      is_active === undefined ? 1 : is_active === true || is_active === 1 || is_active === "1" ? 1 : 0;

    const [result] = await db.query(
      `INSERT INTO services (name, slug, description, is_active)
       VALUES (?, ?, ?, ?)`,
      [cleanName, generatedSlug, description?.trim() || null, activeFlag]
    );

    const [createdRows] = await db.query(
      `SELECT * FROM services WHERE id = ? LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Service created successfully!",
      service: createdRows[0]
    });
  } catch (error) {
    console.error("Create Service Admin Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to create service."
    });
  }
};

// Admin - Update Existing Service
const updateServiceAdmin = async (req, res) => {
  try {
    const serviceId = Number(req.params.id);
    const { name, slug, description, is_active } = req.body;

    if (!Number.isInteger(serviceId) || serviceId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID."
      });
    }

    const [existingRows] = await db.query(
      `SELECT * FROM services WHERE id = ? LIMIT 1`,
      [serviceId]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Service not found."
      });
    }

    const current = existingRows[0];
    const nextName =
      name !== undefined ? String(name).trim() : current.name;

    if (!nextName) {
      return res.status(400).json({
        success: false,
        message: "Service name cannot be empty."
      });
    }

    const rawSlug =
      slug !== undefined && String(slug).trim()
        ? slug
        : name !== undefined
          ? name
          : current.slug;

    const nextSlug = createSlug(rawSlug);

    if (!nextSlug) {
      return res.status(400).json({
        success: false,
        message: "Valid service slug is required."
      });
    }

    const [duplicateSlug] = await db.query(
      `SELECT id FROM services WHERE slug = ? AND id <> ? LIMIT 1`,
      [nextSlug, serviceId]
    );

    if (duplicateSlug.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Another service already uses this slug."
      });
    }

    const nextActive =
      is_active !== undefined
        ? is_active === true || is_active === 1 || is_active === "1"
          ? 1
          : 0
        : current.is_active;

    const nextDescription =
      description !== undefined ? description?.trim() || null : current.description;

    await db.query(
      `UPDATE services
       SET name = ?, slug = ?, description = ?, is_active = ?
       WHERE id = ?`,
      [nextName, nextSlug, nextDescription, nextActive, serviceId]
    );

    const [updatedRows] = await db.query(
      `SELECT * FROM services WHERE id = ? LIMIT 1`,
      [serviceId]
    );

    return res.status(200).json({
      success: true,
      message: "Service updated successfully!",
      service: updatedRows[0]
    });
  } catch (error) {
    console.error("Update Service Admin Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update service."
    });
  }
};

// Public - Get Active Rate Card Items
const getPublicRateCard = async (req, res) => {
  try {
    const [items] = await db.query(
      `SELECT id, category, item_name, price_display, description, sort_order
       FROM rate_cards
       WHERE is_active = 1
       ORDER BY FIELD(
         category,
         'Printing',
         'Digital & Special Paper',
         'Photocopy & Scanning',
         'Binding',
         'Lamination & Finishing',
         'Flex, Banner & Vinyl',
         'UV & Board Print / Misc.',
         'Design & Online Work',
         'UV'
       ), sort_order ASC, id ASC`
    );

    return res.status(200).json({
      success: true,
      items
    });
  } catch (error) {
    console.error("Get Public Rate Card Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to load rate card."
    });
  }
};

// Admin - Get All Rate Card Items
const getAllRateCardsAdmin = async (req, res) => {
  try {
    const [items] = await db.query(
      `SELECT *
       FROM rate_cards
       ORDER BY category ASC, sort_order ASC, id ASC`
    );

    return res.status(200).json({
      success: true,
      totalItems: items.length,
      items
    });
  } catch (error) {
    console.error("Get All Rate Cards Admin Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to fetch rate cards."
    });
  }
};

// Admin - Create Rate Card Item
const createRateCardAdmin = async (req, res) => {
  try {
    const { category, item_name, price_display, description, sort_order, is_active } = req.body;

    if (!category?.trim() || !item_name?.trim() || !price_display?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Category, item name, and price are required."
      });
    }

    const activeFlag =
      is_active === undefined ? 1 : is_active === true || is_active === 1 || is_active === "1" ? 1 : 0;

    const [result] = await db.query(
      `INSERT INTO rate_cards (category, item_name, price_display, description, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        category.trim(),
        item_name.trim(),
        price_display.trim(),
        description?.trim() || null,
        Number(sort_order) || 0,
        activeFlag
      ]
    );

    const [created] = await db.query(
      `SELECT * FROM rate_cards WHERE id = ? LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      success: true,
      message: "Rate card item added successfully!",
      item: created[0]
    });
  } catch (error) {
    console.error("Create Rate Card Admin Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to add rate card item."
    });
  }
};

// Admin - Update Rate Card Item
const updateRateCardAdmin = async (req, res) => {
  try {
    const itemId = Number(req.params.id);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid item ID."
      });
    }

    const [existingRows] = await db.query(
      `SELECT * FROM rate_cards WHERE id = ? LIMIT 1`,
      [itemId]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Rate card item not found."
      });
    }

    const current = existingRows[0];
    const { category, item_name, price_display, description, sort_order, is_active } = req.body;

    const nextCategory = category !== undefined ? String(category).trim() : current.category;
    const nextName = item_name !== undefined ? String(item_name).trim() : current.item_name;
    const nextPrice = price_display !== undefined ? String(price_display).trim() : current.price_display;

    if (!nextCategory || !nextName || !nextPrice) {
      return res.status(400).json({
        success: false,
        message: "Category, item name, and price cannot be empty."
      });
    }

    const nextDescription =
      description !== undefined ? description?.trim() || null : current.description;

    const nextSort =
      sort_order !== undefined ? Number(sort_order) || 0 : current.sort_order;

    const nextActive =
      is_active !== undefined
        ? is_active === true || is_active === 1 || is_active === "1"
          ? 1
          : 0
        : current.is_active;

    await db.query(
      `UPDATE rate_cards
       SET category = ?, item_name = ?, price_display = ?, description = ?, sort_order = ?, is_active = ?
       WHERE id = ?`,
      [nextCategory, nextName, nextPrice, nextDescription, nextSort, nextActive, itemId]
    );

    const [updated] = await db.query(
      `SELECT * FROM rate_cards WHERE id = ? LIMIT 1`,
      [itemId]
    );

    return res.status(200).json({
      success: true,
      message: "Rate card item updated!",
      item: updated[0]
    });
  } catch (error) {
    console.error("Update Rate Card Admin Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to update rate card item."
    });
  }
};

// Admin - Delete Rate Card Item
const deleteRateCardAdmin = async (req, res) => {
  try {
    const itemId = Number(req.params.id);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid item ID."
      });
    }

    const [result] = await db.query(
      `DELETE FROM rate_cards WHERE id = ?`,
      [itemId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Rate card item not found."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Rate card item deleted."
    });
  } catch (error) {
    console.error("Delete Rate Card Admin Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to delete rate card item."
    });
  }
};

// Admin - Get Shop Settings & Current Admin Profile
const getAdminSettings = async (req, res) => {
  try {
    const [settingsRows] = await db.query(
      `SELECT * FROM shop_settings ORDER BY id ASC LIMIT 1`
    );

    const adminId = req.admin?.id;
    let profile = null;

    if (adminId) {
      const [adminRows] = await db.query(
        `SELECT id, full_name, email, created_at FROM admins WHERE id = ? LIMIT 1`,
        [adminId]
      );
      profile = adminRows[0] || null;
    }

    return res.status(200).json({
      success: true,
      settings: settingsRows[0] || {
        shop_name: "Baba Online Centre",
        phone: "",
        email: "",
        address: "",
        opening_hours: "Mon - Sat: 9:00 AM - 8:00 PM",
        advance_percentage: 25,
        max_file_size_mb: 10,
        accept_orders: 1,
        rate_card_note: ""
      },
      profile
    });
  } catch (error) {
    console.error("Get Admin Settings Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to load settings."
    });
  }
};

// Admin - Update Shop Settings
const updateShopSettings = async (req, res) => {
  try {
    const {
      shop_name,
      phone,
      email,
      address,
      opening_hours,
      advance_percentage,
      max_file_size_mb,
      accept_orders,
      rate_card_note
    } = req.body;

    if (!shop_name || !String(shop_name).trim()) {
      return res.status(400).json({
        success: false,
        message: "Shop name is required."
      });
    }

    const advPct = Number(advance_percentage ?? 25);
    const maxMb = Number(max_file_size_mb ?? 10);

    if (Number.isNaN(advPct) || advPct < 0 || advPct > 100) {
      return res.status(400).json({
        success: false,
        message: "Advance percentage must be between 0 and 100."
      });
    }

    if (!Number.isInteger(maxMb) || maxMb < 1 || maxMb > 100) {
      return res.status(400).json({
        success: false,
        message: "Max file size must be between 1 MB and 100 MB."
      });
    }

    const acceptFlag =
      accept_orders === undefined
        ? 1
        : accept_orders === true || accept_orders === 1 || accept_orders === "1"
          ? 1
          : 0;

    const [existing] = await db.query(
      `SELECT id FROM shop_settings ORDER BY id ASC LIMIT 1`
    );

    if (existing.length === 0) {
      await db.query(
        `INSERT INTO shop_settings
          (shop_name, phone, email, address, opening_hours, advance_percentage, max_file_size_mb, accept_orders, rate_card_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(shop_name).trim(),
          phone?.trim() || null,
          email?.trim() || null,
          address?.trim() || null,
          opening_hours?.trim() || "Mon - Sat: 9:00 AM - 8:00 PM",
          advPct,
          maxMb,
          acceptFlag,
          rate_card_note?.trim() || null
        ]
      );
    } else {
      await db.query(
        `UPDATE shop_settings
         SET
           shop_name = ?,
           phone = ?,
           email = ?,
           address = ?,
           opening_hours = ?,
           advance_percentage = ?,
           max_file_size_mb = ?,
           accept_orders = ?,
           rate_card_note = ?
         WHERE id = ?`,
        [
          String(shop_name).trim(),
          phone?.trim() || null,
          email?.trim() || null,
          address?.trim() || null,
          opening_hours?.trim() || "Mon - Sat: 9:00 AM - 8:00 PM",
          advPct,
          maxMb,
          acceptFlag,
          rate_card_note?.trim() || null,
          existing[0].id
        ]
      );
    }

    const [updatedRows] = await db.query(
      `SELECT * FROM shop_settings ORDER BY id ASC LIMIT 1`
    );

    return res.status(200).json({
      success: true,
      message: "Shop settings saved successfully!",
      settings: updatedRows[0]
    });
  } catch (error) {
    console.error("Update Shop Settings Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to save shop settings."
    });
  }
};

// Admin - Update Admin Profile & Optional Password
const updateAdminProfile = async (req, res) => {
  try {
    const adminId = req.admin?.id;
    const { full_name, email, current_password, new_password } = req.body;

    if (!adminId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized."
      });
    }

    if (!full_name?.trim() || !email?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Full name and email are required."
      });
    }

    const [adminRows] = await db.query(
      `SELECT id, full_name, email, password FROM admins WHERE id = ? LIMIT 1`,
      [adminId]
    );

    if (adminRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Admin account not found."
      });
    }

    const currentAdmin = adminRows[0];
    const cleanName = full_name.trim();
    const cleanEmail = email.trim().toLowerCase();

    const [duplicateEmail] = await db.query(
      `SELECT id FROM admins WHERE email = ? AND id <> ? LIMIT 1`,
      [cleanEmail, adminId]
    );

    if (duplicateEmail.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This email is already in use."
      });
    }

    let nextPasswordHash = currentAdmin.password;

    if (new_password && String(new_password).trim().length > 0) {
      if (String(new_password).length < 6) {
        return res.status(400).json({
          success: false,
          message: "New password must be at least 6 characters."
        });
      }

      if (!current_password) {
        return res.status(400).json({
          success: false,
          message: "Please enter your current password to set a new password."
        });
      }

      const isMatch = await bcrypt.compare(
        String(current_password),
        currentAdmin.password
      );

      if (!isMatch) {
        return res.status(400).json({
          success: false,
          message: "Current password is incorrect."
        });
      }

      nextPasswordHash = await bcrypt.hash(String(new_password), 10);
    }

    await db.query(
      `UPDATE admins
       SET full_name = ?, email = ?, password = ?
       WHERE id = ?`,
      [cleanName, cleanEmail, nextPasswordHash, adminId]
    );

    return res.status(200).json({
      success: true,
      message: "Admin profile updated successfully!",
      profile: {
        id: adminId,
        full_name: cleanName,
        email: cleanEmail
      }
    });
  } catch (error) {
    console.error("Update Admin Profile Error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to update admin profile."
    });
  }
};

module.exports = {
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


};
