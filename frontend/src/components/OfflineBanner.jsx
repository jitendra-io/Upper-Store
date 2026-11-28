import { useState, useEffect, useCallback } from 'react';
import './OfflineBanner.css';

const OfflineBanner = () => {
  const [isOffline, setIsOffline] = useState(() => (
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  ));
  const [showRestored, setShowRestored] = useState(false);

  const handleGoOffline = useCallback(() => {
    setShowRestored(false);
    setIsOffline(true);
  }, []);

  const handleGoOnline = useCallback(() => {
    setIsOffline((wasOffline) => {
      if (wasOffline) {
        setShowRestored(true);
      }
      return false;
    });
  }, []);

  useEffect(() => {
    if (!showRestored) return;
    const timer = setTimeout(() => setShowRestored(false), 2600);
    return () => clearTimeout(timer);
  }, [showRestored]);

  useEffect(() => {
    window.addEventListener('offline', handleGoOffline);
    window.addEventListener('online', handleGoOnline);
    window.addEventListener('upperNetworkOffline', handleGoOffline);
    window.addEventListener('upperNetworkOnline', handleGoOnline);

    return () => {
      window.removeEventListener('offline', handleGoOffline);
      window.removeEventListener('online', handleGoOnline);
      window.removeEventListener('upperNetworkOffline', handleGoOffline);
      window.removeEventListener('upperNetworkOnline', handleGoOnline);
    };
  }, [handleGoOffline, handleGoOnline]);

  useEffect(() => {
    const active = isOffline || showRestored;
    document.body.classList.toggle('has-offline-banner', active);
    return () => {
      document.body.classList.remove('has-offline-banner');
    };
  }, [isOffline, showRestored]);

  if (!isOffline && !showRestored) return null;

  return (
    <div
      className={`offline-connection-banner ${showRestored ? 'restored' : 'offline'}`}
      role="status"
      aria-live="assertive"
      aria-label={showRestored ? 'Internet connection restored' : 'No internet connection'}
    >
      <span className="offline-banner-dot" aria-hidden="true" />
      <span className="offline-banner-text">
        {showRestored ? 'Back online' : 'No internet connection'}
      </span>
    </div>
  );
};

export default OfflineBanner;
