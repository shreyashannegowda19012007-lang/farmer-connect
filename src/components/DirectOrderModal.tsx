import { useState } from 'react';
import { Produce } from '../types';

export function DirectOrderModal({
  produce,
  loading,
  onClose,
  onConfirm,
}: {
  produce: Produce;
  loading: boolean;
  onClose: () => void;
  onConfirm: (produceId: string, quantity: number) => void;
}) {
  const [buyQuantity, setBuyQuantity] = useState<number>(Math.min(100, produce.quantity));

  return (
    <div className="modal-overlay">
      <div className="modal-box">
        <div className="modal-header">
          <h3>Order Produce: {produce.crop}</h3>
          <button type="button" className="close-btn" onClick={onClose}>×</button>
        </div>
        <p className="muted" style={{ margin: '-10px 0 16px', fontSize: 13 }}>
          Supplier: {produce.supplier?.name} · {produce.location} ({produce.qualityGrade})
        </p>
        <form
          onSubmit={e => {
            e.preventDefault();
            onConfirm(produce.id, buyQuantity);
          }}
        >
          <div className="field" style={{ marginBottom: 14 }}>
            <label>Order Quantity (Max available: {produce.quantity} kg)</label>
            <input
              type="number"
              min="1"
              max={produce.quantity}
              value={buyQuantity}
              onChange={e => setBuyQuantity(Number(e.target.value))}
              required
            />
          </div>
          <div style={{ background: '#f5faf6', padding: 14, borderRadius: 8, marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
              <span>Unit Price:</span>
              <b>₹{produce.expectedPrice}/kg</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#176b42' }}>
              <span>Total Agreed Price:</span>
              <span>₹{(produce.expectedPrice * buyQuantity).toLocaleString()}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn light" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={loading || buyQuantity <= 0 || buyQuantity > produce.quantity}>
              {loading ? 'Submitting Order...' : 'Confirm Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
