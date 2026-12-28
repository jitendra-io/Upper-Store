import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import StoreLoader from './StoreLoader';
import { ShieldCheckIcon, LockIcon, CheckIcon, AlertTriangleIcon } from './Icons';
import './AdminTwoFactorPanel.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function AdminTwoFactorPanel({ token, onNotify }) {
  const [status, setStatus] = useState({ enabled: false, enabledAt: null, recoveryCodesRemaining: 0, username: 'admin' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Setup flow state
  const [setupData, setSetupData] = useState(null); // { secret, otpauthUrl }
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [confirmCode, setConfirmCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);

  // Disable flow state
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [error, setError] = useState('');

  const notify = (type, text) => {
    if (onNotify) onNotify({ type, text });
  };

  const fetchStatus = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/admin/2fa/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch (err) {
      console.warn('Failed to load 2FA status:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, [token]);

  const handleStartSetup = async () => {
    setError('');
    setRecoveryCodes([]);
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/admin/2fa/setup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Could not start 2FA setup.');
        return;
      }
      setSetupData(data);
      setConfirmCode('');
      const dataUrl = await QRCode.toDataURL(data.otpauthUrl, {
        width: 220,
        margin: 2,
        color: { dark: '#09090b', light: '#ffffff' },
      });
      setQrDataUrl(dataUrl);
    } catch {
      setError('Failed to generate 2FA QR code.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnable2FA = async (e) => {
    e.preventDefault();
    setError('');
    const clean = confirmCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      setError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/admin/2fa/enable`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Verification failed.');
        return;
      }
      setRecoveryCodes(Array.isArray(data.recoveryCodes) ? data.recoveryCodes : []);
      setSetupData(null);
      setQrDataUrl('');
      setConfirmCode('');
      notify('success', data.message || 'Authenticator 2FA enabled.');
      fetchStatus();
    } catch {
      setError('Network error enabling 2FA.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable2FA = async (e) => {
    e.preventDefault();
    setError('');
    if (!disablePassword || !disableCode.trim()) {
      setError('Enter your current admin password and authenticator/recovery code.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/admin/2fa/disable`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ password: disablePassword, code: disableCode.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Could not disable 2FA.');
        return;
      }
      setDisablePassword('');
      setDisableCode('');
      setRecoveryCodes([]);
      notify('success', 'Authenticator 2FA disabled.');
      fetchStatus();
    } catch {
      setError('Network error disabling 2FA.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      notify('success', 'Recovery codes copied to clipboard.');
    } catch {
      notify('error', 'Could not copy automatically. Please save them manually.');
    }
  };

  if (loading) return <StoreLoader label="Loading security settings" />;

  return (
    <div className="admin-section-block admin-2fa-panel">
      <div className="admin-2fa-header">
        <div>
          <h3>
            <ShieldCheckIcon size={20} style={{ marginRight: 8, color: status.enabled ? '#22c55e' : '#ff575c' }} />
            Admin Security &amp; Authenticator 2FA
          </h3>
          <p className="admin-2fa-subtitle">
            Protect your administrator login with a 6-digit TOTP code from Google Authenticator, Authy, or Microsoft Authenticator.
          </p>
        </div>
        <span className={`admin-2fa-pill ${status.enabled ? 'on' : 'off'}`}>
          {status.enabled ? '2FA Enabled' : '2FA Disabled'}
        </span>
      </div>

      {error && (
        <div className="admin-2fa-error" role="alert">
          <AlertTriangleIcon size={15} />
          <span>{error}</span>
        </div>
      )}

      {recoveryCodes.length > 0 && (
        <div className="admin-2fa-recovery-box">
          <h4>
            <CheckIcon size={16} style={{ color: '#22c55e', marginRight: 6 }} />
            Save your backup recovery codes now
          </h4>
          <p>
            Each code works <strong>once</strong> if you ever lose your phone. They will not be shown again.
          </p>
          <div className="admin-2fa-codes-grid">
            {recoveryCodes.map((code) => (
              <code key={code}>{code}</code>
            ))}
          </div>
          <button type="button" className="admin-btn outline-sm" onClick={handleCopyCodes}>
            Copy All Codes
          </button>
        </div>
      )}

      {!status.enabled ? (
        <div className="admin-2fa-card">
          {!setupData ? (
            <>
              <div className="admin-2fa-info">
                <LockIcon size={18} style={{ color: '#ff575c', flexShrink: 0 }} />
                <div>
                  <h4>Two-factor authentication is currently off</h4>
                  <p>
                    Your QR secret is generated locally and encrypted in Firestore — it is never sent to any third-party QR service.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="admin-btn primary"
                disabled={busy}
                onClick={handleStartSetup}
              >
                {busy ? 'Generating QR Code...' : 'Set Up Authenticator App'}
              </button>
            </>
          ) : (
            <form className="admin-2fa-setup" onSubmit={handleEnable2FA}>
              <div className="admin-2fa-qr-wrap">
                {qrDataUrl && <img src={qrDataUrl} alt="Authenticator 2FA QR Code" />}
              </div>
              <div className="admin-2fa-setup-steps">
                <h4>1. Scan this QR code in your authenticator app</h4>
                <p>Or enter this setup key manually:</p>
                <code className="admin-2fa-secret">{setupData.secret}</code>

                <h4>2. Enter the 6-digit code to confirm</h4>
                <div className="admin-2fa-confirm-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    value={confirmCode}
                    onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                  <button type="submit" className="admin-btn primary" disabled={busy}>
                    {busy ? 'Enabling...' : 'Enable 2FA'}
                  </button>
                  <button
                    type="button"
                    className="admin-btn outline-sm"
                    disabled={busy}
                    onClick={() => {
                      setSetupData(null);
                      setQrDataUrl('');
                      setError('');
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="admin-2fa-card">
          <div className="admin-2fa-active-meta">
            <div>
              <small>Account</small>
              <strong>{status.username}</strong>
            </div>
            <div>
              <small>Enabled</small>
              <strong>{status.enabledAt ? new Date(status.enabledAt).toLocaleString() : 'Active'}</strong>
            </div>
            <div>
              <small>Recovery codes left</small>
              <strong>{status.recoveryCodesRemaining}</strong>
            </div>
          </div>

          <form className="admin-2fa-disable-form" onSubmit={handleDisable2FA}>
            <h4>Disable 2FA</h4>
            <p>Requires both your current admin password and a valid authenticator (or recovery) code.</p>
            <div className="admin-2fa-disable-fields">
              <input
                type="password"
                placeholder="Current admin password"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="6-digit code or recovery code"
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                required
              />
              <button type="submit" className="admin-btn delete-sm" disabled={busy}>
                {busy ? 'Disabling...' : 'Disable 2FA'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
