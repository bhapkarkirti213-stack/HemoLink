'use strict';

require('dotenv').config();

const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
const { initialize, getDatabase, close } = require('../database/sqlite');
const { encryptText, normalizedLookup } = require('../services/cryptoService');

async function createAdmin() {
  const email = String(process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.INITIAL_ADMIN_PASSWORD || '');
  if (!email || !email.includes('@') || password.length < 12) {
    throw new Error('Set INITIAL_ADMIN_EMAIL and a 12-character INITIAL_ADMIN_PASSWORD before running this script.');
  }
  const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  initialize(dbPath);
  const lookup = normalizedLookup(email);
  const existing = getDatabase().prepare('SELECT id FROM users WHERE email_lookup_hash=?').get(lookup);
  if (existing) {
    console.log('Administrator account already exists.');
    close();
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const result = getDatabase().prepare(
    `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,name_encrypted,role,account_status,email_verified_at)
     VALUES (?, ?, ?, ?, 'admin', 'active', datetime('now'))`
  ).run(encryptText(email), lookup, passwordHash, encryptText('Demo Administrator'));
  getDatabase().prepare(
    `INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,change_summary)
     VALUES (?, 'initialize_admin', 'user', ?, ?)`
  ).run(result.lastInsertRowid, result.lastInsertRowid, JSON.stringify({ role: 'admin', source: 'environment-script' }));
  console.log(`Demonstration administrator initialized for ${email}.`);
  close();
}

createAdmin().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
