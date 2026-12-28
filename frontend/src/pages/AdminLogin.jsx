import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './AdminLogin.css';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');

const AdminLogin = () => {
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: '', password: '' });
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanUsername = (form.username || '').trim();
    const cleanPassword = form.password || '';
    if (!cleanUsername || !cleanPassword.trim()) {
      setError('Admin username and password are required.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUsername, password: cleanPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Login failed');

      if (data.requires2FA && data.tempToken) {
        setTempToken(data.tempToken);
        setOtpCode('');
        setTwoFactorStep(true);
        return;
      }

      // Store token and redirect to admin dashboard
      localStorage.setItem('adminToken', data.token);
      navigate('/admin/dashboard');
    } catch (err) {
      setError(err.message || 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2FA = async (e) => {
    e.preventDefault();
    const cleanCode = otpCode.trim();
    if (!cleanCode) {
      setError('Enter the 6-digit authenticator code or a backup recovery code.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/api/auth/login/verify-2fa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken, code: cleanCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Verification failed');

      localStorage.setItem('adminToken', data.token);
      navigate('/admin/dashboard');
    } catch (err) {
      setError(err.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const resetToCredentials = () => {
    setTwoFactorStep(false);
    setTempToken('');
    setOtpCode('');
    setError('');
  };

  return (
    <div className="admin-login-wrapper" style={{ zIndex: 1, position: 'relative' }}>
      <div className="admin-login-card">
        <div className="admin-login-header">
          <h1>Upper <span className="highlight">Store</span></h1>
          <p>{twoFactorStep ? 'Two-Factor Verification' : 'Admin Access'}</p>
        </div>

        {!twoFactorStep ? (
          <form className="admin-login-form" onSubmit={handleSubmit} autoComplete="off">
            {error && <div className="error-banner">{error}</div>}
            <div className="form-group">
              <label htmlFor="admin-username">Username</label>
              <input
                id="admin-username"
                type="text"
                name="username"
                value={form.username}
                onChange={handleChange}
                placeholder="Enter username"
                autoComplete="off"
                readOnly
                onFocus={(e) => e.target.removeAttribute('readonly')}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="admin-password">Password</label>
              <input
                id="admin-password"
                type="password"
                name="password"
                value={form.password}
                onChange={handleChange}
                placeholder="••••••••"
                autoComplete="new-password"
                readOnly
                onFocus={(e) => e.target.removeAttribute('readonly')}
                required
              />
            </div>
            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? 'Authenticating...' : 'Login'}
            </button>
          </form>
        ) : (
          <form className="admin-login-form" onSubmit={handleVerify2FA} autoComplete="off">
            {error && <div className="error-banner">{error}</div>}
            <p style={{ color: '#b4b4c0', fontSize: '0.88rem', lineHeight: 1.5, margin: '0 0 1rem' }}>
              Enter the 6-digit code from your authenticator app (or one of your single-use backup recovery codes).
            </p>
            <div className="form-group">
              <label htmlFor="admin-otp">Authenticator / Recovery Code</label>
              <input
                id="admin-otp"
                type="text"
                inputMode="text"
                autoComplete="one-time-code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="123456 or XXXXX-XXXXX"
                style={{ letterSpacing: '0.14em', textAlign: 'center', fontWeight: 600 }}
                autoFocus
                required
              />
            </div>
            <button type="submit" className="login-btn" disabled={loading}>
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </button>
            <button
              type="button"
              onClick={resetToCredentials}
              disabled={loading}
              style={{
                width: '100%',
                marginTop: '10px',
                padding: '10px',
                background: 'transparent',
                border: '1px solid #30303a',
                borderRadius: '10px',
                color: '#c4c4d0',
                cursor: 'pointer',
                font: 'inherit',
                fontSize: '0.88rem',
              }}
            >
              Back to Login
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AdminLogin;
