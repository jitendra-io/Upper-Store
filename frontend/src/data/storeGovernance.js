export const STORE_BRAND = {
  name: 'Upper Store',
  legalEntity: 'Upper Store (Independent Digital Software Platform)',
  operatorName: 'Jitendra Kumar Mishra',
  location: 'Odisha, India',
  postalNotice: 'Physical correspondence address available upon valid legal or grievance notice via support@upperstore.dev.',
  tagline: 'Curated desktop and mobile utilities, verified releases, and creator accountability.',
  supportEmail: 'support@upperstore.dev',
  grievanceOfficer: 'Jitendra Kumar Mishra — Grievance & Compliance Officer',
  grievanceEmail: 'support@upperstore.dev',
  grievanceSla: 'Acknowledgment within 24 hours; resolution within 15 business days (urgent malware/copyright takedowns reviewed within 48–72 hours).',
  jurisdiction: 'India',
  lastRevised: 'December 2026',
  policyVersion: 'v2.5',
};

export const UNIFIED_CONSENT = {
  title: 'Upper Store Data Processing Consent Notice',
  subtitle: 'Standardized privacy notice under the Digital Personal Data Protection (DPDP) Act, 2023 and Information Technology Act, 2000.',
  ageConfirmationLabel: 'I confirm that I am 18 years of age or older.',
  userConsentLabel:
    'I have read the Upper Store Data Processing Consent Notice, Privacy Policy, and Terms of Service, and give affirmative consent to process my personal data for authentication, software delivery, licensing, and security.',
  developerConsentLabel:
    'I have read the Upper Store Data Processing Consent Notice, Privacy Policy, and Terms of Service, and give affirmative consent to process my legal name, developer name, username, and 10-digit mobile contact number for developer publishing and platform accountability.',
  downloadConsentLabel:
    'I have read the Upper Store Data Processing Consent Notice and give affirmative consent to process my account details for software downloads, licensing, and security updates.',
  withdrawConfirmMessage:
    'Withdraw Personal Data Consent:\n\nAre you sure you want to withdraw your consent? Under Section 6(4) of the DPDP Act, 2023, withdrawing consent will pause non-essential personal data processing and restrict software downloads and developer publishing until consent is re-granted.\n\nDo you wish to proceed?',
  developerWithdrawConfirmMessage:
    'Withdraw Developer Consent:\n\nAre you sure you want to withdraw your developer consent? In accordance with Section 6(4) of the DPDP Act, 2023, your developer profile will be deregistered and publishing privileges revoked until consent is re-granted.\n\nDo you wish to proceed?',
  clauses: [
    {
      id: 'collected',
      title: '1. Personal Data Collected',
      text: 'Account Email, Display Name, Username, IP address, download timestamps, and support inquiries. For verified Developer Studio accounts, we additionally collect Full Legal Name, Public Developer / Studio Name, and 10-digit Mobile Contact Number.',
    },
    {
      id: 'zero-docs',
      title: '2. Zero Identity Document Policy',
      text: 'Upper Store does not collect, demand, or store government identity cards, Aadhaar numbers, PAN cards, or external identity verification document URLs.',
    },
    {
      id: 'purpose',
      title: '3. Purpose of Processing & No-Sale Pledge',
      text: 'Processed strictly for authentication, software delivery, commercial licensing, cryptographic SHA-256 package integrity, creator attribution, and anti-abuse enforcement. We never sell, rent, or monetize personal data.',
    },
    {
      id: 'rights',
      title: '4. Right to Withdraw Consent & Erasure (DPDP Act 2023)',
      text: 'You may withdraw your consent at any time with the same ease as granting it (via Edit Profile -> Privacy & Data, Account Settings, or Developer Studio), correct inaccurate records, or execute one-click permanent account and data erasure.',
    },
    {
      id: 'grievance',
      title: '5. Grievance Redressal Officer & SLA',
      text: `Grievance Officer: ${STORE_BRAND.grievanceOfficer} (${STORE_BRAND.grievanceEmail}) | ${STORE_BRAND.grievanceSla}`,
    },
  ],
};

export const CORE_GOVERNANCE_CLAUSES = [
  {
    key: 'liability',
    title: '1. User Liability & Zero Misuse Liability',
    body: 'Upper Store, its platform operators, and developers hold zero financial, legal, or monetary liability under any circumstances for any user misuse, modification, misrepresentation, or misleading redistribution of our products or software. You bear 100% full personal, legal, and financial responsibility for your actions, must provide complete explanation for any misleading activity, and may undergo formal legal procedures. Upper Store will not pay compensation or damages for user misuse.',
  },
  {
    key: 'refund',
    title: '2. Verified Monetary & Defect Refund Policy',
    body: 'Upper Store will issue a full refund if a verified monetary error occurs directly from our side, or within 14 calendar days of purchase for paid digital software proven defective or fundamentally non-functional and unresolved by support within 72 hours. Active VIP Club subscriptions (provisioned immediately upon activation) and change-of-mind downloads are non-refundable.',
  },
  {
    key: 'termination',
    title: '3. Account Termination & Suspension Rights',
    body: 'Upper Store reserves the absolute right to suspend or terminate any user account, API access, or download privileges without prior notice if suspicious activity, fabricated UPI UTR references, automated abuse, code of conduct breaches, or platform policy violations are detected.',
  },
];

export const POLICY_DEFINITIONS = {
  store: {
    id: 'store',
    title: 'Store & Refund Policy',
    subtitle: 'Unified rules governing digital product licensing, VIP memberships, delivery, and refunds.',
    sections: [
      {
        title: '1. Digital Product Delivery',
        content: `All digital assets, applications (.apk for Android, .exe for Windows), source code packages, UI kits, and digital bundles downloaded or purchased from Upper Store are fulfilled digitally via instant download links or mirrored through verified GitHub Release endpoints. Upon verified transaction or selection, download access remains available in your Download History and Licenses repository.`,
      },
      {
        title: '2. Refund Eligibility, Timelines & Monetary Error Guarantee',
        content: `${CORE_GOVERNANCE_CLAUSES[1].body}
- Free / Open Source Tier: Offered as-is without financial transaction.
- Paid Digital Software: Eligible for a full refund within 14 calendar days of purchase if proven defective, corrupted, or fundamentally non-functional as advertised and unresolved by support within 72 hours, or if a verified duplicate/erroneous charge occurs from Upper Store's side.
- Non-Refundable Items: Active VIP Club subscriptions (once privileges are provisioned), completed downloads changed for personal preference, and unlisted hardware/OS incompatibility.
- Refund Processing Timeline: Approved refunds are initiated within 3 business days and typically settle within 5–7 business days back to the original payment method (UPI / bank / card).
- Chargebacks & Disputes: Please email ${STORE_BRAND.supportEmail} before filing a bank chargeback so we can resolve billing errors promptly.`,
      },
      {
        title: '3. Licensing & Permitted Usage',
        content: `Purchasing or downloading digital products grants a non-exclusive, non-transferable license according to the product tier:
- Standard Commercial License: Permits use in unlimited personal projects and up to 5 commercial client projects.
- Extended Enterprise License: Permits unlimited commercial applications, SaaS integration, and internal team distribution.
- Resale Restriction: Re-distributing, sub-licensing, or reselling raw source files, design tokens, or standalone binaries on external marketplaces is strictly prohibited.`,
      },
      {
        title: '4. Software Updates & Compatibility',
        content: `Upper Store provides free minor version updates (e.g. v1.x to v1.y) for licensed digital items. Major version upgrades (e.g. v1.x to v2.x) may carry separate upgrade licensing if published as a distinct major release.`,
      },
      {
        title: '5. VIP Memberships, Platform Fees & Subscription Terms',
        content: `Upper Store offers optional VIP Club memberships (Pro VIP and Elite VIP):
- Membership Privileges: Priority download delivery, ₹0 platform fee waiver on free software downloads, verified tier rings, custom @handle modifications, and Developer Studio publishing access (up to 3 products on Pro VIP; unlimited on Elite VIP).
- Billing Cycles & Stacking: Subscriptions run on stackable 30-day (Pro) or 365-day (Elite) cycles from the exact activation timestamp.
- Non-Refundable Activation & Cancellation: Because VIP privileges activate immediately upon confirmation, VIP subscription fees are non-refundable once activated (unless a verified platform billing error occurred). You may cancel any time; active VIP perks remain valid until validUntil, after which the account reverts to the standard free tier.`,
      },
      {
        title: '6. UPI & Manual Transaction Verification (UTR)',
        content: `When paying via UPI QR code or bank transfer:
- 12-Digit UTR Requirement: Buyers must submit an authentic, unique 12-digit Bank Reference Number / UTR generated by their UPI/banking app.
- Verification Window: Manual transactions are audited by administrators within 1 to 24 hours, after which entitlements activate automatically.
- Zero-Tolerance Fraud Enforcement: Submitting fabricated, forged, or recycled UTR references results in immediate permanent account termination without refund or appeal.`,
      },
      {
        title: '7. Tax, GST & Digital Invoicing',
        content: `All paid offerings on Upper Store are displayed transparently in Indian Rupees (INR) unless stated otherwise:
- Digital Confirmation Receipts: Every approved payment, VIP activation, or fee settlement generates a detailed email receipt (plan/item, reference ID, amount, activation and validity dates) sent to the buyer's registered email.
- Tax & GST Compliance: Upper Store operates as an independent platform based in ${STORE_BRAND.location}. Applicable taxes/GST are handled in accordance with Indian tax thresholds; formal GST tax invoices are issued upon registration where legally required.
- Billing & Receipt Requests: For duplicate receipts or billing inquiries, contact ${STORE_BRAND.supportEmail} with your transaction/UTR reference.`,
      },
    ],
  },
  privacy: {
    id: 'privacy',
    title: 'Privacy Policy',
    subtitle: 'Unified data protection, DPDP Act 2023 compliance, and user consent commitments.',
    sections: [
      {
        title: '1. Information We Collect & Unified Consent Notice',
        content: `In accordance with the Digital Personal Data Protection (DPDP) Act, 2023 and the Information Technology Act, 2000:
- ${UNIFIED_CONSENT.clauses[0].title}: ${UNIFIED_CONSENT.clauses[0].text}
- ${UNIFIED_CONSENT.clauses[1].title}: ${UNIFIED_CONSENT.clauses[1].text}
- Private Developer Accountability Vault: Legal names and 10-digit mobile numbers are stored strictly for verified software accountability and are never exposed in public client API responses or search results.`,
      },
      {
        title: '2. How We Store, Secure & Share Data (Third-Party Processors)',
        content: `Your data is processed and protected using encrypted modern cloud infrastructure. Upper Store does not sell personal data, and shares only the minimum required data with these essential service providers:
- Google / Firebase (Authentication & Cloud Firestore): Account sign-in and encrypted database storage (TLS 1.3).
- Cloudflare: DNS, edge caching, SSL/TLS termination, DDoS mitigation, and Email Routing (${STORE_BRAND.supportEmail}).
- Render: Backend API compute and request processing.
- ImageKit CDN: Hosting and optimized delivery of logos, avatars, banners, and screenshots.
- Brevo & Gmail REST API: Transactional emails, payment receipts, security warnings, and account notices.
- GitHub Releases & Hugging Face: External hosting for verified software binaries and release assets.
- Payment Providers (UPI / Razorpay / Stripe, when enabled): Payment processing and verification. Upper Store never stores raw credit/debit card numbers or CVVs on its servers.
- Password Hashing & Isolation: Credentials are hashed via bcrypt, admin access is protected by TOTP 2FA, and support/report/appeal tickets are restricted strictly to authenticated administrators.`,
      },
      {
        title: '3. Cookies & Local Storage Disclosure',
        content: `Upper Store uses browser local storage and essential tokens strictly to maintain authenticated sessions, theme settings, and verified download consent state:
- Essential Session Storage: Tokens such as upper_user_token and upper_user_data required for sign-in, license validation, and consent synchronization.
- No Ad Tracking: We never deploy third-party advertising trackers or cross-site surveillance pixels.`,
      },
      {
        title: '4. Purpose of Processing & No-Sale Pledge',
        content: `${UNIFIED_CONSENT.clauses[2].text} Data is disclosed solely when strictly required by applicable law or to defend platform security against cyber threats.`,
      },
      {
        title: '5. Data Retention & Purge Schedule',
        content: `Personal data is retained only as long as required for active service delivery and legal obligations:
- Support & Contact Tickets: Automatically purged after 180 days of inactivity.
- Download Metrics: Stored as aggregate product counters; diagnostic IP logs are periodically rotated and purged.
- Developer Records: Retained while published releases remain active; expunged within 30 days following developer deregistration or consent withdrawal.
- Account Erasure: Users may permanently erase their entire account and associated data at any time.`,
      },
      {
        title: '6. Enforceable Rights & Consent Withdrawal (DPDP Act 2023)',
        content: `Under the DPDP Act, 2023 and GDPR principles:
- Right to Withdraw Consent (Section 6(4)): ${UNIFIED_CONSENT.clauses[3].text}
- Right to Access & Correction (Sections 11 & 12): Right to inspect, update, and correct personal profile records.
- Right to Erasure (Section 12): One-click account deletion directly from Profile / Account Settings.
- Right of Grievance Redressal (Section 13): Dedicated compliance handling prior to approaching regulatory authorities.
- Right to Nominate (Section 14): Right to designate a nominee to exercise data rights in the event of death or incapacity.`,
      },
      {
        title: '7. Grievance Redressal & Official Support',
        content: `Upper Store provides a single unified channel for all privacy, consent, DMCA, and customer support inquiries:
- Grievance Officer: ${STORE_BRAND.grievanceOfficer}
- Official Email: ${STORE_BRAND.grievanceEmail}
- Jurisdiction / Region: ${STORE_BRAND.location} (${STORE_BRAND.postalNotice})
- Response & Resolution SLA: ${STORE_BRAND.grievanceSla}`,
      },
      {
        title: '8. Platform & Consumer Disclosures',
        content: `- Operating Entity: ${STORE_BRAND.legalEntity}
- Platform Operator: ${STORE_BRAND.operatorName}
- Official Contact Email: ${STORE_BRAND.supportEmail}
- Offerings: Digital Software Applications, Developer Utilities, Commercial Licenses, and VIP Memberships.
- Country of Origin / Region: ${STORE_BRAND.location}.
- Pricing Transparency: All fees and product prices are displayed upfront with zero hidden charges.`,
      },
    ],
  },
  terms: {
    id: 'terms',
    title: 'Terms of Service',
    subtitle: 'Binding terms governing access, software usage, licensing, and platform safety on Upper Store.',
    sections: [
      {
        title: '1. Acceptance of Terms & 18+ Eligibility',
        content: `By registering, signing in, downloading software, or using any Upper Store service, you confirm that you are at least 18 years of age (or have valid legal parental consent where permitted by law) and agree to be bound by these unified Terms of Service and Privacy Policy.`,
      },
      {
        title: '2. User Misuse & Zero Financial Liability Shield',
        content: `${CORE_GOVERNANCE_CLAUSES[0].body}`,
      },
      {
        title: '3. Verified Monetary & Defect Refund Policy',
        content: `${CORE_GOVERNANCE_CLAUSES[1].body}`,
      },
      {
        title: '4. Account Termination & Suspension Rights',
        content: `${CORE_GOVERNANCE_CLAUSES[2].body}`,
      },
      {
        title: '5. Software Integrity & SHA-256 Verification',
        content: `Every software release (.apk, .exe, .zip) distributed through Upper Store includes a cryptographic SHA-256 checksum. Users are advised to compare the displayed SHA-256 checksum before executing any binary. Upper Store disclaims liability for files modified or redistributed by unauthorized third-party mirrors.`,
      },
      {
        title: '6. Statutory "AS-IS" Warranty Disclaimer',
        content: `TO THE MAXIMUM EXTENT PERMITTED BY LAW, ALL SOFTWARE, UTILITIES, AND SERVICES ARE PROVIDED "AS IS" AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT.`,
      },
      {
        title: '7. Aggregate Liability Cap',
        content: `IN NO EVENT SHALL UPPER STORE, ITS OPERATORS, OR DEVELOPERS BE LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES. TOTAL AGGREGATE LIABILITY ARISING UNDER THESE TERMS SHALL NOT EXCEED THE AMOUNT ACTUALLY PAID BY YOU TO UPPER STORE IN THE TWELVE (12) MONTHS PRECEDING THE CLAIM, OR FIFTY US DOLLARS ($50 USD), WHICHEVER IS LESS.`,
      },
      {
        title: '8. Intermediary Safe-Harbor, DMCA Copyright & Malware Takedown SLA',
        content: `Upper Store acts as an intermediary platform hosting curated and third-party developer listings. You may report infringing, fraudulent, or unsafe software directly via the in-app "Report product" button on any product page or by emailing ${STORE_BRAND.supportEmail}.
- Copyright / IP Notices: Include (1) identification of the copyrighted work, (2) exact URL/product title, (3) your full legal name, organization, and email, (4) a good-faith statement of unauthorized use, and (5) a declaration under penalty of perjury of accuracy and authority.
- Fast Takedown SLA: Active malware/security risk reports are prioritized for review within 24–48 hours; valid DMCA/copyright and policy notices are processed within 48–72 business hours. Listings under investigation may be temporarily disabled while reviewed.`,
      },
      {
        title: '9. Custom Usernames (@handle) & Annual Quotas',
        content: `VIP Club members may customize their public @handle subject to:
- Rolling Quota: Maximum two (2) username changes per 365-day rolling period.
- Prohibition on Squatting & Impersonation: Claiming handles that impersonate Upper Store official accounts, trademarks, or public figures is prohibited. Upper Store reserves the right to reclaim infringing handles without compensation.`,
      },
      {
        title: '10. Governing Law & Jurisdiction',
        content: `These Terms and all Upper Store Policies are governed by the laws of ${STORE_BRAND.jurisdiction}. Any dispute arising from platform usage is subject to the exclusive jurisdiction of competent courts in ${STORE_BRAND.jurisdiction}.`,
      },
    ],
  },
  conduct: {
    id: 'conduct',
    title: 'Code of Conduct',
    subtitle: 'Community standards, security scanning, and ethical developer guidelines.',
    sections: [
      {
        title: '1. Ethical Usage & Developer Integrity',
        content: `Users and developers must maintain high technical integrity. Reverse engineering software for unauthorized redistribution, or bundling trojans, keyloggers, spyware, unauthorized scrapers, or crypto-miners into any package is strictly prohibited.`,
      },
      {
        title: '2. Anti-Piracy & Official Distribution Channels',
        content: `Packages listed on Upper Store may only be downloaded via official Upper Store endpoints and verified release mirrors. Unauthorized mirroring, re-uploading commercial packages, or stripping license protections results in permanent account ban.`,
      },
      {
        title: '3. Community Respect & Zero Harassment',
        content: `Harassment, hate speech, spam reviews, defamation, or abusive communications toward developers, community members, or support personnel will result in immediate account suspension.`,
      },
      {
        title: '4. Ban Enforcement & Appeal Review Process',
        content: `Accounts violating platform governance are restricted from downloading software, publishing releases, and posting reviews. Suspended users may submit one ban appeal every 7 calendar days via the Contact page; all appeals are reviewed by human administrators within 5 business days.`,
      },
      {
        title: '5. Responsible Vulnerability Disclosure',
        content: `If you identify a security vulnerability in Upper Store APIs, authentication, or distribution pipelines, report it responsibly to ${STORE_BRAND.supportEmail} rather than exploiting or disclosing it publicly prior to remediation.`,
      },
      {
        title: '6. Pre-Flight Security Audit & VirusTotal Standards',
        content: `All software binaries published in Developer Studio must pass pre-flight cryptographic integrity verification and multi-engine VirusTotal scanning. Deceptive changelogs, disguised binaries, or bait-and-switch updates result in permanent developer ban and catalog removal.`,
      },
    ],
  },
};
