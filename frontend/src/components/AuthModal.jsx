import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { auth, googleProvider, signInWithPopup } from '../config/firebase';
import './AuthModal.css';

const AuthModal = () => {
  const {
    authModalOpen,
    authModalPrompt,
    closeAuthModal,
    loginWithGoogle,
  } = useAuth();

  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Lock background scroll, reset errors & listen to Escape key
  useEffect(() => {
    if (!authModalOpen) return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    setErrorMsg('');

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [authModalOpen, closeAuthModal]);

  // Listen for Google OAuth popup messages fallback
  useEffect(() => {
    const handleGoogleMessage = async (event) => {
      if (event.data && event.data.type === 'GOOGLE_OAUTH_SUCCESS' && (event.data.idToken || event.data.credential || event.data.email)) {
        setLoading(true);
        setErrorMsg('');
        try {
          await loginWithGoogle({
            idToken: event.data.idToken || event.data.credential,
            email: event.data.email ? event.data.email.trim() : undefined,
            displayName: event.data.name || (event.data.email ? event.data.email.split('@')[0] : ''),
            photoURL: event.data.picture || (event.data.email ? `https://api.dicebear.com/7.x/bottts/svg?seed=${event.data.email.trim()}` : null),
          });
        } catch (err) {
          setErrorMsg(err.message || 'Google OAuth login failed.');
        } finally {
          setLoading(false);
        }
      }
    };
    window.addEventListener('message', handleGoogleMessage);
    return () => window.removeEventListener('message', handleGoogleMessage);
  }, [loginWithGoogle]);

  if (!authModalOpen) return null;

  // Launch Authentic Google Sign-In Account Chooser Popup Window
  const handleGoogleClick = async () => {
    setErrorMsg('');
    setLoading(true);

    try {
      const result = await signInWithPopup(auth, googleProvider);
      const googleUser = result.user;
      const idToken = await googleUser.getIdToken();

      await loginWithGoogle({
        idToken,
        email: googleUser.email,
        displayName: googleUser.displayName || googleUser.email.split('@')[0],
        photoURL: googleUser.photoURL || null,
        googleId: googleUser.uid,
      });
      setLoading(false);
    } catch (err) {
      console.error('Firebase Google Auth error:', err);
      if (err.code === 'auth/unauthorized-domain') {
        setErrorMsg('Authentication domain not authorized in Firebase Console. Please contact platform support.');
      } else if (err.code === 'auth/popup-closed-by-user') {
        setErrorMsg('Google Sign-In popup was closed before completing.');
      } else if (err.code === 'auth/popup-blocked') {
        setErrorMsg('Popup was blocked by your browser. Please allow popups for Google Sign-In.');
      } else {
        setErrorMsg(err.message || 'Google Sign-In failed. Please try again.');
      }
      setLoading(false);
    }
  };

  return createPortal(
    <div className="auth-modal-backdrop" onClick={closeAuthModal}>
      <div className="auth-modal-card" onClick={(e) => e.stopPropagation()}>
        {/* MODAL HEADER */}
        <div className="auth-modal-header">
          <div className="auth-header-brand">
            <h3>Sign In to Upper Store</h3>
          </div>
          <button className="auth-modal-close-btn" onClick={closeAuthModal} title="Close Modal" aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        {/* PROMPT NOTICE FOR DOWNLOAD ATTEMPTS */}
        {authModalPrompt && (
          <div className="auth-prompt-banner">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e0231c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
            <span>{authModalPrompt}</span>
          </div>
        )}

        {/* GOOGLE-ONLY SIGN IN BODY */}
        <div className="auth-form auth-google-only-body">
          <p className="auth-google-only-desc">
            Use your Google account to sign in or create your Upper Store account securely.
          </p>

          {errorMsg && (() => {
            const isRestricted = /restrict|ban|suspend|appeal/i.test(errorMsg);
            return (
              <div className="auth-error-alert" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px', marginTop: '2px', flexShrink: 0 }}>
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                    <line x1="12" y1="9" x2="12" y2="13"></line>
                    <line x1="12" y1="17" x2="12.01" y2="17"></line>
                  </svg>
                  <span>{errorMsg}</span>
                </div>
                {isRestricted && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', paddingLeft: '22px', fontSize: '12.5px' }}>
                    <a
                      href="/contact"
                      onClick={closeAuthModal}
                      style={{ color: '#ff8589', fontWeight: 600, textDecoration: 'underline' }}
                    >
                      Submit an Appeal →
                    </a>
                    <a
                      href="mailto:support@upperstore.dev?subject=Account%20Restriction%20Appeal"
                      style={{ color: '#e4e4ec', textDecoration: 'underline' }}
                    >
                      support@upperstore.dev
                    </a>
                  </div>
                )}
              </div>
            );
          })()}

          <button type="button" className="auth-google-btn" onClick={handleGoogleClick} disabled={loading}>
            <svg width="20" height="20" viewBox="0 0 24 24" style={{ marginRight: '10px', flexShrink: 0 }}>
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            <span>{loading ? 'Connecting to Google...' : 'Continue with Google'}</span>
          </button>

          <p className="auth-terms-note">
            By continuing, you agree to Upper Store's{' '}
            <a href="/policies#terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> &amp;{' '}
            <a href="/policies#privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default AuthModal;
