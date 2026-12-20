import StoreLoader from './StoreLoader';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { MAJOR_50_COUNTRIES } from '../utils/countries';
import { UNIFIED_CONSENT } from '../data/storeGovernance';
import './EditProfileModal.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const parseBannerSettings = (url, fallbackUsername = '') => {
  let posY = 50;
  let zoom = 1.0;
  let fit = 'contain';

  if (url) {
    const posMatch = url.match(/[#?&]vpos=([0-9.]+)/);
    if (posMatch) posY = Math.max(0, Math.min(100, Number(posMatch[1])));

    const zoomMatch = url.match(/[#?&]zoom=([0-9.]+)/);
    if (zoomMatch) zoom = Math.max(1.0, Math.min(2.0, Number(zoomMatch[1])));

    const fitMatch = url.match(/[#?&]fit=([a-z]+)/);
    if (fitMatch && ['cover', 'contain'].includes(fitMatch[1])) fit = fitMatch[1];
  }

  if (fallbackUsername && typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(`upper_banner_pos_${fallbackUsername.toLowerCase()}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (!url?.includes('vpos=') && parsed.posY !== undefined) posY = parsed.posY;
        if (!url?.includes('zoom=') && parsed.zoom !== undefined) zoom = parsed.zoom;
        if (!url?.includes('fit=') && parsed.fit !== undefined) fit = parsed.fit;
      }
    } catch (_) {}
  }

  return { posY, zoom, fit };
};

export const EditProfileModal = ({
  isOpen,
  onClose,
  developer,
  products = [],
  onProfileUpdated,
  onProductDeleted,
}) => {
  const { user, token, updateUserProfile, withdrawConsent, regrantConsent } = useAuth();
  const fileInputRef = useRef(null);
  const wasOpenRef = useRef(false);

  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'products' | 'consent'
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [coverPreview, setCoverPreview] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [location, setLocation] = useState('None');
  const [isLocationLocked, setIsLocationLocked] = useState(false);

  // Cover Banner Positioning & Scale Adjustment State
  const [bannerPosY, setBannerPosY] = useState(50);
  const [bannerBlur, setBannerBlur] = useState(5);
  const [bannerZoom, setBannerZoom] = useState(1.0);
  const [bannerFit, setBannerFit] = useState('contain');
  const dragStartYRef = useRef(null);
  const dragStartPosRef = useRef(50);

  const handleDragStart = (clientY) => {
    dragStartYRef.current = clientY;
    dragStartPosRef.current = bannerPosY;
  };

  const handleDragMove = (clientY) => {
    if (dragStartYRef.current === null) return;
    const deltaY = clientY - dragStartYRef.current;
    const sensitivity = 0.55;
    const newPos = Math.max(0, Math.min(100, Math.round(dragStartPosRef.current - deltaY * sensitivity)));
    setBannerPosY(newPos);
  };

  const handleDragEnd = () => {
    dragStartYRef.current = null;
  };

  // Form State
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Product Deletion State
  const [deletingProductId, setDeletingProductId] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [deleteError, setDeleteError] = useState('');

  // Consent State
  const [consentProcessing, setConsentProcessing] = useState(false);
  const [consentMsg, setConsentMsg] = useState(null);

  // Sync initial values only once when modal opens (guarded against background overwrites while editing)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current && developer) {
      wasOpenRef.current = true;

      setDisplayName(developer.displayName || '');
      setUsername(developer.username || '');

      // Resolve bio: replace legacy default placeholder text or empty with 'None'
      const rawBio = (developer.bio || user?.bio || '').trim();
      const isLegacyDefaultBio =
        rawBio === 'Verified Upper Store Creator. Building high-performance software and developer tools.' ||
        rawBio === 'Upper Store Community Member.' ||
        rawBio === 'Verified Upper Store creator crafting high-performance tools and applications.' ||
        rawBio === 'Upper Store Community Member exploring verified developer releases and utilities.' ||
        rawBio === 'Official Upper Store verified publishing house. Curating elite software, cybersecurity tools, utilities, and developer frameworks for the community.' ||
        rawBio === 'No bio';

      const initialBio = isLegacyDefaultBio || !rawBio ? 'None' : rawBio;
      setBio(initialBio);

      const existingBg = developer.coverImage || developer.banner || user?.coverImage || user?.banner || '';
      setCoverImage(existingBg);
      setCoverPreview(existingBg);
      const parsedSettings = parseBannerSettings(existingBg, developer.username || user?.username || '');
      setBannerBlur(developer.bannerBlur ?? 5);
      setBannerPosY(parsedSettings.posY);
      setBannerZoom(parsedSettings.zoom);
      setBannerFit(parsedSettings.fit);
      setUploadingCover(false);
      setDragActive(false);

      const existingLoc = (developer.location && developer.location.trim()) || (user?.location && user.location.trim()) || 'None';
      setLocation(existingLoc);

      const locked = Boolean(
        (existingLoc && existingLoc.toLowerCase() !== 'none') ||
        developer.locationLocked ||
        user?.locationLocked
      );
      setIsLocationLocked(locked);

      setErrorMessage('');
      setSuccessMessage('');
      setDeleteConfirmId(null);
      setDeleteError('');
      setActiveTab('details');
    } else if (!isOpen) {
      wasOpenRef.current = false;
    }
  }, [isOpen, developer]);

  // Lock background scroll when open
  useEffect(() => {
    if (isOpen) {
      const prevBodyOverflow = document.body.style.overflow;
      const prevDocOverflow = document.documentElement.style.overflow;
      const prevBodyTouch = document.body.style.touchAction;

      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';

      return () => {
        document.body.style.overflow = prevBodyOverflow;
        document.documentElement.style.overflow = prevDocOverflow;
        document.body.style.touchAction = prevBodyTouch;
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isOfficial = Boolean(
    developer?.isOfficial ||
    ['upperstore', 'upper-store', 'upper_store'].includes((developer?.username || '').toLowerCase())
  );

  // If viewing official store profile, non-admins or logged-out users are strictly forbidden from editing
  if (isOfficial && (!user || user.role !== 'admin')) {
    return null;
  }

  const isDev = Boolean(developer?.isDeveloper && products && products.length > 0);
  const userPlan = user?.membership?.plan || user?.vipPlan || developer?.vipPlan || developer?.membership?.plan || 'free';
  const isVipUser = Boolean(
    user?.role === 'admin' ||
    user?.isVip ||
    developer?.isVip ||
    userPlan === 'pro' ||
    userPlan === 'elite'
  );
  const canEditUsername = !isOfficial && isVipUser;
  const activeAuthToken = isOfficial
    ? localStorage.getItem('adminToken')
    : (token || localStorage.getItem('upper_user_token'));

  // Direct ImageKit File Upload from local computer
  const handleFileSelected = async (file) => {
    if (!file) return;

    setErrorMessage('');
    setSuccessMessage('');

    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setErrorMessage('Invalid file format. Please select an image file (JPG, PNG, WEBP, or GIF).');
      return;
    }

    const maxBytes = 8 * 1024 * 1024; // 8MB limit
    if (file.size > maxBytes) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMessage(`Selected image is too large (${sizeMB}MB). Maximum allowed size is 8MB.`);
      return;
    }

    // Instant local preview
    const localUrl = URL.createObjectURL(file);
    setCoverPreview(localUrl);
    setUploadingCover(true);

    try {
      const formData = new FormData();
      formData.append('coverImage', file);

      const uploadUrl = isOfficial
        ? `${API_BASE}/api/developers/official/cover-image`
        : `${API_BASE}/api/auth/user/cover-image`;

      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeAuthToken}`,
        },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to upload background image to ImageKit.');
      }

      const cdnUrl = data.coverImage || localUrl;
      const finalCoverWithSettings = `${cdnUrl.split('#')[0]}#vpos=${bannerPosY}&zoom=${bannerZoom}&fit=${bannerFit}`;
      setCoverImage(finalCoverWithSettings);
      setCoverPreview(cdnUrl);
      setSuccessMessage('Background image uploaded! Adjust its alignment, zoom, or fit below.');

      if (!isOfficial && updateUserProfile) {
        updateUserProfile({ coverImage: finalCoverWithSettings, banner: finalCoverWithSettings });
      }

      if (onProfileUpdated) {
        onProfileUpdated({
          displayName: isOfficial ? (displayName || 'Upper Store Official') : displayName,
          username: isOfficial ? 'upperstore' : username,
          bio,
          coverImage: finalCoverWithSettings,
          banner: finalCoverWithSettings,
          location,
          locationLocked: isLocationLocked,
        });
      }
    } catch (err) {
      console.error('ImageKit upload error:', err);
      setErrorMessage(err.message || 'Error uploading background image.');
      setCoverPreview(coverImage);
    } finally {
      setUploadingCover(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Remove Cover Image (reverts back to luxury dark mesh)
  const handleRemoveCover = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    setCoverImage('');
    setCoverPreview('');
    setBannerPosY(50);
    setBannerZoom(1.0);
    setBannerFit('contain');
    try {
      localStorage.removeItem(`upper_banner_pos_${(developer?.username || user?.username || '').toLowerCase()}`);
    } catch (_) {}

    try {
      const deleteUrl = isOfficial
        ? `${API_BASE}/api/developers/official/cover-image`
        : `${API_BASE}/api/auth/user/cover-image`;

      await fetch(deleteUrl, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${activeAuthToken}`,
        },
      });

      if (!isOfficial && updateUserProfile) {
        updateUserProfile({ coverImage: '', banner: '' });
      }

      if (onProfileUpdated) {
        onProfileUpdated({
          displayName: isOfficial ? (displayName || 'Upper Store Official') : displayName,
          username: isOfficial ? 'upperstore' : username,
          bio,
          coverImage: '',
          banner: '',
          location,
          locationLocked: isLocationLocked,
        });
      }

      setSuccessMessage('Background image removed. Reverted to default cover.');
    } catch (err) {
      console.warn('Remove cover failed:', err);
    }
  };

  // Validate and submit unified profile changes
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const cleanName = displayName.trim();
    if (!cleanName || cleanName.length < 2) {
      setErrorMessage('Display name must be at least 2 characters.');
      return;
    }
    if (cleanName.length > 50) {
      setErrorMessage('Display name cannot exceed 50 characters.');
      return;
    }
    if (/[<>]/.test(cleanName)) {
      setErrorMessage('Display name cannot contain angle brackets (< or >).');
      return;
    }

    const cleanUser = username.replace(/^@/, '').trim().toLowerCase();
    if (!cleanUser) {
      setErrorMessage('Username is required.');
      return;
    }
    if (cleanUser.length < 3 || cleanUser.length > 16) {
      setErrorMessage('Username must be between 3 and 16 characters.');
      return;
    }
    if (!/^[a-z0-9_.]+$/.test(cleanUser)) {
      setErrorMessage('Username can only contain small letters (a-z), numbers (0-9), underscores (_), and dots (.).');
      return;
    }

    const currentHandle = (developer?.username || user?.username || '').replace(/^@/, '').trim().toLowerCase();
    if (cleanUser !== currentHandle) {
      if (!isVipUser) {
        setErrorMessage('Username changes are strictly restricted to active VIP Club members (Pro and Elite). Non-premium accounts cannot change their username handle.');
        return;
      }
      if (/^[._]|[._]$/.test(cleanUser) || cleanUser.includes('..')) {
        setErrorMessage('Username cannot start or end with a dot or underscore, or contain consecutive dots.');
        return;
      }
      if (/^\d+$/.test(cleanUser)) {
        setErrorMessage('Username cannot be only numbers; include at least one lowercase letter.');
        return;
      }
    }

    const cleanBio = bio.trim().slice(0, 500) || 'None';
    const resolvedCover = (coverImage || '').trim();
    if (resolvedCover) {
      try {
        const parsedCover = new URL(resolvedCover);
        if (parsedCover.protocol !== 'https:' && parsedCover.protocol !== 'http:') {
          setErrorMessage('Cover image URL must use http:// or https://.');
          return;
        }
      } catch {
        setErrorMessage('Cover image URL is invalid.');
        return;
      }
    }
    const finalCover = resolvedCover
      ? `${resolvedCover.split('#')[0]}#vpos=${bannerPosY}&zoom=${bannerZoom}&fit=${bannerFit}`
      : '';

    try {
      localStorage.setItem(`upper_banner_pos_${cleanUser}`, JSON.stringify({
        posY: bannerPosY,
        zoom: bannerZoom,
        fit: bannerFit,
      }));
    } catch (_) {}

    const payload = {
      displayName: cleanName,
      username: cleanUser,
      bio: cleanBio,
      bannerBlur,
      coverImage: finalCover,
    };

    if (!isLocationLocked) {
      const cleanLoc = (location || '').trim();
      payload.location = cleanLoc ? cleanLoc.slice(0, 80) : 'None';
    }

    setSaving(true);
    try {
      const saveUrl = isOfficial
        ? `${API_BASE}/api/developers/official/profile`
        : `${API_BASE}/api/auth/user/profile`;

      const res = await fetch(saveUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeAuthToken}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to update profile.');
      }

      // Update AuthContext user so navbar and state stay in sync (personal profiles only)
      if (!isOfficial && updateUserProfile && data.user) {
        updateUserProfile({
          displayName: data.user.displayName,
          username: data.user.username,
          bio: data.user.bio,
          bannerBlur,
          coverImage: data.user.coverImage,
          banner: data.user.coverImage,
          location: data.user.location,
          locationLocked: data.user.locationLocked,
        });
      }

      setSuccessMessage(isOfficial ? 'Upper Store Official profile updated successfully!' : 'Profile updated successfully!');

      if (onProfileUpdated) {
        onProfileUpdated({
          displayName: isOfficial ? (displayName || 'Upper Store Official') : cleanName,
          username: isOfficial ? 'upperstore' : cleanUser,
          bio: cleanBio,
          bannerBlur,
          coverImage: finalCover,
          banner: finalCover,
          location: isOfficial ? location : (data.user?.location || (isLocationLocked ? location : (payload.location || 'None'))),
          locationLocked: isOfficial ? isLocationLocked : Boolean(data.user?.locationLocked || isLocationLocked || (payload.location && payload.location.toLowerCase() !== 'none')),
        });
      }

      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (err) {
      setErrorMessage(err.message || 'Error saving profile.');
    } finally {
      setSaving(false);
    }
  };

  // Remove / Delete a product from developer's profile
  const handleDeleteProduct = async (productId) => {
    setDeleteError('');
    setDeletingProductId(productId);

    try {
      const res = await fetch(`${API_BASE}/api/products/${productId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to remove product.');
      }

      if (onProductDeleted) {
        onProductDeleted(productId);
      }
      setDeleteConfirmId(null);
    } catch (err) {
      setDeleteError(err.message || 'Error removing product.');
    } finally {
      setDeletingProductId(null);
    }
  };

  // Consent Withdrawal Handler
  const handleWithdrawConsentClick = async () => {
    const confirmWithdraw = window.confirm(UNIFIED_CONSENT.withdrawConfirmMessage);
    if (!confirmWithdraw) return;

    setConsentProcessing(true);
    setConsentMsg(null);
    try {
      const data = await withdrawConsent();
      setConsentMsg({
        type: 'success',
        text: data.message || 'Consent has been successfully withdrawn.',
      });
    } catch (err) {
      setConsentMsg({ type: 'error', text: err.message || 'Failed to withdraw consent.' });
    } finally {
      setConsentProcessing(false);
    }
  };

  // Consent Re-grant Handler
  const handleRegrantConsentClick = async () => {
    setConsentProcessing(true);
    setConsentMsg(null);
    try {
      const data = await regrantConsent();
      setConsentMsg({
        type: 'success',
        text: data.message || 'Consent has been successfully re-granted.',
      });
    } catch (err) {
      setConsentMsg({ type: 'error', text: err.message || 'Failed to re-grant consent.' });
    } finally {
      setConsentProcessing(false);
    }
  };

  const modalContent = (
    <div className="edit-profile-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="edit-profile-modal-box" onClick={(e) => e.stopPropagation()}>
        {/* HEADER */}
        <div className="edit-profile-header">
          <div className="edit-profile-title-wrap">
            <div className="edit-profile-header-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
              </svg>
            </div>
            <div>
              <h3 className="edit-profile-title">{isOfficial ? 'Edit Official Store Profile' : 'Edit Profile'}</h3>
              <p className="edit-profile-subtitle">
                {isOfficial
                  ? 'Update Upper Store Official page details, background banner, and bio.'
                  : 'Update your personal details, background image, location, and bio.'}
              </p>
            </div>
          </div>
          <button className="edit-profile-close-btn" onClick={onClose} aria-label="Close modal">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        {/* TABS (Profile Details, Manage Software, and Consent) */}
        {!isOfficial && (
          <div className="edit-profile-tabs">
            <button
              type="button"
              className={`edit-profile-tab ${activeTab === 'details' ? 'active' : ''}`}
              onClick={() => setActiveTab('details')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <span>Profile Details</span>
            </button>
            {isDev && (
              <button
                type="button"
                className={`edit-profile-tab ${activeTab === 'products' ? 'active' : ''}`}
                onClick={() => setActiveTab('products')}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="16.5" y1="9.4" x2="7.5" y2="4.21"></line>
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
                  <line x1="12" y1="22.08" x2="12" y2="12"></line>
                </svg>
                <span>Manage Software ({products.length})</span>
              </button>
            )}
            <button
              type="button"
              className={`edit-profile-tab ${activeTab === 'consent' ? 'active' : ''}`}
              onClick={() => setActiveTab('consent')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                <polyline points="9 12 11 14 15 10"></polyline>
              </svg>
              <span>Consent &amp; Privacy</span>
              {user?.consentStatus === 'withdrawn' ? (
                <span style={{ fontSize: '0.68rem', color: '#f87171', background: 'rgba(239, 68, 68, 0.2)', padding: '1px 6px', borderRadius: '10px', marginLeft: '4px' }}>Withdrawn</span>
              ) : (
                <span style={{ fontSize: '0.68rem', color: '#4ade80', background: 'rgba(74, 222, 128, 0.2)', padding: '1px 6px', borderRadius: '10px', marginLeft: '4px' }}>Active</span>
              )}
            </button>
          </div>
        )}

        {/* TAB 1: PROFILE DETAILS FORM */}
        {activeTab === 'details' && (
          <form className="edit-profile-body" onSubmit={handleSaveProfile}>
            {errorMessage && (
              <div className="edit-profile-alert error">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                <span>{errorMessage}</span>
              </div>
            )}

            {successMessage && (
              <div className="edit-profile-alert success">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                <span>{successMessage}</span>
              </div>
            )}

            {/* Display Name */}
            <div className="edit-form-group">
              <label htmlFor="edit-profile-name" className="edit-form-label">
                Display Name
              </label>
              <input
                id="edit-profile-name"
                type="text"
                className="edit-form-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={50}
                required
                placeholder="Your full name or organization"
              />
              <span className="edit-form-hint">Visible to all visitors on your public profile.</span>
            </div>

            {/* Username Handle */}
            <div className="edit-form-group">
              <div className="edit-form-label-row">
                <label htmlFor="edit-profile-handle" className="edit-form-label">
                  Username Handle
                </label>
                {!canEditUsername && (
                  <span className="edit-locked-vip-pill" title="Username changes are strictly reserved for VIP Club members">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                    </svg>
                    {isOfficial ? 'Permanent' : 'VIP Exclusive'}
                  </span>
                )}
              </div>
              <div className="edit-handle-input-wrap">
                <span className="edit-handle-prefix">@</span>
                <input
                  id="edit-profile-handle"
                  type="text"
                  className={`edit-form-input handle-input ${!canEditUsername ? 'locked-input' : ''}`}
                  value={username}
                  onChange={(e) => {
                    if (canEditUsername) {
                      setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 16));
                    }
                  }}
                  disabled={!canEditUsername}
                  maxLength={16}
                  required
                  placeholder="username"
                />
              </div>
              <span className="edit-form-hint">
                {isOfficial
                  ? 'Official Upper Store system creator handle (Permanent).'
                  : !isVipUser
                  ? 'Notice: Non-premium accounts cannot change their username handle. Upgrade to VIP Club (Pro or Elite) to unlock custom handle changes.'
                  : 'Small letters (a-z), numbers (0-9), underscores (_), and dots (.) only (3 to 16 characters).'}
              </span>
            </div>

            {/* Background / Cover Image (ImageKit Computer Upload) */}
            <div className="edit-form-group">
              <div className="edit-form-label-row">
                <label className="edit-form-label">
                  Background / Cover Image
                </label>
              </div>

              {/* Hidden file input */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="edit-file-hidden-input"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleFileSelected(e.target.files[0]);
                }}
                disabled={uploadingCover}
              />

              {/* Preview Card with Image, Drag-to-Reposition, and Adjustments Panel (Adjustable while uploading) */}
              {coverPreview ? (
                <div className="edit-cover-preview-wrapper">
                  <div
                    className="edit-cover-preview-card"
                    onMouseDown={(e) => handleDragStart(e.clientY)}
                    onMouseMove={(e) => {
                      if (e.buttons === 1) handleDragMove(e.clientY);
                    }}
                    onMouseUp={handleDragEnd}
                    onMouseLeave={handleDragEnd}
                    onTouchStart={(e) => {
                      if (e.touches?.[0]) handleDragStart(e.touches[0].clientY);
                    }}
                    onTouchMove={(e) => {
                      if (e.touches?.[0]) handleDragMove(e.touches[0].clientY);
                    }}
                    onTouchEnd={handleDragEnd}
                    title="Click and drag up or down to reposition the visible banner area"
                  >
                    {/* Ambient blurred backdrop for contained/scaled mode */}
                    <div
                      className="edit-cover-ambient-blur"
                      style={{
                        backgroundImage: `url(${coverPreview.split('#')[0]})`,
                      }}
                      aria-hidden="true"
                    />
                    <img
                      src={coverPreview.split('#')[0]}
                      alt="Cover preview"
                      className="edit-cover-preview-banner"
                      style={{
                        filter: `blur(${bannerBlur}px)`,
                        objectFit: bannerFit,
                        objectPosition: `center ${bannerPosY}%`,
                        transform: bannerZoom > 1 ? `scale(${bannerZoom})` : undefined,
                        transformOrigin: `center ${bannerPosY}%`,
                      }}
                      onError={(e) => {
                        e.target.style.display = 'none';
                      }}
                    />
                    <div className="edit-cover-preview-overlay">
                      <div className="edit-cover-status-badges">
                        <div className="edit-cover-drag-badge">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                            <line x1="12" y1="9" x2="12" y2="21"></line>
                            <polyline points="7 14 12 9 17 14"></polyline>
                          </svg>
                          <span>Drag to reposition</span>
                        </div>
                        {uploadingCover && (
                          <div className="edit-cover-uploading-live-badge">
                            <StoreLoader variant="icon" />
                            <span>Uploading...</span>
                          </div>
                        )}
                      </div>
                      <div className="edit-cover-preview-actions">
                        <button
                          type="button"
                          className="edit-cover-action-btn replace"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="17 8 12 3 7 8"></polyline>
                            <line x1="12" y1="3" x2="12" y2="15"></line>
                          </svg>
                          <span>Replace</span>
                        </button>
                        <button
                          type="button"
                          className="edit-cover-action-btn remove"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveCover();
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                          </svg>
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Adjustment Controls Panel */}
                  <div className="edit-cover-adjust-panel">
                    <div className="edit-adjust-header">
                      <span className="edit-adjust-title">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="3"></circle>
                          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                        </svg>
                        Adjust Banner Position &amp; Scale
                      </span>

                      {/* Fit Mode Toggle */}
                      <div className="edit-fit-toggle">
                        <button
                          type="button"
                          className={`edit-fit-btn ${bannerFit === 'cover' ? 'active' : ''}`}
                          onClick={() => setBannerFit('cover')}
                          title="Fill entire fixed frame"
                        >
                          Cover (Fill)
                        </button>
                        <button
                          type="button"
                          className={`edit-fit-btn ${bannerFit === 'contain' ? 'active' : ''}`}
                          onClick={() => setBannerFit('contain')}
                          title="Show full original image without cropping"
                        >
                          Contain (Fit)
                        </button>
                      </div>
                    </div>

                    {/* Vertical Alignment Slider */}
                    <div className="edit-adjust-row">
                      <div className="edit-adjust-label-row">
                        <span className="edit-adjust-label">Vertical Position (Y-Axis)</span>
                        <span className="edit-adjust-val-badge">
                          {bannerPosY === 0 ? 'Top (0%)' : bannerPosY === 50 ? 'Center (50%)' : bannerPosY === 100 ? 'Bottom (100%)' : `${bannerPosY}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={bannerPosY}
                        onChange={(e) => setBannerPosY(Number(e.target.value))}
                        className="edit-adjust-slider"
                        aria-label="Adjust banner vertical position"
                      />
                      <div className="edit-adjust-presets">
                        <button
                          type="button"
                          className={`edit-preset-btn ${bannerPosY === 0 ? 'active' : ''}`}
                          onClick={() => setBannerPosY(0)}
                        >
                          Top
                        </button>
                        <button
                          type="button"
                          className={`edit-preset-btn ${bannerPosY === 50 ? 'active' : ''}`}
                          onClick={() => setBannerPosY(50)}
                        >
                          Center
                        </button>
                        <button
                          type="button"
                          className={`edit-preset-btn ${bannerPosY === 100 ? 'active' : ''}`}
                          onClick={() => setBannerPosY(100)}
                        >
                          Bottom
                        </button>
                      </div>
                    </div>

                    {/* Zoom / Scale Slider */}
                    <div className="edit-adjust-row">
                      <div className="edit-adjust-label-row">
                        <span className="edit-adjust-label">Zoom Scale</span>
                        <span className="edit-adjust-val-badge">{bannerZoom.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min="1.0"
                        max="2.0"
                        step="0.05"
                        value={bannerZoom}
                        onChange={(e) => setBannerZoom(Number(e.target.value))}
                        className="edit-adjust-slider"
                        aria-label="Adjust banner zoom scale"
                      />
                      <div className="edit-adjust-presets">
                        <button
                          type="button"
                          className={`edit-preset-btn ${bannerZoom === 1.0 ? 'active' : ''}`}
                          onClick={() => setBannerZoom(1.0)}
                        >
                          Reset 1.0x
                        </button>
                        <button
                          type="button"
                          className={`edit-preset-btn ${bannerZoom === 1.25 ? 'active' : ''}`}
                          onClick={() => setBannerZoom(1.25)}
                        >
                          1.25x
                        </button>
                        <button
                          type="button"
                          className={`edit-preset-btn ${bannerZoom === 1.5 ? 'active' : ''}`}
                          onClick={() => setBannerZoom(1.5)}
                        >
                          1.5x
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* Upload Dropzone (When no custom image is set) */
                <div
                  className={`edit-cover-dropzone ${dragActive ? 'drag-over' : ''}`}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (e.dataTransfer.files?.[0]) handleFileSelected(e.dataTransfer.files[0]);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <div className="edit-dropzone-icon">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                      <circle cx="8.5" cy="8.5" r="1.5"></circle>
                      <polyline points="21 15 16 10 5 21"></polyline>
                    </svg>
                  </div>
                  <div className="edit-dropzone-text">
                    <span className="edit-dropzone-headline">Upload background image from computer</span>
                    <span className="edit-dropzone-subline">Click to browse or drag and drop an image</span>
                  </div>
                  <span className="edit-dropzone-meta">JPG, PNG, WEBP, GIF · Up to 8MB</span>
                </div>
              )}
              <div className="edit-cover-adjust-panel">
                {!coverPreview && developer.avatar && (
                  <div style={{ overflow: 'hidden', borderRadius: 10, height: 100 }}>
                    <img src={developer.avatar} alt="Profile background preview"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', filter: `blur(${bannerBlur}px)`, opacity: 0.52 }} />
                  </div>
                )}
                <div className="edit-adjust-row">
                  <div className="edit-adjust-label-row">
                    <label htmlFor="profile-blur" className="edit-adjust-label">Background blur</label>
                    <output htmlFor="profile-blur" className="edit-adjust-val-badge">{bannerBlur} px</output>
                  </div>
                  <input id="profile-blur" className="edit-adjust-slider" type="range"
                    min="0" max="20" step="1" value={bannerBlur}
                    onChange={event => setBannerBlur(Number(event.target.value))} />
                  <span className="edit-form-hint">Choose 0 for a sharp image. The default is 5 px.</span>
                </div>
              </div>
            </div>

            {/* Location (Default None, Can be updated only ONCE) */}
            <div className="edit-form-group">
              <div className="edit-form-label-row">
                <label htmlFor="edit-profile-location" className="edit-form-label">
                  Location
                </label>
                {isLocationLocked && (
                  <span className="edit-locked-badge">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                      <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                    </svg>
                    Locked · Permanent
                  </span>
                )}
              </div>
              <div className="edit-select-wrap">
                <select
                  id="edit-profile-location"
                  className={`edit-form-select ${isLocationLocked ? 'locked-select' : ''}`}
                  value={location}
                  onChange={(e) => {
                    if (!isLocationLocked) setLocation(e.target.value);
                  }}
                  disabled={isLocationLocked}
                >
                  <option value="None">None (Default)</option>
                  {location && location !== 'None' && !MAJOR_50_COUNTRIES.includes(location) && (
                    <option value={location}>{location} (Custom)</option>
                  )}
                  {MAJOR_50_COUNTRIES.map((country) => (
                    <option key={country} value={country}>
                      {country}
                    </option>
                  ))}
                </select>
              </div>
              <span className="edit-form-hint">
                {isLocationLocked
                  ? 'Your account location has already been verified and locked. It cannot be altered.'
                  : 'Notice: Location by default is None. You can set it ONCE throughout the lifetime of this account.'}
              </span>
            </div>

            {/* Bio */}
            <div className="edit-form-group">
              <div className="edit-form-label-row">
                <label htmlFor="edit-profile-bio" className="edit-form-label">
                  Bio / Summary
                </label>
                <span className="edit-char-counter">{bio.length} / 500</span>
              </div>
              <textarea
                id="edit-profile-bio"
                className="edit-form-textarea"
                rows={4}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={500}
                placeholder="Share a short summary about your engineering skills, applications, or interests..."
              />
            </div>

            {/* ACTIONS */}
            <div className="edit-profile-footer">
              <button type="button" className="edit-btn secondary" onClick={onClose} disabled={saving || uploadingCover}>
                Cancel
              </button>
              <button type="submit" className="edit-btn primary" disabled={saving || uploadingCover}>
                {saving ? 'Saving Changes...' : 'Save Profile Changes'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: MANAGE PUBLISHED SOFTWARE */}
        {activeTab === 'products' && (
          <div className="edit-profile-body">
            {deleteError && (
              <div className="edit-profile-alert error">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="8" x2="12" y2="12"></line>
                  <line x1="12" y1="16" x2="12.01" y2="16"></line>
                </svg>
                <span>{deleteError}</span>
              </div>
            )}

            <p className="edit-products-subtitle">
              Manage the software releases published under your profile. You can permanently remove any application from your profile and store catalog.
            </p>

            {products && products.length > 0 ? (
              <div className="edit-products-list">
                {products.map((p) => {
                  const displayImg = p.logo || p.image || p.imageUrl1 || '/logo.png';
                  const isConfirming = deleteConfirmId === p.id;
                  const isDeleting = deletingProductId === p.id;

                  return (
                    <div key={p.id} className="edit-product-item">
                      <div className="edit-product-item-left">
                        <img
                          src={displayImg}
                          alt={p.title}
                          className="edit-product-icon"
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = '/logo.png';
                          }}
                        />
                        <div className="edit-product-meta">
                          <h4 className="edit-product-title">{p.title}</h4>
                          <div className="edit-product-tags">
                            <span className="edit-p-tag">{p.category || 'App'}</span>
                            <span className="edit-p-tag">v{p.version || '1.0.0'}</span>
                            <span className="edit-p-tag">{p.downloadsCount || p.downloads || 0} downloads</span>
                          </div>
                        </div>
                      </div>

                      <div className="edit-product-item-actions">
                        {!isConfirming ? (
                          <button
                            type="button"
                            className="edit-product-delete-btn"
                            onClick={() => {
                              setDeleteConfirmId(p.id);
                              setDeleteError('');
                            }}
                            title="Remove this application from profile"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6"></polyline>
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                              <line x1="10" y1="11" x2="10" y2="17"></line>
                              <line x1="14" y1="11" x2="14" y2="17"></line>
                            </svg>
                            <span>Remove</span>
                          </button>
                        ) : (
                          <div className="edit-confirm-group">
                            <span className="edit-confirm-msg">Delete release?</span>
                            <button
                              type="button"
                              className="edit-confirm-btn delete"
                              onClick={() => handleDeleteProduct(p.id)}
                              disabled={isDeleting}
                            >
                              {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                            </button>
                            <button
                              type="button"
                              className="edit-confirm-btn cancel"
                              onClick={() => setDeleteConfirmId(null)}
                              disabled={isDeleting}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="edit-no-products">
                <p>No published applications in your profile.</p>
              </div>
            )}

            <div className="edit-profile-footer">
              <button type="button" className="edit-btn secondary" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: CONSENT & PRIVACY RIGHTS */}
        {activeTab === 'consent' && (
          <div className="edit-profile-body">
            {consentMsg && (
              <div className={`edit-profile-alert ${consentMsg.type}`}>
                {consentMsg.type === 'success' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                  </svg>
                )}
                <span>{consentMsg.text}</span>
              </div>
            )}

            <div style={{ background: user?.consentStatus === 'withdrawn' ? 'rgba(239, 68, 68, 0.08)' : 'linear-gradient(135deg, rgba(16, 185, 129, 0.1) 0%, rgba(20, 16, 32, 0.4) 100%)', border: user?.consentStatus === 'withdrawn' ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '16px', padding: '1.25rem', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.85rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ background: user?.consentStatus === 'withdrawn' ? '#ef4444' : '#10b981', color: '#fff', width: '34px', height: '34px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {user?.consentStatus === 'withdrawn' ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="15" y1="9" x2="9" y2="15"></line>
                        <line x1="9" y1="9" x2="15" y2="15"></line>
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                    )}
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.05rem', color: '#ffffff' }}>
                      {user?.consentStatus === 'withdrawn' ? 'Data Processing Consent: Withdrawn' : 'Data Processing Consent: Active'}
                    </h4>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.8rem', color: user?.consentStatus === 'withdrawn' ? '#fca5a5' : '#a7f3d0' }}>
                      Personal Data Protection &amp; Privacy Rights
                    </p>
                  </div>
                </div>

                {user?.consentStatus === 'withdrawn' ? (
                  <button
                    type="button"
                    onClick={handleRegrantConsentClick}
                    disabled={consentProcessing}
                    className="edit-btn primary"
                    style={{ padding: '0.45rem 1rem', fontSize: '0.82rem' }}
                  >
                    {consentProcessing ? 'Re-granting...' : 'Re-grant Consent'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleWithdrawConsentClick}
                    disabled={consentProcessing}
                    style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.45)', color: '#fca5a5', padding: '0.45rem 1rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                    title="Withdraw consent"
                  >
                    {consentProcessing ? 'Withdrawing...' : 'Withdraw Consent'}
                  </button>
                )}
              </div>

              <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid rgba(255, 255, 255, 0.1)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.85rem', fontSize: '0.82rem' }}>
                <div>
                  <span style={{ color: '#94a3b8', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Consent Status</span>
                  <strong style={{ color: user?.consentStatus === 'withdrawn' ? '#ef4444' : '#10b981' }}>
                    {user?.consentStatus === 'withdrawn' ? 'Withdrawn' : 'Active'}
                  </strong>
                </div>
                <div>
                  <span style={{ color: '#94a3b8', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Consent Accepted On</span>
                  <strong style={{ color: '#ffffff' }}>
                    {user?.consentAcceptedAt || user?.createdAt
                      ? new Date(user?.consentAcceptedAt || user?.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                      : 'Recorded upon registration'}
                  </strong>
                </div>
                {user?.consentWithdrawnAt && (
                  <div>
                    <span style={{ color: '#94a3b8', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Consent Withdrawn On</span>
                    <strong style={{ color: '#fca5a5' }}>
                      {new Date(user.consentWithdrawnAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </strong>
                  </div>
                )}
                {user?.developerConsentAcceptedAt && (
                  <div>
                    <span style={{ color: '#94a3b8', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Developer Consent Accepted</span>
                    <strong style={{ color: '#ffffff' }}>
                      {new Date(user.developerConsentAcceptedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </strong>
                  </div>
                )}
                {user?.developerConsentWithdrawnAt && (
                  <div>
                    <span style={{ color: '#94a3b8', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block' }}>Developer Consent Withdrawn</span>
                    <strong style={{ color: '#fca5a5' }}>
                      {new Date(user.developerConsentWithdrawnAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </strong>
                  </div>
                )}
              </div>
            </div>

            <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '14px', padding: '1rem', fontSize: '0.82rem', color: '#cbd5e1', lineHeight: 1.5 }}>
              <h5 style={{ margin: '0 0 0.35rem 0', color: '#ff4a4a', fontSize: '0.88rem' }}>{UNIFIED_CONSENT.title}</h5>
              <p style={{ margin: '0 0 0.65rem 0', fontSize: '0.76rem', color: '#94a3b8' }}>
                {UNIFIED_CONSENT.subtitle}
              </p>
              {UNIFIED_CONSENT.clauses.map((clause) => (
                <p key={clause.id} style={{ margin: '0 0 0.45rem 0' }}>
                  <strong>{clause.title}:</strong> {clause.text}
                </p>
              ))}
              <p style={{ margin: '0.5rem 0 0 0' }}>
                Review full documents:{' '}
                <a href="/policies#privacy" target="_blank" rel="noopener noreferrer" style={{ color: '#ff4a4a', textDecoration: 'underline' }}>
                  Privacy Policy
                </a>
                {' '}·{' '}
                <a href="/policies#terms" target="_blank" rel="noopener noreferrer" style={{ color: '#ff4a4a', textDecoration: 'underline' }}>
                  Terms of Service
                </a>
              </p>
            </div>

            <div className="edit-profile-footer" style={{ marginTop: '1.25rem' }}>
              <button type="button" className="edit-btn secondary" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default EditProfileModal;
