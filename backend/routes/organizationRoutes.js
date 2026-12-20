'use strict';

const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');

function haversine(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((value) => value == null)) return null;
  const rad = (value) => value * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function organizationRoutes(database, kind) {
  const router = express.Router();
  const table = kind === 'hospital' ? 'hospitals' : 'blood_banks';
  const nearbyPath = kind === 'hospital' ? '/nearby' : '/nearby';

  router.get(nearbyPath, (req, res) => {
    const city = req.query.city || null;
    const district = req.query.district || null;
    const state = req.query.state || null;
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    let rows = database.query(
      `SELECT * FROM ${table}
       WHERE (? IS NULL OR LOWER(city) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(district) LIKE LOWER(?))
         AND (? IS NULL OR LOWER(state) LIKE LOWER(?))
         AND verification_status = 'verified'
       LIMIT ? OFFSET ?`,
      [city, city ? `%${city}%` : null, district, district ? `%${district}%` : null,
       state, state ? `%${state}%` : null, limit, offset]
    );
    const latitude = req.query.latitude == null ? null : Number(req.query.latitude);
    const longitude = req.query.longitude == null ? null : Number(req.query.longitude);
    const radius = req.query.radiusKm == null ? null : Number(req.query.radiusKm);
    rows = rows.map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      district: row.district,
      state: row.state,
      postalCode: row.postal_code,
      verificationStatus: row.verification_status,
      operatingStatus: row.operating_status || 'open',
      latitude: row.latitude,
      longitude: row.longitude,
      distanceKm: haversine(latitude, longitude, row.latitude, row.longitude),
      demonstration: true
    }));
    if (radius != null && latitude != null && longitude != null) {
      rows = rows.filter((row) => row.distanceKm != null && row.distanceKm <= radius);
    }
    res.json({ data: rows, pagination: { limit, offset } });
  });

  router.patch('/profile', authenticate(), authorize(kind, 'admin'), (req, res, next) => {
    try {
      const whereColumn = req.user.role === 'admin' ? 'id' : 'owner_user_id';
      const whereValue = req.user.role === 'admin' ? Number(req.body.id) : req.user.sub;
      if (!whereValue) {
        const error = new Error('Organization id or ownership could not be determined.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const allowed = ['name', 'address', 'city', 'district', 'state', 'postal_code', 'latitude', 'longitude'];
      const mappings = {
        postalCode: 'postal_code'
      };
      const fields = {};
      for (const key of allowed) {
        if (req.body[key] !== undefined) fields[key] = req.body[key];
      }
      for (const [source, target] of Object.entries(mappings)) {
        if (req.body[source] !== undefined) fields[target] = req.body[source];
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
        `UPDATE ${table} SET ${assignments} WHERE ${whereColumn} = ?`,
        [...Object.values(fields), whereValue]
      );
      if (!result.changes) {
        const error = new Error('Organization profile not found.');
        error.statusCode = 404;
        error.code = 'NOT_FOUND';
        throw error;
      }
      res.json({ message: 'Organization profile updated.', demonstration: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = organizationRoutes;
