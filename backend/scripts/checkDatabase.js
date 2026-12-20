'use strict';

require('dotenv').config();

const path = require('node:path');
const fs = require('node:fs');
const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
const sqlite = require('../database/sqlite');
if (!fs.existsSync(dbPath)) {
  console.error('SQLite database does not exist. Run npm.cmd run db:init.');
  process.exit(1);
}
sqlite.initialize(dbPath);
sqlite.checkConnection();
const required = [
  'users', 'donors', 'patients', 'hospitals', 'blood_banks', 'blood_inventory',
  'blood_requests', 'donations', 'appointments', 'donation_camps', 'notifications',
  'verification_documents', 'audit_logs', 'inventory_reservations',
  'donor_invitations', 'camp_registrations', 'seed_markers', 'directory_facilities'
];
const missing = required.filter((table) => !sqlite.getDatabase().prepare(
  "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
).get(table));
if (missing.length) {
  console.error(`Missing tables: ${missing.join(', ')}`);
  sqlite.close();
  process.exit(1);
}
const foreignKeysEnabled = sqlite.getDatabase().pragma('foreign_keys', { simple: true }) === 1;
const foreignKeyErrors = sqlite.getDatabase().pragma('foreign_key_check');
const integrity = sqlite.getDatabase().pragma('quick_check', { simple: true });
if (!foreignKeysEnabled || foreignKeyErrors.length || integrity !== 'ok') {
  console.error(JSON.stringify({ foreignKeysEnabled, foreignKeyErrors, integrity }, null, 2));
  sqlite.close();
  process.exit(1);
}
console.log(JSON.stringify({
  status: 'ok',
  provider: 'sqlite',
  path: dbPath,
  requiredTables: required.length,
  missingTables: [],
  foreignKeysEnabled,
  integrity,
  demonstration: true
}, null, 2));
sqlite.close();
