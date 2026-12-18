import ProductShare from './ProductShare';
import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { recordUserDownload, getProductDownloadCount, getSecureDownloadUrl, isDirectDownloadFile, getProductDownloadFilename, isDownloadInCooldown } from '../utils/downloadTracker';
import TermsAcceptanceModal from './TermsAcceptanceModal';
import ProductReviewsModal from './ProductReviewsModal';
import CheckoutModal from './CheckoutModal';
import VipClubModal from './VipClubModal';
import { CrownIcon, DiamondIcon, SparkleIcon, LockIcon, CheckIcon, ArrowRightIcon, CloseIcon } from './Icons';
import MarkdownViewer from './MarkdownViewer';
import './ProductDetailModal.css';
import ExpandedProduct from './ExpandedProduct';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const ProductDetailModal = ({ product, onClose }) => {
  const { user, token, isLoggedIn, openAuthModal, regrantConsent } = useAuth();
  const [downloadCount, setDownloadCount] = useState(() => getProductDownloadCount(product?.id, product?.downloadCount));
  const [downloadCooldown, setDownloadCooldown] = useState(false);
  const downloadCooldownTimerRef = useRef(null);
  const [termsModalOpen, setTermsModalOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('terms') === '1';
    }
    return false;
  });
  const [reviewModalOpen, setReviewModalOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('reviews') === '1';
    }
    return false;
  });
  const [checkoutOpen, setCheckoutOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('checkout') === '1';
    }
    return false;
  });
  const [checkoutPlan, setCheckoutPlan] = useState('pro');
  const [vipModalOpen, setVipModalOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('vip') === '1';
    }
    return false;
  });
  const [feePaid, setFeePaid] = useState(() => {
    try {
      return typeof window !== 'undefined' && localStorage.getItem(`upper_paid_fee_${product?.id}`) === 'true';
    } catch {
      return false;
    }
  });
  const [copiedSha, setCopiedSha] = useState(false);
  const [permissionsModalOpen, setPermissionsModalOpen] = useState(false);
  const [releaseNotesModalOpen, setReleaseNotesModalOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [expandedImage, setExpandedImage] = useState(null);
  const lightboxImages = useRef([]);

  // Phone and PC browser Back button support and history synchronization
  const modalHistoryKeyRef = useRef(`upper-product-${product?.id || 'modal'}-${Date.now()}`);
  const submodalPushedRef = useRef(false);
  const activeSubmodalRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Reset sub-views and per-product state whenever the selected product changes
  useEffect(() => {
    setReviewModalOpen(false);
    setReleaseNotesModalOpen(false);
    setPermissionsModalOpen(false);
    setTermsModalOpen(false);
    setCopiedSha(false);
    setExpandedImage(null);
    setPlaying(false);
    setDownloadCount(getProductDownloadCount(product?.id, product?.downloadCount));
    try {
      setFeePaid(
        typeof window !== 'undefined' &&
          localStorage.getItem(`upper_paid_fee_${product?.id}`) === 'true'
      );
    } catch {
      setFeePaid(false);
    }
  }, [product?.id]);

  useEffect(() => {
    try {
      setFeePaid(localStorage.getItem(`upper_paid_fee_${product?.id}`) === 'true');
    } catch {
      setFeePaid(false);
    }
  }, [product?.id]);

  useEffect(() => {
    const handleFeePaid = (e) => {
      if (e.detail?.productId === product?.id) {
        setFeePaid(true);
      }
    };
    window.addEventListener('downloadFeePaid', handleFeePaid);
    return () => window.removeEventListener('downloadFeePaid', handleFeePaid);
  }, [product?.id]);

  useEffect(() => {
    if (product?.id) {
      setDownloadCount(getProductDownloadCount(product.id, product.downloadCount));
    }
  }, [product]);

  useEffect(() => {
    const handleUpdate = () => {
      if (product?.id) {
        setDownloadCount(getProductDownloadCount(product.id, product.downloadCount));
      }
    };
    window.addEventListener('productDownloadsUpdated', handleUpdate);
    return () => window.removeEventListener('productDownloadsUpdated', handleUpdate);
  }, [product]);

  const [feeSettings, setFeeSettings] = useState({
    enabled: true,
    amount: 19,
    loaded: false,
  });

  useEffect(() => {
    let isMounted = true;
    const fetchFeeSettings = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/settings/platform-fee`);
        if (res.ok) {
          const data = await res.json();
          if (isMounted) {
            setFeeSettings({
              enabled: data.enabled !== false,
              amount: typeof data.amount === 'number' ? data.amount : 19,
              loaded: true,
            });
          }
        }
      } catch (e) {
        // Fallback remains enabled: true, amount: 19
      }
    };
    fetchFeeSettings();

    const handleFeeSettingsUpdated = (e) => {
      if (e.detail) {
        setFeeSettings({
          enabled: e.detail.enabled !== false,
          amount: typeof e.detail.amount === 'number' ? e.detail.amount : 19,
          loaded: true,
        });
      } else {
        fetchFeeSettings();
      }
    };
    window.addEventListener('platformFeeUpdated', handleFeeSettingsUpdated);
    return () => {
      isMounted = false;
      window.removeEventListener('platformFeeUpdated', handleFeeSettingsUpdated);
    };
  }, [API_BASE]);

  const [isBanned, setIsBanned] = useState(Boolean(user?.isBanned));

  useEffect(() => {
    if (!user || !user.email) {
      setIsBanned(false);
      return;
    }
    setIsBanned(Boolean(user.isBanned));
    const checkBanStatus = async () => {
      try {
        const activeToken = token || localStorage.getItem('upper_user_token');
        const res = await fetch(`${API_BASE}/api/auth/user/status/${encodeURIComponent(user.email)}`, {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          setIsBanned(Boolean(data.isBanned));
        }
      } catch (err) {}
    };
    checkBanStatus();
  }, [user]);

  const isConsentWithdrawn = Boolean(user && user.consentStatus === 'withdrawn');

  const hasUserAcceptedTerms = () => {
    if (!user || !user.email) return false;
    if (user.consentStatus === 'withdrawn') return false;
    const cleanEmail = user.email.trim().toLowerCase();
    return localStorage.getItem(`upper_terms_accepted_${cleanEmail}`) === 'true';
  };

  useEffect(() => {
    setDownloadCooldown(false);
    if (downloadCooldownTimerRef.current) {
      clearTimeout(downloadCooldownTimerRef.current);
      downloadCooldownTimerRef.current = null;
    }
    return () => {
      if (downloadCooldownTimerRef.current) {
        clearTimeout(downloadCooldownTimerRef.current);
      }
    };
  }, [product?.id]);

  const startDownloadCooldown = () => {
    setDownloadCooldown(true);
    if (downloadCooldownTimerRef.current) {
      clearTimeout(downloadCooldownTimerRef.current);
    }
    downloadCooldownTimerRef.current = setTimeout(() => {
      setDownloadCooldown(false);
      downloadCooldownTimerRef.current = null;
    }, 2500);
  };

  const handleDownloadClick = (e) => {
    if (!isLoggedIn) {
      if (e) e.preventDefault();
      openAuthModal("Authentication Required: Please sign in to download this application or digital package.");
      return;
    }

    if (isBanned || user?.isBanned) {
      if (e) e.preventDefault();
      alert("Account Banned: Downloads and product reviews are restricted. Please submit an appeal on the Contact page.");
      return;
    }

    if (!hasUserAcceptedTerms() || isConsentWithdrawn) {
      if (e) e.preventDefault();
      setTermsModalOpen(true);
      return;
    }

    // Prevent burst clicks from starting duplicate file downloads or counting multiple times
    if (downloadCooldown || isDownloadInCooldown(user?.email || '', product?.id)) {
      if (e) e.preventDefault();
      return;
    }

    startDownloadCooldown();
    // Terms already accepted and consent active! Track download in database
    recordUserDownload(user?.email || '', product);
  };

  const handleAcceptTerms = async () => {
    try {
      if (isConsentWithdrawn && regrantConsent) {
        await regrantConsent();
      }
    } catch (err) {
      console.error('Failed to re-grant consent:', err);
    }
    if (user && user.email) {
      const cleanEmail = user.email.trim().toLowerCase();
      localStorage.setItem(`upper_terms_accepted_${cleanEmail}`, 'true');
    }
    setTermsModalOpen(false);
    recordUserDownload(user?.email || '', product);

    // Trigger download programmatically via Cloudflare Edge Proxy
    const targetUrl = getSecureDownloadUrl(product);
    if (targetUrl && targetUrl !== '#') {
      window.location.href = targetUrl;
    }
  };

  const allImages = [...new Set([
    ...(Array.isArray(product?.images) ? product.images : []),
    product?.image,
  ].filter(url => typeof url === 'string' && url.trim()))];

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('modalToggle', { detail: true }));
    return () => {
      window.dispatchEvent(new CustomEvent('modalToggle', { detail: false }));
    };
  }, []);

  const isAnySubmodalOpen = Boolean(playing || expandedImage || permissionsModalOpen || reviewModalOpen || termsModalOpen || checkoutOpen || vipModalOpen || releaseNotesModalOpen);

  // Keep active submodal ref in sync for event listeners
  useEffect(() => {
    activeSubmodalRef.current = {
      playing, expandedImage,
      permissions: permissionsModalOpen,
      reviews: reviewModalOpen,
      terms: termsModalOpen,
      checkout: checkoutOpen,
      vip: vipModalOpen,
      releaseNotes: releaseNotesModalOpen,
    };
  }, [playing, expandedImage, permissionsModalOpen, reviewModalOpen, termsModalOpen, checkoutOpen, vipModalOpen, releaseNotesModalOpen]);

  // Manage nested sub-modal history entries so back button closes top-most sub-modal first
  useEffect(() => {
    if (isAnySubmodalOpen && !submodalPushedRef.current) {
      submodalPushedRef.current = true;
      window.history.pushState(
        { ...window.history.state, upperModal: 'product-submodal', parentKey: modalHistoryKeyRef.current },
        ''
      );
    } else if (!isAnySubmodalOpen && submodalPushedRef.current) {
      submodalPushedRef.current = false;
      if (window.history.state?.upperModal === 'product-submodal') {
        window.history.back();
      }
    }
  }, [isAnySubmodalOpen]);

  useEffect(() => {
    const handlePopState = () => {
      const activeSubs = activeSubmodalRef.current;
      if (activeSubs && (activeSubs.playing || activeSubs.expandedImage || activeSubs.permissions || activeSubs.reviews || activeSubs.terms || activeSubs.checkout || activeSubs.vip || activeSubs.releaseNotes)) {
        submodalPushedRef.current = false;
        if (activeSubs.playing) setPlaying(false);
        else if (activeSubs.expandedImage) setExpandedImage(null);
        else if (activeSubs.releaseNotes) setReleaseNotesModalOpen(false);
        else if (activeSubs.terms) setTermsModalOpen(false);
        else if (activeSubs.permissions) setPermissionsModalOpen(false);
        else if (activeSubs.reviews) setReviewModalOpen(false);
        else if (activeSubs.checkout) setCheckoutOpen(false);
        else if (activeSubs.vip) setVipModalOpen(false);
        return;
      }

    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Keyboard navigation (Escape key closes sub-modal first, or closes main modal if no sub-modal open)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open], .global-search-overlay, .auth-modal-backdrop')) {
        if (expandedImage) {
          setExpandedImage(null);
        } else if (releaseNotesModalOpen) {
          setReleaseNotesModalOpen(false);
        } else if (termsModalOpen) {
          setTermsModalOpen(false);
        } else if (permissionsModalOpen) {
          setPermissionsModalOpen(false);
        } else if (reviewModalOpen) {
          setReviewModalOpen(false);
        } else if (checkoutOpen) {
          setCheckoutOpen(false);
        } else if (vipModalOpen) {
          setVipModalOpen(false);
        } else {
          if (onCloseRef.current) {
            onCloseRef.current();
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [expandedImage, termsModalOpen, permissionsModalOpen, reviewModalOpen, checkoutOpen, vipModalOpen, releaseNotesModalOpen]);

  // Lock background scrolling while expanded image lightbox is open
  useEffect(() => {
    if (!expandedImage || typeof document === 'undefined') return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyTouch = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.touchAction = prevBodyTouch;
    };
  }, [expandedImage]);

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = previous; };
  }, []);

  if (!product) return null;

  const handleBackdropClick = (e) => {
    if (e.target.classList.contains('modal-backdrop-overlay')) {
      onClose();
    }
  };

  const actions = (
    <>
      {/* Account Banned Restriction Banner */}
      {(isBanned || user?.isBanned) && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid rgba(239, 68, 68, 0.35)',
          borderRadius: '10px',
          padding: '0.85rem 1rem',
          color: '#fca5a5',
          fontSize: '0.88rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem'
        }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
          </svg>
          <span><strong>Account Restricted (Banned):</strong> You cannot download software or submit product reviews while your account is banned. Please submit an appeal on the Contact page.</span>
        </div>
      )}

      {/* Action Buttons: Free Download Gate + VIP Upsell + Buy Pro License */}
      {(() => {
        const isVip = Boolean(
          (user?.membership?.plan === 'pro' || user?.membership?.plan === 'elite') &&
          user?.membership?.validUntil &&
          new Date(user.membership.validUntil) > new Date()
        );
        const isFeeEnforced = Boolean(feeSettings.enabled && feeSettings.amount > 0 && !product.isPlatformFeeWaived);
        const feeAmount = feeSettings.amount || 19;
        const isFeeCleared = !isFeeEnforced || isVip || feePaid || (Array.isArray(user?.paidDownloads) && user.paidDownloads.includes(product.id));

        return (
          <div className="modal-actions modal-actions-group">
            {product.apkFile || (Array.isArray(product.additionalDownloads) && product.additionalDownloads.some((v) => v && v.url)) ? (
              isFeeCleared ? (
                /* VIP OR FEE-PAID OR FEE REMOVED: UNRESTRICTED FREE DOWNLOAD */
                <>
                {!product.hideUniversalDownload && product.apkFile && (
                <a
                  href={isLoggedIn && hasUserAcceptedTerms() && !isConsentWithdrawn ? getSecureDownloadUrl(product) : '#'}
                  target={isDirectDownloadFile(product?.apkFile) ? '_self' : '_blank'}
                  rel="noopener noreferrer"
                  download={isDirectDownloadFile(product?.apkFile) ? getProductDownloadFilename(product) : undefined}
                  className="modal-download-link"
                  onClick={handleDownloadClick}
                >
                  <button
                    className="modal-cta-button animated-download-btn vip-cleared-btn"
                    disabled={downloadCooldown}
                    aria-busy={downloadCooldown}
                  >
                    <span className="btn-icon">
                      {isVip ? (
                        user?.membership?.plan === 'elite' ? <DiamondIcon size={16} /> : <CrownIcon size={16} />
                      ) : (
                        <CheckIcon size={16} />
                      )}
                    </span>
                    <span className="btn-text">
                      {downloadCooldown
                        ? 'Starting Download...'
                        : (!isDirectDownloadFile(product?.apkFile) ? 'View GitHub Releases' : (isVip ? 'Free Download (₹0 Platform Fee)' : (isFeeEnforced ? 'Free Download (₹0 Platform Fee)' : 'Free Download (₹0 Fee)')))}
                    </span>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: '0.4rem', verticalAlign: 'middle' }}>
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="7 10 12 15 17 10"></polyline>
                      <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    <span className="btn-shine"></span>
                  </button>
                </a>
                )}

                {/* ADDITIONAL DEVICE / ARCHITECTURE BUILDS */}
                {Array.isArray(product.additionalDownloads) &&
                  product.additionalDownloads.filter((v) => v && v.url).length > 0 && (
                    <div className="modal-variant-downloads-box">
                      <div className="modal-variant-downloads-title">
                        Device &amp; Architecture Build Based Downloads
                      </div>
                      <div className="modal-variant-downloads-grid">
                        {product.additionalDownloads.map((variant, idx) => {
                          if (!variant || !variant.url) return null;
                          const canDownloadNow = isLoggedIn && hasUserAcceptedTerms() && !isConsentWithdrawn;
                          return (
                            <a
                              key={idx}
                              href={canDownloadNow ? getSecureDownloadUrl(product, idx) : '#'}
                              target={isDirectDownloadFile(variant.url) ? '_self' : '_blank'}
                              rel="noopener noreferrer"
                              className="modal-variant-download-chip"
                              onClick={handleDownloadClick}
                              title={variant.label || `Build ${idx + 1}`}
                            >
                              <span className="modal-variant-label">{variant.label || `Build ${idx + 1}`}</span>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="7 10 12 15 17 10"></polyline>
                                <line x1="12" y1="15" x2="12" y2="3"></line>
                              </svg>
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                /* NON-VIP: REQUIRE PLATFORM FEE + VIP UPSELL */
                <>
                  <button
                    type="button"
                    className="modal-cta-button animated-download-btn fee-pay-btn"
                    onClick={() => {
                      if (!isLoggedIn) {
                        openAuthModal("Authentication Required: Sign in to your account before downloading this application.");
                        return;
                      }
                      setCheckoutPlan('download_fee');
                      setCheckoutOpen(true);
                    }}
                  >
                    <span className="btn-icon">
                      <LockIcon size={16} />
                    </span>
                    <span className="btn-text">Download (₹{feeAmount} Platform Fee)</span>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: '0.4rem', verticalAlign: 'middle' }}>
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="7 10 12 15 17 10"></polyline>
                      <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    <span className="btn-shine"></span>
                  </button>

                  {/* UPSELL: GET ₹0 FEE ON ALL DOWNLOADS */}
                  <div className="fee-vip-upsell-box" onClick={() => setVipModalOpen(true)}>
                    <div className="upsell-badge">
                      <SparkleIcon size={12} style={{ marginRight: '4px' }} /> UPPER VIP CLUB
                    </div>
                    <div className="upsell-body">
                      <div className="upsell-title">
                        <span>Get <strong>₹0 Platform Fee</strong> on ALL downloads</span>
                        <span className="upsell-arrow">
                          <ArrowRightIcon size={14} />
                        </span>
                      </div>
                      <span className="upsell-desc" style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        Pro (₹99/mo) &bull; Elite (₹399/yr) &bull; <CrownIcon size={13} /> Yellow &amp; White Ring / <DiamondIcon size={13} /> Crimson &amp; White Ring
                      </span>
                    </div>
                  </div>
                </>
              )
            ) : (
              <button className="modal-cta-button animated-download-btn" onClick={handleDownloadClick}>
                <span className="btn-text">Get Now{product.price ? ' — ' + product.price : ''}</span>
                <span className="btn-shine"></span>
              </button>
            )}

            {/* Buy Pro License Button - Only displayed on specific products enabled by Admin */}
            {Boolean(product.hasLicenseKey) && (
              <button
                type="button"
                className="buy-pro-license-btn"
                onClick={() => {
                  if (!isLoggedIn) {
                    openAuthModal("Sign in to your account to purchase and register your Pro License certificate.");
                    return;
                  }
                  setCheckoutPlan('pro');
                  setCheckoutOpen(true);
                }}
                title="Unlock commercial rights, unlimited exports, and cryptographically verified key"
              >
                <div className="pro-btn-content">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#ff2a2a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                  </svg>
                  <span className="pro-btn-text">Buy Pro License</span>
                </div>
                <span className="pro-price-tag">
                  {product.licensePrice || (product.price && !String(product.price).toLowerCase().includes('free') ? product.price : null)}
                </span>
                <span className="btn-shine"></span>
              </button>
            )}
          </div>
        );
      })()}
    </>
  );

  const checksum = product.sha256Checksum && (
    <div className="sec-checksum-row">
      <div className="sec-checksum-left">
        <span className="sec-checksum-label">SHA-256</span>
        <code className="sec-checksum-code" title={product.sha256Checksum}>
          {product.sha256Checksum.substring(0, 12)}...{product.sha256Checksum.substring(product.sha256Checksum.length - 8)}
        </code>
      </div>
      <button
        type="button"
        className="sec-checksum-copy-btn"
        onClick={() => {
          navigator.clipboard.writeText(product.sha256Checksum);
          setCopiedSha(true);
          setTimeout(() => setCopiedSha(false), 2000);
        }}
        title="Copy full cryptographic SHA-256 hash"
      >
        {copiedSha ? 'Copied' : 'Copy'}
      </button>
    </div>
  );

  const modalContent = (
    <div className="modal-backdrop-overlay expanded-full-page" onClick={handleBackdropClick}>
      <div className="modal-card-container expanded-full-page" role="main" aria-label={product.title}>
        <div className="sidebar-sticky-header">
          {releaseNotesModalOpen || permissionsModalOpen || termsModalOpen ? (
            <button
              type="button"
              className="sidebar-back-btn"
              onClick={() => {
                setReleaseNotesModalOpen(false);
                setPermissionsModalOpen(false);
                setTermsModalOpen(false);
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
              <span>
                {releaseNotesModalOpen
                  ? 'RELEASE NOTES'
                  : permissionsModalOpen
                  ? 'DECLARED PERMISSIONS'
                  : 'TERMS & CONSENT'}
              </span>
            </button>
          ) : (
            <div className="sidebar-sticky-title">
              <span className="sidebar-sticky-dot" />
              <span>PRODUCT DETAILS</span>
            </div>
          )}
          <div className="sidebar-header-actions">
            <ProductShare product={product} />
            <button className="modal-close-icon sidebar-close-btn" onClick={onClose} aria-label="Close product details">
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <ExpandedProduct
          key={product.id}
          hidden={termsModalOpen || releaseNotesModalOpen || permissionsModalOpen}
          product={product}
          images={allImages}
          playing={playing}
          setPlaying={setPlaying}
          downloads={downloadCount}
          actions={actions}
          checksum={checksum}
          enlarge={(url, visible) => {
            lightboxImages.current = visible;
            setExpandedImage(url);
          }}
          openReviews={() => setReviewModalOpen(true)}
          openPermissions={() => setPermissionsModalOpen(true)}
          openNotes={() => setReleaseNotesModalOpen(true)}
        />

        {termsModalOpen ? (
          <TermsAcceptanceModal
            isOpen={termsModalOpen}
            docked={true}
            isConsentWithdrawn={isConsentWithdrawn}
            onAccept={handleAcceptTerms}
            onCancel={() => setTermsModalOpen(false)}
            onClose={() => setTermsModalOpen(false)}
          />
        ) : releaseNotesModalOpen ? (
          <div className="sidebar-inline-subview">
            <h3 className="sidebar-subview-heading">{product.title} — Full Release Notes</h3>
            <div className="sidebar-subview-body">
              <MarkdownViewer content={product.releaseNotes || (Array.isArray(product.features) ? product.features.join('\n') : '') || 'No release notes provided.'} />
            </div>
          </div>
        ) : permissionsModalOpen ? (
          <div className="sidebar-inline-subview">
            <h3 className="sidebar-subview-heading">Declared Runtime Permissions ({product.securityDetails?.permissions?.length || 0})</h3>
            <div className="sidebar-permissions-list">
              {(product.securityDetails?.permissions || []).map((perm, idx) => (
                <div key={idx} className="sidebar-permission-item">
                  <span className="sidebar-perm-dot" />
                  <span>{typeof perm === 'string' ? perm : (perm?.name || perm?.label || JSON.stringify(perm))}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {reviewModalOpen && (
        <ProductReviewsModal
          product={product}
          isOpen={reviewModalOpen}
          onClose={() => setReviewModalOpen(false)}
          onCloseAll={onClose}
          fullPage
          showBack={true}
        />
      )}

      {/* CHECKOUT MODAL: BUY PRO LICENSE OR PAY PLATFORM FEE */}
      {checkoutOpen && (
        <CheckoutModal
          isOpen={checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
          product={product}
          plan={checkoutPlan}
          platformFeeAmount={feeSettings.amount}
        />
      )}

      {/* VIP CLUB SUBSCRIPTION MODAL */}
      {vipModalOpen && (
        <VipClubModal
          isOpen={vipModalOpen}
          onClose={() => setVipModalOpen(false)}
        />
      )}

      {/* EXPANDED IMAGE LIGHTBOX */}
      {expandedImage && (() => {
        const screenshots = lightboxImages.current;
        const currentIdx = screenshots.indexOf(expandedImage);
        const hasMultiple = screenshots.length > 1 && currentIdx !== -1;
        const goPrev = (e) => {
          e.stopPropagation();
          const prevIdx = (currentIdx - 1 + screenshots.length) % screenshots.length;
          setExpandedImage(screenshots[prevIdx]);
        };
        const goNext = (e) => {
          e.stopPropagation();
          const nextIdx = (currentIdx + 1) % screenshots.length;
          setExpandedImage(screenshots[nextIdx]);
        };
        return createPortal(
          <div
            className="product-image-lightbox-backdrop"
            onClick={() => setExpandedImage(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Expanded product screenshot"
          >
            <div className="product-image-lightbox-card" onClick={(e) => e.stopPropagation()}>
              <div className="product-image-lightbox-topbar">
                <span className="product-image-lightbox-title">
                  {product.title}
                  {hasMultiple ? ` · ${currentIdx + 1} / ${screenshots.length}` : ''}
                </span>
                <button
                  type="button"
                  className="product-image-lightbox-close"
                  onClick={() => setExpandedImage(null)}
                  aria-label="Close expanded image"
                >
                  <CloseIcon size={16} />
                </button>
              </div>
              <div className="product-image-lightbox-stage">
                {hasMultiple && (
                  <button
                    type="button"
                    className="product-image-lightbox-nav prev"
                    onClick={goPrev}
                    aria-label="Previous image"
                  >
                    &#8592;
                  </button>
                )}
                <img
                  src={expandedImage}
                  alt={product.title}
                  className="product-image-lightbox-img"
                  referrerPolicy="no-referrer"
                />
                {hasMultiple && (
                  <button
                    type="button"
                    className="product-image-lightbox-nav next"
                    onClick={goNext}
                    aria-label="Next image"
                  >
                    &#8594;
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default ProductDetailModal;

