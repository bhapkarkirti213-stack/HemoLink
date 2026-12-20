'use strict';

const express = require('express');
const { createHealthController } = require('../controllers/healthController');

function healthRoutes(database) {
  const router = express.Router();
  router.get('/', createHealthController(database));
  return router;
}

module.exports = healthRoutes;
