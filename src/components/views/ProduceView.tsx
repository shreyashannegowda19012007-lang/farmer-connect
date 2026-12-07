import React, { useState, useEffect } from 'react';
import { Camera, CheckCircle2, Clock, Edit2, MapPin, ShieldAlert, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, apiUpload } from '../../lib/api';
import { useI18n } from '../../i18n/I18nContext';
import { formatTier, formatUnit } from '../../i18n/translations';
import { FpoMembership, ListingTier, PickupSlot, Produce, ProduceUnit, User } from '../../types';
import { VoiceHintButton } from '../VoiceHintButton';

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
  onRefreshProduce,
  onOpenOnboarding,
}: {
  user: User;
  myProduce: Produce[];
  loading: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>, initialPhotoFiles?: File[]) => void;
  onEdit: (p: Produce) => void;
  onDelete: (id: string) => void;
  onRefreshProduce?: () => void;
  onOpenOnboarding?: () => void;
}) {
  const { t } = useI18n();
  const [cropFilter, setCropFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [minQtyFilter, setMinQtyFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [harvestDateFilter, setHarvestDateFilter] = useState('');

  // Rich form state helpers
  const [selectedUnit, setSelectedUnit] = useState<ProduceUnit>('KG');
  const [initialPhotos, setInitialPhotos] = useState<File[]>([]);
  const [fpoMembers, setFpoMembers] = useState<FpoMembership[]>([]);

  // Photo gallery manager modal state
  const [photoModalProduce, setPhotoModalProduce] = useState<Produce | null>(null);
  const [newPhotoFile, setNewPhotoFile] = useState<File | null>(null);
  const [makePrimary, setMakePrimary] = useState(true);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');

  // Pickup slots manager modal state
  const [slotModalProduce, setSlotModalProduce] = useState<Produce | null>(null);
  const [produceSlots, setProduceSlots] = useState<PickupSlot[]>([]);
  const [slotStartInput, setSlotStartInput] = useState('');
  const [slotEndInput, setSlotEndInput] = useState('');
  const [slotMaxBookings, setSlotMaxBookings] = useState('5');
  const [slotBusy, setSlotBusy] = useState(false);
  const [slotError, setSlotError] = useState('');

  const openSlotsModal = async (produce: Produce) => {
    setSlotModalProduce(produce);
    setSlotError('');
    const tomorrow = new Date(Date.now() + 24 * 3600_000);
    const localStart = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000);
    const localEnd = new Date(localStart.getTime() + 2 * 3600_000);
    setSlotStartInput(localStart.toISOString().slice(0, 16));
    setSlotEndInput(localEnd.toISOString().slice(0, 16));
    try {
      const res = await apiFetch(`/produce/${produce.id}/slots`);
      setProduceSlots(res.data?.slots || []);
    } catch (e: any) {
      setSlotError(e.message || 'Failed to load pickup slots');
      setProduceSlots([]);
    }
  };

  const handleAddPickupSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotModalProduce) return;
    setSlotError('');
    setSlotBusy(true);
    try {
      await apiFetch(`/produce/${slotModalProduce.id}/slots`, {
        method: 'POST',
        data: {
          slotStart: new Date(slotStartInput).toISOString(),
          slotEnd: new Date(slotEndInput).toISOString(),
          maxBookings: Number(slotMaxBookings) || 5,
        },
      });
      const res = await apiFetch(`/produce/${slotModalProduce.id}/slots`);
      setProduceSlots(res.data?.slots || []);
    } catch (e: any) {
      setSlotError(e.message || 'Failed to add pickup slot');
    } finally {
      setSlotBusy(false);
    }
  };

  useEffect(() => {
    if (user.role === 'FPO') {
      apiFetch('/fpo/members')
        .then(res => setFpoMembers(res.data?.members || []))
        .catch(() => setFpoMembers([]));
    }
  }, [user.role]);

  // Keep modal synced when myProduce refreshes
  useEffect(() => {
    if (photoModalProduce) {
      const updated = myProduce.find(p => p.id === photoModalProduce.id);
      if (updated) setPhotoModalProduce(updated);
    }
  }, [myProduce, photoModalProduce]);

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

  const handleUploadPhotoToListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoModalProduce || !newPhotoFile) return;
    setPhotoError('');
    setPhotoUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', newPhotoFile);
      fd.append('isPrimary', makePrimary ? 'true' : 'false');
      await apiUpload(`/media/produce/${photoModalProduce.id}/photos`, fd, 'POST');
      setNewPhotoFile(null);
      await onRefreshProduce?.();
    } catch (err: any) {
      setPhotoError(err.message);
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleDeletePhoto = async (produceId: string, photoId: string) => {
    setPhotoError('');
    setPhotoUploading(true);
    try {
      await apiFetch(`/media/produce/${produceId}/photos/${photoId}`, { method: 'DELETE' });
      await onRefreshProduce?.();
    } catch (err: any) {
      setPhotoError(err.message);
    } finally {
      setPhotoUploading(false);
    }
  };

  return (
    <>
      {user.verificationStatus !== 'VERIFIED' && onOpenOnboarding && (
        <div
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            background: '#fffbe6',
            border: '1px solid #ffe58f',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: 13,
          }}
        >
          <span>
            <ShieldAlert size={15} style={{ verticalAlign: 'middle', marginRight: 6, color: '#ad6800' }} />
            <b>KYC Status: {user.verificationStatus || 'UNVERIFIED'}</b> — Complete Verification & KYC to earn the Verified Farmer trust badge.
          </span>
          <button type="button" className="btn light" style={{ padding: '5px 10px', fontSize: 12 }} onClick={onOpenOnboarding}>
            {t('nav.onboarding')}
          </button>
        </div>
      )}

      <section className="grid2">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h3 style={{ margin: 0 }}>{t('produce.addTitle')}</h3>
            <VoiceHintButton text={`${t('produce.addTitle')}. ${t('produce.addSubtitle')}`} />
          </div>
          <p className="muted">{t('produce.addSubtitle')}</p>
          <form
            onSubmit={e => {
              onSubmit(e, initialPhotos);
              setInitialPhotos([]);
            }}
          >
            <div className="formgrid">
              {user.role === 'FPO' && fpoMembers.length > 0 && (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="prod-delegated-farmer">List on Behalf of FPO Member (Optional)</label>
                  <select id="prod-delegated-farmer" name="forFarmerUserId" defaultValue="">
                    <option value="">Self ({user.name})</option>
                    {fpoMembers
                      .filter(m => m.canManageListings && m.status === 'ACTIVE')
                      .map(m => (
                        <option key={m.farmerUserId} value={m.farmerUserId}>
                          {m.farmer?.name || 'Member'} ({m.farmer?.location || m.farmer?.phone || 'Member'})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="field">
                <label htmlFor="prod-crop">Crop Name</label>
                <select id="prod-crop" name="crop">
                  <option value="Tomato">Tomato</option>
                  <option value="Onion">Onion</option>
                  <option value="Potato">Potato</option>
                  <option value="Carrot">Carrot</option>
                  <option value="Cabbage">Cabbage</option>
                  <option value="Banana">Banana</option>
                  <option value="Paddy">Paddy</option>
                  <option value="Ragi">Ragi</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="prod-qty">Quantity ({formatUnit(selectedUnit)})</label>
                <input id="prod-qty" name="qty" type="number" step="any" min="0.01" defaultValue="500" required />
              </div>
              <div className="field">
                <label htmlFor="prod-unit">Unit</label>
                <select
                  id="prod-unit"
                  name="unit"
                  value={selectedUnit}
                  onChange={e => setSelectedUnit(e.target.value as ProduceUnit)}
                >
                  <option value="KG">Kilogram (kg)</option>
                  <option value="GRAM">Gram (g)</option>
                  <option value="QUINTAL">Quintal (100 kg)</option>
                  <option value="TONNE">Tonne (1000 kg)</option>
                  <option value="CRATE">Crate</option>
                  <option value="BUNCH">Bunch</option>
                  <option value="PIECE">Piece</option>
                  <option value="DOZEN">Dozen</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="prod-tier">Selling Tier</label>
                <select id="prod-tier" name="listingTier" defaultValue={'BOTH' satisfies ListingTier}>
                  <option value="BOTH">Retail & Bulk Wholesale</option>
                  <option value="RETAIL_SMALL">Small Packs / Retail Only</option>
                  <option value="BULK_WHOLESALE">Bulk Wholesale Lots</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="prod-harvest">Expected Harvest Date</label>
                <input id="prod-harvest" name="harvest" type="date" defaultValue={getLocalDateString()} required />
              </div>
              <div className="field">
                <label htmlFor="prod-loc">Farming Location</label>
                <input id="prod-loc" name="loc" type="text" defaultValue={user.location || 'Karnataka'} required />
              </div>
              <div className="field">
                <label htmlFor="prod-qual">Quality Grade</label>
                <select id="prod-qual" name="qual">
                  <option value="Grade A">Grade A (Premium)</option>
                  <option value="Grade B">Grade B (Standard)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="prod-price">Expected Price (₹/{formatUnit(selectedUnit)})</label>
                <input id="prod-price" name="price" type="number" step="any" min="0.01" defaultValue="30" required />
              </div>
              <div className="field">
                <label htmlFor="prod-min-order">Min Order Qty ({formatUnit(selectedUnit)})</label>
                <input id="prod-min-order" name="minOrderQty" type="number" step="any" min="0.01" defaultValue="1" />
              </div>
              <div className="field">
                <label htmlFor="prod-max-order">Max Order Qty (Optional)</label>
                <input id="prod-max-order" name="maxOrderQty" type="number" step="any" min="0.01" placeholder="No limit" />
              </div>
              <div className="field">
                <label htmlFor="prod-avail-from">Available From (Optional)</label>
                <input id="prod-avail-from" name="availableFrom" type="date" />
              </div>
              <div className="field">
                <label htmlFor="prod-avail-until">Available Until (Optional)</label>
                <input id="prod-avail-until" name="availableUntil" type="date" />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="prod-pickup-name">Pickup Point Name (Optional)</label>
                <input id="prod-pickup-name" name="pickupPointName" type="text" placeholder="e.g. Mandya APMC Yard Gate 2" />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="prod-pickup-inst">Pickup Instructions (Optional)</label>
                <input id="prod-pickup-inst" name="pickupInstructions" type="text" placeholder="e.g. Call 1 hour before loading, morning 6-11 AM" />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="prod-photos">Crop Photos (Optional, up to 5 WebP-optimized images)</label>
                <input
                  id="prod-photos"
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={e => setInitialPhotos(Array.from(e.target.files || []).slice(0, 5))}
                />
                {initialPhotos.length > 0 && (
                  <small className="muted">{initialPhotos.length} photo(s) queued to upload</small>
                )}
              </div>
            </div>
            <button className="btn" style={{ marginTop: 16 }} type="submit" disabled={loading}>
              {loading ? 'Adding...' : t('produce.publishBtn')}
            </button>
          </form>
        </div>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>{t('produce.myTitle')}</h3>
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
              placeholder="Min Qty"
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
                {t('common.reset')}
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
                    <th>Quantity & Order Bounds</th>
                    <th>Grade & Tier</th>
                    <th>Price</th>
                    <th>Harvest</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProduce.map(p => {
                    const primaryPhoto = p.photos?.find(ph => ph.isPrimary) || p.photos?.[0];
                    const unit = formatUnit(p.unit);
                    return (
                      <tr key={p.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {primaryPhoto && (
                              <img
                                src={primaryPhoto.thumbnailUrl || primaryPhoto.publicUrl}
                                alt={p.crop}
                                style={{ width: 38, height: 38, objectFit: 'cover', borderRadius: 6 }}
                              />
                            )}
                            <div>
                              <b>{p.crop}</b>
                              {p.supplier?.verificationStatus === 'VERIFIED' && (
                                <CheckCircle2 size={12} style={{ marginLeft: 4, color: '#176b42', verticalAlign: 'middle' }} />
                              )}
                              <br />
                              <span className="muted" style={{ fontSize: 12 }}>
                                <MapPin size={11} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                                {p.location}
                                {p.managedByFpoId && p.supplier?.name ? ` · Member: ${p.supplier.name}` : ''}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <b>{p.quantity} {unit}</b>
                          <div className="muted" style={{ fontSize: 11 }}>
                            Min {p.minOrderQty ?? 1}{p.maxOrderQty ? ` · Max ${p.maxOrderQty}` : ''} {unit}
                          </div>
                        </td>
                        <td>
                          {p.qualityGrade}
                          <div className="muted" style={{ fontSize: 11 }}>{formatTier(p.listingTier)}</div>
                        </td>
                        <td>₹{p.expectedPrice}/{unit}</td>
                        <td className="muted">{p.harvestDate ? p.harvestDate.slice(0, 10) : '-'}</td>
                        <td>
                          <span className={`badge ${p.status === 'AVAILABLE' ? 'green' : p.status === 'SOLD' ? 'red' : 'orange'}`}>
                            {p.status}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn light"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={() => {
                                setPhotoError('');
                                setPhotoModalProduce(p);
                              }}
                            >
                              <Camera size={12} /> {p.photos?.length || 0}/5
                            </button>
                            <button
                              type="button"
                              className="btn light"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={() => openSlotsModal(p)}
                            >
                              <Clock size={12} /> Slots
                            </button>
                            <button
                              type="button"
                              className="btn light"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={() => onEdit(p)}
                            >
                              <Edit2 size={12} /> {t('common.edit')}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Photo Manager Modal */}
      {photoModalProduce && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="photo-mgr-title">
          <div className="modal-box" style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <h3 id="photo-mgr-title">{t('produce.managePhotos')}: {photoModalProduce.crop}</h3>
              <button type="button" className="close-btn" aria-label="Close photo modal" onClick={() => setPhotoModalProduce(null)}>
                <X size={18} />
              </button>
            </div>

            {photoError && (
              <div className="alert-box error" role="alert" style={{ marginBottom: 12 }}>
                <span>{photoError}</span>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 10, marginBottom: 16 }}>
              {(photoModalProduce.photos || []).map(ph => (
                <div key={ph.id} style={{ border: '1px solid #dfe6e0', borderRadius: 8, padding: 6, textAlign: 'center' }}>
                  <img src={ph.thumbnailUrl || ph.publicUrl} alt="Produce" style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 6 }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                    <span className="muted" style={{ fontSize: 11 }}>{ph.isPrimary ? 'Primary' : `#${ph.sortOrder + 1}`}</span>
                    <button
                      type="button"
                      className="btn light"
                      style={{ padding: '2px 6px', fontSize: 11, color: '#ba3d2d' }}
                      disabled={photoUploading}
                      onClick={() => handleDeletePhoto(photoModalProduce.id, ph.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
              {(photoModalProduce.photos || []).length === 0 && (
                <p className="muted" style={{ gridColumn: '1 / -1' }}>No photos uploaded yet (up to 5 allowed).</p>
              )}
            </div>

            {(photoModalProduce.photos || []).length < 5 && (
              <form onSubmit={handleUploadPhotoToListing} style={{ display: 'grid', gap: 10 }}>
                <input
                  aria-label="Upload listing photo"
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={e => setNewPhotoFile(e.target.files?.[0] || null)}
                />
                <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={makePrimary} onChange={e => setMakePrimary(e.target.checked)} />
                  Set as primary cover photo
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" className="btn light" onClick={() => setPhotoModalProduce(null)}>Close</button>
                  <button type="submit" className="btn" disabled={photoUploading || !newPhotoFile}>
                    <Upload size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    {photoUploading ? 'Uploading...' : 'Upload Photo'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Pickup Slots Modal */}
      {slotModalProduce && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="slot-mgr-title">
          <div className="modal-box" style={{ maxWidth: 540 }}>
            <div className="modal-header">
              <h3 id="slot-mgr-title">Pickup Slots: {slotModalProduce.crop}</h3>
              <button type="button" className="close-btn" aria-label="Close slots modal" onClick={() => setSlotModalProduce(null)}>
                <X size={18} />
              </button>
            </div>

            {slotError && (
              <div className="alert-box error" role="alert" style={{ marginBottom: 12 }}>
                <span>{slotError}</span>
              </div>
            )}

            <div style={{ display: 'grid', gap: 8, marginBottom: 16 }}>
              {produceSlots.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>No highway pickup slots configured yet.</p>
              ) : (
                produceSlots.map(s => (
                  <div key={s.id} style={{ border: '1px solid #dfe6e0', borderRadius: 6, padding: '8px 10px', display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span>
                      {new Date(s.slotStart).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} –{' '}
                      {new Date(s.slotEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="badge blue">Booked {s.bookedCount}/{s.maxBookings}</span>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddPickupSlot} style={{ display: 'grid', gap: 10 }}>
              <div className="formgrid">
                <div className="field">
                  <label htmlFor="slot-start-input">Slot Start</label>
                  <input id="slot-start-input" type="datetime-local" required value={slotStartInput} onChange={e => setSlotStartInput(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="slot-end-input">Slot End</label>
                  <input id="slot-end-input" type="datetime-local" required value={slotEndInput} onChange={e => setSlotEndInput(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="slot-max-input">Max Traveller Bookings</label>
                  <input id="slot-max-input" type="number" min="1" max="100" required value={slotMaxBookings} onChange={e => setSlotMaxBookings(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn light" onClick={() => setSlotModalProduce(null)}>Close</button>
                <button type="submit" className="btn" disabled={slotBusy}>
                  {slotBusy ? 'Saving...' : 'Add Pickup Slot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
