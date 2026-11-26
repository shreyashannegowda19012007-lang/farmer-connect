import { Chart } from '../Chart';

export function ForecastView() {
  return (
    <section className="grid2">
      <div className="card">
        <div className="topbar">
          <div>
            <h3>AI Demand Forecast</h3>
            <p className="muted">Historical consumption → forward demand simulation</p>
          </div>
        </div>
        <div className="chart">
          <Chart />
        </div>
      </div>
      <div className="card">
        <h3>Forecast Factors & Weights</h3>
        {[
          ['Regional Seasonality', 'High Impact'],
          ['Mandi Price Historical Trend', 'High Impact'],
          ['Aggregated Current Supply', 'Medium Impact'],
          ['Weather & Rainfall Outlook', 'Medium Impact'],
          ['Festival & Event Surge', 'Low Impact']
        ].map(x => (
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid #eef0ed' }} key={x[0]}>
            <span>{x[0]}</span>
            <span className="badge">{x[1]}</span>
          </div>
        ))}
        <p className="muted" style={{ marginTop: 12 }}>Prototype statistical model with simulated inputs.</p>
      </div>
    </section>
  );
}
