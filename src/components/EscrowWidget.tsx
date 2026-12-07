import { useState, useEffect } from 'react';
import { apiFetch } from '../lib/api';
import { Order, Payment, EscrowEntry, Role } from '../types';

export function EscrowWidget({
  order,
  payment,
  role,
  onReleased,
  onLocked,
}: {
  order: Order;
  payment: Payment;
  role: Role;
  onReleased?: () => void;
  onLocked?: () => void;
}) {
  const [escrow, setEscrow] = useState<EscrowEntry | null>(null);
  const [escLoading, setEscLoading] = useState(false);
  const [escError, setEscError] = useState('');
  const [successNote, setSuccessNote] = useState('');

  const refreshEscrow = () => {
    apiFetch(`/orders/${order.id}/escrow`)
      .then(res => {
        const entries: EscrowEntry[] = res.data.escrowEntries || [];
        const terminal =
          entries.find(e => e.entryType === 'ESCROW_RELEASED') ||
          entries.find(e => e.entryType === 'ESCROW_CANCELLED') ||
          entries[0] ||
          null;
        setEscrow(terminal);
      })
      .catch(() => setEscrow(null));
  };

  useEffect(() => {
    setEscError('');
    setSuccessNote('');
    refreshEscrow();
  }, [order.id, order.status, payment.status]);

  const handleLockEscrow = async () => {
    try {
      setEscLoading(true);
      setEscError('');
      const idempotencyKey = `esc_lock_${payment.id}_${Date.now()}`;
      const res = await apiFetch('/escrow/lock', {
        method: 'POST',
        data: { paymentId: payment.id, idempotencyKey }
      });
      setEscrow(res.data.escrowEntry);
      setSuccessNote('Simulated funds locked safely in escrow ledger!');
      onLocked?.();
    } catch (e: any) {
      setEscError(e.message);
    } finally {
      setEscLoading(false);
    }
  };

  const handleAdminRelease = async () => {
    try {
      setEscLoading(true);
      setEscError('');
      const idempotencyKey = `admin-release-${payment.id}-${Date.now()}`;
      await apiFetch('/escrow/release', {
        method: 'POST',
        data: { paymentId: payment.id, idempotencyKey }
      });
      setSuccessNote('Escrow funds released to supplier!');
      refreshEscrow();
      onReleased?.();
    } catch (e: any) {
      setEscError(e.message);
    } finally {
      setEscLoading(false);
    }
  };

  // Show when payment is captured OR when an escrow ledger entry (such as ESCROW_CANCELLED) already exists
  if (!payment || (payment.status !== 'CAPTURED' && !escrow)) return null;

  const isDelivered = order.status === 'DELIVERED' || order.status === 'PICKED_UP';
  const isPayer = role === 'BUYER' || role === 'TRAVELLER';
  const isLocked = escrow?.entryType === 'ESCROW_LOCKED';
  const isReleased = escrow?.entryType === 'ESCROW_RELEASED';
  const isCancelled = escrow?.entryType === 'ESCROW_CANCELLED';

  return (
    <div style={{ marginTop: 12, padding: 12, border: '1px solid #d8e5dc', borderRadius: 8, background: '#f5faf6' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span className="eyebrow" style={{ fontSize: 11 }}>Internal Escrow Ledger (Simulation)</span>
        {escrow && (
          <span className={`badge ${isReleased ? 'green' : isCancelled ? 'red' : 'blue'}`}>
            Ledger: {escrow.entryType}
          </span>
        )}
      </div>

      {escError && <div className="alert-box error" style={{ marginTop: 8, padding: '6px 10px' }}>{escError}</div>}
      {successNote && <div className="alert-box success" style={{ marginTop: 8, padding: '6px 10px' }}>{successNote}</div>}

      {!escrow ? (
        <div style={{ marginTop: 6 }}>
          <p className="muted" style={{ fontSize: 12, margin: '4px 0 8px' }}>
            Payment is captured. {role === 'TRAVELLER' ? 'Traveller' : 'Buyer'} can now lock the funds in the escrow ledger.
          </p>
          {isPayer && order.status !== 'CANCELLED' && order.status !== 'NO_SHOW' && (
            <button
              type="button"
              className="btn"
              style={{ fontSize: 12, padding: '4px 10px' }}
              onClick={handleLockEscrow}
              disabled={escLoading}
            >
              {escLoading ? 'Locking...' : 'Lock Funds in Escrow'}
            </button>
          )}
        </div>
      ) : (
        <div style={{ marginTop: 6, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span>
              {isCancelled ? 'Refunded Amount:' : 'Secured Amount:'}{' '}
              <b>₹{(escrow.amount / 100).toFixed(2)}</b> ({escrow.direction})
            </span>
            {isLocked && isDelivered && (
              <span className="badge orange">ELIGIBLE FOR RELEASE</span>
            )}
          </div>

          {role === 'ADMIN' && isLocked && isDelivered && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn"
                style={{ fontSize: 12, padding: '5px 12px' }}
                onClick={handleAdminRelease}
                disabled={escLoading}
              >
                {escLoading ? 'Releasing...' : 'Release Escrow to Supplier'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
