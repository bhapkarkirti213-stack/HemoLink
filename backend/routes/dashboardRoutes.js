'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');

function dashboardRoutes(database) {
  const router = express.Router();
  router.use(authenticate());

  router.get('/', (req, res) => {
    const role = req.user.role;
    const common = {
      role,
      unreadNotifications: database.query(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id=? AND read_at IS NULL',
        [req.user.sub]
      )[0].count
    };
    if (role === 'donor') {
      const donor = database.query('SELECT * FROM donors WHERE user_id=?', [req.user.sub])[0];
      res.json({
        ...common,
        profile: donor ? {
          bloodGroup: donor.blood_group,
          city: donor.city,
          availabilityStatus: donor.availability_status,
          eligibilityStatus: donor.eligibility_status,
          lastDonationDate: donor.last_donation_date
        } : null,
        donations: donor ? database.query('SELECT COUNT(*) AS count FROM donations WHERE donor_id=?', [donor.id])[0].count : 0,
        upcomingAppointments: donor ? database.query(
          `SELECT COUNT(*) AS count FROM appointments WHERE donor_id=? AND scheduled_at>=datetime('now')`,
          [donor.id]
        )[0].count : 0,
        upcomingCamps: database.query(
          `SELECT COUNT(*) AS count FROM donation_camps WHERE camp_date>=date('now') AND camp_status IN ('approved','scheduled')`
        )[0].count,
        demonstration: true
      });
      return;
    }
    if (role === 'admin') {
      res.json({
        ...common,
        users: database.query('SELECT COUNT(*) AS count FROM users')[0].count,
        openRequests: database.query(
          `SELECT COUNT(*) AS count FROM blood_requests WHERE request_status NOT IN ('fulfilled','cancelled','rejected','expired')`
        )[0].count,
        inventoryUnits: database.query('SELECT COALESCE(SUM(units_available),0) AS count FROM blood_inventory')[0].count,
        demonstration: true
      });
      return;
    }
    if (role === 'patient') {
      const requests = database.query(
        'SELECT COUNT(*) AS count FROM blood_requests WHERE requester_user_id=?',
        [req.user.sub]
      )[0].count;
      const activeRequests = database.query(
        `SELECT COUNT(*) AS count FROM blood_requests WHERE requester_user_id=?
         AND request_status NOT IN ('fulfilled','cancelled','rejected','expired')`,
        [req.user.sub]
      )[0].count;
      res.json({ ...common, requests, activeRequests, demonstration: true });
      return;
    }
    if (role === 'hospital') {
      const hospital = database.query('SELECT id,name,verification_status FROM hospitals WHERE owner_user_id=?', [req.user.sub])[0];
      const requests = hospital ? database.query(
        'SELECT COUNT(*) AS count FROM blood_requests WHERE hospital_id=? OR requester_user_id=?',
        [hospital.id, req.user.sub]
      )[0].count : 0;
      const activeRequests = hospital ? database.query(
        `SELECT COUNT(*) AS count FROM blood_requests WHERE (hospital_id=? OR requester_user_id=?)
         AND request_status NOT IN ('fulfilled','cancelled','rejected','expired')`,
        [hospital.id, req.user.sub]
      )[0].count : 0;
      res.json({ ...common, organization: hospital || null, requests, activeRequests, demonstration: true });
      return;
    }
    if (role === 'blood_bank') {
      const bank = database.query(
        'SELECT id,name,verification_status,operating_status FROM blood_banks WHERE owner_user_id=?',
        [req.user.sub]
      )[0];
      const inventoryUnits = bank ? database.query(
        'SELECT COALESCE(SUM(units_available-reserved_units),0) AS count FROM blood_inventory WHERE blood_bank_id=?',
        [bank.id]
      )[0].count : 0;
      const expiringInventory = bank ? database.query(
        "SELECT COUNT(*) AS count FROM blood_inventory WHERE blood_bank_id=? AND expires_on BETWEEN date('now') AND date('now','+30 days')",
        [bank.id]
      )[0].count : 0;
      const pendingRequests = bank ? database.query(
        `SELECT COUNT(DISTINCT r.id) AS count FROM blood_requests r
         LEFT JOIN inventory_reservations ir ON ir.blood_request_id=r.id AND ir.blood_bank_id=?
         WHERE ir.id IS NOT NULL OR (r.request_status IN ('submitted','under_review','notified')
           AND EXISTS (SELECT 1 FROM blood_inventory i WHERE i.blood_bank_id=?
             AND i.blood_group=r.blood_group AND i.component=r.component
             AND i.units_available-i.reserved_units>=r.units_required AND i.expires_on>=date('now')))`,
        [bank.id, bank.id]
      )[0].count : 0;
      res.json({ ...common, organization: bank || null, inventoryUnits, expiringInventory, pendingRequests, demonstration: true });
      return;
    }
    res.json({ ...common, demonstration: true });
  });

  return router;
}

module.exports = dashboardRoutes;
