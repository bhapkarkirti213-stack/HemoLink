'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { authenticate, getJwtSecret } = require('../middleware/auth');
const { encryptText, decryptText, normalizedLookup } = require('../services/cryptoService');

const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const publicRoles = ['donor', 'patient', 'hospital', 'blood_bank'];

function authRoutes(database) {
  const router = express.Router();

  router.post('/register', async (req, res, next) => {
    try {
      const body = req.body || {};
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = String(body.role || '');
      const name = String(body.name || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || !name || !publicRoles.includes(role)) {
        const error = new Error('Provide a valid name, email, password of at least 8 characters, and a supported role.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const emailHash = normalizedLookup(email);
      if (role === 'donor') {
        const bloodGroup = String(body.bloodGroup || body.blood_group || '');
        const city = String(body.city || '').trim();
        const age = Number(body.age || 18);
        if (!bloodGroups.includes(bloodGroup) || !city || !Number.isInteger(age) || age < 18 || age > 65) {
          const error = new Error('Donors require a supported blood group, city and age from 18 to 65.');
          error.statusCode = 400;
          error.code = 'VALIDATION_ERROR';
          throw error;
        }
      }
      if (role === 'hospital' && (!String(body.licenseNumber || body.registrationNumber || '').trim() ||
          !String(body.address || body.facilityAddress || '').trim())) {
        const error = new Error('Hospitals require a registration number and address.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      if (role === 'blood_bank' && (!String(body.licenseNumber || '').trim() ||
          !String(body.address || body.facilityAddress || '').trim())) {
        const error = new Error('Blood banks require a license number and address.');
        error.statusCode = 400;
        error.code = 'VALIDATION_ERROR';
        throw error;
      }
      const passwordHash = await bcrypt.hash(password, 12);
      const accountStatus = role === 'hospital' || role === 'blood_bank' ? 'pending' : 'active';
      database.transaction((tx) => {
        if (tx.query('SELECT id FROM users WHERE email_lookup_hash=?', [emailHash])[0]) {
          const error = new Error('An account with this email already exists.');
          error.statusCode = 409;
          error.code = 'DUPLICATE_EMAIL';
          throw error;
        }
        const result = tx.execute(
          `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,phone_encrypted,name_encrypted,role,account_status)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [encryptText(email), emailHash, passwordHash, encryptText(body.phone || null), encryptText(name), role, accountStatus]
        );
        const userId = Number(result.lastInsertRowid);

        if (role === 'donor') {
          const bloodGroup = String(body.bloodGroup || body.blood_group || '');
          const city = String(body.city || '').trim();
          const hasConsent = body.consentToContact === true;
          tx.execute(
            `INSERT INTO donors(user_id,full_name_encrypted,age,blood_group,city,district,state,postal_code,consent_to_contact,consent_recorded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, encryptText(name), Number(body.age || 18), bloodGroup, city,
             body.district || null, body.state || 'Maharashtra', body.postalCode || body.pinCode || null,
             hasConsent ? 1 : 0, hasConsent ? new Date().toISOString() : null]
          );
        } else if (role === 'patient') {
          tx.execute(
            `INSERT INTO patients(user_id,full_name_encrypted,blood_group,city,district,state,postal_code)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [userId, encryptText(name), bloodGroups.includes(body.bloodGroup) ? body.bloodGroup : null,
             body.city || null, body.district || null, body.state || 'Maharashtra', body.postalCode || null]
          );
        } else if (role === 'hospital') {
          const registrationNumber = String(body.licenseNumber || body.registrationNumber || '').trim();
          const address = String(body.address || body.facilityAddress || '').trim();
          tx.execute(
            `INSERT INTO hospitals(owner_user_id,name,registration_number,address,city,district,state,postal_code,phone_encrypted)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, name, registrationNumber, address, body.city || 'Pune', body.district || null,
             body.state || 'Maharashtra', body.postalCode || null, encryptText(body.phone || null)]
          );
        } else if (role === 'blood_bank') {
          const licenseNumber = String(body.licenseNumber || '').trim();
          const address = String(body.address || body.facilityAddress || '').trim();
          tx.execute(
            `INSERT INTO blood_banks(owner_user_id,name,license_number,address,city,district,state,postal_code,phone_encrypted)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, name, licenseNumber, address, body.city || 'Pune', body.district || null,
             body.state || 'Maharashtra', body.postalCode || null, encryptText(body.phone || null)]
          );
        }
      });

      res.status(201).json({
        message: role === 'hospital' || role === 'blood_bank'
          ? 'Account created. Organization verification is pending.'
          : 'Account created successfully.',
        demonstration: true
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const body = req.body || {};
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const user = database.query(
        'SELECT id,email_lookup_hash,password_hash,name_encrypted,role,account_status FROM users WHERE email_lookup_hash = ?',
        [normalizedLookup(email)]
      )[0];
      if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        const error = new Error('Invalid email or password.');
        error.statusCode = 401;
        error.code = 'INVALID_CREDENTIALS';
        throw error;
      }
      if (user.account_status === 'disabled' || user.account_status === 'suspended') {
        const error = new Error('This account is not currently active.');
        error.statusCode = 403;
        error.code = 'ACCOUNT_INACTIVE';
        throw error;
      }
      const rememberMe = body.rememberMe === true;
      const token = jwt.sign(
        { sub: user.id, role: user.role },
        getJwtSecret(),
        { expiresIn: rememberMe ? '7d' : (process.env.JWT_EXPIRES_IN || '8h') }
      );
      res.cookie('access_token', token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: rememberMe ? 7 * 24 * 60 * 60 * 1000 : 8 * 60 * 60 * 1000
      });
      res.json({
        user: { id: user.id, name: decryptText(user.name_encrypted), role: user.role, accountStatus: user.account_status },
        demonstration: true
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/logout', (req, res) => {
    res.clearCookie('access_token', { httpOnly: true, sameSite: 'lax' });
    res.json({ message: 'Logged out successfully.' });
  });

  router.get('/me', authenticate(), (req, res) => {
    const user = database.query(
      'SELECT id,name_encrypted,role,account_status,created_at FROM users WHERE id = ?',
      [req.user.sub]
    )[0];
    if (!user) {
      const error = new Error('Account not found.');
      error.statusCode = 404;
      error.code = 'USER_NOT_FOUND';
      throw error;
    }
    res.json({
      id: user.id,
      name: decryptText(user.name_encrypted),
      role: user.role,
      accountStatus: user.account_status,
      createdAt: user.created_at,
      demonstration: true
    });
  });

  router.patch('/profile', authenticate(), (req, res, next) => {
    try {
      const body = req.body || {};
        const name = body.name === undefined ? undefined : String(body.name).trim();
        if (name !== undefined && !name) {
          const error = new Error('Name cannot be empty.');
          error.statusCode = 400;
          error.code = 'VALIDATION_ERROR';
          throw error;
        }
        const city = body.city === undefined ? undefined : String(body.city).trim();
        if (city !== undefined && !city) {
          const error = new Error('City cannot be empty.');
          error.statusCode = 400;
          error.code = 'VALIDATION_ERROR';
          throw error;
        }
        if (name === undefined && body.phone === undefined && city === undefined &&
            body.district === undefined && body.state === undefined && body.postalCode === undefined) {
          const error = new Error('Provide at least one supported profile field.');
          error.statusCode = 400;
          error.code = 'VALIDATION_ERROR';
          throw error;
        }
        database.transaction((tx) => {
          const userFields = [];
          const userValues = [];
          if (name !== undefined) {
            userFields.push('name_encrypted=?');
            userValues.push(encryptText(name));
            if (req.user.role === 'donor' || req.user.role === 'patient') {
              tx.execute(
                `UPDATE ${req.user.role === 'donor' ? 'donors' : 'patients'} SET full_name_encrypted=?,updated_at=datetime('now') WHERE user_id=?`,
                [encryptText(name), req.user.sub]
              );
            }
          }
          if (body.phone !== undefined) {
            userFields.push('phone_encrypted=?');
            userValues.push(encryptText(body.phone || null));
          }
          if (userFields.length) {
            userFields.push("updated_at=datetime('now')");
            tx.execute(`UPDATE users SET ${userFields.join(',')} WHERE id=?`, [...userValues, req.user.sub]);
          }
          if (req.user.role === 'patient' &&
              [city, body.district, body.state, body.postalCode].some((value) => value !== undefined)) {
            tx.execute(
              `UPDATE patients SET city=COALESCE(?,city),district=COALESCE(?,district),
                 state=COALESCE(?,state),postal_code=COALESCE(?,postal_code),updated_at=datetime('now')
               WHERE user_id=?`,
              [city === undefined ? null : city, body.district || null, body.state || null,
               body.postalCode || null, req.user.sub]
            );
          }
        });
        res.json({ message: 'Profile updated.' });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = authRoutes;
