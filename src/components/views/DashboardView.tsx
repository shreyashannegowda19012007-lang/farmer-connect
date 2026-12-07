import { ShieldCheck } from 'lucide-react';
import { Role, Produce, Requirement, Order, EscrowEntry, MatchItem, VerificationStatus } from '../../types';
import { KPI } from '../KPI';
import { Chart } from '../Chart';

export function DashboardView({
  role,
  verificationStatus,
  myProduce,
  allProduce,
  myReqs,
  matches,
  orders,
  escrowEntries,
  onOpenOnboarding,
}: {
  role: Role;
  verificationStatus?: VerificationStatus;
  myProduce: Produce[];
  allProduce: Produce[];
  myReqs: Requirement[];
  matches: MatchItem[];
  orders: Order[];
  escrowEntries: EscrowEntry[];
  onOpenOnboarding?: () => void;
}) {
  return (
    <>
      {(role === 'FARMER' || role === 'FPO') && verificationStatus !== 'VERIFIED' && onOpenOnboarding && (
        <div
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            background: '#fffbe6',
            border: '1px solid #ffe58f',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: 13,
          }}
        >
          <span>
            <b>Verification Status: {verificationStatus || 'UNVERIFIED'}</b> — Complete Farmer Onboarding & KYC to earn your Verified Farmer badge.
          </span>
          <button type="button" className="btn light" style={{ padding: '5px 12px', fontSize: 12 }} onClick={onOpenOnboarding}>
            Open Verification & KYC
          </button>
        </div>
      )}
      {(role === 'FARMER' || role === 'FPO') && verificationStatus === 'VERIFIED' && (
        <div style={{ marginBottom: 14 }}>
          <span className="badge green" style={{ fontSize: 12, padding: '5px 10px' }}>
            <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
            Verified Supplier Account (KYC Approved)
          </span>
        </div>
      )}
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
        ) : role === 'TRAVELLER' ? (
          <>
            <KPI label="My Pickup Bookings" value={orders.length.toString()} trend="Route Pickup" />
            <KPI
              label="Active Pickups"
              value={orders.filter(o => ['RESERVED', 'CONFIRMED', 'READY_FOR_PICKUP'].includes(o.status)).length.toString()}
              trend="In Window"
            />
            <KPI
              label="Picked Up"
              value={orders.filter(o => o.status === 'PICKED_UP').length.toString()}
              trend="Completed"
            />
            <KPI label="Corridor Engine" value="PostGIS" trend="Simulated Directions" />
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
