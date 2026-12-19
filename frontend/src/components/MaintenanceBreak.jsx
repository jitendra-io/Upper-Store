import { useEffect, useState } from 'react';
import logo from '../assets/logo.jpg';
import './MaintenanceBreak.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const DEFAULT_INTERVAL = 15;

export default function MaintenanceBreak({ onRecover }) {
  const [remaining, setRemaining] = useState(DEFAULT_INTERVAL);
  const [interval, setIntervalSeconds] = useState(DEFAULT_INTERVAL);
  const [message, setMessage] = useState('');
  const checking = remaining === 0;

  useEffect(() => {
    if (remaining > 0) {
      const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
      return () => clearTimeout(timer);
    }

    const controller = new AbortController();
    let cancelled = false;
    const timeout = setTimeout(() => controller.abort(), 10000);
    async function check() {
      let delay = DEFAULT_INTERVAL;
      try {
        const response = await fetch(API_BASE + '/api/health', {
          signal: controller.signal, cache: 'no-store',
        });
        const retry = Number(response.headers.get('Retry-After'));
        if (Number.isInteger(retry) && retry > 0) delay = retry;
        const data = await response.json();
        if (cancelled) return;
        if (response.ok && data.status === 'healthy' && !data.maintenance) {
          onRecover();
          return;
        }
        setMessage('The store is still unavailable. We’ll check again automatically.');
      } catch {
        if (cancelled) return;
        setMessage('We couldn’t reach the store. Check your connection or wait for the next check.');
      } finally {
        clearTimeout(timeout);
      }
      setIntervalSeconds(delay);
      setRemaining(delay);
    }
    check();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [remaining, onRecover]);

  return (
    <main className="store-maintenance" aria-labelledby="maintenance-heading">
      <div className="maintenance-content">
        <div className="maintenance-emblem" aria-hidden="true">
          <img src={logo} alt="" />
        </div>
        <div className="maintenance-label">Upper Store maintenance</div>
        <h1 id="maintenance-heading">We’ll be back<span>.</span></h1>
        <p>Upper Store is temporarily unavailable. This page will reopen automatically when service returns.</p>
        <div className="maintenance-check">
          <div className="maintenance-countdown">
            <span>{checking ? 'Checking availability…' : 'Next automatic check'}</span>
            <strong>{checking ? '…' : remaining + 's'}</strong>
          </div>
          <div className="maintenance-track" aria-hidden="true">
            <div style={{width: (remaining / interval * 100) + '%'}} />
          </div>
          <button type="button" disabled={checking} onClick={() => setRemaining(0)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 4v6h-6M21 10a9 9 0 1 0 0 5" />
            </svg>
            {checking ? 'Checking…' : 'Check status now'}
          </button>
        </div>
        <div className="maintenance-result" role="status">{checking ? '' : message}</div>
      </div>
    </main>
  );
}
