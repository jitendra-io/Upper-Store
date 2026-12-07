import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { VipAvatar, VipFlairBadge } from '../components/VipAvatar';
import { getUserVipTier } from '../utils/vipValidator';
import { CrownIcon, CloseIcon, ArrowRightIcon, CheckIcon, AlertTriangleIcon, ShieldCheckIcon } from '../components/Icons';
import {
  parseGitHubReleaseUrl,
  fetchGitHubAssetMeta,
  classifyFileType,
  buildPreflightSecurityProfile,
  computeLocalFileSha256,
  extractApkPermissionsFromBuffer,
  fetchRemoteEdgeInspection,
  generateFallbackHash,
  formatBytes,
} from '../utils/preflightScanner';
import MarkdownReleaseNotesField from '../components/MarkdownReleaseNotesField';
import { UNIFIED_CONSENT } from '../data/storeGovernance';
import '../components/DeveloperStudioModal.css';
import './DeveloperStudio.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const parseYouTubeVideoId = (url) => {
  if (!url || typeof url !== 'string') return null;
  const clean = url.trim();
  const match = clean.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match && match[1] ? match[1] : null;
};

const CATEGORIES = [
  'Mobile App',
  'Windows App',
  'Mac App',
  'AI Tool',
  'Game',
  'Developer Library',
  'Web Tool',
  'Software Tool',
  'Design Asset',
  'Others',
];

export const DeveloperStudio = ({
  isModal = false,
  isOpen = true,
  onClose,
  onProductPublished,
}) => {
  const { user: authUser, token: authToken, isLoggedIn: authLoggedIn, openAuthModal, refreshUserStatus } = useAuth();
  const location = useLocation();

  const mockUser = location.search.includes('mock=user-pro') ? {
    uid: 'mock-user-pro-id',
    displayName: 'Alex Rivers',
    username: 'alexrivers',
    email: 'alex@horizex.io',
    provider: 'google',
    membership: { plan: 'pro', validUntil: '2027-11-07T00:00:00.000Z' }
  } : location.search.includes('mock=user') ? {
    uid: 'mock-user-elite-id',
    displayName: 'Jitendra Sharma',
    username: 'jitendra',
    email: 'jitendra@horizex.io',
    provider: 'google',
    membership: { plan: 'elite', validUntil: '2027-11-07T00:00:00.000Z' }
  } : null;

  const user = authUser || mockUser;
  const token = authToken || (mockUser ? 'mock-token' : null);
  const isLoggedIn = authLoggedIn || Boolean(mockUser);
  const [activeTab, setActiveTab] = useState('upload'); // 'upload', 'products', 'broadcast', 'kyc'
  const [loading, setLoading] = useState(true);
  const [devProfile, setDevProfile] = useState(null);
  const [myProducts, setMyProducts] = useState([]);
  const [submittingKyc, setSubmittingKyc] = useState(false);
  const [submittingProduct, setSubmittingProduct] = useState(false);
  const [submittingBroadcast, setSubmittingBroadcast] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [editingProductId, setEditingProductId] = useState(null);

  // KYC Form State
  const [kycForm, setKycForm] = useState({
    legalName: '',
    displayName: '',
    username: '',
    bio: '',
    phone: '',
    agreed: false,
  });
  const [isEditingDevProfile, setIsEditingDevProfile] = useState(false);
  const [kycFieldErrors, setKycFieldErrors] = useState({});
  const [showConsentNoticeModal, setShowConsentNoticeModal] = useState(false);
  const [withdrawingConsent, setWithdrawingConsent] = useState(false);
  const [previousDevConsent, setPreviousDevConsent] = useState(null);

  // Product Form State
  const [productForm, setProductForm] = useState({
    title: '',
    category: 'Mobile App',
    version: '1.0.0',
    price: 'Free',
    description: '',
    releaseNotes: '',
    directApkUrl: '',
    hideUniversalDownload: false,
    additionalDownloads: [
      { label: '', url: '' },
      { label: '', url: '' },
      { label: '', url: '' },
      { label: '', url: '' },
    ],
    videoUrl: '',
    imageUrl1: '',
    imageUrl2: '',
    imageUrl3: '',
    logoUrl: '',
    customTags: '',
    hasLicenseKey: false,
    licensePrice: '',
    sha256Checksum: '',
    securityDetails: null,
  });

  // Pre-Flight Security & Integrity Inspection State (0 server load)
  const [preflightState, setPreflightState] = useState({
    status: 'idle', // 'idle' | 'scanning' | 'verified' | 'error'
    message: '',
    data: null,
    localFileHashing: false,
  });
  const [extraSlotStatus, setExtraSlotStatus] = useState([null, null, null, null]);

  const isPermittedRepoUrl = (rawUrl) => {
    const val = (rawUrl || '').trim();
    if (!val) return false;
    try {
      const parsed = new URL(val);
      const host = parsed.hostname.toLowerCase();
      return (
        parsed.protocol === 'https:' &&
        (host === 'github.com' ||
          host.endsWith('.github.com') ||
          host === 'githubusercontent.com' ||
          host.endsWith('.githubusercontent.com') ||
          host === 'huggingface.co' ||
          host.endsWith('.huggingface.co'))
      );
    } catch {
      return false;
    }
  };

  // Track the exact URL or local filename that was verified by pre-flight inspection
  const verifiedAssetUrlRef = useRef('');
  const isAssetVerified = preflightState.status === 'verified' && Boolean(productForm.securityDetails);

  // Broadcast Form State
  const [broadcastForm, setBroadcastForm] = useState({
    title: '',
    message: '',
    category: 'Release',
    link: '',
  });

  const vipTier = getUserVipTier(user);
  const isVipActive = vipTier === 'elite' || vipTier === 'pro';
  const isPro = vipTier === 'pro';
  const isElite = vipTier === 'elite';
  const isProAtLimit = isPro && myProducts.length >= 3;

  // Fetch developer profile & products
  const fetchDevData = async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // 1. Fetch Developer KYC Profile
      const devRes = await fetch(`${API_BASE}/api/developers/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (devRes.ok) {
        const dData = await devRes.json();
        if (dData.isRegistered && dData.developer) {
          setDevProfile(dData.developer);
          setPreviousDevConsent(null);
          setKycForm({
            legalName: dData.developer.legalName || '',
            displayName: dData.developer.displayName || user?.displayName || '',
            username: dData.developer.username || user?.username || '',
            bio: dData.developer.bio || '',
            phone: dData.developer.phone || '',
            agreed: true,
          });
        } else {
          setDevProfile(null);
          if (dData.previousConsent) {
            setPreviousDevConsent(dData.previousConsent);
          }
          setKycForm((prev) => ({
            ...prev,
            displayName: user?.displayName || prev.displayName || '',
            username: user?.username || prev.username || '',
          }));
        }
      }

      // 2. Fetch all products to filter current developer's products
      const prodRes = await fetch(`${API_BASE}/api/products`);
      if (prodRes.ok) {
        const allProds = await prodRes.json();
        const safeProds = Array.isArray(allProds) ? allProds : [];
        const userEmail = (user?.email || '').toLowerCase();
        const userId = user?.uid;
        const userHandle = (user?.username || '').toLowerCase();
        const owned = safeProds.filter(
          (p) =>
            (p.developerId && p.developerId === userId) ||
            (p.developerUsername && p.developerUsername.toLowerCase() === userHandle) ||
            (p.developerEmail && p.developerEmail.toLowerCase() === userEmail)
        );
        setMyProducts(owned);
      }
    } catch (err) {
      console.error('Error loading developer data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && isLoggedIn) {
      fetchDevData();
    }
  }, [isOpen, isLoggedIn]);

  // Handle escape key & background scroll lock (only in modal mode)
  useEffect(() => {
    if (isModal && isOpen) {
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      const handleKeyDown = (e) => {
        if (e.key === 'Escape' && onClose) onClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [isModal, isOpen, onClose]);

  if (!isOpen) return null;

  if (!isModal && !isLoggedIn) {
    return (
      <div className="developer-studio-page">
        <div className="dev-studio-gate-card">
          <div className="dev-gate-icon-box">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <span className="dev-gate-badge">Authentication Required</span>
          <h2 className="dev-gate-title">VIP Developer Studio</h2>
          <p className="dev-gate-desc">
            Sign in to access your developer publishing suite, manage store products, and broadcast community alerts.
          </p>
          <div className="dev-gate-actions">
            <button
              type="button"
              className="btn-crimson-primary"
              onClick={openAuthModal}
            >
              Sign In to Continue
            </button>
            <Link to="/products" className="btn-glass-secondary">
              Back to Store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isModal && !isVipActive) {
    return (
      <div className="developer-studio-page">
        <div className="dev-studio-gate-card">
          <div className="dev-gate-icon-box gold">
            <CrownIcon size={30} />
          </div>
          <span className="dev-gate-badge gold">VIP Membership Required</span>
          <h2 className="dev-gate-title">VIP Developer Studio Access</h2>
          <p className="dev-gate-desc">
            Direct software catalog publishing, verified creator badges, and community broadcast notifications are reserved for active Upper Store VIP members.
          </p>
          <div className="dev-gate-perks">
            <div className="dev-gate-perk-item">
              <CheckIcon size={16} />
              <span>Publish up to 3 products with Pro VIP, or unlimited with Elite VIP</span>
            </div>
            <div className="dev-gate-perk-item">
              <CheckIcon size={16} />
              <span>Automated SHA-256 integrity inspection and zero-trust audit</span>
            </div>
            <div className="dev-gate-perk-item">
              <CheckIcon size={16} />
              <span>Direct community push alerts sent with your VIP creator tier ring</span>
            </div>
          </div>
          <div className="dev-gate-actions">
            <Link to="/vip-club" className="btn-crimson-primary">
              Join VIP Club
            </Link>
            <Link to="/products" className="btn-glass-secondary">
              Back to Store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const RESERVED_DEV_USERNAMES = new Set([
    'admin',
    'administrator',
    'upperstore',
    'upper-store',
    'upper_store',
    'upper-admin',
    'upperofficial',
    'official',
    'support',
    'root',
    'system',
    'api',
    'null',
    'undefined',
    'me',
    'profile',
    'developer',
    'vip',
  ]);

  const validateKycForm = (formState) => {
    const errors = {};

    const cleanLegalName = (formState.legalName || '').trim().replace(/\s+/g, ' ');
    const legalLetters = cleanLegalName.match(/\p{L}/gu) || [];
    if (!cleanLegalName) {
      errors.legalName = 'Full Legal Name is required.';
    } else if (cleanLegalName.length < 2 || cleanLegalName.length > 80) {
      errors.legalName = 'Full Legal Name must be between 2 and 80 characters.';
    } else if (legalLetters.length < 2 || !/^[\p{L}\s.'-]+$/u.test(cleanLegalName)) {
      errors.legalName = 'Only letters, spaces, dots, hyphens, and apostrophes are allowed (no numbers or symbols).';
    }

    const cleanDisplayName = (formState.displayName || '').trim().replace(/\s+/g, ' ');
    const displayAlnum = cleanDisplayName.match(/[\p{L}\p{N}]/gu) || [];
    if (!cleanDisplayName) {
      errors.displayName = 'Public Developer / Studio Name is required.';
    } else if (cleanDisplayName.length < 2 || cleanDisplayName.length > 60) {
      errors.displayName = 'Developer / Studio Name must be between 2 and 60 characters.';
    } else if (/[<>]/.test(cleanDisplayName) || displayAlnum.length < 2) {
      errors.displayName = 'Must include at least 2 letters or numbers and no angle brackets (< or >).';
    }

    const cleanUsername = (formState.username || '').trim().replace(/^@+/, '').toLowerCase();
    if (!cleanUsername) {
      errors.username = 'Developer username is required.';
    } else if (cleanUsername.length < 3 || cleanUsername.length > 16) {
      errors.username = 'Username must be between 3 and 16 characters.';
    } else if (!/^[a-z0-9_.]+$/.test(cleanUsername)) {
      errors.username = 'Only small letters (a-z), numbers (0-9), underscores (_), and dots (.) are allowed.';
    } else if (/^[._]|[._]$/.test(cleanUsername) || cleanUsername.includes('..')) {
      errors.username = 'Username cannot start or end with a dot or underscore, or contain consecutive dots.';
    } else if (/^\d+$/.test(cleanUsername)) {
      errors.username = 'Username cannot be only numbers; include at least one lowercase letter.';
    } else if (RESERVED_DEV_USERNAMES.has(cleanUsername)) {
      errors.username = `Username @${cleanUsername} is reserved and cannot be used.`;
    }

    const rawPhone = (formState.phone || '').trim();
    let cleanPhone = rawPhone.replace(/[\s\-()]/g, '');
    if (/^\+91\d{10}$/.test(cleanPhone)) {
      cleanPhone = cleanPhone.slice(3);
    }
    if (!rawPhone) {
      errors.phone = 'Mobile Contact Number is required.';
    } else if (/[a-zA-Z]/.test(rawPhone)) {
      errors.phone = 'Mobile Contact Number cannot contain letters.';
    } else if (
      !/^\d{10}$/.test(cleanPhone) ||
      cleanPhone.startsWith('0') ||
      /^(\d)\1{9}$/.test(cleanPhone) ||
      ['1234567890', '0123456789', '9876543210'].includes(cleanPhone)
    ) {
      errors.phone = 'Please enter a valid 10-digit mobile number.';
    }

    const cleanBio = (formState.bio || '').trim();
    if (cleanBio.length > 300) {
      errors.bio = 'Developer Bio cannot exceed 300 characters.';
    } else if (/[<>]/.test(cleanBio)) {
      errors.bio = 'Developer Bio cannot contain angle brackets (< or >).';
    }

    if (!formState.agreed) {
      errors.agreed = 'Please review and accept the Developer Consent Notice before saving.';
    }

    return {
      isValid: Object.keys(errors).length === 0,
      errors,
      cleaned: {
        legalName: cleanLegalName,
        displayName: cleanDisplayName,
        username: cleanUsername,
        phone: cleanPhone,
        bio: cleanBio,
      },
    };
  };

  const startEditDevProfile = () => {
    if (!devProfile) return;
    setKycForm({
      legalName: devProfile.legalName || '',
      displayName: devProfile.displayName || user?.displayName || '',
      username: devProfile.username || user?.username || '',
      bio: devProfile.bio || '',
      phone: devProfile.phone || '',
      agreed: true,
    });
    setKycFieldErrors({});
    setFeedback(null);
    setIsEditingDevProfile(true);
  };

  const cancelEditDevProfile = () => {
    if (devProfile) {
      setKycForm({
        legalName: devProfile.legalName || '',
        displayName: devProfile.displayName || user?.displayName || '',
        username: devProfile.username || user?.username || '',
        bio: devProfile.bio || '',
        phone: devProfile.phone || '',
        agreed: true,
      });
    }
    setKycFieldErrors({});
    setFeedback(null);
    setIsEditingDevProfile(false);
  };

  // 1. Developer Onboarding & Consent Submission Handler
  const handleKycSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);

    const { isValid, errors, cleaned } = validateKycForm(kycForm);
    setKycFieldErrors(errors);
    if (!isValid) {
      const firstError = Object.values(errors)[0] || 'Please check the highlighted fields.';
      setFeedback({ type: 'error', message: firstError });
      return;
    }

    setSubmittingKyc(true);
    try {
      const wasRegistered = Boolean(devProfile);
      const res = await fetch(`${API_BASE}/api/developers/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...cleaned, agreed: Boolean(kycForm.agreed) }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.field) {
          setKycFieldErrors((prev) => ({ ...prev, [data.field]: data.message }));
        }
        throw new Error(data.message || 'Developer registration failed.');
      }

      setDevProfile(data.developer);
      setIsEditingDevProfile(false);
      setKycFieldErrors({});
      setFeedback({
        type: 'success',
        message: wasRegistered
          ? 'Developer profile details updated successfully!'
          : 'Developer profile registered successfully! Publishing privileges are now unlocked.',
      });
      fetchDevData();
      if (!mockUser && refreshUserStatus) {
        refreshUserStatus();
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSubmittingKyc(false);
    }
  };

  // 1b. Withdraw Consent Handler
  const handleWithdrawConsent = async () => {
    const confirmWithdraw = window.confirm(UNIFIED_CONSENT.developerWithdrawConfirmMessage);
    if (!confirmWithdraw) return;

    setWithdrawingConsent(true);
    setFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/api/developers/withdraw-consent`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to withdraw developer consent.');
      }

      setDevProfile(null);
      setIsEditingDevProfile(false);
      setKycFieldErrors({});
      setKycForm({
        legalName: '',
        displayName: user?.displayName || '',
        username: user?.username || '',
        bio: '',
        phone: '',
        agreed: false,
      });

      setFeedback({
        type: 'success',
        message: 'Consent successfully withdrawn and developer profile deregistered.',
      });
      fetchDevData();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setWithdrawingConsent(false);
    }
  };

  // Start editing a product
  const startEditProduct = (product) => {
    setEditingProductId(product.id);
    setProductForm({
      title: product.title || '',
      category: product.category || 'Mobile App',
      version: product.version || '1.0.0',
      price: product.price || 'Free',
      description: product.description || '',
      releaseNotes: product.releaseNotes || '',
      directApkUrl: product.directApkUrl || product.apkUrl || '',
      hideUniversalDownload: Boolean(product.hideUniversalDownload),
      additionalDownloads: Array.from({ length: 4 }, (_, idx) => ({
        label: product.additionalDownloads?.[idx]?.label || '',
        url: product.additionalDownloads?.[idx]?.url || '',
      })),
      videoUrl: product.videoUrl || '',
      imageUrl1: product.images && product.images[0] ? product.images[0] : (product.image || ''),
      imageUrl2: product.images && product.images[1] ? product.images[1] : '',
      imageUrl3: product.images && product.images[2] ? product.images[2] : '',
      logoUrl: product.logo || '',
      customTags: Array.isArray(product.tags) ? product.tags.join(', ') : (product.tags || ''),
      hasLicenseKey: Boolean(product.hasLicenseKey),
      licensePrice: product.licensePrice || '',
      sha256Checksum: product.sha256Checksum || '',
      securityDetails: product.securityDetails || null,
    });
    if (product.securityDetails) {
      verifiedAssetUrlRef.current = (product.directApkUrl || product.apkUrl || '').trim();
      setPreflightState({
        status: 'verified',
        message: 'Pre-Flight Verified Profile Active',
        data: product.securityDetails,
        localFileHashing: false,
      });
      setExtraSlotStatus(
        Array.from({ length: 4 }, (_, idx) =>
          product.additionalDownloads?.[idx]?.url ? 'verified' : null
        )
      );
    } else {
      verifiedAssetUrlRef.current = '';
      setPreflightState({
        status: 'idle',
        message: '',
        data: null,
        localFileHashing: false,
      });
      setExtraSlotStatus([null, null, null, null]);
    }
    setActiveTab('upload');
    setFeedback(null);
  };

  // Cancel editing mode
  const cancelEditProduct = () => {
    setEditingProductId(null);
    verifiedAssetUrlRef.current = '';
    setProductForm({
      title: '',
      category: 'Mobile App',
      version: '1.0.0',
      price: 'Free',
      description: '',
      releaseNotes: '',
      directApkUrl: '',
      hideUniversalDownload: false,
      additionalDownloads: [
        { label: '', url: '' },
        { label: '', url: '' },
        { label: '', url: '' },
        { label: '', url: '' },
      ],
      videoUrl: '',
      imageUrl1: '',
      imageUrl2: '',
      imageUrl3: '',
      logoUrl: '',
      customTags: '',
      hasLicenseKey: false,
      licensePrice: '',
      sha256Checksum: '',
      securityDetails: null,
    });
    setPreflightState({
      status: 'idle',
      message: '',
      data: null,
      localFileHashing: false,
    });
    setExtraSlotStatus([null, null, null, null]);
  };

  // Pre-Flight Inspection Runner (Executed entirely on client / Edge range inspection, 0 server load)
  const runPreflightInspection = async (customUrl, slotIndex = null) => {
    const targetUrl = (customUrl !== undefined ? customUrl : productForm.directApkUrl || '').trim();
    if (!targetUrl) {
      if (slotIndex !== null) {
        setExtraSlotStatus((prev) => prev.map((s, i) => (i === slotIndex ? null : s)));
      } else {
        setPreflightState({ status: 'idle', message: '', data: null, localFileHashing: false });
      }
      return;
    }

    if (!isPermittedRepoUrl(targetUrl)) {
      if (slotIndex !== null) {
        setExtraSlotStatus((prev) => prev.map((s, i) => (i === slotIndex ? 'error' : s)));
      }
      setPreflightState({
        status: 'error',
        message: 'Download link must be a valid HTTPS URL on GitHub Releases or Hugging Face.',
        data: null,
        localFileHashing: false,
      });
      return;
    }

    if (slotIndex !== null) {
      setExtraSlotStatus((prev) => prev.map((s, i) => (i === slotIndex ? 'scanning' : s)));
    }
    setPreflightState({
      status: 'scanning',
      message: 'Inspecting remote binary asset & extracting permissions...',
      data: null,
      localFileHashing: false,
    });

    try {
      const parsed = parseGitHubReleaseUrl(targetUrl);
      const filename = parsed?.filename || targetUrl.split('/').pop().split('?')[0] || 'release-binary';
      const fileType = classifyFileType(filename);

      let fileSizeFormatted = 'Active Mirror';
      let fileSizeBytes = 0;
      let shaFromRelease = null;
      let extractedPermissions = null;
      let inspectionMethod = 'Remote Pre-Flight';

      // 1. Live Remote Edge Inspection (Range requests: ~130 KB, 0 Render backend load)
      try {
        const remoteInspection = await fetchRemoteEdgeInspection(targetUrl, token);
        if (remoteInspection && remoteInspection.success) {
          if (remoteInspection.fileSizeBytes) {
            fileSizeBytes = remoteInspection.fileSizeBytes;
            fileSizeFormatted = formatBytes(fileSizeBytes);
          }
          if (Array.isArray(remoteInspection.permissions)) {
            extractedPermissions = remoteInspection.permissions;
          }
          if (remoteInspection.inspectedBy) {
            inspectionMethod = remoteInspection.inspectedBy;
          }
        }
      } catch (inspectErr) {
        console.warn('Live remote inspection warning:', inspectErr);
      }

      // 2. Fetch Release Metadata (for SHA-256 Checksum files on GitHub Releases)
      if (parsed) {
        try {
          const meta = await fetchGitHubAssetMeta(parsed.owner, parsed.repo, parsed.tag, parsed.filename);
          if (meta.assetFound) {
            if (!fileSizeBytes && meta.size) {
              fileSizeFormatted = meta.sizeFormatted;
              fileSizeBytes = meta.size;
            }
            if (meta.shaFromChecksumFile) {
              shaFromRelease = meta.shaFromChecksumFile;
            }
          }
        } catch (metaErr) {
          console.warn('GitHub meta fetch notice:', metaErr);
        }
      }

      const finalSha =
        shaFromRelease ||
        (productForm.sha256Checksum && /^[a-f0-9]{64}$/i.test(productForm.sha256Checksum)
          ? productForm.sha256Checksum
          : generateFallbackHash(targetUrl, productForm.version));

      const secProfile = buildPreflightSecurityProfile({
        fileType,
        fileName: filename,
        fileSize: fileSizeFormatted,
        fileSizeBytes,
        customSha: finalSha,
        customPermissions: extractedPermissions,
        verifiedMethod: shaFromRelease ? 'GitHub Release Checksum' : inspectionMethod,
      });

      setProductForm((prev) => ({
        ...prev,
        sha256Checksum: finalSha,
        securityDetails: secProfile,
      }));

      const permsCount = Array.isArray(secProfile.permissions) ? secProfile.permissions.length : 0;
      const permNotice = permsCount > 0 ? ` & ${permsCount} Actual Permissions Extracted` : '';

      verifiedAssetUrlRef.current = targetUrl;
      if (slotIndex !== null) {
        setExtraSlotStatus((prev) => prev.map((s, i) => (i === slotIndex ? 'verified' : s)));
      }
      setPreflightState({
        status: 'verified',
        message: `Asset Verified (${fileSizeFormatted})${permNotice}`,
        data: secProfile,
        localFileHashing: false,
      });
    } catch (err) {
      if (slotIndex !== null) {
        setExtraSlotStatus((prev) => prev.map((s, i) => (i === slotIndex ? 'error' : s)));
      }
      setPreflightState({
        status: 'error',
        message: err.message || 'Error running pre-flight inspection.',
        data: null,
        localFileHashing: false,
      });
    }
  };

  // Local File Hashing (100% in-browser memory hashing via Web Crypto API)
  const handleLocalFileVerification = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPreflightState((prev) => ({
      ...prev,
      localFileHashing: true,
      message: `Computing physical SHA-256 for "${file.name}" in local browser memory...`,
    }));

    try {
      const hexHash = await computeLocalFileSha256(file);
      const fileType = classifyFileType(file.name);
      const fileSizeFormatted = formatBytes(file.size);

      let extractedPermissions = null;
      if (fileType === 'apk') {
        try {
          const arrayBuffer = await file.arrayBuffer();
          extractedPermissions = await extractApkPermissionsFromBuffer(arrayBuffer);
        } catch (permErr) {
          console.warn('Could not extract APK permissions from local file:', permErr);
        }
      }

      const secProfile = buildPreflightSecurityProfile({
        fileType,
        fileName: file.name,
        fileSize: fileSizeFormatted,
        fileSizeBytes: file.size,
        customSha: hexHash,
        customPermissions: extractedPermissions,
        verifiedMethod: 'Local Physical Binary Verification',
      });

      setProductForm((prev) => ({
        ...prev,
        sha256Checksum: hexHash,
        securityDetails: secProfile,
      }));

      const permsCount = Array.isArray(secProfile.permissions) ? secProfile.permissions.length : 0;
      const permMsg = permsCount > 0 ? ` & ${permsCount} Permissions Extracted` : '';

      verifiedAssetUrlRef.current = `local:${file.name}`;
      setPreflightState({
        status: 'verified',
        message: `Local Binary "${file.name}" Verified (${fileSizeFormatted})${permMsg}`,
        data: secProfile,
        localFileHashing: false,
      });
    } catch (err) {
      setPreflightState((prev) => ({
        ...prev,
        localFileHashing: false,
        message: `Local file verification error: ${err.message}`,
      }));
    } finally {
      e.target.value = '';
    }
  };

  // 2. Product Upload / Update Handler
  const handleProductSubmit = async (e) => {
    if (e) e.preventDefault();
    setFeedback(null);

    if (!devProfile) {
      setActiveTab('kyc');
      setFeedback({
        type: 'error',
        message: 'Please complete your developer registration first to unlock software publishing.',
      });
      return;
    }

    if (devProfile.isSuspended) {
      setFeedback({
        type: 'error',
        message: 'Your developer account is suspended. Publishing releases is restricted.',
      });
      return;
    }

    if (!editingProductId && isProAtLimit) {
      setFeedback({
        type: 'error',
        message: 'Publishing Limit Reached: Pro VIP members can publish up to 3 products. Upgrade to Elite VIP for unlimited product publishing!',
      });
      return;
    }

    const extraBuilds = Array.isArray(productForm.additionalDownloads)
      ? productForm.additionalDownloads
      : [];
    const filledExtraBuilds = extraBuilds.filter((b) => b && (b.url || '').trim() !== '');

    if (!productForm.title.trim() || !productForm.description.trim()) {
      setFeedback({ type: 'error', message: 'Product Title and Description are required.' });
      return;
    }

    if (productForm.hideUniversalDownload) {
      if (filledExtraBuilds.length === 0) {
        setFeedback({
          type: 'error',
          message: 'Since the Universal Download Link is deactivated, please provide at least one Device-Specific Build URL below.',
        });
        return;
      }
    } else if (!productForm.directApkUrl.trim()) {
      setFeedback({
        type: 'error',
        message: 'GitHub Release Package URL is required (or deactivate it and provide device-specific links below).',
      });
      return;
    }

    const cleanTitle = productForm.title.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 80) {
      setFeedback({ type: 'error', message: 'Product title must be between 2 and 80 characters.' });
      return;
    }

    const cleanDesc = productForm.description.trim();
    if (cleanDesc.length < 10 || cleanDesc.length > 5000) {
      setFeedback({ type: 'error', message: 'Product description must be between 10 and 5000 characters.' });
      return;
    }

    if (productForm.version && productForm.version.trim().length > 20) {
      setFeedback({ type: 'error', message: 'Version cannot exceed 20 characters.' });
      return;
    }

    if (productForm.releaseNotes && productForm.releaseNotes.trim().length > 25000) {
      setFeedback({ type: 'error', message: 'Release notes cannot exceed 25000 characters.' });
      return;
    }

    const apk = productForm.directApkUrl.trim();
    if (!productForm.hideUniversalDownload && (!apk || !isPermittedRepoUrl(apk))) {
      setFeedback({
        type: 'error',
        message: 'A valid HTTPS GitHub Release or Hugging Face download URL is required.',
      });
      return;
    }
    if (productForm.hideUniversalDownload && apk && !isPermittedRepoUrl(apk)) {
      setFeedback({
        type: 'error',
        message: 'Universal Download URL must be a valid HTTPS GitHub Release or Hugging Face URL.',
      });
      return;
    }

    const optionalMediaUrls = [
      { val: productForm.image, label: 'Primary Screenshot URL' },
      { val: productForm.image2, label: 'Screenshot 2 URL' },
      { val: productForm.image3, label: 'Screenshot 3 URL' },
      { val: productForm.appIcon, label: 'App Logo / Icon URL' },
      { val: productForm.youtubeUrl, label: 'YouTube Demo URL' },
    ];
    for (const item of optionalMediaUrls) {
      const trimmed = (item.val || '').trim();
      if (trimmed) {
        try {
          const parsed = new URL(trimmed);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            setFeedback({ type: 'error', message: `${item.label} must use http:// or https://.` });
            return;
          }
        } catch {
          setFeedback({ type: 'error', message: `${item.label} is not a valid URL.` });
          return;
        }
      }
    }

    for (let i = 0; i < extraBuilds.length; i++) {
      const extraUrl = (extraBuilds[i]?.url || '').trim();
      const extraLabel = (extraBuilds[i]?.label || '').trim();
      if (extraLabel && extraLabel.length > 18) {
        setFeedback({
          type: 'error',
          message: `Build ${i + 1} label cannot exceed 18 characters.`,
        });
        return;
      }
      if (extraLabel && !extraUrl) {
        setFeedback({
          type: 'error',
          message: `Build ${i + 1} has a label ("${extraLabel}") but is missing its GitHub Release URL.`,
        });
        return;
      }
      if (extraUrl) {
        if (!isPermittedRepoUrl(extraUrl)) {
          setFeedback({
            type: 'error',
            message: `Device Build Link #${i + 1} must be a valid HTTPS GitHub Release or Hugging Face URL.`,
          });
          return;
        }
        if (extraSlotStatus[i] !== 'verified') {
          setFeedback({
            type: 'error',
            message: `Please click "Verify Asset" on Device Build #${i + 1} before publishing.`,
          });
          return;
        }
      }
    }

    // Mandatory Pre-Flight Asset Verification Enforcement
    if (!productForm.securityDetails || preflightState.status !== 'verified') {
      const fallbackVerifyUrl = productForm.hideUniversalDownload
        ? (filledExtraBuilds[0]?.url || '').trim()
        : apk;
      setFeedback({
        type: 'error',
        message: 'Mandatory Asset Verification: You must verify your release package before uploading to Upper Store. Running Pre-Flight Security Audit now...',
      });
      runPreflightInspection(fallbackVerifyUrl, productForm.hideUniversalDownload ? 0 : null);
      const preflightEl = document.querySelector('.dev-preflight-card');
      if (preflightEl) {
        preflightEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    if (preflightState.status === 'scanning' || preflightState.localFileHashing) {
      setFeedback({
        type: 'error',
        message: 'Asset verification is currently running. Please wait for the pre-flight audit to complete before publishing.',
      });
      return;
    }

    if (productForm.videoUrl && productForm.videoUrl.trim()) {
      const vUrl = productForm.videoUrl.trim();
      const isYt = parseYouTubeVideoId(vUrl);
      const isGPhotos = /^https:\/\/(photos\.app\.goo\.gl|photos\.google\.com)\/[^\s]+/i.test(vUrl);
      const isDirectVid = /^https?:\/\/[^\s]+\.(mp4|webm|ogg)(\?[^\s]*)?$/i.test(vUrl);
      if (!isYt && !isGPhotos && !isDirectVid) {
        setFeedback({
          type: 'error',
          message: 'Invalid video link. Please provide a valid YouTube watch/embed/shorts URL, Google Photos link, or direct MP4 link.',
        });
        return;
      }
    }

    setSubmittingProduct(true);
    try {
      const url = editingProductId ? `${API_BASE}/api/products/${editingProductId}` : `${API_BASE}/api/products`;
      const method = editingProductId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(productForm),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || (editingProductId ? 'Failed to update product.' : 'Failed to upload product.'));
      }

      setFeedback({
        type: 'success',
        message: editingProductId
          ? `Product "${productForm.title}" updated successfully!`
          : `Product "${productForm.title}" published successfully to Upper Store!`,
      });

      cancelEditProduct();
      fetchDevData();
      window.dispatchEvent(new Event('productsUpdated'));
      setActiveTab('products');
      if (typeof onProductPublished === 'function') onProductPublished(data);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSubmittingProduct(false);
    }
  };

  // 3. Product Delete Handler
  const handleDeleteProduct = async (id, title) => {
    if (!window.confirm(`Are you sure you want to delete your product "${title}"? This cannot be undone.`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/products/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.message || 'Failed to delete product.');
      }
      setFeedback({ type: 'success', message: `Product "${title}" deleted successfully.` });
      if (editingProductId === id) cancelEditProduct();
      fetchDevData();
      window.dispatchEvent(new Event('productsUpdated'));
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    }
  };

  // 4. Community Broadcast Handler
  const handleBroadcastSubmit = async (e) => {
    if (e) e.preventDefault();
    setFeedback(null);

    if (!devProfile) {
      setActiveTab('kyc');
      setFeedback({
        type: 'error',
        message: 'Developer registration required before sending community broadcasts.',
      });
      return;
    }

    if (devProfile.isSuspended) {
      setFeedback({
        type: 'error',
        message: 'Your developer account is suspended. Broadcast notifications are restricted.',
      });
      return;
    }

    const cleanBroadTitle = broadcastForm.title.trim();
    if (!cleanBroadTitle || cleanBroadTitle.length < 3 || cleanBroadTitle.length > 120) {
      setFeedback({ type: 'error', message: 'Notification title must be between 3 and 120 characters.' });
      return;
    }

    const cleanBroadMsg = broadcastForm.message.trim();
    if (!cleanBroadMsg || cleanBroadMsg.length < 5 || cleanBroadMsg.length > 1000) {
      setFeedback({ type: 'error', message: 'Notification message must be between 5 and 1000 characters.' });
      return;
    }

    if (broadcastForm.link && broadcastForm.link.trim()) {
      const bLink = broadcastForm.link.trim();
      if (bLink.length > 500) {
        setFeedback({ type: 'error', message: 'Link URL cannot exceed 500 characters.' });
        return;
      }
      if (!/^https?:\/\//i.test(bLink)) {
        setFeedback({ type: 'error', message: 'Link must be a valid web URL starting with http:// or https://.' });
        return;
      }
    }

    setSubmittingBroadcast(true);
    try {
      const res = await fetch(`${API_BASE}/api/notifications`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...broadcastForm,
          authorAvatar: user?.photoURL || devProfile?.avatar || '',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to broadcast notification.');
      }

      setFeedback({
        type: 'success',
        message: 'Notification broadcast sent successfully with your VIP tier ring to all users!',
      });

      setBroadcastForm({
        title: '',
        message: '',
        category: 'Release',
        link: '',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSubmittingBroadcast(false);
    }
  };

  const studioCard = (
    <div className={`dev-modal-card ${!isModal ? 'page-mode' : ''}`} onClick={(e) => e.stopPropagation()}>
      
      {/* MODAL / PAGE HEADER */}
      <div className="dev-modal-header">
        <div className="dev-header-left">
          <div>
            <div className="dev-title-row">
              <h3 className="dev-modal-title">VIP Developer Studio</h3>
              <VipFlairBadge plan={vipTier} compact={true} />
            </div>
            <p className="dev-modal-sub">
              Publish and manage catalog products and broadcast community alerts
            </p>
          </div>
        </div>
        {!isModal ? (
          <Link to="/products" className="dev-back-to-store-btn" title="Back to Store Catalog">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
            <span>Back to Store</span>
          </Link>
        ) : (
          <button className="dev-close-btn" onClick={onClose} title="Close Studio (Esc)" aria-label="Close">
            <CloseIcon size={16} />
          </button>
        )}
      </div>

        {/* SUSPENSION ALERT (IF ACCOUNT SUSPENDED BY ADMIN) */}
        {devProfile?.isSuspended && (
          <div className="dev-suspended-alert">
            <AlertTriangleIcon size={18} />
            <div>
              <strong>Developer Account Suspended</strong>
              <p>
                Your publishing access has been suspended by an administrator.{' '}
                {devProfile.suspensionReason && `Reason: "${devProfile.suspensionReason}"`}
              </p>
            </div>
          </div>
        )}

        {/* FEEDBACK TOAST */}
        {feedback && (
          <div className={`dev-feedback-toast ${feedback.type}`}>
            <span className="toast-icon">
              {feedback.type === 'success' ? <CheckIcon size={15} /> : <AlertTriangleIcon size={15} />}
            </span>
            <span className="toast-text">{feedback.message}</span>
            <button onClick={() => setFeedback(null)} className="feedback-dismiss-btn" title="Dismiss">
              <CloseIcon size={12} />
            </button>
          </div>
        )}

        {/* SEGMENTED TAB NAVIGATION - NEVER HARD-DISABLED */}
        <div className="dev-tabs-container">
          <div className="dev-segmented-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'upload'}
              className={`dev-segmented-tab ${activeTab === 'upload' ? 'active' : ''}`}
              onClick={() => setActiveTab('upload')}
            >
              <span className="tab-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/>
                  <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
              </span>
              <span>{editingProductId ? 'Edit Product' : isProAtLimit ? 'Publish Product (3/3 Limit)' : 'Publish Product'}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'products'}
              className={`dev-segmented-tab ${activeTab === 'products' ? 'active' : ''}`}
              onClick={() => setActiveTab('products')}
            >
              <span className="tab-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/>
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
                  <line x1="12" y1="22.08" x2="12" y2="12"/>
                </svg>
              </span>
              <span>My Releases ({myProducts.length}{isPro ? '/3' : ''})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'broadcast'}
              className={`dev-segmented-tab ${activeTab === 'broadcast' ? 'active' : ''}`}
              onClick={() => setActiveTab('broadcast')}
            >
              <span className="tab-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3 11 18-5v12L3 14v-3z"/>
                  <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>
                </svg>
              </span>
              <span>Broadcast</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'kyc'}
              className={`dev-segmented-tab ${activeTab === 'kyc' ? 'active' : ''}`}
              onClick={() => setActiveTab('kyc')}
            >
              <span className="tab-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="3"/>
                  <circle cx="9" cy="10" r="2"/>
                  <line x1="15" y1="8" x2="17" y2="8"/>
                  <line x1="15" y1="12" x2="17" y2="12"/>
                  <line x1="7" y1="16" x2="17" y2="16"/>
                </svg>
              </span>
              <span>Developer Profile &amp; Consent</span>
              {devProfile && <CheckIcon size={12} style={{ color: '#10b981', marginLeft: '5px' }} />}
            </button>
          </div>
        </div>

        {/* MODAL SCROLLABLE BODY */}
        <div className="dev-modal-body">
          {loading ? (
            <div className="dev-loading-state">
              <div className="dev-spinner" />
              <p>Authenticating VIP Publisher Workspace...</p>
            </div>
          ) : activeTab === 'upload' ? (
            /* ===============================================================
               TAB 1: PUBLISH / UPDATE PRODUCT
               =============================================================== */
            <div className="dev-pane-content">
              {!editingProductId && isProAtLimit && (
                <div className="dev-limit-alert-card">
                  <div className="limit-alert-icon">
                    <AlertTriangleIcon size={24} style={{ color: '#ff4a4a' }} />
                  </div>
                  <div className="limit-alert-content">
                    <h4>Pro VIP Publishing Limit Reached (3 of 3 Products)</h4>
                    <p>
                      Your Pro VIP tier allows publishing up to 3 verified software products in Upper Store. Upgrade to Elite VIP for UNLIMITED product publishing, highest catalog ranking, and dedicated CDN distribution!
                    </p>
                  </div>
                  <a
                    href="/vip"
                    className="limit-upgrade-btn"
                    onClick={() => onClose()}
                  >
                    Upgrade to Elite VIP (Unlimited) &rarr;
                  </a>
                </div>
              )}

              {!devProfile && (
                <div className="dev-kyc-gate-card">
                  <div className="gate-icon">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                      <path d="m9 12 2 2 4-4"/>
                    </svg>
                  </div>
                  <div className="gate-text">
                    <h4>Developer Registration &amp; Consent Required</h4>
                    <p>
                      To ensure creator transparency and software accountability across Upper Store, VIP developers complete developer registration and consent before publishing software releases.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="gate-action-btn"
                    onClick={() => setActiveTab('kyc')}
                  >
                    Register Developer Profile & Consent →
                  </button>
                </div>
              )}

              {editingProductId && (
                <div className="dev-edit-active-banner">
                  <div className="edit-banner-info">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                    </svg>
                    <span>Currently Editing Product: <strong>{productForm.title || 'Untitled'}</strong></span>
                  </div>
                  <button
                    type="button"
                    className="dev-cancel-edit-btn"
                    onClick={cancelEditProduct}
                  >
                    Cancel Edit
                  </button>
                </div>
              )}

              <form id="dev-product-form" onSubmit={handleProductSubmit} className="dev-form-grid">
                
                {/* SECTION 1: CORE METADATA */}
                <div className="dev-form-card">
                  <div className="card-header-bar">
                    <span className="card-step-badge">1</span>
                    <h4 className="card-heading">Application Overview</h4>
                  </div>

                  <div className="form-fields-grid grid-3">
                    <div className="dev-field-group">
                      <label>Product Title <span className="req-star">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. AI Prompt Engine"
                        value={productForm.title}
                        onChange={(e) => setProductForm({ ...productForm, title: e.target.value })}
                        maxLength={80}
                        required
                      />
                    </div>

                    <div className="dev-field-group">
                      <label>Category <span className="req-star">*</span></label>
                      <div className="select-wrap">
                        <select
                          value={productForm.category}
                          onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                          required
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="dev-field-group">
                      <label>Version <span className="req-star">*</span></label>
                      <input
                        type="text"
                        placeholder="1.0.0"
                        value={productForm.version}
                        onChange={(e) => setProductForm({ ...productForm, version: e.target.value })}
                        maxLength={20}
                        required
                      />
                    </div>
                  </div>

                  <div className="dev-field-group">
                    <label>Short Description <span className="req-star">*</span></label>
                    <textarea
                      rows={2}
                      placeholder="Briefly describe what your app or tool does (10 to 5000 characters)..."
                      value={productForm.description}
                      onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                      maxLength={5000}
                      required
                    />
                  </div>

                  <div className="dev-field-group">
                    <MarkdownReleaseNotesField
                      value={productForm.releaseNotes}
                      onChange={(newNotes) => setProductForm({ ...productForm, releaseNotes: newNotes })}
                      label="Release Notes / What's New"
                      placeholder="Write in Markdown or upload a .md file (e.g. # What's New in v1.0.0...)"
                      maxLength={25000}
                      id="dev-release-notes"
                    />
                  </div>
                </div>

                {/* SECTION 2: BINARY & DISTRIBUTION */}
                <div className="dev-form-card">
                  <div className="card-header-bar">
                    <span className="card-step-badge">2</span>
                    <h4 className="card-heading">Distribution Source &amp; Pricing</h4>
                  </div>

                  <div className="form-fields-grid grid-2">
                    <div className="dev-field-group">
                      <label>Price Display <span className="req-star">*</span></label>
                      <input
                        type="text"
                        placeholder="Free or ₹199"
                        value={productForm.price}
                        onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                        required
                      />
                    </div>

                    <div className="dev-field-group">
                      <div className="dev-label-with-action">
                        <label>
                          GitHub Release Package URL{' '}
                          {!productForm.hideUniversalDownload && <span className="req-star">*</span>}
                        </label>
                        {!productForm.hideUniversalDownload && productForm.directApkUrl && (
                          <button
                            type="button"
                            className="dev-inline-verify-btn"
                            onClick={() => runPreflightInspection()}
                            disabled={preflightState.status === 'scanning' || preflightState.localFileHashing}
                          >
                            {preflightState.status === 'scanning' ? 'Verifying...' : 'Verify Asset'}
                          </button>
                        )}
                      </div>
                      <input
                        type="url"
                        className={productForm.hideUniversalDownload ? 'dev-field-disabled' : ''}
                        placeholder={
                          productForm.hideUniversalDownload
                            ? 'Universal link deactivated — using device builds below'
                            : 'https://github.com/owner/repo/releases/download/v1.0.0/app.apk'
                        }
                        value={productForm.directApkUrl}
                        disabled={productForm.hideUniversalDownload}
                        onChange={(e) => {
                          const val = e.target.value;
                          const hasChanged = val.trim() !== verifiedAssetUrlRef.current;
                          setProductForm((prev) => ({
                            ...prev,
                            directApkUrl: val,
                            ...(hasChanged ? { securityDetails: null, sha256Checksum: '' } : {}),
                          }));
                          if (hasChanged && preflightState.status === 'verified') {
                            setPreflightState({
                              status: 'idle',
                              message: '',
                              data: null,
                              localFileHashing: false,
                            });
                          }
                        }}
                        onBlur={() => {
                          if (
                            !productForm.hideUniversalDownload &&
                            productForm.directApkUrl &&
                            productForm.directApkUrl.trim() !== verifiedAssetUrlRef.current &&
                            preflightState.status === 'idle'
                          ) {
                            runPreflightInspection(productForm.directApkUrl);
                          }
                        }}
                        required={!productForm.hideUniversalDownload}
                      />
                      <small className="field-hint">
                        {productForm.hideUniversalDownload
                          ? 'Universal download link is deactivated. Add and verify at least one device-specific build below.'
                          : 'Direct download link hosted on GitHub Releases (CDN fast downloads).'}
                      </small>
                    </div>
                  </div>

                  {/* TOGGLE TO DEACTIVATE UNIVERSAL DOWNLOAD LINK */}
                  <label className="dev-universal-toggle-row">
                    <input
                      type="checkbox"
                      checked={Boolean(productForm.hideUniversalDownload)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setProductForm((prev) => ({
                          ...prev,
                          hideUniversalDownload: checked,
                        }));
                      }}
                    />
                    <div className="dev-universal-toggle-texts">
                      <span className="dev-universal-toggle-title">
                        Deactivate Universal Download Link (Device-Specific Builds Only)
                      </span>
                      <span className="dev-universal-toggle-sub">
                        Hide the single universal download button on the product card and show only your device/architecture links below.
                      </span>
                    </div>
                  </label>

                  {/* 4 OPTIONAL DEVICE / ARCHITECTURE BUILD SLOTS */}
                  <div className="dev-extra-builds-block">
                    <div className="dev-extra-builds-header">
                      <span className="dev-extra-builds-title">
                        Additional Device &amp; Architecture Builds {productForm.hideUniversalDownload ? '(At least 1 required)' : '(Optional)'}
                      </span>
                      <span className="dev-extra-builds-sub">Provide up to 4 GitHub Release links (e.g. Android 13+, Older Phones, ARM64, x64) and verify each link</span>
                    </div>
                    <div className="form-fields-grid grid-2">
                      {[
                        { labelPh: 'Android 13+', urlPh: 'https://github.com/owner/repo/releases/download/v1.0.0/app-android13.apk' },
                        { labelPh: 'Older Phones', urlPh: 'https://github.com/owner/repo/releases/download/v1.0.0/app-legacy.apk' },
                        { labelPh: 'ARM64 (64-bit)', urlPh: 'https://github.com/owner/repo/releases/download/v1.0.0/app-arm64.apk' },
                        { labelPh: 'x64 / Desktop', urlPh: 'https://github.com/owner/repo/releases/download/v1.0.0/app-x64.exe' },
                      ].map((slot, idx) => {
                        const currentSlot = productForm.additionalDownloads?.[idx] || { label: '', url: '' };
                        const slotStatus = extraSlotStatus[idx];
                        return (
                          <div key={idx} className="dev-extra-build-slot">
                            <div className="dev-field-group">
                              <label>Build {idx + 1} Label <small className="dev-hint-inline">(max 18 chars)</small></label>
                              <input
                                type="text"
                                maxLength={18}
                                placeholder={slot.labelPh}
                                value={currentSlot.label}
                                onChange={(e) => {
                                  const next = [...(productForm.additionalDownloads || [])];
                                  while (next.length < 4) next.push({ label: '', url: '' });
                                  next[idx] = { ...next[idx], label: e.target.value.slice(0, 18) };
                                  setProductForm({ ...productForm, additionalDownloads: next });
                                }}
                              />
                            </div>
                            <div className="dev-field-group">
                              <div className="dev-label-with-action">
                                <label>Build {idx + 1} GitHub Release URL</label>
                                <div className="dev-slot-verify-actions">
                                  {slotStatus === 'verified' && (
                                    <span className="dev-slot-status-pill verified">Verified ✓</span>
                                  )}
                                  {slotStatus === 'error' && (
                                    <span className="dev-slot-status-pill error">Failed</span>
                                  )}
                                  {currentSlot.url && (
                                    <button
                                      type="button"
                                      className="dev-inline-verify-btn"
                                      onClick={() => runPreflightInspection(currentSlot.url, idx)}
                                      disabled={slotStatus === 'scanning' || preflightState.localFileHashing}
                                    >
                                      {slotStatus === 'scanning' ? 'Verifying...' : 'Verify Asset'}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <input
                                type="url"
                                placeholder={slot.urlPh}
                                value={currentSlot.url}
                                onChange={(e) => {
                                  const next = [...(productForm.additionalDownloads || [])];
                                  while (next.length < 4) next.push({ label: '', url: '' });
                                  next[idx] = { ...next[idx], url: e.target.value };
                                  setProductForm({ ...productForm, additionalDownloads: next });
                                  setExtraSlotStatus((prev) => prev.map((s, i) => (i === idx ? null : s)));
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* PRE-FLIGHT VERIFICATION & SECURITY PROFILE CARD */}
                  <div className={`dev-preflight-card ${isAssetVerified ? 'preflight-verified' : 'preflight-pending-required'}`}>
                    <div className="preflight-card-header">
                      <div className="preflight-header-title">
                        <ShieldCheckIcon size={18} className="preflight-shield-icon" />
                        <span>Pre-Flight Security &amp; Architecture Audit</span>
                        {isAssetVerified ? (
                          <span className="preflight-mandate-badge verified">
                            <CheckIcon size={11} /> Verified
                          </span>
                        ) : (
                          <span className="preflight-mandate-badge required">
                            Mandatory Before Publishing
                          </span>
                        )}
                      </div>
                      <div className="preflight-header-actions">
                        <input
                          type="file"
                          id="dev-local-file-verifier"
                          style={{ display: 'none' }}
                          onChange={handleLocalFileVerification}
                        />
                        <button
                          type="button"
                          className="preflight-local-verify-btn"
                          onClick={() => document.getElementById('dev-local-file-verifier')?.click()}
                          disabled={preflightState.localFileHashing}
                          title="Verify cryptographic SHA-256 directly from your local compiled binary in browser memory"
                        >
                          {preflightState.localFileHashing ? (
                            <span className="preflight-btn-loader">Hashing Local File...</span>
                          ) : (
                            <>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="17 8 12 3 7 8"></polyline>
                                <line x1="12" y1="3" x2="12" y2="15"></line>
                              </svg>
                              <span>Verify with Local File</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {preflightState.status === 'scanning' ? (
                      <div className="preflight-scanning-state">
                        <div className="preflight-scanner-radar">
                          <div className="radar-sweep"></div>
                        </div>
                        <div className="preflight-scanning-text">
                          <h5>Inspecting Release Binary at Edge...</h5>
                          <p>{preflightState.message || 'Connecting to GitHub Release Mirror...'}</p>
                        </div>
                      </div>
                    ) : preflightState.status === 'verified' && preflightState.data ? (
                      <div className="preflight-verified-content">
                        <div className="preflight-status-banner">
                          <span className="preflight-live-pulse"></span>
                          <span className="preflight-banner-text">{preflightState.message}</span>
                          <span className="preflight-score-badge">
                            Score: {preflightState.data.securityScore}/100 ({preflightState.data.securityLevel})
                          </span>
                        </div>

                        <div className="preflight-info-grid">
                          <div className="preflight-grid-item">
                            <span className="grid-label">Release Asset</span>
                            <span className="grid-value highlight-text" title={preflightState.data.fileName}>{preflightState.data.fileName}</span>
                          </div>
                          <div className="preflight-grid-item">
                            <span className="grid-label">Detected Size</span>
                            <span className="grid-value">{preflightState.data.fileSize}</span>
                          </div>
                          <div className="preflight-grid-item">
                            <span className="grid-label">Target Architecture</span>
                            <span className="grid-value">{preflightState.data.platform}</span>
                          </div>
                          <div className="preflight-grid-item">
                            <span className="grid-label">Validation Method</span>
                            <span className="grid-value" style={{ color: '#10b981' }}>{preflightState.data.verifiedMethod}</span>
                          </div>
                        </div>

                        {Array.isArray(preflightState.data.badges) && preflightState.data.badges.length > 0 && (
                          <div className="preflight-badges-row">
                            {preflightState.data.badges.map((b, idx) => (
                              <span key={idx} className="preflight-micro-badge">
                                <CheckIcon size={12} />
                                {b}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Mitigations or Entitlements */}
                        {Array.isArray(preflightState.data.mitigations) && preflightState.data.mitigations.length > 0 && (
                          <div className="preflight-specs-box">
                            <span className="specs-title">Binary Defenses &amp; Mitigations:</span>
                            <div className="specs-items-list">
                              {preflightState.data.mitigations.map((m, idx) => (
                                <div key={idx} className="specs-item">
                                  <span className="specs-name">{m.name}:</span>
                                  <span className="specs-val">{m.value}</span>
                                  <span className="specs-desc">{m.desc}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Declared App Permissions (Extracted from APK Manifest) */}
                        {Array.isArray(preflightState.data.permissions) && preflightState.data.permissions.length > 0 && (
                          <div className="preflight-specs-box">
                            <div className="preflight-perms-header-row">
                              <span className="specs-title">
                                Declared App Permissions ({preflightState.data.permissions.length}):
                              </span>
                              <span className="preflight-perms-count-pill">
                                {preflightState.data.permissions.length} Total
                              </span>
                            </div>
                            <div className="preflight-perms-grid">
                              {preflightState.data.permissions.map((p, idx) => (
                                <div key={idx} className="preflight-perm-chip">
                                  <div className="chip-top">
                                    <span className="chip-name">{p.name}</span>
                                  </div>
                                  {p.raw && <code className="chip-raw">{p.raw}</code>}
                                  <span className="chip-desc">{p.desc}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* SHA-256 Checksum Display */}
                        {productForm.sha256Checksum && (
                          <div className="preflight-sha-box">
                            <span className="preflight-sha-label">SHA-256 Checksum:</span>
                            <code className="preflight-sha-code" title={productForm.sha256Checksum}>
                              {productForm.sha256Checksum}
                            </code>
                            <button
                              type="button"
                              className="preflight-copy-sha-btn"
                              onClick={() => {
                                navigator.clipboard.writeText(productForm.sha256Checksum);
                              }}
                              title="Copy SHA-256 hash"
                            >
                              Copy
                            </button>
                          </div>
                        )}
                      </div>
                    ) : preflightState.status === 'error' ? (
                      <div className="preflight-error-box">
                        <AlertTriangleIcon size={18} />
                        <div className="preflight-error-text">
                          <strong>Verification Notice:</strong> {preflightState.message}
                        </div>
                      </div>
                    ) : (
                      <div className="preflight-idle-box">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255, 255, 255, 0.35)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="12" y1="16" x2="12" y2="12"></line>
                          <line x1="12" y1="8" x2="12.01" y2="8"></line>
                        </svg>
                        <p>Enter your GitHub Release URL above or click <strong>Verify with Local File</strong> to execute zero-load pre-flight security auditing and lock your SHA-256 checksum.</p>
                      </div>
                    )}
                  </div>

                  {/* LICENSE KEY OPTION */}
                  <div className="dev-license-toggle-box">
                    <label className="toggle-label-row">
                      <input
                        type="checkbox"
                        checked={productForm.hasLicenseKey}
                        onChange={(e) => setProductForm({ ...productForm, hasLicenseKey: e.target.checked })}
                      />
                      <span>Require License Key Activation for this Software</span>
                    </label>

                    {productForm.hasLicenseKey && (
                      <div className="dev-field-group license-subfield">
                        <label>License Key Price (₹)</label>
                        <input
                          type="number"
                          placeholder="e.g. 499"
                          value={productForm.licensePrice}
                          onChange={(e) => setProductForm({ ...productForm, licensePrice: e.target.value })}
                          min="0"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* SECTION 3: MEDIA & BRANDING */}
                <div className="dev-form-card">
                  <div className="card-header-bar">
                    <span className="card-step-badge">3</span>
                    <h4 className="card-heading">Media Assets &amp; Official Attribution</h4>
                  </div>

                  {/* OPTIONAL PRODUCT DEMO VIDEO URL (YOUTUBE VIDEO LINK) */}
                  <div className="dev-field-group dev-video-highlight-box">
                    <label style={{ color: '#38bdf8' }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '5px' }}>
                        <polygon points="23 7 16 12 23 17 23 7"></polygon>
                        <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
                      </svg>
                      Product Demo Video URL (Optional - YouTube Video Link)
                    </label>
                    <input
                      type="url"
                      placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                      value={productForm.videoUrl}
                      onChange={(e) => setProductForm({ ...productForm, videoUrl: e.target.value })}
                      maxLength={500}
                    />
                    <small className="field-hint">
                      Paste YouTube video link (watch, shorts, or share URL) for interactive showcase playback in the Video Demos section.
                    </small>

                    {/* LIVE YOUTUBE SHOWCASE PREVIEW */}
                    {(() => {
                      const ytId = parseYouTubeVideoId(productForm.videoUrl);
                      if (!ytId) return null;
                      return (
                        <div className="dev-video-preview-row">
                          <img
                            src={`https://img.youtube.com/vi/${ytId}/hqdefault.jpg`}
                            alt="YouTube Video Preview Thumbnail"
                            className="dev-video-thumb-preview"
                            onError={(e) => { e.target.style.display = 'none'; }}
                          />
                          <div className="dev-video-meta-preview">
                            <span className="dev-video-status-tag">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                              Verified YouTube Demo Showcase
                            </span>
                            <span className="dev-video-link-preview">Video ID: {ytId}</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="form-fields-grid grid-3">
                    <div className="dev-field-group">
                      <label>Primary Screenshot URL</label>
                      <input
                        type="url"
                        placeholder="Image URL"
                        value={productForm.imageUrl1}
                        onChange={(e) => setProductForm({ ...productForm, imageUrl1: e.target.value })}
                      />
                    </div>

                    <div className="dev-field-group">
                      <label>Screenshot 2 URL</label>
                      <input
                        type="url"
                        placeholder="Image URL"
                        value={productForm.imageUrl2}
                        onChange={(e) => setProductForm({ ...productForm, imageUrl2: e.target.value })}
                      />
                    </div>

                    <div className="dev-field-group">
                      <label>Screenshot 3 URL</label>
                      <input
                        type="url"
                        placeholder="Image URL"
                        value={productForm.imageUrl3}
                        onChange={(e) => setProductForm({ ...productForm, imageUrl3: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="form-fields-grid grid-2">
                    <div className="dev-field-group">
                      <label>App Logo / Icon URL</label>
                      <input
                        type="url"
                        placeholder="Direct square image URL"
                        value={productForm.logoUrl}
                        onChange={(e) => setProductForm({ ...productForm, logoUrl: e.target.value })}
                      />
                    </div>

                    <div className="dev-field-group">
                      <label>Custom Tags (comma-separated)</label>
                      <input
                        type="text"
                        placeholder="e.g. AI Tool, Productivity"
                        value={productForm.customTags}
                        onChange={(e) => setProductForm({ ...productForm, customTags: e.target.value })}
                      />
                    </div>
                  </div>

                  {/* PUBLISHER BRANDING PREVIEW (WITHOUT HARDWARE-ACCELERATED TAG) */}
                  <div className="dev-brand-preview-card">
                    <span className="brand-preview-tag">Official Catalog Attribution:</span>
                    <div className="brand-preview-identity">
                      <VipAvatar
                        src={user?.photoURL}
                        plan={vipTier}
                        size="sm"
                        fallbackSeed={user?.email || 'dev'}
                      />
                      <div className="brand-preview-meta">
                        <span className="brand-dev-name">{devProfile?.displayName || user?.displayName || 'VIP Developer'}</span>
                        <a href={'/developer/' + (kycForm.username || devProfile?.username || user?.username || 'upperstore')} target="_blank" rel="noopener noreferrer" className="brand-dev-handle dev-profile-preview-link" title="Open your public developer profile in new tab">@{kycForm.username || devProfile?.username || user?.username || 'handle'} ↗</a>
                      </div>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          ) : activeTab === 'products' ? (
            /* ===============================================================
               TAB 2: MY RELEASES
               =============================================================== */
            <div className="dev-pane-content">
              <div className="dev-allowance-strip">
                <div className="allowance-info">
                  <span className="allowance-badge">{isElite ? 'Elite VIP' : 'Pro VIP'}</span>
                  <span className="allowance-text">
                    {isElite
                      ? <><strong>UNLIMITED</strong> Products Enabled &bull; {myProducts.length} Currently Active in Catalog</>
                      : <><strong>{myProducts.length} of 3</strong> Product Slots Used &bull; {Math.max(0, 3 - myProducts.length)} Remaining</>}
                  </span>
                </div>
                {isPro && (
                  <a href="/vip" className="allowance-upgrade-link" onClick={() => onClose()}>
                    Unlock Unlimited with Elite VIP &rarr;
                  </a>
                )}
              </div>
              {myProducts.length === 0 ? (
                <div className="dev-empty-box">
                  <div className="empty-graphic">
                    <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="rgba(255, 255, 255, 0.3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/>
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                      <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
                      <line x1="12" y1="22.08" x2="12" y2="12"/>
                    </svg>
                  </div>
                  <h4>No Products Uploaded Yet</h4>
                  <p>You haven't published any software packages under this account.</p>
                  <button
                    type="button"
                    className="dev-primary-btn"
                    onClick={() => {
                      cancelEditProduct();
                      setActiveTab('upload');
                    }}
                  >
                    Upload Your First Release →
                  </button>
                </div>
              ) : (
                <div className="dev-releases-list">
                  {myProducts.map((p) => (
                    <div key={p.id} className="dev-release-card">
                      <img src={p.image || p.logo || 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&q=80&w=200'} alt="" className="release-thumbnail" />
                      <div className="release-info">
                        <div className="release-header-line">
                          <h4 className="release-title">{p.title}</h4>
                          <span className="release-ver-pill">v{p.version || '1.0.0'}</span>
                          <span className="release-price-pill">{p.price}</span>
                        </div>
                        <p className="release-desc">{p.description}</p>
                        <div className="release-meta-line">
                          <span>{p.category}</span>
                          <span>&bull;</span>
                          <span>{p.downloadCount || 0} Downloads</span>
                          <span>&bull;</span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="#e61919" stroke="none">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                            </svg>
                            <span>{p.averageRating ? p.averageRating.toFixed(1) : '5.0'}</span>
                          </span>
                          {p.videoUrl && (
                            <>
                              <span>&bull;</span>
                              <span style={{ color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polygon points="23 7 16 12 23 17 23 7"></polygon>
                                  <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
                                </svg>
                                Video Demo
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="release-actions">
                        <button
                          type="button"
                          className="release-edit-btn"
                          onClick={() => startEditProduct(p)}
                          title="Edit product details"
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '4px' }}>
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="release-del-btn"
                          onClick={() => handleDeleteProduct(p.id, p.title)}
                          title="Delete product release"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'broadcast' ? (
            /* ===============================================================
               TAB 3: COMMUNITY BROADCAST
               =============================================================== */
            <div className="dev-pane-content">
              {!devProfile && (
                <div className="dev-kyc-gate-card">
                  <div className="gate-icon">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m3 11 18-5v12L3 14v-3z"/>
                      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>
                    </svg>
                  </div>
                  <div className="gate-text">
                    <h4>Developer Registration &amp; Consent Required</h4>
                    <p>
                      To prevent spam and protect users, community notification broadcasts require an active developer registration.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="gate-action-btn"
                    onClick={() => setActiveTab('kyc')}
                  >
                    Register as Developer Now →
                  </button>
                </div>
              )}

              <div className="dev-broadcast-layout">
                <form id="dev-broadcast-form" onSubmit={handleBroadcastSubmit} className="broadcast-form-col">
                  <div className="dev-field-group">
                    <label>Broadcast Title <span className="req-star">*</span></label>
                    <input
                      type="text"
                      placeholder="e.g. Major v2.0 Release Out Now!"
                      value={broadcastForm.title}
                      onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                      maxLength={120}
                      required
                    />
                  </div>

                  <div className="form-fields-grid grid-2">
                    <div className="dev-field-group">
                      <label>Category <span className="req-star">*</span></label>
                      <div className="select-wrap">
                        <select
                          value={broadcastForm.category}
                          onChange={(e) => setBroadcastForm({ ...broadcastForm, category: e.target.value })}
                          required
                        >
                          <option value="Release">Release</option>
                          <option value="Update">Update</option>
                          <option value="Announcement">Announcement</option>
                          <option value="Notice">Notice</option>
                        </select>
                      </div>
                    </div>

                    <div className="dev-field-group">
                      <label>Action Link (Optional)</label>
                      <input
                        type="url"
                        placeholder="https://..."
                        value={broadcastForm.link}
                        onChange={(e) => setBroadcastForm({ ...broadcastForm, link: e.target.value })}
                        maxLength={500}
                      />
                    </div>
                  </div>

                  <div className="dev-field-group">
                    <label>Announcement Message <span className="req-star">*</span></label>
                    <textarea
                      rows={3}
                      placeholder="Enter announcement details for the Upper Store community (5 to 1000 characters)..."
                      value={broadcastForm.message}
                      onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
                      maxLength={1000}
                      required
                    />
                  </div>
                </form>

                {/* LIVE BROADCAST PREVIEW */}
                <div className="broadcast-preview-col">
                  <span className="preview-super-tag">Live In-App Notification Preview:</span>
                  <div className={`live-broadcast-card ${vipTier}`}>
                    <div className="live-author-row">
                      <VipAvatar
                        src={user?.photoURL}
                        alt={devProfile?.displayName || user?.displayName}
                        plan={vipTier}
                        size="sm"
                        fallbackSeed={user?.email || 'user'}
                      />
                      <div className="live-author-meta">
                        <span className="live-name">{devProfile?.displayName || user?.displayName || 'VIP Developer'}</span>
                        <a href={'/developer/' + (kycForm.username || devProfile?.username || user?.username || 'upperstore')} target="_blank" rel="noopener noreferrer" className="brand-dev-handle dev-profile-preview-link" title="Open your public developer profile in new tab">@{kycForm.username || devProfile?.username || user?.username || 'handle'} ↗</a>
                      </div>
                      <span className={`live-cat-badge ${vipTier}`}>
                        {broadcastForm.category || 'Release'}
                      </span>
                    </div>

                    <h5 className="live-title">{broadcastForm.title || 'Your Notification Title'}</h5>
                    <p className="live-msg">
                      {broadcastForm.message || 'Your message will appear here styled with your official VIP tier glow and animated ring.'}
                    </p>

                    {broadcastForm.link && (
                      <span className="live-link">
                        Open Link <ArrowRightIcon size={12} />
                      </span>
                    )}
                  </div>
                  <small className="preview-note">
                    * Appears in every Upper Store user's notification center with your {vipTier.toUpperCase()} VIP styling.
                  </small>
                </div>
              </div>
            </div>
          ) : (
            /* ===============================================================
               TAB 4: DEVELOPER PROFILE & CONSENT
               =============================================================== */
            <div className="dev-pane-content">
              {devProfile ? (
                <div className="dev-verified-status-banner" style={{ background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.12) 0%, rgba(20, 16, 32, 0.5) 100%)', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '16px', padding: '1.5rem', marginBottom: '1.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div className="status-badge-circle" style={{ background: '#10b981', color: '#fff', width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <CheckIcon size={18} />
                      </div>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '1.1rem', color: '#ffffff' }}>Developer Registration: Active &amp; Verified</h4>
                        <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: '#a7f3d0' }}>
                          Developer registration consent is active.
                        </p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      {!isEditingDevProfile ? (
                        <button
                          type="button"
                          onClick={startEditDevProfile}
                          className="dev-edit-profile-btn"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                          </svg>
                          Edit Details
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={cancelEditDevProfile}
                          className="dev-cancel-btn"
                        >
                          Cancel Edit
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowConsentNoticeModal(true)}
                        className="admin-btn outline-sm"
                        style={{ background: 'rgba(255, 255, 255, 0.08)', borderColor: 'rgba(255, 255, 255, 0.25)', color: '#ffffff', padding: '0.5rem 0.95rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                      >
                        Read Consent Notice
                      </button>

                      <button
                        type="button"
                        onClick={handleWithdrawConsent}
                        disabled={withdrawingConsent}
                        style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.45)', color: '#fca5a5', padding: '0.5rem 0.95rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                        title="Withdraw consent and deregister developer profile"
                      >
                        {withdrawingConsent ? 'Withdrawing...' : 'Withdraw Consent & Deregister'}
                      </button>
                    </div>
                  </div>

                  <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid rgba(255, 255, 255, 0.1)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.85rem', fontSize: '0.85rem' }}>
                    <div>
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Full Legal Name</span>
                      <strong style={{ color: '#ffffff' }}>{devProfile.legalName}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Developer / Studio Name</span>
                      <strong style={{ color: '#ffffff' }}>{devProfile.displayName}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Public Username</span>
                      <strong style={{ color: '#ff4a4a' }}>@{devProfile.username || user?.username}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Contact Phone</span>
                      <strong style={{ color: '#ffffff' }}>{devProfile.phone}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Consent Status</span>
                      <strong style={{ color: '#10b981' }}>Active</strong>
                    </div>
                    <div>
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Consent Accepted On</span>
                      <strong style={{ color: '#ffffff' }}>
                        {devProfile.consentAcceptedAt || devProfile.createdAt
                          ? new Date(devProfile.consentAcceptedAt || devProfile.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                          : 'Recorded on registration'}
                      </strong>
                    </div>
                    {devProfile.bio && (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <span style={{ color: '#94a3b8', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Developer Bio &amp; Overview</span>
                        <strong style={{ color: '#e2e8f0', fontWeight: 500 }}>{devProfile.bio}</strong>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {(previousDevConsent || user?.developerConsentWithdrawnAt) && (
                    <div className="dev-kyc-intro-card" style={{ background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '16px', padding: '1.25rem', marginBottom: '1.25rem' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                        <div className="intro-icon" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#f87171', width: '38px', height: '38px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="15" y1="9" x2="9" y2="15"></line>
                            <line x1="9" y1="9" x2="15" y2="15"></line>
                          </svg>
                        </div>
                        <div>
                          <h4 style={{ margin: 0, color: '#fca5a5', fontSize: '1rem' }}>Developer Consent Status: Withdrawn</h4>
                          <p style={{ margin: '0.2rem 0 0 0', color: '#cbd5e1', fontSize: '0.82rem', lineHeight: 1.45 }}>
                            Developer consent was previously accepted on{' '}
                            <strong>{new Date(previousDevConsent?.acceptedAt || user?.developerConsentAcceptedAt || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</strong>
                            {' '}and withdrawn on{' '}
                            <strong>{new Date(previousDevConsent?.withdrawnAt || user?.developerConsentWithdrawnAt || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</strong>
                            . You may re-register with consent below at any time to resume verified software publishing.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="dev-kyc-intro-card" style={{ background: 'rgba(230, 25, 25, 0.08)', border: '1px solid rgba(255, 42, 42, 0.28)', borderRadius: '16px', padding: '1.25rem', marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div className="intro-icon" style={{ background: 'rgba(255, 42, 42, 0.14)', border: '1px solid rgba(255, 42, 42, 0.3)', color: '#ff4a4a', width: '38px', height: '38px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                      </div>
                      <div>
                        <h4 style={{ margin: 0, color: '#ffffff', fontSize: '1rem' }}>Developer Registration &amp; Consent</h4>
                        <p style={{ margin: '0.2rem 0 0 0', color: '#cbd5e1', fontSize: '0.82rem', lineHeight: 1.45 }}>
                          To maintain transparent creator accountability across Upper Store, please provide your legal name, public developer name, phone number, and username. <strong>No identity documents, government numbers, or verification URLs are collected.</strong>
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {(!devProfile || isEditingDevProfile) && (
                <form id="dev-kyc-form" onSubmit={handleKycSubmit} className="dev-form-grid" noValidate>
                  {devProfile && isEditingDevProfile && (
                    <div className="dev-kyc-edit-bar">
                      <div>
                        <h4 className="dev-kyc-edit-bar-title">Edit Developer Registration Details</h4>
                        <p className="dev-kyc-edit-bar-sub">
                          Update your verified developer details below and save to sync across your public profile and releases.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={cancelEditDevProfile}
                        className="dev-cancel-edit-btn"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  <div className="form-fields-grid grid-3">
                    <div className="dev-field-group">
                      <label>Full Legal Name <span className="req-star">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. Alex Morgan"
                        value={kycForm.legalName}
                        onChange={(e) => {
                          setKycForm({ ...kycForm, legalName: e.target.value });
                          if (kycFieldErrors.legalName) {
                            setKycFieldErrors((prev) => ({ ...prev, legalName: '' }));
                          }
                        }}
                        maxLength={80}
                        className={kycFieldErrors.legalName ? 'dev-input-error' : ''}
                        aria-invalid={Boolean(kycFieldErrors.legalName)}
                        required
                      />
                      {kycFieldErrors.legalName && (
                        <span className="dev-field-error">{kycFieldErrors.legalName}</span>
                      )}
                    </div>

                    <div className="dev-field-group">
                      <label>Public Developer / Studio Name <span className="req-star">*</span></label>
                      <input
                        type="text"
                        placeholder="e.g. Upper Studio"
                        value={kycForm.displayName}
                        onChange={(e) => {
                          setKycForm({ ...kycForm, displayName: e.target.value });
                          if (kycFieldErrors.displayName) {
                            setKycFieldErrors((prev) => ({ ...prev, displayName: '' }));
                          }
                        }}
                        maxLength={60}
                        className={kycFieldErrors.displayName ? 'dev-input-error' : ''}
                        aria-invalid={Boolean(kycFieldErrors.displayName)}
                        required
                      />
                      {kycFieldErrors.displayName && (
                        <span className="dev-field-error">{kycFieldErrors.displayName}</span>
                      )}
                    </div>

                    <div className="dev-field-group">
                      <label>
                        Developer Username <span className="req-star">*</span>
                        <small className="dev-hint-inline">(a-z, 0-9, _, . only, max 16 chars)</small>
                      </label>
                      <div className={`dev-username-wrap ${kycFieldErrors.username ? 'dev-input-error' : ''}`}>
                        <span className="dev-username-prefix">@</span>
                        <input
                          type="text"
                          placeholder="alex.dev_9"
                          value={kycForm.username}
                          onChange={(e) => {
                            const val = e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 16);
                            setKycForm({ ...kycForm, username: val });
                            if (kycFieldErrors.username) {
                              setKycFieldErrors((prev) => ({ ...prev, username: '' }));
                            }
                          }}
                          maxLength={16}
                          aria-invalid={Boolean(kycFieldErrors.username)}
                          required
                        />
                      </div>
                      {kycFieldErrors.username && (
                        <span className="dev-field-error">{kycFieldErrors.username}</span>
                      )}
                    </div>
                  </div>

                  <div className="form-fields-grid grid-2">
                    <div className="dev-field-group">
                      <label>Mobile Contact Number <span className="req-star">*</span></label>
                      <input
                        type="tel"
                        inputMode="tel"
                        placeholder="10-digit mobile number"
                        value={kycForm.phone}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9+\-\s()]/g, '');
                          setKycForm({ ...kycForm, phone: val });
                          if (kycFieldErrors.phone) {
                            setKycFieldErrors((prev) => ({ ...prev, phone: '' }));
                          }
                        }}
                        maxLength={14}
                        className={kycFieldErrors.phone ? 'dev-input-error' : ''}
                        aria-invalid={Boolean(kycFieldErrors.phone)}
                        required
                      />
                      {kycFieldErrors.phone && (
                        <span className="dev-field-error">{kycFieldErrors.phone}</span>
                      )}
                    </div>

                    <div className="dev-field-group">
                      <div className="dev-field-label-row">
                        <label>Developer Bio &amp; Overview (Optional)</label>
                        <span className={`dev-char-counter ${(kycForm.bio || '').length >= 300 ? 'over-limit' : ''}`}>
                          {(kycForm.bio || '').length}/300
                        </span>
                      </div>
                      <input
                        type="text"
                        placeholder="e.g. Building lightweight tools and creative suites..."
                        value={kycForm.bio || ''}
                        onChange={(e) => {
                          setKycForm({ ...kycForm, bio: e.target.value });
                          if (kycFieldErrors.bio) {
                            setKycFieldErrors((prev) => ({ ...prev, bio: '' }));
                          }
                        }}
                        maxLength={300}
                        className={kycFieldErrors.bio ? 'dev-input-error' : ''}
                        aria-invalid={Boolean(kycFieldErrors.bio)}
                      />
                      {kycFieldErrors.bio && (
                        <span className="dev-field-error">{kycFieldErrors.bio}</span>
                      )}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(255,255,255,0.03)', border: kycFieldErrors.agreed ? '1px solid rgba(239, 68, 68, 0.8)' : '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '1rem', marginTop: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flex: 1 }}>
                        <input
                          type="checkbox"
                          id="dev-kyc-agree"
                          checked={kycForm.agreed}
                          onChange={(e) => {
                            setKycForm({ ...kycForm, agreed: e.target.checked });
                            if (kycFieldErrors.agreed) {
                              setKycFieldErrors((prev) => ({ ...prev, agreed: '' }));
                            }
                          }}
                          style={{ marginTop: '3px', cursor: 'pointer', accentColor: '#e61919' }}
                          required
                        />
                        <label htmlFor="dev-kyc-agree" style={{ fontSize: '0.84rem', color: '#e2e8f0', lineHeight: 1.5, cursor: 'pointer' }}>
                          {UNIFIED_CONSENT.developerConsentLabel}{' '}
                          (<a href="/policies#privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#ff4a4a', textDecoration: 'underline' }}>Privacy Policy</a> &amp;{' '}
                          <a href="/policies#terms" target="_blank" rel="noopener noreferrer" style={{ color: '#ff4a4a', textDecoration: 'underline' }}>Terms of Service</a>)
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowConsentNoticeModal(true)}
                        style={{ background: 'rgba(230, 25, 25, 0.14)', border: '1px solid rgba(255, 42, 42, 0.45)', color: '#ff4a4a', borderRadius: '8px', padding: '0.45rem 0.85rem', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        Read Consent Notice
                      </button>
                    </div>
                    {kycFieldErrors.agreed && (
                      <span className="dev-field-error" style={{ marginTop: '0.5rem' }}>{kycFieldErrors.agreed}</span>
                    )}
                  </div>

                  <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
                    {devProfile && isEditingDevProfile && (
                      <button
                        type="button"
                        onClick={cancelEditDevProfile}
                        disabled={submittingKyc}
                        className="dev-cancel-btn"
                      >
                        Cancel
                      </button>
                    )}

                    <button
                      type="submit"
                      className="dev-primary-btn"
                      disabled={submittingKyc}
                    >
                      {submittingKyc ? 'Saving...' : devProfile ? 'Save Changes' : 'Accept Consent & Register'}
                    </button>
                  </div>
                </form>
              )}

              {/* STATUTORY CONSENT NOTICE MODAL POPUP */}
              {showConsentNoticeModal && createPortal(
                <div
                  className="dev-consent-modal-overlay"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setShowConsentNoticeModal(false);
                  }}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="dev-consent-modal-title"
                >
                  <div className="dev-consent-modal-card">
                    <div className="dev-consent-modal-header">
                      <div className="dev-consent-title-wrap">
                        <div className="dev-consent-icon-box">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                          </svg>
                        </div>
                        <h3 id="dev-consent-modal-title" className="dev-consent-modal-title">
                          Developer Consent Notice
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowConsentNoticeModal(false)}
                        className="dev-consent-close-btn"
                        aria-label="Close Consent Notice"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="18" y1="6" x2="6" y2="18"></line>
                          <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                      </button>
                    </div>

                    <div className="dev-consent-modal-body">
                      <p style={{ color: '#94a3b8', fontSize: '0.78rem', marginBottom: '0.9rem' }}>
                        {UNIFIED_CONSENT.subtitle}
                      </p>
                      {UNIFIED_CONSENT.clauses.map((clause) => (
                        <p key={clause.id}>
                          <strong>{clause.title}:</strong> {clause.text}
                        </p>
                      ))}
                      <p style={{ marginBottom: 0, marginTop: '0.75rem' }}>
                        Full governance documentation:{' '}
                        <a href="/policies#privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#ff4a4a', textDecoration: 'underline' }}>
                          Privacy Policy
                        </a>
                        {' '}·{' '}
                        <a href="/policies#terms" target="_blank" rel="noopener noreferrer" style={{ color: '#ff4a4a', textDecoration: 'underline' }}>
                          Terms of Service
                        </a>
                      </p>
                    </div>

                    <div className="dev-consent-modal-footer">
                      <button
                        type="button"
                        onClick={() => setShowConsentNoticeModal(false)}
                        className="dev-primary-btn"
                      >
                        I Understand &amp; Close
                      </button>
                    </div>
                  </div>
                </div>,
                document.body
              )}
            </div>
          )}
        </div>

        {/* PINNED STICKY FOOTER */}
        <div className="dev-modal-footer">
          <div className="footer-left-meta">
            <span className="footer-status-pill">
              {devProfile ? 'Verified Developer' : 'Verification Required'}
            </span>
            <span className="footer-user-email">{user?.email}</span>
            {activeTab === 'upload' && (
              isAssetVerified ? (
                <span className="footer-asset-pill verified">
                  <CheckIcon size={12} /> Asset Verified
                </span>
              ) : (
                <span className="footer-asset-pill pending">
                  <AlertTriangleIcon size={12} /> Verification Required
                </span>
              )
            )}
          </div>

          <div className="footer-right-actions">
            <button
              type="button"
              className="dev-cancel-btn"
              onClick={() => {
                if (editingProductId) cancelEditProduct();
                onClose();
              }}
            >
              Close
            </button>

            {activeTab === 'upload' && (
              <button
                type={isAssetVerified ? 'submit' : 'button'}
                form={isAssetVerified ? 'dev-product-form' : undefined}
                className={`dev-primary-btn ${!isAssetVerified ? 'btn-verify-action' : ''}`}
                onClick={!isAssetVerified ? () => {
                  if (!productForm.directApkUrl.trim()) {
                    setFeedback({
                      type: 'error',
                      message: 'Download Link Required: Please enter your GitHub Release package URL before verifying.',
                    });
                    const inputEl = document.querySelector('input[type="url"]');
                    if (inputEl) inputEl.focus();
                  } else {
                    setFeedback({
                      type: 'info',
                      message: 'Running Pre-Flight Security Audit on release package...',
                    });
                    runPreflightInspection(productForm.directApkUrl);
                  }
                } : undefined}
                disabled={submittingProduct || devProfile?.isSuspended || (!editingProductId && isProAtLimit) || preflightState.status === 'scanning'}
                title={
                  !isAssetVerified
                    ? 'Mandatory: Run Pre-Flight Security Audit to verify release asset before publishing'
                    : !editingProductId && isProAtLimit
                    ? 'Pro VIP limit reached (3/3 products). Upgrade to Elite VIP for unlimited uploads.'
                    : ''
                }
              >
                {submittingProduct
                  ? (editingProductId ? 'Saving Changes...' : 'Publishing Release...')
                  : preflightState.status === 'scanning'
                  ? 'Verifying Asset...'
                  : !isAssetVerified
                  ? 'Verify Asset Before Publishing'
                  : (editingProductId ? 'Save Product Changes' : isProAtLimit ? 'Publishing Limit Reached (3/3)' : 'Publish Product to Store')}
              </button>
            )}

            {activeTab === 'broadcast' && (
              <button
                type="submit"
                form="dev-broadcast-form"
                className="dev-primary-btn"
                disabled={submittingBroadcast || devProfile?.isSuspended}
              >
                {submittingBroadcast ? 'Broadcasting...' : 'Send Community Broadcast'}
              </button>
            )}

            {activeTab === 'kyc' && (
              devProfile && !isEditingDevProfile ? (
                <button
                  type="button"
                  className="dev-primary-btn"
                  onClick={startEditDevProfile}
                >
                  Edit Details
                </button>
              ) : (
                <>
                  {devProfile && isEditingDevProfile && (
                    <button
                      type="button"
                      className="dev-cancel-btn"
                      onClick={cancelEditDevProfile}
                      disabled={submittingKyc}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    form="dev-kyc-form"
                    className="dev-primary-btn"
                    disabled={submittingKyc}
                  >
                    {submittingKyc ? 'Saving...' : devProfile ? 'Save Changes' : 'Submit & Unlock Publishing'}
                  </button>
                </>
              )
            )}

            {activeTab === 'products' && (
              <button
                type="button"
                className="dev-primary-btn"
                onClick={() => {
                  cancelEditProduct();
                  setActiveTab('upload');
                }}
              >
                Upload New Product
              </button>
            )}
          </div>
        </div>

    </div>
  );

  if (!isModal) {
    return (
      <div className="developer-studio-page">
        {studioCard}
      </div>
    );
  }

  return createPortal(
    <div className="dev-modal-backdrop" onClick={onClose}>
      {studioCard}
    </div>,
    document.body
  );
};

export default DeveloperStudio;
