import { useState, useEffect, useCallback } from 'react';
import { Check, Eye, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../../i18n/I18nContext';
import { AdminKycQueueItem } from '../../types';

export function AdminKycView() {
  const { t } = useI18n();
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'VERIFIED' | 'REJECTED' | 'UNVERIFIED' | 'ALL'>('PENDING');
  const [queue, setQueue] = useState<AdminKycQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [previewDoc, setPreviewDoc] = useState<{
    farmerName: string;
    docType: string;
    mimeType: string;
    signedUrl: string;
    expiresInSeconds: number;
  } | null>(null);

  const [rejectTarget, setRejectTarget] = useState<AdminKycQueueItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qs = statusFilter === 'ALL' ? '' : `?status=${statusFilter}`;
      const res = await apiFetch(`/admin/kyc/queue${qs}`);
      setQueue(res.data.queue || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchQueue();
  }, [fetchQueue]);

  const handleInspectDoc = async (farmer: AdminKycQueueItem, docId: string) => {
    setErrorMsg('');
    try {
      const res = await apiFetch(`/admin/kyc/${farmer.id}/documents/${docId}/url`);
      setPreviewDoc({
        farmerName: farmer.name,
        docType: res.data.docType,
        mimeType: res.data.mimeType,
        signedUrl: res.data.signedUrl,
        expiresInSeconds: res.data.expiresInSeconds,
      });
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const handleApprove = async (farmerId: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    setActingId(farmerId);
    try {
      await apiFetch(`/admin/kyc/${farmerId}/approve`, { method: 'POST' });
      setSuccessMsg('Farmer KYC approved and verification status updated to VERIFIED.');
      await fetchQueue();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setActingId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !rejectReason.trim()) return;
    setErrorMsg('');
    setSuccessMsg('');
    setActingId(rejectTarget.id);
    try {
      await apiFetch(`/admin/kyc/${rejectTarget.id}/reject`, {
        method: 'POST',
        data: { reason: rejectReason.trim() },
      });
      setSuccessMsg(`KYC rejected for ${rejectTarget.name}. Rejection reason logged in AuditLog.`);
      setRejectTarget(null);
      setRejectReason('');
      await fetchQueue();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setActingId(null);
    }
  };

  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: '0 0 4px' }}>{t('adminKyc.title')}</h2>
            <p className="muted" style={{ margin: 0 }}>{t('adminKyc.subtitle')}</p>
          </div>
          <span className="demo">SANDBOX KYC · PRIVATE SIGNED URLS (5m TTL)</span>
        </div>

        <div className="filter-bar" style={{ marginTop: 14 }}>
          {(['PENDING', 'REJECTED', 'VERIFIED', 'UNVERIFIED', 'ALL'] as const).map(st => (
            <button
              key={st}
              type="button"
              className={`btn ${statusFilter === st ? '' : 'light'}`}
              style={{ padding: '6px 12px', fontSize: 12 }}
              onClick={() => setStatusFilter(st)}
            >
              {st}
            </button>
          ))}
        </div>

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

        {loading ? (
          <p className="muted" style={{ marginTop: 18 }}>Loading farmer KYC applications...</p>
        ) : queue.length === 0 ? (
          <p className="muted" style={{ marginTop: 18 }}>No farmers currently in {statusFilter} KYC queue.</p>
        ) : (
          <div style={{ display: 'grid', gap: 14, marginTop: 16 }}>
            {queue.map(farmer => {
              const docs = farmer.farmerProfile?.documents || [];
              const prof = farmer.farmerProfile;
              return (
                <div key={farmer.id} className="kyc-farmer-card" style={{ border: '1px solid #e4ebe5', borderRadius: 10, padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h4 style={{ margin: 0, fontSize: 17 }}>{farmer.name}</h4>
                        <span className={`badge ${farmer.verificationStatus === 'VERIFIED' ? 'green' : farmer.verificationStatus === 'PENDING' ? 'orange' : farmer.verificationStatus === 'REJECTED' ? 'red' : 'blue'}`}>
                          {farmer.verificationStatus}
                        </span>
                      </div>
                      <p className="muted" style={{ margin: '4px 0', fontSize: 13 }}>
                        {farmer.email || farmer.phone || 'No contact'} · {prof ? `${prof.village}, ${prof.district}, ${prof.state} (${prof.pincode})` : farmer.location || 'Location missing'}
                      </p>
                      {prof?.upiId || prof?.bankAccountLast4 ? (
                        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                          Payout: {prof.upiId ? `UPI ${prof.upiId}` : ''} {prof.bankAccountLast4 ? `· Bank ****${prof.bankAccountLast4}` : ''} {prof.kycProviderRef ? `· Ref: ${prof.kycProviderRef}` : ''}
                        </p>
                      ) : null}
                      {prof?.kycRejectionReason && (
                        <p style={{ margin: '6px 0 0', color: '#a8071a', fontSize: 12 }}>
                          Previous rejection reason: {prof.kycRejectionReason}
                        </p>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {farmer.verificationStatus !== 'VERIFIED' && (
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '7px 12px', fontSize: 12 }}
                          disabled={actingId === farmer.id}
                          onClick={() => handleApprove(farmer.id)}
                        >
                          <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          {t('adminKyc.approve')}
                        </button>
                      )}
                      {farmer.verificationStatus !== 'REJECTED' && (
                        <button
                          type="button"
                          className="btn light"
                          style={{ padding: '7px 12px', fontSize: 12, color: '#a8071a' }}
                          disabled={actingId === farmer.id}
                          onClick={() => {
                            setRejectTarget(farmer);
                            setRejectReason('');
                          }}
                        >
                          <X size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          {t('adminKyc.reject')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Documents */}
                  <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {docs.length === 0 ? (
                      <span className="muted" style={{ fontSize: 12 }}>No KYC documents uploaded yet.</span>
                    ) : (
                      docs.map(doc => (
                        <button
                          key={doc.id}
                          type="button"
                          className="btn light"
                          style={{ padding: '5px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                          onClick={() => handleInspectDoc(farmer, doc.id)}
                        >
                          <Eye size={13} />
                          <span>{doc.docType}</span>
                          <span className="badge blue" style={{ fontSize: 10 }}>{doc.status}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Private Signed Document Modal */}
      {previewDoc && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="kyc-preview-title">
          <div className="modal-box" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <h3 id="kyc-preview-title">Private KYC Preview: {previewDoc.farmerName} ({previewDoc.docType})</h3>
              <button type="button" className="close-btn" aria-label="Close document preview" onClick={() => setPreviewDoc(null)}>×</button>
            </div>
            <p className="muted" style={{ marginTop: -8, fontSize: 12 }}>
              Expires in {previewDoc.expiresInSeconds}s · Access recorded in AuditLog (`KYC_DOCUMENT_VIEWED`).
            </p>
            <div style={{ border: '1px solid #d9e2dc', borderRadius: 8, padding: 10, background: '#f8faf8', textAlign: 'center' }}>
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe title="KYC PDF Preview" src={previewDoc.signedUrl} style={{ width: '100%', height: 360, border: 0 }} />
              ) : (
                <img
                  src={previewDoc.signedUrl}
                  alt={`${previewDoc.farmerName} ${previewDoc.docType}`}
                  style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 6 }}
                />
              )}
            </div>
            <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <a href={previewDoc.signedUrl} target="_blank" rel="noreferrer" className="btn light" style={{ textDecoration: 'none', fontSize: 12 }}>
                Open Signed URL
              </a>
              <button type="button" className="btn" onClick={() => setPreviewDoc(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="kyc-reject-title">
          <div className="modal-box">
            <div className="modal-header">
              <h3 id="kyc-reject-title">Reject KYC: {rejectTarget.name}</h3>
              <button type="button" className="close-btn" onClick={() => setRejectTarget(null)}>×</button>
            </div>
            <form onSubmit={handleRejectSubmit}>
              <div className="field">
                <label htmlFor="kyc-reject-reason">Rejection Reason (shown to farmer)</label>
                <input
                  id="kyc-reject-reason"
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  placeholder="e.g. Aadhaar photo is blurry, please re-upload"
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn light" onClick={() => setRejectTarget(null)}>Cancel</button>
                <button type="submit" className="btn" style={{ background: '#ba3d2d' }} disabled={!rejectReason.trim() || actingId === rejectTarget.id}>
                  <Check size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
