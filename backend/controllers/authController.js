const { db, authAdmin } = require('../config/firebase');
const { getJwtSecret } = require('../config/jwtConfig');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const { uploadFileToCloudOrLocal } = require('../services/imagekitService');
const { sendWelcomeEmail, sendLoginAlertEmail, sendAccountActionEmail } = require('../services/emailService');
const {
  generateTotpSecret,
  verifyTotpCode,
  buildOtpAuthUrl,
  encryptSecret,
  decryptSecret,
  generateRecoveryCodes,
  consumeRecoveryCode,
} = require('../services/totpService');

function notifyAccountAction(user, action, occurredAt, reason) {
  sendAccountActionEmail({
    userEmail: user.email,
    displayName: user.displayName || user.username,
    action,
    occurredAt,
    reason,
  }).then(result => {
    if (!result?.success) console.warn(`Account ${action} notice was not sent.`);
  }).catch(err => console.warn(`Account ${action} email failed:`, err.message));
}

const generateToken = (uid, role = 'user', email = null) => {
  const payload = { uid, role };
  if (email) payload.email = email.trim().toLowerCase();
  // Shorter session window for administrators to limit blast radius of a leaked token
  const expiresIn = role === 'admin' ? '12h' : '7d';
  return jwt.sign(payload, getJwtSecret(), { expiresIn });
};

const resolveUserMembership = async (userData, userDocRef = null) => {
  const defaultMembership = { plan: 'free', badge: null, ring: null, validUntil: null };
  if (!userData || !userData.membership) return defaultMembership;
  const m = userData.membership;
  if (m.plan && m.plan !== 'free') {
    if (m.validUntil && new Date(m.validUntil) < new Date()) {
      // Expiration date has passed! Automatically remove user's badge and rings in Firestore
      if (userDocRef && typeof userDocRef.update === 'function') {
        try {
          const nowIso = new Date().toISOString();
          await userDocRef.update({
            membership: defaultMembership,
            isVip: false,
            vipPlan: 'free',
            vipExpiredAt: m.validUntil,
            updatedAt: nowIso,
          });
          console.log(`[VIP Expiry] Subscription expired for ${userData.email || 'user'}. Reverted to free tier in Firestore.`);

          // Cascade downgrade developer profile and products
          const targetUid = userDocRef.id;
          const targetEmail = (userData.email || '').toLowerCase().trim();
          if (targetUid || targetEmail) {
            try {
              const devSnap = targetUid
                ? await db.collection('developers').where('userId', '==', targetUid).get()
                : await db.collection('developers').where('email', '==', targetEmail).get();
              for (const d of devSnap.docs) {
                await d.ref.update({
                  vipPlan: 'free',
                  isVipActive: false,
                  subscriptionEnded: true,
                  updatedAt: nowIso,
                });
              }
              const prodSnap = targetUid
                ? await db.collection('products').where('developerId', '==', targetUid).get()
                : await db.collection('products').where('developerEmail', '==', targetEmail).get();
              for (const p of prodSnap.docs) {
                await p.ref.update({
                  developerTier: 'free',
                  updatedAt: nowIso,
                });
              }
              const cacheService = require('../services/cacheService');
              cacheService.invalidate('products_list');
              const { invalidateSearchCache } = require('../services/searchService');
              invalidateSearchCache();
            } catch (cascadeErr) {
              console.warn('[VIP Expiry] Cascade developer/product downgrade error:', cascadeErr.message);
            }
          }
        } catch (err) {
          console.warn('[VIP Expiry] Error removing expired badge in Firestore:', err.message);
        }
      }
      return defaultMembership; // Expired: badge removed!
    }
    return {
      plan: m.plan,
      badge: m.badge || (m.plan === 'elite' ? 'crimson' : 'gold'),
      ring: m.ring || (m.plan === 'elite' ? 'crimson_white' : 'yellow_white'),
      validUntil: m.validUntil || null,
    };
  }
  return defaultMembership;
};

// ==========================================
// ADMIN AUTHENTICATION
// ==========================================

// @desc    Login admin
// @route   POST /api/auth/login
// @access  Public
const loginAdmin = async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ message: 'Valid username and password are required.' });
  }
  const cleanUsername = username.trim();
  if (!cleanUsername || cleanUsername.length > 100 || !password || password.length > 200) {
    return res.status(400).json({ message: 'Valid username and password are required.' });
  }
  try {
    const adminRef = db.collection('admins').where('username', '==', cleanUsername);
    const snapshot = await adminRef.get();

    if (snapshot.empty) {
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    const adminDoc = snapshot.docs[0];
    const adminData = adminDoc.data();

    const isMatch = await bcrypt.compare(password, adminData.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    // If Authenticator 2FA is enabled, issue a short-lived challenge token ONLY (no admin role!)
    if (adminData.twoFactorEnabled && adminData.twoFactorSecret) {
      const tempToken = jwt.sign(
        { uid: adminDoc.id, purpose: 'admin_2fa' },
        getJwtSecret(),
        { expiresIn: '5m' }
      );
      return res.json({
        requires2FA: true,
        tempToken,
        username: adminData.username,
        message: 'Enter the 6-digit code from your authenticator app.',
      });
    }

    // Trigger Admin Security Login Alert Email
    const adminAlertEmail = process.env.ADMIN_ALERT_EMAIL || process.env.GMAIL_USER || 'upper.official.in@gmail.com';
    sendLoginAlertEmail(adminAlertEmail, adminData.username || 'Store Admin', 'Admin Portal Access').catch((err) =>
      console.error('Admin login alert email trigger error:', err)
    );

    res.json({
      uid: adminDoc.id,
      username: adminData.username,
      role: 'admin',
      token: generateToken(adminDoc.id, 'admin'),
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error during admin login.' });
  }
};

// @desc    Complete admin login by verifying TOTP 2FA code or single-use recovery code
// @route   POST /api/auth/login/verify-2fa
// @access  Public (Requires valid 5m admin_2fa challenge token)
const verifyAdmin2FA = async (req, res) => {
  const { tempToken, code } = req.body || {};
  if (typeof tempToken !== 'string' || typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ message: 'Verification token and authenticator code are required.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(tempToken, getJwtSecret());
  } catch {
    return res.status(401).json({ message: 'Verification session expired. Please sign in again.' });
  }

  if (!decoded || decoded.purpose !== 'admin_2fa' || !decoded.uid) {
    return res.status(401).json({ message: 'Invalid verification session.' });
  }

  try {
    const adminRef = db.collection('admins').doc(decoded.uid);
    const adminDoc = await adminRef.get();
    if (!adminDoc.exists) {
      return res.status(401).json({ message: 'Admin account not found.' });
    }

    const adminData = adminDoc.data();
    if (!adminData.twoFactorEnabled || !adminData.twoFactorSecret) {
      return res.status(400).json({ message: 'Two-factor authentication is not enabled on this account.' });
    }

    const secret = decryptSecret(adminData.twoFactorSecret);
    if (!secret) {
      return res.status(500).json({ message: 'Unable to verify 2FA secret. Check server encryption key.' });
    }

    const cleanCode = code.trim();
    const validTotp = verifyTotpCode(secret, cleanCode, 1);
    let usedRecovery = false;

    if (!validTotp) {
      const recoveryCheck = consumeRecoveryCode(adminData.twoFactorRecoveryHashes, cleanCode);
      if (!recoveryCheck.matched) {
        return res.status(401).json({ message: 'Invalid authenticator or recovery code.' });
      }
      usedRecovery = true;
      await adminRef.update({
        twoFactorRecoveryHashes: recoveryCheck.remainingHashes,
        twoFactorUpdatedAt: new Date().toISOString(),
      });
    }

    const adminAlertEmail = process.env.ADMIN_ALERT_EMAIL || process.env.GMAIL_USER || 'upper.official.in@gmail.com';
    const contextLabel = usedRecovery ? 'Admin Portal Access (Recovery Code)' : 'Admin Portal Access (2FA Verified)';
    sendLoginAlertEmail(adminAlertEmail, adminData.username || 'Store Admin', contextLabel).catch((err) =>
      console.error('Admin login alert email trigger error:', err)
    );

    return res.json({
      uid: adminDoc.id,
      username: adminData.username,
      role: 'admin',
      usedRecoveryCode: usedRecovery,
      token: generateToken(adminDoc.id, 'admin'),
    });
  } catch (error) {
    console.error('Verify admin 2FA error:', error);
    return res.status(500).json({ message: 'Server error verifying 2FA code.' });
  }
};

// @desc    Get admin 2FA status
// @route   GET /api/auth/admin/2fa/status
// @access  Private (Admin)
const getAdmin2FAStatus = async (req, res) => {
  try {
    const adminDoc = await db.collection('admins').doc(req.admin.uid).get();
    if (!adminDoc.exists) {
      return res.status(404).json({ message: 'Admin account not found.' });
    }
    const d = adminDoc.data();
    return res.json({
      enabled: Boolean(d.twoFactorEnabled && d.twoFactorSecret),
      enabledAt: d.twoFactorEnabledAt || null,
      recoveryCodesRemaining: Array.isArray(d.twoFactorRecoveryHashes) ? d.twoFactorRecoveryHashes.length : 0,
      username: d.username || 'admin',
    });
  } catch (error) {
    console.error('Get admin 2FA status error:', error);
    return res.status(500).json({ message: 'Error loading 2FA status.' });
  }
};

// @desc    Generate pending TOTP secret for QR setup
// @route   POST /api/auth/admin/2fa/setup
// @access  Private (Admin)
const setupAdmin2FA = async (req, res) => {
  try {
    const adminRef = db.collection('admins').doc(req.admin.uid);
    const adminDoc = await adminRef.get();
    if (!adminDoc.exists) {
      return res.status(404).json({ message: 'Admin account not found.' });
    }
    const adminData = adminDoc.data();
    const secret = generateTotpSecret(20);
    const encryptedPending = encryptSecret(secret);
    const accountName = adminData.username || 'admin';
    const otpauthUrl = buildOtpAuthUrl({ secret, accountName, issuer: 'Upper Store' });

    await adminRef.update({
      pendingTwoFactorSecret: encryptedPending,
      pendingTwoFactorCreatedAt: new Date().toISOString(),
    });

    return res.json({
      secret,
      otpauthUrl,
      accountName,
      issuer: 'Upper Store',
    });
  } catch (error) {
    console.error('Setup admin 2FA error:', error);
    return res.status(500).json({ message: 'Error initializing 2FA setup.' });
  }
};

// @desc    Confirm first TOTP code and enable 2FA (returns one-time recovery codes)
// @route   POST /api/auth/admin/2fa/enable
// @access  Private (Admin)
const enableAdmin2FA = async (req, res) => {
  const { code } = req.body || {};
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
    return res.status(400).json({ message: 'Enter a valid 6-digit code from your authenticator app.' });
  }

  try {
    const adminRef = db.collection('admins').doc(req.admin.uid);
    const adminDoc = await adminRef.get();
    if (!adminDoc.exists) {
      return res.status(404).json({ message: 'Admin account not found.' });
    }
    const adminData = adminDoc.data();
    if (!adminData.pendingTwoFactorSecret) {
      return res.status(400).json({ message: 'Start 2FA setup first to generate a QR code.' });
    }

    const pendingSecret = decryptSecret(adminData.pendingTwoFactorSecret);
    if (!pendingSecret || !verifyTotpCode(pendingSecret, code, 1)) {
      return res.status(400).json({ message: 'Invalid 6-digit code. Make sure your device time is synced and try again.' });
    }

    const { codes, hashes } = generateRecoveryCodes(8);
    const nowIso = new Date().toISOString();

    await adminRef.update({
      twoFactorEnabled: true,
      twoFactorSecret: adminData.pendingTwoFactorSecret,
      twoFactorRecoveryHashes: hashes,
      twoFactorEnabledAt: nowIso,
      twoFactorUpdatedAt: nowIso,
      pendingTwoFactorSecret: null,
      pendingTwoFactorCreatedAt: null,
    });

    return res.json({
      enabled: true,
      enabledAt: nowIso,
      recoveryCodes: codes,
      message: 'Authenticator 2FA is now enabled. Save these recovery codes in a safe place.',
    });
  } catch (error) {
    console.error('Enable admin 2FA error:', error);
    return res.status(500).json({ message: 'Error enabling 2FA.' });
  }
};

// @desc    Disable admin 2FA (requires current password + valid TOTP or recovery code)
// @route   POST /api/auth/admin/2fa/disable
// @access  Private (Admin)
const disableAdmin2FA = async (req, res) => {
  const { password, code } = req.body || {};
  if (typeof password !== 'string' || !password || typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ message: 'Current password and authenticator (or recovery) code are required.' });
  }

  try {
    const adminRef = db.collection('admins').doc(req.admin.uid);
    const adminDoc = await adminRef.get();
    if (!adminDoc.exists) {
      return res.status(404).json({ message: 'Admin account not found.' });
    }
    const adminData = adminDoc.data();

    const isMatch = await bcrypt.compare(password, adminData.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect admin password.' });
    }

    if (!adminData.twoFactorEnabled || !adminData.twoFactorSecret) {
      return res.status(400).json({ message: '2FA is not currently enabled.' });
    }

    const secret = decryptSecret(adminData.twoFactorSecret);
    const validTotp = secret && verifyTotpCode(secret, code.trim(), 1);
    const validRecovery = !validTotp && consumeRecoveryCode(adminData.twoFactorRecoveryHashes, code.trim()).matched;

    if (!validTotp && !validRecovery) {
      return res.status(401).json({ message: 'Invalid authenticator or recovery code.' });
    }

    await adminRef.update({
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorRecoveryHashes: [],
      twoFactorEnabledAt: null,
      pendingTwoFactorSecret: null,
      pendingTwoFactorCreatedAt: null,
      twoFactorUpdatedAt: new Date().toISOString(),
    });

    return res.json({
      enabled: false,
      message: 'Authenticator 2FA has been disabled.',
    });
  } catch (error) {
    console.error('Disable admin 2FA error:', error);
    return res.status(500).json({ message: 'Error disabling 2FA.' });
  }
};

// @desc    One-time initial admin setup (Permanently locked if an admin exists)
// @route   POST /api/auth/setup
// @access  Restricted / Setup Secret
const setupAdmin = async (req, res) => {
  const { username, password, setupSecret } = req.body;
  const setupKeyHeader = req.headers['x-setup-key'];

  try {
    // 1. Check if ANY admin already exists in the database
    const existingAdmins = await db.collection('admins').limit(1).get();
    if (!existingAdmins.empty) {
      return res.status(403).json({
        message: 'Forbidden: Admin setup is permanently locked because an admin account already exists.',
      });
    }

    // 2. If an ADMIN_SETUP_SECRET is configured in .env, verify it
    const configuredSecret = process.env.ADMIN_SETUP_SECRET || process.env.SETUP_SECRET_TOKEN;
    if (configuredSecret) {
      const providedSecret = setupSecret || setupKeyHeader;
      if (providedSecret !== configuredSecret) {
        return res.status(401).json({ message: 'Unauthorized: Invalid setup secret key.' });
      }
    }

    // 3. Validate input
    if (!username || !password || username.trim().length < 3 || password.trim().length < 6) {
      return res.status(400).json({
        message: 'Username must be at least 3 characters and password at least 6 characters.',
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password.trim(), salt);

    await db.collection('admins').add({
      username: username.trim(),
      password: hashedPassword,
      createdAt: new Date().toISOString(),
    });

    res.status(201).json({
      message: 'Admin created successfully. Setup is now permanently locked.',
    });
  } catch (error) {
    console.error('Setup error:', error);
    res.status(500).json({ message: 'Error creating admin.' });
  }
};

// ==========================================
// USER AUTHENTICATION (REGISTER, LOGIN, GOOGLE OAUTH)
// ==========================================

/**
 * Validate strict username rules:
 * - Unique across users
 * - Can contain small letters (a-z), numbers (0-9), underscores (_), and dots (.) only
 * - No uppercase letters, spaces, or other special characters
 * - Length: 3 to 16 characters
 */
const validateUsernameFormat = (username) => {
  if (!username || typeof username !== 'string') {
    return { valid: false, message: 'Username is required.' };
  }
  let clean = username.trim().toLowerCase();
  // Automatically strip leading @ if user entered e.g. "@username"
  if (clean.startsWith('@')) {
    clean = clean.replace(/^@+/, '');
  }
  if (clean.length < 3) {
    return { valid: false, message: 'Username must be at least 3 characters long.' };
  }
  if (clean.length > 16) {
    return { valid: false, message: 'Username cannot exceed 16 characters.' };
  }
  if (!/^[a-z0-9_.]+$/.test(clean)) {
    return {
      valid: false,
      message: 'Username can only contain small letters (a-z), numbers (0-9), underscores (_), and dots (.). No uppercase, spaces, or other special characters are allowed.',
    };
  }
  return { valid: true, clean };
};

/**
 * Generate a unique compliant username from the first 16 characters of the email prefix
 */
const generateUniqueUsername = async (identifier, excludeUserId = null) => {
  let base = (identifier || 'user')
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .slice(0, 16);
  if (!base || base.length < 3) {
    base = ('user_' + Math.floor(100 + Math.random() * 900)).slice(0, 16);
  }
  let candidate = base;
  let counter = 1;
  while (true) {
    const snap = await db.collection('users').where('username', '==', candidate).limit(1).get();
    if (snap.empty) {
      return candidate;
    }
    const doc = snap.docs[0];
    if (excludeUserId && doc.id === excludeUserId) {
      return candidate;
    }
    const suffix = '_' + counter;
    candidate = base.slice(0, Math.max(1, 16 - suffix.length)) + suffix;
    counter++;
  }
};

/**
 * Format date to exact Month and Year with no day/date (e.g., "November 2026")
 */
const formatExactMonthYear = (dateInput = new Date()) => {
  if (typeof dateInput === 'string' && /^[A-Z][a-z]+ \d{4}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = isNaN(d.getTime()) ? new Date() : d;
  return valid.toLocaleString('en-US', { month: 'long', year: 'numeric' });
};

// @desc    Register new end-user
// @route   POST /api/auth/user/register
// @access  Public
const registerUser = async (req, res) => {
  const { email, password, displayName, username, ageConfirmed, consentAccepted } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  if (ageConfirmed === false || consentAccepted === false || ageConfirmed !== true || consentAccepted !== true) {
    return res.status(400).json({
      message: 'You must confirm you are 18+ and accept the Upper Store Data Processing Consent Notice, Privacy Policy, and Terms of Service.',
    });
  }

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const cleanEmail = String(email).trim().toLowerCase();
  if (cleanEmail.length > 120) {
    return res.status(400).json({ message: 'Email address cannot exceed 120 characters.' });
  }
  if (!EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ message: 'Please provide a valid email address.' });
  }

  if (password.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
  }
  if (password.length > 100) {
    return res.status(400).json({ message: 'Password cannot exceed 100 characters.' });
  }

  if (displayName && String(displayName).trim().length > 50) {
    return res.status(400).json({ message: 'Display name cannot exceed 50 characters.' });
  }

  // Validate Username (if provided) or generate from first 10 chars of email prefix
  let cleanUsername;
  if (username && String(username).trim()) {
    const uv = validateUsernameFormat(username);
    if (!uv.valid) {
      return res.status(400).json({ message: uv.message });
    }
    cleanUsername = uv.clean;
  } else {
    cleanUsername = await generateUniqueUsername(cleanEmail);
  }

  try {
    
    // Check if user already exists
    const usersRef = db.collection('users').where('email', '==', cleanEmail);
    const snapshot = await usersRef.get();

    if (!snapshot.empty) {
      return res.status(400).json({ message: 'An account with this email already exists.' });
    }

    // Check if username is already taken
    const usernameSnap = await db.collection('users').where('username', '==', cleanUsername).limit(1).get();
    if (!usernameSnap.empty) {
      return res.status(400).json({ message: 'Username @' + cleanUsername + ' is already taken. Please choose another.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    const photoURL = `https://unavatar.io/${encodeURIComponent(cleanEmail)}?fallback=https%3A%2F%2Fapi.dicebear.com%2F7.x%2Finitials%2Fsvg%3Fseed%3D${encodeURIComponent(cleanEmail)}`;

    const now = new Date();
    const joinedAt = formatExactMonthYear(now);
    const createdAt = now.toISOString();

    const newUserRef = await db.collection('users').add({
      email: cleanEmail,
      username: cleanUsername,
      password: hashedPassword,
      displayName: displayName ? displayName.trim() : cleanUsername,
      photoURL,
      provider: 'email',
      membership: { plan: 'free', badge: null, validUntil: null },
      subscriptionCount: 0,
      totalVipDays: 0,
      totalAmountSpent: 0,
      lastSubscribedAt: null,
      consentStatus: 'active',
      consentAcceptedAt: createdAt,
      consentWithdrawnAt: null,
      consentHistory: [
        {
          action: 'accepted',
          type: 'user_statutory_dpdp',
          legalBasis: 'DPDP Act 2023 Section 6',
          timestamp: createdAt,
        },
      ],
      joinedAt,
      createdAt,
    });

    try {
      const { invalidateSearchCache } = require('../services/searchService');
      invalidateSearchCache();
    } catch (_) {}

    const userProfile = {
      uid: newUserRef.id,
      email: cleanEmail,
      username: cleanUsername,
      displayName: displayName ? displayName.trim() : cleanUsername,
      photoURL,
      provider: 'email',
      membership: { plan: 'free', badge: null, validUntil: null },
      subscriptionCount: 0,
      totalVipDays: 0,
      totalAmountSpent: 0,
      lastSubscribedAt: null,
      consentStatus: 'active',
      consentAcceptedAt: createdAt,
      consentWithdrawnAt: null,
      joinedAt,
      createdAt,
      role: 'user',
    };

    // Trigger Welcome Email asynchronously
    sendWelcomeEmail(cleanEmail, userProfile.displayName).catch((err) =>
      console.error('Welcome email async trigger error:', err)
    );

    res.status(201).json({
      message: 'Account created successfully.',
      user: userProfile,
      token: generateToken(newUserRef.id, 'user', cleanEmail),
    });
  } catch (error) {
    console.error('User registration error:', error);
    res.status(500).json({ message: 'Failed to create user account.' });
  }
};

// @desc    Login user with email & password
// @route   POST /api/auth/user/login
// @access  Public
const loginUser = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  try {
    const cleanEmail = email.trim().toLowerCase();
    const usersRef = db.collection('users').where('email', '==', cleanEmail);
    const snapshot = await usersRef.get();

    if (snapshot.empty) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const userDoc = snapshot.docs[0];
    const userData = userDoc.data();

    if (userData.provider === 'google' && !userData.password) {
      return res.status(400).json({ message: 'This email is linked with Google Sign-In. Please click "Continue with Google".' });
    }

    const isMatch = await bcrypt.compare(password, userData.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (userData.isBanned) return res.status(403).json({ code: 'ACCOUNT_BANNED', message: 'Your account is restricted. Contact Upper Store to appeal.' });

    const photoURL = userData.photoURL || `https://unavatar.io/${encodeURIComponent(cleanEmail)}?fallback=https%3A%2F%2Fapi.dicebear.com%2F7.x%2Finitials%2Fsvg%3Fseed%3D${encodeURIComponent(cleanEmail)}`;

    let userUsername = userData.username;
    if (!userUsername) {
      userUsername = await generateUniqueUsername(userData.email, userDoc.id);
      await userDoc.ref.update({ username: userUsername });
    }

    const membership = await resolveUserMembership(userData, userDoc.ref);

    const joinedAt = userData.joinedAt || formatExactMonthYear(userData.createdAt || userDoc.createTime?.toDate() || new Date());
    if (!userData.joinedAt) {
      userDoc.ref.update({ joinedAt }).catch(() => {});
    }

    const userProfile = {
      uid: userDoc.id,
      email: userData.email,
      username: userUsername,
      displayName: userData.displayName || userUsername || userData.email.split('@')[0],
      provider: userData.provider || 'email',
      photoURL,
      isBanned: Boolean(userData.isBanned),
      bannedAt: userData.bannedAt || null,
      lastAppealedAt: userData.lastAppealedAt || null,
      membership,
      subscriptionCount: Number(userData.subscriptionCount) || 0,
      totalVipDays: Number(userData.totalVipDays) || 0,
      totalAmountSpent: Number(userData.totalAmountSpent) || 0,
      lastSubscribedAt: userData.lastSubscribedAt || null,
      lastSubscriptionPlan: userData.lastSubscriptionPlan || null,
      joinedAt,
      createdAt: userData.createdAt || userDoc.createTime?.toDate()?.toISOString() || new Date().toISOString(),
      consentStatus: userData.consentStatus || 'active',
      consentAcceptedAt: userData.consentAcceptedAt || userData.createdAt || null,
      consentWithdrawnAt: userData.consentWithdrawnAt || null,
      developerConsentAcceptedAt: userData.developerConsentAcceptedAt || null,
      developerConsentWithdrawnAt: userData.developerConsentWithdrawnAt || null,
      developerConsentStatus: userData.developerConsentStatus || null,
      role: 'user',
    };

    // Trigger Login Alert Email asynchronously
    sendLoginAlertEmail(userProfile.email, userProfile.displayName, 'Email & Password').catch((err) =>
      console.error('Login alert email trigger error:', err)
    );

    res.json({
      message: 'Logged in successfully.',
      user: userProfile,
      token: generateToken(userDoc.id, 'user', cleanEmail),
    });
  } catch (error) {
    console.error('User login error:', error);
    res.status(500).json({ message: 'Server error during user login.' });
  }
};

// @desc    Google OAuth2.0 Login / Register Sync
// @route   POST /api/auth/user/google
// @access  Public
const googleOAuthLogin = async (req, res) => {
  const { idToken, credential, displayName, photoURL, googleId } = req.body;

  const rawToken = idToken || credential;
  if (!rawToken) {
    return res.status(400).json({ message: 'Authentication token is required for Google Sign-In.' });
  }

  try {
    let verifiedEmail = null;
    let verifiedName = displayName || null;
    let verifiedPhoto = photoURL || null;
    let verifiedUid = googleId || null;

    // 1. Verify token with Firebase Admin Auth if initialized
    const adminAuth = typeof authAdmin === 'function' ? authAdmin() : authAdmin;
    if (adminAuth && typeof adminAuth.verifyIdToken === 'function') {
      try {
        const decoded = await adminAuth.verifyIdToken(rawToken);
        if (decoded && decoded.email) {
          if (decoded.email_verified === false) {
            return res.status(401).json({ message: 'Google account email is not verified.' });
          }
          verifiedEmail = decoded.email.trim().toLowerCase();
          verifiedName = decoded.name || verifiedName;
          verifiedPhoto = decoded.picture || verifiedPhoto;
          verifiedUid = decoded.uid || verifiedUid;
        }
      } catch (fbErr) {
        // Fall back to Google tokeninfo
      }
    }

    // 2. Cryptographic verification fallback via Google tokeninfo API
    if (!verifiedEmail) {
      try {
        const gRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(rawToken)}`);
        if (gRes.ok) {
          const gData = await gRes.json();
          if (gData.email) {
            if (gData.email_verified === 'false' || gData.email_verified === false) {
              return res.status(401).json({ message: 'Google account email is not verified.' });
            }
            verifiedEmail = gData.email.trim().toLowerCase();
            verifiedName = gData.name || verifiedName;
            verifiedPhoto = gData.picture || verifiedPhoto;
            verifiedUid = gData.sub || verifiedUid;
          }
        }
      } catch (gErr) {
        console.warn('Google tokeninfo verification failed:', gErr.message);
      }
    }

    if (!verifiedEmail) {
      return res.status(401).json({ message: 'Google authentication verification failed. Token is invalid or expired.' });
    }

    const cleanEmail = verifiedEmail;
    const usersRef = db.collection('users').where('email', '==', cleanEmail);
    const snapshot = await usersRef.get();

    let uid;
    let finalProfile;
    const computedPhoto = verifiedPhoto || `https://unavatar.io/${encodeURIComponent(cleanEmail)}?fallback=https%3A%2F%2Fapi.dicebear.com%2F7.x%2Finitials%2Fsvg%3Fseed%3D${encodeURIComponent(cleanEmail)}`;

    if (snapshot.empty) {
      // Create new user account via Google with unique username
      const generatedUsername = await generateUniqueUsername(cleanEmail);
      const now = new Date();
      const joinedAt = formatExactMonthYear(now);
      const createdAt = now.toISOString();

      try {
        const { invalidateSearchCache } = require('../services/searchService');
        invalidateSearchCache();
      } catch (_) {}

      const newUserRef = await db.collection('users').add({
        email: cleanEmail,
        username: generatedUsername,
        displayName: verifiedName || generatedUsername || cleanEmail.split('@')[0],
        photoURL: computedPhoto,
        googleId: verifiedUid || null,
        provider: 'google',
        isBanned: false,
        membership: { plan: 'free', badge: null, validUntil: null },
        subscriptionCount: 0,
        totalVipDays: 0,
        totalAmountSpent: 0,
        lastSubscribedAt: null,
        consentStatus: 'active',
        consentAcceptedAt: createdAt,
        consentWithdrawnAt: null,
        consentHistory: [
          {
            action: 'accepted',
            type: 'user_statutory_dpdp',
            legalBasis: 'DPDP Act 2023 Section 6',
            timestamp: createdAt,
          },
        ],
        joinedAt,
        createdAt,
      });
      uid = newUserRef.id;
      finalProfile = {
        uid,
        email: cleanEmail,
        username: generatedUsername,
        displayName: verifiedName || generatedUsername || cleanEmail.split('@')[0],
        photoURL: computedPhoto,
        provider: 'google',
        isBanned: false,
        membership: { plan: 'free', badge: null, validUntil: null },
        subscriptionCount: 0,
        totalVipDays: 0,
        totalAmountSpent: 0,
        lastSubscribedAt: null,
        consentStatus: 'active',
        consentAcceptedAt: createdAt,
        consentWithdrawnAt: null,
        joinedAt,
        createdAt,
        role: 'user',
      };

      // Trigger Welcome Email for new Google sign-ups
      sendWelcomeEmail(cleanEmail, finalProfile.displayName).catch((err) =>
        console.error('Welcome email async trigger error:', err)
      );
    } else {
      const userDoc = snapshot.docs[0];
      uid = userDoc.id;
      const existingData = userDoc.data();
      if (existingData.isBanned) return res.status(403).json({ code: 'ACCOUNT_BANNED', message: 'Your account is restricted. Contact Upper Store to appeal.' });

      const activePhoto = verifiedPhoto || existingData.photoURL || computedPhoto;

      // Update avatar or display name if missing
      await userDoc.ref.update({
        displayName: verifiedName || existingData.displayName || cleanEmail.split('@')[0],
        photoURL: activePhoto,
        lastLogin: new Date().toISOString(),
      });

      let userUsername = existingData.username;
      if (!userUsername) {
        userUsername = await generateUniqueUsername(cleanEmail, userDoc.id);
        await userDoc.ref.update({ username: userUsername });
      }

      const membership = await resolveUserMembership(existingData, userDoc.ref);

      const joinedAt = existingData.joinedAt || formatExactMonthYear(existingData.createdAt || userDoc.createTime?.toDate() || new Date());
      if (!existingData.joinedAt) {
        userDoc.ref.update({ joinedAt }).catch(() => {});
      }

      finalProfile = {
        uid,
        email: cleanEmail,
        username: userUsername,
        displayName: verifiedName || existingData.displayName || userUsername || cleanEmail.split('@')[0],
        photoURL: activePhoto,
        provider: existingData.provider || 'google',
        isBanned: Boolean(existingData.isBanned),
        bannedAt: existingData.bannedAt || null,
        lastAppealedAt: existingData.lastAppealedAt || null,
        membership,
        subscriptionCount: Number(existingData.subscriptionCount) || 0,
        totalVipDays: Number(existingData.totalVipDays) || 0,
        totalAmountSpent: Number(existingData.totalAmountSpent) || 0,
        lastSubscribedAt: existingData.lastSubscribedAt || null,
        lastSubscriptionPlan: existingData.lastSubscriptionPlan || null,
        joinedAt,
        createdAt: existingData.createdAt || userDoc.createTime?.toDate()?.toISOString() || new Date().toISOString(),
        consentStatus: existingData.consentStatus || 'active',
        consentAcceptedAt: existingData.consentAcceptedAt || existingData.createdAt || null,
        consentWithdrawnAt: existingData.consentWithdrawnAt || null,
        developerConsentAcceptedAt: existingData.developerConsentAcceptedAt || null,
        developerConsentWithdrawnAt: existingData.developerConsentWithdrawnAt || null,
        developerConsentStatus: existingData.developerConsentStatus || null,
        role: 'user',
      };

      // Trigger Login Alert for existing Google sign-ins
      sendLoginAlertEmail(cleanEmail, finalProfile.displayName, 'Google OAuth 2.0').catch((err) =>
        console.error('Login alert email trigger error:', err)
      );
    }

    res.json({
      message: 'Google Sign-In successful.',
      user: finalProfile,
      token: generateToken(uid, 'user', cleanEmail),
    });
  } catch (error) {
    console.error('Google OAuth error:', error);
    res.status(500).json({ message: 'Server error during Google OAuth authentication.' });
  }
};

// @desc    Get all registered users for Admin panel
// @route   GET /api/auth/users
// @access  Private (Admin)
const getAllUsers = async (req, res) => {
  try {
    const snapshot = await db.collection('users').get();
    const users = await Promise.all(
      snapshot.docs.map(async (doc) => {
        const data = doc.data();
        const membership = await resolveUserMembership(data, doc.ref);
        return {
          uid: doc.id,
          ...data,
          isBanned: Boolean(data.isBanned),
          membership,
          subscriptionCount: Number(data.subscriptionCount) || 0,
          totalVipDays: Number(data.totalVipDays) || 0,
          totalAmountSpent: Number(data.totalAmountSpent) || 0,
          lastSubscribedAt: data.lastSubscribedAt || null,
          joinedAt: data.joinedAt || formatExactMonthYear(data.createdAt || doc.createTime?.toDate() || new Date()),
          createdAt: data.createdAt || doc.createTime?.toDate()?.toISOString(),
          consentStatus: data.consentStatus || 'active',
          consentAcceptedAt: data.consentAcceptedAt || data.createdAt || null,
          consentWithdrawnAt: data.consentWithdrawnAt || null,
          developerConsentAcceptedAt: data.developerConsentAcceptedAt || null,
          developerConsentWithdrawnAt: data.developerConsentWithdrawnAt || null,
          developerConsentStatus: data.developerConsentStatus || null,
        };
      })
    );

    users.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Failed to fetch registered users.' });
  }
};

// @desc    Ban a user account
// @route   POST /api/auth/users/:userId/ban
// @access  Private (Admin)
const updateBanStatus = async (req, res, banned) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (banned && (!reason || reason.length > 1000)) {
    return res.status(400).json({ message: 'Enter a ban reason of up to 1,000 characters.' });
  }

  const action = banned ? 'banned' : 'unbanned';
  try {
    const docRef = db.collection('users').doc(req.params.userId);
    const occurredAt = new Date().toISOString();
    const user = await db.runTransaction(async transaction => {
      const doc = await transaction.get(docRef);
      if (!doc.exists) return null;
      const before = doc.data();
      if (Boolean(before.isBanned) !== banned) {
        transaction.update(docRef, banned
          ? { isBanned: true, bannedAt: occurredAt, banReason: reason }
          : { isBanned: false, unbannedAt: occurredAt, banReason: null });
      }
      return before;
    });

    if (!user) return res.status(404).json({ message: 'User account not found.' });
    // Notify once, outside the transaction, only after a committed status change.
    if (Boolean(user.isBanned) !== banned) {
      notifyAccountAction(user, action, occurredAt, banned ? reason : undefined);
    }
    res.json({ message: `User account has been ${action} successfully.` });
  } catch (error) {
    console.error('Error updating user ban status:', error);
    res.status(500).json({ message: 'Failed to update user ban status.' });
  }
};

const banUser = (req, res) => updateBanStatus(req, res, true);
const unbanUser = (req, res) => updateBanStatus(req, res, false);

/**
 * Cascade deletion of all follow relationships and notifications for a user being removed
 * Cleans up:
 * 1. Follow records where user was the follower
 * 2. Follow records where user was the creator/developer being followed
 * 3. Syncs real follower counts for any creators who were followed by this user
 * 4. Notifications generated by or targeted to the user
 */
const purgeUserFollowsAndNotifications = async ({ targetUid, targetUsername, cleanEmail }) => {
  try {
    const cleanUname = (targetUsername || '').trim().toLowerCase();
    const cleanMail = (cleanEmail || '').trim().toLowerCase();
    const affectedDevelopers = new Set();
    const followerDocRefs = new Map();

    // 1. Find all follows where this user was the FOLLOWER
    if (targetUid) {
      const snap1 = await db.collection('developer_follows').where('followerId', '==', targetUid).get();
      snap1.docs.forEach((d) => {
        followerDocRefs.set(d.id, d.ref);
        const u = d.data().developerUsername;
        if (u) affectedDevelopers.add(u.toLowerCase().trim());
      });
    }
    if (cleanUname) {
      const snap2 = await db.collection('developer_follows').where('followerUsername', '==', cleanUname).get();
      snap2.docs.forEach((d) => {
        followerDocRefs.set(d.id, d.ref);
        const u = d.data().developerUsername;
        if (u) affectedDevelopers.add(u.toLowerCase().trim());
      });
    }
    if (cleanMail) {
      const snap3 = await db.collection('developer_follows').where('followerEmail', '==', cleanMail).get();
      snap3.docs.forEach((d) => {
        followerDocRefs.set(d.id, d.ref);
        const u = d.data().developerUsername;
        if (u) affectedDevelopers.add(u.toLowerCase().trim());
      });
    }

    // Delete follow documents where user was follower
    for (const ref of followerDocRefs.values()) {
      await ref.delete().catch(() => {});
    }

    // 2. Find all follows where this user was the DEVELOPER being followed
    const devFollowDocRefs = new Map();
    if (targetUid) {
      const snap4 = await db.collection('developer_follows').where('developerUserId', '==', targetUid).get();
      snap4.docs.forEach((d) => devFollowDocRefs.set(d.id, d.ref));
    }
    if (cleanUname) {
      const snap5 = await db.collection('developer_follows').where('developerUsername', '==', cleanUname).get();
      snap5.docs.forEach((d) => devFollowDocRefs.set(d.id, d.ref));
    }

    // Delete follow documents where user was developer
    for (const ref of devFollowDocRefs.values()) {
      await ref.delete().catch(() => {});
    }

    // 3. Recalculate followersCount for all affected developers who lost this follower
    for (const devUname of affectedDevelopers) {
      if (cleanUname && devUname === cleanUname) continue;
      try {
        const countSnap = await db.collection('developer_follows').where('developerUsername', '==', devUname).count().get();
        const realCount = countSnap.data().count || 0;

        const devSnap = await db.collection('developers').where('username', '==', devUname).get();
        for (const doc of devSnap.docs) {
          await doc.ref.update({ followersCount: realCount }).catch(() => {});
        }
        const uSnap = await db.collection('users').where('username', '==', devUname).get();
        for (const doc of uSnap.docs) {
          await doc.ref.update({ followersCount: realCount }).catch(() => {});
        }
      } catch (_) {}
    }

    // 4. Purge notifications related to this user
    const notifRefs = new Map();
    if (cleanUname) {
      const snap6 = await db.collection('notifications').where('authorUsername', '==', cleanUname).get();
      snap6.docs.forEach((d) => notifRefs.set(d.id, d.ref));
      const snap7 = await db.collection('notifications').where('targetUsername', '==', cleanUname).get();
      snap7.docs.forEach((d) => notifRefs.set(d.id, d.ref));
    }
    if (targetUid) {
      const snap8 = await db.collection('notifications').where('targetUserId', '==', targetUid).get();
      snap8.docs.forEach((d) => notifRefs.set(d.id, d.ref));
    }
    if (cleanMail) {
      const snap9 = await db.collection('notifications').where('targetEmail', '==', cleanMail).get();
      snap9.docs.forEach((d) => notifRefs.set(d.id, d.ref));
    }

    for (const ref of notifRefs.values()) {
      await ref.delete().catch(() => {});
    }
  } catch (err) {
    console.warn('[purgeUserFollowsAndNotifications] Warning during follow/notification cascade cleanup:', err.message);
  }
};

// @desc    Admin: Completely remove user from database (purge account, developer profile, downloads, reviews, licenses, and auth identity)
// @route   DELETE /api/auth/users/:userId
// @access  Private (Admin)
const deleteUserByAdmin = async (req, res) => {
  const { userId } = req.params;
  try {
    let userDoc = await db.collection('users').doc(userId).get();
    let userData = userDoc.exists ? userDoc.data() : null;
    let targetUid = userDoc.exists ? userDoc.id : userId;
    let cleanEmail = (userData?.email || '').trim().toLowerCase();

    // Fallback: If not found by doc id, search by email or uid field
    if (!userDoc.exists) {
      const byEmailSnap = await db.collection('users').where('email', '==', userId.toLowerCase().trim()).limit(1).get();
      if (!byEmailSnap.empty) {
        userDoc = byEmailSnap.docs[0];
        userData = userDoc.data();
        targetUid = userDoc.id;
        cleanEmail = (userData?.email || '').trim().toLowerCase();
      }
    }

    if (!userDoc.exists && !userData) {
      return res.status(404).json({ message: 'User account not found in database.' });
    }

    let targetUsername = (userData?.username || '').trim().toLowerCase();
    if (!targetUsername && targetUid) {
      try {
        const devSnap = await db.collection('developers').where('userId', '==', targetUid).limit(1).get();
        if (!devSnap.empty && devSnap.docs[0].data().username) {
          targetUsername = devSnap.docs[0].data().username.trim().toLowerCase();
        }
      } catch (_) {}
    }
    if (!targetUsername && cleanEmail) {
      targetUsername = cleanEmail.split('@')[0].trim().toLowerCase();
    }

    const nowIso = new Date().toISOString();

    // 1. Delete user from Firestore 'users' collection
    if (userDoc.exists) {
      await userDoc.ref.delete({ lastUpdateTime: userDoc.updateTime });
      notifyAccountAction(userData, 'removed', nowIso);
    }

    // 2. Delete developer profile if registered
    try {
      const devSnap = targetUid ? await db.collection('developers').where('userId', '==', targetUid).get() : { docs: [] };
      for (const d of devSnap.docs) {
        await d.ref.delete();
      }
      if (cleanEmail) {
        const devByEmail = await db.collection('developers').where('email', '==', cleanEmail).get();
        for (const d of devByEmail.docs) {
          await d.ref.delete();
        }
      }
    } catch (dErr) {
      console.warn('[deleteUserByAdmin] Error deleting developer profile:', dErr.message);
    }

    // 3. Purge user download history records
    try {
      const dlSnap = targetUid ? await db.collection('user_downloads').where('userId', '==', targetUid).get() : { docs: [] };
      for (const d of dlSnap.docs) {
        await d.ref.delete();
      }
      if (cleanEmail) {
        const dlByEmail = await db.collection('user_downloads').where('userEmail', '==', cleanEmail).get();
        for (const d of dlByEmail.docs) {
          await d.ref.delete();
        }
      }
    } catch (dlErr) {
      console.warn('[deleteUserByAdmin] Error purging download records:', dlErr.message);
    }

    // 4. Delete user reviews from 'reviews' collection
    try {
      if (cleanEmail) {
        const revSnap = await db.collection('reviews').where('userEmail', '==', cleanEmail).get();
        for (const r of revSnap.docs) {
          await r.ref.delete();
        }
      }
      if (targetUid) {
        const revByUid = await db.collection('reviews').where('userId', '==', targetUid).get();
        for (const r of revByUid.docs) {
          await r.ref.delete();
        }
      }
    } catch (revErr) {
      console.warn('[deleteUserByAdmin] Error purging user reviews:', revErr.message);
    }

    // 5. Delete licenses from 'licenses' collection
    try {
      if (cleanEmail) {
        const licSnap = await db.collection('licenses').where('userEmail', '==', cleanEmail).get();
        for (const lDoc of licSnap.docs) {
          await lDoc.ref.delete();
        }
      }
    } catch (licErr) {
      console.warn('[deleteUserByAdmin] Error purging licenses:', licErr.message);
    }

    // 6. Delete user ban appeals if any
    try {
      if (cleanEmail) {
        const appSnap = await db.collection('appeals').where('email', '==', cleanEmail).get();
        for (const a of appSnap.docs) {
          await a.ref.delete();
        }
      }
    } catch (appErr) {
      console.warn('[deleteUserByAdmin] Error deleting appeals:', appErr.message);
    }

    // 7. Delete UPI payment requests from this user if any
    try {
      if (cleanEmail) {
        const upiSnap = await db.collection('upi_payments').where('userEmail', '==', cleanEmail).get();
        for (const u of upiSnap.docs) {
          await u.ref.delete();
        }
      }
    } catch (upiErr) {
      console.warn('[deleteUserByAdmin] Error deleting upi payments:', upiErr.message);
    }

    // 8. Reset any products published by this user to free tier without developer attribution
    try {
      const prodSnap = targetUid ? await db.collection('products').where('developerId', '==', targetUid).get() : { docs: [] };
      for (const p of prodSnap.docs) {
        await p.ref.update({
          developerTier: 'free',
          isDeveloperProduct: false,
          isStoreOfficial: false,
          updatedAt: nowIso,
        });
      }
      if (cleanEmail) {
        const prodByEmail = await db.collection('products').where('developerEmail', '==', cleanEmail).get();
        for (const p of prodByEmail.docs) {
          await p.ref.update({
            developerTier: 'free',
            isDeveloperProduct: false,
            isStoreOfficial: false,
            updatedAt: nowIso,
          });
        }
      }
      const cacheService = require('../services/cacheService');
      cacheService.invalidate('products_list');
    } catch (prodErr) {
      console.warn('[deleteUserByAdmin] Error resetting products:', prodErr.message);
    }

    // 9. Cascade purge follow relationships and notifications (both as follower and as followed creator)
    await purgeUserFollowsAndNotifications({ targetUid, targetUsername, cleanEmail });

    // 10. Delete user from Firebase Auth identity store if initialized
    try {
      const { authAdmin } = require('../config/firebase');
      const auth = typeof authAdmin === 'function' ? authAdmin() : authAdmin;
      if (auth && targetUid) {
        await auth.deleteUser(targetUid).catch((e) => console.warn('[deleteUserByAdmin] Firebase Auth deleteUser notice:', e.message));
      }
    } catch (authErr) {
      console.warn('[deleteUserByAdmin] Firebase Auth cleanup notice:', authErr.message);
    }

    // 11. Invalidate search cache
    try {
      const { invalidateSearchCache } = require('../services/searchService');
      invalidateSearchCache();
    } catch (searchErr) {
      // ignore
    }

    res.json({
      success: true,
      message: `User account (${cleanEmail || targetUid}) and all associated records have been completely removed from the database.`,
    });
  } catch (error) {
    console.error('Admin delete user error:', error);
    res.status(500).json({ message: 'Failed to completely remove user from database.' });
  }
};

// @desc    Get real-time user status (check if banned & membership)
// @route   GET /api/auth/user/status/:email
// @access  Public
const getUserStatus = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { email } = req.params;
  try {
    const cleanEmail = email.trim().toLowerCase();

    // Security authorization guard: user must be authenticated as target user or admin
    if (!req.user || (req.user.role !== 'admin' && req.user.email?.toLowerCase() !== cleanEmail)) {
      return res.status(403).json({ message: 'Forbidden: Access denied to user profile status.' });
    }

    const users = db.collection('users');
    const userDoc = req.user.role === 'admin'
      ? (await users.where('email', '==', cleanEmail).get()).docs[0]
      : await users.doc(req.user.uid).get();

    if (!userDoc?.exists && req.user.role !== 'admin') {
      return res.status(401).json({ message: 'Account unavailable.' });
    }

    if (!userDoc?.exists) {
      return res.json({
        isBanned: false,
        membership: { plan: 'free', badge: null, validUntil: null },
        subscriptionCount: 0,
        totalVipDays: 0,
        totalAmountSpent: 0,
        lastSubscribedAt: null,
      });
    }

    const userData = userDoc.data();
    const membership = await resolveUserMembership(userData, userDoc.ref);

    let isRestricted = Boolean(userData.isRestricted || userData.isSuspended);
    if (userData.isDeveloper && !userData.isBanned && !isRestricted) {
      const profiles = await db.collection('developers').where('userId', '==', userDoc.id).limit(1).get();
      isRestricted = Boolean(profiles.docs[0]?.data().isSuspended);
    }

    res.json({
      uid: userDoc.id,
      email: userData.email,
      isRestricted,
      username: userData.username || userData.email.split('@')[0],
      usernameChangeHistory: userData.usernameChangeHistory || [],
      isBanned: Boolean(userData.isBanned),
      bannedAt: userData.bannedAt || null,
      lastAppealedAt: userData.lastAppealedAt || null,
      membership,
      subscriptionCount: Number(userData.subscriptionCount) || 0,
      totalVipDays: Number(userData.totalVipDays) || 0,
      totalAmountSpent: Number(userData.totalAmountSpent) || 0,
      lastSubscribedAt: userData.lastSubscribedAt || null,
      lastSubscriptionPlan: userData.lastSubscriptionPlan || null,
      joinedAt: userData.joinedAt || formatExactMonthYear(userData.createdAt || userDoc.createTime?.toDate() || new Date()),
      createdAt: userData.createdAt || userDoc.createTime?.toDate()?.toISOString() || new Date().toISOString(),
      consentStatus: userData.consentStatus || 'active',
      consentAcceptedAt: userData.consentAcceptedAt || userData.createdAt || null,
      consentWithdrawnAt: userData.consentWithdrawnAt || null,
      developerConsentAcceptedAt: userData.developerConsentAcceptedAt || null,
      developerConsentWithdrawnAt: userData.developerConsentWithdrawnAt || null,
      developerConsentStatus: userData.developerConsentStatus || null,
      subscriptionData: {
        subscriptionCount: Number(userData.subscriptionCount) || 0,
        totalVipDays: Number(userData.totalVipDays) || 0,
        totalAmountSpent: Number(userData.totalAmountSpent) || 0,
        lastSubscribedAt: userData.lastSubscribedAt || null,
        lastSubscriptionPlan: userData.lastSubscriptionPlan || null,
      },
    });
  } catch (error) {
    console.error('Error fetching user status:', error);
    res.status(500).json({ message: 'Failed to fetch user status.' });
  }
};

// @desc    Update authenticated user's username (VIP members allowed max 2 changes per year)
// @route   PUT /api/auth/user/username
// @access  Private (Authenticated User)
const updateUsername = async (req, res) => {
  const { username } = req.body;
  const userId = req.user.uid;
  const cleanEmail = (req.user.email || '').trim().toLowerCase();

  const uv = validateUsernameFormat(username);
  if (!uv.valid) {
    return res.status(400).json({ message: uv.message });
  }
  const cleanUsername = uv.clean;

  try {
    let userDocRef = db.collection('users').doc(userId);
    let userDoc = await userDocRef.get();
    if (!userDoc.exists && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
        userDoc = snap.docs[0];
      }
    }

    if (!userDoc || !userDoc.exists) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const userData = userDoc.data();

    // 1. If username is already the requested username, return immediately
    if (userData.username === cleanUsername) {
      return res.json({
        message: 'Your username is already set to @' + cleanUsername + '.',
        username: cleanUsername,
      });
    }

    // 2. VIP Membership Validation: Non-premium accounts cannot change their username handle under any circumstance
    const membership = await resolveUserMembership(userData, userDocRef);
    const isVip = Boolean(userData.role === 'admin' || (membership && (membership.plan === 'pro' || membership.plan === 'elite')));
    if (!isVip) {
      return res.status(403).json({
        message: 'Username changes are strictly restricted to active VIP Club members (Pro and Elite). Non-premium accounts cannot change their username handle.',
        isPremiumRequired: true,
      });
    }

    // 3. Rate Limit Check: VIP allowed to change username twice per rolling year (365 days)

    // 3. Rate Limit Check: VIP allowed to change username twice per rolling year (365 days)
    const MAX_CHANGES_PER_YEAR = 2;
    const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
    const now = new Date();
    const oneYearAgo = new Date(now.getTime() - ONE_YEAR_MS);

    const changeHistory = Array.isArray(userData.usernameChangeHistory) ? userData.usernameChangeHistory : [];
    const recentChanges = changeHistory.filter(item => item && item.changedAt && new Date(item.changedAt) > oneYearAgo);

    if (recentChanges.length >= MAX_CHANGES_PER_YEAR) {
      const sortedRecent = [...recentChanges].sort((a, b) => new Date(a.changedAt) - new Date(b.changedAt));
      const oldestChangeTime = new Date(sortedRecent[0].changedAt).getTime();
      const nextEligibleDate = new Date(oldestChangeTime + ONE_YEAR_MS);
      const dateFormatted = nextEligibleDate.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });

      return res.status(403).json({
        message: `VIP members can change their username up to 2 times per year. You have used your 2 annual changes. Next change available on ${dateFormatted}.`,
        changesUsed: recentChanges.length,
        maxChangesPerYear: MAX_CHANGES_PER_YEAR,
        nextEligibleDate: nextEligibleDate.toISOString()
      });
    }

    // 4. Check if taken by another user
    const checkSnap = await db.collection('users').where('username', '==', cleanUsername).limit(1).get();
    if (!checkSnap.empty && checkSnap.docs[0].id !== userDoc.id) {
      return res.status(400).json({ message: 'Username @' + cleanUsername + ' is already taken. Please choose another.' });
    }

    // 5. Append new change record to history
    const newRecord = {
      changedAt: now.toISOString(),
      oldUsername: userData.username || '',
      newUsername: cleanUsername,
    };
    const updatedHistory = [...changeHistory, newRecord];

    await userDocRef.update({
      username: cleanUsername,
      usernameChangeHistory: updatedHistory,
      updatedAt: now.toISOString(),
    });

    // If developer profile exists, update developer username as well
    const devSnap = await db.collection('developers').where('userId', '==', userDoc.id).limit(1).get();
    if (!devSnap.empty) {
      await devSnap.docs[0].ref.update({
        username: cleanUsername,
        updatedAt: now.toISOString(),
      });
    }

    // Sync username changes to developer_follows records (both as follower and as target developer)
    try {
      const oldUname = (userData.username || '').toLowerCase().trim();
      const newUname = cleanUsername.toLowerCase().trim();
      if (oldUname && oldUname !== newUname) {
        const asFollowerSnap = await db.collection('developer_follows').where('followerId', '==', userDoc.id).get();
        for (const fDoc of asFollowerSnap.docs) {
          await fDoc.ref.update({ followerUsername: newUname }).catch(() => {});
        }
        const asDevSnap = await db.collection('developer_follows').where('developerUserId', '==', userDoc.id).get();
        for (const fDoc of asDevSnap.docs) {
          await fDoc.ref.update({ developerUsername: newUname }).catch(() => {});
        }
        const asDevOldSnap = await db.collection('developer_follows').where('developerUsername', '==', oldUname).get();
        for (const fDoc of asDevOldSnap.docs) {
          await fDoc.ref.update({ developerUsername: newUname, developerUserId: userDoc.id }).catch(() => {});
        }
      }
    } catch (fSyncErr) {
      console.warn('Error syncing username changes to developer_follows:', fSyncErr.message);
    }

    const remainingChanges = Math.max(0, MAX_CHANGES_PER_YEAR - (recentChanges.length + 1));

    res.json({
      message: `Username successfully updated to @${cleanUsername}.`,
      username: cleanUsername,
      changesUsed: recentChanges.length + 1,
      changesRemaining: remainingChanges,
      maxChangesPerYear: MAX_CHANGES_PER_YEAR,
    });
  } catch (error) {
    console.error('Error updating username:', error);
    res.status(500).json({ message: 'Failed to update username.' });
  }
};

// @desc    Get user's username status and annual change allowance
// @route   GET /api/auth/user/username/status
// @access  Private (Authenticated User)
const getUsernameStatus = async (req, res) => {
  const userId = req.user.uid;
  const cleanEmail = (req.user.email || '').trim().toLowerCase();

  try {
    let userDocRef = db.collection('users').doc(userId);
    let userDoc = await userDocRef.get();
    if (!userDoc.exists && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
        userDoc = snap.docs[0];
      }
    }

    if (!userDoc || !userDoc.exists) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const userData = userDoc.data();
    const membership = await resolveUserMembership(userData, userDocRef);
    const isVip = Boolean(userData.role === 'admin' || (membership && (membership.plan === 'pro' || membership.plan === 'elite')));

    const MAX_CHANGES_PER_YEAR = 2;
    const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
    const now = new Date();
    const oneYearAgo = new Date(now.getTime() - ONE_YEAR_MS);

    const changeHistory = Array.isArray(userData.usernameChangeHistory) ? userData.usernameChangeHistory : [];
    const recentChanges = changeHistory.filter(item => item && item.changedAt && new Date(item.changedAt) > oneYearAgo);

    let nextEligibleDate = null;
    if (recentChanges.length >= MAX_CHANGES_PER_YEAR) {
      const sortedRecent = [...recentChanges].sort((a, b) => new Date(a.changedAt) - new Date(b.changedAt));
      const oldestChangeTime = new Date(sortedRecent[0].changedAt).getTime();
      nextEligibleDate = new Date(oldestChangeTime + ONE_YEAR_MS).toISOString();
    }

    const changesRemaining = isVip ? Math.max(0, MAX_CHANGES_PER_YEAR - recentChanges.length) : 0;

    res.json({
      username: userData.username || cleanEmail.split('@')[0],
      isVip,
      vipPlan: membership ? membership.plan : 'free',
      changesUsed: recentChanges.length,
      changesRemaining,
      maxChangesPerYear: MAX_CHANGES_PER_YEAR,
      canChange: isVip && changesRemaining > 0,
      nextEligibleDate,
      restrictionMessage: !isVip ? 'Username changes are strictly restricted to active VIP Club members (Pro and Elite).' : null,
    });
  } catch (error) {
    console.error('Error fetching username status:', error);
    res.status(500).json({ message: 'Failed to fetch username status.' });
  }
};

// @desc    Check if username is available
// @route   GET /api/auth/username/check/:username
// @access  Public
const checkUsernameAvailability = async (req, res) => {
  const { username } = req.params;
  const uv = validateUsernameFormat(username);
  if (!uv.valid) {
    return res.json({ available: false, message: uv.message });
  }
  try {
    const checkSnap = await db.collection('users').where('username', '==', uv.clean).limit(1).get();
    if (!checkSnap.empty) {
      return res.json({ available: false, message: 'Username @' + uv.clean + ' is already taken.' });
    }
    return res.json({ available: true, message: 'Username @' + uv.clean + ' is available!' });
  } catch (error) {
    console.error('Check username error:', error);
    res.status(500).json({ message: 'Failed to check username availability.' });
  }
};

// @desc    Update unified user profile (Display Name, Username, Bio)
// @route   PUT /api/auth/user/profile
// @access  Private (Authenticated User)
const updateFullProfile = async (req, res) => {
  const { displayName, username, bio, coverImage, banner, location } = req.body;
  const userId = req.user.uid;
  const cleanEmail = (req.user.email || '').trim().toLowerCase();

  try {
    let userDocRef = db.collection('users').doc(userId);
    let userDoc = await userDocRef.get();
    if (!userDoc.exists && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
        userDoc = snap.docs[0];
      }
    }

    if (!userDoc || !userDoc.exists) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const userData = userDoc.data();
    const now = new Date().toISOString();
    const userUpdates = { updatedAt: now };

    // 1. Validate & Update Display Name
    if (displayName !== undefined) {
      const cleanDisplayName = String(displayName).trim();
      if (!cleanDisplayName) {
        return res.status(400).json({ message: 'Display name cannot be empty.' });
      }
      if (cleanDisplayName.length > 50) {
        return res.status(400).json({ message: 'Display name cannot exceed 50 characters.' });
      }
      userUpdates.displayName = cleanDisplayName;
    }

    // 2. Validate & Update Bio
    if (bio !== undefined) {
      const cleanBio = String(bio).trim();
      if (cleanBio.length > 500) {
        return res.status(400).json({ message: 'Bio cannot exceed 500 characters.' });
      }
      userUpdates.bio = cleanBio || 'None';
    }

    // 3. Validate & Update Username (if provided and different)
    let newUsername = userData.username;
    if (username !== undefined) {
      const rawUser = String(username).replace(/^@/, '').trim().toLowerCase();
      if (rawUser && rawUser !== (userData.username || '').toLowerCase()) {
        // Enforce VIP Membership check: Non-premium accounts cannot change username even once
        const membership = await resolveUserMembership(userData, userDocRef);
        const isVip = Boolean(userData.role === 'admin' || (membership && (membership.plan === 'pro' || membership.plan === 'elite')));
        if (!isVip) {
          return res.status(403).json({
            message: 'Username changes are strictly restricted to active VIP Club members (Pro and Elite). Non-premium accounts cannot change their username handle.',
            isPremiumRequired: true,
          });
        }

        const uv = validateUsernameFormat(rawUser);
        if (!uv.valid) {
          return res.status(400).json({ message: uv.message });
        }
        const cleanUsername = uv.clean;

        // Rate limit: max 2 changes per rolling year
        const MAX_CHANGES_PER_YEAR = 2;
        const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
        const oneYearAgo = new Date(Date.now() - ONE_YEAR_MS);
        const changeHistory = Array.isArray(userData.usernameChangeHistory) ? userData.usernameChangeHistory : [];
        const recentChanges = changeHistory.filter(item => item && item.changedAt && new Date(item.changedAt) > oneYearAgo);

        if (recentChanges.length >= MAX_CHANGES_PER_YEAR) {
          return res.status(403).json({
            message: `Usernames can only be changed up to ${MAX_CHANGES_PER_YEAR} times per rolling year.`,
          });
        }

        // Uniqueness check
        const checkSnap = await db.collection('users').where('username', '==', cleanUsername).limit(1).get();
        if (!checkSnap.empty && checkSnap.docs[0].id !== userDoc.id) {
          return res.status(400).json({ message: `Username @${cleanUsername} is already taken. Please choose another.` });
        }

        const newRecord = {
          changedAt: now,
          oldUsername: userData.username || '',
          newUsername: cleanUsername,
        };
        userUpdates.username = cleanUsername;
        userUpdates.usernameChangeHistory = [...changeHistory, newRecord];
        newUsername = cleanUsername;
      }
    }

    // 4. Validate & Update Location (Allowed ONCE throughout account, default 'None')
    if (location !== undefined) {
      const rawLoc = String(location).trim();
      const existingLoc = (userData.location || '').trim();
      const hasSetExisting = existingLoc && existingLoc.toLowerCase() !== 'none';

      if (hasSetExisting) {
        // If already set, prohibit changing to a different location
        if (rawLoc && rawLoc.toLowerCase() !== existingLoc.toLowerCase()) {
          return res.status(403).json({
            message: 'Location has already been set and can only be updated once throughout your account.',
          });
        }
      } else if (rawLoc && rawLoc.toLowerCase() !== 'none') {
        userUpdates.location = rawLoc.slice(0, 80);
        userUpdates.locationLocked = true;
        userUpdates.locationSetAt = now;
      }
    }

    // 5. Validate & Update Cover / Background Image (Supports Google Drive Links & Direct URLs)
    if (Number.isFinite(req.body.bannerBlur)) {
      userUpdates.bannerBlur = Math.max(0, Math.min(20, Math.round(req.body.bannerBlur)));
    }
    const rawCover = coverImage !== undefined ? coverImage : banner;
    if (rawCover !== undefined) {
      const trimmed = String(rawCover || '').trim();
      if (!trimmed) {
        userUpdates.coverImage = '';
        userUpdates.banner = '';
      } else {
        try {
          const parsed = new URL(trimmed);
          if (!['http:', 'https:'].includes(parsed.protocol)) {
            return res.status(400).json({ message: 'Background image must be a valid HTTP or HTTPS URL.' });
          }
        } catch {
          return res.status(400).json({ message: 'Please provide a valid URL for the background image.' });
        }

        // Convert Google Drive view/share link to direct embed CDN link
        let optimizedUrl = trimmed;
        const driveMatch = trimmed.match(/(?:file\/d\/|id=|open\?id=)([a-zA-Z0-9_-]+)/);
        if (trimmed.includes('drive.google.com') && driveMatch && driveMatch[1]) {
          optimizedUrl = `https://lh3.googleusercontent.com/d/${driveMatch[1]}`;
        }
        userUpdates.coverImage = optimizedUrl;
        userUpdates.banner = optimizedUrl;
      }
    }

    // Apply updates to user document
    await userDocRef.update(userUpdates);

    // Sync to developers collection if this user has developer doc
    let devSnap = await db.collection('developers').where('userId', '==', userDoc.id).limit(1).get();
    if (devSnap.empty && cleanEmail) {
      devSnap = await db.collection('developers').where('email', '==', cleanEmail).limit(1).get();
    }
    if (!devSnap.empty) {
      const devUpdates = { updatedAt: now };
      if (userUpdates.displayName) devUpdates.displayName = userUpdates.displayName;
      if (userUpdates.bio !== undefined) devUpdates.bio = userUpdates.bio;
      if (userUpdates.username) devUpdates.username = userUpdates.username;
      if (userUpdates.location !== undefined) {
        devUpdates.location = userUpdates.location;
        devUpdates.locationLocked = true;
      }
      if (userUpdates.bannerBlur !== undefined) devUpdates.bannerBlur = userUpdates.bannerBlur;
      if (userUpdates.coverImage !== undefined) {
        devUpdates.coverImage = userUpdates.coverImage;
        devUpdates.banner = userUpdates.coverImage;
      }
      await devSnap.docs[0].ref.update(devUpdates);
    }

    // If username or displayName changed, sync to this developer's products
    if (userUpdates.username || userUpdates.displayName) {
      try {
        const prodSnap = await db.collection('products')
          .where('developerId', '==', userDoc.id)
          .get();
        const batch = db.batch();
        prodSnap.docs.forEach((pDoc) => {
          const pUpdate = {};
          if (userUpdates.username) pUpdate.developerUsername = userUpdates.username;
          if (userUpdates.displayName) pUpdate.developerName = userUpdates.displayName;
          batch.update(pDoc.ref, pUpdate);
        });
        if (prodSnap.size > 0) {
          await batch.commit();
        }
      } catch (pSyncErr) {
        console.warn('Sync products author error:', pSyncErr.message);
      }
    }

    // If username or displayName changed, update this author's past broadcast notifications
    if (userUpdates.username || userUpdates.displayName) {
      try {
        const notifSnap = await db.collection('notifications')
          .where('authorId', '==', userDoc.id)
          .get();
        let notifDocs = [...notifSnap.docs];

        if (cleanEmail) {
          const emailSnap = await db.collection('notifications')
            .where('authorEmail', '==', cleanEmail)
            .get();
          emailSnap.docs.forEach((doc) => {
            if (!notifDocs.some((d) => d.id === doc.id)) {
              notifDocs.push(doc);
            }
          });
        }

        if (notifDocs.length > 0) {
          const notifBatch = db.batch();
          notifDocs.forEach((nDoc) => {
            const nUpdate = {};
            if (userUpdates.displayName) nUpdate.authorName = userUpdates.displayName;
            if (userUpdates.username) nUpdate.authorUsername = userUpdates.username;
            notifBatch.update(nDoc.ref, nUpdate);
          });
          await notifBatch.commit();
        }
      } catch (nSyncErr) {
        console.warn('Sync notifications author error:', nSyncErr.message);
      }
    }

    // If username changed, sync to developer_follows records
    if (userUpdates.username && oldUsername && oldUsername.toLowerCase() !== newUsername.toLowerCase()) {
      try {
        const oldUname = oldUsername.toLowerCase().trim();
        const newUname = newUsername.toLowerCase().trim();
        const asFollowerSnap = await db.collection('developer_follows').where('followerId', '==', userDoc.id).get();
        for (const fDoc of asFollowerSnap.docs) {
          await fDoc.ref.update({ followerUsername: newUname }).catch(() => {});
        }
        const asDevSnap = await db.collection('developer_follows').where('developerUserId', '==', userDoc.id).get();
        for (const fDoc of asDevSnap.docs) {
          await fDoc.ref.update({ developerUsername: newUname }).catch(() => {});
        }
        const asDevOldSnap = await db.collection('developer_follows').where('developerUsername', '==', oldUname).get();
        for (const fDoc of asDevOldSnap.docs) {
          await fDoc.ref.update({ developerUsername: newUname, developerUserId: userDoc.id }).catch(() => {});
        }
      } catch (fSyncErr) {
        console.warn('Sync developer_follows author error:', fSyncErr.message);
      }
    }

    res.json({
      message: 'Profile updated successfully.',
      user: {
        id: userDoc.id,
        uid: userDoc.id,
        email: userData.email,
        displayName: userUpdates.displayName || userData.displayName,
        username: newUsername,
        bio: userUpdates.bio !== undefined ? userUpdates.bio : userData.bio || '',
        location: userUpdates.location !== undefined ? userUpdates.location : userData.location || 'None',
        locationLocked: Boolean(userUpdates.locationLocked || (userData.location && userData.location.trim().toLowerCase() !== 'none')),
        bannerBlur: userUpdates.bannerBlur ?? userData.bannerBlur ?? 5,
        coverImage: userUpdates.coverImage !== undefined ? userUpdates.coverImage : userData.coverImage || userData.banner || '',
        banner: userUpdates.coverImage !== undefined ? userUpdates.coverImage : userData.coverImage || userData.banner || '',
        photoURL: userData.photoURL,
        role: userData.role,
        membership: userData.membership,
      },
    });
  } catch (error) {
    console.error('Update full profile error:', error);
    res.status(500).json({ message: 'Failed to update profile.' });
  }
};

// @desc    Upload profile background/cover image to ImageKit CDN
// @route   POST /api/auth/user/cover-image
// @access  Private
const uploadCoverImage = async (req, res) => {
  try {
    const authUser = req.user;
    if (!authUser) {
      return res.status(401).json({ message: 'Unauthorized. Please sign in to upload cover image.' });
    }

    if (!req.file) {
      return res.status(400).json({ message: 'No image file provided. Please select an image from your computer.' });
    }

    // Double check MIME type
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedMimes.includes(req.file.mimetype.toLowerCase())) {
      if (req.file.path && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      return res.status(400).json({ message: 'Invalid file format. Only JPG, PNG, WEBP, and GIF images are allowed.' });
    }

    // Upload to ImageKit folder: 'banners'
    const cdnUrl = await uploadFileToCloudOrLocal(req.file, 'banners', req);

    if (!cdnUrl) {
      return res.status(500).json({ message: 'Failed to upload background image to ImageKit.' });
    }

    const now = new Date().toISOString();
    const cleanEmail = (authUser.email || '').trim().toLowerCase();

    // 1. Locate user document
    let userDocRef = null;
    if (authUser.uid) {
      const snap = await db.collection('users').doc(authUser.uid).get();
      if (snap.exists) userDocRef = snap.ref;
    }
    if (!userDocRef && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
      }
    }

    if (!userDocRef) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    // Update user document
    await userDocRef.update({
      coverImage: cdnUrl,
      banner: cdnUrl,
      updatedAt: now,
    });

    // 2. Sync to developers collection if this user has developer doc
    let devSnap = await db.collection('developers').where('userId', '==', userDocRef.id).limit(1).get();
    if (devSnap.empty && cleanEmail) {
      devSnap = await db.collection('developers').where('email', '==', cleanEmail).limit(1).get();
    }
    if (!devSnap.empty) {
      await devSnap.docs[0].ref.update({
        coverImage: cdnUrl,
        banner: cdnUrl,
        updatedAt: now,
      });
    }

    return res.json({
      message: 'Background image uploaded successfully to ImageKit CDN.',
      coverImage: cdnUrl,
      banner: cdnUrl,
    });
  } catch (error) {
    console.error('Upload cover image error:', error);
    return res.status(500).json({ message: 'Server error while uploading background image.' });
  }
};

// @desc    Remove profile background/cover image (reverts to default)
// @route   DELETE /api/auth/user/cover-image
// @access  Private
const removeCoverImage = async (req, res) => {
  try {
    const authUser = req.user;
    if (!authUser) {
      return res.status(401).json({ message: 'Unauthorized.' });
    }

    const now = new Date().toISOString();
    const cleanEmail = (authUser.email || '').trim().toLowerCase();

    let userDocRef = null;
    if (authUser.uid) {
      const snap = await db.collection('users').doc(authUser.uid).get();
      if (snap.exists) userDocRef = snap.ref;
    }
    if (!userDocRef && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
      }
    }

    if (!userDocRef) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    await userDocRef.update({
      coverImage: '',
      banner: '',
      updatedAt: now,
    });

    let devSnap = await db.collection('developers').where('userId', '==', userDocRef.id).limit(1).get();
    if (devSnap.empty && cleanEmail) {
      devSnap = await db.collection('developers').where('email', '==', cleanEmail).limit(1).get();
    }
    if (!devSnap.empty) {
      await devSnap.docs[0].ref.update({
        coverImage: '',
        banner: '',
        updatedAt: now,
      });
    }

    return res.json({
      message: 'Background image removed successfully.',
      coverImage: '',
      banner: '',
    });
  } catch (error) {
    console.error('Remove cover image error:', error);
    return res.status(500).json({ message: 'Server error while removing background image.' });
  }
};


// @desc    Delete authenticated user's account and erase personal data (DPDP Act 2023 Section 12)
// @route   DELETE /api/auth/user/delete-account
// @access  Private (Authenticated User)
const deleteUserAccount = async (req, res) => {
  try {
    const userId = req.user.uid;
    let cleanEmail = (req.user.email || '').trim().toLowerCase();
    let targetUsername = (req.user.username || '').trim().toLowerCase();

    if (!userId && !cleanEmail) {
      return res.status(400).json({ message: 'User identification required for data erasure.' });
    }

    // Resolve username and email from users or developers collection if not provided on token
    try {
      if (userId) {
        const uDoc = await db.collection('users').doc(userId).get();
        if (uDoc.exists) {
          const uData = uDoc.data();
          if (!cleanEmail && uData.email) cleanEmail = uData.email.trim().toLowerCase();
          if (!targetUsername && uData.username) targetUsername = uData.username.trim().toLowerCase();
        }
        if (!targetUsername) {
          const devSnap = await db.collection('developers').where('userId', '==', userId).limit(1).get();
          if (!devSnap.empty && devSnap.docs[0].data().username) {
            targetUsername = devSnap.docs[0].data().username.trim().toLowerCase();
          }
        }
      }
    } catch (_) {}

    if (!targetUsername && cleanEmail) {
      targetUsername = cleanEmail.split('@')[0].trim().toLowerCase();
    }

    // 1. Delete user from Firestore 'users' collection
    if (userId) {
      await db.collection('users').doc(userId).delete();
    } else if (cleanEmail) {
      const uSnap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!uSnap.empty) {
        await uSnap.docs[0].ref.delete();
      }
    }

    // 2. Anonymize/delete developer profile if registered
    try {
      const devSnap = await db.collection('developers').where('userId', '==', userId).get();
      for (const dDoc of devSnap.docs) {
        await dDoc.ref.delete();
      }
    } catch (e) {
      // ignore
    }

    // 3. Purge user download history records
    try {
      const dlSnap = await db.collection('user_downloads').where('userId', '==', userId).get();
      for (const d of dlSnap.docs) {
        await d.ref.delete();
      }
      if (cleanEmail) {
        const dlByEmail = await db.collection('user_downloads').where('userEmail', '==', cleanEmail).get();
        for (const d of dlByEmail.docs) {
          await d.ref.delete();
        }
      }
    } catch (e) {
      // ignore
    }

    // 4. Reset products published by this developer so all premium rings and tags are removed
    try {
      const nowIso = new Date().toISOString();
      const prodSnap = userId ? await db.collection('products').where('developerId', '==', userId).get() : { docs: [] };
      for (const p of prodSnap.docs) {
        await p.ref.update({
          developerTier: 'free',
          isDeveloperProduct: false,
          updatedAt: nowIso,
        });
      }
      if (cleanEmail) {
        const prodByEmail = await db.collection('products').where('developerEmail', '==', cleanEmail).get();
        for (const p of prodByEmail.docs) {
          await p.ref.update({
            developerTier: 'free',
            isDeveloperProduct: false,
            updatedAt: nowIso,
          });
        }
      }
      const cacheService = require('../services/cacheService');
      cacheService.invalidate('products_list');
    } catch (pErr) {
      // ignore
    }

    // 5. Invalidate licenses / active VIP records for deleted user
    try {
      if (cleanEmail) {
        const licSnap = await db.collection('licenses').where('userEmail', '==', cleanEmail).get();
        for (const lDoc of licSnap.docs) {
          await lDoc.ref.update({
            status: 'cancelled',
            isCancelled: true,
            cancellationReason: 'Account deleted by user',
            updatedAt: new Date().toISOString(),
          });
        }
      }
    } catch (lErr) {
      // ignore
    }

    // 6. Cascade purge follow relationships and notifications (both as follower and as followed creator)
    await purgeUserFollowsAndNotifications({ targetUid: userId, targetUsername, cleanEmail });

    // 7. Invalidate search cache
    try {
      const { invalidateSearchCache } = require('../services/searchService');
      invalidateSearchCache();
    } catch (e) {
      // ignore
    }

    res.json({
      success: true,
      message: 'Your account and associated personal data have been completely erased from Upper Store.',
    });
  } catch (error) {
    console.error('Account erasure error:', error);
    res.status(500).json({ message: 'Error processing account deletion. Please contact the Grievance Officer at support@upperstore.dev or send message through contacts page.' });
  }
};

// @desc    Withdraw authenticated user's statutory consent (DPDP Act 2023 Section 6(4))
// @route   POST /api/auth/user/withdraw-consent
// @access  Private (Authenticated User)
const withdrawUserConsent = async (req, res) => {
  try {
    const userId = req.user.uid;
    const cleanEmail = (req.user.email || '').trim().toLowerCase();
    const nowIso = new Date().toISOString();

    if (!userId && !cleanEmail) {
      return res.status(400).json({ message: 'User identification required to process consent withdrawal.' });
    }

    let userDocRef = null;
    let userData = null;

    if (userId) {
      const doc = await db.collection('users').doc(userId).get();
      if (doc.exists) {
        userDocRef = doc.ref;
        userData = doc.data();
      }
    }
    if (!userData && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
        userData = snap.docs[0].data();
      }
    }

    if (!userDocRef || !userData) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const currentHistory = Array.isArray(userData.consentHistory) ? userData.consentHistory : [];
    const newHistory = [
      ...currentHistory,
      {
        action: 'withdrawn',
        type: 'user_statutory_dpdp',
        legalBasis: 'DPDP Act 2023 Section 6(4)',
        timestamp: nowIso,
      },
    ];

    const updates = {
      consentStatus: 'withdrawn',
      consentWithdrawnAt: nowIso,
      consentHistory: newHistory,
      updatedAt: nowIso,
    };

    // If user was registered as a developer, withdraw developer consent too
    if (userData.isDeveloper) {
      updates.isDeveloper = false;
      updates.developerConsentStatus = 'withdrawn';
      updates.developerConsentWithdrawnAt = nowIso;
      updates.developerWithdrawnAt = nowIso;
    }

    await userDocRef.update(updates);

    // Deregister developer document from developers collection if exists
    try {
      const devSnap = userId
        ? await db.collection('developers').where('userId', '==', userId).get()
        : await db.collection('developers').where('email', '==', cleanEmail).get();
      for (const d of devSnap.docs) {
        await d.ref.delete();
      }
    } catch (dErr) {
      console.warn('Developer doc delete on user consent withdrawal error:', dErr.message);
    }

    // Reset developer products
    try {
      const prodSnap = userId
        ? await db.collection('products').where('developerId', '==', userId).get()
        : await db.collection('products').where('developerEmail', '==', cleanEmail).get();
      for (const p of prodSnap.docs) {
        await p.ref.update({
          developerTier: 'free',
          isDeveloperProduct: false,
          updatedAt: nowIso,
        });
      }
      const cacheService = require('../services/cacheService');
      cacheService.invalidate('products_list');
    } catch (pErr) {
      // ignore
    }

    // Record regulatory audit trail
    try {
      await db.collection('consent_audit_logs').add({
        userId: userId || userDocRef.id,
        email: cleanEmail || userData.email,
        role: 'user',
        action: 'withdrawn',
        legalBasis: 'DPDP Act 2023 Section 6(4)',
        consentAcceptedAt: userData.consentAcceptedAt || userData.createdAt || null,
        consentWithdrawnAt: nowIso,
        timestamp: nowIso,
      });
    } catch (auditErr) {
      // ignore
    }

    res.json({
      success: true,
      message: 'Consent successfully withdrawn.',
      consentStatus: 'withdrawn',
      consentWithdrawnAt: nowIso,
    });
  } catch (error) {
    console.error('Error withdrawing user consent:', error);
    res.status(500).json({ message: 'Failed to process consent withdrawal. Please contact support.' });
  }
};

// @desc    Re-grant user statutory consent (DPDP Act 2023 Section 6)
// @route   POST /api/auth/user/regrant-consent
// @access  Private (Authenticated User)
const regrantUserConsent = async (req, res) => {
  try {
    const userId = req.user.uid;
    const cleanEmail = (req.user.email || '').trim().toLowerCase();
    const nowIso = new Date().toISOString();

    let userDocRef = null;
    let userData = null;

    if (userId) {
      const doc = await db.collection('users').doc(userId).get();
      if (doc.exists) {
        userDocRef = doc.ref;
        userData = doc.data();
      }
    }
    if (!userData && cleanEmail) {
      const snap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();
      if (!snap.empty) {
        userDocRef = snap.docs[0].ref;
        userData = snap.docs[0].data();
      }
    }

    if (!userDocRef || !userData) {
      return res.status(404).json({ message: 'User account not found.' });
    }

    const currentHistory = Array.isArray(userData.consentHistory) ? userData.consentHistory : [];
    const newHistory = [
      ...currentHistory,
      {
        action: 'regranted',
        type: 'user_statutory_dpdp',
        legalBasis: 'DPDP Act 2023 Section 6',
        timestamp: nowIso,
      },
    ];

    await userDocRef.update({
      consentStatus: 'active',
      consentAcceptedAt: nowIso,
      consentWithdrawnAt: null,
      consentHistory: newHistory,
      updatedAt: nowIso,
    });

    try {
      await db.collection('consent_audit_logs').add({
        userId: userId || userDocRef.id,
        email: cleanEmail || userData.email,
        role: 'user',
        action: 'regranted',
        legalBasis: 'DPDP Act 2023 Section 6',
        consentAcceptedAt: nowIso,
        consentWithdrawnAt: null,
        timestamp: nowIso,
      });
    } catch (auditErr) {
      // ignore
    }

    res.json({
      success: true,
      message: 'Consent successfully re-granted.',
      consentStatus: 'active',
      consentAcceptedAt: nowIso,
    });
  } catch (error) {
    console.error('Error re-granting consent:', error);
    res.status(500).json({ message: 'Failed to re-grant consent.' });
  }
};

module.exports = {
  withdrawUserConsent,
  regrantUserConsent,
  deleteUserAccount,
  deleteUserByAdmin,
  loginAdmin,
  verifyAdmin2FA,
  getAdmin2FAStatus,
  setupAdmin2FA,
  enableAdmin2FA,
  disableAdmin2FA,
  setupAdmin,
  registerUser,
  loginUser,
  googleOAuthLogin,
  getAllUsers,
  banUser,
  unbanUser,
  getUserStatus,
  validateUsernameFormat,
  generateUniqueUsername,
  updateUsername,
  getUsernameStatus,
  checkUsernameAvailability,
  updateFullProfile,
  uploadCoverImage,
  removeCoverImage,
};
