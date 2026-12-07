import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { Role, Produce, Requirement, Order, EscrowEntry, MatchItem, VerificationStatus, UserRecommendationItem } from '../../types';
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
  const navigate = useNavigate();
  const [recommendations, setRecommendations] = useState<UserRecommendationItem[]>([]);

  const loadRecommendations = useCallback(async () => {
    if (role === 'ADMIN') return;
    try {
      const res = await apiFetch('/recommendations/mine');
      setRecommendations(res.data?.recommendations || []);
    } catch {
      // Non-fatal recommendations read
    }
  }, [role]);

  useEffect(() => {
    void loadRecommendations();
  }, [loadRecommendations]);

  const handleDismissReco = async (id: string) => {
    setRecommendations(prev => prev.filter(r => r.id !== id));
    await apiFetch(`/recommendations/${id}/dismiss`, { method: 'POST' }).catch(() => {});
  };

  const handleExploreReco = async (rec: UserRecommendationItem) => {
    await apiFetch(`/recommendations/${rec.id}/click`, { method: 'POST' }).catch(() => {});
    if (role === 'FARMER' || role === 'FPO') {
      navigate(rec.type === 'CROP_LISTING_PRICE' ? '/price' : '/forecast');
    } else if (role === 'TRAVELLER') {
      navigate('/trips');
    } else {
      navigate('/find-produce');
    }
  };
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

      {role !== 'ADMIN' && recommendations.length > 0 && (
        <div className="panel" style={{ marginTop: 18 }} data-testid="recommendations-strip">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={17} /> Personalized Recommendations
            </h3>
            <span className="badge green">TAILORED FOR {role}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            {recommendations.map(rec => (
              <div
                key={rec.id}
                style={{ border: '1px solid #d9e6dc', borderRadius: 8, padding: 12, background: '#f8fbf9', display: 'flex', flexDirection: 'column', gap: 6 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                  <b style={{ fontSize: 14 }}>{rec.title}</b>
                  <button
                    type="button"
                    aria-label="Dismiss recommendation"
                    className="btn light"
                    style={{ padding: '2px 6px', fontSize: 11 }}
                    onClick={() => void handleDismissReco(rec.id)}
                  >
                    <X size={12} />
                  </button>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>{rec.body}</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, flexWrap: 'wrap', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {(rec.reasonTags || []).slice(0, 2).map(tag => (
                      <span key={tag} className="badge" style={{ fontSize: 10 }}>{tag}</span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => void handleExploreReco(rec)}
                  >
                    Explore
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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
