const express = require('express');
const router = express.Router();
const { protect, protectAdmin } = require('../middleware/authMiddleware');
const { activeAccount } = require('../middleware/storeAccess');
const { reportLimiter } = require('../middleware/rateLimiter');
const {
  submitProductReport,
  getProductReports,
  updateProductReportStatus,
  deleteProductReport,
} = require('../controllers/reportController');

// Logged-in, non-banned user route
router.post('/', reportLimiter, protect, activeAccount, submitProductReport);

// Admin-only routes
router.get('/admin', protectAdmin, getProductReports);
router.put('/admin/:id/status', protectAdmin, updateProductReportStatus);
router.delete('/admin/:id', protectAdmin, deleteProductReport);

module.exports = router;
