import React, { useState, useEffect, useCallback } from 'react';
import { Trash2, UserPlus, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../i18n/I18nContext';
import { formatUnit } from '../../i18n/translations';
import { FpoEarningsSummary, FpoMembership, Order } from '../../types';

export function FpoMembersView({ onMembersChanged }: { onMembersChanged?: () => void }) {
  const { t } = useI18n();
  const [members, setMembers] = useState<FpoMembership[]>([]);
  const [earnings, setEarnings] = useState<FpoEarningsSummary | null>(null);
  const [fpoOrders, setFpoOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Add Member Form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [location, setLocation] = useState('Mandya');
  const [canManageListings, setCanManageListings] = useState(true);
  const [canReceivePayouts, setCanReceivePayouts] = useState(false);

  const loadFpoWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, eRes, oRes] = await Promise.all([
        apiFetch('/fpo/members'),
        apiFetch('/fpo/earnings'),
        apiFetch('/fpo/orders'),
      ]);
      setMembers(mRes.data.members || []);
      setEarnings(eRes.data.earnings || null);
      setFpoOrders(oRes.data.orders || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFpoWorkspace();
  }, [loadFpoWorkspace]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      await apiFetch('/fpo/members', {
        method: 'POST',
        data: {
          name: name.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          location: location.trim() || undefined,
          canManageListings,
          canReceivePayouts,
        },
      });
      setName('');
      setPhone('');
      setEmail('');
      setSuccessMsg('Member farmer linked to FPO sub-account.');
      await loadFpoWorkspace();
      onMembersChanged?.();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDelegation = async (m: FpoMembership) => {
    setErrorMsg('');
    try {
      await apiFetch(`/fpo/members/${m.farmerUserId}`, {
        method: 'PATCH',
        data: { canManageListings: !m.canManageListings },
      });
      setSuccessMsg(`Updated listing delegation permission for ${m.farmer?.name || 'member'}.`);
      await loadFpoWorkspace();
      onMembersChanged?.();
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const handleRemoveMember = async (farmerUserId: string) => {
    setErrorMsg('');
    try {
      await apiFetch(`/fpo/members/${farmerUserId}`, { method: 'DELETE' });
      setSuccessMsg('Member removed from FPO.');
      await loadFpoWorkspace();
      onMembersChanged?.();
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  return (
    <section>
      {/* Earnings Summary KPIs */}
      <div className="cards">
        <div className="kpi">
          <span>Active Member Farmers</span>
          <b>{earnings?.memberCount ?? members.length}</b>
          <small className="muted">FPO Roster</small>
        </div>
        <div className="kpi">
          <span>Aggregated Orders</span>
          <b>{earnings?.totalActiveOrders ?? fpoOrders.length}</b>
          <small className="muted">{earnings?.deliveredOrders ?? 0} Delivered</small>
        </div>
        <div className="kpi">
          <span>Simulated Order Volume</span>
          <b>₹{(earnings?.totalOrderValueInr ?? 0).toLocaleString()}</b>
          <small className="muted">SIMULATED LEDGER</small>
        </div>
        <div className="kpi">
          <span>Simulated Escrow Released</span>
          <b>₹{((earnings?.escrowReleasedPaise ?? 0) / 100).toLocaleString()}</b>
          <small className="muted">Held: ₹{((earnings?.escrowHeldPaise ?? 0) / 100).toLocaleString()}</small>
        </div>
      </div>

      {earnings?.simulationNotice && (
        <div
          style={{
            marginTop: 14,
            padding: '8px 12px',
            borderRadius: 8,
            background: '#fffbe6',
            border: '1px solid #ffe58f',
            color: '#614700',
            fontSize: 12,
          }}
        >
          <b>SIMULATION NOTICE:</b> {earnings.simulationNotice}
        </div>
      )}

      {errorMsg && (
        <div className="alert-box error" role="alert" style={{ marginTop: 12 }}>
          <span>{errorMsg}</span>
          <button type="button" className="close-btn" onClick={() => setErrorMsg('')}>×</button>
        </div>
      )}

      {successMsg && (
        <div className="alert-box success" role="status" style={{ marginTop: 12 }}>
          <span>{successMsg}</span>
          <button type="button" className="close-btn" onClick={() => setSuccessMsg('')}>×</button>
        </div>
      )}

      <div className="grid2" style={{ marginTop: 18 }}>
        {/* Add Member Form */}
        <div className="card">
          <h3><UserPlus size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />{t('fpo.addMember')}</h3>
          <p className="muted">Register a member farmer or link an existing farmer phone/email under your FPO umbrella.</p>
          <form onSubmit={handleAddMember}>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="fpo-member-name">Farmer Full Name</label>
                <input id="fpo-member-name" value={name} onChange={e => setName(e.target.value)} required placeholder="e.g. Suresh Gowda" />
              </div>
              <div className="field">
                <label htmlFor="fpo-member-phone">Mobile Phone (+91...)</label>
                <input id="fpo-member-phone" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+919876543210" />
              </div>
              <div className="field">
                <label htmlFor="fpo-member-email">Email (Optional)</label>
                <input id="fpo-member-email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="farmer@village.in" />
              </div>
              <div className="field">
                <label htmlFor="fpo-member-loc">Village / Taluk</label>
                <input id="fpo-member-loc" value={location} onChange={e => setLocation(e.target.value)} placeholder="Mandya" />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 18, marginTop: 12, flexWrap: 'wrap', fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={canManageListings} onChange={e => setCanManageListings(e.target.checked)} />
                Allow FPO to publish listings
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={canReceivePayouts} onChange={e => setCanReceivePayouts(e.target.checked)} />
                Route simulated payouts via FPO
              </label>
            </div>
            <button type="submit" className="btn" style={{ marginTop: 14 }} disabled={submitting || (!phone.trim() && !email.trim())}>
              {submitting ? 'Adding...' : t('fpo.addMember')}
            </button>
          </form>
        </div>

        {/* Member Table */}
        <div className="card">
          <h3><Users size={17} style={{ verticalAlign: 'middle', marginRight: 6 }} />{t('fpo.title')}</h3>
          <p className="muted">{t('fpo.subtitle')}</p>
          {loading ? (
            <p className="muted">Loading members...</p>
          ) : members.length === 0 ? (
            <p className="muted">No member farmers linked yet.</p>
          ) : (
            <div className="tablewrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Farmer</th>
                    <th>KYC</th>
                    <th>Delegation</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map(m => (
                    <tr key={m.id}>
                      <td>
                        <b>{m.farmer?.name || 'Farmer'}</b>
                        <div className="muted" style={{ fontSize: 12 }}>{m.farmer?.phone || m.farmer?.email} · {m.farmer?.location || 'India'}</div>
                      </td>
                      <td>
                        <span className={`badge ${m.farmer?.verificationStatus === 'VERIFIED' ? 'green' : 'orange'}`}>
                          {m.farmer?.verificationStatus || 'UNVERIFIED'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn light"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => handleToggleDelegation(m)}
                        >
                          {m.canManageListings ? 'Listings: Allowed' : 'Listings: Off'}
                        </button>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn light"
                          aria-label={`Remove ${m.farmer?.name || 'member'}`}
                          style={{ padding: '4px 8px', fontSize: 11, color: '#ba3d2d' }}
                          onClick={() => handleRemoveMember(m.farmerUserId)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Aggregated Orders */}
      <div className="card" style={{ marginTop: 18 }}>
        <h3>FPO Aggregated Orders</h3>
        {fpoOrders.length === 0 ? (
          <p className="muted">No orders across FPO or member listings yet.</p>
        ) : (
          <div className="tablewrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Crop</th>
                  <th>Farmer</th>
                  <th>Buyer</th>
                  <th>Quantity</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {fpoOrders.map(o => (
                  <tr key={o.id}>
                    <td><b>{o.produce?.crop || 'Crop'}</b></td>
                    <td>{o.supplier?.name || 'Supplier'}</td>
                    <td>{o.buyer?.name || 'Buyer'}</td>
                    <td>{o.agreedQuantity} {formatUnit(o.produce?.unit)}</td>
                    <td>₹{(o.agreedQuantity * o.agreedPrice).toLocaleString()}</td>
                    <td><span className="badge blue">{o.status}</span></td>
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
