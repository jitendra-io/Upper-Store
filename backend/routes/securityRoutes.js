const express = require('express');
const router = express.Router();
const { protectAdmin } = require('../middleware/authMiddleware');
const {
  getSecurityOverview,
  unblockIp,
  deleteSecurityEvent,
} = require('../controllers/securityController');

// Strictly Admin-only routes
router.get('/overview', protectAdmin, getSecurityOverview);
router.delete('/blocked-ips/:ipKey', protectAdmin, unblockIp);
router.delete('/events/:id', protectAdmin, deleteSecurityEvent);

module.exports = router;
