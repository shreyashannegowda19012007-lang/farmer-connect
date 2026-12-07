import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, MessageSquarePlus, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { DisputeItem, Order, SupportTicketItem } from '../../types';

export function SupportView({ orders }: { orders: Order[] }) {
  const [disputes, setDisputes] = useState<DisputeItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Create Ticket Form
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('ORDER_ISSUE');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [orderId, setOrderId] = useState('');
  const [body, setBody] = useState('');
  const [creating, setCreating] = useState(false);

  // Expanded thread/dispute replies
  const [replyByTicket, setReplyByTicket] = useState<Record<string, string>>({});
  const [evidenceNoteByDispute, setEvidenceNoteByDispute] = useState<Record<string, string>>({});
  const [evidenceUrlByDispute, setEvidenceUrlByDispute] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dRes, tRes] = await Promise.all([
        apiFetch('/disputes/mine'),
        apiFetch('/support/tickets/mine'),
      ]);
      setDisputes(dRes.data?.disputes || []);
      setTickets(tRes.data?.tickets || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load disputes and support tickets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setCreating(true);
    try {
      const res = await apiFetch('/support/tickets', {
        method: 'POST',
        data: {
          subject,
          category,
          priority,
          ...(orderId ? { orderId } : {}),
          body,
        },
      });
      setSuccess(`Support ticket ${res.data?.ticket?.ticketCode || ''} created.`);
      setSubject('');
      setBody('');
      setOrderId('');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to create support ticket');
    } finally {
      setCreating(false);
    }
  };

  const handleReplyTicket = async (ticketId: string) => {
    const msg = (replyByTicket[ticketId] || '').trim();
    if (!msg) return;
    setBusyId(ticketId);
    setError('');
    try {
      await apiFetch(`/support/tickets/${ticketId}/messages`, {
        method: 'POST',
        data: { body: msg },
      });
      setReplyByTicket(prev => ({ ...prev, [ticketId]: '' }));
      setSuccess('Reply sent to Support.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to post reply');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddDisputeEvidence = async (disputeId: string) => {
    const note = (evidenceNoteByDispute[disputeId] || '').trim();
    const url = (evidenceUrlByDispute[disputeId] || '').trim();
    if (!note && !url) return;
    setBusyId(disputeId);
    setError('');
    try {
      await apiFetch(`/disputes/${disputeId}/evidence`, {
        method: 'POST',
        data: {
          note: note || undefined,
          evidenceUrls: url ? [url] : undefined,
        },
      });
      setEvidenceNoteByDispute(prev => ({ ...prev, [disputeId]: '' }));
      setEvidenceUrlByDispute(prev => ({ ...prev, [disputeId]: '' }));
      setSuccess('Evidence appended to dispute.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to update dispute evidence');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 20 }}>
      {error && (
        <div className="alert-box error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="alert-box success" role="status">
          <span>{success}</span>
        </div>
      )}

      {/* Open Support Ticket Card */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <LifeBuoy size={18} color="#14472a" />
          <h3 style={{ margin: 0 }}>Raise a Support Ticket</h3>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Need help with escrow, pickup handovers, KYC verification, or payouts? Contact operations directly.
        </p>

        <form onSubmit={handleCreateTicket} style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <div>
              <label htmlFor="support-subject" className="muted" style={{ fontSize: 12 }}>Subject</label>
              <input
                id="support-subject"
                type="text"
                required
                minLength={4}
                maxLength={200}
                placeholder="Brief issue summary"
                value={subject}
                onChange={e => setSubject(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="support-category" className="muted" style={{ fontSize: 12 }}>Category</label>
              <select id="support-category" value={category} onChange={e => setCategory(e.target.value)}>
                <option value="ORDER_ISSUE">Order / Delivery</option>
                <option value="PAYMENTS_ESCROW">Payments / Escrow</option>
                <option value="DISPUTE_SUPPORT">Dispute Assistance</option>
                <option value="KYC_ONBOARDING">KYC & Account</option>
                <option value="SAFETY_ABUSE">Safety / Harassment</option>
              </select>
            </div>
            <div>
              <label htmlFor="support-priority" className="muted" style={{ fontSize: 12 }}>Priority</label>
              <select
                id="support-priority"
                value={priority}
                onChange={e => setPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT')}
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <div>
              <label htmlFor="support-order" className="muted" style={{ fontSize: 12 }}>Related Order (Optional)</label>
              <select id="support-order" value={orderId} onChange={e => setOrderId(e.target.value)}>
                <option value="">None</option>
                {orders.map(o => (
                  <option key={o.id} value={o.id}>
                    #{o.id.slice(0, 8)} · {o.produce?.crop || 'Order'} ({o.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="support-body" className="muted" style={{ fontSize: 12 }}>Message Details</label>
            <textarea
              id="support-body"
              rows={3}
              required
              minLength={5}
              placeholder="Explain what happened and how we can assist..."
              value={body}
              onChange={e => setBody(e.target.value)}
            />
          </div>

          <div>
            <button
              type="submit"
              className="btn"
              disabled={creating}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <MessageSquarePlus size={14} /> {creating ? 'Submitting...' : 'Submit Support Ticket'}
            </button>
          </div>
        </form>
      </div>

      {/* My Disputes */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <ShieldAlert size={18} color="#c2410c" />
          <h3 style={{ margin: 0 }}>My Order Disputes ({disputes.length})</h3>
        </div>
        {loading ? (
          <p className="muted">Loading disputes...</p>
        ) : disputes.length === 0 ? (
          <p className="muted">No active or historical disputes on your orders.</p>
        ) : (
          disputes.map(d => {
            const isResolved = [
              'RESOLVED_REFUND_FULL',
              'RESOLVED_REFUND_PARTIAL',
              'RESOLVED_PAYOUT_RELEASED',
              'DISMISSED',
            ].includes(d.status);

            return (
              <div
                key={d.id}
                data-testid="my-dispute-card"
                style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 14, marginBottom: 12 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="eyebrow">{d.disputeCode}</span>
                    <h4 style={{ margin: '2px 0' }}>
                      {d.order?.produce?.crop || 'Order'} · {d.reason.replace(/_/g, ' ')}
                    </h4>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Raised by <b>{d.raisedBy?.name}</b> against <b>{d.againstUser?.name}</b>
                      {d.requestedRefundPaise
                        ? ` · Requested Refund: ₹${(d.requestedRefundPaise / 100).toFixed(2)}`
                        : ''}
                      {d.resolvedRefundPaise !== null && d.resolvedRefundPaise !== undefined
                        ? ` · Approved Refund: ₹${(d.resolvedRefundPaise / 100).toFixed(2)}`
                        : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {d.order?.farmerPayout?.status && (
                      <span className={`badge ${d.order.farmerPayout.status === 'ON_HOLD' ? 'orange' : 'blue'}`}>
                        Payout: {d.order.farmerPayout.status}
                      </span>
                    )}
                    <span className={`badge ${isResolved ? 'green' : 'red'}`}>{d.status}</span>
                  </div>
                </div>

                <p style={{ fontSize: 13, margin: '8px 0' }}>{d.description}</p>

                {d.resolutionNotes && (
                  <div className="alert-box success" style={{ fontSize: 12, marginBottom: 8 }}>
                    Resolution: {d.resolutionNotes}
                  </div>
                )}

                {d.timeline && d.timeline.length > 0 && (
                  <div style={{ background: '#f8fafc', padding: 10, borderRadius: 6, fontSize: 12 }}>
                    <b>Dispute Timeline</b>
                    {d.timeline.map(ev => (
                      <div key={ev.id} style={{ marginTop: 4 }}>
                        <span className="badge" style={{ marginRight: 6 }}>{ev.eventType}</span>
                        <span>{ev.note}</span>
                        <span className="muted" style={{ marginLeft: 6 }}>
                          ({new Date(ev.createdAt).toLocaleString()})
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {!isResolved && (
                  <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      placeholder="Add evidence statement or clarification..."
                      value={evidenceNoteByDispute[d.id] || ''}
                      onChange={e =>
                        setEvidenceNoteByDispute(prev => ({ ...prev, [d.id]: e.target.value }))
                      }
                      style={{ flex: '2 1 220px' }}
                    />
                    <input
                      type="text"
                      placeholder="Optional photo/document URL"
                      value={evidenceUrlByDispute[d.id] || ''}
                      onChange={e =>
                        setEvidenceUrlByDispute(prev => ({ ...prev, [d.id]: e.target.value }))
                      }
                      style={{ flex: '1 1 180px' }}
                    />
                    <button
                      type="button"
                      className="btn light"
                      disabled={busyId === d.id}
                      onClick={() => handleAddDisputeEvidence(d.id)}
                    >
                      Submit Evidence
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* My Support Tickets */}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>My Support Tickets ({tickets.length})</h3>
        {loading ? (
          <p className="muted">Loading tickets...</p>
        ) : tickets.length === 0 ? (
          <p className="muted">No support tickets submitted yet.</p>
        ) : (
          tickets.map(ticket => (
            <div
              key={ticket.id}
              data-testid="my-ticket-card"
              style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 14, marginBottom: 12 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <span className="eyebrow">{ticket.ticketCode}</span>
                  <h4 style={{ margin: '2px 0' }}>{ticket.subject}</h4>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Category: {ticket.category} · Priority: {ticket.priority}
                  </span>
                </div>
                <span className={`badge ${ticket.status === 'RESOLVED' || ticket.status === 'CLOSED' ? 'green' : 'orange'}`}>
                  {ticket.status}
                </span>
              </div>

              <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
                {ticket.messages.map(m => (
                  <div
                    key={m.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: m.sender.role === 'ADMIN' ? '#f0fdf4' : '#f8fafc',
                      fontSize: 12,
                    }}
                  >
                    <b>{m.sender.name}</b> ({m.sender.role}): {m.body}
                  </div>
                ))}
              </div>

              {ticket.status !== 'CLOSED' && (
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <input
                    type="text"
                    placeholder="Reply to Support..."
                    value={replyByTicket[ticket.id] || ''}
                    onChange={e =>
                      setReplyByTicket(prev => ({ ...prev, [ticket.id]: e.target.value }))
                    }
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn light"
                    disabled={busyId === ticket.id}
                    onClick={() => handleReplyTicket(ticket.id)}
                  >
                    Send Reply
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
