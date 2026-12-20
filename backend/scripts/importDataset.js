'use strict';

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('csv-parse/sync');
const ExcelJS = require('exceljs');
const sqlite = require('../database/sqlite');

const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const components = ['Whole Blood', 'PRBC', 'FFP', 'RDP', 'SDP', 'Cryoprecipitate', 'Platelets'];

async function readRows(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.csv') {
    return parse(fs.readFileSync(filePath, 'utf8'), { columns: true, skip_empty_lines: true, trim: true });
  }
  if (extension === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const headers = sheet.getRow(1).values.slice(1).map((value) => String(value).trim());
    return sheet.getRows(2, sheet.rowCount - 1).map((row) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = row.getCell(index + 1).value?.text || row.getCell(index + 1).value || null;
      });
      return record;
    });
  }
  throw new Error('Supported input formats are CSV and XLSX. Convert legacy XLS files to XLSX first.');
}

async function main() {
  const fileArg = process.argv[2];
  if (!fileArg) {
    throw new Error('Usage: npm.cmd run import:dataset -- <file.csv|file.xlsx> [--apply]');
  }
  const filePath = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(filePath)) throw new Error(`File not found: ${filePath}`);
  const apply = process.argv.includes('--apply');
  const rows = await readRows(filePath);
  const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  sqlite.initialize(dbPath);
  const db = sqlite.getDatabase();
  const report = { file: filePath, mode: apply ? 'apply' : 'dry-run', totalRows: rows.length, validRows: 0, duplicates: 0, errors: [] };

  const insert = db.prepare(
    `INSERT OR IGNORE INTO blood_inventory(blood_bank_id,blood_group,component,batch_number,units_available,expires_on,inventory_status)
     VALUES (?,?,?,?,?,?,?)`
  );
  const seen = new Set();
  const importTransaction = db.transaction(() => {
    rows.forEach((row, index) => {
      const bloodBankId = Number(row.bloodBankId || row.blood_bank_id);
      const bloodGroup = row.bloodGroup || row.blood_group;
      const component = row.component;
      const batchNumber = String(row.batchNumber || row.batch_number || '').trim();
      const unitsValue = row.unitsAvailable === undefined ? row.units_available : row.unitsAvailable;
      const units = Number(unitsValue);
      const expiresOn = row.expiryDate || row.expires_on;
      const errors = [];
      if (!Number.isInteger(bloodBankId) || !db.prepare('SELECT id FROM blood_banks WHERE id=?').get(bloodBankId)) errors.push('Unknown bloodBankId');
      if (!bloodGroups.includes(bloodGroup)) errors.push('Unsupported bloodGroup');
      if (!components.includes(component)) errors.push('Unsupported component');
      if (!batchNumber) errors.push('Missing batchNumber');
      if (unitsValue === undefined || unitsValue === null || String(unitsValue).trim() === '') {
        errors.push('Missing unitsAvailable');
      } else if (!Number.isInteger(units) || units < 0) {
        errors.push('unitsAvailable must be a non-negative integer');
      }
      const expiry = String(expiresOn || '');
      const parsedExpiry = new Date(`${expiry}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
          Number.isNaN(parsedExpiry.getTime()) || parsedExpiry.toISOString().slice(0, 10) !== expiry) {
        errors.push('expiryDate must be a real calendar date in YYYY-MM-DD format');
      }
      const duplicateKey = `${bloodBankId}:${batchNumber}`;
      const duplicateInFile = seen.has(duplicateKey);
      if (batchNumber) seen.add(duplicateKey);
      if (duplicateInFile || (batchNumber && db.prepare(
        'SELECT id FROM blood_inventory WHERE blood_bank_id=? AND batch_number=?'
      ).get(bloodBankId, batchNumber))) {
        report.duplicates += 1;
        errors.push('Duplicate bank and batch number');
      }
      if (errors.length) {
        report.errors.push({ row: index + 2, errors });
        return;
      }
      report.validRows += 1;
      if (apply) {
        insert.run(bloodBankId, bloodGroup, component, batchNumber, units, expiresOn, units === 0 ? 'unavailable' : 'available');
      }
    });
  });
  importTransaction();
  sqlite.close();
  console.log(JSON.stringify(report, null, 2));
  if (!apply) {
    console.log('Dry run only. Re-run with --apply to persist valid inventory rows.');
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
