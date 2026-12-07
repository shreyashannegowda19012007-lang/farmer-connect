import { useState } from 'react';
import { MapPin, Navigation, RefreshCw, Truck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { LogisticsShipmentItem, Order, Role } from '../types';

export function ShipmentTrackerPanel({
  order,
  role,
  onOrderMutated,
}: {
  order: Order & { shipment?: LogisticsShipmentItem | null };
  role: Role;
  onOrderMutated?: () => Promise<void> | void;
}) {
  const [shipment, setShipment] = useState<LogisticsShipmentItem | null>(order.shipment || null);
  const [expanded, setExpanded] = useState(Boolean(order.shipment));
  const [providerChoice, setProviderChoice] = useState('MOCK');
  const [pingLat, setPingLat] = useState('12.7409');
  const [pingLng, setPingLng] = useState('77.2797');
  const [pingStatus, setPingStatus] = useState('IN_TRANSIT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  if (order.fulfillmentMode && order.fulfillmentMode !== 'B2B_DELIVERY') {
    return null;
  }

  const canManage = role === 'FARMER' || role === 'FPO' || role === 'ADMIN';
  const canDispatch =
    canManage &&
    !shipment &&
    ['CONFIRMED', 'PROCESSING', 'PICKUP'].includes(order.status);

  const loadShipment = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(`/orders/${order.id}/shipment`);
      if (res.data?.shipment) {
        setShipment(res.data.shipment);
        setExpanded(true);
      }
    } catch (e: any) {
      setError(e.message || 'Could not load shipment tracking');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatch = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await apiFetch(`/orders/${order.id}/shipment`, {
        method: 'POST',
        data: { provider: providerChoice },
      });
      if (res.data?.shipment) {
        setShipment(res.data.shipment);
        setExpanded(true);
        setInfo(`Dispatched tracking ID ${res.data.shipment.externalTrackingId}`);
      }
      await onOrderMutated?.();
    } catch (e: any) {
      setError(e.message || 'Failed to dispatch logistics shipment');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPing = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await apiFetch(`/orders/${order.id}/shipment/ping`, {
        method: 'POST',
        data: {
          latitude: Number(pingLat),
          longitude: Number(pingLng),
          speedKmh: 52,
          etaMinutes: pingStatus === 'DELIVERED' ? 0 : 28,
          status: pingStatus,
        },
      });
      if (res.data?.shipment) {
        setShipment(res.data.shipment);
        setExpanded(true);
        setInfo(`Recorded GPS ping (${Number(pingLat).toFixed(4)}, ${Number(pingLng).toFixed(4)})`);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to record GPS ping');
    } finally {
      setBusy(false);
    }
  };

  if (!canDispatch && !shipment) {
    return null;
  }

  return (
    <div
      data-testid={`shipment-panel-${order.id}`}
      style={{
        marginTop: 12,
        padding: 12,
        borderRadius: 8,
        border: '1px solid #d4e3d9',
        background: '#f6faf7',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Truck size={16} color="#1d5c3a" />
          <b style={{ fontSize: 13 }}>B2B Partner Logistics & Live GPS Tracking</b>
          {shipment ? (
            <span className={`badge ${shipment.provider === 'MOCK' ? 'amber' : 'green'}`} style={{ fontSize: 10 }}>
              {shipment.provider === 'MOCK' ? 'MOCK LOGISTICS · SIMULATED GPS' : `${shipment.provider} LIVE`}
            </span>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {canDispatch && (
            <>
              <select
                aria-label={`Logistics provider for order ${order.id}`}
                value={providerChoice}
                onChange={e => setProviderChoice(e.target.value)}
                style={{ fontSize: 12, padding: '4px 8px' }}
              >
                <option value="MOCK">MOCK (Simulated Partner)</option>
                <option value="PORTER">PORTER</option>
                <option value="DELHIVERY">DELHIVERY</option>
                <option value="SHADOWFAX">SHADOWFAX</option>
              </select>
              <button
                type="button"
                className="btn"
                style={{ fontSize: 12, padding: '5px 10px' }}
                disabled={busy}
                onClick={handleDispatch}
              >
                Dispatch Logistics Shipment
              </button>
            </>
          )}
          {shipment && (
            <button
              type="button"
              className="btn light"
              style={{ fontSize: 11, padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              disabled={busy}
              onClick={loadShipment}
            >
              <RefreshCw size={12} /> Refresh GPS Tracking
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert-box error" style={{ marginTop: 8 }}>{error}</div>}
      {info && <div className="alert-box success" style={{ marginTop: 8 }}>{info}</div>}

      {shipment && expanded && (
        <div style={{ marginTop: 10, fontSize: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, color: '#243a2d' }}>
            <span>Status: <b data-testid={`shipment-status-${order.id}`}>{shipment.status}</b></span>
            <span>AWB: <code>{shipment.awbNumber || shipment.externalTrackingId}</code></span>
            {shipment.driverName && <span>Driver: <b>{shipment.driverName}</b> ({shipment.vehicleNumber})</span>}
            {shipment.maskedDriverPhone && <span>Contact: <b>{shipment.maskedDriverPhone}</b></span>}
            {shipment.currentLat != null && shipment.currentLng != null && (
              <span data-testid={`shipment-coords-${order.id}`}>
                <MapPin size={12} style={{ verticalAlign: 'middle' }} />{' '}
                <b>{shipment.currentLat.toFixed(4)}, {shipment.currentLng.toFixed(4)}</b>
              </span>
            )}
            {shipment.etaMinutes != null && <span>ETA: <b>{shipment.etaMinutes} min</b></span>}
          </div>

          {canManage && shipment.status !== 'DELIVERED' && shipment.status !== 'CANCELLED' && (
            <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                aria-label="GPS Latitude"
                type="number"
                step="0.0001"
                value={pingLat}
                onChange={e => setPingLat(e.target.value)}
                style={{ width: 110, fontSize: 12, padding: '4px 6px' }}
              />
              <input
                aria-label="GPS Longitude"
                type="number"
                step="0.0001"
                value={pingLng}
                onChange={e => setPingLng(e.target.value)}
                style={{ width: 110, fontSize: 12, padding: '4px 6px' }}
              />
              <select
                aria-label="Shipment GPS Status"
                value={pingStatus}
                onChange={e => setPingStatus(e.target.value)}
                style={{ fontSize: 12, padding: '4px 6px' }}
              >
                <option value="PICKED_UP">PICKED_UP</option>
                <option value="IN_TRANSIT">IN_TRANSIT</option>
                <option value="OUT_FOR_DELIVERY">OUT_FOR_DELIVERY</option>
                <option value="DELIVERED">DELIVERED</option>
              </select>
              <button
                type="button"
                className="btn light"
                style={{ fontSize: 11, padding: '4px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                disabled={busy}
                onClick={handleRecordPing}
              >
                <Navigation size={12} /> Record GPS Ping
              </button>
            </div>
          )}

          {shipment.pings && shipment.pings.length > 0 && (
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed #c8dacd' }}>
              <span className="muted" style={{ fontSize: 11 }}>
                Tracking Pings ({shipment.pings.length}):{' '}
                {shipment.pings
                  .slice(-3)
                  .map(p => `${p.status} @ ${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`)
                  .join(' -> ')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
