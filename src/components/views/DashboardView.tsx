import { Role, Produce, Requirement, Order, EscrowEntry, MatchItem } from '../../types';
import { KPI } from '../KPI';
import { Chart } from '../Chart';

export function DashboardView({
  role,
  myProduce,
  allProduce,
  myReqs,
  matches,
  orders,
  escrowEntries,
}: {
  role: Role;
  myProduce: Produce[];
  allProduce: Produce[];
  myReqs: Requirement[];
  matches: MatchItem[];
  orders: Order[];
  escrowEntries: EscrowEntry[];
}) {
  return (
    <>
      <div className="cards">
        {role === 'FARMER' || role === 'FPO' ? (
          <>
            <KPI label="Active Produce Listings" value={myProduce.length.toString()} trend="Active" />
            <KPI label="Total Orders" value={orders.length.toString()} trend="Orders" />
            <KPI
              label="Inventory Listed"
              value={`${myProduce.reduce((acc, p) => acc + (p.quantity || 0), 0)} kg`}
              trend="Current Stock"
            />
            <KPI label="Demand Matches" value={matches.length.toString()} trend="Live Demand" />
          </>
        ) : role === 'BUYER' ? (
          <>
            <KPI label="Active Requirements" value={myReqs.length.toString()} trend="Posted" />
            <KPI label="Matches Found" value={matches.length.toString()} trend="Available" />
            <KPI label="My Orders" value={orders.length.toString()} trend="In Progress" />
            <KPI label="Marketplace Produce" value={allProduce.length.toString()} trend="Live Listings" />
          </>
        ) : (
          <>
            <KPI label="Total Platform Orders" value={orders.length.toString()} trend="All Time" />
            <KPI label="Escrow Ledger Entries" value={escrowEntries.length.toString()} trend="Auditable" />
            <KPI label="Active Listings" value={allProduce.length.toString()} trend="Suppliers" />
            <KPI
              label="Escrow Held Value"
              value={`₹${(escrowEntries.reduce((acc, e) => acc + (e.direction === 'CREDIT' ? e.amount : -e.amount), 0) / 100).toLocaleString()}`}
              trend="Simulated Net Held"
            />
          </>
        )}
      </div>

      <div className="grid2" style={{ marginTop: 18 }}>
        <section className="card ai">
          <div className="ai-content">
            <div>
              <span className="eyebrow" style={{ color: '#b8e9c3' }}>✦ AI Supply Intelligence (Simulation)</span>
              <h2>Data-Driven Agricultural Forecasting</h2>
              <p className="muted">
                Demand forecasting, price intelligence, and computer vision quality grading are simulated to demonstrate complete supply chain decision automation.
              </p>
            </div>
          </div>
        </section>
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h3>{role === 'ADMIN' ? 'Platform Oversight & Demand Trend' : 'Market Demand Trend · Prototype'}</h3>
            <span className="demo">{role === 'ADMIN' ? 'PARTLY MOCK / SIMULATED ANALYTICS' : 'SIMULATION'}</span>
          </div>
          <div className="chart">
            <Chart />
          </div>
        </section>
      </div>
    </>
  );
}
