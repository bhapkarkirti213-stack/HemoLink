'use strict';

const path = require('node:path');
const fs = require('node:fs');

function createDatabaseProvider() {
  const provider = String(process.env.DB_PROVIDER || 'sqlite').toLowerCase();
  if (provider === 'sqlite') {
    const sqlite = require('./../database/sqlite');
    const dbPath = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH || 'data/hemolink.sqlite');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    sqlite.initialize(dbPath);
    return {
      provider: 'sqlite',
      query: sqlite.query,
      execute: sqlite.execute,
      transaction: sqlite.transaction,
      checkConnection: sqlite.checkConnection,
      close: sqlite.close
    };
  }
  if (provider === 'mysql') {
    const mysql = require('./db');
    return {
      provider: 'mysql',
      query: (sql, params) => mysql.pool.execute(sql, params),
      execute: (sql, params) => mysql.pool.execute(sql, params),
      transaction: async (handler) => {
        const connection = await mysql.pool.getConnection();
        await connection.beginTransaction();
        try {
          const result = await handler({
            query: (sql, params) => connection.execute(sql, params),
            execute: (sql, params) => connection.execute(sql, params)
          });
          await connection.commit();
          return result;
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      },
      checkConnection: mysql.checkConnection,
      close: async () => mysql.pool.end()
    };
  }
  throw new Error(`Unsupported DB_PROVIDER: ${provider}`);
}

module.exports = { createDatabaseProvider };
