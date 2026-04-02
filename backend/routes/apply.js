const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const router = express.Router();


// ---- Registration: POST /api/apply ----
router.post("/", async (req, res) => {
  let applications = req.body;

  // Support both array and single object
  if (!Array.isArray(applications)) {
    applications = [applications];
  }

  const results = [];
  for (const app of applications) {
    const {
      first_name, last_name, email, phone_number, password,
      dob, gender, address, previous_school,
      total_marks, scored_marks, marks_percentage,
      course_preference_1, course_preference_2
    } = app;

    if (!first_name || !last_name || !email || !password) {
      results.push({
        email: email || null,
        success: false,
        message: "Missing required fields"
      });
      continue;
    }

    try {
      const hashedPassword = bcrypt.hashSync(password, 8);
      const query = `
        INSERT INTO admission_applications (
          first_name, last_name, email, phone_number,
          password_hash, dob, gender, address, previous_school,
          total_marks, scored_marks, marks_percentage,
          course_preference_1, course_preference_2, application_status, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', true)
      `;

      await new Promise((resolve, reject) => {
        db.query(
          query,
          [
            first_name, last_name, email, phone_number,
            hashedPassword, dob, gender, address, previous_school,
            total_marks, scored_marks, marks_percentage,
            course_preference_1, course_preference_2
          ],
          (err, result) => {
            if (err) {
              if (err.code === "ER_DUP_ENTRY") {
                results.push({ email, success: false, message: "Email already exists" });
                return resolve();
              }
              results.push({ email, success: false, message: "Database error" });
              console.error("Error inserting application:", err);
              return resolve();
            }
            results.push({ email, success: true, message: "Application submitted successfully, pending approval" });
            resolve();
          }
        );
      });
    } catch (error) {
      results.push({ email, success: false, message: "Server error" });
    }
  }

  // Return array of results for each application
  if (results.length === 1) {
    res.json(results[0]);
  } else {
    res.json({ results });
  }
});



// ---- Status Lookup: GET /api/apply/details?email=xxx ----
router.get('/details', (req, res) => {
  const email = req.query.email;
  if (!email) {
    return res.status(400).json({ success: false, message: "Email is required" });
  }
  db.query(
    "SELECT * FROM admission_applications WHERE email = ? LIMIT 1",
    [email.trim()],
    (err, results) => {
      if (err) {
        console.error("Error fetching application:", err);
        return res.status(500).json({ success: false, message: "Database error" });
      }
      if (results.length === 0) {
        return res.status(404).json({ success: false, message: "Application not found" });
      }
      res.json({ success: true, details: results[0] });
    }
  );
});


module.exports = router;
