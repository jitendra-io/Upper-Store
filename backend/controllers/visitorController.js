const { db, FieldValue } = require('../config/firebase');

const COLLECTION = 'site_visitors';

/**
 * Extract normalized client IP address from request headers/socket.
 */
const getClientIp = (req) => {
  const cfIp = req.headers['cf-connecting-ip'];
  const forwarded = req.headers['x-forwarded-for'];
  let rawIp =
    (typeof cfIp === 'string' && cfIp.trim()) ||
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';

  rawIp = String(rawIp).trim();
  if (rawIp.startsWith('::ffff:')) {
    rawIp = rawIp.slice(7);
  }
  return rawIp || 'unknown';
};

/**
 * Return today's YYYY-MM-DD date string (IST / Asia/Kolkata).
 */
const getTodayDateKey = () => {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

// @desc    Track a site visit (stores ONLY IP address, date, and daily visit count)
// @route   POST /api/visitors/track
// @access  Public
const trackVisit = async (req, res) => {
  try {
    const ip = getClientIp(req);
    const date = getTodayDateKey();
    const safeIpKey = ip.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const docId = `${date}_${safeIpKey}`;

    await db.collection(COLLECTION).doc(docId).set(
      {
        ip,
        date,
        visits: FieldValue.increment(1),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('Visitor track error:', err.message);
    res.status(200).json({ ok: false });
  }
};

// @desc    Get daily visitor IP counts for Admin Panel
// @route   GET /api/visitors
// @access  Private/Admin
const getVisitors = async (req, res) => {
  try {
    const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const today = getTodayDateKey();

    let query = db.collection(COLLECTION);
    if (dateFilter && dateFilter !== 'all') {
      query = query.where('date', '==', dateFilter);
    }

    const snapshot = await query.limit(1000).get();
    const records = [];
    snapshot.forEach((doc) => {
      const data = doc.data() || {};
      records.push({
        id: doc.id,
        ip: data.ip || 'unknown',
        date: data.date || '',
        visits: Number(data.visits) || 1,
      });
    });

    // Sort newest date first, then highest daily visits first
    records.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.visits - a.visits;
    });

    const totalVisits = records.reduce((sum, r) => sum + r.visits, 0);
    const uniqueIps = new Set(records.map((r) => r.ip)).size;

    res.json({
      today,
      totalVisits,
      uniqueIps,
      records,
    });
  } catch (err) {
    console.error('Fetch visitors error:', err.message);
    res.status(500).json({ message: 'Failed to load visitor analytics.' });
  }
};

module.exports = {
  trackVisit,
  getVisitors,
};
