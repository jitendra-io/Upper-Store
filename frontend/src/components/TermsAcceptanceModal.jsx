import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CORE_GOVERNANCE_CLAUSES, UNIFIED_CONSENT } from '../data/storeGovernance';
import './TermsAcceptanceModal.css';

const TermsAcceptanceModal = ({
  isOpen,
  onAccept,
  onCancel,
  onClose,
  isConsentWithdrawn,
  docked = false,
}) => {
  const [agreed, setAgreed] = useState(false);
  const [isAdult, setIsAdult] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setAgreed(false);
      setIsAdult(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || docked) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, docked]);

  if (!isOpen) return null;

  const handleClose = () => {
    setAgreed(false);
    setIsAdult(false);
    if (onCancel) onCancel();
    if (onClose) onClose();
  };

  const canAccept = agreed && isAdult;

  const handleAccept = () => {
    if (canAccept) {
      onAccept();
    }
  };

  const panelContent = (
    <div
      className={docked ? 'terms-docked-panel' : 'terms-modal-card'}
      onClick={(e) => e.stopPropagation()}
    >
      {/* HEADER (shown in modal mode; docked sidebar uses its own sticky header) */}
      {!docked && (
        <div className="terms-modal-header">
          <div className="terms-header-brand">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e0231c" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
              <polyline points="9 12 11 14 15 10"></polyline>
            </svg>
            <div>
              <h3>{isConsentWithdrawn ? 'Consent & Store Terms Agreement' : 'One-Time Terms & Conditions Agreement'}</h3>
              <p className="terms-modal-sub">
                {isConsentWithdrawn
                  ? 'Your consent is currently withdrawn. Please re-grant consent and accept store governance terms before downloading software.'
                  : 'Please review and accept our store governance terms before downloading software or digital assets.'}
              </p>
            </div>
          </div>
          <button className="terms-close-btn" onClick={handleClose} title="Close Modal" aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      )}

      {/* TERMS CLAUSES BODY */}
      <div className="terms-modal-body">
        {docked && (
          <div className="terms-docked-intro">
            <h3>{isConsentWithdrawn ? 'Consent & Store Terms' : 'Terms & Consent Agreement'}</h3>
            <p>
              {isConsentWithdrawn
                ? 'Re-grant your consent and accept our terms below to unlock software downloads.'
                : 'Review and accept our governance terms once to unlock software downloads.'}
            </p>
          </div>
        )}

        {isConsentWithdrawn && (
          <div className="terms-consent-alert">
            <div className="terms-consent-alert-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e0231c" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
            </div>
            <div className="terms-consent-alert-text">
              <strong>{UNIFIED_CONSENT.title}</strong>
              <p>
                Downloading applications requires active consent under the DPDP Act, 2023.{' '}
                <a href="/policies#privacy" target="_blank" rel="noopener noreferrer">
                  Read Privacy Policy
                </a>
              </p>
            </div>
          </div>
        )}

        {CORE_GOVERNANCE_CLAUSES.map((clause) => (
          <div key={clause.key} className="terms-clause-card">
            <div className="terms-clause-icon">
              {clause.key === 'liability' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e0231c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v18M3 7l9-4 9 4M3 7l4 9h4L3 7zm18 0l-4 9h-4l4-9z"></path>
                </svg>
              ) : clause.key === 'refund' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e0231c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2" ry="2"></rect>
                  <line x1="2" y1="10" x2="22" y2="10"></line>
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e0231c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                </svg>
              )}
            </div>
            <div>
              <h4>{clause.title}</h4>
              <p>{clause.body}</p>
            </div>
          </div>
        ))}
      </div>

      {/* TWO REQUIRED CHECKBOXES & ACTIONS FOOTER */}
      <div className="terms-modal-footer">
        <div className="terms-checkboxes-group">
          <label className="terms-checkbox-label">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
            />
            <span className="checkbox-text">
              {UNIFIED_CONSENT.ageConfirmationLabel}
            </span>
          </label>

          <label className="terms-checkbox-label">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            <span className="checkbox-text">
              I grant my data processing consent and agree to Upper Store&apos;s{' '}
              <a href="/policies#terms" target="_blank" rel="noopener noreferrer">
                Terms of Service
              </a>
              ,{' '}
              <a href="/policies#store" target="_blank" rel="noopener noreferrer">
                Store &amp; Refund Policy
              </a>
              , and{' '}
              <a href="/policies#privacy" target="_blank" rel="noopener noreferrer">
                Privacy Policy
              </a>
              .
            </span>
          </label>
        </div>

        <div className="terms-footer-buttons">
          <button type="button" className="terms-cancel-btn" onClick={handleClose}>
            Cancel
          </button>
          <button
            type="button"
            className="terms-accept-btn"
            disabled={!canAccept}
            onClick={handleAccept}
          >
            Accept &amp; Download
          </button>
        </div>
      </div>
    </div>
  );

  if (docked) return panelContent;

  return createPortal(
    <div className="terms-modal-backdrop" onClick={handleClose}>
      {panelContent}
    </div>,
    document.body
  );
};

export default TermsAcceptanceModal;
