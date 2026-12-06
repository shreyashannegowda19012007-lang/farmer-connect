import {
  BarChart3,
  ChevronRight,
  Leaf,
  LineChart,
  Route,
  ScanLine,
  ShieldCheck,
  Users
} from 'lucide-react';

export function Landing({ go }: { go: () => void }) {
  const caps = [
    ['Demand Forecasting', LineChart],
    ['Smart Matching', Users],
    ['Price Intelligence', BarChart3],
    ['Route Optimization', Route],
    ['Quality Assessment', ScanLine],
    ['Simulated Escrow Ledger', ShieldCheck]
  ] as const;

  return (
    <main className="landing">
      <nav className="nav">
        <div className="brand">
          <span className="mark"><Leaf size={19} /></span>
          Farmer Connect
        </div>
        <div className="navlinks">
          <button className="btn" onClick={go}>Sign In / Register</button>
        </div>
      </nav>
      <section className="hero">
        <div>
          <div className="eyebrow">India’s Connected Crop Network</div>
          <h1>From Farm Demand to Smart Delivery.</h1>
          <p>Farmer Connect bridges farmers and FPOs directly with commercial buyers with transparent matching, fair pricing, and secure simulated escrow settlement.</p>
          <div className="actions">
            <button className="btn" onClick={go}>
              Launch Platform <ChevronRight size={16} />
            </button>
            <button className="btn light" onClick={go}>
              Explore Demo Accounts
            </button>
          </div>
        </div>
        <div className="visual">
          <span className="demo">PROTOTYPE & SIMULATION DATA</span>
          <h3>Karnataka → Bengaluru Supply Corridor</h3>
          <div className="flow">
            <div>🌾 Farmer harvests and lists Grade A tomatoes</div>
            <div>🏢 FPO aggregates local supply with automated grading</div>
            <div>✦ AI predicts market demand & matches verified buyers</div>
            <div>🛡️ Simulated escrow locks funds until verified delivery</div>
          </div>
        </div>
      </section>
      <div className="metric-row">
        {[
          ['18%', 'better farmer realization'],
          ['23%', 'lower logistics distance'],
          ['15%', 'reduction in post-harvest wastage'],
          ['100%', 'simulated ledger auditability']
        ].map(([a, b]) => (
          <div className="metric" key={b}>
            <b>{a}</b>
            <span className="muted">{b}<br />Simulation metric</span>
          </div>
        ))}
      </div>
      <section className="section">
        <div className="eyebrow">End-to-End Coordination · Prototype Simulation</div>
        <h2>Direct trading without middlemen opacity.</h2>
        <p className="muted">Empowering every participant in the agricultural supply chain with simulated AI analytics, deterministic matching, and internal escrow ledger workflows (no real funds handled).</p>
        <div className="capabilities">
          {caps.map(([title, Icon]) => (
            <div className="cap" key={title}>
              <Icon size={24} />
              <h3>{title}</h3>
              <span className="muted">Data-guided, reliable trade coordination from harvest to market.</span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
