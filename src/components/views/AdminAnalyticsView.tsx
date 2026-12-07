import { useCallback, useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Database, Download, Play, RefreshCw, Sparkles, XCircle } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { API_BASE_URL, apiFetch, getToken } from '../../lib/api';
import { AdminAnalyticsOverview, AiModelEvaluationItem, AnalyticsFunnelStep } from '../../types';

interface CropPerfRow {
  crop: string;
  ordersCount: number;
  completedCount: number;
  noShowCount: number;
  totalVolumeKg: number;
  gmvPaise: number;
  avgPricePaisePerKg: number;
  completionRatePct: number;
  noShowRatePct: number;
  activeSupplyKg: number;
}

export function AdminAnalyticsView() {
  const [overview, setOverview] = useState<AdminAnalyticsOverview | null>(null);
  const [supplyFunnel, setSupplyFunnel] = useState<AnalyticsFunnelStep[]>([]);
  const [demandFunnel, setDemandFunnel] = useState<AnalyticsFunnelStep[]>([]);
  const [crops, setCrops] = useState<CropPerfRow[]>([]);
  const [evaluations, setEvaluations] = useState<AiModelEvaluationItem[]>([]);
  const [days, setDays] = useState(30);
  const [whTable, setWhTable] = useState<'events' | 'orders' | 'payments' | 'price_points'>('events');
  const [whFormat, setWhFormat] = useState<'ndjson' | 'csv'>('ndjson');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAll = useCallback(async (selectedDays: number) => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, fnRes, crRes, evRes] = await Promise.all([
        apiFetch(`/admin/analytics/overview?days=${selectedDays}`),
        apiFetch(`/admin/analytics/funnels?days=${selectedDays}`),
        apiFetch(`/admin/analytics/crops?days=${selectedDays}`),
        apiFetch('/admin/ai/evaluations'),
      ]);
      setOverview(ovRes.data || null);
      setSupplyFunnel(fnRes.data?.supplyFunnel || []);
      setDemandFunnel(fnRes.data?.demandFunnel || []);
      setCrops(crRes.data?.crops || []);
      setEvaluations(evRes.data?.latest || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load AI & Data Analytics dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(days);
  }, [days, loadAll]);

  const handleRunEvaluation = async () => {
    setBusy('evaluate');
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/ai/evaluate', { method: 'POST' });
      const evs = res.data?.evaluations || [];
      setEvaluations(evs);
      setSuccess(
        res.data?.allPassed
          ? `AI Evaluation complete: all ${evs.length}/5 models passed measured accuracy & fallback targets.`
          : 'AI Evaluation completed with threshold alerts — inspect table below.'
      );
      await loadAll(days);
    } catch (e: any) {
      setError(e.message || 'Failed to run AI evaluation suite');
    } finally {
      setBusy(null);
    }
  };

  const handleDispatchRecs = async () => {
    setBusy('dispatch');
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/ai/recommendations/dispatch', { method: 'POST' });
      setSuccess(`Personalized recommendation digests queued for ${res.data?.dispatched ?? 0} active users.`);
    } catch (e: any) {
      setError(e.message || 'Failed to dispatch recommendations');
    } finally {
      setBusy(null);
    }
  };

  const handleWarehouseExport = async () => {
    setBusy('warehouse');
    setError('');
    try {
      const token = getToken();
      const resp = await fetch(
        `${API_BASE_URL}/admin/analytics/warehouse-export?table=${whTable}&format=${whFormat}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include',
        }
      );
      if (!resp.ok) throw new Error('Warehouse export failed');
      const text = await resp.text();
      const mime = whFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'application/x-ndjson;charset=utf-8;';
      const blob = new Blob([text], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `farmer-connect-${whTable}.${whFormat}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setSuccess(`Warehouse ${whFormat.toUpperCase()} export (${whTable}) downloaded cleanly (PII-scrubbed).`);
    } catch (e: any) {
      setError(e.message || 'Failed to export warehouse dataset');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <BarChart3 size={20} /> Event Analytics, AI Accuracy & Warehouse
          </h2>
          <div className="muted" style={{ fontSize: 13 }}>
            Real PostgreSQL funnel telemetry, crop liquidity metrics, evaluated AI/ML gates & BigQuery/Redshift exports.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="Analytics window days" value={days} onChange={e => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 Days</option>
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
          </select>
          <button
            id="admin-ai-evaluate-btn"
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={() => void handleRunEvaluation()}
          >
            <Play size={15} /> {busy === 'evaluate' ? 'Evaluating...' : 'Run AI Evaluation'}
          </button>
          <button
            id="admin-ai-dispatch-reco-btn"
            type="button"
            className="btn light"
            disabled={busy !== null}
            onClick={() => void handleDispatchRecs()}
          >
            <Sparkles size={15} /> Dispatch Recommendations
          </button>
          <button type="button" className="btn light" disabled={busy !== null} onClick={() => void loadAll(days)}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert-box error" role="alert">{error}</div>}
      {success && <div className="alert-box success" role="status">{success}</div>}

      {loading && !overview ? (
        <p className="muted">Querying analytics tables & model evaluations...</p>
      ) : (
        <>
          {/* Overview KPIs */}
          {overview && (
            <div className="cards">
              <div className="card">
                <div className="muted" style={{ fontSize: 12 }}>Active Users (DAU / WAU / MAU)</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>
                  {overview.activeUsers.dau} / {overview.activeUsers.wau} / {overview.activeUsers.mau}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>{overview.totalEvents} tracked events</div>
              </div>
              <div className="card">
                <div className="muted" style={{ fontSize: 12 }}>Window GMV (Gross / Net)</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>
                  ₹{(overview.grossGmvPaise / 100).toLocaleString('en-IN')}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>Net: ₹{(overview.netGmvPaise / 100).toLocaleString('en-IN')}</div>
              </div>
              <div className="card">
                <div className="muted" style={{ fontSize: 12 }}>Repeat Buyer / Traveller Rate</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>{overview.cohortRetention.repeatBuyerRatePct}%</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {overview.cohortRetention.repeatBuyers} of {overview.cohortRetention.uniqueBuyers} unique buyers
                </div>
              </div>
              <div className="card">
                <div className="muted" style={{ fontSize: 12 }}>Verified Farmer Retention</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>{overview.cohortRetention.verifiedFarmerRetentionPct}%</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {overview.cohortRetention.activeVerifiedFarmers} / {overview.cohortRetention.verifiedFarmers} verified farmers
                </div>
              </div>
            </div>
          )}

          {/* Supply & Demand Conversion Funnels */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            <div className="panel" data-testid="supply-funnel-panel">
              <h3 style={{ marginTop: 0 }}>Supply Funnel (Farmer / FPO)</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={supplyFunnel}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e8ece8" />
                  <XAxis dataKey="label" fontSize={10} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#176b42" name="Events" />
                </BarChart>
              </ResponsiveContainer>
              <div style={{ marginTop: 8, fontSize: 12 }}>
                {supplyFunnel.map(step => (
                  <div key={step.step} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <span>{step.label}</span>
                    <span><b>{step.count}</b> ({step.stepConversionPct}% step)</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel" data-testid="demand-funnel-panel">
              <h3 style={{ marginTop: 0 }}>Traveller Demand Funnel (NH275)</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={demandFunnel}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e8ece8" />
                  <XAxis dataKey="label" fontSize={10} />
                  <YAxis fontSize={11} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0e7490" name="Events" />
                </BarChart>
              </ResponsiveContainer>
              <div style={{ marginTop: 8, fontSize: 12 }}>
                {demandFunnel.map(step => (
                  <div key={step.step} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <span>{step.label}</span>
                    <span><b>{step.count}</b> ({step.stepConversionPct}% step)</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* AI Model Accuracy & Fallback Evaluation Board */}
          <div className="panel" data-testid="ai-evaluations-panel">
            <h3 style={{ marginTop: 0 }}>AI Model Accuracy & Fallback Gates (All 5 Features)</h3>
            {evaluations.length === 0 ? (
              <p className="muted">No AI evaluations recorded yet. Click "Run AI Evaluation" above to benchmark models.</p>
            ) : (
              <div className="tablewrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th>Model Version</th>
                      <th>Execution Mode</th>
                      <th>Metric</th>
                      <th>Measured vs Target</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evaluations.map(ev => (
                      <tr key={ev.id || ev.featureName}>
                        <td><b>{ev.featureName}</b></td>
                        <td><code>{ev.modelVersion}</code></td>
                        <td>
                          <span className={`badge ${ev.mode === 'LIVE_AI' || ev.mode === 'STATISTICAL_MODEL' ? 'green' : 'amber'}`}>
                            {ev.mode}
                          </span>
                        </td>
                        <td><code>{ev.primaryMetricName}</code></td>
                        <td><b>{ev.primaryMetricValue}</b> (target: {ev.primaryMetricName.includes('pct') ? '<=' : '>='} {ev.targetThreshold})</td>
                        <td>
                          <span className={`badge ${ev.passedTarget ? 'green' : 'red'}`}>
                            {ev.passedTarget ? <><CheckCircle2 size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />PASS</> : <><XCircle size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />FAIL</>}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Crop Performance & Warehouse Export */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            <div className="panel">
              <h3 style={{ marginTop: 0 }}>Crop Performance & Supply Liquidity</h3>
              <div className="tablewrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Crop</th>
                      <th>Orders</th>
                      <th>Volume (kg)</th>
                      <th>GMV</th>
                      <th>Active Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {crops.slice(0, 10).map(c => (
                      <tr key={c.crop}>
                        <td><b>{c.crop}</b></td>
                        <td>{c.ordersCount} ({c.completionRatePct}% done)</td>
                        <td>{c.totalVolumeKg} kg</td>
                        <td>₹{(c.gmvPaise / 100).toLocaleString('en-IN')}</td>
                        <td>{c.activeSupplyKg} kg</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel" data-testid="warehouse-export-panel">
              <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Database size={17} /> BigQuery / Redshift Warehouse Export
              </h3>
              <p className="muted" style={{ fontSize: 13 }}>
                Exports PII-scrubbed event streams, orders, financial ledgers, and market price series in schema-ready NDJSON or CSV.
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1, minWidth: 140 }}>
                  <label htmlFor="wh-table-select">Dataset Table</label>
                  <select id="wh-table-select" value={whTable} onChange={e => setWhTable(e.target.value as any)}>
                    <option value="events">events (AnalyticsEvent)</option>
                    <option value="orders">orders (Anonymized)</option>
                    <option value="payments">payments (Paise Ledger)</option>
                    <option value="price_points">price_points (Time-Series)</option>
                  </select>
                </div>
                <div className="field" style={{ flex: 1, minWidth: 120 }}>
                  <label htmlFor="wh-format-select">Format</label>
                  <select id="wh-format-select" value={whFormat} onChange={e => setWhFormat(e.target.value as any)}>
                    <option value="ndjson">NDJSON (BigQuery)</option>
                    <option value="csv">CSV (Redshift/BI)</option>
                  </select>
                </div>
                <button
                  id="wh-export-btn"
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => void handleWarehouseExport()}
                >
                  <Download size={15} /> {busy === 'warehouse' ? 'Exporting...' : 'Export Dataset'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
