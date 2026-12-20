'use strict';

async function checkDatabaseConnection(database) {
  if (!database || typeof database.checkConnection !== 'function') {
    throw new TypeError('A database connection checker is required.');
  }

  await database.checkConnection();
}

module.exports = { checkDatabaseConnection };
