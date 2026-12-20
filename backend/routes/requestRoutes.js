'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { encryptText } = require('../services/cryptoService');

const allowedStatuses = {
  submitted: ['under_review', 'cancelled', 'rejected'],
  under_review: ['notified', 'cancelled', 'rejected'],
  notified: ['accepted', 'cancelled', 'rejected'],
  accepted: ['dispatched', 'cancelled', 'rejected'],
  partially_fulfilled: [],
  dispatched: ['fulfilled'],
  fulfilled: [],
  cancelled: [],
  rejected: [],
  expired: []
};

function requestRoutes(database) {
  const router = express.Router();

  router.post('/', authenticate(), authorize('patient', 'hospital', 'admin', 'donor'), (req, res, next) => {
    try {
      const body = req.body || {};
      const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
      const components = ['Whole Blood', 'PRBC', 'FFP', 'Platelets', 'RDP', 'SDP', 'Cryoprecipitate'];
      if (!body.bloodGroup || !body.component || !body.unitsRequired || !body.hospitalName || !body.city) {
        const error = new Error('Blood group, component, units, hospital name and city are required.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (!groups.includes(body.bloodGroup) || !components.includes(body.component) ||
          !['routine', 'urgent', 'emergency'].includes(body.urgency || 'routine')) {
        const error = new Error('Provide a supported blood group, component and urgency.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const units = Number(body.unitsRequired);
      if (!Number.isInteger(units) || units < 1 || units > 1000) {
        const error = new Error('Units required must be an integer from 1 to 1000.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      let patientId = null;
      if (req.user.role === 'patient') {
        patientId = database.query('SELECT id FROM patients WHERE user_id=?', [req.user.sub])[0]?.id || null;
      }
      let hospitalId = null;
      if (req.user.role === 'hospital') {
        const hospital = database.query(
          'SELECT id,verification_status FROM hospitals WHERE owner_user_id=?',
          [req.user.sub]
        )[0];
        if (!hospital || hospital.verification_status !== 'verified') {
          const error = new Error('Hospital requests are available after organization verification.');
          error.statusCode = 403;
          error.code = 'ORGANIZATION_UNVERIFIED';
          throw error;
        }
        hospitalId = hospital.id;
      }
      const result = database.execute(
        `INSERT INTO blood_requests(requester_user_id,patient_id,hospital_id,patient_initials_encrypted,
          blood_group,component,units_required,hospital_name,city,district,state,latitude,longitude,
          clinical_notes_encrypted,urgency,request_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`,
        [req.user.sub, patientId, hospitalId, encryptText(body.patientInitials || 'P'),
         body.bloodGroup, body.component, units, body.hospitalName, body.city,
         body.district || null, body.state || null, body.latitude == null ? null : Number(body.latitude),
         body.longitude == null ? null : Number(body.longitude),
         encryptText(body.clinicalNotes || null), body.urgency || 'routine']
      );
      const requestId = Number(result.lastInsertRowid);
      const nearbyBanks = database.query(
        `SELECT DISTINCT b.id,b.name,b.owner_user_id
         FROM blood_inventory i JOIN blood_banks b ON b.id=i.blood_bank_id
         WHERE i.blood_group=? AND i.component=? AND i.units_available>i.reserved_units
           AND i.inventory_status IN ('available','low') AND i.expires_on>=?
           AND b.verification_status='verified'
         LIMIT 20`,
        [body.bloodGroup, body.component, new Date().toISOString().slice(0, 10)]
      );
      for (const bank of nearbyBanks) {
        database.execute(
          `INSERT INTO notifications(user_id,blood_request_id,notification_type,title,message_encrypted)
           VALUES (?,?,'request','Matching blood request',?)`,
          [bank.owner_user_id, requestId, encryptText(`A demonstration request for ${body.bloodGroup} ${body.component} stock may match your inventory.`)]
        );
      }
      res.status(201).json({
        id: requestId,
        status: 'submitted',
        timeline: ['submitted'],
        matchingBanks: nearbyBanks,
        notice: 'No clinical compatibility decision was made. Qualified professionals must verify transfusion compatibility.',
        demonstration: true
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/', authenticate(), (req, res) => {
    let rows;
    if (req.user.role === 'admin') {
      rows = database.query(
        'SELECT * FROM blood_requests ORDER BY created_at DESC LIMIT ? OFFSET ?',
        [Math.min(Number(req.query.limit || 20), 100), Math.max(Number(req.query.offset || 0), 0)]
      );
    } else if (req.user.role === 'hospital') {
      const hospital = database.query('SELECT id FROM hospitals WHERE owner_user_id=?', [req.user.sub])[0];
      rows = hospital
        ? database.query('SELECT * FROM blood_requests WHERE hospital_id=? OR requester_user_id=? ORDER BY created_at DESC',
          [hospital.id, req.user.sub])
        : [];
    } else if (req.user.role === 'blood_bank') {
      const bank = database.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0];
      rows = bank ? database.query(
        `SELECT DISTINCT r.* FROM blood_requests r
         LEFT JOIN inventory_reservations ir ON ir.blood_request_id=r.id AND ir.blood_bank_id=?
         WHERE ir.id IS NOT NULL OR (
           r.request_status IN ('submitted','under_review','notified')
           AND EXISTS (SELECT 1 FROM blood_inventory i WHERE i.blood_bank_id=?
             AND i.blood_group=r.blood_group AND i.component=r.component
             AND i.units_available-i.reserved_units>=r.units_required
             AND i.expires_on>=date('now') AND i.inventory_status IN ('available','low'))
         ) ORDER BY r.created_at DESC`, [bank.id, bank.id]) : [];
    } else {
      rows = database.query('SELECT * FROM blood_requests WHERE requester_user_id=? ORDER BY created_at DESC', [req.user.sub]);
    }
    res.json({ data: rows.map((row) => ({
      id: row.id,
      bloodGroup: row.blood_group,
      component: row.component,
      unitsRequired: row.units_required,
      unitsFulfilled: row.units_fulfilled,
      hospitalName: row.hospital_name,
      city: row.city,
      urgency: row.urgency,
      status: row.request_status,
      createdAt: row.created_at,
      demonstration: true
    })) });
  });

  router.patch('/:id/status', authenticate(), authorize('hospital', 'blood_bank', 'admin'), (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const status = String(req.body.status || '');
      const current = database.query('SELECT * FROM blood_requests WHERE id=?', [id])[0];
      if (!current) {
        const error = new Error('Blood request not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      if (req.user.role === 'hospital') {
        const hospital = database.query('SELECT id FROM hospitals WHERE owner_user_id=?', [req.user.sub])[0];
        if (current.requester_user_id !== req.user.sub &&
            (!hospital || current.hospital_id !== hospital.id)) {
          const error = new Error('You do not manage this blood request.');
          error.statusCode = 403;
          error.code = 'FORBIDDEN';
          throw error;
        }
      }
      if (!allowedStatuses[current.request_status]?.includes(status)) {
        const error = new Error(`Invalid status transition from ${current.request_status} to ${status}.`);
        error.statusCode = 409;
        error.code = 'INVALID_STATUS_TRANSITION';
        throw error;
      }
      if (['accepted', 'dispatched'].includes(status) &&
          !['blood_bank', 'admin'].includes(req.user.role)) {
        const error = new Error('Only the responsible blood bank or an administrator can accept or dispatch stock.');
        error.statusCode = 403;
        error.code = 'FORBIDDEN';
        throw error;
      }
      if (status === 'fulfilled' && current.request_status !== 'dispatched') {
        const error = new Error('A request must be dispatched before it can be fulfilled.');
        error.statusCode = 409;
        error.code = 'INVALID_STATUS_TRANSITION';
        throw error;
      }
      if (req.user.role === 'blood_bank') {
        const bank = database.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0];
        const ownsReservation = bank && database.query(
          'SELECT id FROM inventory_reservations WHERE blood_request_id=? AND blood_bank_id=? LIMIT 1',
          [id, bank.id]
        )[0];
        const hasMatchingInventory = bank && database.query(
          `SELECT id FROM blood_inventory WHERE blood_bank_id=? AND blood_group=? AND component=?
           LIMIT 1`,
          [bank.id, current.blood_group, current.component]
        )[0];
        const requiresReservation = ['dispatched', 'fulfilled'].includes(status);
        if (requiresReservation ? !ownsReservation : (!ownsReservation && !hasMatchingInventory)) {
          const error = new Error('You do not manage matching or reserved inventory for this request.');
          error.statusCode = 403;
          error.code = 'FORBIDDEN';
          throw error;
        }
      }
      database.transaction((tx) => {
        if (status === 'accepted') {
          const bankId = req.user.role === 'blood_bank'
            ? tx.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0]?.id
            : Number(req.body.bloodBankId);
          if (!bankId) {
            const error = new Error('Select a blood bank to reserve this request.');
            error.statusCode = 400;
            error.code = 'VALIDATION_ERROR';
            throw error;
          }
          if (req.user.role === 'blood_bank' &&
              !tx.query("SELECT id FROM blood_banks WHERE id=? AND verification_status='verified'", [bankId])[0]) {
            const error = new Error('Only a verified blood bank can accept a request.');
            error.statusCode = 403;
            error.code = 'ORGANIZATION_UNVERIFIED';
            throw error;
          }
          if (req.user.role === 'admin' && !tx.query('SELECT id FROM blood_banks WHERE id=?', [bankId])[0]) {
            const error = new Error('Blood bank not found.');
            error.statusCode = 404;
            error.code = 'NOT_FOUND';
            throw error;
          }
          const existing = tx.query(
            "SELECT id FROM inventory_reservations WHERE blood_request_id=? AND reservation_status='reserved'",
            [id]
          );
          if (existing.length) {
            const error = new Error('This request already has reserved stock.');
            error.statusCode = 409;
            error.code = 'STOCK_ALREADY_RESERVED';
            throw error;
          }
          let remaining = current.units_required - current.units_fulfilled;
          const stock = tx.query(
            `SELECT id,units_available,reserved_units FROM blood_inventory
             WHERE blood_bank_id=? AND blood_group=? AND component=? AND expires_on>=date('now')
               AND inventory_status IN ('available','low')
               AND units_available>reserved_units ORDER BY expires_on ASC,id ASC`,
            [bankId, current.blood_group, current.component]
          );
          const available = stock.reduce((total, row) => total + row.units_available - row.reserved_units, 0);
          if (available < remaining) {
            const error = new Error('Insufficient non-expired inventory at this blood bank.');
            error.statusCode = 409;
            error.code = 'INSUFFICIENT_INVENTORY';
            throw error;
          }
          for (const item of stock) {
            if (remaining <= 0) break;
            const units = Math.min(item.units_available - item.reserved_units, remaining);
            tx.execute(
              'UPDATE blood_inventory SET reserved_units=reserved_units+?,updated_at=datetime(\'now\') WHERE id=?',
              [units, item.id]
            );
            tx.execute(
              `INSERT INTO inventory_reservations(blood_request_id,blood_inventory_id,blood_bank_id,units)
               VALUES (?,?,?,?)`,
              [id, item.id, bankId, units]
            );
            remaining -= units;
          }
        } else if (status === 'dispatched') {
          const reservations = tx.query(
            `SELECT ir.*,i.units_available,i.reserved_units FROM inventory_reservations ir
             JOIN blood_inventory i ON i.id=ir.blood_inventory_id
             WHERE ir.blood_request_id=? AND ir.reservation_status='reserved'
               AND (? IS NULL OR ir.blood_bank_id=?)`,
            [id, req.user.role === 'blood_bank'
              ? tx.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0]?.id
              : null, req.user.role === 'blood_bank'
              ? tx.query('SELECT id FROM blood_banks WHERE owner_user_id=?', [req.user.sub])[0]?.id
              : null]
          );
          const reserved = reservations.reduce((total, row) => total + row.units, 0);
          const required = current.units_required - current.units_fulfilled;
          if (!reserved || reserved < required) {
            const error = new Error('Reserve the complete request before dispatch.');
            error.statusCode = 409;
            error.code = 'INSUFFICIENT_RESERVED_INVENTORY';
            throw error;
          }
          for (const reservation of reservations) {
            if (reservation.units > reservation.units_available || reservation.units > reservation.reserved_units) {
              const error = new Error('Reserved inventory changed before dispatch.');
              error.statusCode = 409;
              error.code = 'INVENTORY_CONFLICT';
              throw error;
            }
            tx.execute(
              `UPDATE blood_inventory SET units_available=units_available-?,
                 reserved_units=reserved_units-?,
                 inventory_status=CASE WHEN units_available-?=0 THEN 'unavailable' ELSE inventory_status END,
                 updated_at=datetime('now') WHERE id=?`,
              [reservation.units, reservation.units, reservation.units, reservation.blood_inventory_id]
            );
            tx.execute(
              "UPDATE inventory_reservations SET reservation_status='dispatched',updated_at=datetime('now') WHERE id=?",
              [reservation.id]
            );
          }
          tx.execute(
            'UPDATE blood_requests SET units_fulfilled=units_required WHERE id=?',
            [id]
          );
        } else if (['cancelled', 'rejected'].includes(status)) {
          const reservations = tx.query(
            "SELECT id,blood_inventory_id,units FROM inventory_reservations WHERE blood_request_id=? AND reservation_status='reserved'",
            [id]
          );
          for (const reservation of reservations) {
            tx.execute(
              'UPDATE blood_inventory SET reserved_units=reserved_units-?,updated_at=datetime(\'now\') WHERE id=? AND reserved_units>=?',
              [reservation.units, reservation.blood_inventory_id, reservation.units]
            );
            tx.execute(
              "UPDATE inventory_reservations SET reservation_status='released',updated_at=datetime('now') WHERE id=?",
              [reservation.id]
            );
          }
        }
        tx.execute(
          'UPDATE blood_requests SET request_status=?,updated_at=datetime(\'now\') WHERE id=?',
          [status, id]
        );
      });
      database.execute(
        `INSERT INTO notifications(user_id,notification_type,blood_request_id,title,message_encrypted)
         VALUES (?, 'request', ?, 'Blood request status updated', ?)`,
        [current.requester_user_id, id, encryptText(`Request #${id} is now ${status}.`)]
      );
      res.json({ id, status, demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = requestRoutes;
