import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { DemandForecastData } from '../../types';

const CROPS = ['Tomato', 'Onion', 'Potato', 'Mango', 'Guava', 'Papaya', 'Watermelon'];

export function ForecastView() {
  const [crop, setCrop] = useState('Tomato');
  const [horizonDays, setHorizonDays] = useState(14);
  const [data, setData] = useState<DemandForecastData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadForecast = useCallback(async (c: string, h: number) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(
        `/ai/demand-forecast?crop=${encodeURIComponent(c)}&horizonDays=${h}&corridorCode=BLR_MYS_NH275`
      );
      setData(res.data || null);
    } catch (e: any) {
      setError(e.message || 'Failed to load demand forecast');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadForecast(crop, horizonDays);
  }, [crop, horizonDays, loadForecast]);

  const isStatistical = data?.mode === 'STATISTICAL_MODEL' && (data?.sampleCount ?? 0) >= 14;
  const chartRows = (data?.dailyForecast || []).map(d => ({
    date: `${d.date.slice(5)} (${d.dayOfWeek})`,
    demandKg: d.predictedDemandKg,
  }));

  return (
    <section className="grid2">
      <div className="card">
        <div style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>AI Demand Forecast (kg/day · NH275)</h3>
            {isStatistical ? (
              <span className="badge green" data-testid="forecast-mode-badge">
                STATISTICAL MODEL · OLS + SEASONALITY
              </span>
            ) : (
              <span className="demo" data-testid="forecast-mode-badge">
                FALLBACK SIMULATION · BASELINE
              </span>
            )}
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            Real daily volume trend + day-of-week seasonality cross-checked against active supply & open buyer requirements.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="forecast-crop-select">Crop</label>
            <select id="forecast-crop-select" value={crop} onChange={e => setCrop(e.target.value)}>
              {CROPS.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: 1, minWidth: 120 }}>
            <label htmlFor="forecast-horizon-select">Horizon</label>
            <select
              id="forecast-horizon-select"
              value={horizonDays}
              onChange={e => setHorizonDays(Number(e.target.value))}
            >
              <option value={7}>7 Days</option>
              <option value={14}>14 Days</option>
              <option value={30}>30 Days</option>
            </select>
          </div>
        </div>

        {error && <div className="alert-box error" role="alert">{error}</div>}
        {loading && !data ? (
          <p className="muted">Computing OLS & seasonal demand curve...</p>
        ) : (
          <div className="chart">
            <ResponsiveContainer width="100%" height={230}>
              <AreaChart data={chartRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8ece8" />
                <XAxis dataKey="date" stroke="#87968c" fontSize={11} />
                <YAxis stroke="#87968c" fontSize={11} tickFormatter={v => `${v}kg`} />
                <Tooltip formatter={(val: any) => [`${val} kg`, 'Forecast Demand']} />
                <Area type="monotone" dataKey="demandKg" stroke="#176b42" fill="#d9efe2" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Supply Gap & Model Factors</h3>
        {data && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12, fontSize: 13 }}>
            <div>Avg Daily Demand: <b>{data.summary.avgDailyDemandKg} kg</b></div>
            <div>Predicted ({data.horizonDays}d): <b>{data.summary.predictedHorizonDemandKg} kg</b></div>
            <div>Active Platform Supply: <b>{data.summary.currentSupplyKg} kg</b></div>
            <div>Est. Corridor Supply Gap: <b style={{ color: data.summary.supplyGapKg > 0 ? '#b45309' : '#176b42' }}>{data.summary.supplyGapKg} kg</b></div>
          </div>
        )}
        {(data?.factors || []).map(f => (
          <div
            key={f.name}
            style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid #eef0ed', gap: 10 }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{f.name}</div>
              <div className="muted" style={{ fontSize: 12 }}>{f.detail}</div>
            </div>
            <span className="badge">w={f.weight}</span>
          </div>
        ))}
        {data && (
          <p className="muted" style={{ marginTop: 12, fontSize: 12 }}>
            <b>Listing Timing:</b> {data.summary.recommendedListingWindow} ({data.disclosure})
          </p>
        )}
      </div>
    </section>
  );
}
