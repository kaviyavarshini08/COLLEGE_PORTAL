// backend/db.js
const mysql = require('mysql2');

const db = mysql.createConnection({
    host: "localhost",
    user: "root",            // your MySQL username
    password: "Kaviya@08",            // your MySQL password
    database: "college_portal"
});

db.connect(err => {
    if (err) {
        console.error("❌ DB Connection Failed:", err);
    } else {
        console.log("✅ MySQL Database Connected");
    }
});

module.exports = db;
