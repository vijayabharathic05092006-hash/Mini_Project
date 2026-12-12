import express from 'express';
import BloodRequest from '../models/BloodRequest.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// GET /api/requests
router.get('/', async (req, res) => {
  try {
    const requests = await BloodRequest.find()
      .sort({ createdAt: -1 })
      .populate('patientId', 'name email city phone')
      .populate('acceptedBy', 'name email bloodGroup city phone');

    return res.status(200).json({ requests });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

// POST /api/requests (Patient creates request -> emits new_blood_request to donors)
router.post('/', protect, async (req, res) => {
  try {
    if (req.user.role && req.user.role !== 'patient') {
      return res
        .status(403)
        .json({ message: 'Only patient accounts can post blood requests.' });
    }

    const { bloodGroup, units, urgency, hospital, city, notes } = req.body;
    if (!bloodGroup || !hospital || !city) {
      return res
        .status(400)
        .json({ message: 'Blood group, hospital, and city are required.' });
    }

    const created = await BloodRequest.create({
      patientId: req.user._id || req.user.id,
      patientName: req.user.name || 'Patient',
      bloodGroup,
      units: Number(units) || 1,
      urgency: urgency || 'Urgent',
      hospital: hospital.trim(),
      city: city.trim(),
      notes: (notes || '').trim(),
      status: 'Pending',
    });

    const populated = await BloodRequest.findById(created._id)
      .populate('patientId', 'name email city phone')
      .populate('acceptedBy', 'name email bloodGroup city phone');

    const payload = {
      request: populated,
      isUrgent: ['Urgent', 'Critical'].includes(populated.urgency),
      message: `${populated.urgency} blood request: ${populated.units} unit(s) of ${populated.bloodGroup} at ${populated.hospital} (${populated.city}).`,
    };

    if (req.io) {
      req.io.to('role:donor').emit('new_blood_request', payload);
    }

    return res.status(201).json({ request: populated });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

// PATCH /api/requests/:id/respond (Donor accepts or declines -> emits blood_request_response)
router.patch('/:id/respond', protect, async (req, res) => {
  try {
    if (req.user.role && req.user.role !== 'donor') {
      return res
        .status(403)
        .json({ message: 'Only donor accounts can respond to requests.' });
    }

    const { action } = req.body; // 'accept' | 'decline'
    const existing = await BloodRequest.findById(req.params.id);

    if (!existing) {
      return res.status(404).json({ message: 'Blood request not found.' });
    }

    const donorInfo = {
      _id: req.user._id || req.user.id,
      name: req.user.name || 'Donor',
      bloodGroup: req.user.bloodGroup || '',
      city: req.user.city || '',
      phone: req.user.phone || '',
    };

    if (action === 'accept') {
      existing.status = 'Accepted';
      existing.acceptedBy = donorInfo._id;
      existing.responderName = donorInfo.name;
      existing.responderBloodGroup = donorInfo.bloodGroup;
      existing.responderPhone = donorInfo.phone;
      existing.respondedAt = new Date();
    } else {
      existing.status = existing.status === 'Accepted' ? 'Accepted' : 'Declined';
      existing.respondedAt = new Date();
    }

    await existing.save();

    const populated = await BloodRequest.findById(existing._id)
      .populate('patientId', 'name email city phone')
      .populate('acceptedBy', 'name email bloodGroup city phone');

    const accepted = action === 'accept';
    const responsePayload = {
      request: populated,
      accepted,
      responder: donorInfo,
      message: accepted
        ? `Donor ${donorInfo.name}${donorInfo.bloodGroup ? ` (${donorInfo.bloodGroup})` : ''} ACCEPTED your ${populated.bloodGroup} request at ${populated.hospital}.`
        : `Donor ${donorInfo.name} declined your ${populated.bloodGroup} request at ${populated.hospital}.`,
    };

    if (req.io) {
      const patientRoom = `user:${String(populated.patientId?._id || populated.patientId)}`;
      req.io.to(patientRoom).emit('blood_request_response', responsePayload);
      req.io.to('role:patient').emit('blood_request_response', responsePayload);
    }

    return res.status(200).json({ request: populated, accepted });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

export default router;