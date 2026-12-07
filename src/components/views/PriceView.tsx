import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { PriceGuidanceData } from '../../types';

const CROPS = ['Tomato', 'Onion', 'Potato', 'Mango', 'Guava', 'Papaya', 'Watermelon', 'UnseenExoticCrop'];
const REGIONS = ['Bengaluru', 'Mandya', 'Mysuru', 'Hubballi'];

export function PriceView() {
  const [crop, setCrop] = useState('Tomato');
  const [region, setRegion] = useState('Bengaluru');
  const [data, setData] = useState<PriceGuidanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPrice = useCallback(async (selectedCrop: string, selectedRegion: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(
        `/ai/price-guidance?crop=${encodeURIComponent(selectedCrop)}&region=${encodeURIComponent(selectedRegion)}`
      );
      setData(res.data || null);
    } catch (e: any) {
      setError(e.message || 'Failed to load price guidance');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPrice(crop, region);
  }, [crop, region, loadPrice]);

  const chartSeries = [
    ...(data?.historySeries || []).map(h => ({
      date: h.date.slice(5),
      actual: Number((h.actualPaise / 100).toFixed(2)),
      ma7: Number((h.ma7Paise / 100).toFixed(2)),
      predicted: null as number | null,
    })),
    ...(data?.forecastSeries || []).map(f => ({
      date: f.date.slice(5),
      actual: null as number | null,
      ma7: null as number | null,
      predicted: Number((f.predictedPaise / 100).toFixed(2)),
    })),
  ];

  const isStatistical = data?.mode === 'STATISTICAL_MODEL' && (data?.sampleCount ?? 0) >= 14;

  return (
    <section className="grid2">
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>AI Price Intelligence & Arbitrage (₹/kg)</h3>
          {isStatistical ? (
            <span className="badge green" data-testid="price-mode-badge">
              STATISTICAL MODEL · {data?.sampleCount}d DB HISTORY
            </span>
          ) : (
            <span className="demo" data-testid="price-mode-badge">
              FALLBACK SIMULATION · INSUFFICIENT HISTORY
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="price-crop-select">Crop</label>
            <select id="price-crop-select" value={crop} onChange={e => setCrop(e.target.value)}>
              {CROPS.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="price-region-select">Mandi Region</label>
            <select id="price-region-select" value={region} onChange={e => setRegion(e.target.value)}>
              {REGIONS.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
        </div>

        {error && <div className="alert-box error" role="alert">{error}</div>}
        {loading && !data ? (
          <p className="muted">Training time-series smoothing model...</p>
        ) : (
          <div className="chart">
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={chartSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8ece8" />
                <XAxis dataKey="date" stroke="#87968c" fontSize={11} />
                <YAxis stroke="#87968c" fontSize={11} tickFormatter={v => `₹${v}`} />
                <Tooltip formatter={(value: any) => [`₹${value}/kg`, 'Rate']} />
                <Area type="monotone" dataKey="actual" stroke="#176b42" fill="#d9efe2" name="Actual ₹/kg" />
                <Line type="monotone" dataKey="ma7" stroke="#0e7490" dot={false} name="7d Moving Avg" />
                <Line type="monotone" dataKey="predicted" stroke="#b45309" strokeDasharray="5 4" name="7d Holt Forecast" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="card ai">
        <span className="eyebrow" style={{ color: '#b8e9c3' }} data-testid="price-rec-eyebrow">
          {isStatistical ? 'Statistical Price Guidance (Holt-Linear + WMA)' : 'Fallback Price Estimate'}
        </span>
        <h2 style={{ fontFamily: 'Fraunces' }} data-testid="price-recommendation-heading">
          RECOMMENDATION: {data?.metrics.recommendation || 'HOLD'}
        </h2>
        {data && (
          <>
            <p>
              Current Avg: <b>₹{(data.metrics.currentPricePaise / 100).toFixed(2)}/kg</b> → 7-Day Projected:{' '}
              <b>₹{(data.metrics.projected7dPaise / 100).toFixed(2)}/kg</b> ({data.metrics.trendDeltaPct >= 0 ? '+' : ''}
              {data.metrics.trendDeltaPct}%)
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13, marginTop: 10 }}>
              <div>7d Moving Avg: <b>₹{(data.metrics.movingAvg7dPaise / 100).toFixed(2)}/kg</b></div>
              <div>30d Moving Avg: <b>₹{(data.metrics.movingAvg30dPaise / 100).toFixed(2)}/kg</b></div>
              <div>Recommended Fair Band: <b>₹{(data.metrics.iqrBandPaise.min / 100).toFixed(0)}–{(data.metrics.iqrBandPaise.max / 100).toFixed(0)}/kg</b></div>
              <div>Fair Median: <b>₹{(data.metrics.iqrBandPaise.recommended / 100).toFixed(2)}/kg</b></div>
            </div>
            <p className="muted" style={{ marginTop: 12, fontSize: 12, color: '#d7f3df' }}>
              {data.disclosure} · Model: {data.modelVersion}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
