import { useEffect, useState } from 'react';
import StoreLoader from './StoreLoader';
import { AlertTriangleIcon, ShieldOffIcon, TrashIcon } from './Icons';
import './AdminSecurityMonitorPanel.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export default function AdminSecurityMonitorPanel({ token, onNotify }) {
  const [events, setEvents] = useState([]);
  const [blockedIps, setBlockedIps] = useState([]);
  const [stats, setStats] = useState({ totalEvents: 0, warnings: 0, autoBans: 0, activeBlockedIps: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const notify = (type, text) => {
    if (onNotify) onNotify({ type, text });
  };

  const fetchOverview = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/security/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setEvents(Array.isArray(data.events) ? data.events : []);
        setBlockedIps(Array.isArray(data.blockedIps) ? data.blockedIps : []);
        if (data.stats) setStats(data.stats);
      }
    } catch (err) {
      console.warn('Failed to fetch security overview:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, [token]);

  const handleUnblockIp = async (ipKey, ipLabel) => {
    if (!window.confirm(`Unblock IP address ${ipLabel}?`)) return;
    setBusyId(ipKey);
    try {
      const res = await fetch(`${API_BASE}/api/security/blocked-ips/${encodeURIComponent(ipKey)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify('error', data.message || 'Could not unblock IP.');
        return;
      }
      notify('success', `IP ${ipLabel} unblocked.`);
      fetchOverview();
    } catch {
      notify('error', 'Network error unblocking IP.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteEvent = async (eventId) => {
    setBusyId(eventId);
    try {
      const res = await fetch(`${API_BASE}/api/security/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setEvents((prev) => prev.filter((e) => e.id !== eventId));
      } else {
        notify('error', 'Could not delete event log.');
      }
    } catch {
      notify('error', 'Network error deleting event.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="admin-section-block asm-panel">
      <div className="asm-header">
        <div>
          <h3>
            <AlertTriangleIcon size={19} style={{ marginRight: 8, color: '#ff575c' }} />
            Threat Monitor &amp; 2-Strike Auto-Ban
          </h3>
          <p className="asm-subtitle">
            Detects server-side intrusion probes (scanners, path traversal, secret probes, URL injections). Strike 1 sends a warning email; Strike 2 bans the account and blocks the IP for 24h.
          </p>
        </div>
        <button type="button" className="admin-btn outline-sm" onClick={fetchOverview} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh Threats'}
        </button>
      </div>

      <div className="asm-stats">
        <div className="asm-stat">
          <small>Flagged Events</small>
          <strong>{stats.totalEvents}</strong>
        </div>
        <div className="asm-stat warn">
          <small>Warnings Issued</small>
          <strong>{stats.warnings}</strong>
        </div>
        <div className="asm-stat danger">
          <small>Auto-Bans</small>
          <strong>{stats.autoBans}</strong>
        </div>
        <div className="asm-stat blocked">
          <small>Blocked IPs</small>
          <strong>{stats.activeBlockedIps}</strong>
        </div>
      </div>

      {loading ? (
        <StoreLoader label="Loading threat monitor" />
      ) : (
        <>
          <div className="asm-block">
            <h4>
              <ShieldOffIcon size={15} style={{ marginRight: 6, color: '#ff797d' }} />
              Active Blocked IPs ({blockedIps.length})
            </h4>
            {blockedIps.length === 0 ? (
              <div className="admin-empty">No IPs are currently blocked.</div>
            ) : (
              <div className="asm-list">
                {blockedIps.map((entry) => (
                  <div key={entry.id} className="asm-row blocked-row">
                    <div className="asm-row-main">
                      <strong>{entry.ip}</strong>
                      <span>
                        {entry.reason}
                        {entry.email ? ` • ${entry.email}` : ''}
                        {entry.expiresAt ? ` • Expires ${new Date(entry.expiresAt).toLocaleString()}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="admin-btn outline-sm"
                      disabled={busyId === entry.id}
                      onClick={() => handleUnblockIp(entry.id, entry.ip)}
                    >
                      {busyId === entry.id ? 'Unblocking...' : 'Unblock IP'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="asm-block">
            <h4>Recent Security Events ({events.length})</h4>
            {events.length === 0 ? (
              <div className="admin-empty">No suspicious security events detected.</div>
            ) : (
              <div className="asm-list">
                {events.map((ev) => (
                  <div key={ev.id} className={`asm-row action-${ev.action}`}>
                    <div className="asm-row-main">
                      <div className="asm-row-top">
                        <strong>{ev.threatType}</strong>
                        <span className={`asm-badge badge-${ev.action}`}>
                          {ev.action === 'banned'
                            ? `STRIKE ${ev.strike} · BANNED`
                            : ev.action === 'warned'
                              ? `STRIKE ${ev.strike} · WARNED`
                              : 'LOCAL LOG'}
                        </span>
                      </div>
                      <span>
                        IP: <code>{ev.ip}</code>
                        {ev.email ? ` • ${ev.email}` : ' • Guest'}
                        {' • '}
                        <code>{ev.method} {ev.path}</code>
                      </span>
                      <small className="asm-time">
                        {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ''}
                        {ev.userAgent ? ` • ${ev.userAgent}` : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="admin-btn delete-sm"
                      aria-label="Delete security event"
                      disabled={busyId === ev.id}
                      onClick={() => handleDeleteEvent(ev.id)}
                    >
                      <TrashIcon size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
