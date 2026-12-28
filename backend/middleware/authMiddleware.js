const { db } = require('../config/firebase');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../config/jwtConfig');

/**
 * General user authentication middleware:
 * Validates JWT token for any signed-in user or admin.
 */
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({ message: 'Not authorized: No authentication token provided.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    req.user = decoded;
    req.admin = decoded; // Backwards compatibility for handlers referencing req.admin
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Not authorized: Token is invalid or expired.' });
  }
};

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

const protect = (req, res, next) => authenticate(req, res, () => activeAccount(req, res, next));

/**
 * Strict Admin RBAC middleware:
 * Validates JWT token AND strictly verifies decoded.role === 'admin'.
 * Non-admin users are rejected with 403 Forbidden.
 */
const protectAdmin = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

  if (!token) {
    return res.status(401).json({ message: 'Not authorized: Admin authentication token required.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());

    if (decoded.role !== 'admin') {
      return res.status(403).json({
        message: 'Forbidden: Access denied. Administrator privileges required.',
      });
    }

    req.user = decoded;
    req.admin = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Not authorized: Admin token is invalid or expired.' });
  }
};

module.exports = {
  authenticate,
  activeAccount,
  protect,
  protectAdmin,
};
