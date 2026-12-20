'use strict';

const express = require('express');

const FILTER_COLUMNS = {
  state: 'state',
  district: 'district',
  city: 'city',
  postalCode: 'postal_code'
};

function validationError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function textFilter(value, field) {
  if (value === undefined) return null;
  if (typeof value !== 'string') throw validationError(`${field} must be a string.`);
  const normalized = value.trim();
  if (normalized.length > 100) throw validationError(`${field} must be 100 characters or fewer.`);
  return normalized || null;
}

function paginationValue(value, field, fallback, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw validationError(`${field} must be a non-negative integer.`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number > maximum) {
    throw validationError(`${field} must be between 0 and ${maximum}.`);
  }
  return number;
}

function directoryRoutes(database) {
  const router = express.Router();

  function search(kind) {
    return (req, res, next) => {
      try {
        const filters = Object.fromEntries(
          Object.keys(FILTER_COLUMNS).map((field) => [field, textFilter(req.query[field], field)])
        );
        const query = textFilter(req.query.query, 'query');
        const limit = paginationValue(req.query.limit, 'limit', 24, 100);
        const offset = paginationValue(req.query.offset, 'offset', 0, 100000);
        if (limit < 1) throw validationError('limit must be between 1 and 100.');

        const conditions = ['facility_type = ?'];
        const values = [kind];
        for (const [field, column] of Object.entries(FILTER_COLUMNS)) {
          if (filters[field]) {
            conditions.push(`instr(lower(COALESCE(${column},'')),lower(?)) > 0`);
            values.push(filters[field]);
          }
        }
        if (query) {
          conditions.push(`(
            instr(lower(name),lower(?)) > 0
            OR instr(lower(COALESCE(address,'')),lower(?)) > 0
          )`);
          values.push(query, query);
        }

        const where = conditions.join(' AND ');
        const total = database.query(
          `SELECT COUNT(*) AS total FROM directory_facilities WHERE ${where}`,
          values
        )[0].total;
        const rows = database.query(
          `SELECT id,source_dataset,source_record_id,source_date,name,address,city,district,
                  state,postal_code,latitude,longitude
           FROM directory_facilities
           WHERE ${where}
           ORDER BY name COLLATE NOCASE, id
           LIMIT ? OFFSET ?`,
          [...values, limit, offset]
        );
        const data = rows.map((row) => ({
          id: row.id,
          name: row.name,
          address: row.address,
          city: row.city,
          district: row.district,
          state: row.state,
          postalCode: row.postal_code,
          latitude: row.latitude,
          longitude: row.longitude,
          sourceInfo: {
            dataset: row.source_dataset,
            sourceDate: row.source_date,
            historical: row.source_dataset === 'blood_bank_directory_2015'
          },
          ...(kind === 'blood_bank'
            ? {
                bloodAvailability: {
                  status: 'unconfirmed',
                  message: 'Blood availability is unconfirmed. Contact the facility directly.'
                }
              }
            : {})
        }));

        res.json({
          data,
          pagination: { limit, offset, total },
          sourceInfo: {
            type: 'directory',
            verification: 'not_independently_verified',
            bloodAvailability: kind === 'blood_bank' ? 'unconfirmed' : undefined
          }
        });
      } catch (error) {
        next(error);
      }
    };
  }

  router.get('/hospitals', search('hospital'));
  router.get('/blood-banks', search('blood_bank'));
  return router;
}

module.exports = directoryRoutes;
