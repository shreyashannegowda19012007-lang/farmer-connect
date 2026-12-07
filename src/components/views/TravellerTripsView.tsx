import React, { useState, useEffect, useCallback } from 'react';
import { Car, CheckCircle2, Clock, MapPin, Navigation, Plus, Route, ShoppingCart, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatUnit } from '../../i18n/translations';
import {
  CorridorProduceItem,
  CorridorRouteSummary,
  PickupSlot,
  PublicCorridorItem,
  Trip,
  VehicleType,
} from '../../types';

function defaultFutureDatetimeLocal(hoursAhead = 24): string {
  const target = new Date(Date.now() + hoursAhead * 3600_000);
  const local = new Date(target.getTime() - target.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export function TravellerTripsView({
  onGoToCart,
}: {
  onGoToCart: () => void;
}) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [corridors, setCorridors] = useState<PublicCorridorItem[]>([]);
  const [selectedCorridorCode, setSelectedCorridorCode] = useState('BLR_MYS_NH275');
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
  const [corridorProduce, setCorridorProduce] = useState<CorridorProduceItem[]>([]);
  const [routeSummary, setRouteSummary] = useState<CorridorRouteSummary | null>(null);
  const [detourCacheHits, setDetourCacheHits] = useState<number>(0);

  // Per-produce slot and quantity selection state
  const [selectedSlotByProduce, setSelectedSlotByProduce] = useState<Record<string, string>>({});
  const [qtyByProduce, setQtyByProduce] = useState<Record<string, string>>({});

  // Create Trip Form State
  const [originName, setOriginName] = useState('Bengaluru');
  const [originLat, setOriginLat] = useState('12.9716');
  const [originLng, setOriginLng] = useState('77.5946');
  const [destinationName, setDestinationName] = useState('Mysuru');
  const [destinationLat, setDestinationLat] = useState('12.2958');
  const [destinationLng, setDestinationLng] = useState('76.6394');
  const [departureTime, setDepartureTime] = useState(() => defaultFutureDatetimeLocal(24));
  const [vehicleType, setVehicleType] = useState<VehicleType>('SUV');
  const [corridorRadiusKm, setCorridorRadiusKm] = useState('15');

  // Corridor Search Filters
  const [cropFilter, setCropFilter] = useState('');
  const [maxDetourFilter, setMaxDetourFilter] = useState('');
  const [verifiedOnlyFilter, setVerifiedOnlyFilter] = useState(false);
  const [sortBy, setSortBy] = useState<'recommended' | 'detour' | 'price_asc' | 'rating' | 'freshness'>('recommended');

  const [loadingTrips, setLoadingTrips] = useState(true);
  const [searching, setSearching] = useState(false);
  const [savingTrip, setSavingTrip] = useState(false);
  const [addingProduceId, setAddingProduceId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadTrips = useCallback(async () => {
    setLoadingTrips(true);
    try {
      const res = await apiFetch('/trips/mine');
      const list: Trip[] = res.data?.trips || [];
      setTrips(list);
      return list;
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load trips');
      return [];
    } finally {
      setLoadingTrips(false);
    }
  }, []);

  const searchCorridorForTrip = useCallback(
    async (
      trip: Trip,
      overrides?: { crop?: string; maxDetourMinutes?: string; verifiedOnly?: boolean; sortBy?: string }
    ) => {
      setSearching(true);
      setErrorMsg('');
      setSelectedTrip(trip);
      try {
        const params = new URLSearchParams();
        const cropVal = (overrides?.crop ?? cropFilter).trim();
        const detourVal = (overrides?.maxDetourMinutes ?? maxDetourFilter).trim();
        const verifiedVal = overrides?.verifiedOnly ?? verifiedOnlyFilter;
        const sortVal = overrides?.sortBy ?? sortBy;

        if (cropVal) params.set('crop', cropVal);
        if (detourVal) params.set('maxDetourMinutes', detourVal);
        if (verifiedVal) params.set('verifiedOnly', 'true');
        if (sortVal) params.set('sortBy', sortVal);

        const qs = params.toString();
        const res = await apiFetch(
          qs ? `/trips/${trip.id}/corridor-produce?${qs}` : `/trips/${trip.id}/corridor-produce`
        );
        const items: CorridorProduceItem[] = res.data?.produce || [];
        setCorridorProduce(items);
        setRouteSummary(res.data?.route || null);
        setDetourCacheHits(res.data?.detourCacheHits || 0);

        const nextSelectedSlots: Record<string, string> = {};
        const nextQty: Record<string, string> = {};
        for (const item of items) {
          const slots: PickupSlot[] = item.pickupSlots || [];
          const activeSlot = slots.find(s => (s.remainingCapacity ?? (s.maxBookings - s.bookedCount)) > 0);
          if (activeSlot) nextSelectedSlots[item.id] = activeSlot.id;
          nextQty[item.id] = String(item.minOrderQty && item.minOrderQty > 1 ? item.minOrderQty : 5);
        }
        setSelectedSlotByProduce(prev => ({ ...nextSelectedSlots, ...prev }));
        setQtyByProduce(prev => ({ ...nextQty, ...prev }));
      } catch (e: any) {
        setErrorMsg(e.message || 'Corridor search failed');
      } finally {
        setSearching(false);
      }
    },
    [cropFilter, maxDetourFilter, verifiedOnlyFilter, sortBy]
  );

  useEffect(() => {
    apiFetch('/corridors')
      .then(res => {
        if (Array.isArray(res.data?.corridors)) setCorridors(res.data.corridors);
      })
      .catch(() => {});

    loadTrips().then(list => {
      const active = list.find(tr => tr.status !== 'CANCELLED') || list[0];
      if (active) {
        searchCorridorForTrip(active);
      }
    });
  }, [loadTrips]); // run on mount

  const applyCorridorPreset = (code: string) => {
    setSelectedCorridorCode(code);
    const knownCoords: Record<string, { oName: string; oLat: string; oLng: string; dName: string; dLat: string; dLng: string; rad: string }> = {
      BLR_MYS_NH275: { oName: 'Bengaluru', oLat: '12.9716', oLng: '77.5946', dName: 'Mysuru', dLat: '12.2958', dLng: '76.6394', rad: '15' },
      BLR_TMK_NH48: { oName: 'Bengaluru', oLat: '12.9716', oLng: '77.5946', dName: 'Tumakuru', dLat: '13.3379', dLng: '77.1173', rad: '30' },
      PUN_MUM_EXP: { oName: 'Pune', oLat: '18.5204', oLng: '73.8567', dName: 'Mumbai', dLat: '19.0760', dLng: '72.8777', rad: '35' },
    };
    const preset = knownCoords[code];
    if (preset) {
      setOriginName(preset.oName);
      setOriginLat(preset.oLat);
      setOriginLng(preset.oLng);
      setDestinationName(preset.dName);
      setDestinationLat(preset.dLat);
      setDestinationLng(preset.dLng);
      setCorridorRadiusKm(preset.rad);
      setSuccessMsg(`${code} corridor (${preset.oName} → ${preset.dName}) preset loaded.`);
      setErrorMsg('');
      return;
    }
    const found = corridors.find(c => c.code === code);
    if (found) {
      setOriginName(found.cityOrigin);
      setDestinationName(found.cityDestination);
      setOriginLat(String(found.centerLat + 0.12));
      setOriginLng(String(found.centerLng + 0.12));
      setDestinationLat(String(found.centerLat - 0.12));
      setDestinationLng(String(found.centerLng - 0.12));
      setCorridorRadiusKm(String(Math.min(50, found.corridorRadiusKm || 25)));
      setSuccessMsg(`${code} corridor (${found.cityOrigin} → ${found.cityDestination}) preset loaded.`);
      setErrorMsg('');
    }
  };

  const fillNh275Preset = () => {
    setOriginName('Bengaluru');
    setOriginLat('12.9716');
    setOriginLng('77.5946');
    setDestinationName('Mysuru');
    setDestinationLat('12.2958');
    setDestinationLng('76.6394');
    setDepartureTime(defaultFutureDatetimeLocal(24));
    setVehicleType('SUV');
    setCorridorRadiusKm('15');
    setSuccessMsg('NH275 Bengaluru → Mysuru corridor preset loaded.');
    setErrorMsg('');
  };

  const handleCreateTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSavingTrip(true);
    try {
      const isoDeparture = new Date(departureTime).toISOString();
      const res = await apiFetch('/trips', {
        method: 'POST',
        data: {
          originName: originName.trim(),
          originLat: Number(originLat),
          originLng: Number(originLng),
          destinationName: destinationName.trim(),
          destinationLat: Number(destinationLat),
          destinationLng: Number(destinationLng),
          departureTime: isoDeparture,
          vehicleType,
          corridorRadiusKm: Number(corridorRadiusKm),
        },
      });
      const created: Trip = res.data.trip;
      setSuccessMsg(`Trip created: ${created.originName} → ${created.destinationName}`);
      await loadTrips();
      await searchCorridorForTrip(created);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to create trip');
    } finally {
      setSavingTrip(false);
    }
  };

  const handleDeleteTrip = async (tripId: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await apiFetch(`/trips/${tripId}`, { method: 'DELETE' });
      setSuccessMsg('Trip cancelled.');
      if (selectedTrip?.id === tripId) {
        setSelectedTrip(null);
        setCorridorProduce([]);
        setRouteSummary(null);
      }
      await loadTrips();
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to cancel trip');
    }
  };

  const handleAddToCart = async (item: CorridorProduceItem) => {
    setErrorMsg('');
    setSuccessMsg('');
    const qty = Number(qtyByProduce[item.id] || item.minOrderQty || 1);
    const pickupSlotId = selectedSlotByProduce[item.id] || undefined;

    setAddingProduceId(item.id);
    try {
      await apiFetch('/cart/items', {
        method: 'POST',
        data: {
          produceId: item.id,
          quantity: qty,
          pickupSlotId,
          tripId: selectedTrip?.id,
        },
      });
      setSuccessMsg(`Added ${qty} ${formatUnit(item.unit)} of ${item.crop} to Route Cart.`);
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to add item to cart');
    } finally {
      setAddingProduceId(null);
    }
  };

  return (
    <section>
      <div className="alert-box" style={{ background: '#f2f7f3', border: '1px solid #cce3d0', color: '#1e462a', marginBottom: 16 }}>
        <span>
          <b>Highway Route-Pickup Discovery:</b> Create your travel route and discover verified farms along your highway corridor with PostGIS spatial matching, pickup ETA, and detour estimates.
        </span>
      </div>

      {errorMsg && (
        <div className="alert-box error" role="alert" style={{ marginBottom: 14 }}>
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="alert-box success" role="status" style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span>{successMsg}</span>
          <button type="button" className="btn light" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onGoToCart}>
            <ShoppingCart size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Open Route Cart
          </button>
        </div>
      )}

      <div className="grid2">
        {/* Plan a New Trip */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <div>
              <h3><Navigation size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />Plan Highway Trip</h3>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>Select an active highway corridor or define custom origin, destination, vehicle, and radius.</p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                id="trip-corridor-select"
                aria-label="Highway Corridor Preset"
                value={selectedCorridorCode}
                onChange={e => applyCorridorPreset(e.target.value)}
                style={{ fontSize: 12, padding: '5px 8px' }}
              >
                {corridors.length > 0 ? (
                  corridors.map(c => (
                    <option key={c.code} value={c.code}>
                      {c.code}: {c.cityOrigin} → {c.cityDestination} ({c.activeProduceCount} lots)
                    </option>
                  ))
                ) : (
                  <>
                    <option value="BLR_MYS_NH275">BLR_MYS_NH275: Bengaluru → Mysuru</option>
                    <option value="BLR_TMK_NH48">BLR_TMK_NH48: Bengaluru → Tumakuru</option>
                  </>
                )}
              </select>
              <button type="button" className="btn light" style={{ fontSize: 12, padding: '5px 10px' }} onClick={fillNh275Preset}>
                Fill NH275 Preset
              </button>
            </div>
          </div>

          <form onSubmit={handleCreateTrip}>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="trip-origin-name">Origin City / Point</label>
                <input id="trip-origin-name" required value={originName} onChange={e => setOriginName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-dest-name">Destination City / Point</label>
                <input id="trip-dest-name" required value={destinationName} onChange={e => setDestinationName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-origin-lat">Origin Lat</label>
                <input id="trip-origin-lat" type="number" step="0.0001" required value={originLat} onChange={e => setOriginLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-origin-lng">Origin Lng</label>
                <input id="trip-origin-lng" type="number" step="0.0001" required value={originLng} onChange={e => setOriginLng(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-dest-lat">Destination Lat</label>
                <input id="trip-dest-lat" type="number" step="0.0001" required value={destinationLat} onChange={e => setDestinationLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-dest-lng">Destination Lng</label>
                <input id="trip-dest-lng" type="number" step="0.0001" required value={destinationLng} onChange={e => setDestinationLng(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-departure">Departure Time</label>
                <input id="trip-departure" type="datetime-local" required value={departureTime} onChange={e => setDepartureTime(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="trip-vehicle">Vehicle Type</label>
                <select id="trip-vehicle" value={vehicleType} onChange={e => setVehicleType(e.target.value as VehicleType)}>
                  <option value="TWO_WHEELER">Two Wheeler</option>
                  <option value="HATCHBACK">Hatchback</option>
                  <option value="SEDAN">Sedan</option>
                  <option value="SUV">SUV</option>
                  <option value="VAN">Van / MPV</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="trip-radius">Corridor Radius (1–50 km)</label>
                <input id="trip-radius" type="number" min="1" max="50" required value={corridorRadiusKm} onChange={e => setCorridorRadiusKm(e.target.value)} />
              </div>
            </div>
            <button type="submit" className="btn" style={{ marginTop: 14, width: '100%' }} disabled={savingTrip}>
              <Plus size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {savingTrip ? 'Saving Trip & Matching Route...' : 'Create Trip & Search Corridor'}
            </button>
          </form>
        </div>

        {/* My Trips List */}
        <div className="card">
          <h3><Route size={18} style={{ verticalAlign: 'middle', marginRight: 6 }} />My Trips ({trips.length})</h3>
          {loadingTrips ? (
            <p className="muted">Loading trips...</p>
          ) : trips.length === 0 ? (
            <p className="muted">No planned trips yet. Use the form on the left to add a highway route.</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {trips.map(tr => {
                const isSelected = selectedTrip?.id === tr.id;
                const km = tr.routeDistanceMeters != null ? (tr.routeDistanceMeters / 1000).toFixed(1) : '?';
                const mins = tr.routeDurationSeconds != null ? Math.round(tr.routeDurationSeconds / 60) : '?';
                return (
                  <div
                    key={tr.id}
                    style={{
                      border: isSelected ? '2px solid #1f6b43' : '1px solid #dfe6e0',
                      borderRadius: 8,
                      padding: 12,
                      background: isSelected ? '#f4faf6' : '#fff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <b>{tr.originName} → {tr.destinationName}</b>
                        <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                          <Car size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          {tr.vehicleType} · {tr.corridorRadiusKm} km corridor · ~{km} km ({mins} min)
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          Departs: {new Date(tr.departureTime).toLocaleString()}
                        </div>
                      </div>
                      <span className={`badge ${tr.status === 'ACTIVE' ? 'green' : tr.status === 'CANCELLED' ? 'red' : 'blue'}`}>{tr.status}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        onClick={() => searchCorridorForTrip(tr)}
                        disabled={searching}
                      >
                        Search Produce Along Route
                      </button>
                      {tr.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          className="btn light"
                          style={{ padding: '5px 10px', fontSize: 12, color: '#ba3d2d' }}
                          onClick={() => handleDeleteTrip(tr.id)}
                        >
                          <Trash2 size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          Cancel Trip
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Corridor Search Results */}
      {selectedTrip && (
        <div className="card" style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3>
                Produce Along Route: {selectedTrip.originName} → {selectedTrip.destinationName}
              </h3>
              {routeSummary && (
                <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
                  Directions Provider: <b>{routeSummary.provider.toUpperCase()}</b>{' '}
                  {routeSummary.isSimulation ? '(Simulated Corridor Engine)' : ''} · Route Distance:{' '}
                  <b>{(routeSummary.distanceMeters / 1000).toFixed(1)} km</b> · Est. Drive:{' '}
                  <b>{Math.round(routeSummary.durationSeconds / 60)} min</b> · Detour Cache Hits: <b>{detourCacheHits}</b>
                </p>
              )}
            </div>
            <button type="button" className="btn light" style={{ fontSize: 12 }} onClick={onGoToCart}>
              <ShoppingCart size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
              View Route Cart
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12, marginBottom: 14 }}>
            <input
              aria-label="Filter corridor produce by crop"
              type="text"
              placeholder="Crop (e.g. Banana)"
              value={cropFilter}
              onChange={e => setCropFilter(e.target.value)}
              style={{ maxWidth: 160 }}
            />
            <input
              aria-label="Max detour minutes"
              type="number"
              min="0"
              placeholder="Max detour (min)"
              value={maxDetourFilter}
              onChange={e => setMaxDetourFilter(e.target.value)}
              style={{ maxWidth: 150 }}
            />
            <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 5 }}>
              <input
                type="checkbox"
                checked={verifiedOnlyFilter}
                onChange={e => setVerifiedOnlyFilter(e.target.checked)}
              />
              Verified Farmers Only
            </label>
            <select
              id="corridor-sort-select"
              aria-label="Sort corridor produce"
              value={sortBy}
              onChange={e => {
                const next = e.target.value as any;
                setSortBy(next);
                void searchCorridorForTrip(selectedTrip, { sortBy: next });
              }}
              style={{ maxWidth: 185 }}
            >
              <option value="recommended">Sort: Recommended</option>
              <option value="detour">Sort: Lowest Detour</option>
              <option value="price_asc">Sort: Price Low-High</option>
              <option value="rating">Sort: Highest Rating</option>
              <option value="freshness">Sort: Freshest Harvest</option>
            </select>
            <button
              type="button"
              className="btn light"
              style={{ padding: '6px 12px', fontSize: 12 }}
              onClick={() => searchCorridorForTrip(selectedTrip)}
              disabled={searching}
            >
              {searching ? 'Searching...' : 'Filter Route Results'}
            </button>
          </div>

          {searching ? (
            <p className="muted">Searching corridor produce with PostGIS...</p>
          ) : corridorProduce.length === 0 ? (
            <p className="muted">No available corridor produce found within {selectedTrip.corridorRadiusKm} km of this route.</p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {corridorProduce.map(item => {
                const unit = formatUnit(item.unit);
                const slots = item.pickupSlots || [];
                const activeSlots = slots.filter(s => (s.remainingCapacity ?? (s.maxBookings - s.bookedCount)) > 0);
                return (
                  <div
                    key={item.id}
                    style={{
                      border: '1px solid #dce6de',
                      borderRadius: 10,
                      padding: 14,
                      background: '#fbfdfb',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 12,
                    }}
                  >
                    <div style={{ minWidth: 240, flex: '1 1 320px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 16 }}>{item.crop}</strong>
                        <span className="badge blue">Grade {item.qualityGrade}</span>
                        {item.supplierVerified && (
                          <span className="badge green">
                            <CheckCircle2 size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                            Verified Farmer
                          </span>
                        )}
                        <span className="badge orange">+{item.detourMinutes} min detour</span>
                        {typeof item.rankingScore === 'number' && (
                          <span className="badge green" data-testid="corridor-ranking-score">
                            Score {item.rankingScore}/100
                          </span>
                        )}
                      </div>
                      {item.explanationTags && item.explanationTags.length > 0 && (
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                          {item.explanationTags.map(tag => (
                            <span key={tag} className="badge" style={{ fontSize: 10 }}>{tag}</span>
                          ))}
                        </div>
                      )}
                      <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                        <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        {item.pickupPointName || item.location} · {item.distanceKm.toFixed(1)} km from highway
                      </div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                        Farmer: <b>{item.supplierName || 'Supplier'}</b> · Available Stock: <b>{item.availableNowQty} {unit}</b> (₹{item.expectedPrice}/{unit})
                        {item.estimatedPickupTime && (
                          <>
                            {' · '}
                            <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                            Est. Arrival: {new Date(item.estimatedPickupTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      {activeSlots.length > 0 && (
                        <select
                          aria-label={`Pickup slot for ${item.crop}`}
                          value={selectedSlotByProduce[item.id] || ''}
                          onChange={e =>
                            setSelectedSlotByProduce(prev => ({ ...prev, [item.id]: e.target.value }))
                          }
                          style={{ fontSize: 12, padding: '6px 8px', maxWidth: 210 }}
                        >
                          {activeSlots.map(s => (
                            <option key={s.id} value={s.id}>
                              {new Date(s.slotStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–
                              {new Date(s.slotEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ({s.bookedCount}/{s.maxBookings})
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        aria-label={`Quantity for ${item.crop}`}
                        type="number"
                        min={item.minOrderQty ?? 1}
                        max={item.availableNowQty}
                        step="1"
                        value={qtyByProduce[item.id] ?? '5'}
                        onChange={e => setQtyByProduce(prev => ({ ...prev, [item.id]: e.target.value }))}
                        style={{ width: 76 }}
                      />
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '7px 12px', fontSize: 12 }}
                        disabled={addingProduceId === item.id || item.availableNowQty <= 0}
                        onClick={() => handleAddToCart(item)}
                      >
                        <ShoppingCart size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        {addingProduceId === item.id ? 'Adding...' : 'Add to Route Cart'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
