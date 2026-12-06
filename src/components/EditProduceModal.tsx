import React, { useState, useEffect } from 'react';
import { Produce } from '../types';

export function EditProduceModal({
  produce,
  loading,
  onClose,
  onSave,
}: {
  produce: Produce;
  loading: boolean;
  onClose: () => void;
  onSave: (id: string, data: { quantity: number; expectedPrice: number; status: Produce['status'] }) => void;
}) {
  const [quantity, setQuantity] = useState(String(produce.quantity));
  const [expectedPrice, setExpectedPrice] = useState(String(produce.expectedPrice));
  const [status, setStatus] = useState<Produce['status']>(produce.status);

  useEffect(() => {
    setQuantity(String(produce.quantity));
    setExpectedPrice(String(produce.expectedPrice));
    setStatus(produce.status);
  }, [produce]);

  const parsedQty = Number(quantity);
  const parsedPrice = Number(expectedPrice);
  const isValid =
    quantity.trim() !== '' &&
    expectedPrice.trim() !== '' &&
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    Number.isFinite(parsedPrice) &&
    parsedPrice > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    onSave(produce.id, {
      quantity: parsedQty,
      expectedPrice: parsedPrice,
      status,
    });
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="edit-produce-title">
      <div className="modal-box">
        <div className="modal-header">
          <h3 id="edit-produce-title">Edit Produce Listing</h3>
          <button type="button" className="close-btn" aria-label="Close modal" onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Crop</label>
            <input value={produce.crop} disabled />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Quantity (kg)</label>
            <input
              type="number"
              step="any"
              min="0.01"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Expected Price (₹/kg)</label>
            <input
              type="number"
              step="any"
              min="0.01"
              value={expectedPrice}
              onChange={e => setExpectedPrice(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 16 }}>
            <label>Listing Status</label>
            <select
              value={status}
              onChange={e => setStatus(e.target.value as Produce['status'])}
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
            <button type="submit" className="btn" disabled={loading || !isValid}>
              {loading ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
