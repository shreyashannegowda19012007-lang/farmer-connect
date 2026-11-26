import { useState, useEffect } from 'react';
import { apiFetch } from '../lib/api';
import { Order, Payment, EscrowEntry, Role } from '../types';

export function EscrowWidget({
  order,
  payment,
  role,
  onReleased,
}: {
  order: Order;
  payment: Payment;
  role: Role;
  onReleased?: () => void;
}) {
  const [escrow, setEscrow] = useState<EscrowEntry | null>(null);
  const [escLoading, setEscLoading] = useState(false);
  const [escError, setEscError] = useState('');
  const [successNote, setSuccessNote] = useState('');

  const refreshEscrow = () => {
    apiFetch(`/orders/${order.id}/escrow`)
      .then(res => setEscrow(res.data.escrowEntries?.[0] || null))
      .catch(() => setEscrow(null));
  };

  useEffect(() => {
    refreshEscrow();
  }, [order.id]);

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

  if (!payment || payment.status !== 'CAPTURED') return null;

  const isDelivered = order.status === 'DELIVERED';
  const isLocked = escrow?.entryType === 'ESCROW_LOCKED';
  const isReleased = escrow?.entryType === 'ESCROW_RELEASED';
  const isCancelled = escrow?.entryType === 'ESCROW_CANCELLED';

  return (
    <div style={{ marginTop: 12, padding: 12, border: '1px solid #d8e5dc', borderRadius: 8, background: '#f5faf6' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
            Payment is captured. Buyer can now lock the funds in the escrow ledger.
          </p>
          {role === 'BUYER' && order.status !== 'CANCELLED' && (
            <button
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
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Secured Amount: <b>₹{(escrow.amount / 100).toFixed(2)}</b> ({escrow.direction})</span>
            {isLocked && isDelivered && (
              <span className="badge orange">ELIGIBLE FOR RELEASE</span>
            )}
          </div>

          {role === 'ADMIN' && isLocked && isDelivered && (
            <div style={{ marginTop: 8 }}>
              <button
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
