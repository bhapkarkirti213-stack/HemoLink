'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { after, before, test } = require('node:test');
const { createApp } = require('../server');
const sqlite = require('../database/sqlite');
const { encryptText } = require('../services/cryptoService');

let server;
let baseUrl;
let temporaryDirectory;

async function get(route) {
  const response = await fetch(`${baseUrl}${route}`);
  return { response, body: await response.json() };
}

function insertDirectoryRecord(record) {
  sqlite.getDatabase().prepare(
    `INSERT INTO directory_facilities (
      source_dataset,source_record_id,facility_type,source_date,name,address,city,district,
      state,postal_code,latitude,longitude,source_record_json_encrypted
    ) VALUES (
      @sourceDataset,@sourceRecordId,@facilityType,@sourceDate,@name,@address,@city,@district,
      @state,@postalCode,@latitude,@longitude,@sourceRecordJsonEncrypted
    )`
  ).run({
    sourceDataset: record.sourceDataset,
    sourceRecordId: record.sourceRecordId,
    facilityType: record.facilityType,
    sourceDate: record.sourceDate || null,
    name: record.name,
    address: record.address,
    city: record.city,
    district: record.district,
    state: 'Maharashtra',
    postalCode: record.postalCode,
    latitude: null,
    longitude: null,
    sourceRecordJsonEncrypted: encryptText(JSON.stringify({ privateContact: 'not exposed' }))
  });
}

before(async () => {
  temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'hemolink-directory-'));
  sqlite.initialize(path.join(temporaryDirectory, 'directory.sqlite'));
  insertDirectoryRecord({
    sourceDataset: 'hospital_directory',
    sourceRecordId: 'H-1',
    facilityType: 'hospital',
    name: 'Pune General Hospital',
    address: '1 Main Road',
    city: 'Pune',
    district: 'Pune',
    postalCode: '411001'
  });
  insertDirectoryRecord({
    sourceDataset: 'hospital_directory',
    sourceRecordId: 'H-2',
    facilityType: 'hospital',
    name: 'Mumbai Medical Centre',
    address: '2 Harbour Road',
    city: 'Mumbai',
    district: 'Mumbai',
    postalCode: '400001'
  });
  insertDirectoryRecord({
    sourceDataset: 'blood_bank_directory_2015',
    sourceRecordId: 'B-1',
    facilityType: 'blood_bank',
    sourceDate: '2015-09',
    name: 'Pune Blood Centre',
    address: '3 Central Road',
    city: 'Pune',
    district: 'Pune',
    postalCode: '411002'
  });
  insertDirectoryRecord({
    sourceDataset: 'blood_bank_directory_2015',
    sourceRecordId: 'B-2',
    facilityType: 'blood_bank',
    sourceDate: '2015-09',
    name: 'Mumbai District Blood Bank',
    address: '4 West Road',
    city: 'Mumbai',
    district: 'Mumbai',
    postalCode: '400002'
  });

  const database = {
    provider: 'sqlite',
    query: sqlite.query,
    execute: sqlite.execute,
    transaction: sqlite.transaction,
    checkConnection: sqlite.checkConnection,
    close: sqlite.close
  };
  const app = createApp({
    database,
    allowedOrigins: [],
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
  sqlite.close();
  if (temporaryDirectory && fs.existsSync(temporaryDirectory)) {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test('hospital directory API applies organization and location filters', async () => {
  const { response, body } = await get(
    '/api/directory/hospitals?state=maharashtra&district=pune&city=pune&query=general'
  );
  assert.equal(response.status, 200);
  assert.equal(body.pagination.total, 1);
  assert.equal(body.data[0].name, 'Pune General Hospital');
  assert.equal(body.data[0].sourceInfo.dataset, 'hospital_directory');
  assert.equal(body.data[0].sourceInfo.sourceDate, null);
  assert.equal(body.sourceInfo.verification, 'not_independently_verified');
  assert.equal('sourceRecordJsonEncrypted' in body.data[0], false);
});

test('blood bank directory API returns source date and unconfirmed availability', async () => {
  const { response, body } = await get(
    '/api/directory/blood-banks?city=pune&postalCode=411002&query=blood'
  );
  assert.equal(response.status, 200);
  assert.equal(body.pagination.total, 1);
  assert.equal(body.data[0].sourceInfo.sourceDate, '2015-09');
  assert.equal(body.data[0].sourceInfo.historical, true);
  assert.equal(body.data[0].bloodAvailability.status, 'unconfirmed');
  assert.match(body.data[0].bloodAvailability.message, /unconfirmed/i);
});

test('directory API paginates results and rejects invalid limits', async () => {
  const firstPage = await get('/api/directory/blood-banks?limit=1&offset=0');
  const secondPage = await get('/api/directory/blood-banks?limit=1&offset=1');
  assert.equal(firstPage.response.status, 200);
  assert.equal(secondPage.response.status, 200);
  assert.equal(firstPage.body.pagination.total, 2);
  assert.notEqual(firstPage.body.data[0].id, secondPage.body.data[0].id);

  const invalid = await get('/api/directory/hospitals?limit=0');
  assert.equal(invalid.response.status, 400);
});

test('existing nearby pages are wired to directory endpoints and show source caveats', async () => {
  const hospitals = await fetch(`${baseUrl}/blood360_nearby_hospitals/code.html`);
  const hospitalsHtml = await hospitals.text();
  assert.equal(hospitals.status, 200);
  assert.match(hospitalsHtml, /directoryHospitals/);
  assert.match(hospitalsHtml, /not independently verified/i);
  assert.match(hospitals.headers.get('content-security-policy'), /cdn\.tailwindcss\.com/);
  assert.ok(hospitalsHtml.indexOf('<script src="../api.js"></script>') < hospitalsHtml.indexOf('window.Blood360Api.directoryHospitals'));
  for (const [, source] of hospitalsHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (source.trim()) assert.doesNotThrow(() => new vm.Script(source));
  }

  const bloodBanks = await fetch(`${baseUrl}/blood360_nearby_blood_banks/code.html`);
  const bloodBanksHtml = await bloodBanks.text();
  assert.equal(bloodBanks.status, 200);
  assert.match(bloodBanksHtml, /directoryBloodBanks/);
  assert.match(bloodBanksHtml, /availability is unconfirmed/i);
  assert.match(bloodBanks.headers.get('content-security-policy'), /cdn\.tailwindcss\.com/);
  assert.ok(bloodBanksHtml.indexOf('<script src="../api.js"></script>') < bloodBanksHtml.indexOf('window.Blood360Api.directoryBloodBanks'));
  for (const [, source] of bloodBanksHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (source.trim()) assert.doesNotThrow(() => new vm.Script(source));
  }

  assert.equal(sqlite.getDatabase().prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  assert.equal(sqlite.getDatabase().prepare('SELECT COUNT(*) AS count FROM hospitals').get().count, 0);
  assert.equal(sqlite.getDatabase().prepare('SELECT COUNT(*) AS count FROM blood_banks').get().count, 0);
  assert.equal(sqlite.getDatabase().prepare('SELECT COUNT(*) AS count FROM blood_inventory').get().count, 0);

  const homePage = await fetch(`${baseUrl}/blood360_home_main_dashboard/code.html`);
  assert.equal(homePage.status, 200);
  const homeScriptPolicy = homePage.headers.get('content-security-policy')
    .split(';')
    .find((directive) => directive.trim().startsWith('script-src '));
  assert.equal(homeScriptPolicy, "script-src 'self'");
});
