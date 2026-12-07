import { useState, useEffect, useCallback } from 'react';
import { Download, FileText } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../lib/api';
import { FarmerPayoutItem, GstInvoiceItem, Role } from '../../types';

export function InvoicesAndPayoutsView({ role }: { role: Role }) {
  const [invoices, setInvoices] = useState<GstInvoiceItem[]>([]);
  const [payouts, setPayouts] = useState<FarmerPayoutItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const isSupplier = role === 'FARMER' || role === 'FPO' || role === 'ADMIN';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, payRes] = await Promise.all([
        apiFetch('/invoices/mine'),
        isSupplier ? apiFetch('/payouts/mine') : Promise.resolve({ data: { payouts: [] } }),
      ]);
      setInvoices(invRes.data?.invoices || []);
      setPayouts(payRes.data?.payouts || []);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load invoices & payouts');
    } finally {
      setLoading(false);
    }
  }, [isSupplier]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDownloadInvoice = async (inv: GstInvoiceItem) => {
    setErrorMsg('');
    try {
      await downloadAuthenticatedFile(`/invoices/${inv.id}/download`, `${inv.invoiceNumber}.html`);
      setSuccessMsg(`Downloaded GST document ${inv.invoiceNumber}.html`);
    } catch (e: any) {
      setErrorMsg(e.message || 'Invoice download failed');
    }
  };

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

      {isSupplier && (
        <div className="card" style={{ marginBottom: 18 }}>
          <h3>My Payouts & Fee Deductions ({payouts.length})</h3>
          {loading ? (
            <p className="muted">Loading payouts...</p>
          ) : payouts.length === 0 ? (
            <p className="muted">No payouts scheduled yet. Payouts are generated automatically after order escrow release.</p>
          ) : (
            <div className="tablewrap" style={{ marginTop: 12 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Order / Crop</th>
                    <th>Gross</th>
                    <th>Platform Commission</th>
                    <th>GST (18% on Fee)</th>
                    <th>Net Payout</th>
                    <th>Status</th>
                    <th>Transfer Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.map(p => (
                    <tr key={p.id}>
                      <td>
                        <b>{p.order?.produce?.crop || 'Produce'}</b>
                        <div className="muted" style={{ fontSize: 11 }}>#{p.orderId.slice(0, 8)}</div>
                      </td>
                      <td>₹{(p.grossAmountPaise / 100).toFixed(2)}</td>
                      <td>₹{(p.platformFeePaise / 100).toFixed(2)}</td>
                      <td>₹{(p.gstOnFeePaise / 100).toFixed(2)}</td>
                      <td><b>₹{(p.netPayoutPaise / 100).toFixed(2)}</b></td>
                      <td>
                        <span className={`badge ${p.status === 'TRANSFERRED' ? 'green' : p.status === 'FAILED' ? 'red' : 'orange'}`}>
                          {p.status}
                        </span>
                      </td>
                      <td><code style={{ fontSize: 11 }}>{p.providerTransferId || '—'}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h3><FileText size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />GST Invoices, Receipts & Credit Notes ({invoices.length})</h3>
        {loading ? (
          <p className="muted">Loading GST documents...</p>
        ) : invoices.length === 0 ? (
          <p className="muted">No GST invoices or receipts generated yet.</p>
        ) : (
          <div className="tablewrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Type</th>
                  <th>Crop / Order</th>
                  <th>SAC / HSN</th>
                  <th>Taxable</th>
                  <th>GST</th>
                  <th>Total</th>
                  <th>Download</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map(inv => (
                  <tr key={inv.id}>
                    <td><b>{inv.invoiceNumber}</b></td>
                    <td><span className="badge blue">{inv.invoiceType}</span></td>
                    <td>{inv.order?.produce?.crop || 'Order'} (#{inv.orderId.slice(0, 8)})</td>
                    <td><code>{inv.hsnSacCode}</code></td>
                    <td>₹{(inv.taxableAmountPaise / 100).toFixed(2)}</td>
                    <td className="muted">₹{(inv.totalTaxPaise / 100).toFixed(2)}</td>
                    <td><b>₹{(inv.grandTotalPaise / 100).toFixed(2)}</b></td>
                    <td>
                      <button
                        type="button"
                        className="btn light"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => handleDownloadInvoice(inv)}
                      >
                        <Download size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        Download HTML
                      </button>
                    </td>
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
