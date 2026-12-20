'use strict';

require('dotenv').config();

const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const sqlite = require('../database/sqlite');
sqlite.initialize(dbPath);
const result = sqlite.getDatabase().prepare(
  "SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
).get();
console.log(JSON.stringify({ status: 'initialized', provider: 'sqlite', path: dbPath, tables: result.count, demonstration: true }, null, 2));
sqlite.close();
