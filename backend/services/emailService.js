const nodemailer = require('nodemailer');
const dotenv = require('dotenv');
const path = require('path');
dotenv.config({ path: path.join(__dirname, '..', '.env') });
dotenv.config();

// Create Nodemailer SMTP transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: process.env.SMTP_PORT === '465', // true for 465, false for 587
  auth: {
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
  // Enforce TLS certificate validation in production mode
  tls: {
    rejectUnauthorized: process.env.NODE_ENV === 'production',
  },
});

// HTML entity encoding to sanitize user input in email templates against injection
const escapeHtml = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const defaultFrom = process.env.EMAIL_FROM || '"Upper Store" <upper.official.in@gmail.com>';

// In-memory token cache for Google Gmail REST API
let cachedGmailAccessToken = null;
let gmailTokenExpiresAt = 0;

/**
 * Acquire fresh Google Gmail access token via OAuth2 Refresh Token (Port 443 HTTPS)
 */
const getGmailAccessToken = async () => {
  const now = Date.now();
  if (cachedGmailAccessToken && now < gmailTokenExpiresAt - 60000) {
    return cachedGmailAccessToken;
  }

  const clientId = process.env.GMAIL_CLIENT_ID ? process.env.GMAIL_CLIENT_ID.trim() : '';
  const clientSecret = process.env.GMAIL_CLIENT_SECRET ? process.env.GMAIL_CLIENT_SECRET.trim() : '';
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN ? process.env.GMAIL_REFRESH_TOKEN.trim() : '';

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Gmail API OAuth credentials not configured in environment');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Failed to refresh Gmail access token: ${data.error_description || data.error || 'Unknown error'}`);
  }

  cachedGmailAccessToken = data.access_token;
  gmailTokenExpiresAt = Date.now() + ((data.expires_in || 3600) * 1000);
  return cachedGmailAccessToken;
};

/**
 * Dispatch raw RFC 2822 email via Google Gmail REST API (Port 443 HTTPS)
 */
const sendViaGmailApi = async ({ to, subject, html, senderName, senderEmail }) => {
  const accessToken = await getGmailAccessToken();
  const recipient = Array.isArray(to) ? to.join(', ') : to;

  const utf8Subject = `=?utf-8?B?${Buffer.from(subject).toString('base64')}?=`;
  const messageParts = [
    `From: "${senderName}" <${senderEmail}>`,
    `To: ${recipient}`,
    `Subject: ${utf8Subject}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/html; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    Buffer.from(html, 'utf-8').toString('base64'),
  ];

  const rawMessage = messageParts.join('\r\n');
  const encodedMessage = Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encodedMessage }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error?.message || JSON.stringify(data));
  }

  return { success: true, messageId: data.id, provider: 'gmail_api' };
};

/**
 * Check if any valid email provider is configured
 */
const isEmailConfigured = () => {
  const hasGmail = !!(process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN);
  const hasBrevo = !!(process.env.BREVO_API_KEY && process.env.BREVO_API_KEY.trim());
  const hasSmtp = !!(process.env.SMTP_USER && process.env.SMTP_PASS);
  return hasGmail || hasBrevo || hasSmtp;
};

/**
 * Unified Email Dispatcher
 * Priority 1: Brevo HTTP REST API (Port 443 - 100% bypasses Render & Cloudflare firewall blocks)
 * Priority 2: Nodemailer SMTP (Works on localhost)
 */
const sendDispatchEmail = async ({ to, subject, html, emailType = 'Notification' }) => {
  const senderEmail = process.env.GMAIL_USER || process.env.EMAIL_FROM_ADDRESS || 'upper.official.in@gmail.com';
  const senderName = process.env.EMAIL_FROM_NAME || 'Upper Store';

  // 1. Priority 1: Google Gmail REST API (Direct from Google account with Profile Image)
  if (process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN) {
    try {
      const result = await sendViaGmailApi({ to, subject, html, senderName, senderEmail });
      console.log(` [Gmail REST API] ${emailType} delivered to ${to} (MessageId: ${result.messageId})`);
      return result;
    } catch (gmailErr) {
      console.error(` [Gmail API Error] Failed to send ${emailType} to ${to}:`, gmailErr.message);
      // Fall through to Brevo or SMTP
    }
  }

  // 2. Priority 2: Brevo HTTP REST API (Port 443 - Bypasses Render port blocks)
  const brevoApiKey = process.env.BREVO_API_KEY ? process.env.BREVO_API_KEY.trim() : '';
  if (brevoApiKey) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoApiKey,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: Array.isArray(to) 
            ? to.map(email => ({ email: typeof email === 'string' ? email : email.email }))
            : [{ email: to }],
          subject,
          htmlContent: html,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || JSON.stringify(data));
      }
      console.log(` [Brevo API] ${emailType} delivered to ${to} (MessageId: ${data.messageId})`);
      return { success: true, messageId: data.messageId, provider: 'brevo' };
    } catch (brevoErr) {
      console.error(` [Brevo API Error] Failed to send ${emailType} to ${to}:`, brevoErr.message);
      // Fall through to SMTP if configured
    }
  }

  // 2. Fallback to Nodemailer SMTP (Works on localhost)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      const info = await transporter.sendMail({
        from: `"${senderName}" <${senderEmail}>`,
        to,
        subject,
        html,
      });
      console.log(` [Nodemailer] ${emailType} sent to ${to} (Msg ID: ${info.messageId})`);
      return { success: true, messageId: info.messageId, provider: 'nodemailer' };
    } catch (smtpErr) {
      console.error(` [Nodemailer Error] Failed to send ${emailType} to ${to}:`, smtpErr.message);
      return { success: false, error: smtpErr.message };
    }
  }

  console.log(` [EmailService] Neither BREVO_API_KEY nor SMTP credentials configured. Skipping ${emailType} to ${to}.`);
  return { success: false, skipped: true };
};

const formatSafeEmailDisplay = (email) => {
  const escaped = escapeHtml(email || '');
  return escaped.replace('@', '<span>@</span>');
};

const buildKeyValueTable = (rows, { accentLeft = false } = {}) => {
  const borderStyle = accentLeft
    ? 'border: 1px solid #26262F; border-left: 3px solid #e0231c;'
    : 'border: 1px solid #26262F;';

  const rowsHtml = rows
    .filter(Boolean)
    .map((row, idx, arr) => {
      const isLast = idx === arr.length - 1;
      const rowBorder = isLast ? '' : 'border-bottom: 1px solid #1E1E26;';
      const valColor = row.color || '#F3F3F5';
      const valFont = row.mono ? "'JetBrains Mono', Consolas, monospace" : 'inherit';
      return `
        <tr>
          <td class="kv-row-cell" style="padding: 11px 16px; ${rowBorder}">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td class="kv-label" align="left" valign="top" style="color: #9494A0; font-size: 13px; font-weight: 600; width: 44%; padding-right: 10px;">
                  ${escapeHtml(row.label)}
                </td>
                <td class="kv-value" align="right" valign="top" style="color: ${valColor}; font-size: 13px; font-weight: 600; font-family: ${valFont}; word-break: break-word;">
                  ${row.rawHtml ? row.value : escapeHtml(row.value)}
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join('');

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; background-color: #16161B; ${borderStyle} border-radius: 10px; border-collapse: separate; margin: 22px 0;">
      ${rowsHtml}
    </table>`;
};

const buildEmailShell = ({ title, headerSubtitle = '', bodyHtml }) => `
  <!DOCTYPE html>
  <html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="dark" />
    <meta name="supported-color-schemes" content="dark" />
    <title>${escapeHtml(title)}</title>
    <style>
      body { margin: 0; padding: 0; background-color: #09090B; color: #F3F3F5; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
      a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
      @media only screen and (max-width: 600px) {
        .email-outer-pad { padding: 12px 8px !important; }
        .email-header-pad { padding: 22px 16px 18px !important; }
        .email-body-pad { padding: 22px 16px !important; }
        .email-footer-pad { padding: 18px 14px !important; }
        .email-title { font-size: 19px !important; line-height: 1.3 !important; }
        .kv-row-cell { padding: 10px 12px !important; }
        .kv-label, .kv-value { display: block !important; width: 100% !important; text-align: left !important; padding-right: 0 !important; }
        .kv-label { margin-bottom: 3px !important; font-size: 12px !important; }
        .kv-value { font-size: 13px !important; }
        .cta-btn { display: block !important; width: 100% !important; box-sizing: border-box !important; padding: 13px 16px !important; text-align: center !important; }
        .license-key { font-size: 16px !important; padding: 10px 12px !important; letter-spacing: 1px !important; word-break: break-all !important; }
      }
    </style>
  </head>
  <body style="margin: 0; padding: 0; background-color: #09090B; color: #F3F3F5;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#09090B" style="background-color: #09090B; width: 100%;">
      <tr>
        <td class="email-outer-pad" align="center" style="padding: 24px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; background-color: #111114; border: 1px solid #26262F; border-radius: 14px; overflow: hidden;">
            <tr>
              <td style="height: 3px; background-color: #e0231c; font-size: 0; line-height: 0;">&nbsp;</td>
            </tr>
            <tr>
              <td class="email-header-pad" align="center" style="background-color: #0D0D10; padding: 26px 24px 20px; border-bottom: 1px solid #1E1E26;">
                <div style="font-size: 24px; font-weight: 800; letter-spacing: 2.5px; line-height: 1.2;">
                  <span style="color: #e0231c;">UPPER</span> <span style="color: #F3F3F5;">STORE</span>
                </div>
                ${headerSubtitle ? `<div style="font-size: 11px; color: #e0231c; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; margin-top: 8px;">${headerSubtitle}</div>` : ''}
              </td>
            </tr>
            <tr>
              <td class="email-body-pad" style="padding: 28px 26px; line-height: 1.65; color: #9494A0; font-size: 14px;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td class="email-footer-pad" align="center" style="background-color: #09090B; padding: 20px 18px; font-size: 11.5px; color: #6B6B76; border-top: 1px solid #1E1E26;">
                &copy; ${new Date().getFullYear()} Upper Store Inc. Cryptographic Distribution &amp; Cloud Licensing Authority.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
`;

/**
 * Send Welcome Email to newly registered users
 */
const sendWelcomeEmail = async (userEmail, displayName) => {
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping Welcome email to ${userEmail}.`);
    return;
  }

  const name = escapeHtml(displayName || userEmail.split('@')[0]);
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const safeEmailHtml = formatSafeEmailDisplay(userEmail);

  const infoTable = buildKeyValueTable([
    { label: 'Account Identity', value: safeEmailHtml, rawHtml: true, mono: true },
    { label: 'Security Tier', value: 'Active / Verified', color: '#4ade80', mono: true },
    { label: 'Package Verification', value: 'SHA-256 Enforced', mono: true },
  ]);

  const htmlContent = buildEmailShell({
    title: 'Welcome to Upper Store',
    bodyHtml: `
      <div style="display: inline-block; background-color: rgba(224, 35, 28, 0.14); color: #ff4d4d; border: 1px solid rgba(224, 35, 28, 0.35); padding: 5px 14px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 16px;">Account Initialized</div>
      <h2 class="email-title" style="color: #F3F3F5; font-size: 22px; font-weight: 700; margin: 0 0 14px 0; letter-spacing: -0.02em;">Welcome to the Platform, <span style="color: #e0231c;">${name}</span></h2>
      <p style="color: #D4D4DC; font-size: 15px; margin: 0 0 14px 0;">Thank you for joining <strong style="color: #F3F3F5;">Upper Store</strong> &mdash; your high-performance destination for verified digital software releases, developer tooling, and zero-latency CDN distribution.</p>
      ${infoTable}
      <p style="margin: 0 0 24px 0;">Your workspace is active. You can immediately browse verified releases, run automated downloads, activate cryptographic license keys, and configure deployment settings.</p>
      <div style="text-align: center; margin: 26px 0 18px;">
        <a href="${frontendUrl}/products" class="cta-btn" style="display: inline-block; background-color: #e0231c; color: #ffffff !important; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 14px; letter-spacing: 0.3px;">Explore Software Catalog &rarr;</a>
      </div>
      <p style="font-size: 12.5px; color: #71717A; margin: 24px 0 0 0;">If you did not authorize this account registration, please notify our security response team immediately.</p>
    `,
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: 'Welcome to Upper Store - Account Initialized',
    html: htmlContent,
    emailType: 'Welcome Email'
  });
};

/**
 * Send Login Alert Email to user
 */
const sendLoginAlertEmail = async (userEmail, displayName, loginMethod = 'Email & Password') => {
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping Login alert to ${userEmail}.`);
    return;
  }

  const name = escapeHtml(displayName || userEmail.split('@')[0]);
  const safeMethod = escapeHtml(loginMethod);
  const safeEmailHtml = formatSafeEmailDisplay(userEmail);
  const loginTime = new Date().toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  const infoTable = buildKeyValueTable(
    [
      { label: 'Account Identity', value: safeEmailHtml, rawHtml: true, mono: true },
      { label: 'Authentication Method', value: safeMethod, mono: true },
      { label: 'Event Timestamp', value: loginTime, mono: true },
      { label: 'Telemetry Status', value: 'Authenticated', color: '#4ade80', mono: true },
    ],
    { accentLeft: true }
  );

  const htmlContent = buildEmailShell({
    title: 'Login Security Alert',
    bodyHtml: `
      <div style="display: inline-block; background-color: rgba(224, 35, 28, 0.14); color: #ff4d4d; border: 1px solid rgba(224, 35, 28, 0.35); padding: 5px 14px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 16px;">Telemetry &bull; Security Event</div>
      <h2 class="email-title" style="color: #F3F3F5; font-size: 22px; font-weight: 700; margin: 0 0 14px 0; letter-spacing: -0.02em;">New Session Authentication Detected</h2>
      <p style="margin: 0 0 10px 0;">Hello <strong style="color: #F3F3F5;">${name}</strong>,</p>
      <p style="margin: 0 0 16px 0;">A new verified authentication event was logged on your <strong style="color: #F3F3F5;">Upper Store</strong> workspace account.</p>
      ${infoTable}
      <p style="font-size: 12.5px; color: #71717A; margin: 20px 0 0 0;">If this session was initiated by you, no further action is required. If you did not authorize this session, please revoke active tokens and reset your credentials immediately.</p>
    `,
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: 'Security Notification: New Login to Upper Store',
    html: htmlContent,
    emailType: 'Login Alert'
  });
};

/**
 * Send License Key Delivery & Order Receipt Email
 */
const sendLicenseDeliveryEmail = async ({
  userEmail,
  productTitle,
  licenseKey,
  plan,
  expiresAt,
  orderId,
  amount,
  currency = 'USD',
}) => {
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping license email to ${userEmail}. Key: ${licenseKey}`);
    return;
  }

  const name = escapeHtml(userEmail.split('@')[0]);
  const safeProductTitle = escapeHtml(productTitle || 'Software Release');
  const safeLicenseKey = escapeHtml(licenseKey || 'N/A');
  const safePlan = escapeHtml(plan || 'Standard');
  const safeOrderId = escapeHtml(orderId || 'Direct-Order');
  const safeEmailHtml = formatSafeEmailDisplay(userEmail);
  const expiryFormatted = expiresAt ? new Date(expiresAt).toLocaleDateString() : 'Lifetime (Perpetual)';
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';

  const orderTable = buildKeyValueTable([
    { label: 'Order Reference', value: safeOrderId, mono: true },
    { label: 'Software / Asset', value: safeProductTitle },
    { label: 'License Plan', value: safePlan.toUpperCase(), color: '#ff4d4d' },
    { label: 'Validity / Term', value: expiryFormatted },
    amount ? { label: 'Total Amount', value: `${amount} ${currency}` } : null,
  ]);

  const htmlContent = buildEmailShell({
    title: 'Your Upper Store License Certificate',
    bodyHtml: `
      <div style="display: inline-block; background-color: rgba(34, 197, 94, 0.14); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.35); padding: 5px 14px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 16px;">Cryptographic License Issued</div>
      <h2 class="email-title" style="color: #F3F3F5; font-size: 22px; font-weight: 700; margin: 0 0 14px 0; letter-spacing: -0.02em;">License Certificate for ${safeProductTitle}</h2>
      <p style="margin: 0 0 18px 0;">Hello <strong style="color: #F3F3F5;">${name}</strong>, your purchase has been cryptographically confirmed. Your personal license key and order receipt are detailed below.</p>
      <div style="background-color: rgba(224, 35, 28, 0.06); border: 1.5px dashed rgba(224, 35, 28, 0.45); border-radius: 12px; padding: 22px 16px; text-align: center; margin: 22px 0;">
        <div style="font-size: 11px; color: #ff4d4d; text-transform: uppercase; letter-spacing: 1.5px; font-weight: 700; margin-bottom: 10px;">Cryptographic License Key</div>
        <div class="license-key" style="font-family: 'JetBrains Mono', Consolas, 'Courier New', monospace; font-size: 19px; font-weight: 800; color: #F3F3F5; letter-spacing: 2px; background-color: #09090B; padding: 12px 18px; border-radius: 8px; display: inline-block; border: 1px solid rgba(224, 35, 28, 0.35);">${safeLicenseKey}</div>
        <p style="font-size: 11.5px; color: #71717A; margin: 12px 0 0 0;">Paste this key into the in-app activation modal to unlock full production access.</p>
      </div>
      ${orderTable}
      <div style="background-color: #16161B; border: 1px solid #26262F; border-left: 3px solid #e0231c; border-radius: 8px; padding: 16px 18px; margin: 20px 0; font-size: 13px; color: #9494A0; line-height: 1.75;">
        <strong style="color: #F3F3F5;">Activation Steps:</strong>
        <ol style="margin: 8px 0 0; padding-left: 18px;">
          <li style="margin-bottom: 6px;">Launch the software binary on your system.</li>
          <li style="margin-bottom: 6px;">Open <strong style="color: #F3F3F5;">Settings &rarr; Activate License / Enter Pro Key</strong>.</li>
          <li style="margin-bottom: 6px;">Provide your registered account email (<code style="color: #F3F3F5;">${safeEmailHtml}</code>) and your license key above.</li>
          <li>Instant verification will bind the license to your hardware node.</li>
        </ol>
      </div>
      <div style="text-align: center; margin: 28px 0 16px;">
        <a href="${frontendUrl}" class="cta-btn" style="display: inline-block; background-color: #e0231c; color: #ffffff !important; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 14px; letter-spacing: 0.3px;">Access My Workspace Licenses &rarr;</a>
      </div>
    `,
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Your ${safeProductTitle} License Key & Order Receipt [${safeOrderId}]`,
    html: htmlContent,
    emailType: 'License Key Delivery'
  });
};

/**
 * Send VIP Premium Subscription Confirmation Email
 * Contains full details: Plan, Badge, Start Date, and End Date
 */
const sendVipSubscriptionEmail = async ({
  userEmail,
  displayName,
  plan = 'pro',
  badge = 'gold',
  startDate,
  validUntil,
  orderId,
  amount,
  currency = 'INR',
}) => {
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping VIP email to ${userEmail}. Plan: ${plan}`);
    return;
  }

  const name = escapeHtml(displayName || userEmail.split('@')[0]);
  const isElite = plan === 'elite' || badge === 'purple' || badge === 'crimson';
  const planTitle = isElite ? 'Upper Elite VIP (Annual All-Access)' : 'Upper Pro Member (Monthly Pass)';
  const badgeTitle = isElite ? 'Crimson Diamond Elite VIP Badge' : 'Golden Crown Pro VIP Badge';
  const ringTitle = isElite ? 'Glowing Crimson & White Avatar Ring' : 'Glowing Yellow & White Aura Ring';
  const themeColor = isElite ? '#e0231c' : '#ffd700';
  const themeBgGlow = isElite ? 'rgba(224, 35, 28, 0.10)' : 'rgba(255, 215, 0, 0.10)';
  const themeBorder = isElite ? 'rgba(224, 35, 28, 0.45)' : 'rgba(255, 215, 0, 0.45)';
  const safeOrderId = escapeHtml(orderId || 'Direct-VIP');
  const safeEmailHtml = formatSafeEmailDisplay(userEmail);
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';

  const formatEmailDate = (dateVal) => {
    if (!dateVal) return 'Lifetime (Perpetual)';
    try {
      const d = new Date(dateVal);
      return d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch (e) {
      return String(dateVal);
    }
  };

  const startFormatted = formatEmailDate(startDate || new Date());
  const endFormatted = formatEmailDate(validUntil);

  const iconSvg = isElite
    ? `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#e0231c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display: block;"><path d="M6 3h12l4 6-10 12L2 9z"></path><path d="M11 3 8 9l4 12 4-12-3-6"></path><path d="M2 9h20"></path></svg>`
    : `<svg width="30" height="30" viewBox="0 0 24 24" fill="#ffd700" stroke="none" style="display: block;"><path d="M5 19h14a1 1 0 0 0 0-2H5a1 1 0 0 0 0 2zm15.6-11.8a1 1 0 0 0-1.1-.2L16 8.7l-3.2-5.4a1 1 0 0 0-1.6 0L8 8.7 4.5 7a1 1 0 0 0-1.4 1.2l2.3 8.3c.1.3.4.5.7.5h11.8c.3 0 .6-.2.7-.5l2.3-8.3a1 1 0 0 0-.3-1z"></path></svg>`;

  const detailsTable = buildKeyValueTable([
    { label: 'Membership Plan', value: planTitle },
    { label: 'VIP Verified Badge', value: badgeTitle, color: themeColor },
    { label: 'VIP Avatar Ring', value: ringTitle, color: themeColor },
    { label: 'Effective Start Date', value: startFormatted },
    { label: 'Valid Until', value: endFormatted, color: '#4ade80' },
    { label: 'Order Reference', value: safeOrderId, mono: true },
    {
      label: 'Total Paid',
      value:
        amount === 0 || amount === '0'
          ? `0 ${currency} (Admin Approved)`
          : amount
          ? `${amount} ${currency}`
          : isElite
          ? '399 INR'
          : '99 INR',
    },
  ]);

  const htmlContent = buildEmailShell({
    title: 'Welcome to Upper VIP Club',
    headerSubtitle: `<span style="color: ${themeColor};">VIP Club Membership Certificate</span>`,
    bodyHtml: `
      <h2 class="email-title" style="color: #F3F3F5; font-size: 22px; font-weight: 700; margin: 0 0 14px 0; letter-spacing: -0.02em;">Welcome to Upper VIP Club, ${name}</h2>
      <p style="margin: 0 0 18px 0;">Your subscription is officially confirmed. Your account (<strong style="color: #F3F3F5;">${safeEmailHtml}</strong>) has been elevated to verified VIP tier with high-priority privileges across the network.</p>
      <div style="background-color: ${themeBgGlow}; border: 1.5px solid ${themeBorder}; border-radius: 12px; padding: 20px 16px; text-align: center; margin: 22px 0;">
        <table role="presentation" width="60" height="60" cellpadding="0" cellspacing="0" border="0" style="margin: 0 auto 12px; border-radius: 50%; background-color: #09090B; border: 2px solid ${themeColor};">
          <tr>
            <td align="center" valign="middle">${iconSvg}</td>
          </tr>
        </table>
        <h3 style="font-size: 17px; font-weight: 800; color: #F3F3F5; margin: 0 0 4px;">${badgeTitle}</h3>
        <p style="font-size: 12.5px; color: ${themeColor}; font-weight: 600; margin: 0;">${planTitle}</p>
      </div>
      ${detailsTable}
      <div style="background-color: #16161B; border: 1px solid #26262F; border-left: 3px solid ${themeColor}; padding: 16px 18px; border-radius: 8px; margin: 20px 0; font-size: 13px; line-height: 1.75; color: #9494A0;">
        <div>&bull; <strong style="color: #F3F3F5;">0 INR Platform Fee:</strong> Unlimited complimentary downloads for all free software in the catalog.</div>
        <div>&bull; <strong style="color: #F3F3F5;">VIP Avatar Ring:</strong> ${ringTitle} active in dark mode across the store.</div>
        <div>&bull; <strong style="color: #F3F3F5;">Verified Community Badge:</strong> ${badgeTitle} displayed alongside your username in community and review discussions.</div>
        <div>&bull; <strong style="color: #F3F3F5;">Edge CDN Priority:</strong> Direct low-latency routing through dedicated mirror servers.</div>
        ${isElite ? '<div>&bull; <strong style="color: #F3F3F5;">Top-Ranked Pinned Comments:</strong> Your reviews are highlighted with crimson ribbon and pinned at the top of every product page.</div>' : ''}
      </div>
      <p style="font-size: 12.5px; color: #71717A; margin: 0 0 22px 0;">Your VIP privileges remain active through <strong style="color: #F3F3F5;">${endFormatted}</strong>. You can view or manage your subscription anytime from your profile.</p>
      <div style="text-align: center; margin: 28px 0 16px;">
        <a href="${frontendUrl}/products" class="cta-btn" style="display: inline-block; background-color: ${isElite ? '#e0231c' : '#ffd700'}; color: ${isElite ? '#ffffff' : '#09090B'} !important; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 14px; letter-spacing: 0.3px;">Browse Software with 0 INR Platform Fee &rarr;</a>
      </div>
    `,
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Upper VIP Club Confirmation: ${badgeTitle} Activated [${safeOrderId}]`,
    html: htmlContent,
    emailType: 'VIP Subscription Confirmation'
  });
};

/**
 * Send VIP Subscription Cancellation Confirmation Email
 */
const sendSubscriptionCancellationEmail = async (userEmail, userName, previousPlan, cancelledAt) => {
  const isElite = previousPlan === 'elite' || previousPlan === 'vip_yearly';
  const planTitle = isElite ? 'Elite VIP Plan (Annual)' : 'Pro Member Plan (Monthly)';
  const safeName = escapeHtml(userName || 'User');
  const safeEmailHtml = formatSafeEmailDisplay(userEmail);
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const dateFormatted = new Date(cancelledAt || Date.now()).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const detailsTable = buildKeyValueTable([
    { label: 'Terminated Plan', value: planTitle },
    { label: 'Cancellation Timestamp', value: dateFormatted },
    { label: 'Current Account Tier', value: 'Standard Tier', color: '#9494A0' },
  ]);

  const htmlContent = buildEmailShell({
    title: 'VIP Subscription Invalidation',
    headerSubtitle: 'VIP Subscription Invalidation Notice',
    bodyHtml: `
      <h2 class="email-title" style="color: #F3F3F5; font-size: 22px; font-weight: 700; margin: 0 0 14px 0; letter-spacing: -0.02em;">Subscription Terminated</h2>
      <p style="margin: 0 0 10px 0;">Hello <strong style="color: #F3F3F5;">${safeName}</strong>,</p>
      <p style="margin: 0 0 18px 0;">We are confirming that your <strong style="color: #F3F3F5;">${planTitle}</strong> on Upper Store (<strong style="color: #F3F3F5;">${safeEmailHtml}</strong>) has been officially cancelled per your request.</p>
      ${detailsTable}
      <div style="background-color: rgba(224, 35, 28, 0.06); border: 1px solid #26262F; border-left: 3px solid #e0231c; border-radius: 8px; padding: 16px 18px; margin: 20px 0; font-size: 13px; color: #fca5a5; line-height: 1.75;">
        <div>&bull; <strong style="color: #F3F3F5;">VIP Badge Revoked:</strong> Your verified badge has been removed from your profile and community reviews.</div>
        <div>&bull; <strong style="color: #F3F3F5;">Platform Fee Reinstated:</strong> Standard platform fee now applies to free software downloads.</div>
        <div>&bull; <strong style="color: #F3F3F5;">Priority Placement Invalidated:</strong> Reviews revert to standard chronological display order.</div>
      </div>
      <p style="font-size: 12.5px; color: #71717A; margin: 0 0 22px 0;">You may renew or resubscribe anytime to reactivate 0 INR platform fees and restore your verified badge.</p>
      <div style="text-align: center; margin: 28px 0 16px;">
        <a href="${frontendUrl}/vip-club" class="cta-btn" style="display: inline-block; background-color: #e0231c; color: #ffffff !important; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 14px; letter-spacing: 0.3px;">View VIP Plans &amp; Resubscribe &rarr;</a>
      </div>
    `,
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Upper VIP Club: Subscription Cancelled [${planTitle}]`,
    html: htmlContent,
    emailType: 'VIP Subscription Cancellation'
  });
};

/**
 * Send Payment Rejection Email to user with reason and order details
 */
const sendPaymentRejectionEmail = async ({
  userEmail,
  userName,
  planOrItem = 'Upper VIP Membership',
  amount,
  currency = 'INR',
  utrNumber,
  orderId,
  rejectReason = 'Payment could not be verified in bank records.',
  rejectedAt,
}) => {
  const safeReason = escapeHtml(rejectReason || 'Payment could not be verified in bank records.');
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping payment rejection email to ${userEmail}. Reason: ${safeReason}`);
    return;
  }

  const name = escapeHtml(userName || userEmail.split('@')[0]);
  const safePlan = escapeHtml(planOrItem || 'Upper VIP Membership');
  const safeUtr = escapeHtml(utrNumber || 'N/A');
  const safeOrderId = escapeHtml(orderId || 'Direct-Order');
  const safeEmailHtml = formatSafeEmailDisplay(userEmail);
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const dateFormatted = new Date(rejectedAt || Date.now()).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const detailsTable = buildKeyValueTable([
    { label: 'Order Reference', value: safeOrderId, mono: true },
    { label: 'Target Item / Plan', value: safePlan },
    { label: 'Submitted 12-Digit UTR', value: safeUtr, color: '#ff4d4d', mono: true },
    amount ? { label: 'Amount', value: `INR ${amount} ${currency}` } : null,
    { label: 'Verification Timestamp', value: dateFormatted },
    { label: 'Verification Status', value: 'UNCONFIRMED / REJECTED', color: '#ff4d4d' },
  ]);

  const htmlContent = buildEmailShell({
    title: 'Payment Verification Unsuccessful',
    headerSubtitle: 'Transaction Verification Notice',
    bodyHtml: `
      <div style="display: inline-block; background-color: rgba(224, 35, 28, 0.14); color: #ff4d4d; border: 1px solid rgba(224, 35, 28, 0.35); padding: 5px 14px; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 16px;">Verification Unsuccessful</div>
      <h2 class="email-title" style="color: #F3F3F5; font-size: 22px; font-weight: 700; margin: 0 0 14px 0; letter-spacing: -0.02em;">Payment Submission Not Verified</h2>
      <p style="margin: 0 0 10px 0;">Hello <strong style="color: #F3F3F5;">${name}</strong>,</p>
      <p style="margin: 0 0 18px 0;">We reviewed your recent payment submission for <strong style="color: #F3F3F5;">${safePlan}</strong> on Upper Store (<strong style="color: #F3F3F5;">${safeEmailHtml}</strong>). The transaction could not be reconciled against bank statements at this time.</p>
      <div style="background-color: rgba(224, 35, 28, 0.06); border: 1px solid #26262F; border-left: 3px solid #e0231c; border-radius: 8px; padding: 16px 18px; margin: 20px 0;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.4px; color: #ff4d4d; font-weight: 700; margin: 0 0 6px 0;">Audit Notice / Reason:</div>
        <div style="font-size: 14px; color: #F3F3F5; font-weight: 600; margin: 0; line-height: 1.5;">${safeReason}</div>
      </div>
      ${detailsTable}
      <div style="background-color: #16161B; border: 1px solid #26262F; border-radius: 10px; padding: 16px 18px; margin: 20px 0; font-size: 13px; color: #9494A0; line-height: 1.75;">
        <strong style="color: #F3F3F5;">Resolution Instructions:</strong>
        <ol style="margin: 8px 0 0; padding-left: 18px;">
          <li style="margin-bottom: 6px;">Open your UPI payment application (Google Pay, PhonePe, Paytm, or BHIM) and verify the transaction debit status.</li>
          <li style="margin-bottom: 6px;">Confirm the transfer was dispatched to receiver <code style="color: #F3F3F5;">9692093386@naviaxis</code> (JITENDRA KUMAR MISHRA).</li>
          <li style="margin-bottom: 6px;">Inspect your bank receipt for the exact 12-digit numeric <strong style="color: #F3F3F5;">UPI Reference / UTR Number</strong>.</li>
          <li>Log in to Upper Store, open <strong style="color: #F3F3F5;">My Licenses &amp; Subscriptions</strong>, and resubmit with the correct UTR code.</li>
        </ol>
      </div>
      <p style="font-size: 12.5px; color: #71717A; margin: 0 0 22px 0;">You may also review this audit record directly in your account dashboard under <em style="color: #9494A0;">My Licenses &amp; Subscriptions</em>.</p>
      <div style="text-align: center; margin: 28px 0 16px;">
        <a href="${frontendUrl}" class="cta-btn" style="display: inline-block; background-color: #e0231c; color: #ffffff !important; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 14px; letter-spacing: 0.3px;">Access Workspace &amp; Retry Payment &rarr;</a>
      </div>
    `,
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Payment Verification Unsuccessful: ${safePlan} [Order: ${safeOrderId}]`,
    html: htmlContent,
    emailType: 'Payment Verification Rejection'
  });
};

module.exports = {
  sendWelcomeEmail,
  sendLoginAlertEmail,
  sendLicenseDeliveryEmail,
  sendVipSubscriptionEmail,
  sendSubscriptionCancellationEmail,
  sendPaymentRejectionEmail,
};


