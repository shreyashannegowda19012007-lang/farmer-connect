import { useState } from 'react';
import { MessageCircle, QrCode, ShieldAlert, ShieldCheck, Star } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { DisputeReasonType, Role, Order, HandoverPass } from '../../types';
import { PaymentWidget } from '../PaymentWidget';
import { QrCodeSvg } from '../QrCodeSvg';
import { OrderChatPanel } from '../OrderChatPanel';
import { ShipmentTrackerPanel } from '../ShipmentTrackerPanel';

export function OrdersView({
  orders,
  role,
  currentUserId,
  loading,
  onAdvanceStatus,
  onCancelOrder,
  onEscrowReleased,
  onOrderMutated,
}: {
  orders: Order[];
  role: Role;
  currentUserId?: string;
  loading: boolean;
  onAdvanceStatus: (orderId: string, currentStatus: string, targetStatus?: string) => void;
  onCancelOrder: (orderId: string) => void;
  onEscrowReleased?: () => void;
  onOrderMutated?: () => Promise<void> | void;
}) {
  const [handoverByOrder, setHandoverByOrder] = useState<Record<string, HandoverPass>>({});
  const [loadingPassId, setLoadingPassId] = useState<string | null>(null);
  const [verifyOpenOrderId, setVerifyOpenOrderId] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const [localSuccess, setLocalSuccess] = useState('');

  // Phase 5 interactive panels & modals
  const [chatOrder, setChatOrder] = useState<Order | null>(null);
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [disputeOrder, setDisputeOrder] = useState<Order | null>(null);
  const [disputeReason, setDisputeReason] = useState<DisputeReasonType>('QUALITY_MISMATCH');
  const [disputeDesc, setDisputeDesc] = useState('');
  const [disputeRefundInr, setDisputeRefundInr] = useState('');

  const handleLoadPickupPass = async (orderId: string) => {
    setLocalError('');
    setLoadingPassId(orderId);
    try {
      const res = await apiFetch(`/orders/${orderId}/handover`);
      if (res.data?.handover) {
        setHandoverByOrder(prev => ({ ...prev, [orderId]: res.data.handover }));
      }
    } catch (e: any) {
      setLocalError(e.message || 'Failed to load pickup pass');
    } finally {
      setLoadingPassId(null);
    }
  };

  const handleConfirmHandover = async (orderId: string) => {
    const trimmed = verifyCode.trim();
    if (!trimmed) {
      setLocalError('Please enter the 6-digit OTP or QR token provided by the Traveller.');
      return;
    }
    setLocalError('');
    setLocalSuccess('');
    setActionBusyId(orderId);
    try {
      const isOtp = /^\d{6}$/.test(trimmed);
      await apiFetch(`/orders/${orderId}/handover/confirm`, {
        method: 'POST',
        data: isOtp ? { otp: trimmed } : { qrToken: trimmed },
      });
      setVerifyCode('');
      setVerifyOpenOrderId(null);
      setLocalSuccess('Handover verified! Order marked as PICKED_UP.');
      await onOrderMutated?.();
    } catch (e: any) {
      setLocalError(e.message || 'Handover confirmation failed');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleMarkNoShow = async (orderId: string) => {
    setLocalError('');
    setLocalSuccess('');
    setActionBusyId(orderId);
    try {
      await apiFetch(`/orders/${orderId}/no-show`, {
        method: 'POST',
        data: {
          reason: 'Traveller did not arrive within pickup window',
          ...(role === 'ADMIN' ? { forceAfterWindow: true } : {}),
        },
      });
      setLocalSuccess('Order marked NO_SHOW and remaining inventory restocked.');
      await onOrderMutated?.();
    } catch (e: any) {
      setLocalError(e.message || 'Failed to mark order as no-show');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewOrder) return;
    setLocalError('');
    setLocalSuccess('');
    setActionBusyId(reviewOrder.id);
    try {
      await apiFetch(`/orders/${reviewOrder.id}/reviews`, {
        method: 'POST',
        data: {
          rating: reviewRating,
          comment: reviewComment.trim() || undefined,
        },
      });
      setLocalSuccess(`Submitted ${reviewRating}-star verified review for ${reviewOrder.produce?.crop || 'order'}.`);
      setReviewOrder(null);
      setReviewComment('');
      setReviewRating(5);
      await onOrderMutated?.();
    } catch (e: any) {
      setLocalError(e.message || 'Failed to submit review');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleOpenDispute = async () => {
    if (!disputeOrder) return;
    setLocalError('');
    setLocalSuccess('');
    setActionBusyId(disputeOrder.id);
    try {
      const requestedRefundPaise = disputeRefundInr.trim()
        ? Math.round(Number(disputeRefundInr) * 100)
        : undefined;
      const res = await apiFetch(`/orders/${disputeOrder.id}/disputes`, {
        method: 'POST',
        data: {
          reason: disputeReason,
          description: disputeDesc.trim(),
          ...(requestedRefundPaise ? { requestedRefundPaise } : {}),
        },
      });
      const code = res.data?.dispute?.disputeCode || 'Dispute';
      setLocalSuccess(`${code} opened and any scheduled payout has been placed ON_HOLD.`);
      setDisputeOrder(null);
      setDisputeDesc('');
      setDisputeRefundInr('');
      await onOrderMutated?.();
    } catch (e: any) {
      setLocalError(e.message || 'Failed to open dispute');
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3>Orders & Supply Traceability</h3>
            <p className="muted">Manual order status progression, route-pickup OTP/QR handovers, payment simulation, and simulated escrow tracking.</p>
          </div>
          <span className="muted">{orders.length} total orders</span>
        </div>

        {localError && (
          <div className="alert-box error" role="alert" style={{ marginTop: 12 }}>
            <span>{localError}</span>
          </div>
        )}
        {localSuccess && (
          <div className="alert-box success" role="status" style={{ marginTop: 12 }}>
            <span>{localSuccess}</span>
          </div>
        )}

        {orders.length === 0 ? (
          <p className="muted" style={{ padding: '30px 0', textAlign: 'center' }}>
            No orders found.
          </p>
        ) : (
          orders.map(o => {
            const isRoutePickup = o.fulfillmentMode === 'ROUTE_PICKUP';

            const canSupplierAdvance =
              !isRoutePickup &&
              (role === 'FARMER' || role === 'FPO') &&
              ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKUP'].includes(o.status);

            const canRouteReady =
              isRoutePickup &&
              (role === 'FARMER' || role === 'FPO' || role === 'ADMIN') &&
              ['RESERVED', 'CONFIRMED'].includes(o.status);

            const canVerifyHandover =
              isRoutePickup &&
              (role === 'FARMER' || role === 'FPO' || role === 'ADMIN') &&
              ['CONFIRMED', 'READY_FOR_PICKUP'].includes(o.status);

            const canViewPickupPass =
              isRoutePickup &&
              (role === 'TRAVELLER' || role === 'ADMIN') &&
              ['CONFIRMED', 'READY_FOR_PICKUP', 'PICKED_UP'].includes(o.status);

            const canAdminAdvance =
              !isRoutePickup &&
              role === 'ADMIN' &&
              o.status !== 'DELIVERED' &&
              o.status !== 'CANCELLED';

            const canBuyerConfirmReceipt = !isRoutePickup && role === 'BUYER' && o.status === 'IN_TRANSIT';

            const canCancel =
              (role === 'BUYER' && ['PENDING', 'CONFIRMED'].includes(o.status)) ||
              (role === 'TRAVELLER' && ['PENDING', 'RESERVED', 'CONFIRMED', 'READY_FOR_PICKUP'].includes(o.status)) ||
              ((role === 'FARMER' || role === 'FPO') &&
                ['PENDING', 'RESERVED', 'CONFIRMED', 'PROCESSING', 'PICKUP', 'READY_FOR_PICKUP'].includes(o.status)) ||
              (role === 'ADMIN' && !['DELIVERED', 'PICKED_UP', 'CANCELLED', 'NO_SHOW'].includes(o.status));

            const badgeColor =
              o.status === 'DELIVERED' || o.status === 'PICKED_UP'
                ? 'green'
                : o.status === 'CANCELLED' || o.status === 'NO_SHOW'
                  ? 'red'
                  : 'orange';

            const handoverPass = handoverByOrder[o.id];

            return (
              <div key={o.id} data-testid="order-card" style={{ borderBottom: '1px solid #eee', paddingBottom: 22, marginBottom: 22 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="eyebrow">Order #{o.id.substring(0, 8)}</span>
                      {isRoutePickup && <span className="badge blue">ROUTE PICKUP</span>}
                    </div>
                    <h4 style={{ margin: '4px 0', fontSize: 18 }}>
                      {o.produce?.crop || 'Produce'} · {o.agreedQuantity} kg @ ₹{o.agreedPrice}/kg
                    </h4>
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                      {isRoutePickup ? 'Traveller' : 'Buyer'}: <b>{o.buyer?.name || 'Buyer'}</b> | Supplier: <b>{o.supplier?.name || 'Supplier'}</b>
                    </p>
                    {isRoutePickup && (o.trip || o.produce?.pickupPointName || o.pickupSlot) && (
                      <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
                        {o.trip ? `Route: ${o.trip.originName} → ${o.trip.destinationName} · ` : ''}
                        {o.produce?.pickupPointName ? `Pickup Point: ${o.produce.pickupPointName}` : ''}
                        {o.pickupSlot
                          ? ` · Window: ${new Date(o.pickupSlot.slotStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–${new Date(o.pickupSlot.slotEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : ''}
                      </p>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className={`badge ${badgeColor}`}>
                      {o.status}
                    </span>

                    {(canSupplierAdvance || canAdminAdvance) && (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: 12, padding: '4px 10px' }}
                          onClick={() => onAdvanceStatus(o.id, o.status)}
                          disabled={loading}
                        >
                          Advance Fulfillment Step
                        </button>
                      </div>
                    )}

                    {canRouteReady && (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: 12, padding: '4px 10px' }}
                          onClick={() => onAdvanceStatus(o.id, o.status, 'READY_FOR_PICKUP')}
                          disabled={loading}
                        >
                          Mark Ready for Pickup
                        </button>
                      </div>
                    )}

                    {canVerifyHandover && (
                      <div style={{ marginTop: 8, display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: 12, padding: '4px 10px', background: '#1c6d42' }}
                          onClick={() => {
                            setVerifyCode('');
                            setVerifyOpenOrderId(verifyOpenOrderId === o.id ? null : o.id);
                          }}
                          disabled={loading || actionBusyId === o.id}
                        >
                          <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          Confirm Pickup Handover
                        </button>
                        <button
                          type="button"
                          className="btn light"
                          style={{ fontSize: 11, padding: '4px 8px', color: '#8f4700', borderColor: '#f5cfa0' }}
                          onClick={() => handleMarkNoShow(o.id)}
                          disabled={loading || actionBusyId === o.id}
                        >
                          Mark No-Show
                        </button>
                      </div>
                    )}

                    {canViewPickupPass && (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn light"
                          style={{ fontSize: 12, padding: '4px 10px' }}
                          onClick={() => handleLoadPickupPass(o.id)}
                          disabled={loadingPassId === o.id}
                        >
                          <QrCode size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          {loadingPassId === o.id
                            ? 'Loading Pass...'
                            : handoverPass
                              ? 'Refresh Pickup Pass'
                              : 'Show Pickup Pass (OTP & QR)'}
                        </button>
                      </div>
                    )}

                    {canBuyerConfirmReceipt && (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: 12, padding: '4px 10px', background: '#247648' }}
                          onClick={() => onAdvanceStatus(o.id, 'IN_TRANSIT')}
                          disabled={loading}
                        >
                          Confirm Receipt (Delivered)
                        </button>
                      </div>
                    )}

                    {canCancel && (
                      <div style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="btn light"
                          style={{ fontSize: 11, padding: '3px 8px', color: '#ba3d2d', borderColor: '#ffccc7' }}
                          onClick={() => onCancelOrder(o.id)}
                          disabled={loading}
                        >
                          Cancel Order
                        </button>
                      </div>
                    )}

                    {/* Phase 5: Order Chat, Verified Rating & Dispute actions */}
                    <div style={{ marginTop: 8, display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn light"
                        style={{ fontSize: 11, padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        onClick={() => setChatOrder(o)}
                      >
                        <MessageCircle size={12} /> Order Chat
                      </button>

                      {role !== 'ADMIN' && ['DELIVERED', 'PICKED_UP'].includes(o.status) && (
                        <button
                          type="button"
                          className="btn light"
                          style={{ fontSize: 11, padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onClick={() => {
                            setReviewRating(5);
                            setReviewComment('');
                            setReviewOrder(o);
                          }}
                        >
                          <Star size={12} /> Rate Order
                        </button>
                      )}

                      {role !== 'ADMIN' &&
                        ['CONFIRMED', 'PROCESSING', 'IN_TRANSIT', 'READY_FOR_PICKUP', 'DELIVERED', 'PICKED_UP', 'NO_SHOW'].includes(o.status) && (
                          <button
                            type="button"
                            className="btn light"
                            style={{ fontSize: 11, padding: '4px 9px', color: '#9a3412', borderColor: '#fed7aa', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            onClick={() => {
                              setDisputeReason('QUALITY_MISMATCH');
                              setDisputeDesc('');
                              setDisputeRefundInr('');
                              setDisputeOrder(o);
                            }}
                          >
                            <ShieldAlert size={12} /> Raise Dispute
                          </button>
                        )}
                    </div>
                  </div>
                </div>

                {/* Traveller Pickup Pass (OTP + QR) */}
                {handoverPass && (
                  <div
                    data-testid={`pickup-pass-${o.id}`}
                    style={{
                      marginTop: 12,
                      padding: 14,
                      borderRadius: 8,
                      border: '1px solid #cde0d3',
                      background: '#f4faf6',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 16,
                      flexWrap: 'wrap',
                    }}
                  >
                    <QrCodeSvg value={handoverPass.qrToken} size={104} />
                    <div>
                      <span className="eyebrow" style={{ fontSize: 11 }}>Handover Security Pass</span>
                      <div style={{ fontSize: 15, marginTop: 4 }}>
                        6-Digit Pickup OTP:{' '}
                        <strong
                          data-testid="handover-otp-code"
                          style={{ fontSize: 20, letterSpacing: '0.16em', color: '#14472a' }}
                        >
                          {handoverPass.otp || 'VERIFIED'}
                        </strong>
                      </div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                        QR Token: <code>{handoverPass.qrToken}</code>
                      </div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                        {handoverPass.verifiedAt
                          ? `Verified at ${new Date(handoverPass.verifiedAt).toLocaleString()} via ${handoverPass.verificationMethod}`
                          : `OTP Expires: ${new Date(handoverPass.otpExpiresAt).toLocaleString()}`}
                      </div>
                    </div>
                  </div>
                )}

                {/* Farmer OTP/QR Verification Box */}
                {verifyOpenOrderId === o.id && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 8,
                      border: '1px solid #d5e5da',
                      background: '#f8fbf9',
                      display: 'flex',
                      gap: 8,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <input
                      aria-label={`Handover OTP or QR for order ${o.id}`}
                      type="text"
                      placeholder="Enter Traveller 6-digit OTP or QR token"
                      value={verifyCode}
                      onChange={e => setVerifyCode(e.target.value)}
                      style={{ flex: '1 1 240px', maxWidth: 320 }}
                    />
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '7px 14px', fontSize: 12 }}
                      disabled={actionBusyId === o.id}
                      onClick={() => handleConfirmHandover(o.id)}
                    >
                      {actionBusyId === o.id ? 'Verifying...' : 'Verify Handover'}
                    </button>
                  </div>
                )}

                {/* B2B Partner Logistics & Live GPS Tracker */}
                <ShipmentTrackerPanel order={o} role={role} onOrderMutated={onOrderMutated} />

                {/* Payment and Escrow sub-widget */}
                <PaymentWidget order={o} role={role} onEscrowReleased={onEscrowReleased} />

                {/* Traceability events */}
                {o.events && o.events.length > 0 && (
                  <div style={{ marginTop: 12, padding: '12px', background: '#f8faf8', borderRadius: 6 }}>
                    <b style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#68786e' }}>
                      Audit Timeline Events
                    </b>
                    {o.events.map((ev, i) => (
                      <div key={ev.id} style={{ display: 'flex', gap: 8, marginTop: 6, fontSize: 12 }}>
                        <span className="badge">{i + 1}</span>
                        <span>
                          <b>{ev.status}</b>: {ev.description}
                          <span className="muted" style={{ marginLeft: 6 }}>
                            ({new Date(ev.createdAt).toLocaleTimeString()})
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Real-time Order Chat & Masked Call Drawer */}
      {chatOrder && (
        <OrderChatPanel
          order={chatOrder}
          currentUserId={currentUserId}
          onClose={() => setChatOrder(null)}
        />
      )}

      {/* Rate Order Modal */}
      {reviewOrder && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Rate Completed Order">
          <div className="modal-box" style={{ maxWidth: 440, width: '92%' }}>
            <h3 style={{ marginTop: 0 }}>Rate Completed Order</h3>
            <p className="muted" style={{ fontSize: 13 }}>
              {reviewOrder.produce?.crop || 'Order'} · #{reviewOrder.id.slice(0, 8)}
            </p>
            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
              {[1, 2, 3, 4, 5].map(star => (
                <button
                  key={star}
                  type="button"
                  className={reviewRating === star ? 'btn' : 'btn light'}
                  style={{ padding: '6px 10px' }}
                  onClick={() => setReviewRating(star)}
                >
                  {star} ★
                </button>
              ))}
            </div>
            <textarea
              aria-label="Review comment"
              rows={3}
              placeholder="Share produce quality, weight accuracy, or handover punctuality..."
              value={reviewComment}
              onChange={e => setReviewComment(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn light" onClick={() => setReviewOrder(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                disabled={actionBusyId === reviewOrder.id}
                onClick={handleSubmitReview}
              >
                {actionBusyId === reviewOrder.id ? 'Submitting...' : 'Submit Rating'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Raise Dispute Modal */}
      {disputeOrder && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Raise Order Dispute">
          <div className="modal-box" style={{ maxWidth: 480, width: '92%' }}>
            <h3 style={{ marginTop: 0 }}>Raise Order Dispute</h3>
            <p className="muted" style={{ fontSize: 13 }}>
              Opening a dispute holds any scheduled farmer payout automatically until Admin Operations reviews both sides.
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              <select
                aria-label="Dispute reason"
                value={disputeReason}
                onChange={e => setDisputeReason(e.target.value as DisputeReasonType)}
              >
                <option value="QUALITY_MISMATCH">Quality Mismatch</option>
                <option value="QUANTITY_SHORTAGE">Quantity Shortage</option>
                <option value="DAMAGED_PRODUCE">Damaged Produce</option>
                <option value="LATE_PICKUP">Late Pickup / Delay</option>
                <option value="NO_SHOW_DISPUTE">No-Show Dispute</option>
                <option value="PAYMENT_ISSUE">Payment Issue</option>
                <option value="HARASSMENT">Harassment / Misconduct</option>
                <option value="OTHER">Other</option>
              </select>
              <input
                type="number"
                min={1}
                step="0.01"
                aria-label="Requested refund INR"
                placeholder="Requested refund amount in ₹ (optional)"
                value={disputeRefundInr}
                onChange={e => setDisputeRefundInr(e.target.value)}
              />
              <textarea
                aria-label="Dispute description"
                rows={3}
                placeholder="Describe the issue clearly (at least 10 characters)..."
                value={disputeDesc}
                onChange={e => setDisputeDesc(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn light" onClick={() => setDisputeOrder(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                disabled={actionBusyId === disputeOrder.id || disputeDesc.trim().length < 10}
                onClick={handleOpenDispute}
              >
                {actionBusyId === disputeOrder.id ? 'Submitting...' : 'Submit Dispute'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
