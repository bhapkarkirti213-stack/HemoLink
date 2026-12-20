'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { encryptText, normalizedLookup } = require('../services/cryptoService');

function campRoutes(database) {
  const router = express.Router();

  router.post('/', authenticate(), authorize('blood_bank', 'hospital', 'admin'), (req, res, next) => {
    try {
      if (!req.body.organizationName || !req.body.city || !req.body.campDate) {
        const error = new Error('Organization name, city and camp date are required.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      let bankId = req.body.bloodBankId || null;
      if (req.user.role === 'blood_bank') {
        bankId = database.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0]?.id || null;
        if (!bankId) {
          const error = new Error('Blood bank profile not found.');
          error.statusCode = 404;
          error.code = 'NOT_FOUND';
          throw error;
        }
      } else if (req.user.role === 'admin' && bankId) {
        bankId = Number(bankId);
        if (!database.query('SELECT id FROM blood_banks WHERE id=?', [bankId])[0]) {
          const error = new Error('Blood bank not found.');
          error.statusCode = 404;
          error.code = 'NOT_FOUND';
          throw error;
        }
      }
      const email = req.body.coordinatorEmail ? String(req.body.coordinatorEmail).trim().toLowerCase() : null;
      const result = database.execute(
        `INSERT INTO donation_camps(organizer_user_id,blood_bank_id,organization_name,camp_name,
          coordinator_email_encrypted,coordinator_email_lookup_hash,address,city,district,state,postal_code,
          latitude,longitude,camp_date,start_time,end_time,expected_donors,camp_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval')`,
        [req.user.sub, bankId, req.body.organizationName, req.body.campName || null,
         email ? encryptText(email) : null, email ? normalizedLookup(email) : null,
         req.body.address || null, req.body.city, req.body.district || null, req.body.state || 'Maharashtra',
         req.body.postalCode || null, req.body.latitude || null, req.body.longitude || null,
         req.body.campDate, req.body.startTime || null, req.body.endTime || null,
         req.body.expectedDonors == null ? null : Number(req.body.expectedDonors)]
      );
      res.status(201).json({ id: result.lastInsertRowid, status: 'pending_approval', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/', (req, res) => {
    const city = req.query.city || null;
    const district = req.query.district || null;
    const state = req.query.state || null;
    const date = req.query.date || null;
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const rows = database.query(
      `SELECT c.*,
         (SELECT COUNT(*) FROM camp_registrations cr
          WHERE cr.donation_camp_id=c.id AND cr.registration_status='registered') AS registered_donors
       FROM donation_camps c
       WHERE (? IS NULL OR LOWER(city) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(district) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(state) LIKE LOWER(?))
         AND (? IS NULL OR camp_date = ?)
         AND camp_status IN ('approved','scheduled')
       ORDER BY camp_date ASC LIMIT ? OFFSET ?`,
      [city, city ? `%${city}%` : null, district, district ? `%${district}%` : null,
       state, state ? `%${state}%` : null, date, date, limit, offset]
    );
    res.json({
      data: rows.map((row) => ({
        id: row.id,
        organizationName: row.organization_name,
        campName: row.camp_name,
        address: row.address,
        city: row.city,
        district: row.district,
        state: row.state,
        campDate: row.camp_date,
        startTime: row.start_time,
        endTime: row.end_time,
        expectedDonors: row.expected_donors,
        registeredDonors: row.registered_donors,
        availableCapacity: row.expected_donors == null
          ? null
          : Math.max(0, row.expected_donors - row.registered_donors),
        status: row.camp_status
      })),
      pagination: { limit, offset },
      demonstration: true
    });
  });

  router.post('/:id/register', authenticate(), authorize('donor'), (req, res, next) => {
    try {
      const donor = database.query('SELECT id,user_id FROM donors WHERE user_id=?', [req.user.sub])[0];
      if (!donor) {
        const error = new Error('Complete a donor profile before registering for a camp.');
        error.statusCode = 409;
        error.code = 'DONOR_PROFILE_REQUIRED';
        throw error;
      }
      const campId = Number(req.params.id);
      const result = database.transaction((tx) => {
        const camp = tx.query(
          `SELECT id,expected_donors FROM donation_camps
           WHERE id=? AND camp_status IN ('approved','scheduled') AND camp_date>=date('now')`,
          [campId]
        )[0];
        if (!camp) {
          const error = new Error('Available donation camp not found.');
          error.statusCode = 404;
          error.code = 'NOT_FOUND';
          throw error;
        }
        if (camp.expected_donors != null) {
          const count = tx.query(
            `SELECT COUNT(*) AS count FROM camp_registrations
             WHERE donation_camp_id=? AND registration_status='registered'`,
            [campId]
          )[0].count;
          if (count >= camp.expected_donors) {
            const error = new Error('This donation camp has reached its registration capacity.');
            error.statusCode = 409;
            error.code = 'CAMP_FULL';
            throw error;
          }
        }
        const registration = tx.execute(
          `INSERT INTO camp_registrations(donation_camp_id,donor_id)
           VALUES (?,?)`,
          [campId, donor.id]
        );
        tx.execute(
          `INSERT INTO notifications(user_id,notification_type,title,message_encrypted)
           VALUES (?,'camp','Camp registration confirmed',?)`,
          [req.user.sub, encryptText(`Your registration for donation camp #${campId} is confirmed.`)]
        );
        return registration;
      });
      res.status(201).json({ id: result.lastInsertRowid, campId, status: 'registered' });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) {
        error.statusCode = 409;
        error.code = 'ALREADY_REGISTERED';
        error.message = 'You are already registered for this donation camp.';
      }
      next(error);
    }
  });

  router.get('/registrations', authenticate(), authorize('donor', 'admin'), (req, res) => {
    const donor = req.user.role === 'donor'
      ? database.query('SELECT id FROM donors WHERE user_id=?', [req.user.sub])[0]
      : null;
    const rows = req.user.role === 'admin'
      ? database.query('SELECT * FROM camp_registrations ORDER BY created_at DESC LIMIT 100')
      : donor
        ? database.query(
          `SELECT cr.id,cr.registration_status,cr.created_at,c.id AS camp_id,c.camp_name,c.organization_name,
                  c.city,c.camp_date,c.start_time
           FROM camp_registrations cr JOIN donation_camps c ON c.id=cr.donation_camp_id
           WHERE cr.donor_id=? ORDER BY c.camp_date`,
          [donor.id]
        )
        : [];
    res.json({ data: rows });
  });

  return router;
}

module.exports = campRoutes;
