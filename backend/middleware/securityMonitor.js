const jwt = require('jsonwebtoken');
const { db } = require('../config/firebase');
const { getJwtSecret } = require('../config/jwtConfig');
const { sendSecurityWarningEmail, sendAccountActionEmail } = require('../services/emailService');

const EVENTS_COLLECTION = 'security_events';
const BLOCKED_IPS_COLLECTION = 'blocked_ips';
const IP_BLOCK_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours auto-expiry to protect shared NAT IPs
const STRIKE_WINDOW_MS = 24 * 60 * 60 * 1000;

// In-memory caches to keep normal traffic at ZERO extra Firestore reads
const blockedIpsCache = new Map(); // safeIpKey -> { ip, reason, expiresAtMs }
const strikeCache = new Map(); // actorKey -> { count, lastSeenMs, warned }
let cacheLoadedAt = 0;
const CACHE_REFRESH_MS = 60 * 1000;

const normalizeIp = (req) => {
  const cfIp = req.headers['cf-connecting-ip'];
  const forwarded = req.headers['x-forwarded-for'];
  let raw =
    (typeof cfIp === 'string' && cfIp.trim()) ||
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';
  raw = String(raw).trim();
  if (raw.startsWith('::ffff:')) raw = raw.slice(7);
  return raw || 'unknown';
};

const toSafeIpKey = (ip) => String(ip || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);

const isLocalIp = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';

const tryDecodeToken = (req) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.split(' ')[1];
    if (!token) return null;
    return jwt.verify(token, getJwtSecret());
  } catch {
    return null;
  }
};

const refreshBlockedIpsCache = async () => {
  const now = Date.now();
  if (now - cacheLoadedAt < CACHE_REFRESH_MS) return;
  cacheLoadedAt = now;
  try {
    const snap = await db.collection(BLOCKED_IPS_COLLECTION).get();
    blockedIpsCache.clear();
    snap.forEach((doc) => {
      const data = doc.data() || {};
      const expiresAtMs = data.expiresAt ? new Date(data.expiresAt).getTime() : 0;
      if (expiresAtMs > now) {
        blockedIpsCache.set(doc.id, {
          ip: data.ip || doc.id,
          reason: data.reason || 'Repeated security violations',
          expiresAtMs,
        });
      }
    });
  } catch (err) {
    console.warn('[SecurityMonitor] Failed refreshing blocked IP cache:', err.message);
  }
};

const removeIpFromCache = (safeIpKey) => {
  blockedIpsCache.delete(safeIpKey);
};

// High-confidence server-side threat patterns (never triggers on normal browsing or DevTools)
const SCANNER_UA_REGEX = /\b(sqlmap|nikto|nmap|nuclei|acunetix|gobuster|dirbuster|wfuzz|hydra|masscan|havij|nessus|openvas|wpscan)\b/i;
const SENSITIVE_PATH_REGEX = /(\/\.(env|git|htaccess|htpasswd|ssh|aws)|\/(wp-admin|wp-login|wp-config|phpmyadmin|pma|cgi-bin|server-status|actuator\/env|etc\/passwd|proc\/self))/i;
const TRAVERSAL_REGEX = /(\.\.[/\\]|%2e%2e(%2f|%5c|\/|\\))/i;
const INJECTION_QUERY_REGEX = /(<script\b|javascript:|vbscript:|onerror\s*=|onload\s*=|\bunion\s+(all\s+)?select\b|\bdrop\s+table\b|\bor\s+1\s*=\s*1\b|;\s*(cat|wget|curl|rm\s+-rf)\s+)/i;

const detectThreat = (req) => {
  const rawUrl = String(req.originalUrl || req.url || '');
  let decodedUrl = rawUrl;
  try {
    decodedUrl = decodeURIComponent(rawUrl);
  } catch {
    // Keep rawUrl if malformed encoding itself is present
  }

  const ua = String(req.headers['user-agent'] || '');
  const queryPart = decodedUrl.includes('?') ? decodedUrl.slice(decodedUrl.indexOf('?') + 1) : '';
  const pathPart = decodedUrl.split('?')[0];

  if (SCANNER_UA_REGEX.test(ua)) {
    return { type: 'Automated Security Scanner', code: 'scanner_ua', severity: 'high' };
  }
  if (TRAVERSAL_REGEX.test(rawUrl) || TRAVERSAL_REGEX.test(decodedUrl)) {
    return { type: 'Path Traversal Attempt', code: 'path_traversal', severity: 'high' };
  }
  if (SENSITIVE_PATH_REGEX.test(pathPart)) {
    return { type: 'Sensitive File / Admin Probe', code: 'sensitive_probe', severity: 'high' };
  }
  if (queryPart && INJECTION_QUERY_REGEX.test(queryPart)) {
    return { type: 'Injection Payload in URL', code: 'url_injection', severity: 'high' };
  }
  return null;
};

const securityMonitor = async (req, res, next) => {
  const reqPath = req.path || req.originalUrl || '';
  // Never interfere with health check or CORS preflight
  if (reqPath === '/api/health' || req.method === 'OPTIONS') {
    return next();
  }

  const ip = normalizeIp(req);
  const safeIpKey = toSafeIpKey(ip);
  const decoded = tryDecodeToken(req);

  // Never block or strike authenticated administrators
  if (decoded && decoded.role === 'admin') {
    return next();
  }

  // Lazy background refresh of blocked IPs (at most once per 60s)
  refreshBlockedIpsCache().catch(() => {});

  // 1. Immediately reject actively blocked IPs
  const blockedEntry = blockedIpsCache.get(safeIpKey);
  if (blockedEntry) {
    if (Date.now() < blockedEntry.expiresAtMs) {
      return res.status(403).json({
        code: 'IP_BLOCKED',
        message: 'Access blocked due to repeated suspicious security activity.',
      });
    }
    blockedIpsCache.delete(safeIpKey);
  }

  // 2. Inspect request for high-confidence attack patterns
  const threat = detectThreat(req);
  if (!threat) {
    return next();
  }

  // Never auto-ban localhost during local development testing
  const skipLocalBan = isLocalIp(ip) && process.env.NODE_ENV !== 'production';

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const actorUid = decoded?.uid || null;
  const actorEmail = decoded?.email || null;
  const actorKey = actorUid ? `uid:${actorUid}` : `ip:${safeIpKey}`;

  const prevStrike = strikeCache.get(actorKey);
  const withinWindow = prevStrike && nowMs - prevStrike.lastSeenMs < STRIKE_WINDOW_MS;
  const strikeCount = withinWindow ? prevStrike.count + 1 : 1;
  const action = strikeCount >= 2 ? 'banned' : 'warned';

  strikeCache.set(actorKey, {
    count: strikeCount,
    lastSeenMs: nowMs,
    warned: true,
  });

  // Record security event asynchronously so response is fast
  const eventPayload = {
    ip,
    safeIpKey,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
    method: req.method,
    path: String(req.originalUrl || req.url || '').slice(0, 240),
    threatType: threat.type,
    threatCode: threat.code,
    severity: threat.severity,
    strike: strikeCount,
    action: skipLocalBan ? 'logged_local' : action,
    uid: actorUid,
    email: actorEmail,
    createdAt: nowIso,
  };

  try {
    await db.collection(EVENTS_COLLECTION).add(eventPayload);

    if (!skipLocalBan) {
      if (action === 'warned') {
        // Strike 1: Send one-time warning email to logged-in user
        if (actorUid) {
          const userRef = db.collection('users').doc(actorUid);
          const userDoc = await userRef.get();
          if (userDoc.exists) {
            const u = userDoc.data() || {};
            const targetEmail = u.email || actorEmail;
            if (targetEmail && !u.securityWarningSent) {
              await userRef.update({
                securityWarningSent: true,
                securityStrikes: 1,
                lastSecurityWarningAt: nowIso,
              });
              sendSecurityWarningEmail({
                to: targetEmail,
                displayName: u.displayName || u.username,
                threatType: threat.type,
                path: eventPayload.path,
                occurredAt: nowIso,
              }).catch((err) => console.warn('[SecurityMonitor] Warning email failed:', err.message));
            }
          }
        }
      } else {
        // Strike 2: Instant ban on logged-in user + 24h IP block
        const expiresAtIso = new Date(nowMs + IP_BLOCK_DURATION_MS).toISOString();
        blockedIpsCache.set(safeIpKey, {
          ip,
          reason: `${threat.type} (Strike ${strikeCount})`,
          expiresAtMs: nowMs + IP_BLOCK_DURATION_MS,
        });
        await db.collection(BLOCKED_IPS_COLLECTION).doc(safeIpKey).set(
          {
            ip,
            safeIpKey,
            reason: `${threat.type} (Strike ${strikeCount})`,
            threatCode: threat.code,
            lastPath: eventPayload.path,
            uid: actorUid,
            email: actorEmail,
            blockedAt: nowIso,
            expiresAt: expiresAtIso,
          },
          { merge: true }
        );

        if (actorUid) {
          const userRef = db.collection('users').doc(actorUid);
          const userDoc = await userRef.get();
          if (userDoc.exists) {
            const u = userDoc.data() || {};
            const banReason = `Automated Security Ban: Repeated suspicious activity (${threat.type}).`;
            await userRef.update({
              isBanned: true,
              banReason,
              bannedAt: nowIso,
              securityStrikes: strikeCount,
            });
            if (u.email) {
              sendAccountActionEmail({
                userEmail: u.email,
                displayName: u.displayName || u.username,
                action: 'banned',
                occurredAt: nowIso,
                reason: banReason,
              }).catch((err) => console.warn('[SecurityMonitor] Ban email failed:', err.message));
            }
          }
        }
      }
    }
  } catch (err) {
    console.error('[SecurityMonitor] Error handling threat event:', err.message);
  }

  console.warn(
    ` [SecurityMonitor] ${action.toUpperCase()} strike #${strikeCount} | ${threat.type} | IP=${ip} | path=${eventPayload.path}`
  );

  return res.status(403).json({
    code: action === 'banned' ? 'SECURITY_BAN' : 'SECURITY_WARNING',
    message:
      action === 'banned'
        ? 'Your access has been blocked due to repeated suspicious security activity.'
        : 'Security warning: Suspicious request detected. A second violation will result in an automatic ban.',
  });
};

module.exports = {
  securityMonitor,
  detectThreat,
  removeIpFromCache,
  toSafeIpKey,
  EVENTS_COLLECTION,
  BLOCKED_IPS_COLLECTION,
};
