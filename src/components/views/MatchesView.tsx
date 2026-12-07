import React, { useState } from 'react';
import { Role, Requirement, MatchItem } from '../../types';

export function MatchesView({
  role,
  matches,
  myReqs,
  loading,
  onReqSubmit,
  onPurchaseMatch,
}: {
  role: Role;
  matches: MatchItem[];
  myReqs: Requirement[];
  loading: boolean;
  onReqSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onPurchaseMatch: (produceId: string, requirementId: string, quantity: number) => void;
}) {
  const isRequirementView = role === 'BUYER' || role === 'ADMIN';
  const [sortBy, setSortBy] = useState<'recommended' | 'price_asc' | 'rating' | 'freshness'>('recommended');

  return (
    <section className={role === 'BUYER' ? 'grid2' : undefined}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
          <h3 style={{ margin: 0 }}>
            {role === 'BUYER'
              ? 'Requirement Matches'
              : role === 'ADMIN'
                ? 'Platform Requirement Matches'
                : 'Market Demand for Your Crops'}
          </h3>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {isRequirementView && (
              <select
                aria-label="Sort matched produce"
                value={sortBy}
                onChange={e => setSortBy(e.target.value as any)}
                style={{ fontSize: 12, padding: '4px 8px' }}
              >
                <option value="recommended">Sort: Recommended</option>
                <option value="price_asc">Sort: Price Low-High</option>
                <option value="rating">Sort: Highest Rating</option>
                <option value="freshness">Sort: Freshest Harvest</option>
              </select>
            )}
            <span className="badge green">MULTI-FACTOR RANKING ENGINE</span>
          </div>
        </div>
        <p className="muted">
          {role === 'BUYER'
            ? 'Weighted multi-factor ranking (distance, harvest freshness, Bayesian verified rating & market price fit) pairing your requirements with produce.'
            : role === 'ADMIN'
              ? 'Multi-factor ranking engine scoring all open buyer requirements against verified supplier produce.'
              : 'Multi-factor ranking pairing open commercial buyer requirements against your available crops.'}
        </p>

        {matches.length === 0 ? (
          <p className="muted" style={{ padding: '20px 0' }}>
            {role === 'BUYER'
              ? 'No open requirements or matching produce found. Post a requirement to trigger matching!'
              : isRequirementView
                ? 'No open buyer requirements to match.'
                : 'No open buyer demand found matching your listed crops.'}
          </p>
        ) : (
          matches.map(m => (
            <div
              key={m.requirementId || m.produceId || `${m.crop}-${m.requestedQuantity || m.availableQuantity}`}
              style={{ border: '1px solid #eef0ed', padding: 15, borderRadius: 8, marginBottom: 15 }}
            >
              <span className="eyebrow">
                {isRequirementView
                  ? `Requirement: ${m.crop}${m.qualityGrade ? ` (${m.qualityGrade})` : ''} · ${m.requestedQuantity || 0} kg${m.buyerName ? ` · Buyer: ${m.buyerName}` : ''}`
                  : `Your Produce: ${m.crop} (${m.availableQuantity || 0} kg available · ₹${m.price}/kg)`}
              </span>

              {isRequirementView ? (
                m.matchedProduce && m.matchedProduce.length > 0 ? (
                  [...m.matchedProduce]
                    .sort((a, b) => {
                      if (sortBy === 'price_asc') return a.price - b.price;
                      if (sortBy === 'rating') return (b.supplierRating ?? 0) - (a.supplierRating ?? 0);
                      if (sortBy === 'freshness') return (b.scoreBreakdown?.freshnessScore ?? 0) - (a.scoreBreakdown?.freshnessScore ?? 0);
                      return (b.rankingScore ?? 0) - (a.rankingScore ?? 0);
                    })
                    .map(p => {
                    const orderQty = Math.min(m.requestedQuantity || 0, p.availableQuantity);
                    return (
                      <div
                        key={p.produceId}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginTop: 10,
                          padding: 10,
                          background: '#f8f9f8',
                          borderRadius: 6,
                          gap: 10,
                          flexWrap: 'wrap'
                        }}
                      >
                        <div>
                          <b>{p.supplierName}</b> ({p.location})
                          {typeof p.rankingScore === 'number' && (
                            <span className="badge green" style={{ marginLeft: 8, fontSize: 11 }}>
                              Score {p.rankingScore}/100
                            </span>
                          )}
                          <br />
                          <span className="muted">{p.availableQuantity} kg available · ₹{p.price}/kg</span>
                          {p.explanationTags && p.explanationTags.length > 0 && (
                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                              {p.explanationTags.map(tag => (
                                <span key={tag} className="badge" style={{ fontSize: 10 }}>{tag}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        {role === 'BUYER' && m.requirementId && orderQty > 0 && (
                          <button
                            type="button"
                            className="btn"
                            style={{ fontSize: 12, padding: '6px 12px' }}
                            onClick={() => onPurchaseMatch(p.produceId, m.requirementId!, orderQty)}
                            disabled={loading}
                          >
                            Accept Match ({orderQty} kg)
                          </button>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p className="muted" style={{ marginTop: 8 }}>No suppliers currently matching this crop specification.</p>
                )
              ) : (
                m.matchedRequirements && m.matchedRequirements.length > 0 ? (
                  m.matchedRequirements.map(r => (
                    <div
                      key={r.requirementId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: 10,
                        padding: 10,
                        background: '#f8f9f8',
                        borderRadius: 6,
                        gap: 10,
                        flexWrap: 'wrap'
                      }}
                    >
                      <div>
                        <b>Buyer: {r.buyerName}</b>
                        {typeof r.rankingScore === 'number' && (
                          <span className="badge green" style={{ marginLeft: 8, fontSize: 11 }}>Score {r.rankingScore}/100</span>
                        )}
                        <br />
                        <span className="muted">Demands: {r.requestedQuantity} kg to {r.deliveryLocation}</span>
                      </div>
                      <span className="badge green">Ranked Match</span>
                    </div>
                  ))
                ) : (
                  <p className="muted" style={{ marginTop: 8 }}>No active buyer requirements found for this produce.</p>
                )
              )}
            </div>
          ))
        )}
      </div>

      {role === 'BUYER' && (
        <div className="card">
          <h3>Post New Requirement</h3>
          <p className="muted">Specify crops, quantity, and delivery destination.</p>
          <form onSubmit={onReqSubmit}>
            <div className="formgrid">
              <div className="field">
                <label>Crop</label>
                <select name="crop">
                  <option value="Tomato">Tomato</option>
                  <option value="Onion">Onion</option>
                  <option value="Potato">Potato</option>
                  <option value="Carrot">Carrot</option>
                  <option value="Cabbage">Cabbage</option>
                  <option value="Banana">Banana</option>
                  <option value="Paddy">Paddy</option>
                  <option value="Ragi">Ragi</option>
                </select>
              </div>
              <div className="field">
                <label>Quantity (kg)</label>
                <input name="qty" type="number" step="any" min="1" defaultValue="500" required />
              </div>
              <div className="field">
                <label>Quality Grade</label>
                <select name="qual">
                  <option value="Grade A">Grade A</option>
                  <option value="Grade B">Grade B</option>
                </select>
              </div>
              <div className="field">
                <label>Delivery Location</label>
                <input name="deliv" defaultValue="Bengaluru Central Market" required />
              </div>
            </div>
            <button className="btn" type="submit" style={{ marginTop: 16 }} disabled={loading}>
              {loading ? 'Posting...' : 'Post Requirement'}
            </button>
          </form>

          {myReqs.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <h4>My Requirements</h4>
              <div className="tablewrap">
                <table className="table" style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>Crop</th>
                      <th>Quantity</th>
                      <th>Grade</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myReqs.map(r => (
                      <tr key={r.id}>
                        <td>{r.crop}</td>
                        <td>{r.quantity} kg</td>
                        <td>{r.qualityGrade}</td>
                        <td>
                          <span className={`badge ${r.status === 'FULFILLED' ? 'blue' : r.status === 'CANCELLED' ? 'red' : 'green'}`}>
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
