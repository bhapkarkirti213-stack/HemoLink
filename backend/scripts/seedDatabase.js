'use strict';

require('dotenv').config();

const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');
const sqlite = require('../database/sqlite');
const { encryptText, normalizedLookup } = require('../services/cryptoService');

const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
sqlite.initialize(dbPath);
const db = sqlite.getDatabase();

const locations = [
  { city: 'Pune', district: 'Pune', state: 'Maharashtra', lat: 18.5204, lon: 73.8567 },
  { city: 'Mumbai', district: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lon: 72.8777 },
  { city: 'Nashik', district: 'Nashik', state: 'Maharashtra', lat: 19.9975, lon: 73.7898 },
  { city: 'Nagpur', district: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lon: 79.0882 },
  { city: 'Ahilyanagar', district: 'Ahilyanagar', state: 'Maharashtra', lat: 19.0952, lon: 74.7496 },
  { city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar', state: 'Maharashtra', lat: 19.8762, lon: 75.3433 }
];
const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const components = ['Whole Blood', 'PRBC', 'FFP', 'Platelets', 'RDP', 'SDP', 'Cryoprecipitate'];

async function run() {
  if (db.prepare("SELECT 1 FROM seed_markers WHERE seed_name='maharashtra-demo-v1'").get()) {
    const patientEmail = 'synthetic.patient@demo.hemolink.example';
    if (!db.prepare('SELECT id FROM users WHERE email_lookup_hash=?').get(normalizedLookup(patientEmail))) {
      const passwordHash = await bcrypt.hash('DemoPassword123!', 10);
      db.transaction(() => {
        const userId = db.prepare(
          `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,name_encrypted,role,account_status,email_verified_at)
           VALUES (?,?,?,?, 'patient','active',datetime('now'))`
        ).run(encryptText(patientEmail), normalizedLookup(patientEmail), passwordHash, encryptText('Fictional Patient 1')).lastInsertRowid;
        db.prepare(
          `INSERT INTO patients(user_id,full_name_encrypted,blood_group,city,district,state)
           VALUES (?,?,?,?,?,?)`
        ).run(userId, encryptText('Fictional Patient 1'), 'O+', 'Pune', 'Pune', 'Maharashtra');
      })();
    }
    console.log(JSON.stringify({ status: 'already_seeded', demonstration: true, message: 'Synthetic demo dataset already exists; rerun did not duplicate records.' }, null, 2));
    sqlite.close();
    return;
  }

  const passwordHash = await bcrypt.hash('DemoPassword123!', 10);
  const seed = db.transaction(() => {
    const bankIds = [];
    const hospitalIds = [];

    for (let index = 1; index <= 75; index += 1) {
      const location = locations[index % locations.length];
      const email = `synthetic.bank${index}@demo.hemolink.example`;
      let user = db.prepare('SELECT id FROM users WHERE email_lookup_hash=?').get(normalizedLookup(email));
      let userId;
      if (user) {
        userId = user.id;
      } else {
        userId = db.prepare(
          `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,name_encrypted,role,account_status,email_verified_at)
           VALUES (?,?,?,?, 'blood_bank','active',datetime('now'))`
        ).run(encryptText(email), normalizedLookup(email), passwordHash, encryptText(`Fictional Blood Bank ${index}`)).lastInsertRowid;
      }
      const bank = db.prepare(
        `INSERT OR IGNORE INTO blood_banks(owner_user_id,name,license_number,address,city,district,state,postal_code,latitude,longitude,verification_status,verified_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,'verified',datetime('now'))`
      ).run(userId, `Fictional Blood Bank ${index}`, `DEMO-BB-${String(index).padStart(4, '0')}`,
        `Demonstration Address ${index}`, location.city, location.district, location.state,
        String(411000 + index), location.lat + (index % 7) * 0.01, location.lon + (index % 5) * 0.01);
      const bankRow = db.prepare('SELECT id FROM blood_banks WHERE owner_user_id=?').get(userId);
      bankIds.push(bankRow.id);
    }

    for (let index = 1; index <= 50; index += 1) {
      const location = locations[index % locations.length];
      const email = `synthetic.hospital${index}@demo.hemolink.example`;
      let user = db.prepare('SELECT id FROM users WHERE email_lookup_hash=?').get(normalizedLookup(email));
      let userId;
      if (user) {
        userId = user.id;
      } else {
        userId = db.prepare(
          `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,name_encrypted,role,account_status,email_verified_at)
           VALUES (?,?,?,?, 'hospital','active',datetime('now'))`
        ).run(encryptText(email), normalizedLookup(email), passwordHash, encryptText(`Fictional Hospital ${index}`)).lastInsertRowid;
      }
      db.prepare(
        `INSERT OR IGNORE INTO hospitals(owner_user_id,name,registration_number,address,city,district,state,postal_code,latitude,longitude,verification_status,verified_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,'verified',datetime('now'))`
      ).run(userId, `Fictional Hospital ${index}`, `DEMO-HOSP-${String(index).padStart(4, '0')}`,
        `Demonstration Medical Road ${index}`, location.city, location.district, location.state,
        String(411100 + index), location.lat - (index % 6) * 0.01, location.lon - (index % 4) * 0.01);
      hospitalIds.push(db.prepare('SELECT id FROM hospitals WHERE owner_user_id=?').get(userId).id);
    }

    const patientEmail = 'synthetic.patient@demo.hemolink.example';
    const patientUserId = db.prepare(
      `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,name_encrypted,role,account_status,email_verified_at)
       VALUES (?,?,?,?, 'patient','active',datetime('now'))`
    ).run(encryptText(patientEmail), normalizedLookup(patientEmail), passwordHash, encryptText('Fictional Patient 1')).lastInsertRowid;
    db.prepare(
      `INSERT INTO patients(user_id,full_name_encrypted,blood_group,city,district,state)
       VALUES (?,?,?,?,?,?)`
    ).run(patientUserId, encryptText('Fictional Patient 1'), 'O+', 'Pune', 'Pune', 'Maharashtra');

    const donorIds = [];
    for (let index = 1; index <= 500; index += 1) {
      const location = locations[index % locations.length];
      const email = `synthetic.donor${index}@demo.hemolink.example`;
      let user = db.prepare('SELECT id FROM users WHERE email_lookup_hash=?').get(normalizedLookup(email));
      let userId;
      if (user) {
        userId = user.id;
      } else {
        userId = db.prepare(
          `INSERT INTO users(email_encrypted,email_lookup_hash,password_hash,phone_encrypted,name_encrypted,role,account_status,email_verified_at)
           VALUES (?,?,?,?,?, 'donor','active',datetime('now'))`
        ).run(encryptText(email), normalizedLookup(email), passwordHash, encryptText(`+91-90000-${String(index).padStart(5, '0')}`),
          encryptText(`Fictional Donor ${index}`)).lastInsertRowid;
      }
      db.prepare(
        `INSERT OR IGNORE INTO donors(user_id,full_name_encrypted,age,blood_group,city,district,state,postal_code,
          approximate_latitude,approximate_longitude,last_donation_date,eligibility_status,availability_status,
          consent_to_contact,consent_recorded_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`
      ).run(userId, encryptText(`Fictional Donor ${index}`), 18 + (index % 48), groups[index % groups.length],
        location.city, location.district, location.state, String(411000 + index),
        Number(location.lat.toFixed(2)), Number(location.lon.toFixed(2)),
        index % 4 === 0 ? null : `202${4 + (index % 2)}-${String(1 + (index % 11)).padStart(2, '0')}-${String(1 + (index % 27)).padStart(2, '0')}`,
        index % 11 === 0 ? 'unknown' : 'eligible', index % 9 === 0 ? 'unavailable' : 'available',
        index % 7 === 0 ? 0 : 1);
      donorIds.push(db.prepare('SELECT id FROM donors WHERE user_id=?').get(userId).id);
    }

    for (let index = 1; index <= 1500; index += 1) {
      const bankId = bankIds[index % bankIds.length];
      const group = groups[index % groups.length];
      const component = components[index % components.length];
      const units = index % 31 === 0 ? 2 : 5 + (index % 40);
      const expires = `2027-${String(1 + (index % 12)).padStart(2, '0')}-${String(1 + (index % 27)).padStart(2, '0')}`;
      db.prepare(
        `INSERT OR IGNORE INTO blood_inventory(blood_bank_id,blood_group,component,batch_number,units_available,expires_on,inventory_status)
         VALUES (?,?,?,?,?,?,?)`
      ).run(bankId, group, component, `DEMO-${String(index).padStart(5, '0')}`, units, expires,
        units <= 5 ? 'low' : 'available');
    }

    const firstHospitalId = hospitalIds[0];
    for (let index = 1; index <= 300; index += 1) {
      const location = locations[index % locations.length];
      const requesterId = patientUserId;
      db.prepare(
        `INSERT INTO blood_requests(requester_user_id,hospital_id,patient_initials_encrypted,blood_group,component,
          units_required,hospital_name,city,district,state,latitude,longitude,urgency,request_status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(requesterId, firstHospitalId, encryptText(`D${index}`), groups[index % groups.length],
        components[index % components.length], 1 + (index % 5),
        `Fictional Hospital ${1 + (index % 50)}`, location.city, location.district, location.state,
        location.lat, location.lon, index % 25 === 0 ? 'emergency' : 'routine',
        ['submitted','under_review','notified','accepted','fulfilled'][index % 5]);
    }

    for (let index = 1; index <= 200; index += 1) {
      const donorId = donorIds[index % donorIds.length];
      const bankId = bankIds[index % bankIds.length];
      db.prepare(
        `INSERT INTO donations(donor_id,blood_bank_id,blood_group,component,units,donation_status,screening_status,donated_at,expires_on)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).run(donorId, bankId, groups[index % groups.length], components[index % components.length],
        1, 'available', 'passed', `2025-${String(1 + (index % 12)).padStart(2, '0')}-${String(1 + (index % 27)).padStart(2, '0')}`,
        `2027-${String(1 + (index % 12)).padStart(2, '0')}-${String(1 + (index % 27)).padStart(2, '0')}`);
    }

    for (let index = 1; index <= 100; index += 1) {
      const location = locations[index % locations.length];
      db.prepare(
        `INSERT OR IGNORE INTO appointments(donor_id,blood_bank_id,scheduled_at,appointment_status)
         VALUES (?,?,?,?)`
      ).run(donorIds[index - 1], bankIds[index % bankIds.length],
        `2027-02-${String(1 + (index % 27)).padStart(2, '0')} 09:00:00`, 'confirmed');
    }

    for (let index = 1; index <= 30; index += 1) {
      const location = locations[index % locations.length];
      db.prepare(
        `INSERT INTO donation_camps(organizer_user_id,blood_bank_id,organization_name,camp_name,address,city,district,state,postal_code,
          latitude,longitude,camp_date,start_time,end_time,expected_donors,camp_status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(db.prepare("SELECT id FROM users WHERE role='blood_bank' ORDER BY id LIMIT 1").get().id,
        bankIds[index % bankIds.length], `Fictional Community Group ${index}`, `Demonstration Donation Camp ${index}`,
        `Synthetic Community Hall ${index}`, location.city, location.district, location.state,
        String(411200 + index), location.lat, location.lon,
        `2027-02-${String(1 + (index % 27)).padStart(2, '0')}`, '09:00', '16:00',
        20 + (index % 50), index % 4 === 0 ? 'scheduled' : 'approved');
    }

    const requestRows = db.prepare(
      'SELECT id,requester_user_id,request_status FROM blood_requests ORDER BY id DESC LIMIT 300'
    ).all();
    const notification = db.prepare(
      `INSERT INTO notifications(user_id,blood_request_id,notification_type,title,message_encrypted)
       VALUES (?,?,'request','Demonstration request update',?)`
    );
    for (const request of requestRows) {
      notification.run(
        request.requester_user_id,
        request.id,
        encryptText(`Synthetic demonstration request #${request.id} is currently ${request.request_status}.`)
      );
    }

    db.prepare("INSERT INTO seed_markers(seed_name) VALUES ('maharashtra-demo-v1')").run();
  });

  seed();
  const counts = {
    donors: db.prepare('SELECT COUNT(*) AS count FROM donors').get().count,
    bloodBanks: db.prepare('SELECT COUNT(*) AS count FROM blood_banks').get().count,
    hospitals: db.prepare('SELECT COUNT(*) AS count FROM hospitals').get().count,
    inventory: db.prepare('SELECT COUNT(*) AS count FROM blood_inventory').get().count,
    requests: db.prepare('SELECT COUNT(*) AS count FROM blood_requests').get().count,
    donations: db.prepare('SELECT COUNT(*) AS count FROM donations').get().count,
    appointments: db.prepare('SELECT COUNT(*) AS count FROM appointments').get().count,
    camps: db.prepare('SELECT COUNT(*) AS count FROM donation_camps').get().count,
    notifications: db.prepare('SELECT COUNT(*) AS count FROM notifications').get().count
  };
  console.log(JSON.stringify({ status: 'seeded', demonstration: true, warning: 'All organizations, blood availability and requests are fictional demonstration data.', counts }, null, 2));
  sqlite.close();
}

run().catch((error) => {
  console.error(error);
  sqlite.close();
  process.exit(1);
});
