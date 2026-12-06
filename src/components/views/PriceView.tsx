import { Chart } from '../Chart';

export function PriceView() {
  return (
    <section className="grid2">
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>AI Price Intelligence & Arbitrage (₹/kg)</h3>
          <span className="demo">PROTOTYPE · SIMULATED DATA</span>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Sample mandi trend curves for UI demonstration only (not live market feed).
        </p>
        <div className="chart">
          <Chart price />
        </div>
      </div>
      <div className="card ai">
        <span className="eyebrow" style={{ color: '#b8e9c3' }}>Price Recommendation (Simulation)</span>
        <h2 style={{ fontFamily: 'Fraunces' }}>RECOMMENDATION: HOLD</h2>
        <p>Current price: ₹28/kg → Projected price: ₹31/kg in 5 days</p>
        <p className="muted">
          Expected price appreciation exceeds cold storage depreciation rate by approximately 7.4%.
        </p>
      </div>
    </section>
  );
}
