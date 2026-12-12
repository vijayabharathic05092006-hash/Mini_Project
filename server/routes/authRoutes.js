import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const router = express.Router();

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET || 'dev_secret_key', {
    expiresIn: '7d',
  });

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, role, bloodGroup, city, phone, isAvailable } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const assignedRole = role === 'patient' ? 'patient' : 'donor';
    const hashedPassword = await bcrypt.hash(password, 10);

    const created = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: assignedRole,
      bloodGroup: assignedRole === 'donor' ? bloodGroup || 'A+' : null,
      city: (city || '').trim(),
      phone: (phone || '').trim(),
      isAvailable: assignedRole === 'donor' ? (isAvailable !== undefined ? Boolean(isAvailable) : true) : false,
    });

    const userObj = created.toObject();
    delete userObj.password;

    return res.status(201).json({
      token: signToken(created._id),
      user: userObj,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password, role } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (role && user.role && user.role !== role) {
      return res.status(403).json({
        message: `This account belongs to the ${user.role} portal. Please switch portals.`,
      });
    }

    const userObj = user.toObject();
    delete userObj.password;

    return res.status(200).json({
      token: signToken(user._id),
      user: userObj,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

export default router;