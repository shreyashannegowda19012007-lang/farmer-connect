import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Pause, Play, Plus, RefreshCw, XCircle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { B2bStandingOrderItem, Produce, PublicCorridorItem, Role } from '../../types';

export function B2bContractsView({
  role,
  availableProduce,
  onOrderExecuted,
}: {
  role: Role;
  availableProduce: Produce[];
  onOrderExecuted?: () => Promise<void> | void;
}) {
  const [contracts, setContracts] = useState<B2bStandingOrderItem[]>([]);
  const [corridors, setCorridors] = useState<PublicCorridorItem[]>([]);
  const [selectedProduceId, setSelectedProduceId] = useState('');
  const [quantityPerCycle, setQuantityPerCycle] = useState('100');
  const [maxPriceInr, setMaxPriceInr] = useState('45');
  const [cadence, setCadence] = useState<'WEEKLY' | 'BIWEEKLY' | 'MONTHLY'>('WEEKLY');
  const [deliveryLocation, setDeliveryLocation] = useState('Bengaluru Yeshwantpur APMC');
  const [corridorCode, setCorridorCode] = useState('BLR_TMK_NH48');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [cRes, corRes] = await Promise.all([
        apiFetch('/b2b/standing-orders/mine'),
        apiFetch('/corridors'),
      ]);
      setContracts(cRes.data?.standingOrders || []);
      setCorridors(corRes.data?.corridors || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load B2B standing orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedProduceId && availableProduce.length > 0) {
      const preferred = availableProduce.find(p => Array.isArray((p as any).bulkDiscountTiers) && (p as any).bulkDiscountTiers.length > 0) || availableProduce[0];
      setSelectedProduceId(preferred.id);
      setMaxPriceInr(String(Math.ceil(preferred.expectedPrice * 1.15)));
    }
  }, [availableProduce, selectedProduceId]);

  const selectedProduce = availableProduce.find(p => p.id === selectedProduceId) || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduce) {
      setError('Select an available produce listing first.');
      return;
    }
    setCreating(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/b2b/standing-orders', {
        method: 'POST',
        data: {
          supplierId: selectedProduce.supplierId || selectedProduce.supplier?.id,
          produceId: selectedProduce.id,
          crop: selectedProduce.crop,
          qualityGrade: selectedProduce.qualityGrade,
          quantityPerCycle: Number(quantityPerCycle),
          maxPricePaisePerKg: Math.round(Number(maxPriceInr) * 100),
          cadence,
          deliveryLocation,
          corridorCode,
        },
      });
      setSuccess(`Standing order created for ${quantityPerCycle} kg/cycle of ${selectedProduce.crop}.`);
      await loadData();
    } catch (e: any) {
      setError(e.message || 'Failed to create standing order');
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: 'ACTIVE' | 'PAUSED' | 'CANCELLED') => {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      await apiFetch(`/b2b/standing-orders/${id}`, {
        method: 'PATCH',
        data: { status: nextStatus },
      });
      setSuccess(`Standing order updated to ${nextStatus}.`);
      await loadData();
    } catch (e: any) {
      setError(e.message || 'Failed to update standing order');
    } finally {
      setBusyId(null);
    }
  };

  const handleExecuteCycle = async (id: string) => {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/b2b/standing-orders/${id}/execute`, { method: 'POST' });
      const createdOrder = res.data?.order;
      setSuccess(
        `Cycle #${res.data?.standingOrder?.totalCyclesExecuted} executed -> Order ${createdOrder?.id?.slice(0, 8)} @ ₹${createdOrder?.agreedPrice}/kg.`
      );
      await Promise.all([loadData(), onOrderExecuted?.()]);
    } catch (e: any) {
      setError(e.message || 'Failed to execute standing order cycle');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunDue = async () => {
    setBusyId('RUN_DUE');
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/b2b/standing-orders/run-due', { method: 'POST' });
      setSuccess(`Scheduler sweep: ${res.data?.executedCount || 0} executed, ${res.data?.skippedCount || 0} skipped.`);
      await Promise.all([loadData(), onOrderExecuted?.()]);
    } catch (e: any) {
      setError(e.message || 'Failed to run due standing orders');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarClock size={20} /> B2B Volume Tiers & Recurring Standing Orders
          </h2>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
            Lock recurring wholesale procurement directly on the shared verified farmer inventory pool with automatic bulk-tier discounts.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {role === 'ADMIN' && (
            <button
              id="admin-run-due-standing-btn"
              type="button"
              className="btn"
              disabled={busyId !== null}
              onClick={handleRunDue}
            >
              <Play size={14} /> Run Due Standing Orders
            </button>
          )}
          <button type="button" className="btn light" onClick={() => void loadData()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert-box error" role="alert">{error}</div>}
      {success && <div className="alert-box success" role="status">{success}</div>}

      {role === 'BUYER' && (
        <div className="card">
          <h3>Create Recurring B2B Standing Order</h3>
          <form onSubmit={handleCreate}>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="standing-produce-select">Target Verified Supply</label>
                <select
                  id="standing-produce-select"
                  value={selectedProduceId}
                  onChange={e => setSelectedProduceId(e.target.value)}
                >
                  {availableProduce.map(p => {
                    const tiers = (p as any).bulkDiscountTiers as Array<{ minQty: number; discountBps: number }> | undefined;
                    const tierText =
                      Array.isArray(tiers) && tiers.length > 0
                        ? ` · Tiers: ${tiers.map(t => `${t.minQty}kg=-${t.discountBps / 100}%`).join(', ')}`
                        : '';
                    return (
                      <option key={p.id} value={p.id}>
                        {p.crop} ({p.qualityGrade}) · {p.quantity}kg @ ₹{p.expectedPrice}/kg · {p.location}{tierText}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="field">
                <label htmlFor="standing-qty-input">Quantity Per Cycle (kg)</label>
                <input
                  id="standing-qty-input"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={quantityPerCycle}
                  onChange={e => setQuantityPerCycle(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="standing-max-price-input">Max Price Cap (₹/kg)</label>
                <input
                  id="standing-max-price-input"
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={maxPriceInr}
                  onChange={e => setMaxPriceInr(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="standing-cadence-select">Cadence</label>
                <select
                  id="standing-cadence-select"
                  value={cadence}
                  onChange={e => setCadence(e.target.value as 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY')}
                >
                  <option value="WEEKLY">WEEKLY (Every 7 days)</option>
                  <option value="BIWEEKLY">BIWEEKLY (Every 14 days)</option>
                  <option value="MONTHLY">MONTHLY (Every 30 days)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="standing-corridor-select">Corridor</label>
                <select
                  id="standing-corridor-select"
                  value={corridorCode}
                  onChange={e => setCorridorCode(e.target.value)}
                >
                  {corridors.map(c => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.cityOrigin} → {c.cityDestination})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="standing-location-input">Delivery APMC / Warehouse</label>
                <input
                  id="standing-location-input"
                  type="text"
                  required
                  value={deliveryLocation}
                  onChange={e => setDeliveryLocation(e.target.value)}
                />
              </div>
            </div>
            <button
              id="create-standing-order-btn"
              type="submit"
              className="btn"
              style={{ marginTop: 12 }}
              disabled={creating || availableProduce.length === 0}
            >
              <Plus size={14} /> {creating ? 'Creating...' : 'Create Standing Order'}
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <h3>Active & Scheduled Contracts ({contracts.length})</h3>
        {loading ? (
          <p className="muted">Loading standing orders...</p>
        ) : contracts.length === 0 ? (
          <p className="muted">No standing orders found.</p>
        ) : (
          <table className="table" data-testid="standing-orders-table">
            <thead>
              <tr>
                <th>Crop & Grade</th>
                <th>Supplier / Buyer</th>
                <th>Qty / Cycle</th>
                <th>Max Cap</th>
                <th>Cadence & Cycles</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {contracts.map(c => (
                <tr key={c.id} data-testid={`standing-row-${c.id}`}>
                  <td>
                    <b>{c.crop}</b> <span className="muted">({c.qualityGrade})</span>
                    {c.corridorCode && <div className="muted" style={{ fontSize: 11 }}>{c.corridorCode}</div>}
                  </td>
                  <td style={{ fontSize: 12 }}>
                    <div>Supplier: <b>{c.supplier?.name || c.supplierId.slice(0, 8)}</b></div>
                    <div className="muted">Drop: {c.deliveryLocation}</div>
                  </td>
                  <td><b>{c.quantityPerCycle} kg</b></td>
                  <td>₹{(c.maxPricePaisePerKg / 100).toFixed(2)}/kg</td>
                  <td style={{ fontSize: 12 }}>
                    <div>{c.cadence}</div>
                    <div className="muted">Cycles: {c.totalCyclesExecuted}</div>
                  </td>
                  <td>
                    <span className={`badge ${c.status === 'ACTIVE' ? 'green' : c.status === 'PAUSED' ? 'amber' : 'red'}`}>
                      {c.status}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {(role === 'BUYER' || role === 'ADMIN') && c.status === 'ACTIVE' && (
                        <>
                          <button
                            type="button"
                            className="btn"
                            style={{ fontSize: 11, padding: '4px 8px' }}
                            disabled={busyId === c.id}
                            onClick={() => handleExecuteCycle(c.id)}
                          >
                            <CheckCircle2 size={12} /> Execute Cycle Now
                          </button>
                          <button
                            type="button"
                            className="btn light"
                            style={{ fontSize: 11, padding: '4px 8px' }}
                            disabled={busyId === c.id}
                            onClick={() => handleStatusChange(c.id, 'PAUSED')}
                          >
                            <Pause size={12} /> Pause
                          </button>
                        </>
                      )}
                      {(role === 'BUYER' || role === 'ADMIN') && c.status === 'PAUSED' && (
                        <button
                          type="button"
                          className="btn light"
                          style={{ fontSize: 11, padding: '4px 8px' }}
                          disabled={busyId === c.id}
                          onClick={() => handleStatusChange(c.id, 'ACTIVE')}
                        >
                          <Play size={12} /> Resume
                        </button>
                      )}
                      {(role === 'BUYER' || role === 'ADMIN') && c.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          className="btn light"
                          style={{ fontSize: 11, padding: '4px 8px', color: '#ba3d2d' }}
                          disabled={busyId === c.id}
                          onClick={() => handleStatusChange(c.id, 'CANCELLED')}
                        >
                          <XCircle size={12} /> Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
