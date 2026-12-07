import { useState, useEffect, useCallback } from 'react';
import { Clock, Lock, ShoppingCart, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatUnit } from '../../i18n/translations';
import { CartSummary } from '../../types';

function formatCountdown(expiresAt: string | null | undefined, nowMs: number): string | null {
  if (!expiresAt) return null;
  const diffSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function TravellerCartView({
  onCheckoutComplete,
  onBrowseTrips,
}: {
  onCheckoutComplete: () => Promise<void> | void;
  onBrowseTrips: () => void;
}) {
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadCart = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/cart');
      setCart(res.data || null);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load route cart');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCart();
  }, [loadCart]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleReserve = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setActionBusy(true);
    try {
      const res = await apiFetch('/cart/reserve', {
        method: 'POST',
        data: { ttlMinutes: 15 },
      });
      setSuccessMsg(
        `Stock locked via Redis for 15 minutes (expires ${new Date(res.data.expiresAt).toLocaleTimeString()}).`
      );
      await loadCart();
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to reserve stock');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCheckout = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setActionBusy(true);
    try {
      const res = await apiFetch('/bookings/checkout', {
        method: 'POST',
        data: {},
      });
      const orderCount = (res.data?.orders || []).length;
      setSuccessMsg(`Created ${orderCount} route-pickup booking order(s) in RESERVED status!`);
      await loadCart();
      await onCheckoutComplete();
    } catch (e: any) {
      setErrorMsg(e.message || 'Checkout failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    setErrorMsg('');
    setActionBusy(true);
    try {
      await apiFetch(`/cart/items/${itemId}`, { method: 'DELETE' });
      await loadCart();
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to remove item');
    } finally {
      setActionBusy(false);
    }
  };

  const handleClearCart = async () => {
    setErrorMsg('');
    setActionBusy(true);
    try {
      await apiFetch('/cart', { method: 'DELETE' });
      setSuccessMsg('Cart cleared and active reservations released.');
      await loadCart();
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to clear cart');
    } finally {
      setActionBusy(false);
    }
  };

  const countdown = formatCountdown(cart?.expiresAt, nowMs);
  const items = cart?.items || [];
  const reservations = cart?.activeReservations || [];
  const totalInr = (cart?.totalAmountPaise ?? 0) / 100;

  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3><ShoppingCart size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />Route Pickup Cart</h3>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Lock produce quantities atomically with Redis stock holds before completing your simulated checkout.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {countdown && (
              <span className="badge orange" data-testid="reservation-countdown">
                <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                Hold expires in {countdown}
              </span>
            )}
            <button type="button" className="btn light" style={{ fontSize: 12 }} onClick={onBrowseTrips}>
              Back to Route Search
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="alert-box error" role="alert" style={{ marginTop: 12 }}>
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="alert-box success" role="status" style={{ marginTop: 12 }}>
            <span>{successMsg}</span>
          </div>
        )}

        {loading ? (
          <p className="muted" style={{ marginTop: 18 }}>Loading cart...</p>
        ) : items.length === 0 ? (
          <div style={{ padding: '28px 0', textAlign: 'center' }}>
            <p className="muted">Your route cart is empty.</p>
            <button type="button" className="btn" onClick={onBrowseTrips}>
              Find Produce Along Your Route
            </button>
          </div>
        ) : (
          <div style={{ marginTop: 16 }}>
            <div className="tablewrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Produce & Pickup Point</th>
                    <th>Pickup Window</th>
                    <th>Quantity</th>
                    <th>Price</th>
                    <th>Subtotal</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(it => {
                    const price = it.unitPrice ?? it.produce?.expectedPrice ?? 0;
                    const unit = formatUnit(it.produce?.unit);
                    const hasHold = reservations.some(r => r.produceId === it.produceId);
                    const subtotalInr = it.lineTotalPaise != null ? it.lineTotalPaise / 100 : it.quantity * price;
                    return (
                      <tr key={it.id}>
                        <td>
                          <b>{it.produce?.crop || 'Produce'}</b>{' '}
                          {hasHold && <span className="badge green" style={{ fontSize: 10 }}>LOCKED</span>}
                          <div className="muted" style={{ fontSize: 12 }}>
                            {it.produce?.pickupPointName || it.produce?.location || 'Farm Pickup'}
                          </div>
                        </td>
                        <td className="muted" style={{ fontSize: 12 }}>
                          {it.pickupSlot ? (
                            <>
                              {new Date(it.pickupSlot.slotStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–
                              {new Date(it.pickupSlot.slotEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </>
                          ) : (
                            'Flexible Window'
                          )}
                        </td>
                        <td>{it.quantity} {unit}</td>
                        <td>₹{price}/{unit}</td>
                        <td><b>₹{subtotalInr.toFixed(2)}</b></td>
                        <td>
                          <button
                            type="button"
                            className="btn light"
                            aria-label={`Remove ${it.produce?.crop || 'item'}`}
                            style={{ padding: '4px 8px', fontSize: 11, color: '#ba3d2d' }}
                            disabled={actionBusy}
                            onClick={() => handleRemoveItem(it.id)}
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div
              style={{
                marginTop: 16,
                padding: 14,
                borderRadius: 8,
                background: '#f6faf7',
                border: '1px solid #d5e5da',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 12,
              }}
            >
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Estimated Total</div>
                <strong style={{ fontSize: 20 }}>
                  ₹{totalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn light" onClick={handleClearCart} disabled={actionBusy}>
                  Clear Cart
                </button>
                <button type="button" className="btn light" onClick={handleReserve} disabled={actionBusy}>
                  <Lock size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  Reserve Stock (15m Lock)
                </button>
                <button type="button" className="btn" onClick={handleCheckout} disabled={actionBusy}>
                  {actionBusy ? 'Processing...' : 'Checkout & Create Pickup Bookings'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
