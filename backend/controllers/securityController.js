const { db } = require('../config/firebase');
const {
  EVENTS_COLLECTION,
  BLOCKED_IPS_COLLECTION,
  removeIpFromCache,
} = require('../middleware/securityMonitor');

// @desc    Get security events & active blocked IPs (Admin only)
// @route   GET /api/security/overview
// @access  Private (Admin)
const getSecurityOverview = async (req, res) => {
  try {
    const [eventsSnap, blockedSnap] = await Promise.all([
      db.collection(EVENTS_COLLECTION).get(),
      db.collection(BLOCKED_IPS_COLLECTION).get(),
    ]);

    const events = eventsSnap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, 150);

    const nowMs = Date.now();
    const blockedIps = blockedSnap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((entry) => !entry.expiresAt || new Date(entry.expiresAt).getTime() > nowMs)
      .sort((a, b) => new Date(b.blockedAt || 0) - new Date(a.blockedAt || 0));

    const stats = {
      totalEvents: events.length,
      warnings: events.filter((e) => e.action === 'warned').length,
      autoBans: events.filter((e) => e.action === 'banned').length,
      activeBlockedIps: blockedIps.length,
    };

    return res.json({ events, blockedIps, stats });
  } catch (error) {
    console.error('Get security overview error:', error);
    return res.status(500).json({ message: 'Error loading security events.' });
  }
};

// @desc    Unblock an IP address (Admin only)
// @route   DELETE /api/security/blocked-ips/:ipKey
// @access  Private (Admin)
const unblockIp = async (req, res) => {
  try {
    const ipKey = req.params.ipKey;
    if (!ipKey || ipKey.includes('/')) {
      return res.status(400).json({ message: 'Invalid IP key.' });
    }
    const docRef = db.collection(BLOCKED_IPS_COLLECTION).doc(ipKey);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'Blocked IP record not found.' });
    }
    await docRef.delete();
    removeIpFromCache(ipKey);
    return res.json({ id: ipKey, message: 'IP address unblocked successfully.' });
  } catch (error) {
    console.error('Unblock IP error:', error);
    return res.status(500).json({ message: 'Error unblocking IP address.' });
  }
};

// @desc    Delete a security event log (Admin only)
// @route   DELETE /api/security/events/:id
// @access  Private (Admin)
const deleteSecurityEvent = async (req, res) => {
  try {
    const eventId = req.params.id;
    if (!eventId || eventId.includes('/')) {
      return res.status(400).json({ message: 'Invalid event ID.' });
    }
    const docRef = db.collection(EVENTS_COLLECTION).doc(eventId);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ message: 'Security event not found.' });
    }
    await docRef.delete();
    return res.json({ id: eventId, message: 'Security event deleted.' });
  } catch (error) {
    console.error('Delete security event error:', error);
    return res.status(500).json({ message: 'Error deleting security event.' });
  }
};

module.exports = {
  getSecurityOverview,
  unblockIp,
  deleteSecurityEvent,
};
