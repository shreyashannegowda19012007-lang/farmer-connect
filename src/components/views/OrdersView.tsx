import { Role, Order } from '../../types';
import { PaymentWidget } from '../PaymentWidget';

export function OrdersView({
  orders,
  role,
  loading,
  onAdvanceStatus,
  onCancelOrder,
  onEscrowReleased,
}: {
  orders: Order[];
  role: Role;
  loading: boolean;
  onAdvanceStatus: (orderId: string, currentStatus: string) => void;
  onCancelOrder: (orderId: string) => void;
  onEscrowReleased?: () => void;
}) {
  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3>Orders & Supply Traceability</h3>
            <p className="muted">Manual order status progression, payment simulation, and simulated escrow tracking.</p>
          </div>
          <span className="muted">{orders.length} total orders</span>
        </div>

        {orders.length === 0 ? (
          <p className="muted" style={{ padding: '30px 0', textAlign: 'center' }}>
            No orders found.
          </p>
        ) : (
          orders.map(o => {
            const canSupplierAdvance =
              (role === 'FARMER' || role === 'FPO') &&
              ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKUP'].includes(o.status);
            const canAdminAdvance =
              role === 'ADMIN' && o.status !== 'DELIVERED' && o.status !== 'CANCELLED';
            const canBuyerConfirmReceipt = role === 'BUYER' && o.status === 'IN_TRANSIT';
            const canCancel =
              (role === 'BUYER' && ['PENDING', 'CONFIRMED'].includes(o.status)) ||
              ((role === 'FARMER' || role === 'FPO') && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKUP'].includes(o.status)) ||
              (role === 'ADMIN' && o.status !== 'DELIVERED' && o.status !== 'CANCELLED');

            return (
              <div key={o.id} style={{ borderBottom: '1px solid #eee', paddingBottom: 22, marginBottom: 22 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <span className="eyebrow">Order #{o.id.substring(0, 8)}</span>
                    <h4 style={{ margin: '4px 0', fontSize: 18 }}>
                      {o.produce?.crop || 'Produce'} · {o.agreedQuantity} kg @ ₹{o.agreedPrice}/kg
                    </h4>
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                      Buyer: <b>{o.buyer?.name || 'Buyer'}</b> | Supplier: <b>{o.supplier?.name || 'Supplier'}</b>
                    </p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className={`badge ${o.status === 'DELIVERED' ? 'green' : o.status === 'CANCELLED' ? 'red' : 'orange'}`}>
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
                  </div>
                </div>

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
    </section>
  );
}
