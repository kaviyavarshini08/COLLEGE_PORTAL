const express = require("express");
const db = require("../db");
const jwt = require("jsonwebtoken");
const router = express.Router();

const JWT_SECRET = "super_secret_key";

// Middleware to verify admin token and role
function verifyAdmin(req, res, next) {
    const authHeader = req.headers["authorization"];
    if (!authHeader) return res.status(403).json({ message: "No token provided" });

    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Malformed token" });

    jwt.verify(token, JWT_SECRET, (err, decoded) => {
        if (err || decoded.role !== "admin") return res.status(401).json({ message: "Unauthorized" });
        req.user = decoded;
        next();
    });
}

// Get all applications (no filter, frontend handles filtering)
router.get("/applications", verifyAdmin, (req, res) => {
    db.query(
        "SELECT * FROM admission_applications ORDER BY created_at DESC",
        (err, results) => {
            if (err) return res.status(500).json({ message: "Database error" });
            res.json(results);
        }
    );
});

// Get all approved students with their applied course (for initial load)
router.get("/approved-students", verifyAdmin, (req, res) => {
    const sql = `
        SELECT
            u.user_id,
            u.full_name,
            u.email,
            sd.phone_number,
            sd.course_applied,
            sd.dob,
            sd.gender,
            sd.address,
            sd.previous_school,
            sd.marks_percentage
        FROM
            admission_applications a
        LEFT JOIN
            users u ON a.email = u.email
        LEFT JOIN
            student_details sd ON u.user_id = sd.user_id
        WHERE
            a.application_status = 'Approved'
        ORDER BY
            u.full_name;
    `;

    db.query(sql, (err, results) => {
        if (err) {
            console.error("Database error fetching approved students:", err);
            return res.status(500).json({ message: "Database error fetching approved students" });
        }
        const validStudents = results.filter(student => student.user_id);
        res.json(validStudents);
    });
});

// NEW ROUTE: Get all approved students filtered by course
router.get("/approved-students-by-course", verifyAdmin, (req, res) => {
    const course = req.query.course;
    if (!course) {
        return res.status(400).json({ message: "Course parameter is required" });
    }

    const sql = `
        SELECT
            u.user_id,
            u.full_name,
            u.email,
            sd.phone_number,
            sd.course_applied,
            sd.dob,
            sd.gender,
            sd.address,
            sd.previous_school,
            sd.marks_percentage
        FROM
            admission_applications a
        LEFT JOIN
            users u ON a.email = u.email
        LEFT JOIN
            student_details sd ON u.user_id = sd.user_id
        WHERE
            a.application_status = 'Approved' AND TRIM(LOWER(sd.course_applied)) = TRIM(LOWER(?))
        ORDER BY
            u.full_name;
    `;

    db.query(sql, [course], (err, results) => {
        if (err) {
            console.error("Database error fetching approved students by course:", err);
            return res.status(500).json({ message: "Database error" });
        }
        res.json(results);
    });
});

// Approve, reject, or set waiting status
router.post("/set-status", verifyAdmin, (req, res) => {
    const { application_id, application_status, assigned_course } = req.body;

    if (!application_id || !application_status) {
        return res.status(400).json({ message: "Missing parameters" });
    }

    const allowedStatuses = ["Pending", "Waiting", "Approved", "Rejected"];
    if (!allowedStatuses.includes(application_status)) {
        return res.status(400).json({ message: "Invalid status" });
    }

    const isActive = (application_status === "Pending" || application_status === "Waiting");

    if (application_status === "Approved" && !assigned_course) {
        return res.status(400).json({ message: "Assigned course required for approval." });
    }

    db.query(
        "SELECT course_preference_1, course_preference_2 FROM admission_applications WHERE application_id = ?",
        [application_id],
        (errSelect, prefResults) => {
            if (errSelect || prefResults.length === 0) {
                return res.status(500).json({ message: "Failed to retrieve course preferences." });
            }

            const { course_preference_1, course_preference_2 } = prefResults[0];
            if (application_status === "Approved") {
                if (assigned_course !== course_preference_1 && assigned_course !== course_preference_2) {
                    return res.status(400).json({ message: "Assigned course must match one of the selected preferences." });
                }
            }
            db.query(
                "UPDATE admission_applications SET application_status = ?, is_active = ?, assigned_course = ? WHERE application_id = ?",
                [application_status, isActive, application_status === "Approved" ? assigned_course : null, application_id],
                (errUpdate) => {
                    if (errUpdate) return res.status(500).json({ message: "Failed to update application status" });
                    if (application_status === "Approved") {
                        db.query(
                            "SELECT * FROM admission_applications WHERE application_id = ?",
                            [application_id],
                            (err2, results) => {
                                if (err2 || results.length === 0) return res.status(500).json({ message: "Failed to retrieve application data" });
                                const app = results[0];
                                db.query(
                                    "SELECT user_id FROM users WHERE email = ?",
                                    [app.email],
                                    (err3, usersFound) => {
                                        if (err3) return res.status(500).json({ message: "Database error checking user" });
                                        if (usersFound.length === 0) {
                                            db.query(
                                                "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'student')",
                                                [`${app.first_name} ${app.last_name}`, app.email, app.password_hash],
                                                (err4, resultUser) => {
                                                    if (err4) return res.status(500).json({ message: "Failed to create student user" });
                                                    const userId = resultUser.insertId;
                                                    db.query(
                                                        `INSERT INTO student_details
                                                         (user_id, dob, gender, phone_number, address, previous_school, marks_percentage, course_applied)
                                                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                                                        [ userId, app.dob || null, app.gender || null, app.phone_number || null, app.address || null, app.previous_school || null, app.marks_percentage || null, app.assigned_course ],
                                                        (err5) => {
                                                            if (err5) return res.status(500).json({ success: false, message: "Failed to insert student details" });
                                                            return res.json({ success: true, message: "Application approved and student created." });
                                                        }
                                                    );
                                                }
                                            );
                                        } else {
                                            const userId = usersFound[0].user_id;
                                            db.query(
                                                `INSERT INTO student_details
                                                 (user_id, dob, gender, phone_number, address, previous_school, marks_percentage, course_applied)
                                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                                                [ userId, app.dob || null, app.gender || null, app.phone_number || null, app.address || null, app.previous_school || null, app.marks_percentage || null, app.assigned_course ],
                                                (err6) => {
                                                    if (err6) return res.status(500).json({ success: false, message: "Failed to insert student details for existing user" });
                                                    return res.json({ success: true, message: "Application approved; student details added for existing user." });
                                                }
                                            );
                                        }
                                    }
                                );
                            }
                        );
                    } else {
                        return res.json({ success: true, message: `Application marked as ${application_status}.` });
                    }
                }
            );
        }
    );
});

// Update student details endpoint
router.put("/update-student/:userId", verifyAdmin, (req, res) => {
    const userId = req.params.userId;
    const { full_name, email, phone_number, applied_course } = req.body;

    if (!full_name || !email || !applied_course) {
        return res.status(400).json({ message: "Missing required fields" });
    }

    db.beginTransaction(err => {
        if (err) {
            console.error("Transaction error:", err);
            return res.status(500).json({ message: "Transaction error" });
        }
        db.query(
            "UPDATE users SET full_name = ?, email = ? WHERE user_id = ?",
            [full_name, email, userId],
            (errUser) => {
                if (errUser) {
                    console.error("Failed updating users:", errUser);
                    return db.rollback(() => res.status(500).json({ message: "Failed updating users" }));
                }
                const upsertSql = `
                    INSERT INTO student_details (user_id, phone_number, course_applied)
                    VALUES (?, ?, ?)
                    ON DUPLICATE KEY UPDATE phone_number = VALUES(phone_number), course_applied = VALUES(course_applied)
                `;
                db.query(
                    upsertSql,
                    [userId, phone_number || null, applied_course],
                    (errDetails) => {
                        if (errDetails) {
                            console.error("Failed updating student details:", errDetails);
                            return db.rollback(() => res.status(500).json({ message: "Failed updating student details" }));
                        }
                        db.commit(errCommit => {
                            if (errCommit) {
                                console.error("Failed to commit transaction:", errCommit);
                                return db.rollback(() => res.status(500).json({ message: "Failed to commit transaction" }));
                            }
                            return res.json({ message: "Student updated successfully" });
                        });
                    }
                );
            }
        );
    });
});

router.get("/student/:userId", verifyAdmin, (req, res) => {
    const userId = req.params.userId;
    const sql = `
        SELECT u.full_name, u.email, sd.phone_number, sd.course_applied, sd.dob, sd.gender,
               sd.address, sd.previous_school, sd.marks_percentage
        FROM users u LEFT JOIN student_details sd ON u.user_id = sd.user_id
        WHERE u.user_id = ?
    `;
    db.query(sql, [userId], (err, results) => {
        if (err) {
            console.error("Error fetching student details:", err);
            return res.status(500).json({ message: "Database error fetching student" });
        }
        if (results.length === 0) return res.status(404).json({ message: "Student not found" });
        res.json(results[0]);
    });
});

// Get student documents endpoint
router.get("/student/:userId/documents", verifyAdmin, (req, res) => {
    const userId = req.params.userId;
    const sql = `
        SELECT 
            id AS id,
            category AS document_type,
            originalname AS file_name,
            filename AS file_url, 
            upload_date AS uploaded_date
        FROM student_files 
        WHERE user_id = ?
        ORDER BY upload_date DESC
    `;
    db.query(sql, [userId], (err, results) => {
        if (err) {
            console.error("Error fetching student documents:", err);
            return res.status(500).json({ message: "Database error fetching documents" });
        }
        res.json(results);
    });
});

module.exports = router;