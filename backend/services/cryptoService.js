'use strict';

const crypto = require('node:crypto');

function getEncryptionKey() {
  const configured = process.env.FIELD_ENCRYPTION_KEY;
  if (configured) {
    const key = Buffer.from(configured, 'base64');
    if (key.length === 32) return key;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FIELD_ENCRYPTION_KEY must be a base64-encoded 32-byte key in production.');
  }
  return crypto.createHash('sha256').update('hemolink-development-field-key').digest();
}

function getLookupKey() {
  return process.env.LOOKUP_HMAC_KEY || 'hemolink-development-lookup-key';
}

function encryptText(value) {
  if (value === null || value === undefined) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join('.');
}

function decryptText(value) {
  if (value === null || value === undefined) return null;
  const parts = String(value).split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid encrypted value.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(parts[1], 'base64'));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
}

function normalizedLookup(value) {
  return crypto.createHmac('sha256', getLookupKey()).update(String(value).trim().toLowerCase()).digest('hex');
}

module.exports = { encryptText, decryptText, normalizedLookup };
