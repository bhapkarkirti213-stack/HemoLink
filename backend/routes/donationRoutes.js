'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');

function donationRoutes(database) {
  const router = express.Router();

  router.post('/', authenticate(), authorize('blood_bank', 'admin'), (req, res, next) => {
    try {
      let bankId = req.body.bloodBankId || null;
      if (req.user.role === 'blood_bank') {
        bankId = database.query(
          "SELECT id FROM blood_banks WHERE owner_user_id=? AND verification_status='verified'",
          [req.user.sub]
        )[0]?.id || null;
      }
      if (!bankId || !req.body.donorId || !req.body.bloodGroup || !req.body.component) {
        const error = new Error('Blood bank, donor, blood group and component are required.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (!['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(req.body.bloodGroup) ||
          !['Whole Blood', 'PRBC', 'FFP', 'Platelets', 'RDP', 'SDP', 'Cryoprecipitate'].includes(req.body.component)) {
        const error = new Error('Unsupported blood group or component.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const donor = database.query('SELECT id,blood_group FROM donors WHERE id=?', [Number(req.body.donorId)])[0];
      if (!donor || donor.blood_group !== req.body.bloodGroup) {
        const error = new Error('Donor not found or blood group does not match the donor profile.');
        error.statusCode = 400;
        error.code = 'INVALID_DONOR';
        throw error;
      }
      const units = Number(req.body.units || 1);
      if (!Number.isInteger(units) || units < 1 || units > 100) {
        const error = new Error('Donation units must be an integer from 1 to 100.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const result = database.execute(
        `INSERT INTO donations(donor_id,blood_bank_id,blood_request_id,blood_group,component,units,
          donation_status,screening_status,donated_at,expires_on)
         VALUES (?, ?, ?, ?, ?, ?, 'collected', 'pending', ?, ?)`,
        [donor.id, bankId, req.body.bloodRequestId || null, req.body.bloodGroup,
         req.body.component, units, req.body.donatedAt || new Date().toISOString(),
         req.body.expiresOn || null]
      );
      res.status(201).json({ id: result.lastInsertRowid, status: 'collected', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/', authenticate(), (req, res) => {
    let rows;
    if (req.user.role === 'admin') {
      rows = database.query('SELECT * FROM donations ORDER BY created_at DESC LIMIT ? OFFSET ?',
        [Math.min(Number(req.query.limit || 20), 100), Math.max(Number(req.query.offset || 0), 0)]);
    } else if (req.user.role === 'blood_bank') {
      const bank = database.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0];
      rows = bank ? database.query(
        'SELECT * FROM donations WHERE blood_bank_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',
        [bank.id, Math.min(Number(req.query.limit || 20), 100), Math.max(Number(req.query.offset || 0), 0)]
      ) : [];
    } else if (req.user.role === 'donor') {
      const donor = database.query('SELECT id FROM donors WHERE user_id=?', [req.user.sub])[0];
      rows = donor ? database.query('SELECT * FROM donations WHERE donor_id=? ORDER BY donated_at DESC', [donor.id]) : [];
    } else {
      rows = [];
    }
    res.json({ data: rows, demonstration: true });
  });

  return router;
}

module.exports = donationRoutes;
