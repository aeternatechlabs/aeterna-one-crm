const express = require('express');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllRead,
} = require('./notification.controller');
const { protect } = require('../../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.patch('/:id/read', markAsRead);
router.post('/mark-all-read', markAllRead);

module.exports = router;
