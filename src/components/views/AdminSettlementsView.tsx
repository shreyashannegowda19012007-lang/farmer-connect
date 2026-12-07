import React, { useState, useEffect, useCallback } from 'react';
import { Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../lib/api';
import {
  FarmerPayoutItem,
  Order,
  ReconciliationRunItem,
  SettlementBatchItem,
} from '../../types';

export function AdminSettlementsView({
  orders,
  onOrdersUpdated,
}: {
  orders: Order[];
  onOrdersUpdated?: () => Promise<void> | void;
}) {
  const [payouts, setPayouts] = useState<FarmerPayoutItem[]>([]);
  const [batches, setBatches] = useState<SettlementBatchItem[]>([]);
  const [runs, setRuns] = useState<ReconciliationRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Dispute refund form state
  const [refundOrderId, setRefundOrderId] = useState('');
  const [refundAmountInr, setRefundAmountInr] = useState('');
  const [refundReason, setRefundReason] = useState<'DISPUTE_RESOLUTION' | 'ADMIN_OVERRIDE'>('DISPUTE_RESOLUTION');
  const [refundNotes, setRefundNotes] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes, rRes] = await Promise.all([
        apiFetch('/admin/payouts'),
        apiFetch('/admin/settlements'),
        apiFetch('/admin/reconciliation/runs?limit=15'),
      ]);
      setPayouts(pRes.data?.payouts || []);
      setBatches(sRes.data?.settlements || []);
      setRuns(rRes.data?.runs || []);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load finance & reconciliation data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunReconciliation = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyAction('reconciliation');
    try {
      const res = await apiFetch('/admin/reconciliation/run', { method: 'POST' });
      const report = res.data?.report;
      setSuccessMsg(
        `Reconciliation ${report?.status || 'DONE'} — Discrepancy: ₹${((report?.discrepancyPaise ?? 0) / 100).toFixed(2)}`
      );
      await loadAll();
    } catch (e: any) {
      setErrorMsg(e.message || 'Reconciliation failed');
    } finally {
      setBusyAction('');
    }
  };

  const handleGenerateBatch = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyAction('batch');
    try {
      const res = await apiFetch('/admin/settlements/generate', { method: 'POST', data: {} });
      const b = res.data?.batch;
      setSuccessMsg(
        `Generated Settlement Batch ${b?.batchCode} (${b?.totalPayoutsCount} payouts · ₹${((b?.totalNetPayoutPaise ?? 0) / 100).toFixed(2)} net)`
      );
      await loadAll();
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to generate settlement batch');
    } finally {
      setBusyAction('');
    }
  };

  const handleRetryPayout = async (payoutId: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    setBusyAction(`retry-${payoutId}`);
    try {
      await apiFetch(`/admin/payouts/${payoutId}/retry`, { method: 'POST' });
      setSuccessMsg('Payout transfer retried successfully.');
      await loadAll();
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to retry payout');
    } finally {
      setBusyAction('');
    }
  };

  const handleExportCsv = async (batch: SettlementBatchItem) => {
    setErrorMsg('');
    try {
      await downloadAuthenticatedFile(`/admin/settlements/${batch.id}/export?format=csv`, `${batch.batchCode}.csv`);
      setSuccessMsg(`Downloaded CSV export for ${batch.batchCode}.`);
    } catch (e: any) {
      setErrorMsg(e.message || 'CSV export failed');
    }
  };

  const handleDisputeRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundOrderId.trim()) {
      setErrorMsg('Select or enter an Order ID.');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setBusyAction('refund');
    try {
      const amountPaise =
        refundAmountInr.trim() !== ''
          ? Math.round(Number(refundAmountInr.trim()) * 100)
          : undefined;
      const res = await apiFetch(`/admin/orders/${refundOrderId.trim()}/refund`, {
        method: 'POST',
        data: {
          amountPaise,
          reason: refundReason,
          notes: refundNotes.trim(),
          idempotencyKey: `admin-dispute-${refundOrderId.trim()}-${Date.now()}`,
        },
      });
      const r = res.data?.refund;
      setSuccessMsg(
        `Refund processed cleanly: ₹${((r?.amountPaise ?? 0) / 100).toFixed(2)} (${r?.status})`
      );
      setRefundAmountInr('');
      setRefundNotes('');
      await Promise.all([loadAll(), onOrdersUpdated?.()]);
    } catch (e: any) {
      setErrorMsg(e.message || 'Dispute refund failed');
    } finally {
      setBusyAction('');
    }
  };

  const latestRun = runs[0] || null;
  const refundableOrders = orders.filter(
    o => o.status !== 'CANCELLED' && o.status !== 'NO_SHOW'
  );

  return (
    <section>
      {errorMsg && (
        <div className="alert-box error" role="alert" style={{ marginBottom: 14 }}>
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="alert-box success" role="status" style={{ marginBottom: 14 }}>
          <span>{successMsg}</span>
        </div>
      )}

      {/* Daily Paise-Exact Reconciliation Console */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3><ShieldCheck size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />Paise-Exact Daily Reconciliation</h3>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Verifies captured payments, double-entry escrow ledger, refunds, and farmer payouts to the exact integer paisa.
            </p>
          </div>
          <button
            type="button"
            className="btn"
            disabled={busyAction !== ''}
            onClick={handleRunReconciliation}
          >
            <RefreshCw size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {busyAction === 'reconciliation' ? 'Reconciling...' : 'Run Daily Reconciliation Now'}
          </button>
        </div>

        {latestRun && (
          <div
            data-testid="latest-reconciliation-card"
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 8,
              border: '1px solid #d5e5da',
              background: latestRun.status === 'MATCHED' ? '#f4faf6' : '#fff5f5',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <span className={`badge ${latestRun.status === 'MATCHED' ? 'green' : 'red'}`} data-testid="reconciliation-status">
                  {latestRun.status}
                </span>
                <span className="muted" style={{ marginLeft: 10, fontSize: 12 }}>
                  Checked {latestRun.checkedPaymentsCount} payments · {latestRun.checkedLedgerEntriesCount} ledger entries · {latestRun.checkedPayoutsCount} payouts · {latestRun.checkedRefundsCount} refunds
                </span>
              </div>
              <strong data-testid="reconciliation-discrepancy">
                Discrepancy: ₹{(latestRun.discrepancyPaise / 100).toFixed(2)} ({latestRun.discrepancyPaise} paise)
              </strong>
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 8, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <span>Captured: <b>₹{(latestRun.totalCapturedPaise / 100).toFixed(2)}</b></span>
              <span>Escrow Locked: <b>₹{(latestRun.totalEscrowLockedPaise / 100).toFixed(2)}</b></span>
              <span>Escrow Released: <b>₹{(latestRun.totalEscrowReleasedPaise / 100).toFixed(2)}</b></span>
              <span>Refunded: <b>₹{(latestRun.totalRefundedPaise / 100).toFixed(2)}</b></span>
              <span>Net Payouts: <b>₹{(latestRun.totalPayoutsPaise / 100).toFixed(2)}</b></span>
            </div>
          </div>
        )}
      </div>

      {/* Settlement Batches */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3>Settlement Batches & Exports</h3>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Group scheduled and transferred farmer payouts into downloadable CSV/JSON settlement reports.
            </p>
          </div>
          <button
            type="button"
            className="btn"
            disabled={busyAction !== ''}
            onClick={handleGenerateBatch}
          >
            {busyAction === 'batch' ? 'Generating...' : 'Generate Settlement Batch'}
          </button>
        </div>

        {loading ? (
          <p className="muted" style={{ marginTop: 14 }}>Loading batches...</p>
        ) : batches.length === 0 ? (
          <p className="muted" style={{ marginTop: 14 }}>No settlement batches generated yet.</p>
        ) : (
          <div className="tablewrap" style={{ marginTop: 14 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Batch Code</th>
                  <th>Payouts</th>
                  <th>Gross</th>
                  <th>Commission + GST</th>
                  <th>Net Payout</th>
                  <th>Status</th>
                  <th>Export</th>
                </tr>
              </thead>
              <tbody>
                {batches.map(b => (
                  <tr key={b.id}>
                    <td><b>{b.batchCode}</b></td>
                    <td>{b.totalPayoutsCount}</td>
                    <td>₹{(b.totalGrossPaise / 100).toFixed(2)}</td>
                    <td className="muted">₹{((b.totalCommissionPaise + b.totalGstPaise) / 100).toFixed(2)}</td>
                    <td><b>₹{(b.totalNetPayoutPaise / 100).toFixed(2)}</b></td>
                    <td><span className={`badge ${b.status === 'COMPLETED' ? 'green' : 'blue'}`}>{b.status}</span></td>
                    <td>
                      <button
                        type="button"
                        className="btn light"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => handleExportCsv(b)}
                      >
                        <Download size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        Export CSV
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Farmer Payouts & Dispute Refund Grid */}
      <div className="grid2">
        <div className="card">
          <h3>Farmer Payouts ({payouts.length})</h3>
          {payouts.length === 0 ? (
            <p className="muted">No payouts scheduled yet. Release escrow on a DELIVERED or PICKED_UP order first.</p>
          ) : (
            <div className="tablewrap" style={{ marginTop: 12 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Farmer / Crop</th>
                    <th>Net Payout</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.map(p => (
                    <tr key={p.id}>
                      <td>
                        <b>{p.farmer?.name || p.farmerId.slice(0, 8)}</b>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {p.order?.produce?.crop || 'Produce'} · Gross ₹{(p.grossAmountPaise / 100).toFixed(2)}
                        </div>
                      </td>
                      <td>
                        <b>₹{(p.netPayoutPaise / 100).toFixed(2)}</b>
                        <div className="muted" style={{ fontSize: 11 }}>
                          Fee ₹{(p.platformFeePaise / 100).toFixed(2)} + GST ₹{(p.gstOnFeePaise / 100).toFixed(2)}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${p.status === 'TRANSFERRED' ? 'green' : p.status === 'FAILED' ? 'red' : 'orange'}`}>
                          {p.status}
                        </span>
                      </td>
                      <td>
                        {['SCHEDULED', 'FAILED', 'ON_HOLD'].includes(p.status) ? (
                          <button
                            type="button"
                            className="btn light"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            disabled={busyAction !== ''}
                            onClick={() => handleRetryPayout(p.id)}
                          >
                            Retry Transfer
                          </button>
                        ) : (
                          <code style={{ fontSize: 11 }}>{p.providerTransferId || '—'}</code>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h3>Dispute & Partial Refund Tool</h3>
          <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
            Issue a full or partial idempotent refund against a captured, unreleased order payment.
          </p>
          <form onSubmit={handleDisputeRefund}>
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="dispute-order-select">Order</label>
              <select
                id="dispute-order-select"
                value={refundOrderId}
                onChange={e => setRefundOrderId(e.target.value)}
                required
              >
                <option value="">Select Order...</option>
                {refundableOrders.map(o => (
                  <option key={o.id} value={o.id}>
                    #{o.id.slice(0, 8)} · {o.produce?.crop || 'Crop'} · ₹{(o.agreedQuantity * o.agreedPrice).toFixed(2)} ({o.status})
                  </option>
                ))}
              </select>
            </div>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="dispute-amount-inr">Partial Refund Amount (INR, leave blank for full)</label>
                <input
                  id="dispute-amount-inr"
                  type="number"
                  step="0.01"
                  min="1"
                  placeholder="Optional partial INR"
                  value={refundAmountInr}
                  onChange={e => setRefundAmountInr(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="dispute-reason">Reason</label>
                <select
                  id="dispute-reason"
                  value={refundReason}
                  onChange={e => setRefundReason(e.target.value as 'DISPUTE_RESOLUTION' | 'ADMIN_OVERRIDE')}
                >
                  <option value="DISPUTE_RESOLUTION">DISPUTE_RESOLUTION</option>
                  <option value="ADMIN_OVERRIDE">ADMIN_OVERRIDE</option>
                </select>
              </div>
            </div>
            <div className="field" style={{ marginTop: 10 }}>
              <label htmlFor="dispute-notes">Audit Notes</label>
              <input
                id="dispute-notes"
                type="text"
                required
                minLength={3}
                placeholder="e.g. Partial quality dispute credit"
                value={refundNotes}
                onChange={e => setRefundNotes(e.target.value)}
              />
            </div>
            <button type="submit" className="btn" style={{ marginTop: 12, width: '100%' }} disabled={busyAction !== ''}>
              {busyAction === 'refund' ? 'Processing Refund...' : 'Process Dispute Refund'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
