import React, { useState } from 'react';
import { Edit2, Trash2 } from 'lucide-react';
import { Produce, User } from '../../types';

function getLocalDateString(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().split('T')[0];
}

function normalizeGradeValue(grade: string): string {
  return grade.trim().toLowerCase().replace(/^grade\s+/i, '');
}

export function ProduceView({
  user,
  myProduce,
  loading,
  onSubmit,
  onEdit,
  onDelete,
}: {
  user: User;
  myProduce: Produce[];
  loading: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onEdit: (p: Produce) => void;
  onDelete: (id: string) => void;
}) {
  const [cropFilter, setCropFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [minQtyFilter, setMinQtyFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [harvestDateFilter, setHarvestDateFilter] = useState('');

  const minQtyNum = minQtyFilter.trim() !== '' ? Number(minQtyFilter) : undefined;
  const maxPriceNum = maxPriceFilter.trim() !== '' ? Number(maxPriceFilter) : undefined;

  const filteredProduce = myProduce.filter(p => {
    const matchCrop = !cropFilter.trim() || p.crop.toLowerCase().includes(cropFilter.trim().toLowerCase());
    const matchLoc = !locationFilter.trim() || p.location.toLowerCase().includes(locationFilter.trim().toLowerCase());
    const matchGrade = gradeFilter === 'ALL' || normalizeGradeValue(p.qualityGrade) === normalizeGradeValue(gradeFilter);
    const matchQty = minQtyNum === undefined || !Number.isFinite(minQtyNum) || p.quantity >= minQtyNum;
    const matchPrice = maxPriceNum === undefined || !Number.isFinite(maxPriceNum) || p.expectedPrice <= maxPriceNum;
    const matchDate = !harvestDateFilter || (p.harvestDate && p.harvestDate.slice(0, 10) === harvestDateFilter);
    return matchCrop && matchLoc && matchGrade && matchQty && matchPrice && matchDate;
  });

  const hasActiveFilter =
    cropFilter !== '' ||
    locationFilter !== '' ||
    gradeFilter !== 'ALL' ||
    minQtyFilter !== '' ||
    maxPriceFilter !== '' ||
    harvestDateFilter !== '';

  return (
    <section className="grid2">
      <div className="card">
        <h3>Add Produce Listing</h3>
        <p className="muted">Publish crop availability for verified buyers and FPOs.</p>
        <form onSubmit={onSubmit}>
          <div className="formgrid">
            <div className="field">
              <label>Crop Name</label>
              <select name="crop">
                <option value="Tomato">Tomato</option>
                <option value="Onion">Onion</option>
                <option value="Potato">Potato</option>
                <option value="Carrot">Carrot</option>
                <option value="Cabbage">Cabbage</option>
              </select>
            </div>
            <div className="field">
              <label>Quantity (kg)</label>
              <input name="qty" type="number" step="any" min="0.01" defaultValue="500" required />
            </div>
            <div className="field">
              <label>Expected Harvest Date</label>
              <input name="harvest" type="date" defaultValue={getLocalDateString()} required />
            </div>
            <div className="field">
              <label>Farming Location</label>
              <input name="loc" type="text" defaultValue={user.location || 'Karnataka'} required />
            </div>
            <div className="field">
              <label>Quality Grade</label>
              <select name="qual">
                <option value="Grade A">Grade A (Premium)</option>
                <option value="Grade B">Grade B (Standard)</option>
              </select>
            </div>
            <div className="field">
              <label>Expected Price (₹/kg)</label>
              <input name="price" type="number" step="any" min="0.01" defaultValue="30" required />
            </div>
          </div>
          <button className="btn" style={{ marginTop: 16 }} type="submit" disabled={loading}>
            {loading ? 'Adding...' : 'List Produce'}
          </button>
        </form>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>My Produce Listings</h3>
          <span className="muted">{filteredProduce.length} of {myProduce.length} listings</span>
        </div>

        <div className="filter-bar" style={{ marginTop: 12, marginBottom: 10 }}>
          <input
            aria-label="Filter my produce by crop"
            type="text"
            placeholder="Crop..."
            value={cropFilter}
            onChange={e => setCropFilter(e.target.value)}
            style={{ width: 110 }}
          />
          <input
            aria-label="Filter my produce by location"
            type="text"
            placeholder="Location..."
            value={locationFilter}
            onChange={e => setLocationFilter(e.target.value)}
            style={{ width: 115 }}
          />
          <select
            aria-label="Filter my produce by grade"
            value={gradeFilter}
            onChange={e => setGradeFilter(e.target.value)}
          >
            <option value="ALL">All Grades</option>
            <option value="Grade A">Grade A</option>
            <option value="Grade B">Grade B</option>
          </select>
          <input
            aria-label="Filter my produce by min quantity"
            type="number"
            min="0"
            step="any"
            placeholder="Min kg"
            value={minQtyFilter}
            onChange={e => setMinQtyFilter(e.target.value)}
            style={{ width: 92 }}
          />
          <input
            aria-label="Filter my produce by max price"
            type="number"
            min="0"
            step="any"
            placeholder="Max ₹"
            value={maxPriceFilter}
            onChange={e => setMaxPriceFilter(e.target.value)}
            style={{ width: 88 }}
          />
          <input
            aria-label="Filter my produce by harvest date"
            type="date"
            value={harvestDateFilter}
            onChange={e => setHarvestDateFilter(e.target.value)}
          />
          {hasActiveFilter && (
            <button
              type="button"
              className="btn light"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => {
                setCropFilter('');
                setLocationFilter('');
                setGradeFilter('ALL');
                setMinQtyFilter('');
                setMaxPriceFilter('');
                setHarvestDateFilter('');
              }}
            >
              Reset
            </button>
          )}
        </div>

        {myProduce.length === 0 ? (
          <p className="muted" style={{ marginTop: 20 }}>No produce listings yet. Use the form to list your harvest.</p>
        ) : filteredProduce.length === 0 ? (
          <p className="muted" style={{ marginTop: 20 }}>No listings match the selected filters.</p>
        ) : (
          <div className="tablewrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Crop</th>
                  <th>Quantity</th>
                  <th>Grade</th>
                  <th>Price</th>
                  <th>Harvest</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProduce.map(p => (
                  <tr key={p.id}>
                    <td><b>{p.crop}</b><br /><span className="muted">{p.location}</span></td>
                    <td>{p.quantity} kg</td>
                    <td>{p.qualityGrade}</td>
                    <td>₹{p.expectedPrice}/kg</td>
                    <td className="muted">{p.harvestDate ? p.harvestDate.slice(0, 10) : '-'}</td>
                    <td>
                      <span className={`badge ${p.status === 'AVAILABLE' ? 'green' : p.status === 'SOLD' ? 'red' : 'orange'}`}>
                        {p.status}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn light"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => onEdit(p)}
                        >
                          <Edit2 size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn light"
                          aria-label={`Delete ${p.crop} listing`}
                          style={{ padding: '4px 8px', fontSize: 11, color: '#ba3d2d', borderColor: '#ffccc7' }}
                          onClick={() => onDelete(p.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
