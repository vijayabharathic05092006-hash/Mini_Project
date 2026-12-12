const jwt = require("jsonwebtoken");
const User = require("../models/User");

const signToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
};

const formatUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  bloodGroup: user.bloodGroup,
  role: user.role,
  city: user.city,
  area: user.area,
  isAvailable: user.isAvailable,
  lastDonationDate: user.lastDonationDate,
});

// POST /api/auth/register
const registerUser = async (req, res) => {
  try {
    const { name, email, password, phone, bloodGroup, role, city, area } = req.body;

    if (!name || !email || !password || !phone || !bloodGroup || !city) {
      return res.status(400).json({ message: "Please fill in all required fields" });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(400).json({ message: "An account with this email already exists" });
    }

    const user = await User.create({
      name,
      email,
      password,
      phone,
      bloodGroup,
      role: role || "both",
      city,
      area: area || "",
    });

    const token = signToken(user._id);
    return res.status(201).json({
      token,
      user: formatUser(user),
    });
  } catch (err) {
    return res.status(500).json({ message: err.message || "Registration failed" });
  }
};

// POST /api/auth/login
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select("+password");
    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const token = signToken(user._id);
    return res.json({
      token,
      user: formatUser(user),
    });
  } catch (err) {
    return res.status(500).json({ message: err.message || "Login failed" });
  }
};

// GET /api/auth/me
const getMe = async (req, res) => {
  return res.json({ user: formatUser(req.user) });
};

module.exports = { registerUser, loginUser, getMe };