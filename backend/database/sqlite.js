'use strict';

const Database = require('better-sqlite3');

let database;

const directoryFacilitiesSchemaSql = `CREATE TABLE IF NOT EXISTS directory_facilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_dataset TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  facility_type TEXT NOT NULL CHECK(facility_type IN ('hospital','blood_bank')),
  source_date TEXT,
  name TEXT NOT NULL,
  address TEXT,
  city TEXT,
  district TEXT,
  state TEXT NOT NULL,
  postal_code TEXT,
  latitude REAL CHECK(latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK(longitude IS NULL OR longitude BETWEEN -180 AND 180),
  source_record_json_encrypted TEXT NOT NULL,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source_dataset,source_record_id),
  CHECK((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_directory_facilities_search
  ON directory_facilities(facility_type,state,district,city);`;

const migrations = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email_encrypted TEXT NOT NULL,
    email_lookup_hash TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    phone_encrypted TEXT,
    name_encrypted TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('donor','patient','hospital','blood_bank','admin')),
    account_status TEXT NOT NULL DEFAULT 'pending' CHECK(account_status IN ('pending','active','suspended','disabled')),
    email_verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role,account_status);`,

  `CREATE TABLE IF NOT EXISTS donors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name_encrypted TEXT NOT NULL,
    age INTEGER NOT NULL CHECK(age BETWEEN 18 AND 65),
    blood_group TEXT NOT NULL,
    city TEXT NOT NULL,
    district TEXT,
    state TEXT,
    postal_code TEXT,
    approximate_latitude REAL,
    approximate_longitude REAL,
    last_donation_date TEXT,
    eligibility_status TEXT NOT NULL DEFAULT 'unknown',
    availability_status TEXT NOT NULL DEFAULT 'available',
    consent_to_contact INTEGER NOT NULL DEFAULT 0,
    consent_recorded_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_donors_search ON donors(blood_group,availability_status,eligibility_status,state,district,city);`,

  `CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name_encrypted TEXT,
    blood_group TEXT,
    city TEXT,
    district TEXT,
    state TEXT,
    postal_code TEXT,
    date_of_birth_encrypted TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`,

  `CREATE TABLE IF NOT EXISTS hospitals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    registration_number TEXT UNIQUE,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    district TEXT,
    state TEXT NOT NULL,
    postal_code TEXT,
    latitude REAL,
    longitude REAL,
    phone_encrypted TEXT,
    emergency_contact_encrypted TEXT,
    verification_status TEXT NOT NULL DEFAULT 'pending',
    verified_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_hospitals_search ON hospitals(verification_status,state,district,city);`,

  `CREATE TABLE IF NOT EXISTS blood_banks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    license_number TEXT UNIQUE,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    district TEXT,
    state TEXT NOT NULL,
    postal_code TEXT,
    latitude REAL,
    longitude REAL,
    phone_encrypted TEXT,
    emergency_phone_encrypted TEXT,
    verification_status TEXT NOT NULL DEFAULT 'pending',
    verified_at TEXT,
    operating_status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_blood_banks_search ON blood_banks(verification_status,state,district,city);`,

  `CREATE TABLE IF NOT EXISTS blood_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    blood_bank_id INTEGER NOT NULL REFERENCES blood_banks(id) ON DELETE RESTRICT,
    blood_group TEXT NOT NULL,
    component TEXT NOT NULL,
    batch_number TEXT NOT NULL,
    units_available INTEGER NOT NULL DEFAULT 0 CHECK(units_available >= 0),
    expires_on TEXT NOT NULL,
    inventory_status TEXT NOT NULL DEFAULT 'available',
    last_updated_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(blood_bank_id,batch_number)
  );
  CREATE INDEX IF NOT EXISTS idx_inventory_search ON blood_inventory(blood_group,component,inventory_status,expires_on);`,

  `CREATE TABLE IF NOT EXISTS blood_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    patient_id INTEGER REFERENCES patients(id) ON DELETE SET NULL,
    hospital_id INTEGER REFERENCES hospitals(id) ON DELETE SET NULL,
    patient_initials_encrypted TEXT NOT NULL,
    blood_group TEXT NOT NULL,
    component TEXT NOT NULL,
    units_required INTEGER NOT NULL CHECK(units_required BETWEEN 1 AND 1000),
    units_fulfilled INTEGER NOT NULL DEFAULT 0 CHECK(units_fulfilled >= 0),
    hospital_name TEXT NOT NULL,
    city TEXT NOT NULL,
    district TEXT,
    state TEXT,
    latitude REAL,
    longitude REAL,
    clinical_notes_encrypted TEXT,
    urgency TEXT NOT NULL DEFAULT 'routine',
    request_status TEXT NOT NULL DEFAULT 'submitted',
    requested_for TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_requests_search ON blood_requests(request_status,urgency,blood_group,component);`,

  `CREATE TABLE IF NOT EXISTS donations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    donor_id INTEGER NOT NULL REFERENCES donors(id) ON DELETE RESTRICT,
    blood_bank_id INTEGER NOT NULL REFERENCES blood_banks(id) ON DELETE RESTRICT,
    blood_request_id INTEGER REFERENCES blood_requests(id) ON DELETE SET NULL,
    blood_group TEXT NOT NULL,
    component TEXT NOT NULL,
    units INTEGER NOT NULL DEFAULT 1 CHECK(units BETWEEN 1 AND 100),
    donation_status TEXT NOT NULL DEFAULT 'scheduled',
    screening_status TEXT NOT NULL DEFAULT 'pending',
    donated_at TEXT,
    expires_on TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`,

  `CREATE TABLE IF NOT EXISTS donation_camps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organizer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    blood_bank_id INTEGER REFERENCES blood_banks(id) ON DELETE SET NULL,
    organization_name TEXT NOT NULL,
    camp_name TEXT,
    coordinator_email_encrypted TEXT,
    coordinator_email_lookup_hash TEXT,
    address TEXT,
    city TEXT NOT NULL,
    district TEXT,
    state TEXT,
    postal_code TEXT,
    latitude REAL,
    longitude REAL,
    camp_date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    expected_donors INTEGER,
    camp_status TEXT NOT NULL DEFAULT 'proposed',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_camps_search ON donation_camps(camp_status,camp_date,state,district,city);`,

  `CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    donor_id INTEGER NOT NULL REFERENCES donors(id) ON DELETE RESTRICT,
    blood_bank_id INTEGER REFERENCES blood_banks(id) ON DELETE RESTRICT,
    donation_camp_id INTEGER REFERENCES donation_camps(id) ON DELETE RESTRICT,
    appointment_status TEXT NOT NULL DEFAULT 'requested',
    scheduled_at TEXT NOT NULL,
    notes_encrypted TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(donor_id,scheduled_at)
  );`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blood_request_id INTEGER REFERENCES blood_requests(id) ON DELETE SET NULL,
    notification_type TEXT NOT NULL,
    title TEXT NOT NULL,
    message_encrypted TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id,read_at,created_at);`,

  `CREATE TABLE IF NOT EXISTS verification_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uploaded_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    hospital_id INTEGER REFERENCES hospitals(id) ON DELETE CASCADE,
    blood_bank_id INTEGER REFERENCES blood_banks(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    sha256_hash TEXT NOT NULL,
    verification_status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT,
    expires_on TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id INTEGER,
    change_summary TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type,entity_id,created_at);`
  ,
  `ALTER TABLE blood_inventory ADD COLUMN reserved_units INTEGER NOT NULL DEFAULT 0
    CHECK(reserved_units >= 0 AND reserved_units <= units_available);`,
  `CREATE TABLE IF NOT EXISTS inventory_reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    blood_request_id INTEGER NOT NULL REFERENCES blood_requests(id) ON DELETE CASCADE,
    blood_inventory_id INTEGER NOT NULL REFERENCES blood_inventory(id) ON DELETE RESTRICT,
    blood_bank_id INTEGER NOT NULL REFERENCES blood_banks(id) ON DELETE RESTRICT,
    units INTEGER NOT NULL CHECK(units > 0),
    reservation_status TEXT NOT NULL DEFAULT 'reserved'
      CHECK(reservation_status IN ('reserved','dispatched','released')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(blood_request_id,blood_inventory_id)
  );
  CREATE INDEX IF NOT EXISTS idx_reservations_request_status
    ON inventory_reservations(blood_request_id,reservation_status);`,
  `CREATE TABLE IF NOT EXISTS donor_invitations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    donor_id INTEGER NOT NULL REFERENCES donors(id) ON DELETE CASCADE,
    blood_request_id INTEGER REFERENCES blood_requests(id) ON DELETE CASCADE,
    invited_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    invitation_status TEXT NOT NULL DEFAULT 'pending'
      CHECK(invitation_status IN ('pending','accepted','declined','cancelled')),
    message_encrypted TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_donor_invitations_donor_status
    ON donor_invitations(donor_id,invitation_status,created_at);
  CREATE TABLE IF NOT EXISTS camp_registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    donation_camp_id INTEGER NOT NULL REFERENCES donation_camps(id) ON DELETE CASCADE,
    donor_id INTEGER NOT NULL REFERENCES donors(id) ON DELETE CASCADE,
    registration_status TEXT NOT NULL DEFAULT 'registered'
      CHECK(registration_status IN ('registered','cancelled','attended','no_show')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(donation_camp_id,donor_id)
  );
  CREATE TABLE IF NOT EXISTS seed_markers (
    seed_name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`,
  directoryFacilitiesSchemaSql
];

function initialize(dbPath) {
  if (!database) database = new Database(dbPath);
  database.pragma('foreign_keys = ON');
  database.pragma('journal_mode = WAL');
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`);

  const migration = database.transaction(() => {
    for (let index = 0; index < migrations.length; index += 1) {
      const name = `002_full_schema_${index + 1}`;
      const applied = database.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name);
      if (applied) continue;
      database.exec(migrations[index]);
      database.prepare('INSERT INTO schema_migrations(name) VALUES (?)').run(name);
    }
  });
  migration();
  return database;
}

function getDatabase() {
  if (!database) throw new Error('SQLite database is not initialized.');
  return database;
}
function query(sql, params = []) {
  return getDatabase().prepare(sql).all(...params);
}
function execute(sql, params = []) {
  const result = getDatabase().prepare(sql).run(...params);
  return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
}
function transaction(handler) {
  const api = { query, execute };
  return getDatabase().transaction(() => handler(api))();
}
function checkConnection() {
  getDatabase().prepare('SELECT 1 AS database_connected').get();
}
function close() {
  if (database) {
    database.close();
    database = undefined;
  }
}

module.exports = {
  initialize,
  getDatabase,
  query,
  execute,
  transaction,
  checkConnection,
  close,
  directoryFacilitiesSchemaSql
};
