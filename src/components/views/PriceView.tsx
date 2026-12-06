import { Chart } from '../Chart';

export function PriceView() {
  return (
    <section className="grid2">
      <div className="card">
        <h3>AI Price Intelligence & Arbitrage (₹/kg)</h3>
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
