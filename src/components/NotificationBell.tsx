import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { Bell, CheckCheck } from 'lucide-react';
import { API_BASE_URL, apiFetch, getToken } from '../lib/api';
import { NotificationLogItem, NotificationPreferenceItem } from '../types';

const SOCKET_BASE_URL = API_BASE_URL.replace(/\/api\/?$/, '');

export function NotificationBell({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'inbox' | 'prefs'>('inbox');
  const [notifications, setNotifications] = useState<NotificationLogItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferenceItem | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefFeedback, setPrefFeedback] = useState('');

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await apiFetch('/notifications/mine?limit=25');
      setNotifications(res.data?.notifications || []);
      setUnreadCount(res.data?.unreadCount ?? 0);
    } catch {
      // Non-fatal header widget failure
    }
  }, []);

  const fetchPrefs = useCallback(async () => {
    try {
      const res = await apiFetch('/notifications/preferences');
      if (res.data?.preferences) {
        setPrefs(res.data.preferences);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const socket = io(SOCKET_BASE_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    socket.on('notification', (item: NotificationLogItem) => {
      if (item && item.userId === userId) {
        setNotifications(prev => (prev.some(n => n.id === item.id) ? prev : [item, ...prev]));
        setUnreadCount(c => c + 1);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [userId]);

  const handleToggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void fetchNotifications();
      void fetchPrefs();
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications(prev =>
        prev.map(n => (n.id === id ? { ...n, status: 'READ', readAt: new Date().toISOString() } : n))
      );
      setUnreadCount(c => Math.max(0, c - 1));
    } catch {
      // Ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/notifications/read-all', { method: 'POST' });
      setNotifications(prev =>
        prev.map(n => ({ ...n, status: 'READ', readAt: n.readAt || new Date().toISOString() }))
      );
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  };

  const handleSavePrefs = async () => {
    if (!prefs) return;
    setSavingPrefs(true);
    setPrefFeedback('');
    try {
      const res = await apiFetch('/notifications/preferences', {
        method: 'PUT',
        data: {
          pushEnabled: prefs.pushEnabled,
          smsEnabled: prefs.smsEnabled,
          whatsappEnabled: prefs.whatsappEnabled,
          emailEnabled: prefs.emailEnabled,
        },
      });
      if (res.data?.preferences) setPrefs(res.data.preferences);
      setPrefFeedback('Preferences saved');
    } catch (e: any) {
      setPrefFeedback(e.message || 'Save failed');
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn light"
        aria-label="Notifications"
        onClick={handleToggleOpen}
        style={{
          padding: '6px 10px',
          fontSize: 12,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          position: 'relative',
        }}
      >
        <Bell size={15} />
        {unreadCount > 0 && (
          <span
            data-testid="unread-notification-badge"
            style={{
              background: '#c2410c',
              color: '#fff',
              borderRadius: 999,
              fontSize: 10,
              fontWeight: 700,
              padding: '1px 6px',
            }}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="notification-drawer"
          className="card"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            width: 360,
            maxWidth: '92vw',
            zIndex: 40,
            boxShadow: '0 12px 32px rgba(0,0,0,0.16)',
            padding: 14,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={tab === 'inbox' ? 'btn' : 'btn light'}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setTab('inbox')}
              >
                Inbox ({unreadCount})
              </button>
              <button
                type="button"
                className={tab === 'prefs' ? 'btn' : 'btn light'}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setTab('prefs')}
              >
                Channels
              </button>
            </div>
            {tab === 'inbox' && unreadCount > 0 && (
              <button
                type="button"
                className="btn light"
                style={{ padding: '4px 8px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                onClick={handleMarkAllRead}
              >
                <CheckCheck size={13} /> Mark All Read
              </button>
            )}
          </div>

          {tab === 'inbox' ? (
            <div style={{ maxHeight: 300, overflowY: 'auto' }}>
              {notifications.length === 0 ? (
                <p className="muted" style={{ textAlign: 'center', padding: '18px 0', fontSize: 12 }}>
                  No notifications yet.
                </p>
              ) : (
                notifications.map(item => (
                  <div
                    key={item.id}
                    onClick={() => !item.readAt && void handleMarkRead(item.id)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      marginBottom: 6,
                      cursor: item.readAt ? 'default' : 'pointer',
                      background: item.readAt ? '#ffffff' : '#f0fdf4',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
                      <span>{item.title}</span>
                      <span className="muted" style={{ fontSize: 10 }}>
                        {item.readAt ? 'Read' : 'New'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: '#334155', marginTop: 2 }}>{item.body}</div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div style={{ fontSize: 13 }}>
              <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
                Choose how you receive order, escrow, and dispute alerts.
              </p>
              {prefs && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Push Alerts (FCM)</span>
                    <input
                      type="checkbox"
                      checked={prefs.pushEnabled}
                      onChange={e => setPrefs({ ...prefs, pushEnabled: e.target.checked })}
                    />
                  </label>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>SMS Fallback (OTP & Milestones)</span>
                    <input
                      type="checkbox"
                      checked={prefs.smsEnabled}
                      onChange={e => setPrefs({ ...prefs, smsEnabled: e.target.checked })}
                    />
                  </label>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>WhatsApp Order Updates</span>
                    <input
                      type="checkbox"
                      checked={prefs.whatsappEnabled}
                      onChange={e => setPrefs({ ...prefs, whatsappEnabled: e.target.checked })}
                    />
                  </label>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Email Invoices & Disputes</span>
                    <input
                      type="checkbox"
                      checked={prefs.emailEnabled}
                      onChange={e => setPrefs({ ...prefs, emailEnabled: e.target.checked })}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 6, padding: '6px 12px', fontSize: 12 }}
                    disabled={savingPrefs}
                    onClick={handleSavePrefs}
                  >
                    {savingPrefs ? 'Saving...' : 'Save Preferences'}
                  </button>
                  {prefFeedback && <div className="muted" style={{ fontSize: 12 }}>{prefFeedback}</div>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
