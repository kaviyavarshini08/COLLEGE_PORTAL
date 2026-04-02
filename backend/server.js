const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const path = require("path");

const applyRoute = require("./routes/apply");
const authRoutes = require("./routes/auth");
const adminRoutes = require("./routes/admin");
const studentRoutes = require("./routes/student");

const app = express();
app.use(express.static(path.join(__dirname, 'frontend')));

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Serve static frontend assets (CSS, JS, images, etc.)
app.use(express.static(path.join(__dirname, "../frontend")));

// Serve HTML pages for nice URLs
app.get("/login", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/login.html"));
});
app.get("/register", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/register.html"));
});
app.get("/student", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/student-status.html")); // updated to your student-status.html file
});
app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/admin.html"));
});
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));



// API routes - note the auth routes are mounted at /api/auth for clarity
app.use("/api/apply", applyRoute);         // Application submission routes
app.use("/api/auth", authRoutes);           // Authentication and status check routes
app.use("/api/admin", adminRoutes);         // Admin APIs
app.use("/api/student", studentRoutes);     // Student APIs

const PORT = 5000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
