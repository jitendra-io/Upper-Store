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

const { renderEmail, escapeHtml } = require('./emailTemplate');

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

const greeting = (name, email) => `Hi ${name || email.split('@')[0]},`;

const formatDate = (value, includeTime = false) => new Date(value).toLocaleString('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
  ...(includeTime && { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }),
});

const moneyRow = (amount, currency, label = 'Total paid') =>
  amount == null || amount === '' ? null : [label, `${currency} ${amount}`];

const sendWelcomeEmail = async (userEmail, displayName) => {
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping Welcome email to ${userEmail}.`);
    return;
  }

  const htmlContent = renderEmail({
    category: 'New account',
    title: 'Welcome to Upper Store',
    preview: 'Your account is ready. Explore apps, games, and developer tools.',
    greeting: greeting(displayName, userEmail),
    description: 'Your account is ready. Browse the catalog, watch product demos, and follow developers for new releases.',
    rows: [['Email', userEmail], ['Account status', 'Active']],
    note: {
      heading: 'Didn’t create this account?',
      lines: ['Contact Upper Store support so we can look into it.'],
    },
    action: { label: 'Explore the catalog', path: '/products' },
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: 'Welcome to Upper Store - Account Initialized',
    html: htmlContent,
    emailType: 'Welcome Email'
  });
};

const sendLoginAlertEmail = async (userEmail, displayName, loginMethod = 'Email & Password') => {
  if (!isEmailConfigured()) {
    console.log(` [EmailService] No email provider configured. Skipping Login alert to ${userEmail}.`);
    return;
  }

  const htmlContent = renderEmail({
    category: 'Account security',
    title: 'New sign-in',
    preview: 'Review a recent sign-in to your Upper Store account.',
    greeting: greeting(displayName, userEmail),
    description: 'We noticed a new sign-in to your Upper Store account. If this was you, no action is needed.',
    rows: [['Account', userEmail], ['Sign-in method', loginMethod], ['Time', formatDate(new Date(), true)]],
    note: {
      heading: 'Don’t recognize this sign-in?',
      lines: ['Change your password and sign out of any unfamiliar sessions. If you use Google to sign in, review your Google account activity.'],
    },
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: 'Security Notification: New Login to Upper Store',
    html: htmlContent,
    emailType: 'Login Alert'
  });
};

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
    console.log(` [EmailService] No email provider configured. Skipping license email to ${userEmail}.`);
    return;
  }

  const safeProductTitle = escapeHtml(productTitle || 'Software Release');
  const safeOrderId = escapeHtml(orderId || 'Direct-Order');
  const htmlContent = renderEmail({
    category: 'Order receipt',
    title: 'Your license is ready',
    preview: 'Your purchase is confirmed. Find your license and activation instructions inside.',
    greeting: greeting(null, userEmail),
    description: `Thank you for purchasing ${productTitle || 'software'} from Upper Store. Save this receipt and keep your license key private.`,
    highlight: { label: 'License key', value: licenseKey || 'N/A', code: true },
    rows: [
      ['Product', productTitle || 'Software Release'], ['License plan', plan || 'Standard'],
      ['Valid until', expiresAt ? formatDate(expiresAt) : 'Lifetime'],
      ['Order ID', orderId || 'Direct-Order', true], moneyRow(amount, currency),
    ],
    note: {
      heading: 'Activate your license',
      lines: [`Open Settings in the app and choose Activate License or Enter Pro Key. Enter ${userEmail} and paste the key above to link the license to your device.`],
    },
    action: { label: 'Open Upper Store', path: '' },
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Your ${safeProductTitle} License Key & Order Receipt [${safeOrderId}]`,
    html: htmlContent,
    emailType: 'License Key Delivery'
  });
};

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

  const isElite = plan === 'elite' || badge === 'purple' || badge === 'crimson';
  const badgeTitle = isElite ? 'Crimson Diamond Elite VIP Badge' : 'Golden Crown Pro VIP Badge';
  const safeOrderId = escapeHtml(orderId || 'Direct-VIP');
  const htmlContent = renderEmail({
    category: 'VIP membership',
    title: `Your ${isElite ? 'Elite' : 'Pro'} VIP plan is active`,
    preview: 'Your VIP membership details, benefits, and receipt are inside.',
    greeting: greeting(displayName, userEmail),
    description: 'Welcome to Upper VIP Club. You can now download free products without a platform fee.',
    rows: [
      ['Account', userEmail], ['Plan', isElite ? 'Elite VIP · Annual' : 'Pro VIP · Monthly'],
      ['Start date', formatDate(startDate || new Date())],
      ['Valid until', validUntil ? formatDate(validUntil) : 'Lifetime'],
      ['Order ID', orderId || 'Direct-VIP', true],
      amount === 0 || amount === '0' ? ['Total paid', `${currency} 0 (Admin approved)`] : moneyRow(amount, currency),
    ],
    note: {
      heading: 'Your membership benefits',
      lines: [
        isElite
          ? 'Your profile now has a crimson diamond badge and matching avatar ring. Your reviews also get priority placement.'
          : 'Your golden crown badge and matching avatar ring now appear alongside your profile and reviews.',
        'Your plan also includes priority downloads.',
      ],
    },
    action: { label: 'Browse products', path: '/products' },
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Upper VIP Club Confirmation: ${badgeTitle} Activated [${safeOrderId}]`,
    html: htmlContent,
    emailType: 'VIP Subscription Confirmation'
  });
};

const sendSubscriptionCancellationEmail = async (userEmail, userName, previousPlan, cancelledAt) => {

  const isElite = previousPlan === 'elite' || previousPlan === 'vip_yearly';
  const planTitle = isElite ? 'Elite VIP Plan (Annual)' : 'Pro Member Plan (Monthly)';
  const htmlContent = renderEmail({
    category: 'VIP membership',
    title: 'VIP subscription cancelled',
    preview: 'Your Upper Store account is still active on the standard plan.',
    greeting: greeting(userName, userEmail),
    description: 'Your VIP subscription has been cancelled. You can still sign in and use your Upper Store account.',
    rows: [
      ['Account', userEmail], ['Previous plan', planTitle],
      ['Cancelled on', formatDate(cancelledAt || new Date(), true)], ['Current plan', 'Standard'],
    ],
    note: {
      heading: 'What changes now?',
      lines: ['Standard platform fees apply again. Your VIP badge and avatar ring have been removed, and reviews return to their usual order.'],
    },
    action: { label: 'View VIP plans', path: '/vip-club' },
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Upper VIP Club: Subscription Cancelled [${planTitle}]`,
    html: htmlContent,
    emailType: 'VIP Subscription Cancellation'
  });
};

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

  const safePlan = escapeHtml(planOrItem || 'Upper VIP Membership');
  const safeOrderId = escapeHtml(orderId || 'Direct-Order');
  const htmlContent = renderEmail({
    category: 'Payment review',
    title: 'We couldn’t verify your payment',
    preview: 'Review your transaction details and check your UPI reference number.',
    greeting: greeting(userName, userEmail),
    description: 'We couldn’t match your payment submission to our bank records. Check your receipt before submitting another reference.',
    highlight: { label: 'Reason', value: rejectReason || 'Payment could not be verified in bank records.' },
    rows: [
      ['Account', userEmail], ['Item', planOrItem || 'Upper VIP Membership'],
      ['Order ID', orderId || 'Direct-Order', true], ['UPI reference', utrNumber || 'N/A', true],
      moneyRow(amount, currency, 'Submitted amount'), ['Reviewed on', formatDate(rejectedAt || new Date(), true)],
    ],
    note: {
      heading: 'Check your transaction',
      lines: [
        'Open your UPI app and check whether the transfer succeeded. Confirm the recipient on your receipt is 9692093386@naviaxis (JITENDRA KUMAR MISHRA).',
        'Find the 12-digit UTR on the receipt. If the number above is incorrect, open My Licenses & Subscriptions and submit the correct reference.',
      ],
    },
    action: { label: 'Open Upper Store', path: '' },
  });

  await sendDispatchEmail({
    to: userEmail,
    subject: `Payment Verification Unsuccessful: ${safePlan} [Order: ${safeOrderId}]`,
    html: htmlContent,
    emailType: 'Payment Verification Rejection'
  });
};

const accountNotices = {
  banned: {
    title: 'Your account has been banned',
    status: 'Banned',
    description: 'Upper Store Administrator has banned your account. You can find the reason below.',
    heading: 'How to appeal',
    guidance: 'Open the Contact page, select Appeals, and explain why you believe the decision should be reviewed. Use the email address shown above.',
  },
  unbanned: {
    title: 'Your account access has been restored',
    status: 'Unbanned',
    description: 'Upper Store Administrator has lifted the ban on your account. You can sign in again with your registered email address.',
    heading: 'Ready to return?',
    guidance: 'Open Upper Store and sign in as usual. If you still have trouble accessing your account, contact support.',
  },
  removed: {
    title: 'Your account has been terminated',
    status: 'Removed',
    description: 'Upper Store Administrator has removed your account. You can no longer use this account to access the store.',
    heading: 'Think this was a mistake?',
    guidance: 'Contact Upper Store support with the registered email address and the date above so we can review the removal.',
  },
};

const sendAccountActionEmail = async ({ userEmail, displayName, action, occurredAt, reason }) => {
  const to = userEmail?.trim();
  if (!to || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(to)) {
    return { success: false, skipped: true };
  }
  const notice = accountNotices[action];
  if (!notice) throw new Error('Unsupported account action');
  const html = renderEmail({
    category: 'Account access',
    title: notice.title,
    preview: notice.description,
    greeting: greeting(displayName, to),
    description: notice.description,
    highlight: action === 'banned' ? { label: 'Reason for the ban', value: reason } : null,
    rows: [
      ['Registered email', to],
      ['Account status', notice.status],
      ['Effective date', formatDate(occurredAt, true)],
    ],
    note: { heading: notice.heading, lines: [notice.guidance] },
    action: action === 'unbanned'
      ? { label: 'Open Upper Store', path: '/' }
      : { label: 'Contact support', path: '/contact' },
  });
  return sendDispatchEmail({
    to, html, subject: `Upper Store: ${notice.title}`,
    emailType: 'Account ' + notice.status,
  });
};

const sendSecurityWarningEmail = async ({ to, displayName, threatType, path, occurredAt }) => {
  const html = renderEmail({
    badge: 'Security Warning',
    badgeTone: 'danger',
    title: 'Suspicious Activity Detected on Your Account',
    preview: 'Final warning before automatic account suspension.',
    greeting: greeting(displayName, to),
    description:
      'Our automated security monitor detected suspicious activity originating from your session or IP address that appears to probe or tamper with Upper Store security controls.',
    highlight: { label: 'Detected Activity', value: threatType || 'Suspicious Request' },
    rows: [
      ['Account email', to],
      ['Target path', path || 'Protected endpoint'],
      ['Warning status', '1 of 1 (Final Warning)'],
      ['Detected at', formatDate(occurredAt || new Date().toISOString(), true)],
    ],
    note: {
      heading: 'Immediate Action Required',
      lines: [
        'If this was accidental, please stop using automated scripts, scanners, or unauthorized tools on Upper Store.',
        'Any second detected security violation will result in an immediate automatic account ban and temporary IP block.',
      ],
    },
    action: { label: 'Contact support', path: '/contact' },
  });
  return sendDispatchEmail({
    to,
    html,
    subject: 'Upper Store Security Warning — Final Notice',
    emailType: 'Security Warning',
  });
};

module.exports = {
  sendAccountActionEmail,
  sendWelcomeEmail,
  sendLoginAlertEmail,
  sendLicenseDeliveryEmail,
  sendVipSubscriptionEmail,
  sendSubscriptionCancellationEmail,
  sendPaymentRejectionEmail,
  sendSecurityWarningEmail,
};


