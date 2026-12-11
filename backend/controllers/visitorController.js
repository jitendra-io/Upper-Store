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

/**
 * Derive a clean, human-readable device name from Client Hints + User-Agent.
 */
const resolveDeviceName = (req) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawUa = String(req.headers['user-agent'] || body.userAgent || '');
  const hintedModel = String(body.deviceModel || '')
    .replace(/[^\w\s.+/-]/g, '')
    .trim()
    .slice(0, 48);
  const hintedPlatform = String(body.platform || '')
    .replace(/[^\w\s.+/-]/g, '')
    .trim()
    .slice(0, 24);

  // Browser detection
  let browser = '';
  if (/Edg\//i.test(rawUa)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(rawUa)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(rawUa)) browser = 'Samsung Browser';
  else if (/HeadlessChrome/i.test(rawUa)) browser = 'Headless Chrome';
  else if (/Chrome|CriOS/i.test(rawUa)) browser = 'Chrome';
  else if (/Firefox|FxiOS/i.test(rawUa)) browser = 'Firefox';
  else if (/Safari/i.test(rawUa) && !/Chrome|CriOS/i.test(rawUa)) browser = 'Safari';

  // OS & device detection
  let deviceLabel = '';
  if (/iPhone/i.test(rawUa)) {
    deviceLabel = 'iPhone (iOS)';
  } else if (/iPad/i.test(rawUa)) {
    deviceLabel = 'iPad (iPadOS)';
  } else if (/Android/i.test(rawUa) || /^Android$/i.test(hintedPlatform)) {
    let model = hintedModel;
    if (!model) {
      const androidMatch = rawUa.match(/Android\s+[^;)]+;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
      const parsedModel = androidMatch && androidMatch[1] ? androidMatch[1].trim() : '';
      if (parsedModel && parsedModel.toUpperCase() !== 'K') {
        model = parsedModel.slice(0, 48);
      }
    }
    deviceLabel = model ? `${model} (Android)` : 'Android Device';
  } else if (/Windows/i.test(rawUa) || /^Windows$/i.test(hintedPlatform)) {
    deviceLabel = hintedModel ? `${hintedModel} (Windows)` : 'Windows PC';
  } else if (/Macintosh|Mac OS X/i.test(rawUa) || /^macOS$/i.test(hintedPlatform)) {
    deviceLabel = hintedModel ? `${hintedModel} (macOS)` : 'Mac (macOS)';
  } else if (/CrOS/i.test(rawUa) || /^Chrome OS$/i.test(hintedPlatform)) {
    deviceLabel = 'Chromebook';
  } else if (/Linux/i.test(rawUa) || /^Linux$/i.test(hintedPlatform)) {
    deviceLabel = hintedModel ? `${hintedModel} (Linux)` : 'Linux PC';
  } else if (hintedModel) {
    deviceLabel = hintedPlatform ? `${hintedModel} (${hintedPlatform})` : hintedModel;
  } else if (/bot|crawler|spider|preview|whatsapp|telegram|facebookexternalhit|discordbot|slackbot|uptimerobot|pingdom/i.test(rawUa)) {
    deviceLabel = 'Bot / Link Preview';
  } else if (/curl|wget|python|go-http-client|axios|node-fetch|postman/i.test(rawUa)) {
    deviceLabel = 'Automated HTTP Client';
  } else if (hintedPlatform) {
    deviceLabel = hintedPlatform;
  } else {
    deviceLabel = 'Unknown Device';
  }

  return (browser ? `${deviceLabel} · ${browser}` : deviceLabel).slice(0, 96);
};

// @desc    Track a site visit (stores IP address, device name, date, and daily visit count)
// @route   POST /api/visitors/track
// @access  Public
const trackVisit = async (req, res) => {
  try {
    const ip = getClientIp(req);
    const date = getTodayDateKey();
    const deviceName = resolveDeviceName(req);
    const safeIpKey = ip.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const docId = `${date}_${safeIpKey}`;

    await db.collection(COLLECTION).doc(docId).set(
      {
        ip,
        deviceName,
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
        deviceName: data.deviceName || 'Unknown Device',
        date: data.date || '',
        updatedAt: data.updatedAt || '',
        visits: Number(data.visits) || 1,
      });
    });

    // Sort newest date first, then most recent visit time first, then highest daily visits
    records.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      if (b.updatedAt !== a.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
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
