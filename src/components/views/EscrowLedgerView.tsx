import { EscrowEntry } from '../../types';

export function EscrowLedgerView({
  escrowEntries,
}: {
  escrowEntries: EscrowEntry[];
}) {
  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>Simulated Escrow Ledger Audit Trail</h3>
              <span className="demo">SIMULATION ONLY · NO REAL FUNDS</span>
            </div>
            <p className="muted" style={{ marginTop: 6 }}>
              Append-only double-entry style simulated internal accounting ledger. No real banking rails or fiat funds are held or transferred.
            </p>
          </div>
          <span className="badge green">{escrowEntries.length} Ledger Records</span>
        </div>

        {escrowEntries.length === 0 ? (
          <p className="muted" style={{ padding: '24px 0', textAlign: 'center' }}>No ledger entries found.</p>
        ) : (
          <div className="tablewrap" style={{ marginTop: 16 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Entry Type</th>
                  <th>Direction</th>
                  <th>Amount</th>
                  <th>Order</th>
                  <th>Buyer</th>
                  <th>Supplier</th>
                  <th>Idempotency Key</th>
                  <th>Recorded At</th>
                </tr>
              </thead>
              <tbody>
                {escrowEntries.map(e => (
                  <tr key={e.id}>
                    <td>
                      <span className={`badge ${e.entryType === 'ESCROW_RELEASED' ? 'green' : e.entryType === 'ESCROW_CANCELLED' ? 'red' : 'blue'}`}>
                        {e.entryType}
                      </span>
                    </td>
                    <td><b>{e.direction}</b></td>
                    <td>₹{(e.amount / 100).toFixed(2)}</td>
                    <td>#{e.orderId.substring(0, 8)} ({e.order?.produce?.crop || 'Crop'})</td>
                    <td>{e.buyer?.name}</td>
                    <td>{e.supplier?.name}</td>
                    <td><code style={{ fontSize: 11 }}>{e.idempotencyKey.substring(0, 16)}...</code></td>
                    <td className="muted">{new Date(e.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
