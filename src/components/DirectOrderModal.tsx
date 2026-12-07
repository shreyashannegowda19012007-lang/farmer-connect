import { useState, useEffect } from 'react';
import { ShieldCheck } from 'lucide-react';
import { formatUnit } from '../i18n/translations';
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
  const unit = formatUnit(produce.unit);
  const effectiveMin = Math.min(produce.minOrderQty ?? 1, produce.quantity);
  const effectiveMax = produce.maxOrderQty ? Math.min(produce.maxOrderQty, produce.quantity) : produce.quantity;
  const defaultQty = Math.max(effectiveMin, Math.min(100, effectiveMax));

  const [buyQuantityInput, setBuyQuantityInput] = useState<string>(String(defaultQty));

  useEffect(() => {
    const nextMin = Math.min(produce.minOrderQty ?? 1, produce.quantity);
    const nextMax = produce.maxOrderQty ? Math.min(produce.maxOrderQty, produce.quantity) : produce.quantity;
    setBuyQuantityInput(String(Math.max(nextMin, Math.min(100, nextMax))));
  }, [produce.id, produce.quantity, produce.minOrderQty, produce.maxOrderQty]);

  const parsedQty = Number(buyQuantityInput);
  const isBelowMin = Number.isFinite(parsedQty) && parsedQty < effectiveMin;
  const isAboveMax = Number.isFinite(parsedQty) && parsedQty > effectiveMax;
  const isValid =
    buyQuantityInput.trim() !== '' &&
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    parsedQty >= effectiveMin &&
    parsedQty <= effectiveMax;

  const primaryPhoto = produce.photos?.find(ph => ph.isPrimary) || produce.photos?.[0];

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="direct-order-title">
      <div className="modal-box">
        <div className="modal-header">
          <h3 id="direct-order-title">Order Produce: {produce.crop}</h3>
          <button type="button" className="close-btn" aria-label="Close modal" onClick={onClose}>×</button>
        </div>
        {primaryPhoto && (
          <img
            src={primaryPhoto.thumbnailUrl || primaryPhoto.publicUrl}
            alt={produce.crop}
            style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 8, marginBottom: 12 }}
          />
        )}
        <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
          Supplier: {produce.supplier?.name}{' '}
          {produce.supplier?.verificationStatus === 'VERIFIED' && (
            <span className="badge green" style={{ fontSize: 10, marginLeft: 4 }}>
              <ShieldCheck size={10} style={{ verticalAlign: 'middle', marginRight: 2 }} />
              Verified
            </span>
          )}{' '}
          · {produce.location} ({produce.qualityGrade})
        </p>
        {(produce.pickupPointName || produce.pickupInstructions) && (
          <p className="muted" style={{ margin: '0 0 12px', fontSize: 12 }}>
            Pickup: {produce.pickupPointName || produce.location}
            {produce.pickupInstructions ? ` — ${produce.pickupInstructions}` : ''}
          </p>
        )}
        <form
          onSubmit={e => {
            e.preventDefault();
            if (isValid) onConfirm(produce.id, parsedQty);
          }}
        >
          <div className="field" style={{ marginBottom: 14 }}>
            <label>
              Order Quantity (Min: {effectiveMin} {unit} · Max: {effectiveMax} {unit})
            </label>
            <input
              type="number"
              step="any"
              min={effectiveMin}
              max={effectiveMax}
              value={buyQuantityInput}
              onChange={e => setBuyQuantityInput(e.target.value)}
              required
            />
            {isBelowMin && (
              <small style={{ color: '#ba3d2d' }}>Quantity cannot be below minimum order of {effectiveMin} {unit}.</small>
            )}
            {isAboveMax && (
              <small style={{ color: '#ba3d2d' }}>Quantity cannot exceed maximum allowed {effectiveMax} {unit}.</small>
            )}
          </div>
          <div style={{ background: '#f5faf6', padding: 14, borderRadius: 8, marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
              <span>Unit Price:</span>
              <b>₹{produce.expectedPrice}/{unit}</b>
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
