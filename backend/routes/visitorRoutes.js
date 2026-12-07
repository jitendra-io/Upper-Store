const express = require('express');
const router = express.Router();
const { trackVisit, getVisitors } = require('../controllers/visitorController');
const { protectAdmin } = require('../middleware/authMiddleware');

// Public lightweight site visit ping (stores IP + date + daily visit count only)
router.post('/track', trackVisit);

// Admin-only daily visitor IP breakdown
router.get('/', protectAdmin, getVisitors);

module.exports = router;
