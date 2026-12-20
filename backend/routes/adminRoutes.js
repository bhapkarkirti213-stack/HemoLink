'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const { encryptText } = require('../services/cryptoService');

function adminRoutes(database) {
  const router = express.Router();
  router.use(authenticate(), authorize('admin'));

  router.patch('/verify', (req, res, next) => {
    try {
      const organizationType = req.body.organizationType;
      const organizationId = Number(req.body.organizationId);
      const status = req.body.status;
      if (!['hospital', 'blood_bank'].includes(organizationType) || !organizationId ||
          !['verified', 'rejected', 'suspended'].includes(status)) {
        const error = new Error('Organization type, id and verification status are required.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const table = organizationType === 'hospital' ? 'hospitals' : 'blood_banks';
      database.transaction((tx) => {
        const result = tx.execute(
          `UPDATE ${table} SET verification_status=?,verified_at=?,updated_at=datetime('now') WHERE id=?`,
          [status, status === 'verified' ? new Date().toISOString() : null, organizationId]
        );
        if (!result.changes) {
          const error = new Error('Organization not found.');
          error.statusCode = 404;
          error.code = 'NOT_FOUND';
          throw error;
        }
        const owner = tx.query(`SELECT owner_user_id FROM ${table} WHERE id=?`, [organizationId])[0];
        if (owner) {
          tx.execute(
            'UPDATE users SET account_status=?,updated_at=datetime(\'now\') WHERE id=?',
            [status === 'verified' ? 'active' : 'suspended', owner.owner_user_id]
          );
          tx.execute(
            `INSERT INTO notifications(user_id,notification_type,title,message_encrypted)
             VALUES (?, 'verification', 'Organization verification updated', ?)`,
            [owner.owner_user_id, encryptText(`Organization verification status is ${status}.`)]
          );
        }
        tx.execute(
          `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,change_summary)
           VALUES (?, 'verify', ?, ?, ?)`,
          [req.user.sub, organizationType, organizationId, JSON.stringify({ status })]
        );
      });
      res.json({ organizationType, organizationId, status, demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/statistics', (req, res) => {
    const count = (sql) => database.query(sql)[0].count;
    res.json({
      users: count('SELECT COUNT(*) AS count FROM users'),
      donors: count('SELECT COUNT(*) AS count FROM donors'),
      bloodBanks: count('SELECT COUNT(*) AS count FROM blood_banks'),
      hospitals: count('SELECT COUNT(*) AS count FROM hospitals'),
      inventoryUnits: database.query('SELECT COALESCE(SUM(units_available),0) AS count FROM blood_inventory')[0].count,
      openRequests: count(`SELECT COUNT(*) AS count FROM blood_requests WHERE request_status NOT IN ('fulfilled','cancelled','rejected','expired')`),
      upcomingCamps: count(`SELECT COUNT(*) AS count FROM donation_camps WHERE camp_date >= date('now') AND camp_status IN ('approved','scheduled')`),
      demonstration: true
    });
  });

  router.get('/users', (req, res) => {
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const users = database.query(
      'SELECT id,role,account_status,created_at FROM users ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [limit, offset]
    );
    res.json({ data: users, pagination: { limit, offset }, demonstration: true });
  });

  router.get('/verifications', (req, res) => {
    const hospitals = database.query(
      `SELECT id,'hospital' AS organization_type,name,city,state,verification_status,created_at
       FROM hospitals WHERE verification_status='pending' ORDER BY created_at LIMIT 100`
    );
    const bloodBanks = database.query(
      `SELECT id,'blood_bank' AS organization_type,name,city,state,verification_status,created_at
       FROM blood_banks WHERE verification_status='pending' ORDER BY created_at LIMIT 100`
    );
    res.json({ data: hospitals.concat(bloodBanks).sort((a, b) => a.created_at.localeCompare(b.created_at)) });
  });

  router.get('/inventory-alerts', (req, res) => {
    const rows = database.query(
      `SELECT i.id,i.blood_bank_id,b.name AS blood_bank_name,i.blood_group,i.component,
              i.units_available-i.reserved_units AS available_units,i.expires_on,i.inventory_status
       FROM blood_inventory i JOIN blood_banks b ON b.id=i.blood_bank_id
       WHERE i.units_available-i.reserved_units<=5 OR i.expires_on<=date('now','+30 days')
       ORDER BY i.expires_on ASC LIMIT 200`
    );
    res.json({ data: rows, demonstration: true });
  });

  router.get('/audit', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const rows = database.query(
      `SELECT id,actor_user_id,action,entity_type,entity_id,change_summary,created_at
       FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [limit, offset]
    );
    res.json({ data: rows, pagination: { limit, offset } });
  });

  router.patch('/users/:id/status', (req, res, next) => {
    const status = req.body.status;
    if (!['pending', 'active', 'suspended', 'disabled'].includes(status)) {
      const error = new Error('Invalid account status.');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      return next(error);
    }
    if (Number(req.params.id) === Number(req.user.sub) && status !== 'active') {
      const error = new Error('Administrators cannot deactivate their own account.');
      error.statusCode = 409;
      error.code = 'SELF_DEACTIVATION_BLOCKED';
      return next(error);
    }
    const result = database.execute('UPDATE users SET account_status=?,updated_at=datetime(\'now\') WHERE id=?',
      [status, Number(req.params.id)]);
    if (!result.changes) {
      const error = new Error('User not found.');
      error.statusCode = 404;
      error.code = 'NOT_FOUND';
      return next(error);
    }
    database.execute(
      `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,change_summary)
       VALUES (?, 'account_status', 'user', ?, ?)`,
      [req.user.sub, Number(req.params.id), JSON.stringify({ status })]
    );
    res.json({ id: Number(req.params.id), status, demonstration: true });
  });

  return router;
}

module.exports = adminRoutes;
