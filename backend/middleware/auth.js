'use strict';

const jwt = require('jsonwebtoken');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 32 && !secret.includes('replace-with')) return secret;
  if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET is required in production.');
  return 'hemolink-development-jwt-secret';
}

function authenticate(required = true) {
  return (req, res, next) => {
    const authorization = req.headers.authorization;
    const bearer = authorization && authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
    const token = req.cookies?.access_token || bearer;
    if (!token) {
      if (!required) return next();
      const error = new Error('Authentication required.');
      error.statusCode = 401;
      error.code = 'UNAUTHORIZED';
      return next(error);
    }
    try {
      req.user = jwt.verify(token, getJwtSecret());
      const database = req.app.locals.database;
      if (database && typeof database.query === 'function') {
        const account = database.query(
          'SELECT role,account_status FROM users WHERE id=?',
          [req.user.sub]
        )[0];
        if (!account) {
          const error = new Error('Account not found.');
          error.statusCode = 401;
          error.code = 'INVALID_TOKEN';
          return next(error);
        }
        if (account.account_status === 'disabled' || account.account_status === 'suspended') {
          const error = new Error('This account is not currently active.');
          error.statusCode = 403;
          error.code = 'ACCOUNT_INACTIVE';
          return next(error);
        }
        req.user.role = account.role;
      }
      next();
    } catch (error) {
      error.statusCode = 401;
      error.code = 'INVALID_TOKEN';
      next(error);
    }
  };
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      const error = new Error('You are not authorized to perform this action.');
      error.statusCode = 403;
      error.code = 'FORBIDDEN';
      return next(error);
    }
    next();
  };
}

module.exports = { authenticate, authorize, getJwtSecret };
