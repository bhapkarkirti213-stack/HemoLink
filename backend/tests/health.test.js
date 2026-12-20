'use strict';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { createApp } = require('../server');

let server;
let baseUrl;
let databaseAvailable = true;

before(async () => {
  const app = createApp({
    database: {
      async checkConnection() {
        if (!databaseAvailable) {
          throw new Error('Simulated database connection failure.');
        }
      }
    },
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
});

test('GET /api/health reports a successful SQLite connectivity check', async () => {
  databaseAvailable = true;
  const response = await fetch(`${baseUrl}/api/health`);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.database, 'connected');
  assert.equal(Number.isNaN(Date.parse(body.timestamp)), false);
});

test('GET /api/health returns a safe 503 when SQLite is unavailable', async () => {
  databaseAvailable = false;
  const response = await fetch(`${baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.equal(body.error.code, 'DATABASE_UNAVAILABLE');
  assert.equal(body.error.message, 'Database connection unavailable.');
  assert.equal(JSON.stringify(body).includes('Simulated database connection failure'), false);
});

test('API responses do not grant an unconfigured browser origin CORS access', async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://untrusted.example' }
  });

  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('the CORS configuration rejects wildcard origins', () => {
  assert.throws(
    () => createApp({ allowedOrigins: ['*'], apiRateLimiter: (req, res, next) => next() }),
    /wildcard access is not allowed/
  );
});

test('malformed JSON receives a client error instead of an internal server error', async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{'
  });

  assert.equal(response.status, 400);
});
