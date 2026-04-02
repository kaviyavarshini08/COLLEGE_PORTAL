const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../db");

const router = express.Router();
const JWT_SECRET = "super_secret_key";

// ================= REGISTER =================
router.post("/register", (req, res) => {
  let {
    first_name, last_name, email, phone_number, password,
    dob, gender, address, school,
    total_marks, scored_marks, percentage,
    preferences
  } = req.body;

  const full_name = `${first_name} ${last_name}`;
  const hashedPassword = bcrypt.hashSync(password, 8);

  // Create user in 'users' table with role 'student'
  db.query(
    "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'student')",
    [full_name, email, hashedPassword],
    (err, result) => {
      if (err) {
        if (err.code === "ER_DUP_ENTRY") {
          return res.json({ success: false, message: "Email already exists" });
        }
        return res.json({ success: false, message: "Database error" });
      }

      const user_id = result.insertId;

      // Insert into student_details table
      const fullAddress = `${address.door_no || ""}, ${address.street || ""}, ${address.area || ""}, ${address.city || ""}, ${address.state || ""}, ${address.zip || ""}`;

      db.query(
        `INSERT INTO student_details 
         (user_id, dob, gender, phone_number, address, previous_school, marks_percentage, course_applied) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          user_id,
          dob,
          gender,
          phone_number,
          fullAddress,
          school,
          percentage || null,
          `${preferences[0]} | ${preferences}`
        ],
        (err2) => {
          if (err2) {
            return res.json({ success: false, message: "Error saving student details" });
          }
          res.json({ success: true, message: "Registration submitted for admin approval" });
        }
      );
    }
  );
});

// ================= LOGIN =================
router.post("/login", (req, res) => {
  const { email, password } = req.body;

  db.query("SELECT * FROM users WHERE email = ?", [email], (err, results) => {
    if (err) return res.status(500).json({ message: "Database error" });
    if (results.length === 0) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    const user = results[0];
    const isPasswordValid = bcrypt.compareSync(password, user.password_hash);

    if (!isPasswordValid) {
      return res.status(400).json({ message: "Invalid email or password" });
    }
    if (!user.password_changed && user.role === 'student') {
      // Password change required on first login
      return res.status(200).json({
        success: true,
        message: "Password change required",
        requirePasswordChange: true,
        user: { id: user.user_id, role: user.role }
      });
    }

    const token = jwt.sign(
      {
        user_id: user.user_id,
        role: user.role,
        full_name: user.full_name  // Add this line
      },
      JWT_SECRET,
      { expiresIn: "2h" }
    );

    res.json({
      success: true,
      message: "Login successful",
      token,
      user: { role: user.role, id: user.user_id, full_name: user.full_name }
    });

  });
});

// ================= APPLICATION STATUS CHECK =================
router.post("/application-status", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, message: "Email and password are required" });
  }

  // Look in 'users' table for approved user details
  db.query(
    `SELECT u.user_id, u.full_name, u.email, u.password_hash, u.role,
       s.dob, s.gender, s.phone_number, s.address, s.previous_school, s.marks_percentage, s.course_applied
     FROM users u 
     LEFT JOIN student_details s ON u.user_id = s.user_id 
     WHERE u.email = ?`,
    [email],
    (err, userResults) => {
      if (err) {
        console.error("DB error (users):", err);
        return res.status(500).json({ success: false, message: "Database error" });
      }

      if (userResults.length === 0) {
        // If no user found, look in admission_applications for applicant
        db.query("SELECT * FROM admission_applications WHERE email = ?", [email], (err2, appResults) => {
          if (err2) {
            console.error("DB error (admission_applications):", err2);
            return res.status(500).json({ success: false, message: "Database error" });
          }

          if (appResults.length === 0) {
            return res.json({ success: false, message: "Application not found" });
          }

          const applicant = appResults[0];
          // Verify password stored in admission_applications
          if (!bcrypt.compareSync(password, applicant.password_hash)) {
            return res.json({ success: false, message: "Invalid password" });
          }

          // Return data for rejected, pending or waiting applicants
          return res.json({
            success: true,
            details: {
              first_name: applicant.first_name,
              last_name: applicant.last_name,
              email: applicant.email,
              dob: applicant.dob,
              gender: applicant.gender,
              phone_number: applicant.phone_number,
              address: applicant.address,
              previous_school: applicant.previous_school,
              marks_percentage: applicant.marks_percentage,
              course_preference_1: applicant.course_preference_1,
              course_preference_2: applicant.course_preference_2,
              application_status: applicant.application_status,
              admin_comment: applicant.admin_comment,
            },
            applicationMessage: `Your application status is ${applicant.application_status}.`,
            showLoginButton: false
          });
        });
      } else {
        // Approved user found
        const user = userResults[0];

        if (!bcrypt.compareSync(password, user.password_hash)) {
          return res.json({ success: false, message: "Invalid password" });
        }

        return res.json({
          success: true,
          details: {
            full_name: user.full_name,
            email: user.email,
            dob: user.dob,
            gender: user.gender,
            phone_number: user.phone_number,
            address: user.address,
            previous_school: user.previous_school,
            marks_percentage: user.marks_percentage,
            course_applied: user.course_applied,
            application_status: "Approved"
          },
          applicationMessage: "Your application is approved. You can now log in.",
          showLoginButton: true
        });
      }
    }
  );
});
// ... existing imports and routes above ...

// ================= CHANGE PASSWORD =================
router.post("/change-password", (req, res) => {
  const { user_id, new_password } = req.body;

  if (!user_id || !new_password) {
    return res.status(400).json({ success: false, message: "User ID and new password required" });
  }

  const hashedPassword = bcrypt.hashSync(new_password, 8);

  db.query(
    "UPDATE users SET password_hash = ?, password_changed = TRUE WHERE user_id = ?",
    [hashedPassword, user_id],
    (err, result) => {
      if (err) {
        console.error("DB error:", err);
        return res.status(500).json({ success: false, message: "Database error" });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "User not found" });
      }

      res.json({ success: true, message: "Password updated successfully" });
    }
  );
});



module.exports = router;
