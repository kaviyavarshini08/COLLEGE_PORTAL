const express = require("express");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const db = require("../db");
const router = express.Router();

const JWT_SECRET = "super_secret_key"; // Use environment variable in production

// --- Middleware ---
function verifyToken(req, res, next) {
    const authHeader = req.headers["authorization"];
    // A more robust check for the token
    const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

    if (!token) {
        return res.status(401).json({ success: false, message: "No token provided or malformed token" });
    }

    jwt.verify(token, JWT_SECRET, (err, decoded) => {
        if (err) {
            return res.status(401).json({ success: false, message: "Invalid token" });
        }
        req.user = decoded;
        next();
    });
}


// For document uploads
const docStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const { user_id, full_name } = req.user;
        const safeUserName = (full_name || 'user').replace(/\s+/g, '_').toLowerCase();
        const userFolder = path.join('uploads', `${safeUserName}_${user_id}`);
        fs.mkdirSync(userFolder, { recursive: true });
        cb(null, userFolder);
    },
    filename: (req, file, cb) => {
        const { user_id } = req.user;
        // Get the category from the front-end's docType field
        const category = (req.body.docType || 'file').toLowerCase();
        const ext = path.extname(file.originalname);

        // Correct filename format: category_userid.ext
        cb(null, `${category}_${user_id}${ext}`);
    }
});
// ...

// For profile photo uploads
const photoStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const { user_id, full_name } = req.user;
        const safeUserName = (full_name || 'user').replace(/\s+/g, '_').toLowerCase();
        const userFolder = path.join('uploads', `${safeUserName}_${user_id}`);
        fs.mkdirSync(userFolder, { recursive: true });
        cb(null, userFolder);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `profile_photo${ext}`);
    }
});

const uploadDoc = multer({ storage: docStorage, limits: { fileSize: 5 * 1024 * 1024 } });
const uploadPhoto = multer({ storage: photoStorage, limits: { fileSize: 5 * 1024 * 1024 } });


// --- API Routes ---

// GET /api/student/my-details - Get student's profile information
router.get("/my-details", verifyToken, (req, res) => {
    const userId = req.user.user_id;
    const sql = `
        SELECT u.full_name, u.email, s.dob, s.gender, s.phone_number,
               s.address, s.previous_school, s.marks_percentage, s.course_applied, s.photo_url
        FROM users u
        LEFT JOIN student_details s ON u.user_id = s.user_id
        WHERE u.user_id = ?`;

    db.query(sql, [userId], (err, results) => {
        if (err) {
            console.error("Database error in /my-details:", err);
            return res.status(500).json({ success: false, message: "Database error." });
        }
        if (results.length === 0) {
            return res.status(404).json({ success: false, message: "Student details not found." });
        }
        res.json({ success: true, details: results[0] });
    });
});

// PUT /api/student/update-profile - A single, robust route for profile updates
router.put('/update-profile', verifyToken, async (req, res) => {
    const userId = req.user.user_id;
    const { fullname, email, dob, phone_number, address } = req.body;



    db.beginTransaction(async (err) => {
        if (err) {
            console.error('Transaction begin failed:', err);
            return res.status(500).json({ success: false, message: 'Transaction error.' });
        }

        try {
            const updateUsersSql = `
    UPDATE users 
    SET full_name = ?, email = ?
    WHERE user_id = ?`;
            await db.promise().query(updateUsersSql, [fullname, email, userId]);

            const updateDetailsSql = `
                UPDATE student_details 
                SET dob = ?, phone_number = ?, address = ?
                WHERE user_id = ?`;
            await db.promise().query(updateDetailsSql, [dob, phone_number, address, userId]);

            db.commit((err) => {
                if (err) {
                    console.error('Error committing transaction:', err);
                    throw err;
                }
                res.json({ success: true, message: 'Profile updated successfully!' });
            });
        } catch (error) {
            db.rollback(() => {
                console.error("Error during profile update:", error);
                res.status(500).json({ success: false, message: 'Failed to update profile.' });
            });
        }
    });
});

// student.js - Inside your router.post("/upload", ...) route

router.post("/upload", verifyToken, uploadDoc.single("document"), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: "No file uploaded" });
    }

    const userId = req.user.user_id;
    const category = req.body.docType;

    // Step 1: Check for an existing document in this category
    const checkSql = 'SELECT COUNT(*) AS count FROM student_files WHERE user_id = ? AND category = ?';
    db.query(checkSql, [userId, category], (checkErr, checkResults) => {
        if (checkErr) {
            console.error("Database check error:", checkErr);
            return res.status(500).json({ success: false, message: "Database error during validation." });
        }

        if (checkResults[0].count > 0) {
            // Step 2: If a document exists, reject the upload
            // Important: Delete the uploaded file to prevent it from cluttering the server
            fs.unlink(req.file.path, (unlinkErr) => {
                if (unlinkErr) console.error("Error deleting duplicate file:", unlinkErr);
            });
            return res.status(409).json({ success: false, message: `A document for the category '${category}' has already been uploaded.` });
        }

        // Step 3: If no document exists, proceed with the original logic
        const fileRecord = {
            user_id: userId,
            filename: req.file.path.replace(/\\/g, "/"),
            originalname: req.file.originalname,
            category: category,
            upload_date: new Date(),
            size: req.file.size
        };

        db.query('INSERT INTO student_files SET ?', fileRecord, (err) => {
            if (err) {
                console.error("DB insert error:", err);
                return res.status(500).json({ success: false, message: 'DB error saving file' });
            }
            res.json({ success: true, message: "Upload successful" });
        });
    });
});

// GET /api/student/files - Get a list of uploaded documents
router.get('/files', verifyToken, (req, res) => {
    const userId = req.user.user_id;
    const sql = 'SELECT originalname, filename, category, upload_date, size FROM student_files WHERE user_id = ?';
    db.query(sql, [userId], (err, results) => {
        if (err) {
            return res.status(500).json({ success: false, message: 'Database error' });
        }
        res.json({ success: true, files: results });
    });
});

// POST /api/student/upload-photo - Upload a profile photo
router.post("/upload-photo", verifyToken, uploadPhoto.single("profilePhoto"), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, message: "No photo uploaded" });
    }
    const userId = req.user.user_id;
    const photoUrl = `/${req.file.path.replace(/\\/g, "/")}`;
    db.query('UPDATE student_details SET photo_url = ? WHERE user_id = ?', [photoUrl, userId], (err) => {
        if (err) {
            return res.status(500).json({ success: false, message: "Database error." });
        }
        res.json({ success: true, photoUrl });
    });
});

module.exports = router;