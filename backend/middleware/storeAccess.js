const jwt = require('jsonwebtoken');
const { createHmac } = require('crypto');
const { getJwtSecret } = require('../config/jwtConfig');
const { db } = require('../config/firebase');
const { protect } = require('./authMiddleware');

async function activeAccount(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  if (req.user.role === 'admin') return next();
  try {
    const snapshot = await db.collection('users').doc(req.user.uid).get();
    if (!snapshot.exists) return res.status(401).json({ message: 'Account unavailable.' });
    req.account = snapshot.data();
    if (req.account.isBanned) {
      return res.status(403).json({ code: 'ACCOUNT_BANNED', message: 'Your account is restricted. Contact Upper Store to appeal.' });
    }
    req.user.email = req.account.email;
  } catch {
    return res.status(503).json({ message: 'Unable to verify account status. Please try again.' });
  }
  next();
}

function checkViewer(req, res, next) {
  if (!req.headers.authorization) return next();
  protect(req, res, () => activeAccount(req, res, next));
}

function allowDownload(req, res, next) {
  if (req.account?.consentStatus === 'withdrawn') {
    return res.status(403).json({ message: 'Accept the terms before downloading.', consentWithdrawn: true });
  }
  next();
}

// Native browser downloads cannot attach a Bearer header. Never put a session JWT in a URL.
const ticketKey = () => createHmac('sha256', getJwtSecret()).update('store-download-v1').digest();

function issueTicket(req, res) {
  const { id, variant = null } = req.body;
  if (typeof id !== 'string' || !id || id.includes('/') ||
      (variant !== null && (!Number.isSafeInteger(variant) || variant < 0))) {
    return res.status(400).json({ message: 'Invalid product or build.' });
  }
  const { uid, role } = req.user;
  res.json({ ticket: jwt.sign({ uid, role, id, variant }, ticketKey(), { expiresIn: '60s' }) });
}

function verifyTicket(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  res.set('Referrer-Policy', 'no-referrer');
  try {
    req.user = jwt.verify(req.query.ticket, ticketKey(), { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ message: 'Please start a new download from Upper Store.' });
  }
  activeAccount(req, res, () => allowDownload(req, res, next));
}

module.exports = { activeAccount, checkViewer, allowDownload, issueTicket, verifyTicket };
