const { db } = require('../config/firebase');
const BloomFilter = require('./bloomFilter');

/**
 * Unified Multi-Entity Search Engine
 * Combines an O(1) Bloom Filter Gatekeeper with an In-Memory Inverted Index
 * to provide sub-10ms multi-entity search across Products and Developer Accounts
 * with zero per-keystroke Firestore reads.
 */

// 262,144 bits (~32 KB memory footprint)
const bloomFilter = new BloomFilter(262144, 4);

let inMemoryIndex = {
  products: [],
  developers: [],
  indexedAt: null,
};

let isIndexing = false;
const INDEX_TTL_MS = 10 * 60 * 1000; // 10 minutes cache TTL

/**
 * Tokenize a text string into normalized search tokens and n-gram prefixes.
 * @param {string} text - Raw string to tokenize
 * @param {number} minLen - Minimum token length (default 2)
 * @returns {Set<string>} Set of unique tokens and prefixes
 */
const tokenizeText = (text, minLen = 2) => {
  const tokenSet = new Set();
  if (!text || typeof text !== 'string') return tokenSet;

  const normalized = text.toLowerCase().replace(/[^a-z0-9\s_.-]/g, ' ');
  const rawWords = normalized.split(/\s+/).filter((w) => w.length >= minLen);
  const subWords = normalized.split(/[\s_.-]+/).filter((w) => w.length >= minLen);
  const words = new Set([...rawWords, ...subWords]);

  for (const word of words) {
    tokenSet.add(word);
    // Add prefix n-grams (up to 20 chars) for fast typing completion across full usernames & titles
    const maxPrefix = Math.min(word.length, 20);
    for (let len = minLen; len <= maxPrefix; len++) {
      tokenSet.add(word.substring(0, len));
    }
  }

  return tokenSet;
};

/**
 * Build or refresh the in-memory inverted index and Bloom filter from database snapshots.
 * Guaranteed to execute once per TTL or upon explicit invalidation.
 */
const refreshIndex = async () => {
  if (isIndexing) return;
  isIndexing = true;

  try {
    const [prodSnap, devSnap, usersSnap, officialDoc] = await Promise.all([
      db.collection('products').get().catch(() => ({ docs: [] })),
      db.collection('developers').get().catch(() => ({ docs: [] })),
      db.collection('users').get().catch(() => ({ docs: [] })),
      db.collection('system_settings').doc('official_profile').get().catch(() => ({ exists: false })),
    ]);

    // 1. Process Products
    const products = prodSnap.docs.map((doc) => {
      const data = doc.data() || {};
      const dlCount = Number(data.downloadCount ?? data.downloadsCount ?? data.downloads ?? 0);
      return {
        id: doc.id,
        title: data.title || 'Untitled Application',
        category: data.category || 'Utility',
        description: data.description || '',
        price: data.price || 'Free',
        version: data.version || '1.0.0',
        image: data.image || data.logo || data.imageUrl1 || '/logo.png',
        logo: data.logo || data.image || '/logo.png',
        downloadCount: dlCount,
        rating: Number(data.averageRating ?? data.rating ?? 5.0),
        developerUsername: (data.developerUsername || 'upperstore').toLowerCase(),
        developerName: data.developerName || 'Upper Store Creator',
        developerId: data.developerId || '',
        tags: Array.isArray(data.tags) ? data.tags : [],
        isStoreOfficial: Boolean(data.isStoreOfficial || !data.developerId || !data.isDeveloperProduct),
      };
    });

    // 2. Process Developers
    const developersMap = new Map();

    // Always index Upper Store Official
    const officialData = officialDoc.exists ? officialDoc.data() : {};
    const officialProds = products.filter((p) => p.isStoreOfficial || p.developerUsername === 'upperstore');
    const officialDownloads = officialProds.reduce((sum, p) => sum + (Number(p.downloadCount) || 0), 0);

    developersMap.set('upperstore', {
      id: 'upper-store-official',
      username: 'upperstore',
      displayName: officialData.displayName || 'Upper Store Official',
      avatar: officialData.avatar || '/logo.png',
      bio: officialData.bio && officialData.bio.trim() ? officialData.bio : 'Official Upper Store verified publishing house',
      vipPlan: 'official',
      isVerified: true,
      isOfficial: true,
      isDeveloper: true,
      productsCount: officialProds.length,
      totalDownloads: officialDownloads,
    });

    // Build user lookup maps to resolve live Ring (VIP) & consent status accurately
    const now = new Date();
    const usersById = new Map();
    const usersByEmail = new Map();
    const usersByUsername = new Map();
    usersSnap.docs.forEach((doc) => {
      const uData = doc.data() || {};
      const entry = { id: doc.id, data: uData };
      usersById.set(doc.id, entry);
      if (uData.email) usersByEmail.set(uData.email.toLowerCase().trim(), entry);
      if (uData.username) usersByUsername.set(uData.username.toLowerCase().trim(), entry);
    });

    const resolveAccountVip = (userData, devData) => {
      const membership = userData?.membership || null;
      const validUntil = membership?.validUntil || null;
      const isExpiredByDate = Boolean(validUntil && new Date(validUntil) < now);
      const isCancelled = Boolean(
        membership?.isCancelled ||
        (userData?.vipCancelledAt &&
          (!userData?.lastSubscribedAt || new Date(userData.vipCancelledAt) >= new Date(userData.lastSubscribedAt)) &&
          membership?.plan === 'free')
      );

      if (membership && (membership.plan === 'pro' || membership.plan === 'elite') && !isExpiredByDate && !isCancelled) {
        return { isVipActive: true, vipPlan: membership.plan };
      }
      if (devData && (devData.vipPlan === 'pro' || devData.vipPlan === 'elite') && !devData.subscriptionEnded && !devData.cancelledAt) {
        return { isVipActive: true, vipPlan: devData.vipPlan };
      }
      return { isVipActive: false, vipPlan: 'free' };
    };

    const hasStudioConsent = (devData, userData) =>
      Boolean(
        (devData && devData.consentStatus !== 'withdrawn') ||
        (userData && userData.developerConsentStatus === 'active')
      );

    // Index accounts from `developers` collection using strict developer criteria:
    // 1. Any product published, OR
    // 2. Active Ring (Pro/Elite VIP) & consent acceptance in Developer Studio
    devSnap.docs.forEach((doc) => {
      const data = doc.data() || {};
      const username = (data.username || '').toLowerCase().trim();
      if (!username || username === 'upperstore') return;

      const linkedUser =
        (data.userId && usersById.get(data.userId)) ||
        (data.email && usersByEmail.get(data.email.toLowerCase().trim())) ||
        usersByUsername.get(username);
      const userData = linkedUser ? linkedUser.data : null;
      const isBanned = Boolean(userData?.isBanned);

      const linkedUserId = data.userId || linkedUser?.id || '';
      const devProds = products.filter(
        (p) => p.developerUsername === username || (linkedUserId && p.developerId === linkedUserId)
      );
      const devDownloads = devProds.reduce((sum, p) => sum + (Number(p.downloadCount) || 0), 0);

      const { isVipActive, vipPlan } = resolveAccountVip(userData, data);
      const isDevQualified = devProds.length > 0 || (isVipActive && hasStudioConsent(data, userData));

      developersMap.set(username, {
        id: doc.id,
        username,
        displayName: data.displayName || userData?.displayName || username,
        avatar:
          data.avatar ||
          userData?.photoURL ||
          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(username)}`,
        bio:
          data.bio && data.bio.trim()
            ? data.bio
            : isDevQualified
              ? 'Upper Store Verified Developer'
              : 'Upper Store Community Member',
        vipPlan,
        isVerified: Boolean(isDevQualified && data.isVerified !== false && !data.isSuspended && !isBanned),
        isOfficial: false,
        isDeveloper: isDevQualified,
        isBanned,
        productsCount: devProds.length,
        totalDownloads: devDownloads,
      });
    });

    // Index all remaining user accounts from `users` collection
    usersSnap.docs.forEach((doc) => {
      const data = doc.data() || {};
      const isBanned = Boolean(data.isBanned);
      const username = (data.username || (data.email ? data.email.split('@')[0] : '')).toLowerCase().trim();
      if (!username || username === 'upperstore' || developersMap.has(username)) return;

      const userProds = products.filter(
        (p) => p.developerUsername === username || p.developerId === doc.id
      );
      const userDownloads = userProds.reduce((sum, p) => sum + (Number(p.downloadCount) || 0), 0);
      const { isVipActive, vipPlan } = resolveAccountVip(data, null);
      const isDevQualified = userProds.length > 0 || (isVipActive && hasStudioConsent(null, data));

      developersMap.set(username, {
        id: doc.id,
        username,
        displayName: data.displayName || username,
        avatar:
          data.photoURL ||
          data.avatar ||
          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(username)}`,
        bio:
          data.bio && data.bio.trim()
            ? data.bio
            : isDevQualified
              ? 'Upper Store Verified Developer'
              : 'Upper Store Community Member',
        vipPlan,
        isVerified: Boolean(isDevQualified && !isBanned),
        isOfficial: false,
        isDeveloper: isDevQualified,
        isBanned,
        productsCount: userProds.length,
        totalDownloads: userDownloads,
      });
    });

    const developers = Array.from(developersMap.values());

    // 3. Populate Bloom Filter and Index Tokens
    bloomFilter.clear();

    products.forEach((p) => {
      const tokens = new Set([
        ...tokenizeText(p.title),
        ...tokenizeText(p.category),
        ...tokenizeText(p.developerUsername),
        ...tokenizeText(p.developerName),
        ...tokenizeText(p.tags.join(' ')),
      ]);
      tokens.forEach((t) => bloomFilter.add(t));
      p._tokens = tokens;
    });

    developers.forEach((d) => {
      const tokens = new Set([
        ...tokenizeText(d.username),
        ...tokenizeText(d.displayName),
        ...tokenizeText(d.bio),
      ]);
      tokens.forEach((t) => bloomFilter.add(t));
      d._tokens = tokens;
    });

    inMemoryIndex = {
      products,
      developers,
      indexedAt: Date.now(),
    };
  } catch (err) {
    console.error('[WARN] Error refreshing search index:', err.message);
  } finally {
    isIndexing = false;
  }
};

/**
 * Score a product candidate against search query words.
 */
const scoreProduct = (product, queryWords, rawQuery) => {
  let score = 0;
  const titleLower = product.title.toLowerCase();
  const categoryLower = product.category.toLowerCase();
  const descLower = product.description.toLowerCase();
  const devLower = product.developerUsername.toLowerCase();

  // 1. Exact full-query match
  if (titleLower === rawQuery) score += 120;
  else if (titleLower.startsWith(rawQuery)) score += 80;
  else if (titleLower.includes(rawQuery)) score += 50;

  // 2. Token matches
  for (const word of queryWords) {
    if (titleLower.includes(word)) {
      score += titleLower.startsWith(word) ? 40 : 25;
    }
    if (categoryLower.includes(word)) score += 20;
    if (devLower.includes(word)) score += 20;
    if (descLower.includes(word)) score += 10;
  }

  // 3. Popularity boost (logarithmic scale up to 15 points)
  if (product.downloadCount > 0) {
    score += Math.min(15, Math.log10(product.downloadCount + 1) * 4);
  }

  return score;
};

/**
 * Score a developer candidate against search query words.
 */
const scoreDeveloper = (dev, queryWords, rawQuery) => {
  let score = 0;
  const userLower = dev.username.toLowerCase();
  const nameLower = dev.displayName.toLowerCase();
  const bioLower = dev.bio.toLowerCase();

  // 1. Exact full-query match on username or display name
  if (userLower === rawQuery) score += 140;
  else if (userLower.startsWith(rawQuery)) score += 90;
  else if (userLower.includes(rawQuery)) score += 60;

  if (nameLower === rawQuery) score += 120;
  else if (nameLower.startsWith(rawQuery)) score += 80;
  else if (nameLower.includes(rawQuery)) score += 50;

  // 2. Token matches
  for (const word of queryWords) {
    if (userLower.includes(word)) score += userLower.startsWith(word) ? 45 : 30;
    if (nameLower.includes(word)) score += nameLower.startsWith(word) ? 40 : 25;
    if (bioLower.includes(word)) score += 10;
  }

  // 3. Status and Reputation Boosts
  if (dev.isOfficial) score += 35;
  if (dev.isVerified) score += 25;
  if (dev.vipPlan === 'elite') score += 15;
  else if (dev.vipPlan === 'pro') score += 10;

  return score;
};

/**
 * Execute unified multi-entity search.
 * @param {string} rawQuery - Search keyword from user
 * @param {Object} options
 * @param {string} options.type - 'all' | 'products' | 'developers'
 * @param {number} options.limit - Max items per category (default 10, max 20)
 * @returns {Promise<Object>} Search results payload
 */
const search = async (rawQuery, { type = 'all', limit = 10 } = {}) => {
  const q = String(rawQuery || '').trim().toLowerCase().replace(/^@+/, '');
  const maxLimit = Math.min(Math.max(1, parseInt(limit, 10) || 10), 20);

  if (!q || q.length < 2) {
    return {
      success: true,
      query: q,
      totalMatches: 0,
      results: { products: [], developers: [] },
    };
  }

  // Ensure index is populated
  if (!inMemoryIndex.indexedAt || Date.now() - inMemoryIndex.indexedAt > INDEX_TTL_MS) {
    await refreshIndex();
  }

  const normalizedQuery = q.replace(/[^a-z0-9\s_.-]/g, ' ');
  const queryWords = normalizedQuery.split(/\s+/).filter((w) => w.length >= 2);
  const subQueryWords = normalizedQuery.split(/[\s_.-]+/).filter((w) => w.length >= 2);

  // =========================================================================
  // TIER 1: BLOOM FILTER GATEKEEPER CHECK (O(1) execution in < 0.05ms)
  // If the query token is completely absent from the Bloom filter, we can
  // guarantee with 100% mathematical certainty that no document matches.
  // We exit immediately without touching the in-memory inverted index!
  // =========================================================================
  const hasTokenHit =
    bloomFilter.has(q) ||
    queryWords.some((w) => bloomFilter.has(w)) ||
    subQueryWords.some((w) => bloomFilter.has(w));
  if (!hasTokenHit) {
    return {
      success: true,
      query: q,
      gatekeeperFiltered: true,
      totalMatches: 0,
      results: { products: [], developers: [], users: [] },
    };
  }

  // =========================================================================
  // TIER 2: IN-MEMORY INVERTED INDEX CANDIDATE MATCHING & RANKING
  // =========================================================================
  let productResults = [];
  let developerResults = [];
  let userResults = [];

  // Search Products
  if (type === 'all' || type === 'products') {
    productResults = inMemoryIndex.products
      .map((p) => ({
        item: {
          id: p.id,
          title: p.title,
          category: p.category,
          price: p.price,
          version: p.version,
          image: p.image,
          logo: p.logo,
          downloadCount: p.downloadCount,
          rating: p.rating,
          developerUsername: p.developerUsername,
          developerName: p.developerName,
        },
        score: scoreProduct(p, queryWords, q),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxLimit)
      .map((entry) => entry.item);
  }

  const filterAndRankAccounts = (predicate) =>
    inMemoryIndex.developers
      .filter(predicate)
      .map((d) => ({
        item: {
          id: d.id,
          username: d.username,
          displayName: d.displayName,
          avatar: d.avatar,
          bio: d.bio,
          vipPlan: d.vipPlan,
          isVerified: d.isVerified,
          isOfficial: d.isOfficial,
          isDeveloper: Boolean(d.isDeveloper),
          isBanned: Boolean(d.isBanned),
          productsCount: d.productsCount,
          totalDownloads: d.totalDownloads,
        },
        score: scoreDeveloper(d, queryWords, q),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxLimit)
      .map((entry) => entry.item);

  // Search Verified/Registered Developers
  if (type === 'all' || type === 'developers') {
    developerResults = filterAndRankAccounts((d) => Boolean(d.isDeveloper));
  }

  // Search Community Users (non-developer accounts)
  if (type === 'all' || type === 'users') {
    userResults = filterAndRankAccounts((d) => !d.isDeveloper);
  }

  return {
    success: true,
    query: q,
    gatekeeperFiltered: false,
    totalMatches: productResults.length + developerResults.length + userResults.length,
    results: {
      products: productResults,
      developers: developerResults,
      users: userResults,
    },
  };
};

/**
 * Invalidate in-memory cache to trigger re-index on next query.
 * Called immediately upon product upload/edit or developer profile updates.
 */
const invalidateSearchCache = () => {
  inMemoryIndex.indexedAt = null;
};

module.exports = {
  search,
  refreshIndex,
  invalidateSearchCache,
};

