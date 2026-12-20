'use strict';

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error);
    return;
  }

  const statusCode = Number.isInteger(error.statusCode)
    ? error.statusCode
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
  if (statusCode >= 500) {
    console.error('API request failed:', error);
  }

  res.status(statusCode).json({
    error: {
      code: error.code || 'INTERNAL_SERVER_ERROR',
      message: statusCode >= 500
        ? (error.publicMessage || 'An unexpected server error occurred.')
        : error.message
    }
  });
}

module.exports = { errorHandler };
