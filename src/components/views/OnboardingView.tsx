import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, Clock, FileCheck, MapPin, Phone, ShieldAlert, ShieldCheck, Upload } from 'lucide-react';
import { apiFetch, apiUpload } from '../../lib/api';
import { useI18n } from '../../i18n/I18nContext';
import { FarmerOnboardingState, KycDocumentType, User } from '../../types';
import { VoiceHintButton } from '../VoiceHintButton';

function statusBadgeClass(status: string): string {
  if (status === 'VERIFIED') return 'green';
  if (status === 'PENDING') return 'orange';
  if (status === 'REJECTED') return 'red';
  return 'blue';
}

export function OnboardingView({
  user,
  onUserUpdated,
}: {
  user: User;
  onUserUpdated?: (u: User) => void;
}) {
  const { t, lang } = useI18n();
  const [onboarding, setOnboarding] = useState<FarmerOnboardingState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Step 2: Profile fields
  const [displayName, setDisplayName] = useState(user.name || '');
  const [preferredLanguage, setPreferredLanguage] = useState<'en' | 'hi' | 'kn'>(
    lang === 'hi' || lang === 'kn' ? lang : 'en'
  );
  const [village, setVillage] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('Karnataka');
  const [pincode, setPincode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  // Step 3: Farm fields
  const [farmName, setFarmName] = useState('');
  const [farmAddress, setFarmAddress] = useState('');
  const [farmLat, setFarmLat] = useState('12.5218');
  const [farmLng, setFarmLng] = useState('76.8951');

  // Step 4: KYC Document upload
  const [docType, setDocType] = useState<KycDocumentType>('AADHAAR_FRONT');
  const [docFile, setDocFile] = useState<File | null>(null);

  const loadOnboarding = useCallback(async () => {
    try {
      const res = await apiFetch('/farmers/me/onboarding');
      const data: FarmerOnboardingState = res.data.onboarding;
      setOnboarding(data);
      if (data.profile) {
        setDisplayName(data.profile.displayName || user.name || '');
        if (
          data.profile.preferredLanguage === 'en' ||
          data.profile.preferredLanguage === 'hi' ||
          data.profile.preferredLanguage === 'kn'
        ) {
          setPreferredLanguage(data.profile.preferredLanguage);
        }
        setVillage(data.profile.village || '');
        setDistrict(data.profile.district || '');
        setStateName(data.profile.state || 'Karnataka');
        setPincode(data.profile.pincode || '');
        setUpiId(data.profile.upiId || '');
        setIfscCode(data.profile.ifscCode || '');
      }
      if (onUserUpdated && data.verificationStatus !== user.verificationStatus) {
        onUserUpdated({ ...user, verificationStatus: data.verificationStatus });
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to load onboarding state');
    } finally {
      setLoading(false);
    }
  }, [onUserUpdated, user]);

  useEffect(() => {
    void loadOnboarding();
  }, [loadOnboarding]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSaving(true);
    try {
      await apiFetch('/farmers/me/profile', {
        method: 'PUT',
        data: {
          displayName,
          preferredLanguage,
          village,
          district,
          state: stateName,
          pincode,
          upiId: upiId.trim() || undefined,
          bankAccountNumber: bankAccountNumber.trim() || undefined,
          ifscCode: ifscCode.trim() || undefined,
        },
      });
      setBankAccountNumber('');
      setSuccessMsg('Farmer profile & payout details saved.');
      await loadOnboarding();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddFarm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setSaving(true);
    try {
      await apiFetch('/farmers/me/farms', {
        method: 'POST',
        data: {
          name: farmName,
          address: farmAddress,
          latitude: Number(farmLat),
          longitude: Number(farmLng),
        },
      });
      setFarmName('');
      setFarmAddress('');
      setSuccessMsg('Farm plot mapped with GPS coordinates.');
      await loadOnboarding();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadKycDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) {
      setErrorMsg('Please select a JPEG, PNG, WebP, or PDF file to upload.');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('docType', docType);
      fd.append('file', docFile);
      await apiUpload('/farmers/me/kyc/documents', fd, 'POST');
      setDocFile(null);
      setSuccessMsg('KYC document uploaded to private encrypted bucket.');
      await loadOnboarding();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitKyc = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setSaving(true);
    try {
      const res = await apiFetch('/farmers/me/kyc/submit', { method: 'POST' });
      setSuccessMsg(`KYC submitted for Admin review (${res.data?.providerMode || 'SANDBOX'} mode).`);
      await loadOnboarding();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !onboarding) {
    return (
      <section className="card">
        <p className="muted">Loading onboarding checklist...</p>
      </section>
    );
  }

  const verificationStatus = onboarding?.verificationStatus || user.verificationStatus || 'UNVERIFIED';

  return (
    <section>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: '0 0 6px' }}>{t('onboarding.title')}</h2>
            <p className="muted" style={{ margin: 0 }}>{t('onboarding.subtitle')}</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <VoiceHintButton text={`${t('onboarding.title')}. ${t('onboarding.subtitle')}`} />
            <span className={`badge ${statusBadgeClass(verificationStatus)}`} style={{ fontSize: 12, padding: '6px 10px' }}>
              {verificationStatus === 'VERIFIED' ? <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} /> : null}
              Status: {verificationStatus}
            </span>
          </div>
        </div>

        <div
          style={{
            marginTop: 14,
            padding: '10px 14px',
            borderRadius: 8,
            background: '#fffbe6',
            border: '1px solid #ffe58f',
            color: '#614700',
            fontSize: 13,
          }}
        >
          <b>{t('onboarding.sandboxBanner')}</b> · {t('onboarding.privateNotice')}
        </div>

        {verificationStatus === 'REJECTED' && onboarding?.rejectionReason && (
          <div className="alert-box error" role="alert" style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={16} />
              <span><b>KYC Rejected:</b> {onboarding.rejectionReason}</span>
            </div>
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

        {/* 4-Step Progress Summary */}
        <div className="cards" style={{ marginTop: 16 }}>
          <div className="kpi">
            <span><Phone size={13} /> Step 1 · Phone</span>
            <b>{onboarding?.phoneVerified ? 'Verified' : 'Email Auth'}</b>
            <small className="muted">{user.phone || user.email || 'Account linked'}</small>
          </div>
          <div className="kpi">
            <span><CheckCircle2 size={13} /> Step 2 · Profile</span>
            <b>{onboarding?.profileComplete ? 'Complete' : 'Incomplete'}</b>
            <small className="muted">{onboarding?.profile?.village ? `${onboarding.profile.village}, ${onboarding.profile.district}` : 'Village & payout'}</small>
          </div>
          <div className="kpi">
            <span><MapPin size={13} /> Step 3 · Farm GPS</span>
            <b>{onboarding?.farmMapped ? `${onboarding.farms.length} Mapped` : 'Required'}</b>
            <small className="muted">{onboarding?.farms?.[0]?.name || 'Map at least 1 plot'}</small>
          </div>
          <div className="kpi">
            <span><FileCheck size={13} /> Step 4 · Private KYC</span>
            <b>{onboarding?.kycDocumentsUploaded ? 'Ready' : `${onboarding?.documents.length || 0} Docs`}</b>
            <small className="muted">1 ID + 1 Bank/Land doc</small>
          </div>
        </div>
      </div>

      <div className="grid2" style={{ marginTop: 18 }}>
        {/* Step 2: Profile & Payout */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>{t('onboarding.step2Title')}</h3>
            <VoiceHintButton text={t('onboarding.step2Title')} />
          </div>
          <form onSubmit={handleSaveProfile}>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="onb-displayName">Full Name</label>
                <input id="onb-displayName" value={displayName} onChange={e => setDisplayName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="onb-prefLang">Preferred Language</label>
                <select id="onb-prefLang" value={preferredLanguage} onChange={e => setPreferredLanguage(e.target.value as 'en' | 'hi' | 'kn')}>
                  <option value="en">English (EN)</option>
                  <option value="hi">हिन्दी (HI)</option>
                  <option value="kn">ಕನ್ನಡ (KN)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="onb-village">Village / Town</label>
                <input id="onb-village" value={village} onChange={e => setVillage(e.target.value)} required placeholder="e.g. Pandavapura" />
              </div>
              <div className="field">
                <label htmlFor="onb-district">District</label>
                <input id="onb-district" value={district} onChange={e => setDistrict(e.target.value)} required placeholder="e.g. Mandya" />
              </div>
              <div className="field">
                <label htmlFor="onb-state">State</label>
                <input id="onb-state" value={stateName} onChange={e => setStateName(e.target.value)} required placeholder="e.g. Karnataka" />
              </div>
              <div className="field">
                <label htmlFor="onb-pincode">PIN Code (6 digits)</label>
                <input id="onb-pincode" value={pincode} onChange={e => setPincode(e.target.value)} pattern="\d{6}" required placeholder="571434" />
              </div>
              <div className="field">
                <label htmlFor="onb-upi">UPI ID (Optional)</label>
                <input id="onb-upi" value={upiId} onChange={e => setUpiId(e.target.value)} placeholder="farmer@upi" />
              </div>
              <div className="field">
                <label htmlFor="onb-bank">Bank A/C (Masked to last 4)</label>
                <input
                  id="onb-bank"
                  value={bankAccountNumber}
                  onChange={e => setBankAccountNumber(e.target.value)}
                  placeholder={onboarding?.profile?.bankAccountLast4 ? `****${onboarding.profile.bankAccountLast4}` : 'Enter account number'}
                />
              </div>
              <div className="field">
                <label htmlFor="onb-ifsc">IFSC Code (Optional)</label>
                <input id="onb-ifsc" value={ifscCode} onChange={e => setIfscCode(e.target.value.toUpperCase())} placeholder="SBIN0001234" />
              </div>
            </div>
            <button type="submit" className="btn" style={{ marginTop: 14 }} disabled={saving}>
              {saving ? 'Saving...' : t('onboarding.saveProfile')}
            </button>
          </form>
        </div>

        {/* Step 3: Map Farm Plot */}
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>{t('onboarding.step3Title')}</h3>
            <VoiceHintButton text={t('onboarding.step3Title')} />
          </div>
          <form onSubmit={handleAddFarm}>
            <div className="formgrid">
              <div className="field">
                <label htmlFor="onb-farmName">Farm Plot Name</label>
                <input id="onb-farmName" value={farmName} onChange={e => setFarmName(e.target.value)} required placeholder="e.g. North Irrigated Plot" />
              </div>
              <div className="field">
                <label htmlFor="onb-farmAddr">Farm Address / Landmark</label>
                <input id="onb-farmAddr" value={farmAddress} onChange={e => setFarmAddress(e.target.value)} required placeholder="Near Canal Gate 4, Mandya" />
              </div>
              <div className="field">
                <label htmlFor="onb-farmLat">Latitude</label>
                <input id="onb-farmLat" type="number" step="any" value={farmLat} onChange={e => setFarmLat(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="onb-farmLng">Longitude</label>
                <input id="onb-farmLng" type="number" step="any" value={farmLng} onChange={e => setFarmLng(e.target.value)} required />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Saving...' : t('onboarding.saveFarm')}
              </button>
              <button
                type="button"
                className="btn light"
                onClick={() => {
                  setFarmLat('12.5218');
                  setFarmLng('76.8951');
                }}
              >
                Use Mandya Demo GPS
              </button>
            </div>
          </form>

          {onboarding && onboarding.farms.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <b style={{ fontSize: 13 }}>Mapped Farms ({onboarding.farms.length})</b>
              {onboarding.farms.map(f => (
                <div key={f.id} style={{ padding: '8px 10px', marginTop: 6, background: '#f6faf7', borderRadius: 6, fontSize: 13 }}>
                  <b>{f.name}</b> — {f.address}
                  <div className="muted" style={{ fontSize: 12 }}>GPS: {f.latitude.toFixed(4)}, {f.longitude.toFixed(4)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Step 4: Upload Private KYC Documents & Submit */}
      <div className="card" style={{ marginTop: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{t('onboarding.step4Title')}</h3>
          <VoiceHintButton text={t('onboarding.step4Title')} />
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Upload at least <b>1 Identity document</b> (Aadhaar/PAN/Selfie) and <b>1 Supporting document</b> (Bank Passbook / Farm Land Proof).
        </p>

        <form onSubmit={handleUploadKycDoc} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="field" style={{ minWidth: 220 }}>
            <label htmlFor="onb-docType">Document Type</label>
            <select id="onb-docType" value={docType} onChange={e => setDocType(e.target.value as KycDocumentType)}>
              <option value="AADHAAR_FRONT">Aadhaar Card (Front)</option>
              <option value="AADHAAR_BACK">Aadhaar Card (Back)</option>
              <option value="PAN_CARD">PAN Card</option>
              <option value="BANK_PASSBOOK">Bank Passbook / Cancelled Cheque</option>
              <option value="FARM_PROOF">Land Record / RTC / Farm Proof</option>
              <option value="SELFIE">Farmer Selfie</option>
            </select>
          </div>
          <div className="field" style={{ minWidth: 240 }}>
            <label htmlFor="onb-docFile">Private Document File (PNG/JPEG/WebP/PDF, max 5MB)</label>
            <input
              id="onb-docFile"
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
              onChange={e => setDocFile(e.target.files?.[0] || null)}
            />
          </div>
          <button type="submit" className="btn light" disabled={saving || !docFile}>
            <Upload size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {t('onboarding.uploadDoc')}
          </button>
        </form>

        {onboarding && onboarding.documents.length > 0 && (
          <div className="tablewrap" style={{ marginTop: 14 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Document Type</th>
                  <th>MIME Type</th>
                  <th>Size</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {onboarding.documents.map(doc => (
                  <tr key={doc.id}>
                    <td><b>{doc.docType}</b></td>
                    <td className="muted">{doc.mimeType}</td>
                    <td className="muted">{Math.max(1, Math.round(doc.fileSizeBytes / 1024))} KB</td>
                    <td><span className={`badge ${statusBadgeClass(doc.status)}`}>{doc.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div className="muted" style={{ fontSize: 13 }}>
            {onboarding?.kycDocumentsUploaded
              ? 'All required KYC document categories are uploaded.'
              : `Checklist: Identity (${onboarding?.hasIdentityDoc ? 'Yes' : 'Missing'}), Supporting (${onboarding?.hasSupportingDoc ? 'Yes' : 'Missing'}).`}
          </div>
          <button
            type="button"
            className="btn"
            onClick={handleSubmitKyc}
            disabled={saving || !onboarding?.profileComplete || !onboarding?.farmMapped || !onboarding?.kycDocumentsUploaded}
          >
            <Clock size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            {t('onboarding.submitKyc')}
          </button>
        </div>
      </div>
    </section>
  );
}
