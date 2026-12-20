'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const bcrypt = require('bcryptjs');
const { createApp } = require('../server');
const sqlite = require('../database/sqlite');
const { encryptText, normalizedLookup } = require('../services/cryptoService');

let server;
let baseUrl;
let database;
let databasePath;
let temporaryDirectory;

async function post(route, body, cookie) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });
  return { response, body: await response.json() };
}

async function patch(route, body, cookie) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(body)
  });
  return { response, body: await response.json() };
}

async function login(email, password, expectedRole) {
  const result = await post('/api/auth/login', { email, password });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.user.role, expectedRole);
  const cookie = result.response.headers.get('set-cookie').split(';')[0];
  return { cookie, user: result.body.user };
}

before(async () => {
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'hemolink-workflow-'));
  databasePath = path.join(temporaryDirectory, 'workflows.sqlite');
  sqlite.initialize(databasePath);
  database = {
    provider: 'sqlite',
    query: sqlite.query,
    execute: sqlite.execute,
    transaction: sqlite.transaction,
    checkConnection: sqlite.checkConnection,
    close: sqlite.close
  };
  const app = createApp({
    database,
    allowedOrigins: ['http://127.0.0.1:5500'],
    apiRateLimiter: (req, res, next) => next()
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  if (database) database.close();
  if (temporaryDirectory && fs.existsSync(temporaryDirectory)) {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test('SQLite-backed roles complete request, invitation, appointment and camp workflows', async () => {
  const anonymousDashboard = await fetch(`${baseUrl}/api/dashboard`);
  assert.equal(anonymousDashboard.status, 401);

  const blockedAdminRegistration = await post('/api/auth/register', {
    name: 'Public Admin Attempt',
    email: 'public-admin@example.test',
    password: 'DevelopmentPass123!',
    role: 'admin'
  });
  assert.equal(blockedAdminRegistration.response.status, 400);

  const hospitalRegistration = await post('/api/auth/register', {
    name: 'Test Hospital',
    email: 'hospital@example.test',
    password: 'DevelopmentPass123!',
    role: 'hospital',
    registrationNumber: 'TEST-HOSP-1',
    address: '1 Test Road',
    city: 'Pune',
    state: 'Maharashtra'
  });
  assert.equal(hospitalRegistration.response.status, 201);

  const bankRegistration = await post('/api/auth/register', {
    name: 'Test Blood Bank',
    email: 'bank@example.test',
    password: 'DevelopmentPass123!',
    role: 'blood_bank',
    licenseNumber: 'TEST-BANK-1',
    address: '2 Test Road',
    city: 'Pune',
    state: 'Maharashtra'
  });
  assert.equal(bankRegistration.response.status, 201);

  const donorRegistration = await post('/api/auth/register', {
    name: 'Test Donor',
    email: 'donor@example.test',
    password: 'DevelopmentPass123!',
    role: 'donor',
    bloodGroup: 'O+',
    age: 25,
    city: 'Pune',
    consentToContact: true
  });
  assert.equal(donorRegistration.response.status, 201);
  const duplicate = await post('/api/auth/register', {
    name: 'Duplicate',
    email: 'DONOR@example.test',
    password: 'DevelopmentPass123!',
    role: 'donor',
    bloodGroup: 'O+',
    age: 25,
    city: 'Pune'
  });
  assert.equal(duplicate.response.status, 409);

  const patientRegistration = await post('/api/auth/register', {
    name: 'Test Patient',
    email: 'patient@example.test',
    password: 'DevelopmentPass123!',
    role: 'patient',
    bloodGroup: 'O+',
    city: 'Pune'
  });
  assert.equal(patientRegistration.response.status, 201);

  const adminPassword = 'DevelopmentPass123!';
  const adminHash = await bcrypt.hash(adminPassword, 10);
  database.execute(
    `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,name_encrypted,role,account_status)
     VALUES (?,?,?,?, 'admin','active')`,
    [encryptText('admin@example.test'), normalizedLookup('admin@example.test'), adminHash, encryptText('Test Admin')]
  );
  const admin = await login('admin@example.test', adminPassword, 'admin');
  const hospital = await login('hospital@example.test', 'DevelopmentPass123!', 'hospital');
  const bank = await login('bank@example.test', 'DevelopmentPass123!', 'blood_bank');
  const donor = await login('donor@example.test', 'DevelopmentPass123!', 'donor');
  const patient = await login('patient@example.test', 'DevelopmentPass123!', 'patient');

  const hospitalId = database.query("SELECT id FROM hospitals WHERE registration_number='TEST-HOSP-1'")[0].id;
  const bankId = database.query("SELECT id FROM blood_banks WHERE license_number='TEST-BANK-1'")[0].id;
  const verified = await patch('/api/admin/verify', {
    organizationType: 'hospital',
    organizationId: hospitalId,
    status: 'verified'
  }, admin.cookie);
  assert.equal(verified.response.status, 200);
  const verifiedBank = await patch('/api/admin/verify', {
    organizationType: 'blood_bank',
    organizationId: bankId,
    status: 'verified'
  }, admin.cookie);
  assert.equal(verifiedBank.response.status, 200);

  const stock = await post('/api/inventory', {
    bloodGroup: 'O+',
    component: 'PRBC',
    unitsAvailable: 2,
    batchNumber: 'TEST-BATCH-1',
    expiryDate: '2027-12-31'
  }, bank.cookie);
  assert.equal(stock.response.status, 201);

  const request = await post('/api/requests', {
    patientInitials: 'T.P.',
    bloodGroup: 'O+',
    component: 'PRBC',
    unitsRequired: 2,
    hospitalName: 'Test Hospital',
    city: 'Pune',
    urgency: 'emergency'
  }, hospital.cookie);
  assert.equal(request.response.status, 201);
  const requestId = request.body.id;
  const bankNotice = await fetch(`${baseUrl}/api/notifications`, { headers: { Cookie: bank.cookie } });
  assert.equal(bankNotice.status, 200);
  assert.ok((await bankNotice.json()).data.some((notice) => notice.title === 'Matching blood request'));

  for (const status of ['under_review', 'notified', 'accepted']) {
    const updated = await patch(`/api/requests/${requestId}/status`, { status }, bank.cookie);
    assert.equal(updated.response.status, 200, JSON.stringify(updated.body));
  }
  const freeInventory = await post('/api/inventory/search', {
    bloodGroup: 'O+',
    component: 'PRBC',
    city: 'Pune'
  });
  assert.equal(freeInventory.response.status, 200);
  assert.equal(freeInventory.body.data.length, 0);

  const hospitalCannotDispatch = await patch(`/api/requests/${requestId}/status`, { status: 'dispatched' }, hospital.cookie);
  assert.equal(hospitalCannotDispatch.response.status, 403);
  const dispatched = await patch(`/api/requests/${requestId}/status`, { status: 'dispatched' }, bank.cookie);
  assert.equal(dispatched.response.status, 200);
  const fulfilled = await patch(`/api/requests/${requestId}/status`, { status: 'fulfilled' }, bank.cookie);
  assert.equal(fulfilled.response.status, 200);
  assert.equal(database.query('SELECT units_available,reserved_units FROM blood_inventory WHERE id=?', [stock.body.id])[0].units_available, 0);

  const donorRow = database.query("SELECT id FROM donors WHERE user_id=?", [donor.user.id])[0];
  const invitation = await post(`/api/donors/${donorRow.id}/invitations`, {
    bloodRequestId: requestId
  }, bank.cookie);
  assert.equal(invitation.response.status, 201);
  const search = await post('/api/donors/search', { bloodGroup: 'O+', city: 'Pune' });
  assert.equal(search.response.status, 200);
  assert.ok(search.body.data.some((row) => row.id === donorRow.id));
  assert.equal(JSON.stringify(search.body).includes('donor@example.test'), false);

  const camp = await post('/api/camps', {
    organizationName: 'Test Community',
    campName: 'Test Donation Camp',
    city: 'Pune',
    campDate: new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10),
    expectedDonors: 1
  }, bank.cookie);
  assert.equal(camp.response.status, 201);
  database.execute("UPDATE donation_camps SET camp_status='approved' WHERE id=?", [camp.body.id]);
  const registered = await post(`/api/camps/${camp.body.id}/register`, {}, donor.cookie);
  assert.equal(registered.response.status, 201);
  const duplicateCampRegistration = await post(`/api/camps/${camp.body.id}/register`, {}, donor.cookie);
  assert.equal(duplicateCampRegistration.response.status, 409);

  const appointment = await post('/api/appointments', {
    bloodBankId: bankId,
    scheduledAt: new Date(Date.now() + 86400000 * 2).toISOString()
  }, donor.cookie);
  assert.equal(appointment.response.status, 201);

  const profile = await patch('/api/auth/profile', { name: 'Updated Patient', city: 'Nashik' }, patient.cookie);
  assert.equal(profile.response.status, 200);
  const dashboard = await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: patient.cookie } });
  assert.equal(dashboard.status, 200);

  const disabled = await patch(`/api/admin/users/${patient.user.id}/status`, { status: 'suspended' }, admin.cookie);
  assert.equal(disabled.response.status, 200);
  const revokedAccess = await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: patient.cookie } });
  assert.equal(revokedAccess.status, 403);

  database.close();
  sqlite.initialize(databasePath);
  assert.equal(sqlite.query('SELECT COUNT(*) AS count FROM blood_requests')[0].count, 1);
  assert.equal(sqlite.query('SELECT COUNT(*) AS count FROM camp_registrations')[0].count, 1);
  assert.equal(sqlite.query('SELECT COUNT(*) AS count FROM appointments')[0].count, 1);
  assert.equal(sqlite.getDatabase().pragma('foreign_keys', { simple: true }), 1);
});
