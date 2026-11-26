import React from 'react';
import { Produce } from '../types';

export function EditProduceModal({
  produce,
  loading,
  onClose,
  onChange,
  onSubmit,
}: {
  produce: Produce;
  loading: boolean;
  onClose: () => void;
  onChange: (updated: Produce) => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <div className="modal-overlay">
      <div className="modal-box">
        <div className="modal-header">
          <h3>Edit Produce Listing</h3>
          <button type="button" className="close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={onSubmit}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Crop</label>
            <input value={produce.crop} disabled />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Quantity (kg)</label>
            <input
              type="number"
              min="1"
              value={produce.quantity}
              onChange={e => onChange({ ...produce, quantity: Number(e.target.value) })}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Expected Price (₹/kg)</label>
            <input
              type="number"
              min="1"
              value={produce.expectedPrice}
              onChange={e => onChange({ ...produce, expectedPrice: Number(e.target.value) })}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 16 }}>
            <label>Listing Status</label>
            <select
              value={produce.status}
              onChange={e => onChange({ ...produce, status: e.target.value as Produce['status'] })}
            >
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="COMMITTED">COMMITTED</option>
              <option value="SOLD">SOLD</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn light" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={loading}>
              {loading ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
