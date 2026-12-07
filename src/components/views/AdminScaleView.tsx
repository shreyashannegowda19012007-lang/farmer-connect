import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, Database, DollarSign, Globe, Map as MapIcon, Plus, RefreshCw, Server } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { MapsTelemetryData, PublicCorridorItem, ScaleReadinessData } from '../../types';

export function AdminScaleView() {
  const [corridors, setCorridors] = useState<PublicCorridorItem[]>([]);
  const [mapsTelemetry, setMapsTelemetry] = useState<MapsTelemetryData | null>(null);
  const [readiness, setReadiness] = useState<ScaleReadinessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Maps provider switch form
  const [selectedProvider, setSelectedProvider] = useState('OSRM');
  const [providerScope, setProviderScope] = useState('GLOBAL');

  // New corridor form
  const [corCode, setCorCode] = useState('');
  const [corName, setCorName] = useState('');
  const [corOrigin, setCorOrigin] = useState('');
  const [corDest, setCorDest] = useState('');
  const [corState, setCorState] = useState('Karnataka');
  const [corHighway, setCorHighway] = useState('');
  const [corLat, setCorLat] = useState('15.3647');
  const [corLng, setCorLng] = useState('75.1240');
  const [corRadius, setCorRadius] = useState('35');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [cRes, mRes, rRes] = await Promise.all([
        apiFetch('/corridors'),
        apiFetch('/admin/scale/maps-telemetry'),
        apiFetch('/admin/scale/readiness'),
      ]);
      setCorridors(cRes.data?.corridors || []);
      setMapsTelemetry(mRes.data || null);
      setReadiness(rRes.data || null);
    } catch (e: any) {
      setError(e.message || 'Failed to load Scale & FinOps dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSwitchMapsProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/admin/scale/maps-provider', {
        method: 'PATCH',
        data: {
          provider: selectedProvider,
          corridorCode: providerScope === 'GLOBAL' ? undefined : providerScope,
        },
      });
      setSuccess(`Maps routing switched to ${selectedProvider} (scope: ${providerScope}).`);
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to switch maps provider');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCorridor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await apiFetch('/admin/pilot/corridors', {
        method: 'POST',
        data: {
          code: corCode.trim().toUpperCase(),
          name: corName.trim(),
          cityOrigin: corOrigin.trim(),
          cityDestination: corDest.trim(),
          state: corState.trim(),
          highwayCode: corHighway.trim() || undefined,
          centerLat: Number(corLat),
          centerLng: Number(corLng),
          corridorRadiusKm: Number(corRadius),
          stage: 'OPEN_CORRIDOR',
        },
      });
      setSuccess(`Expansion corridor ${corCode.trim().toUpperCase()} launched.`);
      setCorCode('');
      setCorName('');
      setCorOrigin('');
      setCorDest('');
      setCorHighway('');
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to launch expansion corridor');
    } finally {
      setBusy(false);
    }
  };

  const handleFinopsCheck = async () => {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/scale/finops-check', { method: 'POST' });
      setReadiness(res.data || null);
      setSuccess('FinOps budget & system split-readiness audit recorded.');
    } catch (e: any) {
      setError(e.message || 'FinOps audit failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !readiness) {
    return <p className="muted">Loading Scale, Maps Telemetry & FinOps Advisor...</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={20} /> Multi-Corridor Scale, Maps Cost & FinOps Console
          </h2>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
            Manage multi-city highway corridors, cost-optimized maps routing, read-replica routing, Redis hit rates, and monolith split readiness.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button id="scale-finops-check-btn" type="button" className="btn" disabled={busy} onClick={handleFinopsCheck}>
            <DollarSign size={14} /> Run FinOps Budget Check
          </button>
          <button type="button" className="btn light" onClick={() => void loadAll()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert-box error" role="alert">{error}</div>}
      {success && <div className="alert-box success" role="status">{success}</div>}

      {/* Maps Cost Telemetry & Switcher */}
      {mapsTelemetry && (
        <div className="panel" data-testid="maps-telemetry-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <MapIcon size={17} /> Cost-Optimized Pluggable Maps Providers
            </h3>
            <span className="badge green">ACTIVE GLOBAL: {mapsTelemetry.activeGlobalProvider}</span>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>{mapsTelemetry.disclosure}</p>

          <div className="cards" style={{ marginTop: 12 }}>
            <div className="card">
              <div className="muted" style={{ fontSize: 12 }}>Total Route/Detour Calls</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{mapsTelemetry.summary.totalRequests}</div>
            </div>
            <div className="card">
              <div className="muted" style={{ fontSize: 12 }}>Redis Maps Cache Hit Rate</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{mapsTelemetry.summary.cacheHitRatePct}%</div>
              <span className="muted" style={{ fontSize: 11 }}>{mapsTelemetry.summary.cacheHits} hits / {mapsTelemetry.summary.cacheMisses} misses</span>
            </div>
            <div className="card">
              <div className="muted" style={{ fontSize: 12 }}>Estimated Maps Spend</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>₹{(mapsTelemetry.summary.totalEstimatedCostPaise / 100).toFixed(2)}</div>
              <span className="muted" style={{ fontSize: 11 }}>vs ₹{(mapsTelemetry.summary.googleCounterfactualPaise / 100).toFixed(2)} Google baseline</span>
            </div>
            <div className="card">
              <div className="muted" style={{ fontSize: 12 }}>Projected Savings</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: '#1b6b3a' }}>
                {mapsTelemetry.summary.projectedSavingsPct}% (₹{(mapsTelemetry.summary.projectedSavingsPaise / 100).toFixed(2)})
              </div>
            </div>
          </div>

          <form onSubmit={handleSwitchMapsProvider} style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="field" style={{ minWidth: 200 }}>
              <label htmlFor="scale-maps-provider-select">Select Maps Provider</label>
              <select
                id="scale-maps-provider-select"
                value={selectedProvider}
                onChange={e => setSelectedProvider(e.target.value)}
              >
                <option value="MOCK">MOCK (₹0.00/req Local Sim)</option>
                <option value="OSRM">OSRM (₹0.00/req Self-Hosted)</option>
                <option value="OLA_MAPS">OLA_MAPS (₹0.02/req)</option>
                <option value="MAPBOX">MAPBOX (₹0.04/req)</option>
                <option value="GOOGLE">GOOGLE (₹0.42/req)</option>
              </select>
            </div>
            <div className="field" style={{ minWidth: 180 }}>
              <label htmlFor="scale-maps-scope-select">Apply Scope</label>
              <select
                id="scale-maps-scope-select"
                value={providerScope}
                onChange={e => setProviderScope(e.target.value)}
              >
                <option value="GLOBAL">Global Default Flag</option>
                {corridors.map(c => (
                  <option key={c.code} value={c.code}>Corridor: {c.code}</option>
                ))}
              </select>
            </div>
            <button id="scale-switch-maps-btn" type="submit" className="btn" disabled={busy}>
              Switch Maps Provider
            </button>
          </form>
        </div>
      )}

      {/* Multi-Corridor Expansion Directory + Create Form */}
      <div className="grid2">
        <div className="card" data-testid="scale-corridors-panel">
          <h3><Globe size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />Active Corridors ({corridors.length})</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Cities</th>
                <th>Stage</th>
                <th>Maps</th>
                <th>Listings</th>
              </tr>
            </thead>
            <tbody>
              {corridors.map(c => (
                <tr key={c.code}>
                  <td><b>{c.code}</b></td>
                  <td>{c.cityOrigin} → {c.cityDestination}</td>
                  <td><span className={`badge ${c.stage === 'OPEN_CORRIDOR' ? 'green' : 'amber'}`}>{c.stage}</span></td>
                  <td>{c.defaultMapsProvider}</td>
                  <td>{c.activeProduceCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Launch New Expansion Corridor</h3>
          <form onSubmit={handleCreateCorridor}>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="cor-code">Corridor Code</label>
                <input id="cor-code" required placeholder="e.g. BLR_HUB_NH48" value={corCode} onChange={e => setCorCode(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-name">Display Name</label>
                <input id="cor-name" required placeholder="Bengaluru–Hubballi NH48" value={corName} onChange={e => setCorName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-origin">Origin City</label>
                <input id="cor-origin" required placeholder="Bengaluru" value={corOrigin} onChange={e => setCorOrigin(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-dest">Destination City</label>
                <input id="cor-dest" required placeholder="Hubballi" value={corDest} onChange={e => setCorDest(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-state">State</label>
                <input id="cor-state" required value={corState} onChange={e => setCorState(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-highway">Highway Code</label>
                <input id="cor-highway" placeholder="NH48" value={corHighway} onChange={e => setCorHighway(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-lat">Center Lat</label>
                <input id="cor-lat" type="number" step="0.0001" required value={corLat} onChange={e => setCorLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-lng">Center Lng</label>
                <input id="cor-lng" type="number" step="0.0001" required value={corLng} onChange={e => setCorLng(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="cor-radius">Radius (km)</label>
                <input id="cor-radius" type="number" min="1" max="150" required value={corRadius} onChange={e => setCorRadius(e.target.value)} />
              </div>
            </div>
            <button id="scale-create-corridor-btn" type="submit" className="btn" style={{ marginTop: 12 }} disabled={busy}>
              <Plus size={14} /> Launch Expansion Corridor
            </button>
          </form>
        </div>
      </div>

      {/* System Readiness, Read Replica, Queue Depths & Split Advisor */}
      {readiness && (
        <div className="panel" data-testid="scale-readiness-panel">
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Server size={17} /> Infrastructure Readiness, Read-Replica Routing & Split Advisor
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14, fontSize: 13 }}>
            <div className="card">
              <div className="muted"><Database size={13} /> DB Routing Mode</div>
              <b>{readiness.database.mode}</b>
              <div className="muted" style={{ fontSize: 11 }}>Read target: {readiness.database.readTarget}</div>
            </div>
            <div className="card">
              <div className="muted">Redis Cache Hit Rate</div>
              <b>{readiness.redis.cacheHitRatePct}% ({readiness.redis.usedMemoryHuman})</b>
              <div className="muted" style={{ fontSize: 11 }}>{readiness.redis.healthy ? 'Healthy' : 'Offline'}</div>
            </div>
            <div className="card">
              <div className="muted">FinOps Monthly Budget</div>
              <b>${readiness.finops.estimatedMonthlySpendUsd} / ${readiness.finops.monthlyBudgetUsd} ({readiness.finops.budgetUtilizationPct}%)</b>
              <div className="muted" style={{ fontSize: 11 }}>Status: {readiness.finops.status}</div>
            </div>
          </div>

          <table className="table">
            <thead>
              <tr>
                <th>Domain Module</th>
                <th>Samples</th>
                <th>p95 Latency</th>
                <th>Queue Depth</th>
                <th>Split Recommendation</th>
              </tr>
            </thead>
            <tbody>
              {readiness.splitAdvisor.map(row => (
                <tr key={row.module}>
                  <td><b>{row.module}</b></td>
                  <td>{row.sampleCount}</td>
                  <td>{row.p95Ms} ms</td>
                  <td>{row.pendingQueueDepth}</td>
                  <td>
                    <span className={`badge ${row.recommendation === 'MONOLITH_OPTIMAL' ? 'green' : 'amber'}`}>
                      {row.recommendation}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
