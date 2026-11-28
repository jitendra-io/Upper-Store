import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import CrystalCore3D from '../components/CrystalCore3D';
import './Offline.css';

const Offline = () => {
  const navigate = useNavigate();
  const [isOnline, setIsOnline] = useState(() => (
    typeof navigator !== 'undefined' ? navigator.onLine : true
  ));
  const [checking, setChecking] = useState(false);
  const [secondsUntilNextCheck, setSecondsUntilNextCheck] = useState(10);
  const [feedback, setFeedback] = useState('');

  const checkConnection = useCallback(async (manual = false) => {
    setChecking(true);
    if (manual) setFeedback('');

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`/favicon.png?ping=${Date.now()}`, {
        method: 'HEAD',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok || navigator.onLine) {
        setIsOnline(true);
        setFeedback('Connection restored. Ready to return to Upper Store.');
        window.dispatchEvent(new CustomEvent('upperNetworkOnline'));
        return true;
      }
    } catch (_) {
      if (navigator.onLine) {
        setIsOnline(true);
        window.dispatchEvent(new CustomEvent('upperNetworkOnline'));
        return true;
      }
      setIsOnline(false);
      if (manual) {
        setFeedback('Still offline. Please check your Wi-Fi or mobile data connection.');
      }
    } finally {
      setChecking(false);
      setSecondsUntilNextCheck(10);
    }
    return false;
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setFeedback('Connection restored. Ready to return to Upper Store.');
    };
    const onOffline = () => {
      setIsOnline(false);
      setFeedback('');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('upperNetworkOnline', onOnline);
    window.addEventListener('upperNetworkOffline', onOffline);

    const ticker = setInterval(() => {
      setSecondsUntilNextCheck((prev) => {
        if (prev <= 1) {
          checkConnection(false);
          return 10;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('upperNetworkOnline', onOnline);
      window.removeEventListener('upperNetworkOffline', onOffline);
      clearInterval(ticker);
    };
  }, [checkConnection]);

  return (
    <main className="offline-page-container" role="alert" aria-live="polite">
      <div className="offline-orb-wrapper">
        <CrystalCore3D minimal={true} />
      </div>

      <div className={`offline-status-badge ${isOnline ? 'online' : 'offline'}`}>
        <span className="offline-status-dot" />
        <span>{isOnline ? 'Network Connected' : 'Connection Offline'}</span>
      </div>

      <h1 className="offline-heading">
        {isOnline ? 'Connection Restored' : 'No Internet Connection'}
      </h1>

      <p className="offline-subtext">
        {isOnline
          ? 'Your internet connection is back online. You can resume browsing verified software and creator releases on Upper Store.'
          : 'Upper Store could not reach the network. Verify your Wi-Fi or mobile data connection and try again.'}
      </p>

      <div className="offline-telemetry-card">
        <div className="offline-telemetry-row">
          <span className="telemetry-label">Network Status</span>
          <span className={`telemetry-value ${isOnline ? 'is-online' : 'is-offline'}`}>
            <span className="telemetry-mini-dot" />
            {isOnline ? 'Connected' : 'Disconnected'}
          </span>
        </div>
        <div className="offline-telemetry-row">
          <span className="telemetry-label">Automatic Check</span>
          <span className="telemetry-value telemetry-timer">
            {isOnline ? 'Active' : `In ${secondsUntilNextCheck}s`}
          </span>
        </div>
      </div>

      {feedback && (
        <div className={`offline-feedback-box ${isOnline ? 'online' : 'offline'}`}>
          {feedback}
        </div>
      )}

      <div className="offline-actions">
        <button
          type="button"
          className="offline-retry-btn"
          onClick={() => (isOnline ? navigate('/') : checkConnection(true))}
          disabled={checking}
        >
          {checking ? (
            <>
              <span className="offline-spinner" />
              <span>Checking Connection...</span>
            </>
          ) : isOnline ? (
            <span>Return to Upper Store</span>
          ) : (
            <>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="23 4 23 10 17 10"></polyline>
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
              </svg>
              <span>Reconnect Now</span>
            </>
          )}
        </button>

        {!isOnline && (
          <button
            type="button"
            className="offline-home-btn"
            onClick={() => navigate('/')}
          >
            Back to Home
          </button>
        )}
      </div>
    </main>
  );
};

export default Offline;
