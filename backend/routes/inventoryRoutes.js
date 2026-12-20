'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');

const components = ['Whole Blood', 'PRBC', 'FFP', 'RDP', 'SDP', 'Cryoprecipitate', 'Platelets'];

function haversine(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((value) => value == null)) return null;
  const radians = (value) => value * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function inventoryRoutes(database) {
  const router = express.Router();

  router.post('/search', (req, res) => {
    const body = req.body || {};
    const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    if (body.component && !components.includes(body.component)) {
      const error = new Error('Unsupported blood component.');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      throw error;
    }
    if (body.bloodGroup && !bloodGroups.includes(body.bloodGroup)) {
      const error = new Error('Unsupported blood group.');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      throw error;
    }
    const requestedLimit = Number(body.limit || 20);
    const requestedOffset = Number(body.offset || 0);
    const requestedMinimum = Number(body.minimumUnits || body.units || 1);
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 20;
    const offset = Number.isInteger(requestedOffset) ? Math.max(requestedOffset, 0) : 0;
    const minimumUnits = Number.isInteger(requestedMinimum) ? Math.min(Math.max(requestedMinimum, 1), 1000) : 1;
    const today = new Date().toISOString().slice(0, 10);
    const rows = database.query(
      `SELECT i.id,i.blood_group,i.component,i.units_available-i.reserved_units AS units_available,i.expires_on,i.updated_at,
              b.id AS blood_bank_id,b.name AS blood_bank_name,b.city,b.district,b.state,b.postal_code,
              b.latitude,b.longitude,b.verification_status,b.operating_status
       FROM blood_inventory i
       JOIN blood_banks b ON b.id = i.blood_bank_id
       WHERE (? IS NULL OR i.blood_group = ?)
         AND (? IS NULL OR i.component = ?)
         AND (? IS NULL OR LOWER(b.state) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(b.district) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(b.city) LIKE LOWER(?))
         AND (? IS NULL OR b.postal_code LIKE ?)
         AND i.units_available-i.reserved_units >= ?
         AND i.expires_on >= ?
         AND i.inventory_status IN ('available','low')
         AND b.verification_status = 'verified'
         AND b.operating_status = 'open'
       ORDER BY i.updated_at DESC LIMIT ? OFFSET ?`,
      [body.bloodGroup || null, body.bloodGroup || null, body.component || null, body.component || null,
       body.state || null, body.state ? `%${body.state}%` : null,
       body.district || null, body.district ? `%${body.district}%` : null,
       body.city || null, body.city ? `%${body.city}%` : null,
      body.postalCode || null, body.postalCode ? `%${body.postalCode}%` : null,
       minimumUnits, today, limit, offset]
    );
    const radius = body.radiusKm == null ? null : Number(body.radiusKm);
    const originLat = body.latitude == null ? null : Number(body.latitude);
    const originLon = body.longitude == null ? null : Number(body.longitude);
    if (radius != null && (!Number.isFinite(radius) || radius <= 0 || radius > 5000)) {
      const error = new Error('Radius must be between 0 and 5000 kilometers.');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      throw error;
    }
    if ((originLat != null && (!Number.isFinite(originLat) || originLat < -90 || originLat > 90)) ||
        (originLon != null && (!Number.isFinite(originLon) || originLon < -180 || originLon > 180))) {
      const error = new Error('Search coordinates are invalid.');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      throw error;
    }
    let data = rows.map((row) => ({
      id: row.id,
      bloodBankId: row.blood_bank_id,
      bloodBankName: row.blood_bank_name,
      bloodGroup: row.blood_group,
      component: row.component,
      unitsAvailable: row.units_available,
      expiryDate: row.expires_on,
      lastUpdated: row.updated_at,
      city: row.city,
      district: row.district,
      state: row.state,
      postalCode: row.postal_code,
      verificationStatus: row.verification_status,
      operatingStatus: row.operating_status,
      distanceKm: haversine(originLat, originLon, row.latitude, row.longitude),
      demonstration: true
    }));
    if (radius != null && originLat != null && originLon != null) {
      data = data.filter((row) => row.distanceKm != null && row.distanceKm <= radius);
    }
    if (body.sort === 'units') data.sort((a, b) => b.unitsAvailable - a.unitsAvailable);
    if (body.sort === 'distance') data.sort((a, b) => (a.distanceKm ?? 999999) - (b.distanceKm ?? 999999));
    res.json({
      data,
      pagination: { limit, offset },
      notice: 'Demonstration inventory only. Availability must be confirmed through qualified blood-bank staff.'
    });
  });

  router.get('/:bloodBankId', (req, res) => {
    const rows = database.query(
      `SELECT i.id,i.blood_bank_id,i.blood_group,i.component,i.batch_number,
              i.units_available-i.reserved_units AS units_available,i.expires_on,i.inventory_status,i.updated_at,
              b.name AS blood_bank_name,b.verification_status
       FROM blood_inventory i JOIN blood_banks b ON b.id=i.blood_bank_id
       WHERE i.blood_bank_id=? AND b.verification_status='verified' AND b.operating_status='open'
         AND i.expires_on>=? AND i.units_available>i.reserved_units
       ORDER BY i.expires_on ASC`,
      [Number(req.params.bloodBankId), new Date().toISOString().slice(0, 10)]
    );
    res.json({ data: rows, demonstration: true });
  });

  router.post('/', authenticate(), authorize('blood_bank', 'admin'), (req, res, next) => {
    try {
      if (!components.includes(req.body.component)) {
        const error = new Error('Unsupported blood component.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const bank = req.user.role === 'admin'
        ? database.query('SELECT id FROM blood_banks WHERE id=?', [req.body.bloodBankId])[0]
        : database.query(
          "SELECT id FROM blood_banks WHERE owner_user_id=? AND verification_status='verified'",
          [req.user.sub]
        )[0];
      if (!bank) {
        const error = new Error('Blood bank profile not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      const units = Number(req.body.unitsAvailable);
      if (!Number.isInteger(units) || units < 0) {
        const error = new Error('Units must be a non-negative integer.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (!['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(req.body.bloodGroup) ||
          !String(req.body.batchNumber || '').trim() ||
          !/^\d{4}-\d{2}-\d{2}$/.test(String(req.body.expiryDate || req.body.expiresOn || ''))) {
        const error = new Error('Provide a valid blood group, batch number and expiry date (YYYY-MM-DD).');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const result = database.execute(
        `INSERT INTO blood_inventory(blood_bank_id,blood_group,component,batch_number,units_available,expires_on,inventory_status,last_updated_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [bank.id, req.body.bloodGroup, req.body.component, req.body.batchNumber,
         units, req.body.expiryDate || req.body.expiresOn, units === 0 ? 'unavailable' : 'available', req.user.sub]
      );
      res.status(201).json({ id: result.lastInsertRowid, message: 'Inventory entry saved.', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:id', authenticate(), authorize('blood_bank', 'admin'), (req, res, next) => {
    try {
      const current = database.query('SELECT * FROM blood_inventory WHERE id=?', [Number(req.params.id)])[0];
      if (!current) {
        const error = new Error('Inventory entry not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      if (req.user.role === 'blood_bank') {
        const owned = database.query(
          'SELECT id FROM blood_banks WHERE id=? AND owner_user_id=?',
          [current.blood_bank_id, req.user.sub]
        )[0];
        if (!owned) {
          const error = new Error('You do not own this inventory entry.');
          error.statusCode = 403;
          error.code = 'FORBIDDEN';
          throw error;
        }
      }
      if (req.body.unitsAvailable !== undefined) {
        const units = Number(req.body.unitsAvailable);
        if (!Number.isInteger(units) || units < current.reserved_units) {
          const error = new Error('Units must be an integer no lower than the amount already reserved.');
          error.statusCode = 400;
          error.code = 'VALIDATION_ERROR';
          throw error;
        }
      }
      const units = req.body.unitsAvailable === undefined ? current.units_available : Number(req.body.unitsAvailable);
      if (req.body.inventoryStatus !== undefined &&
          !['available', 'low', 'critical', 'unavailable', 'expired'].includes(req.body.inventoryStatus)) {
        const error = new Error('Invalid inventory status.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const result = database.execute(
        `UPDATE blood_inventory SET units_available=?,expires_on=COALESCE(?,expires_on),
          inventory_status=?,last_updated_by_user_id=?,updated_at=datetime('now') WHERE id=?`,
        [units, req.body.expiryDate || req.body.expiresOn || null,
         units === 0 ? 'unavailable' : (req.body.inventoryStatus || current.inventory_status), req.user.sub, current.id]
      );
      res.json({ changed: result.changes, message: 'Inventory updated.', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = inventoryRoutes;
