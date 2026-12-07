import React, { useEffect, useState } from 'react';
import { Download, Lock, ShieldAlert, Trash2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface PolicyData {
  version: string;
  effectiveDate: string;
  controllerName: string;
  grievanceOfficerEmail: string;
  dpdpRights: string[];
  retentionPolicy: string;
  simulationDisclosure?: {
    paymentProvider: string;
    razorpayMode: string;
    kycProvider: string;
    mapsProvider: string;
    isLivePayments: boolean;
  };
}

export function PrivacyAccountView({
  onAccountDeleted,
}: {
  onAccountDeleted: () => Promise<void> | void;
}) {
  const [policy, setPolicy] = useState<PolicyData | null>(null);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    apiFetch('/legal/privacy-policy')
      .then(res => {
        if (active) setPolicy(res.data || null);
      })
      .catch((e: any) => {
        if (active) setError(e.message || 'Failed to load privacy policy');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleExportData = async () => {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch('/users/me/data-export');
      const formatted = JSON.stringify(res.data, null, 2);
      setExportJson(formatted);

      const blob = new Blob([formatted], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'farmer-connect-my-data-export.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setSuccess('Your DPDP personal data export has been downloaded.');
    } catch (e: any) {
      setError(e.message || 'Failed to export personal data');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (confirmText.trim() !== 'DELETE') {
      setError('Please type exact "DELETE" to permanently erase and anonymize your account.');
      return;
    }

    setBusy(true);
    try {
      await apiFetch('/users/me/delete-account', {
        method: 'POST',
        data: {
          confirmation: 'DELETE',
          reason: reason.trim() || undefined,
        },
      });
      await onAccountDeleted();
    } catch (e: any) {
      setError(e.message || 'Failed to delete account');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !policy) {
    return <p className="muted">Loading privacy & compliance controls...</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 860 }}>
      <div className="panel">
        <h2 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Lock size={20} /> Account Privacy & DPDP Controls
        </h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Exercise your rights under India&apos;s Digital Personal Data Protection (DPDP) Act 2023. Export your personal profile or permanently erase personal identifiers while preserving statutory financial audit ledgers.
        </p>

        {error && <div className="alert-box error" role="alert">{error}</div>}
        {success && <div className="alert-box success" role="status">{success}</div>}

        {policy && (
          <div style={{ marginTop: 12, fontSize: 13, lineHeight: 1.6 }}>
            <div>
              <b>Policy Version:</b> {policy.version} (Effective {policy.effectiveDate}) ·{' '}
              <b>Grievance Officer:</b> {policy.grievanceOfficerEmail}
            </div>
            <p style={{ marginTop: 6 }}>{policy.retentionPolicy}</p>
            {policy.simulationDisclosure && !policy.simulationDisclosure.isLivePayments && (
              <div style={{ marginTop: 8 }}>
                <span className="demo">
                  SIMULATION / SANDBOX ENVIRONMENT · Payments: {policy.simulationDisclosure.paymentProvider.toUpperCase()} ({policy.simulationDisclosure.razorpayMode.toUpperCase()}) · KYC: {policy.simulationDisclosure.kycProvider.toUpperCase()}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Download size={17} /> Export Personal Data (DPDP Portability)
        </h3>
        <p className="muted" style={{ fontSize: 13 }}>
          Downloads a structured JSON archive containing your profile, farms, orders, disputes, reviews, and notification preferences.
        </p>
        <button
          id="privacy-export-btn"
          type="button"
          className="btn"
          disabled={busy}
          onClick={handleExportData}
        >
          <Download size={15} /> {busy ? 'Preparing...' : 'Download My Data (JSON)'}
        </button>

        {exportJson && (
          <pre
            id="privacy-export-preview"
            style={{
              marginTop: 14,
              maxHeight: 240,
              overflow: 'auto',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 8,
              padding: 12,
              fontSize: 12,
            }}
          >
            {exportJson}
          </pre>
        )}
      </div>

      <div className="panel" style={{ borderColor: '#fecaca', background: '#fff5f5' }}>
        <h3 style={{ marginTop: 0, color: '#991b1b', display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldAlert size={18} /> Permanent Account Deletion
        </h3>
        <p style={{ fontSize: 13, color: '#7f1d1d' }}>
          Deleting your account permanently scrubs your name, email, phone number, KYC document keys, and active tokens, and immediately ends your session. Accounts with active/unsettled orders, open disputes, or pending payouts cannot be deleted until resolved.
        </p>
        <form onSubmit={handleDeleteAccount} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 460 }}>
          <div className="field">
            <label htmlFor="privacy-delete-confirm-input">Type <code>DELETE</code> to confirm permanent erasure</label>
            <input
              id="privacy-delete-confirm-input"
              type="text"
              value={confirmText}
              onChange={e => setConfirmText(e.target.value)}
              placeholder="DELETE"
            />
          </div>
          <div className="field">
            <label htmlFor="privacy-delete-reason-input">Reason (optional)</label>
            <input
              id="privacy-delete-reason-input"
              type="text"
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="No longer using the platform"
            />
          </div>
          <div>
            <button
              id="privacy-delete-submit-btn"
              type="submit"
              className="btn"
              style={{ background: '#b91c1c', borderColor: '#b91c1c' }}
              disabled={busy}
            >
              <Trash2 size={15} /> {busy ? 'Deleting...' : 'Permanently Delete My Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
