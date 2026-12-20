// =========================================================
// DOWNLOAD TRACKER UTILITY (DATABASE SYNC & REAL USER HISTORY)
// =========================================================

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) || 'http://localhost:5000';
const DOWNLOAD_COOLDOWN_MS = 10000; // 10s client-side burst click deduplication
const CLIENT_LOCK_STORAGE_KEY = 'upper_recent_download_locks';
const recentDownloadLocks = new Map();

const getDownloadLockKey = (userEmail, productId) => {
  const cleanEmail = String(userEmail || '').trim().toLowerCase() || 'anonymous';
  const cleanProdId = String(productId || 'custom').trim();
  return `${cleanEmail}:${cleanProdId}`;
};

const readSessionLocks = () => {
  try {
    const raw = sessionStorage.getItem(CLIENT_LOCK_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const isDownloadInCooldown = (userEmail, productId) => {
  if (!productId) return false;
  const key = getDownloadLockKey(userEmail, productId);
  const now = Date.now();
  const memExpiry = recentDownloadLocks.get(key);
  if (memExpiry && memExpiry > now) return true;

  const stored = readSessionLocks();
  const storedExpiry = Number(stored[key] || 0);
  if (storedExpiry > now) {
    recentDownloadLocks.set(key, storedExpiry);
    return true;
  }
  return false;
};

const tryAcquireClientDownloadLock = (userEmail, productId) => {
  if (!productId) return true;
  if (isDownloadInCooldown(userEmail, productId)) return false;

  const key = getDownloadLockKey(userEmail, productId);
  const expiresAt = Date.now() + DOWNLOAD_COOLDOWN_MS;
  recentDownloadLocks.set(key, expiresAt);

  try {
    const stored = readSessionLocks();
    const now = Date.now();
    // Prune expired entries
    Object.keys(stored).forEach((k) => {
      if (Number(stored[k] || 0) <= now) delete stored[k];
    });
    stored[key] = expiresAt;
    sessionStorage.setItem(CLIENT_LOCK_STORAGE_KEY, JSON.stringify(stored));
  } catch (_) {}

  return true;
};

// Retrieve all local product download increments from localStorage
export const getProductDownloadCountMap = () => {
  try {
    const data = localStorage.getItem('upper_product_downloads');
    return data ? JSON.parse(data) : {};
  } catch (err) {
    console.warn('Failed to parse product downloads from localStorage:', err);
    return {};
  }
};

// Get single product's real download count (never double-counts backendCount + local cache)
export const getProductDownloadCount = (productId, backendCount = 0) => {
  if (!productId) return 0;
  const map = getProductDownloadCountMap();
  const base = Number(backendCount || 0);
  const localKnown = Number(map[productId] || 0);
  return Math.max(base, localKnown);
};

// Format count for display (e.g., 1420 -> "1.4k")
export const formatDownloadCount = (count) => {
  const num = Number(count) || 0;
  if (num >= 1000000) {
    return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  }
  if (num >= 1000) {
    return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  }
  return num.toLocaleString();
};

// Sync download record to backend database & update local product count
export const incrementProductDownloadCount = async (productId, userEmail = '', currentBackendCount = 0) => {
  if (!productId) return { deduplicated: false };
  if (!tryAcquireClientDownloadLock(userEmail, productId)) {
    return { deduplicated: true };
  }
  try {
    const map = getProductDownloadCountMap();
    const nextOptimistic = Math.max(Number(currentBackendCount || 0), Number(map[productId] || 0)) + 1;
    map[productId] = nextOptimistic;
    localStorage.setItem('upper_product_downloads', JSON.stringify(map));

    // Dispatch instant local reactive event
    window.dispatchEvent(
      new CustomEvent('productDownloadsUpdated', { detail: { productId, newCount: nextOptimistic } })
    );

    // Send async backend counter increment to Firestore
    fetch(`${API_BASE}/api/products/${productId}/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('upper_user_token')}` },
      body: JSON.stringify({ userEmail }),
    }).catch((err) => {
      console.warn('Failed to sync download count to server:', err);
    });
  } catch (err) {
    console.warn('Failed to update download count in localStorage:', err);
  }
};

// Record download in database & local storage cache (signed-in accounts)
const recordUserDownload = async (userEmail, product) => {
  if (!product) return { deduplicated: false };
  const cleanEmail = userEmail ? userEmail.trim().toLowerCase() : '';
  if (!tryAcquireClientDownloadLock(cleanEmail, product.id)) {
    return { deduplicated: true };
  }
  const storageKey = cleanEmail ? `upper_user_download_history_${cleanEmail}` : null;

  const newRecord = {
    downloadId: `dl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    productId: product.id || 'custom',
    title: product.title || 'Downloaded Item',
    category: product.category || 'Digital Asset',
    version: product.version || '1.0.0',
    image: product.image || product.logo || '',
    price: product.price || 'Free',
    downloadedAt: new Date().toISOString(),
  };

  try {
    // 1. Instant local user history cache update (if signed in)
    if (storageKey) {
      const existingStr = localStorage.getItem(storageKey);
      const history = existingStr ? JSON.parse(existingStr) : [];
      const updatedHistory = [newRecord, ...history];
      localStorage.setItem(storageKey, JSON.stringify(updatedHistory));
      window.dispatchEvent(
        new CustomEvent('downloadHistoryUpdated', { detail: { userEmail: cleanEmail, record: newRecord } })
      );
    }

    // 2. Instant local optimistic total increment (no double-counting on refresh)
    if (product && product.id) {
      const prodMap = getProductDownloadCountMap();
      const nextOptimistic = Math.max(Number(product.downloadCount || 0), Number(prodMap[product.id] || 0)) + 1;
      prodMap[product.id] = nextOptimistic;
      localStorage.setItem('upper_product_downloads', JSON.stringify(prodMap));
      window.dispatchEvent(
        new CustomEvent('productDownloadsUpdated', { detail: { productId: product.id, newCount: nextOptimistic } })
      );
    }

    // 3. Persist download record & increment product count in backend database (Firestore)
    fetch(`${API_BASE}/api/downloads/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('upper_user_token')}` },
      body: JSON.stringify({
        userEmail: cleanEmail || 'anonymous',
        productId: product.id,
        title: product.title,
        category: product.category,
        version: product.version,
        image: product.image || product.logo,
        price: product.price,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data && data.newDownloadCount != null && product?.id) {
          const prodMap = getProductDownloadCountMap();
          prodMap[product.id] = Number(data.newDownloadCount);
          localStorage.setItem('upper_product_downloads', JSON.stringify(prodMap));
          window.dispatchEvent(
            new CustomEvent('productDownloadsUpdated', { detail: { productId: product.id, newCount: Number(data.newDownloadCount) } })
          );
        }
      })
      .catch((err) => {
        console.warn('Failed to persist download to database:', err);
      });
  } catch (err) {
    console.warn('Failed to record user download history:', err);
  }
};

// Fetch user's download history array from backend database
export const fetchUserDownloadHistoryFromDB = async (userEmail) => {
  if (!userEmail) return [];
  const cleanEmail = userEmail.trim().toLowerCase();
  const storageKey = `upper_user_download_history_${cleanEmail}`;

  try {
    const token = localStorage.getItem('upper_user_token') || localStorage.getItem('adminToken');
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE}/api/downloads/history/${encodeURIComponent(cleanEmail)}`, {
      headers,
    });
    if (res.ok) {
      const dbHistory = await res.json();
      if (Array.isArray(dbHistory)) {
        localStorage.setItem(storageKey, JSON.stringify(dbHistory));
        window.dispatchEvent(
          new CustomEvent('downloadHistoryUpdated', { detail: { userEmail: cleanEmail, history: dbHistory } })
        );
        return dbHistory;
      }
    }
  } catch (err) {
    console.warn('Failed to fetch download history from DB:', err);
  }

  return getUserDownloadHistory(cleanEmail);
};

// Fetch user's download history array from local cache synchronously
export const getUserDownloadHistory = (userEmail) => {
  if (!userEmail) return [];
  const cleanEmail = userEmail.trim().toLowerCase();
  const storageKey = `upper_user_download_history_${cleanEmail}`;
  try {
    const existingStr = localStorage.getItem(storageKey);
    return existingStr ? JSON.parse(existingStr) : [];
  } catch (err) {
    console.warn('Failed to fetch user download history:', err);
    return [];
  }
};

// Clear user's download history in local cache & database
export const clearUserDownloadHistory = async (userEmail) => {
  if (!userEmail) return;
  const cleanEmail = userEmail.trim().toLowerCase();
  const storageKey = `upper_user_download_history_${cleanEmail}`;
  try {
    localStorage.removeItem(storageKey);
    window.dispatchEvent(new CustomEvent('downloadHistoryUpdated', { detail: { userEmail: cleanEmail } }));

    const token = localStorage.getItem('upper_user_token') || localStorage.getItem('adminToken');
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    // Delete history in backend database
    fetch(`${API_BASE}/api/downloads/history/${encodeURIComponent(cleanEmail)}`, {
      method: 'DELETE',
      headers,
    }).catch((err) => {
      console.warn('Failed to clear download history in DB:', err);
    });
  } catch (err) {
    console.warn('Failed to clear user download history:', err);
  }
};


export async function startProductDownload(user, product, variant = null) {
  if (!user || user.isBanned) return false;
  const token = localStorage.getItem('upper_user_token');
  const id = product.productId || product.id;
  try {
    const response = await fetch(API_BASE + '/api/downloads/ticket', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, variant }),
    });
    const result = await response.json();
    if (!response.ok || !result.ticket) {
      alert(result.message || 'Download unavailable. Please try again.');
      return false;
    }
    if (token !== localStorage.getItem('upper_user_token')) return false;
    recordUserDownload(user.email, { ...product, id });
    window.location.assign('/api/download?ticket=' + encodeURIComponent(result.ticket));
    return true;
  } catch {
    alert('Unable to verify download access. Please try again.');
    return false;
  }
}
