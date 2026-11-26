import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { Produce } from '../../types';

export function FindProduceView({
  allProduce,
  onSelectProduce,
}: {
  allProduce: Produce[];
  onSelectProduce: (p: Produce) => void;
}) {
  const [searchCrop, setSearchCrop] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');

  const filteredMarketProduce = allProduce.filter(p => {
    const matchCrop = !searchCrop || p.crop.toLowerCase().includes(searchCrop.toLowerCase());
    const matchGrade = gradeFilter === 'ALL' || p.qualityGrade === gradeFilter;
    return matchCrop && matchGrade && p.status === 'AVAILABLE' && p.quantity > 0;
  });

  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3>Available Farm Produce</h3>
            <p className="muted">Direct from local farmers and FPOs with live inventory verification.</p>
          </div>
          <div className="filter-bar">
            <input
              type="text"
              placeholder="Search crop (e.g. Tomato)..."
              value={searchCrop}
              onChange={e => setSearchCrop(e.target.value)}
            />
            <select value={gradeFilter} onChange={e => setGradeFilter(e.target.value)}>
              <option value="ALL">All Grades</option>
              <option value="Grade A">Grade A</option>
              <option value="Grade B">Grade B</option>
            </select>
          </div>
        </div>

        {filteredMarketProduce.length === 0 ? (
          <p className="muted" style={{ padding: '30px 0', textAlign: 'center' }}>
            No produce matching your criteria is currently available.
          </p>
        ) : (
          <div className="produce-grid">
            {filteredMarketProduce.map(p => (
              <div key={p.id} className="produce-card">
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <h4 style={{ margin: 0, fontSize: 18 }}>{p.crop}</h4>
                    <span className="badge green">{p.qualityGrade}</span>
                  </div>
                  <p className="muted" style={{ margin: '6px 0 12px', fontSize: 13 }}>
                    <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    {p.location} · Supplier: {p.supplier?.name || 'Farmer'}
                  </p>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, margin: '8px 0' }}>
                    <span>Available: <b>{p.quantity} kg</b></span>
                    <span style={{ color: '#176b42', fontWeight: 700 }}>₹{p.expectedPrice}/kg</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 14, width: '100%' }}
                  onClick={() => onSelectProduce(p)}
                >
                  Order Produce
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
