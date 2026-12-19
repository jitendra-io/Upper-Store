import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Global fetch interceptor to detect 503 Maintenance / Firebase Quota Exhaustion
if (typeof window !== 'undefined' && window.fetch) {
  const originalFetch = window.fetch;
  window.fetch = async (...args) => {
    try {
      const res = await originalFetch(...args);
      if (res && res.status === 503) {
        try {
          const clone = res.clone();
          const data = await clone.json();
          if (data && (data.maintenance || data.code === 'QUOTA_EXCEEDED')) {
            window.dispatchEvent(new CustomEvent('upperMaintenanceMode', { detail: true }));
          }
        } catch (_) {}
      }
      return res;
    } catch (err) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        window.dispatchEvent(new CustomEvent('upperNetworkOffline'));
      }
      throw err;
    }
  };
}

// Register lightweight offline Service Worker in production
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Security notice: Warn against DevTools tampering and Self-XSS attacks
if (import.meta.env.PROD) {
  console.warn(
    '%cSTOP!',
    'color: #ef4444; font-size: 40px; font-weight: 900; -webkit-text-stroke: 1px black;'
  );
  console.info(
    '%cThis browser feature is intended for developers. Pasting code here or attempting to inspect tokens will not grant administrative access and may compromise your account.',
    'color: #d4af37; font-size: 13px; font-weight: 600;'
  );
}

function StoreLaunch() {
  useEffect(() => {
    const screen = document.getElementById('store-launch')
    if (!screen) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const started = performance.getEntriesByType('paint')[0]?.startTime ?? performance.now()
    const delay = Math.max(0, started + 2000 - performance.now())
    let removal
    const timer = setTimeout(() => {
      screen.classList.add('ready')
      removal = setTimeout(() => screen.remove(), reducedMotion ? 0 : 250)
    }, delay)
    return () => {
      clearTimeout(timer)
      clearTimeout(removal)
    }
  }, [])
  return null
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    <StoreLaunch />
  </StrictMode>,
)
