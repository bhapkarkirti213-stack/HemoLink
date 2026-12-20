'use strict';

const { checkDatabaseConnection } = require('../services/healthService');

function createHealthController(database) {
  return async function healthController(req, res, next) {
    try {
      await checkDatabaseConnection(database);
      res.status(200).json({
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      error.statusCode = 503;
      error.code = 'DATABASE_UNAVAILABLE';
      error.publicMessage = 'Database connection unavailable.';
      next(error);
    }
  };
}

module.exports = { createHealthController };
