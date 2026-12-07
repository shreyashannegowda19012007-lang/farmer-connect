import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  AbuseReportItem,
  AdminOpsOverview,
  AdminUserDirectoryItem,
  DisputeItem,
  FarmerPayoutItem,
  ReviewItem,
  SupportTicketItem,
} from '../../types';

type OpsTab = 'disputes' | 'users' | 'payouts' | 'tickets' | 'moderation';

export function AdminOpsConsoleView() {
  const [activeTab, setActiveTab] = useState<OpsTab>('disputes');
  const [overview, setOverview] = useState<AdminOpsOverview | null>(null);
  const [disputes, setDisputes] = useState<DisputeItem[]>([]);
  const [users, setUsers] = useState<AdminUserDirectoryItem[]>([]);
  const [payouts, setPayouts] = useState<FarmerPayoutItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [reports, setReports] = useState<AbuseReportItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Inline resolution controls per dispute
  const [selectedDisputeId, setSelectedDisputeId] = useState<string | null>(null);
  const [disputeDetail, setDisputeDetail] = useState<DisputeItem | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [noteInternal, setNoteInternal] = useState(false);
  const [resolutionType, setResolutionType] = useState<
    'RESOLVED_REFUND_FULL' | 'RESOLVED_REFUND_PARTIAL' | 'RESOLVED_PAYOUT_RELEASED' | 'DISMISSED'
  >('RESOLVED_PAYOUT_RELEASED');
  const [partialRefundRupees, setPartialRefundRupees] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');

  // Suspension reason inputs & Support replies
  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});
  const [holdReasons, setHoldReasons] = useState<Record<string, string>>({});
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, dRes, uRes, pRes, tRes, rRes, revRes] = await Promise.all([
        apiFetch('/admin/ops/overview'),
        apiFetch('/admin/disputes'),
        apiFetch(`/admin/users${userSearch.trim() ? `?q=${encodeURIComponent(userSearch.trim())}` : ''}`),
        apiFetch('/admin/payouts'),
        apiFetch('/admin/support/tickets'),
        apiFetch('/admin/reports'),
        apiFetch('/admin/reviews'),
      ]);
      setOverview(ovRes.data?.overview || null);
      setDisputes(dRes.data?.disputes || []);
      setUsers(uRes.data?.users || []);
      setPayouts(pRes.data?.payouts || []);
      setTickets(tRes.data?.tickets || []);
      setReports(rRes.data?.reports || []);
      setReviews(revRes.data?.reviews || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load Operations Console data');
    } finally {
      setLoading(false);
    }
  }, [userSearch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadDisputeDetail = async (id: string) => {
    setSelectedDisputeId(id);
    try {
      const res = await apiFetch(`/disputes/${id}`);
      setDisputeDetail(res.data?.dispute || null);
    } catch (e: any) {
      setError(e.message || 'Failed to load dispute timeline');
    }
  };

  const handleAssignSelf = async (id: string) => {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/admin/disputes/${id}/assign`, { method: 'PATCH' });
      setSuccess('Dispute assigned to your Admin queue.');
      await loadAll();
      if (selectedDisputeId === id) await loadDisputeDetail(id);
    } catch (e: any) {
      setError(e.message || 'Failed to assign dispute');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddDisputeNote = async (id: string) => {
    if (!adminNote.trim()) return;
    setBusyId(id);
    setError('');
    try {
      const res = await apiFetch(`/admin/disputes/${id}/notes`, {
        method: 'POST',
        data: { note: adminNote.trim(), isInternal: noteInternal },
      });
      setDisputeDetail(res.data?.dispute || null);
      setAdminNote('');
      setSuccess(noteInternal ? 'Internal ops note logged.' : 'Public comment added.');
    } catch (e: any) {
      setError(e.message || 'Failed to post note');
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveDispute = async (id: string) => {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      const refundAmountPaise =
        resolutionType === 'RESOLVED_REFUND_PARTIAL' && partialRefundRupees.trim()
          ? Math.round(Number(partialRefundRupees) * 100)
          : undefined;
      await apiFetch(`/admin/disputes/${id}/resolve`, {
        method: 'POST',
        data: {
          resolution: resolutionType,
          ...(refundAmountPaise ? { refundAmountPaise } : {}),
          resolutionNotes: resolutionNotes.trim(),
          releasePayoutNow: true,
        },
      });
      setSuccess(`Dispute resolved as ${resolutionType}.`);
      setResolutionNotes('');
      setPartialRefundRupees('');
      await loadAll();
      await loadDisputeDetail(id);
    } catch (e: any) {
      setError(e.message || 'Dispute resolution failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunReconciliation = async () => {
    setBusyId('recon');
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/reconciliation/run', { method: 'POST' });
      const report = res.data?.report;
      setSuccess(
        `Reconciliation ${report?.status || 'DONE'} (Discrepancy: ${report?.discrepancyPaise ?? 0} paise)`
      );
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Reconciliation failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSuspendUser = async (userId: string) => {
    const reason = (suspendReasons[userId] || '').trim() || 'Policy violation suspended by Admin Ops';
    setBusyId(userId);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/admin/users/${userId}/suspend`, {
        method: 'PATCH',
        data: { reason },
      });
      setSuccess('User suspended and active refresh sessions revoked.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to suspend user');
    } finally {
      setBusyId(null);
    }
  };

  const handleReactivateUser = async (userId: string) => {
    setBusyId(userId);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/admin/users/${userId}/reactivate`, { method: 'PATCH' });
      setSuccess('User account reactivated.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to reactivate user');
    } finally {
      setBusyId(null);
    }
  };

  const handleHoldPayout = async (payoutId: string) => {
    const reason = (holdReasons[payoutId] || '').trim() || 'Held by Admin Ops compliance review';
    setBusyId(payoutId);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/admin/payouts/${payoutId}/hold`, { method: 'POST', data: { reason } });
      setSuccess('Payout moved ON_HOLD.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to hold payout');
    } finally {
      setBusyId(null);
    }
  };

  const handleApprovePayout = async (payoutId: string) => {
    setBusyId(payoutId);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/admin/payouts/${payoutId}/approve`, {
        method: 'POST',
        data: { executeNow: true },
      });
      setSuccess('Payout approved and transfer triggered.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to approve payout');
    } finally {
      setBusyId(null);
    }
  };

  const handleReplySupportTicket = async (ticketId: string) => {
    const body = (ticketReplies[ticketId] || '').trim();
    if (!body) return;
    setBusyId(ticketId);
    setError('');
    try {
      await apiFetch(`/support/tickets/${ticketId}/messages`, {
        method: 'POST',
        data: { body, isInternalNote: false },
      });
      setTicketReplies(prev => ({ ...prev, [ticketId]: '' }));
      setSuccess('Support reply dispatched.');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to reply to ticket');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateTicketStatus = async (
    ticketId: string,
    status: SupportTicketItem['status']
  ) => {
    setBusyId(ticketId);
    setError('');
    try {
      await apiFetch(`/admin/support/tickets/${ticketId}`, { method: 'PATCH', data: { status } });
      setSuccess(`Ticket marked ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to update ticket status');
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateReview = async (reviewId: string, nextHidden: boolean) => {
    setBusyId(reviewId);
    setError('');
    try {
      await apiFetch(`/admin/reviews/${reviewId}/moderate`, {
        method: 'PATCH',
        data: { isHidden: nextHidden },
      });
      setSuccess(`Review ${nextHidden ? 'hidden' : 'restored'} and average rating recalculated.`);
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to moderate review');
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveReport = async (reportId: string, status: AbuseReportItem['status']) => {
    setBusyId(reportId);
    setError('');
    try {
      await apiFetch(`/admin/reports/${reportId}`, {
        method: 'PATCH',
        data: { status, resolutionNote: `Reviewed by Admin Ops (${status})` },
      });
      setSuccess(`Report updated to ${status}.`);
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to update report');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ margin: 0 }}>Admin Operations Console v2</h3>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Resolve disputes, hold/approve payouts, enforce account suspensions, triage support tickets, and moderate abuse.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn light"
            disabled={busyId === 'recon'}
            onClick={handleRunReconciliation}
          >
            {busyId === 'recon' ? 'Checking...' : 'Run Reconciliation Check'}
          </button>
          <button type="button" className="btn light" onClick={() => void loadAll()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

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

      {/* Live DB Operations KPIs */}
      {overview && (
        <div className="stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <div className="card" style={{ padding: 14 }}>
            <div className="muted" style={{ fontSize: 11 }}>Open Disputes</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#c2410c' }}>{overview.openDisputesCount}</div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div className="muted" style={{ fontSize: 11 }}>Open Support Tickets</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{overview.openSupportTicketsCount}</div>
            <div className="muted" style={{ fontSize: 11 }}>{overview.urgentSupportTicketsCount} high/urgent</div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div className="muted" style={{ fontSize: 11 }}>Payouts ON HOLD</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#b45309' }}>
              ₹{(overview.heldPayoutsPaise / 100).toFixed(0)}
            </div>
            <div className="muted" style={{ fontSize: 11 }}>{overview.heldPayoutsCount} held payout(s)</div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div className="muted" style={{ fontSize: 11 }}>Net Settled GMV</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#14472a' }}>
              ₹{(overview.netGmvPaise / 100).toFixed(0)}
            </div>
            <div className="muted" style={{ fontSize: 11 }}>
              Recon: {overview.lastReconciliationRun?.status || 'NONE'}
            </div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div className="muted" style={{ fontSize: 11 }}>Trust & KYC Queue</div>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{overview.openAbuseReportsCount + overview.pendingKycCount}</div>
            <div className="muted" style={{ fontSize: 11 }}>
              {overview.suspendedUsersCount} suspended · {overview.pendingKycCount} KYC
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tabs */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([
          ['disputes', `Dispute Desk (${disputes.length})`],
          ['users', `Users (${users.length})`],
          ['payouts', `Payout Controls (${payouts.length})`],
          ['tickets', `Support Tickets (${tickets.length})`],
          ['moderation', `Abuse & Reviews (${reports.length + reviews.length})`],
        ] as Array<[OpsTab, string]>).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={activeTab === key ? 'btn' : 'btn light'}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Dispute Desk */}
      {activeTab === 'disputes' && (
        <div className="card">
          <h4 style={{ marginTop: 0 }}>Dispute Resolution Queue</h4>
          {loading ? (
            <p className="muted">Loading disputes...</p>
          ) : disputes.length === 0 ? (
            <p className="muted">No disputes in queue.</p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {disputes.map(d => (
                <div
                  key={d.id}
                  data-testid={`admin-dispute-${d.disputeCode}`}
                  style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <span className="eyebrow">{d.disputeCode}</span>
                      <div style={{ fontWeight: 600 }}>
                        {d.order?.produce?.crop || 'Order'} · {d.reason} · Raised by {d.raisedBy?.name} vs {d.againstUser?.name}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        Order Amount: ₹{((d.order?.payments?.[0]?.amount || 0) / 100).toFixed(2)} ·
                        Payout Status: <b>{d.order?.farmerPayout?.status || 'NOT_SCHEDULED'}</b>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span className="badge orange">{d.status}</span>
                      <button
                        type="button"
                        className="btn light"
                        style={{ fontSize: 12, padding: '4px 10px' }}
                        onClick={() => void handleAssignSelf(d.id)}
                        disabled={busyId === d.id}
                      >
                        Assign Me
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ fontSize: 12, padding: '4px 10px' }}
                        onClick={() => void loadDisputeDetail(d.id)}
                      >
                        Inspect & Resolve
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {disputeDetail && (
            <div
              data-testid="admin-dispute-inspector"
              style={{ marginTop: 18, borderTop: '2px solid #14472a', paddingTop: 14 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ margin: 0 }}>
                  <ShieldAlert size={16} /> Inspecting {disputeDetail.disputeCode} ({disputeDetail.status})
                </h4>
                <button type="button" className="btn light" onClick={() => setDisputeDetail(null)}>
                  Close Inspector
                </button>
              </div>

              <p style={{ fontSize: 13 }}>{disputeDetail.description}</p>

              {/* Timeline */}
              <div style={{ background: '#f8fafc', padding: 10, borderRadius: 6, marginBottom: 12, fontSize: 12 }}>
                <b>Audit Timeline</b>
                {disputeDetail.timeline?.map(ev => (
                  <div key={ev.id} style={{ marginTop: 4 }}>
                    <span className="badge">{ev.eventType}</span>
                    {ev.isInternal && <span className="badge orange" style={{ marginLeft: 4 }}>INTERNAL</span>}{' '}
                    <span>{ev.note}</span>
                  </div>
                ))}
              </div>

              {/* Add Note */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                <input
                  type="text"
                  aria-label="Admin dispute note"
                  placeholder="Add investigation note..."
                  value={adminNote}
                  onChange={e => setAdminNote(e.target.value)}
                  style={{ flex: 1 }}
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={noteInternal}
                    onChange={e => setNoteInternal(e.target.checked)}
                  />
                  Internal Note
                </label>
                <button
                  type="button"
                  className="btn light"
                  disabled={busyId === disputeDetail.id}
                  onClick={() => void handleAddDisputeNote(disputeDetail.id)}
                >
                  Post Note
                </button>
              </div>

              {/* Resolve Dispute Financial Panel */}
              {['OPEN', 'UNDER_REVIEW', 'AWAITING_EVIDENCE'].includes(disputeDetail.status) && (
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 12 }}>
                  <h5 style={{ margin: '0 0 8px' }}>Resolve Dispute & Settle Funds</h5>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                    <select
                      aria-label="Dispute resolution decision"
                      value={resolutionType}
                      onChange={e => setResolutionType(e.target.value as any)}
                    >
                      <option value="RESOLVED_PAYOUT_RELEASED">Release Held Payout to Farmer</option>
                      <option value="RESOLVED_REFUND_PARTIAL">Partial Refund to Buyer</option>
                      <option value="RESOLVED_REFUND_FULL">Full Refund to Buyer (Reverse Payout)</option>
                      <option value="DISMISSED">Dismiss Dispute (Release Payout)</option>
                    </select>
                    {resolutionType === 'RESOLVED_REFUND_PARTIAL' && (
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        aria-label="Partial refund amount in rupees"
                        placeholder="Refund Amount (INR ₹)"
                        value={partialRefundRupees}
                        onChange={e => setPartialRefundRupees(e.target.value)}
                      />
                    )}
                    <input
                      type="text"
                      aria-label="Dispute resolution rationale"
                      placeholder="Mandatory resolution summary (>= 5 chars)"
                      value={resolutionNotes}
                      onChange={e => setResolutionNotes(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 10 }}
                    disabled={busyId === disputeDetail.id}
                    onClick={() => void handleResolveDispute(disputeDetail.id)}
                  >
                    Execute Dispute Resolution
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: User Management & Suspension */}
      {activeTab === 'users' && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <h4 style={{ margin: 0 }}>User Directory & Suspension Lockout</h4>
            <input
              type="text"
              aria-label="Search users"
              placeholder="Search name, email, or phone..."
              value={userSearch}
              onChange={e => setUserSearch(e.target.value)}
              style={{ maxWidth: 260 }}
            />
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role / Verification</th>
                  <th>Rating</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id} data-testid={`admin-user-row-${u.email || u.id}`}>
                    <td>
                      <b>{u.name}</b>
                      <div className="muted" style={{ fontSize: 12 }}>{u.email || u.phone}</div>
                    </td>
                    <td>
                      <span className="badge">{u.role}</span>{' '}
                      <span className="badge blue">{u.verificationStatus}</span>
                    </td>
                    <td>
                      {u.ratingCount > 0 ? `★ ${u.averageRating.toFixed(1)} (${u.ratingCount})` : 'No reviews'}
                    </td>
                    <td>
                      {u.isSuspended ? (
                        <span className="badge red">SUSPENDED: {u.suspendedReason}</span>
                      ) : (
                        <span className="badge green">ACTIVE</span>
                      )}
                    </td>
                    <td>
                      {u.role !== 'ADMIN' && (
                        u.isSuspended ? (
                          <button
                            type="button"
                            className="btn light"
                            disabled={busyId === u.id}
                            onClick={() => void handleReactivateUser(u.id)}
                            style={{ fontSize: 12, padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <UserCheck size={13} /> Reactivate
                          </button>
                        ) : (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <input
                              type="text"
                              placeholder="Suspension reason..."
                              value={suspendReasons[u.id] || ''}
                              onChange={e => setSuspendReasons(prev => ({ ...prev, [u.id]: e.target.value }))}
                              style={{ width: 150, fontSize: 12 }}
                            />
                            <button
                              type="button"
                              className="btn danger"
                              disabled={busyId === u.id}
                              onClick={() => void handleSuspendUser(u.id)}
                              style={{ fontSize: 12, padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <UserX size={13} /> Suspend
                            </button>
                          </div>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Payout Controls */}
      {activeTab === 'payouts' && (
        <div className="card">
          <h4 style={{ marginTop: 0 }}>Payout Hold & Approval Controls</h4>
          <table className="table">
            <thead>
              <tr>
                <th>Farmer</th>
                <th>Crop / Order</th>
                <th>Net Payout</th>
                <th>Status</th>
                <th>Hold / Approve</th>
              </tr>
            </thead>
            <tbody>
              {payouts.map(p => (
                <tr key={p.id}>
                  <td>{p.farmer?.name || p.farmerId}</td>
                  <td>{p.order?.produce?.crop || p.orderId.slice(0, 8)}</td>
                  <td>₹{(p.netPayoutPaise / 100).toFixed(2)}</td>
                  <td>
                    <span className={`badge ${p.status === 'TRANSFERRED' ? 'green' : p.status === 'ON_HOLD' ? 'orange' : 'blue'}`}>
                      {p.status}
                    </span>
                    {p.failureReason && <div className="muted" style={{ fontSize: 11 }}>{p.failureReason}</div>}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {['SCHEDULED', 'FAILED'].includes(p.status) && (
                        <>
                          <input
                            type="text"
                            placeholder="Hold reason..."
                            value={holdReasons[p.id] || ''}
                            onChange={e => setHoldReasons(prev => ({ ...prev, [p.id]: e.target.value }))}
                            style={{ width: 140, fontSize: 12 }}
                          />
                          <button
                            type="button"
                            className="btn light"
                            disabled={busyId === p.id}
                            onClick={() => void handleHoldPayout(p.id)}
                          >
                            Hold
                          </button>
                        </>
                      )}
                      {['ON_HOLD', 'SCHEDULED', 'FAILED'].includes(p.status) && (
                        <button
                          type="button"
                          className="btn"
                          disabled={busyId === p.id}
                          onClick={() => void handleApprovePayout(p.id)}
                        >
                          Approve & Pay
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 4: Support Tickets */}
      {activeTab === 'tickets' && (
        <div className="card">
          <h4 style={{ marginTop: 0 }}>Support Ticket Triage</h4>
          {tickets.map(t => (
            <div key={t.id} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <span className="eyebrow">{t.ticketCode}</span>
                  <div style={{ fontWeight: 600 }}>{t.subject}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {t.user?.name} ({t.user?.role}) · {t.category} · Priority: {t.priority}
                  </div>
                </div>
                <select
                  aria-label={`Status for ${t.ticketCode}`}
                  value={t.status}
                  onChange={e => void handleUpdateTicketStatus(t.id, e.target.value as any)}
                >
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="WAITING_ON_USER">WAITING_ON_USER</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
              </div>
              <div style={{ marginTop: 8, fontSize: 12 }}>
                {t.messages.map(m => (
                  <div key={m.id} style={{ padding: '4px 8px', background: '#f8fafc', marginTop: 4, borderRadius: 4 }}>
                    <b>{m.sender.name}</b>: {m.body}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input
                  type="text"
                  placeholder="Write official support reply..."
                  value={ticketReplies[t.id] || ''}
                  onChange={e => setTicketReplies(prev => ({ ...prev, [t.id]: e.target.value }))}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn light"
                  disabled={busyId === t.id}
                  onClick={() => void handleReplySupportTicket(t.id)}
                >
                  Send Reply
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 5: Abuse & Reviews Moderation */}
      {activeTab === 'moderation' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="card">
            <h4 style={{ marginTop: 0 }}>Abuse Reports ({reports.length})</h4>
            {reports.length === 0 ? (
              <p className="muted">No abuse reports flagged.</p>
            ) : (
              reports.map(r => (
                <div key={r.id} style={{ borderBottom: '1px solid #eee', padding: '10px 0', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <b>{r.category}</b> · Reporter: {r.reporter.name}
                    {r.reportedUser ? ` vs ${r.reportedUser.name}` : ''}
                    <div className="muted" style={{ fontSize: 12 }}>{r.details}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className="badge">{r.status}</span>
                    {r.status !== 'ACTION_TAKEN' && (
                      <button
                        type="button"
                        className="btn light"
                        onClick={() => void handleResolveReport(r.id, 'ACTION_TAKEN')}
                      >
                        Mark Action Taken
                      </button>
                    )}
                    {r.status !== 'DISMISSED' && (
                      <button
                        type="button"
                        className="btn light"
                        onClick={() => void handleResolveReport(r.id, 'DISMISSED')}
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="card">
            <h4 style={{ marginTop: 0 }}>Review Moderation ({reviews.length})</h4>
            {reviews.map(rev => (
              <div key={rev.id} style={{ borderBottom: '1px solid #eee', padding: '10px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <b>{'★'.repeat(rev.rating)}</b> ({rev.rating}/5) for <b>{rev.reviewee?.name}</b> by {rev.reviewer?.name}
                  <div className="muted" style={{ fontSize: 12 }}>{rev.comment || 'No comment'}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span className={`badge ${rev.isHidden ? 'red' : 'green'}`}>
                    {rev.isHidden ? 'HIDDEN' : 'VISIBLE'}
                  </span>
                  <button
                    type="button"
                    className="btn light"
                    onClick={() => void handleModerateReview(rev.id, !rev.isHidden)}
                  >
                    {rev.isHidden ? 'Restore Review' : 'Hide Abusive Review'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
