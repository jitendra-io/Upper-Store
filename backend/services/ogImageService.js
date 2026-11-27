const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const OG_CACHE_TTL_MS = 5 * 60 * 1000;
const OG_CACHE_MAX = 100;
const ogCache = new Map();

const escapeXml = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const truncateText = (str, maxLen) => {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, Math.max(0, maxLen - 3)).trim() + '...';
};

const isSafePublicUrl = (rawUrl) => {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
};

const loadLocalPublicOrUploadAsset = (relativePath) => {
  const cleanRel = relativePath.replace(/^\/+/, '').replace(/\.\.[/\\]/g, '');
  const candidates = [
    path.resolve(__dirname, '..', 'uploads', cleanRel.replace(/^uploads[/\\]/, '')),
    path.resolve(__dirname, '..', '..', 'frontend', 'public', cleanRel),
    path.resolve(__dirname, '..', '..', 'frontend', 'dist', cleanRel),
    path.resolve(__dirname, '..', '..', 'frontend', 'src', 'assets', path.basename(cleanRel)),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return fs.readFileSync(cand);
    }
  }
  return null;
};

const fetchAvatarBuffer = async (avatarUrl) => {
  if (!avatarUrl || typeof avatarUrl !== 'string') return null;
  const trimmed = avatarUrl.trim();

  if (trimmed.startsWith('/')) {
    return loadLocalPublicOrUploadAsset(trimmed);
  }

  if (!isSafePublicUrl(trimmed)) return null;

  try {
    const res = await fetch(trimmed, {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'UpperStore-OG-Renderer/1.0' },
    });
    if (!res.ok) return null;
    const cl = Number(res.headers.get('content-length') || 0);
    if (cl > 5 * 1024 * 1024) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 5 * 1024 * 1024) return null;
    return Buffer.from(arr);
  } catch (_) {
    return null;
  }
};

const buildInitialsBuffer = async (label, size = 248) => {
  const clean = String(label || 'US').replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const initials = parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : (clean.slice(0, 2) || 'US').toUpperCase();

  const svg = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="initBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#1f1419"/>
          <stop offset="100%" stop-color="#0d0e15"/>
        </linearGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#initBg)"/>
      <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle"
            font-family="Arial, Helvetica, sans-serif" font-size="${Math.round(size * 0.36)}" font-weight="800" fill="#ff4a4a">
        ${escapeXml(initials)}
      </text>
    </svg>
  `;
  return sharp(Buffer.from(svg)).png().toBuffer();
};

const getRingPalette = (vipPlan) => {
  switch (String(vipPlan || '').toLowerCase()) {
    case 'elite':
      return {
        hasRing: true,
        c1: '#ff2a2a',
        c2: '#ffffff',
        c3: '#e61919',
        glow: 'rgba(255, 42, 42, 0.55)',
        handleColor: '#ff4a4a',
      };
    case 'pro':
      return {
        hasRing: true,
        c1: '#ffd700',
        c2: '#fff7cc',
        c3: '#f59e0b',
        glow: 'rgba(255, 215, 0, 0.5)',
        handleColor: '#fbbf24',
      };
    case 'official':
      return {
        hasRing: true,
        c1: '#10b981',
        c2: '#d1fae5',
        c3: '#059669',
        glow: 'rgba(16, 185, 129, 0.5)',
        handleColor: '#34d399',
      };
    default:
      return {
        hasRing: false,
        c1: 'rgba(255,255,255,0.28)',
        c2: 'rgba(255,255,255,0.14)',
        c3: 'rgba(255,255,255,0.28)',
        glow: 'rgba(230, 25, 25, 0.14)',
        handleColor: '#ff4a4a',
      };
  }
};

const wrapLines = (text, maxLineLen = 46, maxLines = 2) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let current = '';
  for (const w of words) {
    if ((current + ' ' + w).trim().length <= maxLineLen) {
      current = (current + ' ' + w).trim();
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && clean.length > lines.join(' ').length) {
    lines[maxLines - 1] = truncateText(lines[maxLines - 1], maxLineLen - 2);
  }
  return lines;
};

/**
 * Generates a crisp 800x800 square Open Graph PNG containing the user's
 * centered circular avatar wrapped in their VIP ring (Elite, Pro, Official, or standard).
 */
const generateProfileOgPng = async ({
  displayName,
  username,
  bio,
  avatarUrl,
  vipPlan = 'free',
  productsCount = 0,
  isDeveloper = false,
}) => {
  const cleanHandle = String(username || 'user').replace(/^@+/, '').toLowerCase();
  const safeDisplayName = truncateText(displayName || cleanHandle, 26);

  const cacheKey = `sq1|${cleanHandle}|${vipPlan}|${safeDisplayName}|${avatarUrl || ''}`;
  const cached = ogCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < OG_CACHE_TTL_MS) {
    return cached.buf;
  }

  const palette = getRingPalette(vipPlan);
  const canvasSize = 800;
  const cx = canvasSize / 2;
  const cy = canvasSize / 2;
  const ringOuterR = 342;
  const strokeW = palette.hasRing ? 24 : 8;
  const innerGapR = ringOuterR - strokeW - 14;
  const avatarSize = (innerGapR - 14) * 2; // Crisp inner dark gap between avatar and ring

  // 1. Fetch & clip user's avatar to a crisp centered circle
  let rawAvatar = await fetchAvatarBuffer(avatarUrl);
  if (!rawAvatar) {
    rawAvatar = await buildInitialsBuffer(safeDisplayName || cleanHandle, avatarSize);
  }

  let circularAvatar;
  try {
    const circleMask = Buffer.from(
      `<svg width="${avatarSize}" height="${avatarSize}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${avatarSize / 2}" cy="${avatarSize / 2}" r="${avatarSize / 2}" fill="#ffffff"/>
      </svg>`
    );
    circularAvatar = await sharp(rawAvatar)
      .resize(avatarSize, avatarSize, { fit: 'cover', position: 'center' })
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toBuffer();
  } catch (_) {
    const fallbackBuf = await buildInitialsBuffer(safeDisplayName || cleanHandle, avatarSize);
    const circleMask = Buffer.from(
      `<svg width="${avatarSize}" height="${avatarSize}" xmlns="http://www.w3.org/2000/svg">
        <circle cx="${avatarSize / 2}" cy="${avatarSize / 2}" r="${avatarSize / 2}" fill="#ffffff"/>
      </svg>`
    );
    circularAvatar = await sharp(fallbackBuf)
      .resize(avatarSize, avatarSize)
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toBuffer();
  }

  // 2. Build 800x800 obsidian square canvas with centered glowing VIP ring
  const baseSvg = `
    <svg width="${canvasSize}" height="${canvasSize}" viewBox="0 0 ${canvasSize} ${canvasSize}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="cardBg" cx="0.5" cy="0.5" r="0.65">
          <stop offset="0%" stop-color="#141118"/>
          <stop offset="65%" stop-color="#0b0c12"/>
          <stop offset="100%" stop-color="#07080c"/>
        </radialGradient>
        <radialGradient id="ringGlow" cx="0.5" cy="0.5" r="0.48">
          <stop offset="45%" stop-color="${palette.glow}"/>
          <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
        </radialGradient>
        <linearGradient id="vipRingGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${palette.c1}"/>
          <stop offset="50%" stop-color="${palette.c2}"/>
          <stop offset="100%" stop-color="${palette.c3}"/>
        </linearGradient>
      </defs>

      <rect width="${canvasSize}" height="${canvasSize}" fill="url(#cardBg)"/>
      <rect width="${canvasSize}" height="${canvasSize}" fill="url(#ringGlow)"/>

      <!-- VIP Ring Outer Halo & Ring Stroke -->
      ${palette.hasRing ? `<circle cx="${cx}" cy="${cy}" r="${ringOuterR + 12}" fill="none" stroke="${palette.glow}" stroke-width="28" opacity="0.55"/>` : ''}
      <circle cx="${cx}" cy="${cy}" r="${ringOuterR - strokeW / 2}" fill="#090a0f" stroke="url(#vipRingGrad)" stroke-width="${strokeW}"/>
      <circle cx="${cx}" cy="${cy}" r="${innerGapR}" fill="#090a0f"/>
    </svg>
  `;

  const outputPng = await sharp(Buffer.from(baseSvg))
    .composite([
      {
        input: circularAvatar,
        left: Math.round(cx - avatarSize / 2),
        top: Math.round(cy - avatarSize / 2),
      },
    ])
    .png({ compressionLevel: 8 })
    .toBuffer();

  if (ogCache.size >= OG_CACHE_MAX) {
    const oldestKey = ogCache.keys().next().value;
    ogCache.delete(oldestKey);
  }
  ogCache.set(cacheKey, { ts: Date.now(), buf: outputPng });
  return outputPng;
};

module.exports = {
  generateProfileOgPng,
};
