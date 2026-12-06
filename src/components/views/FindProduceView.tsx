import { useState, useEffect, useRef } from 'react';
import { Calendar, MapPin } from 'lucide-react';
import { Produce } from '../../types';

export interface ProduceFilterValues {
  crop: string;
  location: string;
  grade: string;
  minQuantity: string;
  maxPrice: string;
  harvestDate: string;
}

const EMPTY_FILTERS: ProduceFilterValues = {
  crop: '',
  location: '',
  grade: 'ALL',
  minQuantity: '',
  maxPrice: '',
  harvestDate: '',
};

function normalizeGradeValue(grade: string): string {
  return grade.trim().toLowerCase().replace(/^grade\s+/i, '');
}

export function FindProduceView({
  allProduce,
  onSelectProduce,
  onFilterProduce,
}: {
  allProduce: Produce[];
  onSelectProduce: (p: Produce) => void;
  onFilterProduce?: (filters: ProduceFilterValues) => void;
}) {
  const [filters, setFilters] = useState<ProduceFilterValues>(EMPTY_FILTERS);
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      onFilterProduce?.(filters);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [filters, onFilterProduce]);

  const minQtyNum = filters.minQuantity.trim() !== '' ? Number(filters.minQuantity) : undefined;
  const maxPriceNum = filters.maxPrice.trim() !== '' ? Number(filters.maxPrice) : undefined;

  const filteredMarketProduce = allProduce.filter(p => {
    const matchCrop = !filters.crop.trim() || p.crop.toLowerCase().includes(filters.crop.trim().toLowerCase());
    const matchLoc = !filters.location.trim() || p.location.toLowerCase().includes(filters.location.trim().toLowerCase());
    const matchGrade = filters.grade === 'ALL' || normalizeGradeValue(p.qualityGrade) === normalizeGradeValue(filters.grade);
    const matchQty = minQtyNum === undefined || !Number.isFinite(minQtyNum) || p.quantity >= minQtyNum;
    const matchPrice = maxPriceNum === undefined || !Number.isFinite(maxPriceNum) || p.expectedPrice <= maxPriceNum;
    const matchDate = !filters.harvestDate || (p.harvestDate && p.harvestDate.slice(0, 10) === filters.harvestDate);
    return matchCrop && matchLoc && matchGrade && matchQty && matchPrice && matchDate && p.status === 'AVAILABLE' && p.quantity > 0;
  });

  const hasActiveFilter =
    filters.crop !== '' ||
    filters.location !== '' ||
    filters.grade !== 'ALL' ||
    filters.minQuantity !== '' ||
    filters.maxPrice !== '' ||
    filters.harvestDate !== '';

  return (
    <section>
      <div className="card">
        <div>
          <h3>Available Farm Produce</h3>
          <p className="muted">Direct from local farmers and FPOs with database-backed inventory verification.</p>
        </div>

        <div className="filter-bar" style={{ marginTop: 14 }}>
          <input
            aria-label="Filter by crop"
            type="text"
            placeholder="Crop (e.g. Tomato)..."
            value={filters.crop}
            onChange={e => setFilters(prev => ({ ...prev, crop: e.target.value }))}
          />
          <input
            aria-label="Filter by location"
            type="text"
            placeholder="Location (e.g. Mysuru)..."
            value={filters.location}
            onChange={e => setFilters(prev => ({ ...prev, location: e.target.value }))}
          />
          <select
            aria-label="Filter by grade"
            value={filters.grade}
            onChange={e => setFilters(prev => ({ ...prev, grade: e.target.value }))}
          >
            <option value="ALL">All Grades</option>
            <option value="Grade A">Grade A</option>
            <option value="Grade B">Grade B</option>
          </select>
          <input
            aria-label="Filter by minimum quantity"
            type="number"
            min="0"
            step="any"
            placeholder="Min Qty (kg)"
            value={filters.minQuantity}
            onChange={e => setFilters(prev => ({ ...prev, minQuantity: e.target.value }))}
          />
          <input
            aria-label="Filter by maximum price"
            type="number"
            min="0"
            step="any"
            placeholder="Max Price (₹/kg)"
            value={filters.maxPrice}
            onChange={e => setFilters(prev => ({ ...prev, maxPrice: e.target.value }))}
          />
          <input
            aria-label="Filter by harvest date"
            type="date"
            value={filters.harvestDate}
            onChange={e => setFilters(prev => ({ ...prev, harvestDate: e.target.value }))}
          />
          {hasActiveFilter && (
            <button
              type="button"
              className="btn light"
              style={{ padding: '7px 12px', fontSize: 12 }}
              onClick={() => setFilters(EMPTY_FILTERS)}
            >
              Reset Filters
            </button>
          )}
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
                  <p className="muted" style={{ margin: '6px 0 6px', fontSize: 13 }}>
                    <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    {p.location} · Supplier: {p.supplier?.name || 'Farmer'}
                  </p>
                  <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
                    <Calendar size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    Harvest: {p.harvestDate ? p.harvestDate.slice(0, 10) : 'N/A'}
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
