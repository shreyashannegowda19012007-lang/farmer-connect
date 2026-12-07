import React, { useState, useEffect } from 'react';
import { ListingTier, Produce, ProduceUnit } from '../types';
import { formatUnit } from '../i18n/translations';

export function EditProduceModal({
  produce,
  loading,
  onClose,
  onSave,
}: {
  produce: Produce;
  loading: boolean;
  onClose: () => void;
  onSave: (
    id: string,
    data: {
      quantity: number;
      expectedPrice: number;
      status: Produce['status'];
      unit?: ProduceUnit;
      listingTier?: ListingTier;
      minOrderQty?: number;
      maxOrderQty?: number | null;
      pickupPointName?: string | null;
      pickupInstructions?: string | null;
    }
  ) => void;
}) {
  const [quantity, setQuantity] = useState(String(produce.quantity));
  const [expectedPrice, setExpectedPrice] = useState(String(produce.expectedPrice));
  const [status, setStatus] = useState<Produce['status']>(produce.status);
  const [unit, setUnit] = useState<ProduceUnit>(produce.unit || 'KG');
  const [listingTier, setListingTier] = useState<ListingTier>(produce.listingTier || 'BOTH');
  const [minOrderQty, setMinOrderQty] = useState(String(produce.minOrderQty ?? 1));
  const [maxOrderQty, setMaxOrderQty] = useState(produce.maxOrderQty ? String(produce.maxOrderQty) : '');
  const [pickupPointName, setPickupPointName] = useState(produce.pickupPointName || '');
  const [pickupInstructions, setPickupInstructions] = useState(produce.pickupInstructions || '');
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    setQuantity(String(produce.quantity));
    setExpectedPrice(String(produce.expectedPrice));
    setStatus(produce.status);
    setUnit(produce.unit || 'KG');
    setListingTier(produce.listingTier || 'BOTH');
    setMinOrderQty(String(produce.minOrderQty ?? 1));
    setMaxOrderQty(produce.maxOrderQty ? String(produce.maxOrderQty) : '');
    setPickupPointName(produce.pickupPointName || '');
    setPickupInstructions(produce.pickupInstructions || '');
    setShowAdvanced(false);
  }, [produce]);

  const parsedQty = Number(quantity);
  const parsedPrice = Number(expectedPrice);
  const parsedMin = minOrderQty.trim() !== '' ? Number(minOrderQty) : 1;
  const parsedMax = maxOrderQty.trim() !== '' ? Number(maxOrderQty) : null;
  const isValid =
    quantity.trim() !== '' &&
    expectedPrice.trim() !== '' &&
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    Number.isFinite(parsedPrice) &&
    parsedPrice > 0 &&
    Number.isFinite(parsedMin) &&
    parsedMin > 0 &&
    (parsedMax === null || (Number.isFinite(parsedMax) && parsedMax >= parsedMin));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    onSave(produce.id, {
      quantity: parsedQty,
      expectedPrice: parsedPrice,
      status,
      unit,
      listingTier,
      minOrderQty: parsedMin,
      maxOrderQty: parsedMax,
      pickupPointName: pickupPointName.trim() || null,
      pickupInstructions: pickupInstructions.trim() || null,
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
            <label>Quantity ({formatUnit(unit)})</label>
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
            <label>Expected Price (₹/{formatUnit(unit)})</label>
            <input
              type="number"
              step="any"
              min="0.01"
              value={expectedPrice}
              onChange={e => setExpectedPrice(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label>Listing Status</label>
            <select value={status} onChange={e => setStatus(e.target.value as Produce['status'])}>
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="DRAFT">DRAFT</option>
              <option value="COMMITTED">COMMITTED</option>
              <option value="SOLD">SOLD</option>
              <option value="EXPIRED">EXPIRED</option>
            </select>
          </div>
          <div style={{ marginBottom: 12 }}>
            <button
              type="button"
              className="btn light"
              style={{ padding: '5px 10px', fontSize: 12 }}
              onClick={() => setShowAdvanced(prev => !prev)}
            >
              {showAdvanced ? 'Hide Unit, Tier & Pickup Options' : 'Edit Unit, Tier & Pickup Options'}
            </button>
          </div>
          {showAdvanced && (
            <div className="formgrid" style={{ marginBottom: 12 }}>
              <div className="field">
                <label>Unit</label>
                <select value={unit} onChange={e => setUnit(e.target.value as ProduceUnit)}>
                  <option value="KG">Kilogram (kg)</option>
                  <option value="GRAM">Gram (g)</option>
                  <option value="QUINTAL">Quintal</option>
                  <option value="TONNE">Tonne</option>
                  <option value="CRATE">Crate</option>
                  <option value="BUNCH">Bunch</option>
                  <option value="PIECE">Piece</option>
                  <option value="DOZEN">Dozen</option>
                </select>
              </div>
              <div className="field">
                <label>Selling Tier</label>
                <select value={listingTier} onChange={e => setListingTier(e.target.value as ListingTier)}>
                  <option value="BOTH">Retail & Bulk</option>
                  <option value="RETAIL_SMALL">Retail Small</option>
                  <option value="BULK_WHOLESALE">Bulk Wholesale</option>
                </select>
              </div>
              <div className="field">
                <label>Min Order Qty</label>
                <input type="number" step="any" min="0.01" value={minOrderQty} onChange={e => setMinOrderQty(e.target.value)} />
              </div>
              <div className="field">
                <label>Max Order Qty (Optional)</label>
                <input type="number" step="any" min="0.01" value={maxOrderQty} onChange={e => setMaxOrderQty(e.target.value)} />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Pickup Point Name</label>
                <input value={pickupPointName} onChange={e => setPickupPointName(e.target.value)} placeholder="Collection Center / Gate" />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Pickup Instructions</label>
                <input value={pickupInstructions} onChange={e => setPickupInstructions(e.target.value)} placeholder="Loading timing or instructions" />
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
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
