import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Flag, Play, RefreshCw, Rocket, ShieldCheck, Ticket } from 'lucide-react';
import { API_BASE_URL, apiFetch, getToken } from '../../lib/api';
import {
  BetaInviteCodeItem,
  FeatureFlagItem,
  PilotKpiDashboardData,
  PilotStage,
  PublicCorridorItem,
  Role,
} from '../../types';

function formatInr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function AdminPilotView() {
  const [selectedCorridor, setSelectedCorridor] = useState('BLR_MYS_NH275');
  const [corridorsList, setCorridorsList] = useState<PublicCorridorItem[]>([]);
  const [dashboard, setDashboard] = useState<PilotKpiDashboardData | null>(null);
  const [invites, setInvites] = useState<BetaInviteCodeItem[]>([]);
  const [flags, setFlags] = useState<FeatureFlagItem[]>([]);
  const [stageSelect, setStageSelect] = useState<PilotStage>('OPEN_CORRIDOR');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteRole, setInviteRole] = useState<'' | Role>('');
  const [inviteMaxUses, setInviteMaxUses] = useState(25);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const stageInitializedRef = useRef(false);

  const effectiveCorridor = selectedCorridor === 'ALL' ? 'BLR_MYS_NH275' : selectedCorridor;

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [corRes, kpiRes, invRes, flagRes] = await Promise.all([
        apiFetch('/corridors'),
        apiFetch(`/admin/pilot/kpis?corridorCode=${encodeURIComponent(selectedCorridor)}`),
        apiFetch(`/admin/pilot/invites?corridorCode=${encodeURIComponent(effectiveCorridor)}`),
        apiFetch('/admin/pilot/flags'),
      ]);
      setCorridorsList(corRes.data?.corridors || []);
      const data = kpiRes.data as PilotKpiDashboardData;
      setDashboard(data);
      if (!stageInitializedRef.current) {
        setStageSelect(data.corridor.stage);
        stageInitializedRef.current = true;
      }
      setInvites(invRes.data?.invites || []);
      setFlags(flagRes.data?.flags || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load Pilot Command Center');
    } finally {
      setLoading(false);
    }
  }, [selectedCorridor, effectiveCorridor]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleUpdateStage = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('stage');
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch(`/admin/pilot/corridors/${encodeURIComponent(effectiveCorridor)}`, {
        method: 'PATCH',
        data: { stage: stageSelect },
      });
      const savedStage = (res.data?.corridor?.stage || stageSelect) as PilotStage;
      setStageSelect(savedStage);
      await loadAll();
      setSuccess(`Corridor ${effectiveCorridor} stage updated to ${savedStage}.`);
    } catch (e: any) {
      setError(e.message || 'Failed to update corridor stage');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunSnapshot = async () => {
    setBusyAction('snapshot');
    setError('');
    setSuccess('');
    try {
      await apiFetch('/admin/pilot/snapshots/run', {
        method: 'POST',
        data: { corridorCode: 'BLR_MYS_NH275' },
      });
      await loadAll();
      setSuccess('Daily NH275 Pilot KPI snapshot computed and recorded.');
    } catch (e: any) {
      setError(e.message || 'Failed to generate daily snapshot');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportDigestCsv = async () => {
    setBusyAction('export');
    setError('');
    try {
      const token = getToken();
      const resp = await fetch(
        `${API_BASE_URL}/admin/pilot/digest/export?format=csv&corridorCode=BLR_MYS_NH275`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include',
        }
      );
      if (!resp.ok) {
        throw new Error('Failed to export Ops Digest CSV');
      }
      const csvText = await resp.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pilot-ops-digest-blr_mys_nh275.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setSuccess('NH275 Ops Digest CSV exported successfully.');
    } catch (e: any) {
      setError(e.message || 'Failed to export Ops Digest CSV');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('create-invite');
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/admin/pilot/invites', {
        method: 'POST',
        data: {
          corridorCode: 'BLR_MYS_NH275',
          code: inviteCode.trim() || undefined,
          allowedRole: inviteRole || null,
          maxUses: Number(inviteMaxUses) || 10,
        },
      });
      const createdCode = res.data?.invite?.code;
      setInviteCode('');
      await loadAll();
      setSuccess(`Invite code ${createdCode} created cleanly.`);
    } catch (e: any) {
      setError(e.message || 'Failed to create beta invite code');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleInvite = async (inv: BetaInviteCodeItem) => {
    setBusyAction(inv.id);
    setError('');
    try {
      await apiFetch(`/admin/pilot/invites/${inv.id}`, {
        method: 'PATCH',
        data: { isActive: !inv.isActive },
      });
      await loadAll();
    } catch (e: any) {
      setError(e.message || 'Failed to toggle invite');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleFlag = async (flag: FeatureFlagItem) => {
    setBusyAction(flag.key);
    setError('');
    try {
      await apiFetch(`/admin/pilot/flags/${flag.key}`, {
        method: 'PATCH',
        data: { enabled: !flag.enabled },
      });
      await loadAll();
      setSuccess(`Feature flag ${flag.key} set to ${!flag.enabled ? 'ENABLED' : 'DISABLED'}.`);
    } catch (e: any) {
      setError(e.message || 'Failed to update feature flag');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !dashboard) {
    return <p className="muted">Loading NH275 Pilot Command Center...</p>;
  }

  const kpis = dashboard?.liveKpis;
  const targets = dashboard?.targets;
  const econ = dashboard?.unitEconomics;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Rocket size={20} /> {dashboard?.corridor.name || 'Bengaluru–Mysuru NH275 Pilot'}
          </h2>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            Corridor Code: <b>{dashboard?.corridor.code}</b> · Radius: <b>{dashboard?.corridor.corridorRadiusKm} km</b> · Stage:{' '}
            <span className={`badge ${dashboard?.corridor.stage === 'OPEN_CORRIDOR' ? 'green' : dashboard?.corridor.stage === 'CLOSED_BETA' ? 'amber' : 'red'}`}>
              {dashboard?.corridor.stage}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            id="pilot-corridor-select"
            aria-label="Select Corridor Scope"
            value={selectedCorridor}
            onChange={e => {
              stageInitializedRef.current = false;
              setSelectedCorridor(e.target.value);
            }}
            style={{ fontSize: 12, padding: '6px 10px' }}
          >
            <option value="ALL">ALL CORRIDORS (Aggregated)</option>
            {corridorsList.length > 0 ? (
              corridorsList.map(c => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.cityOrigin} → {c.cityDestination})
                </option>
              ))
            ) : (
              <option value="BLR_MYS_NH275">BLR_MYS_NH275</option>
            )}
          </select>
          <button
            id="pilot-run-snapshot-btn"
            type="button"
            className="btn"
            disabled={busyAction !== null}
            onClick={handleRunSnapshot}
          >
            <Play size={15} /> {busyAction === 'snapshot' ? 'Running...' : 'Run Daily KPI Snapshot'}
          </button>
          <button
            id="pilot-export-csv-btn"
            type="button"
            className="btn light"
            disabled={busyAction !== null}
            onClick={handleExportDigestCsv}
          >
            <Download size={15} /> Export Ops Digest CSV
          </button>
          <button type="button" className="btn light" disabled={busyAction !== null} onClick={() => void loadAll()}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="alert-box error" role="alert">{error}</div>}
      {success && <div className="alert-box success" role="status">{success}</div>}

      {/* Exit Criteria Banner */}
      {kpis && (
        <div
          className="panel"
          style={{
            background: kpis.fourWeekExitCriteriaMet ? '#ecfdf5' : '#fffbeb',
            borderColor: kpis.fourWeekExitCriteriaMet ? '#6ee7b7' : '#fcd34d',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div>
            <b>4-Week Sustained Exit Criteria Readiness: </b>
            <span id="pilot-exit-status">
              {kpis.fourWeekExitCriteriaMet
                ? 'READY TO EXPAND (28 consecutive daily snapshots passed all 6 targets)'
                : kpis.allTargetsMet
                  ? 'TODAY PASSING (Collecting 28-day sustained track record)'
                  : 'PILOT SCALING IN PROGRESS (Tracking against 6 NH275 launch targets)'}
            </span>
          </div>
          <div style={{ fontSize: 13 }}>
            Open Disputes: <b>{kpis.openDisputes}</b> · Open Support Tickets: <b>{kpis.openSupportTickets}</b>
          </div>
        </div>
      )}

      {/* 6 Color-Coded Pilot KPI Target Cards */}
      {kpis && targets && (
        <div className="cards" id="pilot-kpi-grid">
          <div className="card" data-testid="pilot-kpi-card">
            <div className="muted" style={{ fontSize: 12 }}>Active Verified Farmers</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{targets.activeVerifiedFarmers.current}</div>
            <span className={`badge ${targets.activeVerifiedFarmers.status === 'PASS' ? 'green' : 'amber'}`}>
              Target: {targets.activeVerifiedFarmers.target}–100 · {targets.activeVerifiedFarmers.status}
            </span>
          </div>
          <div className="card" data-testid="pilot-kpi-card">
            <div className="muted" style={{ fontSize: 12 }}>Bookings / 30 Days</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{targets.bookings30d.current}</div>
            <span className={`badge ${targets.bookings30d.status === 'PASS' ? 'green' : 'amber'}`}>
              Target: {targets.bookings30d.target}–2,000 · {targets.bookings30d.status}
            </span>
          </div>
          <div className="card" data-testid="pilot-kpi-card">
            <div className="muted" style={{ fontSize: 12 }}>Pickup Completion Rate</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{(targets.pickupCompletion.currentBps / 100).toFixed(2)}%</div>
            <span className={`badge ${targets.pickupCompletion.status === 'PASS' ? 'green' : 'amber'}`}>
              Target: {(targets.pickupCompletion.targetBps / 100).toFixed(0)}%+ · {targets.pickupCompletion.status}
            </span>
          </div>
          <div className="card" data-testid="pilot-kpi-card">
            <div className="muted" style={{ fontSize: 12 }}>Payment Success Rate</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{(targets.paymentSuccess.currentBps / 100).toFixed(2)}%</div>
            <span className={`badge ${targets.paymentSuccess.status === 'PASS' ? 'green' : 'amber'}`}>
              Target: {(targets.paymentSuccess.targetBps / 100).toFixed(0)}%+ · {targets.paymentSuccess.status}
            </span>
          </div>
          <div className="card" data-testid="pilot-kpi-card">
            <div className="muted" style={{ fontSize: 12 }}>Payout Within SLA Rate</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{(targets.payoutSla.currentBps / 100).toFixed(2)}%</div>
            <span className={`badge ${targets.payoutSla.status === 'PASS' ? 'green' : 'amber'}`}>
              Target: {(targets.payoutSla.targetBps / 100).toFixed(0)}%+ · {targets.payoutSla.status}
            </span>
          </div>
          <div className="card" data-testid="pilot-kpi-card">
            <div className="muted" style={{ fontSize: 12 }}>Verified App Rating</div>
            <div style={{ fontSize: 24, fontWeight: 700, margin: '6px 0' }}>{targets.appRating.current.toFixed(2)} ★</div>
            <span className={`badge ${targets.appRating.status === 'PASS' ? 'green' : 'amber'}`}>
              Target: {targets.appRating.target.toFixed(1)}+ ({targets.appRating.reviewCount} reviews) · {targets.appRating.status}
            </span>
          </div>
        </div>
      )}

      {/* Unit Economics Panel & Soft-Launch Stage Switcher */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {econ && (
          <div className="panel" id="pilot-unit-economics">
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={17} /> Unit Economics
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
              <div>Gross GMV: <b>{formatInr(econ.gmvPaise)}</b></div>
              <div>Refunds: <b>{formatInr(econ.refundedPaise)}</b></div>
              <div>Net GMV: <b>{formatInr(econ.netGmvPaise)}</b></div>
              <div>Avg Basket: <b>{formatInr(econ.averageBasketPaise)}</b></div>
              <div>Platform Commission: <b>{formatInr(econ.platformCommissionPaise)}</b></div>
              <div>GST Collected: <b>{formatInr(econ.gstCollectedPaise)}</b></div>
              <div>Est. Gateway Fee: <b>{formatInr(econ.estimatedGatewayFeePaise)}</b></div>
              <div>Net Contribution Margin: <b>{formatInr(econ.netContributionMarginPaise)}</b></div>
            </div>
          </div>
        )}

        <div className="panel">
          <h3 style={{ marginTop: 0 }}>Soft-Launch Corridor Stage</h3>
          <form onSubmit={handleUpdateStage} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: 1, minWidth: 200 }}>
              <label htmlFor="pilot-stage-select">Enrollment & Onboarding Stage</label>
              <select
                id="pilot-stage-select"
                value={stageSelect}
                onChange={e => setStageSelect(e.target.value as PilotStage)}
              >
                <option value="OPEN_CORRIDOR">OPEN_CORRIDOR (Open Onboarding)</option>
                <option value="CLOSED_BETA">CLOSED_BETA (Invite Code Required)</option>
                <option value="PAUSED">PAUSED (Maintenance Lock)</option>
              </select>
            </div>
            <button
              id="pilot-stage-save-btn"
              type="submit"
              className="btn"
              disabled={busyAction !== null}
            >
              Update Stage
            </button>
          </form>
        </div>
      </div>

      {/* Beta Invite Codes & Feature Flags */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div className="panel">
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Ticket size={17} /> Closed-Beta Invite Codes
          </h3>
          <form onSubmit={handleCreateInvite} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <input
              id="pilot-invite-code-input"
              type="text"
              placeholder="Code (optional, e.g. NH275-E2E)"
              value={inviteCode}
              onChange={e => setInviteCode(e.target.value)}
              style={{ flex: 2, minWidth: 150 }}
            />
            <select
              id="pilot-invite-role-select"
              value={inviteRole}
              onChange={e => setInviteRole(e.target.value as '' | Role)}
              style={{ flex: 1, minWidth: 110 }}
            >
              <option value="">Any Role</option>
              <option value="FARMER">FARMER</option>
              <option value="TRAVELLER">TRAVELLER</option>
              <option value="BUYER">BUYER</option>
            </select>
            <input
              id="pilot-invite-maxuses-input"
              type="number"
              min={1}
              max={10000}
              value={inviteMaxUses}
              onChange={e => setInviteMaxUses(Number(e.target.value))}
              style={{ width: 80 }}
            />
            <button id="pilot-invite-create-btn" type="submit" className="btn" disabled={busyAction !== null}>
              Generate Invite
            </button>
          </form>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Role</th>
                  <th>Usage</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {invites.map(inv => (
                  <tr key={inv.id}>
                    <td><code>{inv.code}</code></td>
                    <td>{inv.allowedRole || 'ANY'}</td>
                    <td>{inv.usedCount} / {inv.maxUses}</td>
                    <td>
                      <span className={`badge ${inv.isActive ? 'green' : 'red'}`}>
                        {inv.isActive ? 'ACTIVE' : 'DISABLED'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn light"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        disabled={busyAction !== null}
                        onClick={() => void handleToggleInvite(inv)}
                      >
                        {inv.isActive ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Flag size={17} /> Corridor Feature Flags
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {flags.map(flag => (
              <div
                key={flag.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  gap: 10,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}><code>{flag.key}</code></div>
                  <div className="muted" style={{ fontSize: 12 }}>{flag.description || 'Pilot configuration toggle'}</div>
                </div>
                <button
                  type="button"
                  data-testid={`flag-toggle-${flag.key}`}
                  className={flag.enabled ? 'btn' : 'btn light'}
                  style={{ minWidth: 96 }}
                  disabled={busyAction !== null}
                  onClick={() => void handleToggleFlag(flag)}
                >
                  {flag.enabled ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Historical Snapshot Table */}
      <div className="panel">
        <h3 style={{ marginTop: 0 }}>Daily Pilot Metric Snapshots (Recent)</h3>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: 13 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Verified Farmers</th>
                <th>Bookings 30d</th>
                <th>Pickup %</th>
                <th>Payment %</th>
                <th>SLA %</th>
                <th>GMV</th>
                <th>Rating</th>
                <th>Targets</th>
              </tr>
            </thead>
            <tbody>
              {(dashboard?.snapshots || []).slice(0, 14).map(s => (
                <tr key={s.id}>
                  <td>{new Date(s.snapshotDate).toISOString().slice(0, 10)}</td>
                  <td>{s.activeVerifiedFarmers}</td>
                  <td>{s.bookingsCount30d}</td>
                  <td>{(s.pickupCompletionRateBps / 100).toFixed(1)}%</td>
                  <td>{(s.paymentSuccessRateBps / 100).toFixed(1)}%</td>
                  <td>{(s.payoutSlaRateBps / 100).toFixed(1)}%</td>
                  <td>{formatInr(s.gmvPaise)}</td>
                  <td>{s.averageAppRating.toFixed(2)} ★</td>
                  <td>
                    <span className={`badge ${s.allTargetsMet ? 'green' : 'amber'}`}>
                      {s.allTargetsMet ? 'ALL MET' : 'SCALING'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
