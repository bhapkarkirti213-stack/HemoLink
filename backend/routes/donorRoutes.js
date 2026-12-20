'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { encryptText } = require('../services/cryptoService');

function donorRoutes(database) {
  const router = express.Router();

  router.get('/', authenticate(), authorize('admin', 'hospital', 'blood_bank'), (req, res) => {
    const bloodGroup = req.query.bloodGroup || null;
    const city = req.query.city || null;
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const rows = database.query(
      `SELECT d.id,d.blood_group,d.city,d.district,d.state,d.availability_status,d.eligibility_status,
              d.approximate_latitude,d.approximate_longitude,d.last_donation_date,d.consent_to_contact
       FROM donors d
       WHERE d.consent_to_contact=1 AND d.availability_status='available'
         AND (? IS NULL OR d.blood_group = ?) AND (? IS NULL OR LOWER(d.city) LIKE LOWER(?))
       ORDER BY d.updated_at DESC LIMIT ? OFFSET ?`,
      [bloodGroup, bloodGroup, city, city ? `%${city}%` : null, limit, offset]
    );
    res.json({ data: rows, pagination: { limit, offset, demonstration: true } });
  });

  router.post('/search', (req, res) => {
    const { bloodGroup, city, district, state, ageMin, ageMax, availability, eligibleOnly, consentOnly } = req.body || {};
    const limit = Math.min(Number(req.body.limit || 20), 100);
    const offset = Math.max(Number(req.body.offset || 0), 0);
    const rows = database.query(
      `SELECT d.id,d.blood_group,d.age,d.city,d.district,d.state,d.approximate_latitude,d.approximate_longitude,
              d.availability_status,d.eligibility_status,d.consent_to_contact
       FROM donors d
       WHERE (? IS NULL OR d.blood_group = ?)
         AND (? IS NULL OR LOWER(d.city) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(d.district) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(d.state) LIKE LOWER(?))
         AND (? IS NULL OR d.age >= ?)
         AND (? IS NULL OR d.age <= ?)
         AND (? IS NULL OR d.availability_status = ?)
         AND (? IS NULL OR d.eligibility_status = 'eligible')
         AND (? IS NULL OR d.consent_to_contact = 1)
         AND d.consent_to_contact = 1
         AND d.availability_status = 'available'
       ORDER BY d.updated_at DESC LIMIT ? OFFSET ?`,
      [bloodGroup, bloodGroup, city, city ? `%${city}%` : null, district, district ? `%${district}%` : null,
       state, state ? `%${state}%` : null, ageMin, ageMin, ageMax, ageMax, availability, availability,
       eligibleOnly ? 1 : null, consentOnly ? 1 : null, limit, offset]
    ).map((row) => ({
      id: row.id,
      bloodGroup: row.blood_group,
      ageRange: `${Math.floor(row.age / 10) * 10}-${Math.floor(row.age / 10) * 10 + 9}`,
      city: row.city,
      district: row.district,
      state: row.state,
      availabilityStatus: row.availability_status,
      eligibilityStatus: row.eligibility_status,
      consentToContact: Boolean(row.consent_to_contact),
      demonstration: true
    }));
    res.json({ data: rows, pagination: { limit, offset }, privacyNotice: 'Personal contact details are not public.' });
  });

  router.get('/invitations', authenticate(), authorize('donor'), (req, res) => {
    const donor = database.query('SELECT id FROM donors WHERE user_id=?', [req.user.sub])[0];
    if (!donor) return res.json({ data: [] });
    const rows = database.query(
      `SELECT di.id,di.blood_request_id,di.invitation_status,di.created_at,
              u.role AS inviter_role,b.name AS blood_bank_name
       FROM donor_invitations di JOIN users u ON u.id=di.invited_by_user_id
       LEFT JOIN blood_banks b ON b.owner_user_id=u.id
       WHERE di.donor_id=? ORDER BY di.created_at DESC LIMIT 100`,
      [donor.id]
    );
    res.json({ data: rows });
  });

  router.post('/:id/invitations', authenticate(), authorize('hospital', 'blood_bank', 'admin'), (req, res, next) => {
    try {
      const donorId = Number(req.params.id);
      const donor = database.query(
        'SELECT id,user_id,consent_to_contact,availability_status FROM donors WHERE id=?',
        [donorId]
      )[0];
      if (!donor || !donor.consent_to_contact || donor.availability_status !== 'available') {
        const error = new Error('Donor is unavailable for contact.');
        error.statusCode = 404;
        error.code = 'DONOR_UNAVAILABLE';
        throw error;
      }
      const requestId = req.body.bloodRequestId == null ? null : Number(req.body.bloodRequestId);
      if (requestId && !database.query('SELECT id FROM blood_requests WHERE id=?', [requestId])[0]) {
        const error = new Error('Blood request not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      const result = database.execute(
        `INSERT INTO donor_invitations(donor_id,blood_request_id,invited_by_user_id,message_encrypted)
         VALUES (?,?,?,?)`,
        [donorId, requestId, req.user.sub, encryptText(req.body.message || null)]
      );
      database.execute(
        `INSERT INTO notifications(user_id,notification_type,title,message_encrypted)
         VALUES (?,'request','Donation invitation',?)`,
        [donor.user_id, encryptText('You have received a donation invitation. Review it in your donor dashboard.')]
      );
      res.status(201).json({ id: result.lastInsertRowid, status: 'pending' });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/invitations/:id', authenticate(), authorize('donor'), (req, res, next) => {
    const status = req.body.status;
    if (!['accepted', 'declined'].includes(status)) {
      const error = new Error('Invitation status must be accepted or declined.');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }
    const result = database.execute(
      `UPDATE donor_invitations SET invitation_status=?,updated_at=datetime('now')
       WHERE id=? AND donor_id=(SELECT id FROM donors WHERE user_id=?)
         AND invitation_status='pending'`,
      [status, Number(req.params.id), req.user.sub]
    );
    if (!result.changes) {
      const error = new Error('Pending invitation not found.');
      error.statusCode = 404;
      error.code = 'NOT_FOUND';
      return next(error);
    }
    res.json({ id: Number(req.params.id), status });
  });

  router.post('/', authenticate(), authorize('donor', 'admin'), (req, res, next) => {
    try {
      const existing = database.query('SELECT id FROM donors WHERE user_id = ?', [req.user.sub])[0];
      const bloodGroup = req.body.bloodGroup;
      if (!['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(bloodGroup)) {
        const error = new Error('Unsupported blood group.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const age = Number(req.body.age);
      const city = String(req.body.city || '').trim();
      if (!Number.isInteger(age) || age < 18 || age > 65 || !city) {
        const error = new Error('Provide an age from 18 to 65 and a city.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (req.body.consentToContact !== undefined && typeof req.body.consentToContact !== 'boolean') {
        const error = new Error('Contact consent must be a boolean value.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const consent = req.body.consentToContact === true;
      const user = database.query('SELECT name_encrypted FROM users WHERE id = ?', [req.user.sub])[0];
      if (!user) {
        const error = new Error('Account not found.');
        error.statusCode = 404;
        error.code = 'USER_NOT_FOUND';
        throw error;
      }
      if (existing) {
        database.execute(
          `UPDATE donors SET age=?,blood_group=?,city=?,district=?,state=?,postal_code=?,
             last_donation_date=?,availability_status=?,consent_to_contact=?,consent_recorded_at=?,
             updated_at=datetime('now') WHERE user_id=?`,
          [age, bloodGroup, city, req.body.district || null, req.body.state || 'Maharashtra',
           req.body.postalCode || null, req.body.lastDonationDate || null,
           req.body.availabilityStatus || 'available', consent ? 1 : 0,
           consent ? new Date().toISOString() : null, req.user.sub]
        );
        res.json({ id: existing.id, message: 'Donor profile updated.', demonstration: true });
        return;
      }
      const result = database.execute(
        `INSERT INTO donors(user_id,full_name_encrypted,age,blood_group,city,district,state,postal_code,
          approximate_latitude,approximate_longitude,last_donation_date,availability_status,consent_to_contact,consent_recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.sub, user.name_encrypted, age, bloodGroup, city,
         req.body.district || null, req.body.state || 'Maharashtra', req.body.postalCode || null,
         req.body.latitude == null ? null : Number(Number(req.body.latitude).toFixed(2)),
         req.body.longitude == null ? null : Number(Number(req.body.longitude).toFixed(2)),
         req.body.lastDonationDate || null, req.body.availabilityStatus || 'available',
         consent ? 1 : 0, consent ? new Date().toISOString() : null]
      );
      res.status(201).json({ id: result.lastInsertRowid, message: 'Donor profile saved.', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/profile', authenticate(), authorize('donor', 'admin'), (req, res, next) => {
    try {
      const fields = {};
      if (req.body.bloodGroup) fields.blood_group = req.body.bloodGroup;
      if (req.body.city) fields.city = req.body.city;
      if (req.body.district !== undefined) fields.district = req.body.district;
      if (req.body.state) fields.state = req.body.state;
      if (req.body.availabilityStatus) fields.availability_status = req.body.availabilityStatus;
      if (req.body.lastDonationDate !== undefined) fields.last_donation_date = req.body.lastDonationDate;
      if (req.body.availabilityStatus &&
          !['available', 'unavailable', 'temporarily_unavailable'].includes(req.body.availabilityStatus)) {
        const error = new Error('Unsupported availability status.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (req.body.consentToContact !== undefined) {
        if (typeof req.body.consentToContact !== 'boolean') {
          const error = new Error('Contact consent must be a boolean value.');
          error.statusCode = 400;
          error.code = 'VALIDATION_ERROR';
          throw error;
        }
        fields.consent_to_contact = req.body.consentToContact ? 1 : 0;
        fields.consent_recorded_at = req.body.consentToContact ? new Date().toISOString() : null;
      }
      if (!Object.keys(fields).length) {
        const error = new Error('No supported profile fields were provided.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      fields.updated_at = new Date().toISOString();
      const assignments = Object.keys(fields).map((key) => `${key} = ?`).join(', ');
      const result = database.execute(
        `UPDATE donors SET ${assignments} WHERE user_id = ?`,
        [...Object.values(fields), req.user.sub]
      );
      if (!result.changes) {
        const error = new Error('Donor profile not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      res.json({ message: 'Donor profile updated.', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = donorRoutes;
