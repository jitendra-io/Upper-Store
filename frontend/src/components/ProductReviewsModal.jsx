import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { getUserDownloadHistory, fetchUserDownloadHistoryFromDB, recordUserDownload } from '../utils/downloadTracker';
import TermsAcceptanceModal from './TermsAcceptanceModal';
import { StarIcon } from './Icons';
import { VipAvatar } from './VipAvatar';
import './ProductReviewsModal.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const formatCount = (num) => {
  if (!num) return 0;
  if (num > 999) {
    const formatted = (num / 1000).toFixed(1).replace(/\.0$/, '');
    return `${formatted}k`;
  }
  return num;
};

const sortVipReviews = (reviewList) => {
  const getRank = (r) => {
    const m = r.userMembership || r.membership;
    if (!m) return 0;
    if (m.validUntil && new Date(m.validUntil) < new Date()) return 0;
    const plan = m.plan || 'free';
    if (plan === 'elite') return 2;
    if (plan === 'pro') return 1;
    return 0;
  };
  return [...reviewList].sort((a, b) => {
    const rankDiff = getRank(b) - getRank(a);
    if (rankDiff !== 0) return rankDiff;
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });
};

const ProductReviewsModal = ({
  product,
  isOpen,
  onClose,
  showBack = false,
  fullPage = false,
  onShareProduct,
  shareCopied: externalShareCopied = false,
  onCloseAll,
}) => {
  const { user, token, isLoggedIn, openAuthModal, regrantConsent } = useAuth();
  const [reviews, setReviews] = useState([]);
  const [averageRating, setAverageRating] = useState(() => Number(product?.averageRating) || 5.0);
  const [reviewsCount, setReviewsCount] = useState(() => Number(product?.reviewsCount) || 0);
  const [loading, setLoading] = useState(true);
  const [, setDownloadHistorySync] = useState(0);

  // Review Form state
  const [userRating, setUserRating] = useState(5);
  const [userComment, setUserComment] = useState('');
  const [hoverRating, setHoverRating] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [formMsg, setFormMsg] = useState({ type: '', text: '' });
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [isBanned, setIsBanned] = useState(Boolean(user?.isBanned));
  const [localShareCopied, setLocalShareCopied] = useState(false);

  const isShareCopied = onShareProduct ? externalShareCopied : localShareCopied;
  const handleShareClick = () => {
    if (onShareProduct) {
      onShareProduct();
      return;
    }
    if (!product?.id) return;
    const shareUrl = `${window.location.origin}/products?product=${encodeURIComponent(product.id)}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    setLocalShareCopied(true);
    setTimeout(() => setLocalShareCopied(false), 2000);
  };

  // Phone and PC Back button history tracking
  const reviewsKeyRef = useRef(`upper-reviews-${product?.id || 'item'}-${Date.now()}`);
  const closedByPopstateRef = useRef(false);
  const pushedStandaloneRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Sync ban status safely on modal open
  useEffect(() => {
    if (!isOpen || !user?.email) {
      setIsBanned(false);
      return;
    }
    let isMounted = true;
    setIsBanned(Boolean(user.isBanned));
    const checkBanStatus = async () => {
      try {
        const activeToken = token || localStorage.getItem('upper_user_token');
        const res = await fetch(`${API_BASE}/api/auth/user/status/${encodeURIComponent(user.email)}`, {
          headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        });
        if (res.ok && isMounted) {
          const data = await res.json();
          setIsBanned(Boolean(data.isBanned));
        }
      } catch (err) {}
    };
    checkBanStatus();
    return () => { isMounted = false; };
  }, [isOpen, user?.email]);

  // Sync user download history from DB when modal opens (purely local sync, never re-fetches reviews)
  useEffect(() => {
    let isMounted = true;
    if (isOpen && user?.email) {
      fetchUserDownloadHistoryFromDB(user.email)
        .then(() => {
          if (isMounted) {
            setDownloadHistorySync((prev) => prev + 1);
          }
        })
        .catch((err) => {
          console.warn('Download history sync error:', err);
        });
    }
    return () => { isMounted = false; };
  }, [isOpen, user?.email]);

  // Fetch reviews on load - background safe, never blinks or destroys rendered reviews
  const loadReviews = async (showSpinner = false) => {
    if (!product?.id) return;
    if (showSpinner) {
      setLoading(true);
    }
    try {
      const res = await fetch(`${API_BASE}/api/reviews/product/${product.id}`);
      if (res.ok) {
        const data = await res.json();
        const sorted = sortVipReviews(data.reviews || []);
        setReviews(sorted);
        if (typeof data.averageRating === 'number') {
          setAverageRating(data.averageRating);
        }
        if (typeof data.reviewsCount === 'number') {
          setReviewsCount(data.reviewsCount);
        }
      }
    } catch (err) {
      console.warn('Failed to fetch reviews:', err);
    } finally {
      setLoading(false);
    }
  };

  // Only trigger review load on open or product change - strictly decoupled from user identity updates
  useEffect(() => {
    if (isOpen && product?.id) {
      loadReviews(reviews.length === 0);
    }
  }, [isOpen, product?.id]);

  // Pre-fill user review if exists once reviews or user email are resolved
  useEffect(() => {
    if (user?.email && reviews.length > 0) {
      const cleanEmail = user.email.trim().toLowerCase();
      const existing = reviews.find(r => (r.userEmail || '').trim().toLowerCase() === cleanEmail);
      if (existing) {
        setUserRating(existing.rating || 5);
        setUserComment(existing.comment || '');
      }
    }
  }, [user?.email, reviews]);

  // Lock background scroll smoothly without layout thrashing
  useEffect(() => {
    if (isOpen) {
      const prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      document.body.style.touchAction = 'none';
      return () => {
        document.body.style.overflow = prevBodyOverflow;
        document.documentElement.style.overflow = '';
        document.body.style.touchAction = '';
      };
    }
  }, [isOpen]);

  // Push history entry for standalone modal usage so phone/PC back button closes modal
  useEffect(() => {
    if (!isOpen) return;
    if (window.history.state?.upperModal === 'product-submodal') return;

    pushedStandaloneRef.current = true;
    window.history.pushState(
      { upperModal: 'product-reviews', key: reviewsKeyRef.current, productId: product?.id },
      ''
    );

    const handlePopState = () => {
      if (window.__upperIgnoreNextPopState) {
        return;
      }
      closedByPopstateRef.current = true;
      onCloseRef.current?.();
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (pushedStandaloneRef.current && !closedByPopstateRef.current && window.history.state?.key === reviewsKeyRef.current) {
        window.__upperIgnoreNextPopState = true;
        window.history.back();
        setTimeout(() => {
          window.__upperIgnoreNextPopState = false;
        }, 150);
      }
    };
  }, [isOpen]);

  // Keyboard navigation support for ESC key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  if (!isOpen || !product) return null;

  // Check if current user has downloaded this specific product
  const hasUserDownloadedProduct = () => {
    if (!isLoggedIn || !user || !user.email) return false;
    const history = getUserDownloadHistory(user.email);
    return history.some((item) => String(item.productId) === String(product.id));
  };

  const isVerifiedDownloader = isLoggedIn && hasUserDownloadedProduct();
  const cleanUserEmail = user?.email ? user.email.trim().toLowerCase() : '';
  const userExistingReview = cleanUserEmail
    ? reviews.find((r) => (r.userEmail || '').trim().toLowerCase() === cleanUserEmail)
    : null;

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (isBanned || user?.isBanned) {
      setFormMsg({ type: 'error', text: 'Account Restricted: You cannot submit product reviews while your account is banned.' });
      return;
    }
    if (!isVerifiedDownloader) return;
    if (userExistingReview) {
      setFormMsg({ type: 'error', text: 'You have already submitted a review for this product. Delete your previous review to submit a new one.' });
      return;
    }

    const ratingNum = Number(userRating);
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      setFormMsg({ type: 'error', text: 'Please select a star rating between 1 and 5.' });
      return;
    }

    const cleanComment = (userComment || '').trim();
    if (!cleanComment || cleanComment.length < 3) {
      setFormMsg({ type: 'error', text: 'Please write a review comment (minimum 3 characters).' });
      return;
    }
    if (cleanComment.length > 1000) {
      setFormMsg({ type: 'error', text: 'Review comment cannot exceed 1000 characters.' });
      return;
    }

    setSubmitting(true);
    setFormMsg({ type: '', text: '' });

    try {
      const userAvatar = user.photoURL || `https://unavatar.io/${encodeURIComponent(cleanUserEmail)}?fallback=https%3A%2F%2Fapi.dicebear.com%2F7.x%2Finitials%2Fsvg%3Fseed%3D${encodeURIComponent(cleanUserEmail)}`;

      const activeAuthToken = token || localStorage.getItem('upper_user_token') || localStorage.getItem('adminToken');
      const headers = { 'Content-Type': 'application/json' };
      if (activeAuthToken) {
        headers['Authorization'] = `Bearer ${activeAuthToken}`;
      }

      const res = await fetch(`${API_BASE}/api/reviews/product/${product.id}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          userEmail: user.email,
          userName: user.displayName || user.email.split('@')[0],
          userAvatar,
          rating: userRating,
          comment: userComment,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to submit review.');
      }

      setFormMsg({ type: 'success', text: 'Thank you! Your review has been published.' });
      loadReviews();

      // Trigger global reactive event
      window.dispatchEvent(new CustomEvent('reviewsUpdated', { detail: { productId: product.id } }));
    } catch (err) {
      setFormMsg({ type: 'error', text: err.message || 'Error submitting review.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteReview = async (reviewId) => {
    const targetId = reviewId || userExistingReview?.id || userExistingReview?._id;
    if (!targetId && !cleanUserEmail) return;
    if (!window.confirm('Are you sure you want to delete your review? You can submit a new review after deleting.')) return;

    setDeletingId(targetId || 'active');
    try {
      const activeAuthToken = token || localStorage.getItem('upper_user_token') || localStorage.getItem('adminToken');
      const headers = {};
      if (activeAuthToken) {
        headers['Authorization'] = `Bearer ${activeAuthToken}`;
      }

      // Optimistic state update: immediately remove from local reviews state and reset form
      setReviews((prev) =>
        prev.filter(
          (r) =>
            r.id !== targetId &&
            r._id !== targetId &&
            (r.userEmail || '').trim().toLowerCase() !== cleanUserEmail
        )
      );
      setReviewsCount((prev) => Math.max(0, prev - 1));
      setUserComment('');
      setUserRating(5);

      const endpoint = targetId
        ? `${API_BASE}/api/reviews/${targetId}`
        : `${API_BASE}/api/reviews/product/${product.id}`;

      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers,
      });

      if (res.ok) {
        setFormMsg({ type: 'success', text: 'Your review was deleted. You can now submit a new review.' });
        loadReviews();
        window.dispatchEvent(new CustomEvent('reviewsUpdated', { detail: { productId: product.id } }));
      } else {
        const data = await res.json();
        loadReviews();
        setFormMsg({ type: 'error', text: data.message || 'Failed to delete review.' });
      }
    } catch (err) {
      loadReviews();
      setFormMsg({ type: 'error', text: 'Error deleting review. Please try again.' });
    } finally {
      setDeletingId(null);
    }
  };

  const isConsentWithdrawn = Boolean(user && user.consentStatus === 'withdrawn');

  // Download handling for unverified users
  const hasUserAcceptedTerms = () => {
    if (!user || !user.email) return false;
    if (user.consentStatus === 'withdrawn') return false;
    return localStorage.getItem(`upper_terms_accepted_${cleanUserEmail}`) === 'true';
  };

  const handleModalDownloadClick = () => {
    if (!isLoggedIn) {
      onClose();
      openAuthModal("Authentication Required: Please sign in to download this application.");
      return;
    }

    if (isBanned || user?.isBanned) {
      alert("Account Restricted: You cannot download software products while your account is banned. Please submit an appeal on the Contact page.");
      return;
    }

    if (!hasUserAcceptedTerms() || isConsentWithdrawn) {
      setTermsModalOpen(true);
      return;
    }

    executeDownload();
  };

  const executeDownload = () => {
    if (user && user.email) {
      recordUserDownload(user.email, product);
    }
    const targetUrl = getSecureDownloadUrl(product);
    if (targetUrl && targetUrl !== '#') {
      window.location.href = targetUrl;
    }
    setDownloadHistorySync((prev) => prev + 1);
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
      localStorage.setItem(`upper_terms_accepted_${cleanUserEmail}`, 'true');
    }
    setTermsModalOpen(false);
    executeDownload();
  };

  const formatDate = (isoStr) => {
    if (!isoStr) return 'Recently';
    try {
      return new Date(isoStr).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return isoStr;
    }
  };

  return createPortal(
    <div
      className={`reviews-modal-backdrop ${fullPage ? 'full-page-mode' : ''}`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Reviews for ${product.title}`}
    >
      <div
        className={`reviews-modal-card ${fullPage ? 'full-page-mode' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="reviews-modal-drag-bar" />

        {/* MODAL HEADER */}
        <div className="reviews-modal-header">
          <div className="reviews-header-brand">
            {showBack && (
              <button
                type="button"
                className="reviews-sidebar-back-btn"
                onClick={onClose}
                title="Back to Product Details"
                aria-label="Back to Product Details"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
              </button>
            )}
            {product.logo ? (
              <img src={product.logo} alt="" className="reviews-product-logo" />
            ) : (
              <div className="reviews-logo-placeholder">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
                  <line x1="12" y1="22.08" x2="12" y2="12"></line>
                </svg>
              </div>
            )}
            <div className="reviews-header-info">
              <h3 title={product.title}>{product.title}</h3>
              <div className="reviews-header-meta">
                <span className="reviews-count-badge">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                  </svg>
                  <span>{formatCount(reviewsCount)} {reviewsCount === 1 ? 'Review' : 'Reviews'}</span>
                </span>
                <span className="reviews-avg-rating">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="#fbbf24" stroke="#fbbf24" strokeWidth="1">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                  </svg>
                  <span>{averageRating.toFixed(1)} / 5.0</span>
                </span>
              </div>
            </div>
          </div>
          <div className="sidebar-header-actions">
            <button
              type="button"
              className={`sidebar-share-btn ${isShareCopied ? 'copied' : ''}`}
              onClick={handleShareClick}
              title={isShareCopied ? 'Product link copied!' : 'Share product link'}
              aria-label="Share product link"
            >
              {isShareCopied ? (
                <>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                  <span className="sidebar-share-label">Copied</span>
                </>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="18" cy="5" r="3"></circle>
                  <circle cx="6" cy="12" r="3"></circle>
                  <circle cx="18" cy="19" r="3"></circle>
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                </svg>
              )}
            </button>
            <button
              type="button"
              className="reviews-close-btn"
              onClick={onCloseAll || onClose}
              title="Close"
              aria-label="Close reviews modal"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
        </div>

        {/* BODY CONTENT */}
        <div className="reviews-modal-body">

          {/* ELIGIBILITY & REVIEW SUBMISSION FORM */}
          <div className="reviews-submit-box">
            <div className="reviews-submit-head">
              <h4>Share Your Rating &amp; Experience</h4>
            </div>

            {!isLoggedIn ? (
              <div className="reviews-banner-notice auth-prompt">
                <p>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                  </svg>
                  <span><strong>Sign in required:</strong> Sign in to submit a rating or review for this release.</span>
                </p>
                <button
                  type="button"
                  className="reviews-notice-btn"
                  onClick={() => {
                    onClose();
                    openAuthModal('Please sign in to leave a review.');
                  }}
                >
                  Sign In
                </button>
              </div>
            ) : (isBanned || user?.isBanned) ? (
              <div className="reviews-banner-notice banned-notice">
                <p>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
                  </svg>
                  <span><strong>Account Restricted:</strong> You cannot download software or submit reviews while banned. Contact support to appeal.</span>
                </p>
              </div>
            ) : !isVerifiedDownloader ? (
              <div className="reviews-banner-notice info">
                <p>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="7 10 12 15 17 10"></polyline>
                    <line x1="12" y1="15" x2="12" y2="3"></line>
                  </svg>
                  <span><strong>Verified Download Required:</strong> Download this product first to submit a verified review.</span>
                </p>
                <button
                  type="button"
                  className="reviews-download-btn"
                  onClick={handleModalDownloadClick}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="7 10 12 15 17 10"></polyline>
                    <line x1="12" y1="15" x2="12" y2="3"></line>
                  </svg>
                  <span>Download</span>
                </button>
              </div>
            ) : userExistingReview ? (
              <div className="reviews-banner-notice existing-review">
                <p>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ff4a4a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                  </svg>
                  <span><strong>Already Reviewed:</strong> Delete your existing review below if you want to post a new one.</span>
                </p>
                <button
                  type="button"
                  className="review-delete-btn"
                  disabled={Boolean(deletingId)}
                  onClick={() => handleDeleteReview(userExistingReview.id || userExistingReview._id)}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                  <span>{deletingId ? 'Deleting...' : 'Delete'}</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitReview} className="reviews-form">
                {formMsg.text && (
                  <div className={`reviews-alert-badge ${formMsg.type}`}>
                    {formMsg.type === 'error' ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                        <line x1="12" y1="9" x2="12" y2="13"></line>
                        <line x1="12" y1="17" x2="12.01" y2="17"></line>
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                    )}
                    <span>{formMsg.text}</span>
                  </div>
                )}

                <textarea
                  className="reviews-textarea"
                  rows={2}
                  required
                  maxLength={1000}
                  placeholder="Write your honest review (3 to 1000 characters)..."
                  value={userComment}
                  onChange={(e) => setUserComment(e.target.value)}
                />

                <div className="reviews-form-footer">
                  <div className="rating-picker-row">
                    <span className="picker-label">Rating</span>
                    <div className="picker-stars">
                      {[1, 2, 3, 4, 5].map((starVal) => {
                        const isActive = starVal <= (hoverRating || userRating);
                        return (
                          <button
                            type="button"
                            key={starVal}
                            className={`star-pick-btn ${isActive ? 'active' : ''}`}
                            onClick={() => setUserRating(starVal)}
                            onMouseEnter={() => setHoverRating(starVal)}
                            onMouseLeave={() => setHoverRating(0)}
                            aria-label={`Rate ${starVal} stars`}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill={isActive ? '#fbbf24' : 'none'} stroke={isActive ? '#fbbf24' : 'rgba(255,255,255,0.28)'} strokeWidth="1.6">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                            </svg>
                          </button>
                        );
                      })}
                    </div>
                    <span className="picker-score-text">{userRating}/5</span>
                  </div>

                  <button type="submit" className="reviews-submit-btn" disabled={submitting}>
                    {submitting ? 'Publishing...' : 'Publish Review'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* COMMENTS LIST */}
          <div className="reviews-list-section">
            <div className="reviews-list-header">
              <h4 className="reviews-list-title">User Reviews</h4>
              <span className="reviews-list-pill">{formatCount(reviewsCount)}</span>
            </div>

            {loading ? (
              <div className="reviews-loading">Loading reviews...</div>
            ) : reviews.length === 0 ? (
              <div className="reviews-empty">
                <p>No reviews yet. Be the first verified downloader to leave feedback.</p>
              </div>
            ) : (
              <div className="reviews-cards-stack">
                {reviews.map((rev) => {
                  const isUserCard = cleanUserEmail && (rev.userEmail || '').trim().toLowerCase() === cleanUserEmail;
                  const m = rev.userMembership || rev.membership;
                  const isVipValid = m && (m.plan === 'elite' || m.plan === 'pro') && !m.isCancelled && !m.cancelledAt && m.validUntil && new Date(m.validUntil) > new Date();
                  const isElite = isVipValid && (m.plan === 'elite' || m.badge === 'purple' || m.badge === 'crimson');
                  const isPro = isVipValid && (m.plan === 'pro' || m.badge === 'gold' || m.badge === 'yellow');
                  const revTargetId = rev.id || rev._id;

                  return (
                    <div key={rev.id || rev._id || rev.userEmail} className={`review-comment-card ${isUserCard ? 'user-own-card' : ''} ${isElite ? 'elite-card' : isPro ? 'pro-card' : ''}`}>
                      <div className="review-comment-header">
                        <VipAvatar
                          src={rev.userAvatar}
                          alt={rev.userName || 'User'}
                          plan={isElite ? 'elite' : isPro ? 'pro' : 'free'}
                          size="sm"
                          fallbackSeed={rev.userEmail || 'user'}
                        />
                        <div className="review-user-info">
                          <div className="review-user-name-row">
                            <div className="review-user-identity">
                              <span className="review-user-name" title={rev.userName || rev.userEmail?.split('@')[0]}>
                                {rev.userName || rev.userEmail?.split('@')[0]}
                              </span>
                              {isElite && (
                                <span className="pinned-elite-ribbon" title="Pinned VIP Elite Review">
                                  <StarIcon size={9} fill="currentColor" />
                                  <span>Pinned</span>
                                </span>
                              )}
                            </div>
                            <div className="review-card-stars" aria-label={`${rev.rating} out of 5 stars`}>
                              {[1, 2, 3, 4, 5].map((s) => {
                                const isFilled = s <= rev.rating;
                                return (
                                  <svg
                                    key={s}
                                    width="11"
                                    height="11"
                                    viewBox="0 0 24 24"
                                    fill={isFilled ? '#fbbf24' : 'none'}
                                    stroke={isFilled ? '#fbbf24' : 'rgba(255,255,255,0.2)'}
                                    strokeWidth="1.6"
                                  >
                                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                                  </svg>
                                );
                              })}
                            </div>
                          </div>
                          <div className="review-meta-subrow">
                            <span className="review-verified-tag">
                              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                              <span className="verified-text-full">Verified Downloader</span>
                              <span className="verified-text-short">Verified</span>
                            </span>
                            <span className="review-dot-sep">&bull;</span>
                            <span className="review-timestamp">{formatDate(rev.createdAt)}</span>
                          </div>
                        </div>
                      </div>
                      <p className="review-comment-body">{rev.comment}</p>

                      {isUserCard && (revTargetId || rev.userEmail) && (
                        <div className="review-card-actions">
                          <button
                            type="button"
                            className="review-delete-btn sm"
                            disabled={Boolean(deletingId)}
                            onClick={() => handleDeleteReview(revTargetId)}
                            title="Delete this review to submit a new one"
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6"></polyline>
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                            </svg>
                            <span>{deletingId ? 'Deleting...' : 'Delete'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TERMS ACCEPTANCE MODAL FOR DOWNLOAD FROM POPUP */}
      {termsModalOpen && (
        <TermsAcceptanceModal
          isOpen={termsModalOpen}
          isConsentWithdrawn={isConsentWithdrawn}
          onAccept={handleAcceptTerms}
          onCancel={() => setTermsModalOpen(false)}
          onClose={() => setTermsModalOpen(false)}
        />
      )}
    </div>,
    document.body
  );
};

export default ProductReviewsModal;
