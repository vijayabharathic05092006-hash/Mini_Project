import express from 'express';
import User from '../models/User.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// GET /api/donors?bloodGroup=A+&city=Chennai&availableOnly=true
router.get('/', async (req, res) => {
  try {
    const { bloodGroup, city, availableOnly } = req.query;
    const filter = { role: 'donor' };

    if (bloodGroup) {
      filter.bloodGroup = bloodGroup;
    }
    if (city && city.trim()) {
      filter.city = { $regex: city.trim(), $options: 'i' };
    }
    if (availableOnly === 'true') {
      filter.isAvailable = true;
    }

    const donors = await User.find(filter).select('-password');
    return res.status(200).json({ donors });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

// PATCH /api/donors/me
router.patch('/me', protect, async (req, res) => {
  try {
    const { bloodGroup, city, phone, isAvailable } = req.body;
    const updates = {};

    if (bloodGroup !== undefined) updates.bloodGroup = bloodGroup;
    if (city !== undefined) updates.city = city;
    if (phone !== undefined) updates.phone = phone;
    if (typeof isAvailable === 'boolean') updates.isAvailable = isAvailable;

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id || req.user.id,
      { $set: updates },
      { new: true }
    ).select('-password');

    if (!updatedUser) {
      return res.status(404).json({ message: 'Donor account not found' });
    }

    return res.status(200).json({ user: updatedUser });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

export default router;