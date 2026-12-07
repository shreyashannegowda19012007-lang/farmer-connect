import { useState, useEffect, useRef } from 'react';
import { Calendar, MapPin, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { formatTier, formatUnit } from '../../i18n/translations';
import { Produce } from '../../types';

export interface ProduceFilterValues {
  crop: string;
  location: string;
  grade: string;
  minQuantity: string;
  maxPrice: string;
  harvestDate: string;
  listingTier: string;
  unit: string;
  verifiedOnly: boolean;
  availableNow: boolean;
}

const EMPTY_FILTERS: ProduceFilterValues = {
  crop: '',
  location: '',
  grade: 'ALL',
  minQuantity: '',
  maxPrice: '',
  harvestDate: '',
  listingTier: 'ALL',
  unit: 'ALL',
  verifiedOnly: false,
  availableNow: false,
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
  const { t } = useI18n();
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
  const now = new Date();

  const filteredMarketProduce = allProduce.filter(p => {
    const matchCrop = !filters.crop.trim() || p.crop.toLowerCase().includes(filters.crop.trim().toLowerCase());
    const matchLoc = !filters.location.trim() || p.location.toLowerCase().includes(filters.location.trim().toLowerCase());
    const matchGrade = filters.grade === 'ALL' || normalizeGradeValue(p.qualityGrade) === normalizeGradeValue(filters.grade);
    const matchQty = minQtyNum === undefined || !Number.isFinite(minQtyNum) || p.quantity >= minQtyNum;
    const matchPrice = maxPriceNum === undefined || !Number.isFinite(maxPriceNum) || p.expectedPrice <= maxPriceNum;
    const matchDate = !filters.harvestDate || (p.harvestDate && p.harvestDate.slice(0, 10) === filters.harvestDate);
    const matchTier =
      filters.listingTier === 'ALL' ||
      filters.listingTier === 'BOTH' ||
      p.listingTier === filters.listingTier ||
      p.listingTier === 'BOTH';
    const matchUnit = filters.unit === 'ALL' || (p.unit || 'KG') === filters.unit;
    const matchVerified = !filters.verifiedOnly || p.supplier?.verificationStatus === 'VERIFIED';
    const matchAvail =
      !filters.availableNow ||
      ((!p.availableFrom || new Date(p.availableFrom) <= now) &&
        (!p.availableUntil || new Date(p.availableUntil) >= now));
    return (
      matchCrop &&
      matchLoc &&
      matchGrade &&
      matchQty &&
      matchPrice &&
      matchDate &&
      matchTier &&
      matchUnit &&
      matchVerified &&
      matchAvail &&
      p.status === 'AVAILABLE' &&
      p.quantity > 0
    );
  });

  const hasActiveFilter =
    filters.crop !== '' ||
    filters.location !== '' ||
    filters.grade !== 'ALL' ||
    filters.minQuantity !== '' ||
    filters.maxPrice !== '' ||
    filters.harvestDate !== '' ||
    filters.listingTier !== 'ALL' ||
    filters.unit !== 'ALL' ||
    filters.verifiedOnly ||
    filters.availableNow;

  return (
    <section>
      <div className="card">
        <div>
          <h3>Available Farm Produce</h3>
          <p className="muted">Direct from verified local farmers and FPOs with photo previews, flexible packs, and pickup points.</p>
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
          <select
            aria-label="Filter by selling tier"
            value={filters.listingTier}
            onChange={e => setFilters(prev => ({ ...prev, listingTier: e.target.value }))}
          >
            <option value="ALL">All Tiers</option>
            <option value="RETAIL_SMALL">Retail Small</option>
            <option value="BULK_WHOLESALE">Bulk Wholesale</option>
          </select>
          <select
            aria-label="Filter by unit"
            value={filters.unit}
            onChange={e => setFilters(prev => ({ ...prev, unit: e.target.value }))}
          >
            <option value="ALL">All Units</option>
            <option value="KG">kg</option>
            <option value="QUINTAL">qtl</option>
            <option value="TONNE">tonne</option>
            <option value="CRATE">crate</option>
            <option value="BUNCH">bunch</option>
          </select>
          <input
            aria-label="Filter by minimum quantity"
            type="number"
            min="0"
            step="any"
            placeholder="Min Qty"
            value={filters.minQuantity}
            onChange={e => setFilters(prev => ({ ...prev, minQuantity: e.target.value }))}
          />
          <input
            aria-label="Filter by maximum price"
            type="number"
            min="0"
            step="any"
            placeholder="Max Price (₹)"
            value={filters.maxPrice}
            onChange={e => setFilters(prev => ({ ...prev, maxPrice: e.target.value }))}
          />
          <input
            aria-label="Filter by harvest date"
            type="date"
            value={filters.harvestDate}
            onChange={e => setFilters(prev => ({ ...prev, harvestDate: e.target.value }))}
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={filters.verifiedOnly}
              onChange={e => setFilters(prev => ({ ...prev, verifiedOnly: e.target.checked }))}
            />
            {t('produce.verifiedOnly')}
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={filters.availableNow}
              onChange={e => setFilters(prev => ({ ...prev, availableNow: e.target.checked }))}
            />
            {t('produce.availableNow')}
          </label>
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
            {filteredMarketProduce.map(p => {
              const primaryPhoto = p.photos?.find(ph => ph.isPrimary) || p.photos?.[0];
              const unit = formatUnit(p.unit);
              const isVerified = p.supplier?.verificationStatus === 'VERIFIED';
              return (
                <div key={p.id} className="produce-card">
                  <div>
                    {primaryPhoto && (
                      <img
                        src={primaryPhoto.thumbnailUrl || primaryPhoto.publicUrl}
                        alt={`${p.crop} harvest`}
                        style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 8, marginBottom: 10 }}
                      />
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                      <h4 style={{ margin: 0, fontSize: 18 }}>{p.crop}</h4>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <span className="badge green">{p.qualityGrade}</span>
                        {isVerified && (
                          <span className="badge blue" title="Admin Verified KYC">
                            <ShieldCheck size={11} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                            Verified
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="muted" style={{ margin: '6px 0 4px', fontSize: 13 }}>
                      <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                      {p.location} · Supplier: {p.supplier?.name || 'Farmer'}
                    </p>
                    {p.pickupPointName && (
                      <p className="muted" style={{ margin: '0 0 4px', fontSize: 12 }}>
                        Pickup: {p.pickupPointName}
                      </p>
                    )}
                    <p className="muted" style={{ margin: '0 0 8px', fontSize: 12 }}>
                      <Calendar size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                      Harvest: {p.harvestDate ? p.harvestDate.slice(0, 10) : 'N/A'} · {formatTier(p.listingTier)}
                    </p>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, margin: '8px 0 4px' }}>
                      <span>Available: <b>{p.quantity} {unit}</b></span>
                      <span style={{ color: '#176b42', fontWeight: 700 }}>₹{p.expectedPrice}/{unit}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Min order: {Math.min(p.minOrderQty ?? 1, p.quantity)} {unit}
                      {p.maxOrderQty ? ` · Max order: ${Math.min(p.maxOrderQty, p.quantity)} ${unit}` : ''}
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
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
