import { useState, useEffect } from 'react';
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
  const [buyQuantityInput, setBuyQuantityInput] = useState<string>(String(Math.min(100, produce.quantity)));

  useEffect(() => {
    setBuyQuantityInput(String(Math.min(100, produce.quantity)));
  }, [produce.id, produce.quantity]);

  const parsedQty = Number(buyQuantityInput);
  const isValid =
    buyQuantityInput.trim() !== '' &&
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    parsedQty <= produce.quantity;

  const minStep = produce.quantity < 1 ? produce.quantity : 1;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="direct-order-title">
      <div className="modal-box">
        <div className="modal-header">
          <h3 id="direct-order-title">Order Produce: {produce.crop}</h3>
          <button type="button" className="close-btn" aria-label="Close modal" onClick={onClose}>×</button>
        </div>
        <p className="muted" style={{ margin: '-10px 0 16px', fontSize: 13 }}>
          Supplier: {produce.supplier?.name} · {produce.location} ({produce.qualityGrade})
        </p>
        <form
          onSubmit={e => {
            e.preventDefault();
            if (isValid) onConfirm(produce.id, parsedQty);
          }}
        >
          <div className="field" style={{ marginBottom: 14 }}>
            <label>Order Quantity (Max available: {produce.quantity} kg)</label>
            <input
              type="number"
              step="any"
              min={minStep}
              max={produce.quantity}
              value={buyQuantityInput}
              onChange={e => setBuyQuantityInput(e.target.value)}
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
              <span>₹{(isValid ? produce.expectedPrice * parsedQty : 0).toLocaleString()}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn light" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn" disabled={loading || !isValid}>
              {loading ? 'Submitting Order...' : 'Confirm Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
