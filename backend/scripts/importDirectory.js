'use strict';

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { parse } = require('csv-parse/sync');
const sqlite = require('../database/sqlite');
const { encryptText } = require('../services/cryptoService');

const ROOT = path.resolve(__dirname, '../..');
const INPUTS = [
  {
    file: path.join(ROOT, 'datasets/processed/maharashtra_blood_banks.csv'),
    sourceDataset: 'blood_bank_directory_2015',
    sourceDate: '2015-09',
    facilityType: 'blood_bank',
    idColumn: 'id',
    nameColumn: 'h_name',
    addressColumn: 'address',
    cityColumn: 'city',
    districtColumn: 'district',
    stateColumn: 'state',
    postalCodeColumn: 'pincode',
    latitudeColumn: 'latitude',
    longitudeColumn: 'longitude'
  },
  {
    file: path.join(ROOT, 'datasets/processed/maharashtra_hospitals.csv'),
    sourceDataset: 'hospital_directory',
    sourceDate: null,
    facilityType: 'hospital',
    idColumn: 'Sr_No',
    nameColumn: 'Hospital_Name',
    addressColumn: 'Address_Original_First_Line',
    cityColumn: 'Town',
    districtColumn: 'District',
    stateColumn: 'State',
    postalCodeColumn: 'Pincode',
    coordinatesColumn: 'Location_Coordinates'
  }
];

const INSERT_SQL = `INSERT OR IGNORE INTO directory_facilities (
  source_dataset,source_record_id,facility_type,source_date,name,address,city,district,
  state,postal_code,latitude,longitude,source_record_json_encrypted
) VALUES (
  @sourceDataset,@sourceRecordId,@facilityType,@sourceDate,@name,@address,@city,@district,
  @state,@postalCode,@latitude,@longitude,@sourceRecordJsonEncrypted
)`;

function nullable(value, zeroIsMissing = false) {
  const text = String(value ?? '').trim();
  if (!text || ['na', 'n/a', 'nan', 'none', 'null'].includes(text.toLowerCase())) return null;
  if (zeroIsMissing && text === '0') return null;
  return text;
}

function parseCoordinate(value, minimum, maximum, context) {
  if (!value) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < minimum || number > maximum) {
    throw new Error(`${context}: invalid coordinate ${JSON.stringify(value)}`);
  }
  return number;
}

function mapRecord(input, row, rowNumber) {
  const context = `${input.file} row ${rowNumber}`;
  const sourceRecordId = nullable(row[input.idColumn]);
  const name = nullable(row[input.nameColumn]);
  const state = nullable(row[input.stateColumn]);
  if (!sourceRecordId) throw new Error(`${context}: missing source identifier ${input.idColumn}`);
  if (!name) throw new Error(`${context}: missing facility name ${input.nameColumn}`);
  if (!state || state.toLowerCase() !== 'maharashtra') {
    throw new Error(`${context}: state is not Maharashtra`);
  }

  let latitude = null;
  let longitude = null;
  if (input.coordinatesColumn) {
    const coordinates = nullable(row[input.coordinatesColumn]);
    if (coordinates) {
      const parts = coordinates.split(',').map((part) => part.trim());
      if (parts.length !== 2) throw new Error(`${context}: malformed coordinate pair`);
      latitude = parseCoordinate(parts[0], -90, 90, context);
      longitude = parseCoordinate(parts[1], -180, 180, context);
      if (latitude === null || longitude === null) {
        throw new Error(`${context}: incomplete coordinate pair`);
      }
    }
  } else {
    latitude = parseCoordinate(nullable(row[input.latitudeColumn]), -90, 90, context);
    longitude = parseCoordinate(nullable(row[input.longitudeColumn]), -180, 180, context);
    if ((latitude === null) !== (longitude === null)) {
      throw new Error(`${context}: incomplete coordinate pair`);
    }
  }

  const sourceRecordJsonEncrypted = encryptText(JSON.stringify(row));
  if (!sourceRecordJsonEncrypted) {
    throw new Error(`${context}: failed to encrypt source record`);
  }

  return {
    sourceDataset: input.sourceDataset,
    sourceRecordId,
    facilityType: input.facilityType,
    sourceDate: input.sourceDate,
    name,
    address: nullable(row[input.addressColumn], true),
    city: nullable(row[input.cityColumn], true),
    district: nullable(row[input.districtColumn], true),
    state,
    postalCode: nullable(row[input.postalCodeColumn], true),
    latitude,
    longitude,
    sourceRecordJsonEncrypted
  };
}

function readInput(input) {
  if (!fs.existsSync(input.file)) throw new Error(`Dataset not found: ${input.file}`);
  const content = fs.readFileSync(input.file, 'utf8');
  const rows = parse(content, {
    bom: true,
    columns: true,
    skip_empty_lines: true,
    trim: true
  });
  if (!rows.length) throw new Error(`Dataset has no records: ${input.file}`);

  const seen = new Map();
  const records = [];
  let duplicatesInFile = 0;
  rows.forEach((row, index) => {
    const record = mapRecord(input, row, index + 2);
    const existing = seen.get(record.sourceRecordId);
    if (existing) {
      if (JSON.stringify(existing.row) !== JSON.stringify(row)) {
        throw new Error(`${input.file} row ${index + 2}: conflicting duplicate source ID ${record.sourceRecordId}`);
      }
      duplicatesInFile += 1;
      return;
    }
    seen.set(record.sourceRecordId, { row, record });
    records.push(record);
  });

  return { input, rows: rows.length, duplicatesInFile, records };
}

function loadExistingKeys(dbPath, sourceDatasets) {
  const connection = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const tableExists = connection.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='directory_facilities'"
    ).get();
    if (!tableExists) return new Set();
    const placeholders = sourceDatasets.map(() => '?').join(',');
    return new Set(connection.prepare(
      `SELECT source_dataset,source_record_id FROM directory_facilities
       WHERE source_dataset IN (${placeholders})`
    ).all(...sourceDatasets).map((row) => `${row.source_dataset}:${row.source_record_id}`));
  } finally {
    connection.close();
  }
}

function insertRecords(db, datasets, existingKeys) {
  const insert = db.prepare(INSERT_SQL);
  let inserted = 0;
  let duplicates = 0;
  const transaction = db.transaction(() => {
    for (const dataset of datasets) {
      for (const record of dataset.records) {
        const key = `${record.sourceDataset}:${record.sourceRecordId}`;
        if (existingKeys.has(key)) {
          duplicates += 1;
          continue;
        }
        const result = insert.run(record);
        if (result.changes === 1) {
          inserted += 1;
          existingKeys.add(key);
        } else {
          duplicates += 1;
        }
      }
    }
  });
  transaction();
  return { inserted, duplicates };
}

function main() {
  const apply = process.argv.includes('--apply');
  const dbPath = path.resolve(ROOT, process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
  const datasets = INPUTS.map(readInput);
  const sourceDatasets = datasets.map((dataset) => dataset.input.sourceDataset);
  const existingKeys = loadExistingKeys(dbPath, sourceDatasets);

  const validationDb = new Database(':memory:');
  try {
    validationDb.exec(sqlite.directoryFacilitiesSchemaSql);
    const validation = insertRecords(validationDb, datasets, new Set(existingKeys));
    const integrity = validationDb.pragma('quick_check', { simple: true });
    if (integrity !== 'ok') throw new Error(`Dry-run validation database failed: ${integrity}`);
    if (!apply) {
      console.log(JSON.stringify({
        mode: 'dry-run',
        database: dbPath,
        targetTable: 'directory_facilities',
        validatedRecords: datasets.map((dataset) => ({
          sourceDataset: dataset.input.sourceDataset,
          facilityType: dataset.input.facilityType,
          records: dataset.rows,
          duplicateSourceRows: dataset.duplicatesInFile
        })),
        liveExistingRecords: existingKeys.size,
        wouldInsert: validation.inserted,
        wouldSkipAsDuplicates: validation.duplicates,
        validationDatabaseIntegrity: integrity,
        liveDatabaseChanged: false,
        syntheticTablesChanged: false
      }, null, 2));
      return;
    }
  } finally {
    validationDb.close();
  }

  sqlite.initialize(dbPath);
  const db = sqlite.getDatabase();
  try {
    const applied = insertRecords(db, datasets, existingKeys);
    const importedBySource = sourceDatasets.map((sourceDataset) => ({
      sourceDataset,
      records: db.prepare(
        'SELECT COUNT(*) AS count FROM directory_facilities WHERE source_dataset=?'
      ).get(sourceDataset).count
    }));
    console.log(JSON.stringify({
      mode: 'apply',
      database: dbPath,
      targetTable: 'directory_facilities',
      validatedRecords: datasets.map((dataset) => ({
        sourceDataset: dataset.input.sourceDataset,
        facilityType: dataset.input.facilityType,
        records: dataset.rows,
        duplicateSourceRows: dataset.duplicatesInFile
      })),
      inserted: applied.inserted,
      skippedAsDuplicates: applied.duplicates,
      importedBySource
    }, null, 2));
  } finally {
    sqlite.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
