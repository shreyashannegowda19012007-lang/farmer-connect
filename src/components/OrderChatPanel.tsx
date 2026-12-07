import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { PhoneCall, Send, ShieldAlert, X } from 'lucide-react';
import { API_BASE_URL, apiFetch, getToken } from '../lib/api';
import { ChatMessageItem, Order, OrderChatRoomData } from '../types';

const SOCKET_BASE_URL = API_BASE_URL.replace(/\/api\/?$/, '');

export function OrderChatPanel({
  order,
  currentUserId,
  onClose,
}: {
  order: Order;
  currentUserId?: string;
  onClose: () => void;
}) {
  const [roomData, setRoomData] = useState<OrderChatRoomData | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [calling, setCalling] = useState(false);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [maskedCallInfo, setMaskedCallInfo] = useState<{
    virtualNumber: string;
    expiresAt: string;
    disclaimer: string;
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const socketRef = useRef<Socket | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ data: OrderChatRoomData }>(`/orders/${order.id}/chat`);
      setRoomData(res.data);
      setMessages(res.data.messages || []);
      await apiFetch(`/orders/${order.id}/chat/read`, { method: 'POST' }).catch(() => undefined);
    } catch (e: any) {
      setError(e.message || 'Failed to open order chat');
    } finally {
      setLoading(false);
    }
  }, [order.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;

    const socket = io(SOCKET_BASE_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_order_room', { orderId: order.id });
    });

    socket.on('new_message', (payload: { orderId?: string; message?: ChatMessageItem }) => {
      if (payload?.orderId === order.id && payload?.message) {
        setMessages(prev =>
          prev.some(m => m.id === payload.message!.id) ? prev : [...prev, payload.message!]
        );
      }
    });

    socket.on('typing', (payload: { orderId?: string; userId?: string; name?: string; isTyping?: boolean }) => {
      if (payload?.orderId === order.id && payload?.userId !== currentUserId) {
        setTypingUser(payload.isTyping ? payload.name || 'Counterparty' : null);
        if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
        if (payload.isTyping) {
          typingTimerRef.current = window.setTimeout(() => setTypingUser(null), 2500);
        }
      }
    });

    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [order.id, currentUserId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;

    setSending(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/orders/${order.id}/chat/messages`, {
        method: 'POST',
        data: { body: text },
      });
      const created: ChatMessageItem | undefined = res.data?.message;
      if (created) {
        setMessages(prev => (prev.some(m => m.id === created.id) ? prev : [...prev, created]));
      }
      if (res.data?.redacted) {
        setNotice('Personal phone numbers or emails were automatically hidden for marketplace privacy.');
      }
      setDraft('');
      socketRef.current?.emit('typing', { orderId: order.id, isTyping: false });
    } catch (e: any) {
      setError(e.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleMaskedCall = async () => {
    setCalling(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(`/orders/${order.id}/masked-call`, { method: 'POST' });
      const call = res.data?.call;
      if (call) {
        setMaskedCallInfo({
          virtualNumber: call.virtualNumber,
          expiresAt: call.expiresAt,
          disclaimer: call.disclaimer,
        });
      }
    } catch (e: any) {
      setError(e.message || 'Failed to start masked call');
    } finally {
      setCalling(false);
    }
  };

  const isClosed = roomData?.room?.status && roomData.room.status !== 'ACTIVE';

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={`Order Chat ${order.produce?.crop || ''}`}>
      <div className="modal-box" style={{ maxWidth: 580, width: '95%' }} data-testid="order-chat-modal">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <span className="eyebrow">Order #{order.id.slice(0, 8)}</span>
            <h3 style={{ margin: '2px 0 0' }}>
              Order Chat · {order.produce?.crop || 'Produce'}
            </h3>
            {roomData?.room?.counterparty && (
              <span className="muted" style={{ fontSize: 12 }}>
                Talking with {roomData.room.counterparty.name} ({roomData.room.counterparty.role})
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="btn light"
              style={{ padding: '6px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={handleMaskedCall}
              disabled={calling}
            >
              <PhoneCall size={14} /> {calling ? 'Connecting...' : 'Call via Masked Number'}
            </button>
            <button type="button" className="btn light" onClick={onClose} aria-label="Close chat">
              <X size={15} />
            </button>
          </div>
        </div>

        <div
          style={{
            padding: '8px 10px',
            borderRadius: 6,
            background: '#f3f7f4',
            border: '1px solid #d5e2d8',
            fontSize: 12,
            marginBottom: 10,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <ShieldAlert size={14} color="#14472a" />
          <span>Privacy protection active: phone numbers and email addresses are masked automatically.</span>
        </div>

        {maskedCallInfo && (
          <div className="alert-box success" role="status" style={{ marginBottom: 10, fontSize: 13 }}>
            <div>
              <strong>Bridge Virtual Number: {maskedCallInfo.virtualNumber}</strong>
              <div style={{ fontSize: 12 }}>
                {maskedCallInfo.disclaimer} Expires {new Date(maskedCallInfo.expiresAt).toLocaleTimeString()}.
              </div>
            </div>
          </div>
        )}

        {notice && (
          <div className="alert-box" role="status" style={{ marginBottom: 10, background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412', fontSize: 12 }}>
            {notice}
          </div>
        )}
        {error && (
          <div className="alert-box error" role="alert" style={{ marginBottom: 10, fontSize: 12 }}>
            {error}
          </div>
        )}

        <div
          style={{
            border: '1px solid #e2e8f0',
            borderRadius: 8,
            padding: 12,
            height: 270,
            overflowY: 'auto',
            background: '#fafcfb',
            marginBottom: 10,
          }}
        >
          {loading ? (
            <p className="muted" style={{ textAlign: 'center', paddingTop: 90 }}>Loading chat...</p>
          ) : messages.length === 0 ? (
            <p className="muted" style={{ textAlign: 'center', paddingTop: 90 }}>
              No messages yet. Coordinate pickup timings or quality checks below.
            </p>
          ) : (
            messages.map(m => {
              const isMine = currentUserId ? m.senderId === currentUserId : false;
              return (
                <div
                  key={m.id}
                  data-testid="chat-message-item"
                  style={{
                    marginBottom: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isMine ? 'flex-end' : 'flex-start',
                  }}
                >
                  <div style={{ fontSize: 11, color: '#64748b', marginBottom: 2 }}>
                    <b>{m.sender.name}</b> ({m.sender.role}) · {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 10,
                      maxWidth: '82%',
                      background: isMine ? '#14472a' : '#ffffff',
                      color: isMine ? '#ffffff' : '#1e293b',
                      border: isMine ? 'none' : '1px solid #e2e8f0',
                      fontSize: 13,
                      lineHeight: 1.4,
                    }}
                  >
                    {m.body}
                    {m.originalRedacted && (
                      <div style={{ fontSize: 10, opacity: 0.85, marginTop: 4 }}>
                        Contact detail masked by privacy filter
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {typingUser && (
            <div className="muted" style={{ fontSize: 11, fontStyle: 'italic' }}>
              {typingUser} is typing...
            </div>
          )}
        </div>

        {isClosed ? (
          <div className="muted" style={{ textAlign: 'center', padding: 8, fontSize: 12 }}>
            This chat room was automatically closed 48 hours after order completion.
          </div>
        ) : (
          <form onSubmit={handleSend} style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              aria-label="Order chat message input"
              placeholder="Write a message about pickup, crates, or schedule..."
              value={draft}
              onChange={e => {
                setDraft(e.target.value);
                socketRef.current?.emit('typing', { orderId: order.id, isTyping: e.target.value.length > 0 });
              }}
              style={{ flex: 1 }}
              maxLength={2000}
            />
            <button
              type="submit"
              className="btn"
              disabled={sending || !draft.trim()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Send size={14} /> {sending ? 'Sending...' : 'Send'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
