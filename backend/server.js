'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const path = require('node:path');
const { createDatabaseProvider } = require('./config/database');
const healthRoutes = require('./routes/healthRoutes');
const { notFound } = require('./middleware/notFound');
const { errorHandler } = require('./middleware/errorHandler');
const { createApiRateLimiter } = require('./middleware/rateLimiter');

function getAllowedOrigins() {
  const configuredOrigins = process.env.CORS_ORIGINS;
  if (configuredOrigins) {
    return configuredOrigins.split(',').map((origin) => origin.trim()).filter(Boolean);
  }

  if (process.env.NODE_ENV === 'production') {
    return [];
  }

  return [
    'http://127.0.0.1:5500',
    'http://localhost:5500',
    'http://127.0.0.1:3000',
    'http://localhost:3000'
  ];
}

function createApp(options = {}) {
  const app = express();
  const allowedOrigins = options.allowedOrigins || getAllowedOrigins();
  const activeDatabase = options.database || options.provider || createDatabaseProvider();
  const apiRateLimiter = options.apiRateLimiter || createApiRateLimiter(rateLimit);
  const directoryPageCsp = helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://cdn.tailwindcss.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.tailwindcss.com']
    }
  });
  app.locals.database = activeDatabase;

  if (allowedOrigins.includes('*')) {
    throw new Error('CORS_ORIGINS must contain explicit origins; wildcard access is not allowed.');
  }

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    optionsSuccessStatus: 204
  }));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRateLimiter);
  app.use('/api/health', healthRoutes(activeDatabase));
  app.use('/api/auth', require('./routes/authRoutes')(activeDatabase));
  app.use('/api/donors', require('./routes/donorRoutes')(activeDatabase));
  app.use('/api/inventory', require('./routes/inventoryRoutes')(activeDatabase));
  app.use('/api/requests', require('./routes/requestRoutes')(activeDatabase));
  app.use('/api/directory', require('./routes/directoryRoutes')(activeDatabase));
  app.use('/api/blood-banks', require('./routes/organizationRoutes')(activeDatabase, 'blood_bank'));
  app.use('/api/hospitals', require('./routes/organizationRoutes')(activeDatabase, 'hospital'));
  app.use('/api/appointments', require('./routes/appointmentRoutes')(activeDatabase));
  app.use('/api/camps', require('./routes/campRoutes')(activeDatabase));
  app.use('/api/notifications', require('./routes/notificationRoutes')(activeDatabase));
  app.use('/api/donations', require('./routes/donationRoutes')(activeDatabase));
  app.use('/api/admin', require('./routes/adminRoutes')(activeDatabase));
  app.use('/api/dashboard', require('./routes/dashboardRoutes')(activeDatabase));
  app.use([
    '/blood360_nearby_hospitals/code.html',
    '/blood360_nearby_blood_banks/code.html'
  ], directoryPageCsp);
  app.use('/api/health/db', (req, res, next) => {
    Promise.resolve(activeDatabase.checkConnection())
      .then(() => res.status(200).json({
        status: 'ok',
        provider: activeDatabase.provider,
        database: 'connected',
        demonstration: true
      }))
      .catch((error) => {
        error.statusCode = 503;
        error.code = 'DATABASE_UNAVAILABLE';
        error.publicMessage = 'Database connection unavailable.';
        next(error);
      });
  });

  const frontendRoot = path.resolve(process.cwd(), 'stitch_blood360_healthcare_donation_platform');
  app.get('/', (req, res) => {
    res.sendFile(path.join(frontendRoot, 'blood360_home_main_dashboard', 'code.html'));
  });
  app.use('/assets', express.static(frontendRoot, {
    dotfiles: 'deny',
    index: false,
    extensions: ['js', 'css']
  }));
  app.use(express.static(frontendRoot, {
    dotfiles: 'deny',
    index: 'blood360_home_main_dashboard/code.html',
    extensions: ['html']
  }));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT || 3001);
  const host = process.env.HOST || '127.0.0.1';

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return app.listen(port, host, () => {
    console.log(`hemoLink API listening at http://${host}:${port}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
