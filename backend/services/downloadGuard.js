/**
 * Server-side in-memory download deduplication guard.
 * Prevents burst clicks (e.g. 5 rapid clicks) or concurrent requests from
 * inflating product downloadCount or creating duplicate download_history rows.
 */

const DEDUPE_WINDOW_MS = 30 * 1000; // 30-second deduplication window per user/IP + product
const MAX_TRACKED_KEYS = 10000;

const recentDownloads = new Map();

const getClientIp = (req) => {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.connection?.remoteAddress || 'unknown';
};

const buildGuardKey = (req, userEmail, productId) => {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  const cleanProductId = String(productId || 'custom').trim();

  if (cleanEmail && cleanEmail !== 'anonymous') {
    return `user:${cleanEmail}:${cleanProductId}`;
  }
  return `ip:${getClientIp(req)}:${cleanProductId}`;
};

const pruneExpiredEntries = (now) => {
  for (const [key, entry] of recentDownloads.entries()) {
    if (!entry || entry.expiresAt <= now) {
      recentDownloads.delete(key);
    }
  }
};

/**
 * Synchronously acquire a download recording slot before any async I/O.
 * Node's single-threaded event loop ensures concurrent burst requests
 * cannot pass this check simultaneously.
 */
const acquireDownloadSlot = (req, userEmail, productId) => {
  const now = Date.now();
  if (recentDownloads.size > MAX_TRACKED_KEYS) {
    pruneExpiredEntries(now);
  }

  const key = buildGuardKey(req, userEmail, productId);
  const existing = recentDownloads.get(key);

  if (existing && existing.expiresAt > now) {
    return {
      allowed: false,
      key,
      remainingMs: existing.expiresAt - now,
    };
  }

  recentDownloads.set(key, { expiresAt: now + DEDUPE_WINDOW_MS });
  return { allowed: true, key };
};

const releaseDownloadSlot = (key) => {
  if (key) {
    recentDownloads.delete(key);
  }
};

module.exports = {
  acquireDownloadSlot,
  releaseDownloadSlot,
  DEDUPE_WINDOW_MS,
};
