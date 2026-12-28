import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { AlertTriangleIcon, CheckIcon, CloseIcon, FlagIcon } from './Icons';
import './ReportProductModal.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const REPORT_CATEGORIES = [
  { id: 'malware', label: 'Malware or Security Risk' },
  { id: 'broken_download', label: 'Broken Download / Corrupted File' },
  { id: 'misleading', label: 'Misleading or Fake Description' },
  { id: 'copyright', label: 'Copyright / IP Infringement' },
  { id: 'inappropriate', label: 'Inappropriate or Offensive Content' },
  { id: 'spam', label: 'Spam or Scam' },
  { id: 'other', label: 'Other Issue' },
];

const MIN_MESSAGE_LENGTH = 15;
const MAX_MESSAGE_LENGTH = 2000;

export default function ReportProductModal({ isOpen, onClose, product }) {
  const { token, isLoggedIn, openAuthModal } = useAuth();
  const [category, setCategory] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Reset form state ONLY when modal opens or switches to a different product
  useEffect(() => {
    if (!isOpen) return;
    setCategory('');
    setMessage('');
    setError('');
    setSubmitted(false);
    setSubmitting(false);
  }, [isOpen, product?.id]);

  // Keyboard Escape handling (stable across parent re-renders)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen]);

  if (!isOpen || !product) return null;

  const trimmedLength = message.trim().length;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!isLoggedIn || !token) {
      onClose();
      openAuthModal('Please sign in to report a product.');
      return;
    }

    if (!category) {
      setError('Please select a category for your report.');
      return;
    }

    if (trimmedLength < MIN_MESSAGE_LENGTH) {
      setError(`Please describe the issue in at least ${MIN_MESSAGE_LENGTH} characters.`);
      return;
    }

    if (trimmedLength > MAX_MESSAGE_LENGTH) {
      setError(`Report message cannot exceed ${MAX_MESSAGE_LENGTH} characters.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/api/reports`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          productId: product.id,
          category,
          message: message.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onClose();
        openAuthModal('Your session expired. Please sign in again to submit a report.');
        return;
      }
      if (!res.ok) {
        setError(data.message || 'Could not submit your report. Please try again.');
        return;
      }

      setSubmitted(true);
    } catch {
      setError('Network error while submitting report. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="rpm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rpm-title"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="rpm-card" onClick={(e) => e.stopPropagation()}>
        <div className="rpm-header">
          <div className="rpm-title-wrap">
            <span className="rpm-icon-badge" aria-hidden="true">
              <FlagIcon size={16} />
            </span>
            <div>
              <h2 id="rpm-title">Report product</h2>
              <p className="rpm-subtitle">Sent privately to Upper Store administrators</p>
            </div>
          </div>
          <button
            type="button"
            className="rpm-close-btn"
            aria-label="Close report modal"
            onClick={onClose}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="rpm-product-strip">
          {product.logo && (
            <img
              src={product.logo}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          )}
          <div className="rpm-product-meta">
            <strong>{product.title}</strong>
            {product.category && <span>{product.category}</span>}
          </div>
        </div>

        {submitted ? (
          <div className="rpm-success">
            <div className="rpm-success-icon" aria-hidden="true">
              <CheckIcon size={22} />
            </div>
            <h3>Report submitted</h3>
            <p>
              Thank you for helping keep Upper Store safe. Our administrators will review your report for{' '}
              <strong>{product.title}</strong> privately.
            </p>
            <button type="button" className="rpm-btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form className="rpm-form" onSubmit={handleSubmit} noValidate>
            <div className="rpm-field">
              <label className="rpm-label">Select a category</label>
              <div className="rpm-categories" role="radiogroup" aria-label="Report category">
                {REPORT_CATEGORIES.map((item) => {
                  const selected = category === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`rpm-category-pill ${selected ? 'selected' : ''}`}
                      onClick={() => {
                        setCategory(item.id);
                        if (error) setError('');
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rpm-field">
              <div className="rpm-label-row">
                <label htmlFor="rpm-message" className="rpm-label">
                  Describe the issue
                </label>
                <span
                  className={`rpm-char-count ${
                    trimmedLength > 0 && trimmedLength < MIN_MESSAGE_LENGTH ? 'too-short' : ''
                  }`}
                >
                  {trimmedLength} / {MAX_MESSAGE_LENGTH}
                </span>
              </div>
              <textarea
                id="rpm-message"
                className="rpm-textarea"
                rows={4}
                maxLength={MAX_MESSAGE_LENGTH}
                placeholder="Provide specific details (e.g., broken link URL, suspicious behavior, or proof of ownership)..."
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (error) setError('');
                }}
                disabled={submitting}
              />
            </div>

            {error && (
              <div className="rpm-error" role="alert">
                <AlertTriangleIcon size={15} />
                <span>{error}</span>
              </div>
            )}

            <div className="rpm-actions">
              <button
                type="button"
                className="rpm-btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rpm-btn-primary"
                disabled={submitting}
              >
                {submitting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
