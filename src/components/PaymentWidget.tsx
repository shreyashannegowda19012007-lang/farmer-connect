import { useState, useEffect } from 'react';
import { apiFetch } from '../lib/api';
import { Order, Payment, Role } from '../types';
import { EscrowWidget } from './EscrowWidget';

export function PaymentWidget({
  order,
  role,
  onEscrowReleased,
}: {
  order: Order;
  role: Role;
  onEscrowReleased?: () => void;
}) {
  const [payment, setPayment] = useState<Payment | null>(null);
  const [pmtLoading, setPmtLoading] = useState(false);
  const [pmtError, setPmtError] = useState('');

  const refreshPayment = () => {
    apiFetch(`/orders/${order.id}/payment`)
      .then(res => setPayment(res.data.payment || null))
      .catch(() => setPayment(null));
  };

  useEffect(() => {
    setPmtError('');
    refreshPayment();
  }, [order.id, order.status]);

  const handleInitPayment = async () => {
    try {
      setPmtLoading(true);
      setPmtError('');
      const idempotencyKey = `pmt_${order.id}_${Date.now()}`;
      const res = await apiFetch('/payments', {
        method: 'POST',
        data: { orderId: order.id, idempotencyKey }
      });
      setPayment(res.data.payment);
    } catch (e: any) {
      setPmtError(e.message);
    } finally {
      setPmtLoading(false);
    }
  };

  const handleSimulatePayment = async (success: boolean) => {
    if (!payment) return;
    try {
      setPmtLoading(true);
      setPmtError('');
      const res = await apiFetch(`/payments/${payment.id}/simulate`, {
        method: 'POST',
        data: { success }
      });
      setPayment(res.data.payment);
    } catch (e: any) {
      setPmtError(e.message);
    } finally {
      setPmtLoading(false);
    }
  };

  const isPayer = role === 'BUYER' || role === 'TRAVELLER';
  const canTransact = isPayer && order.status !== 'CANCELLED' && order.status !== 'NO_SHOW';

  // Hide payment box for cancelled orders that never had a payment
  if ((order.status === 'CANCELLED' || order.status === 'NO_SHOW') && !payment) {
    return null;
  }

  const badgeClass =
    payment?.status === 'CAPTURED'
      ? 'green'
      : payment?.status === 'FAILED' || payment?.status === 'CANCELLED'
        ? 'red'
        : payment?.status === 'REFUNDED'
          ? 'blue'
          : 'orange';

  return (
    <div style={{ marginTop: 15, padding: 15, border: '1px dashed #cfd8d2', borderRadius: 8, background: '#fbfcfb' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span className="eyebrow" style={{ fontSize: 11 }}>Simulated Payment Gateway</span>
          <h5 style={{ margin: '4px 0', fontSize: 14 }}>
            Order Settlement: ₹{(order.agreedPrice * order.agreedQuantity).toLocaleString()}
          </h5>
          <span className="muted" style={{ fontSize: 11 }}>
            Simulation only — no real funds or banking credentials are processed.
          </span>
        </div>
        {payment && (
          <span className={`badge ${badgeClass}`}>
            Payment: {payment.status}
          </span>
        )}
      </div>

      {pmtError && <div className="alert-box error" style={{ marginTop: 8, padding: '6px 10px' }}>{pmtError}</div>}

      {!payment ? (
        <div style={{ marginTop: 8 }}>
          <p className="muted" style={{ fontSize: 13, margin: '4px 0 8px' }}>
            No payment initiated yet for this order.
          </p>
          {canTransact && (
            <button
              type="button"
              className="btn"
              style={{ fontSize: 12, padding: '5px 12px' }}
              onClick={handleInitPayment}
              disabled={pmtLoading}
            >
              {pmtLoading ? 'Initializing...' : 'Initialize Payment Intent'}
            </button>
          )}
        </div>
      ) : (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
            <span>Transaction Ref: <code style={{ fontSize: 11 }}>{payment.providerTxId || payment.id.substring(0, 10)}</code></span>
            <span>
              Gateway Amount: <b>₹{(payment.amount / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b> ({payment.amount} paise)
            </span>
          </div>

          {payment.status === 'FAILED' && (
            <div style={{ marginBottom: 8 }}>
              <p className="muted" style={{ fontSize: 12, color: '#ba3d2d', margin: '0 0 8px' }}>
                Failure reason: {payment.failureReason || 'Simulated payment failure'}. Simulation on a failed intent is locked; initialize a new intent to retry.
              </p>
              {canTransact && (
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 12, padding: '5px 12px' }}
                  onClick={handleInitPayment}
                  disabled={pmtLoading}
                >
                  {pmtLoading ? 'Retrying...' : 'Retry Payment Intent'}
                </button>
              )}
            </div>
          )}

          {payment.status === 'PENDING' && canTransact && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                className="btn"
                style={{ fontSize: 12, padding: '5px 12px' }}
                onClick={() => handleSimulatePayment(true)}
                disabled={pmtLoading}
              >
                Simulate Bank Success
              </button>
              <button
                type="button"
                className="btn light"
                style={{ fontSize: 12, padding: '5px 12px', color: '#ba3d2d', borderColor: '#ba3d2d' }}
                onClick={() => handleSimulatePayment(false)}
                disabled={pmtLoading}
              >
                Simulate Bank Failure
              </button>
            </div>
          )}

          <EscrowWidget
            order={order}
            payment={payment}
            role={role}
            onReleased={onEscrowReleased}
            onLocked={onEscrowReleased}
          />
        </div>
      )}
    </div>
  );
}
