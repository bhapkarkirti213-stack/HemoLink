'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth');
const { decryptText } = require('../services/cryptoService');

function notificationRoutes(database) {
  const router = express.Router();
  router.use(authenticate());

  router.get('/', (req, res) => {
    const limit = Math.min(Number(req.query.limit || 20), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const rows = database.query(
      'SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [req.user.sub, limit, offset]
    );
    res.json({
      data: rows.map((row) => ({
        id: row.id,
        type: row.notification_type,
        title: row.title,
        message: row.message_encrypted ? decryptText(row.message_encrypted) : null,
        read: row.read_at != null,
        createdAt: row.created_at
      })),
      unreadCount: database.query(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id=? AND read_at IS NULL',
        [req.user.sub]
      )[0].count
    });
  });

  router.patch('/:id/read', (req, res, next) => {
    const result = database.execute(
      'UPDATE notifications SET read_at=datetime(\'now\') WHERE id=? AND user_id=?',
      [Number(req.params.id), req.user.sub]
    );
    if (!result.changes) {
      const error = new Error('Notification not found.');
      error.statusCode = 404;
      error.code = 'NOT_FOUND';
      return next(error);
    }
    res.json({ message: 'Notification marked as read.' });
  });

  return router;
}

module.exports = notificationRoutes;
