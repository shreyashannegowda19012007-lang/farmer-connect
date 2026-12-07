import { useState, useEffect } from 'react';
import { apiFetch } from '../lib/api';
import { Order, Payment, PaymentPublicConfig, Role } from '../types';
import { EscrowWidget } from './EscrowWidget';

let cachedConfigPromise: Promise<PaymentPublicConfig | null> | null = null;

function getPaymentConfigOnce(): Promise<PaymentPublicConfig | null> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = apiFetch('/payments/config')
      .then(res => (res.data as PaymentPublicConfig) || null)
      .catch(() => null);
  }
  return cachedConfigPromise;
}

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
  const [config, setConfig] = useState<PaymentPublicConfig | null>(null);
  const [pmtLoading, setPmtLoading] = useState(false);
  const [pmtError, setPmtError] = useState('');
  const [rzpPayId, setRzpPayId] = useState('');
  const [rzpSig, setRzpSig] = useState('');

  const refreshPayment = () => {
    apiFetch(`/orders/${order.id}/payment`)
      .then(res => setPayment(res.data.payment || null))
      .catch(() => setPayment(null));
  };

  useEffect(() => {
    setPmtError('');
    refreshPayment();
    getPaymentConfigOnce().then(cfg => {
      if (cfg) setConfig(cfg);
    });
  }, [order.id, order.status]);

  const handleInitPayment = async () => {
    try {
      setPmtLoading(true);
      setPmtError('');
      const idempotencyKey = `pmt_${order.id}_${Date.now()}`;
      const res = await apiFetch('/payments', {
        method: 'POST',
        data: { orderId: order.id, idempotencyKey },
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
        data: { success },
      });
      setPayment(res.data.payment);
    } catch (e: any) {
      setPmtError(e.message);
    } finally {
      setPmtLoading(false);
    }
  };

  const handleVerifySignature = async () => {
    if (!payment || !rzpPayId.trim() || !rzpSig.trim()) {
      setPmtError('Enter both Razorpay payment ID and HMAC signature.');
      return;
    }
    try {
      setPmtLoading(true);
      setPmtError('');
      const res = await apiFetch(`/payments/${payment.id}/verify`, {
        method: 'POST',
        data: {
          providerOrderId: payment.providerOrderId,
          providerPaymentId: rzpPayId.trim(),
          signature: rzpSig.trim(),
        },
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

  // Hide payment box for cancelled/no-show orders that never had a payment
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

  const mode = config?.mode || 'SIMULATED';
  const modeLabel =
    mode === 'LIVE'
      ? 'LIVE RAZORPAY GATEWAY'
      : mode === 'TEST_MODE'
        ? 'RAZORPAY TEST MODE (SANDBOX)'
        : 'SIMULATED PAYMENT GATEWAY';

  // Integer-paise display preview before payment object arrives or from persisted breakdown
  const orderGrossPaise = payment?.amount ?? Math.round(order.agreedPrice * order.agreedQuantity * 100);
  const commissionBps = config?.commissionBps ?? 500;
  const gstBps = config?.gstOnCommissionBps ?? 1800;
  const feePaise =
    payment?.platformFeePaise && payment.platformFeePaise > 0
      ? payment.platformFeePaise
      : Math.round((orderGrossPaise * commissionBps) / 10000);
  const gstPaise =
    payment?.gstOnFeePaise && payment.gstOnFeePaise > 0
      ? payment.gstOnFeePaise
      : Math.round((feePaise * gstBps) / 10000);
  const netPayoutPaise =
    payment?.netFarmerPayoutPaise && payment.netFarmerPayoutPaise > 0
      ? payment.netFarmerPayoutPaise
      : orderGrossPaise - feePaise - gstPaise;

  return (
    <div style={{ marginTop: 15, padding: 15, border: '1px dashed #cfd8d2', borderRadius: 8, background: '#fbfcfb' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span className="eyebrow" style={{ fontSize: 11 }} data-testid="payment-mode-label">
            {modeLabel}
          </span>
          <h5 style={{ margin: '4px 0', fontSize: 14 }}>
            Order Settlement: ₹{(orderGrossPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </h5>
          <span className="muted" style={{ fontSize: 11 }}>
            {config?.disclosure || 'Simulation only — no real funds or banking credentials are processed.'}
          </span>
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }} data-testid="payment-fee-breakdown">
            Fee Split: Commission ₹{(feePaise / 100).toFixed(2)} + GST ₹{(gstPaise / 100).toFixed(2)} · Net Farmer Payout: <b>₹{(netPayoutPaise / 100).toFixed(2)}</b>
          </div>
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
            <span>
              Transaction Ref: <code style={{ fontSize: 11 }}>{payment.providerPaymentId || payment.providerOrderId || payment.providerTxId || payment.id.substring(0, 10)}</code>
            </span>
            <span>
              Gateway Amount: <b>₹{(payment.amount / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b> ({payment.amount} paise)
            </span>
          </div>

          {payment.refunds && payment.refunds.length > 0 && (
            <div style={{ marginBottom: 8, padding: '6px 10px', borderRadius: 6, background: '#f0f7ff', border: '1px solid #cce2ff', fontSize: 12 }}>
              {payment.refunds.map(r => (
                <div key={r.id}>
                  <b>Refund {r.status}:</b> ₹{(r.amountPaise / 100).toFixed(2)} ({r.reason})
                  {r.cancellationFeePaise > 0 ? ` · Policy fee retained: ₹${(r.cancellationFeePaise / 100).toFixed(2)}` : ''}
                </div>
              ))}
            </div>
          )}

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

          {payment.status === 'PENDING' && canTransact && mode !== 'LIVE' && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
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

          {payment.status === 'PENDING' && canTransact && config?.provider === 'razorpay' && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                placeholder="Razorpay Payment ID (pay_...)"
                value={rzpPayId}
                onChange={e => setRzpPayId(e.target.value)}
                style={{ fontSize: 12, padding: '4px 8px', maxWidth: 180 }}
              />
              <input
                type="text"
                placeholder="HMAC Signature"
                value={rzpSig}
                onChange={e => setRzpSig(e.target.value)}
                style={{ fontSize: 12, padding: '4px 8px', maxWidth: 200 }}
              />
              <button
                type="button"
                className="btn"
                style={{ fontSize: 12, padding: '5px 10px' }}
                onClick={handleVerifySignature}
                disabled={pmtLoading}
              >
                Verify Checkout Signature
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
