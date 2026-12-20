'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { encryptText } = require('../services/cryptoService');

function appointmentRoutes(database) {
  const router = express.Router();

  router.post('/', authenticate(), authorize('donor', 'admin'), (req, res, next) => {
    try {
      const donor = database.query('SELECT id FROM donors WHERE user_id=?', [req.user.sub])[0];
      if (!donor && req.user.role !== 'admin') {
        const error = new Error('Donor profile is required.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      const scheduledAt = String(req.body.scheduledAt || '');
      if (!scheduledAt) {
        const error = new Error('A scheduled date and time are required.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const bankId = req.body.bloodBankId ? Number(req.body.bloodBankId) : null;
      const campId = req.body.donationCampId ? Number(req.body.donationCampId) : null;
      if (Boolean(bankId) === Boolean(campId)) {
        const error = new Error('Select exactly one blood bank or donation camp.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (!Number.isFinite(Date.parse(scheduledAt)) || Date.parse(scheduledAt) <= Date.now()) {
        const error = new Error('Choose a valid future appointment date and time.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (bankId && !database.query(
        "SELECT id FROM blood_banks WHERE id=? AND verification_status='verified' AND operating_status='open'",
        [bankId]
      )[0]) {
        const error = new Error('Select an open, verified blood bank.');
        error.statusCode = 400;
        error.code = 'INVALID_LOCATION';
        throw error;
      }
      if (campId && !database.query(
        "SELECT id FROM donation_camps WHERE id=? AND camp_status IN ('approved','scheduled')",
        [campId]
      )[0]) {
        const error = new Error('Select an approved donation camp.');
        error.statusCode = 400;
        error.code = 'INVALID_LOCATION';
        throw error;
      }
      const donorId = donor?.id || Number(req.body.donorId);
      if (!Number.isInteger(donorId) || !database.query('SELECT id FROM donors WHERE id=?', [donorId])[0]) {
        const error = new Error('Donor profile not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      const result = database.execute(
        `INSERT INTO appointments(donor_id,blood_bank_id,donation_camp_id,scheduled_at,notes_encrypted)
         VALUES (?, ?, ?, ?, ?)`,
        [donorId, bankId, campId, new Date(scheduledAt).toISOString(), encryptText(req.body.notes || null)]
      );
      const donorUser = database.query('SELECT user_id FROM donors WHERE id=?', [donorId])[0];
      database.execute(
        `INSERT INTO notifications(user_id,notification_type,title,message_encrypted)
         VALUES (?, 'appointment', 'Appointment requested', ?)`,
        [donorUser.user_id, encryptText(`Appointment #${result.lastInsertRowid} is requested for ${scheduledAt}.`)]
      );
      res.status(201).json({ id: result.lastInsertRowid, status: 'requested', demonstration: true });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) {
        error.statusCode = 409;
        error.code = 'DUPLICATE_APPOINTMENT';
        error.message = 'A duplicate appointment already exists.';
      }
      next(error);
    }
  });

  router.get('/', authenticate(), (req, res) => {
    let rows;
    if (req.user.role === 'admin') {
      rows = database.query(
        'SELECT * FROM appointments ORDER BY scheduled_at DESC LIMIT ? OFFSET ?',
        [Math.min(Number(req.query.limit || 20), 100), Math.max(Number(req.query.offset || 0), 0)]
      );
    } else if (req.user.role === 'blood_bank') {
      const bank = database.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0];
      rows = bank ? database.query(
        `SELECT * FROM appointments WHERE blood_bank_id=? ORDER BY scheduled_at DESC LIMIT ? OFFSET ?`,
        [bank.id, Math.min(Number(req.query.limit || 20), 100), Math.max(Number(req.query.offset || 0), 0)]
      ) : [];
    } else if (req.user.role === 'donor') {
      const donor = database.query('SELECT id FROM donors WHERE user_id=?', [req.user.sub])[0];
      rows = donor
        ? database.query('SELECT * FROM appointments WHERE donor_id=? ORDER BY scheduled_at DESC', [donor.id])
        : [];
    } else {
      rows = [];
    }
    res.json({ data: rows, demonstration: true });
  });

  return router;
}

module.exports = appointmentRoutes;
