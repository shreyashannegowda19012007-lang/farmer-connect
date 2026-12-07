import React, { useState, useEffect } from 'react';
import { Leaf } from 'lucide-react';
import { apiFetch, setRefreshToken, setToken } from '../lib/api';
import { User } from '../types';

export function Auth({
  enter,
  initialNotice = '',
}: {
  enter: (u: User) => void;
  initialNotice?: string;
}) {
  const [tab, setTab] = useState<'login' | 'register' | 'otp'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'FARMER' | 'BUYER' | 'FPO' | 'TRAVELLER'>('FARMER');
  const [registerAsTraveller, setRegisterAsTraveller] = useState(false);
  const [location, setLocation] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [pilotStage, setPilotStage] = useState<'CLOSED_BETA' | 'OPEN_CORRIDOR' | 'PAUSED'>('OPEN_CORRIDOR');
  const [closedBetaRequired, setClosedBetaRequired] = useState(false);
  const [phone, setPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState(initialNotice);
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch('/pilot/config?corridorCode=BLR_MYS_NH275')
      .then(res => {
        if (!active || !res?.data) return;
        const stage = res.data.corridor?.stage;
        if (stage) setPilotStage(stage);
        setClosedBetaRequired(Boolean(res.data.closedBetaInviteRequired));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab]);

  useEffect(() => {
    if (initialNotice) {
      setError(initialNotice);
    }
  }, [initialNotice]);

  const switchTab = (nextTab: 'login' | 'register' | 'otp') => {
    setTab(nextTab);
    setEmail('');
    setPassword('');
    setName('');
    setLocation('');
    setInviteCode('');
    setPhone('');
    setOtpCode('');
    setOtpSent(false);
    setError('');
    setSuccessMsg('');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) || !password) {
      setError('Please enter a valid email address and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        data: { email: trimmedEmail, password }
      });
      setToken(res.data.token);
      if (res.data.refreshToken) setRefreshToken(res.data.refreshToken);
      enter(res.data.user);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setError('Full name is required.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError('Password must be between 8 and 128 characters long.');
      return;
    }
    if (!consentAccepted) {
      setError('Please accept the DPDP Privacy Policy & Terms before creating an account.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        data: {
          email: trimmedEmail,
          password,
          name: trimmedName,
          role: registerAsTraveller ? 'TRAVELLER' : role === 'TRAVELLER' ? 'BUYER' : role,
          location: location.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
          consentVersion: 'dpdp-2026-v1',
        }
      });
      setToken(res.data.token);
      if (res.data.refreshToken) setRefreshToken(res.data.refreshToken);
      enter(res.data.user);
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!phone.trim()) {
      setError('Please enter a valid mobile number (e.g. +919876543210).');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/otp/request', {
        method: 'POST',
        data: { phone: phone.trim(), purpose: 'LOGIN' }
      });
      setOtpSent(true);
      setSuccessMsg(`OTP dispatched via ${res.data?.provider || 'mock'} provider. Valid for 5 minutes.`);
    } catch (err: any) {
      setError(err.message || 'Failed to send OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!phone.trim() || !/^\d{6}$/.test(otpCode.trim())) {
      setError('Please enter your phone number and 6-digit OTP code.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch('/auth/otp/verify', {
        method: 'POST',
        data: {
          phone: phone.trim(),
          code: otpCode.trim(),
          role,
          inviteCode: inviteCode.trim() || undefined,
          consentVersion: 'dpdp-2026-v1',
        }
      });
      setToken(res.data.token);
      if (res.data.refreshToken) setRefreshToken(res.data.refreshToken);
      enter(res.data.user);
    } catch (err: any) {
      setError(err.message || 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  };

  const autofill = (em: string) => {
    setTab('login');
    setEmail(em);
    setPassword('password123');
    setError('');
    setSuccessMsg('');
  };

  return (
    <main className="login">
      <div className="loginbox">
        <div className="brand" style={{ marginBottom: 16 }}>
          <span className="mark"><Leaf size={19} /></span>
          Farmer Connect
        </div>

        <div className="tab-group">
          <button
            type="button"
            className={`tab-btn ${tab === 'login' ? 'active' : ''}`}
            onClick={() => switchTab('login')}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'register' ? 'active' : ''}`}
            onClick={() => switchTab('register')}
          >
            Create Account
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'otp' ? 'active' : ''}`}
            onClick={() => switchTab('otp')}
          >
            Phone OTP
          </button>
        </div>

        {error && <div className="alert-box error" role="alert">{error}</div>}
        {successMsg && <div className="alert-box success" role="status">{successMsg}</div>}

        <div style={{ marginBottom: 20 }}>
          <span className="muted" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
            Demo Quick-Fill (password: password123):
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn light" onClick={() => autofill('farmer@demo.com')} style={{ fontSize: 12 }}>
              Farmer Demo
            </button>
            <button type="button" className="btn light" onClick={() => autofill('buyer@demo.com')} style={{ fontSize: 12 }}>
              Buyer Demo
            </button>
            <button type="button" className="btn light" onClick={() => autofill('admin@demo.com')} style={{ fontSize: 12 }}>
              Admin Demo
            </button>
            <button type="button" className="btn light" onClick={() => autofill('fpo@demo.com')} style={{ fontSize: 12 }}>
              FPO Demo
            </button>
            <button type="button" className="btn light" onClick={() => autofill('traveller@demo.com')} style={{ fontSize: 12 }}>
              Traveller Demo
            </button>
          </div>
        </div>

        {tab === 'login' ? (
          <form onSubmit={handleLogin} noValidate>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="auth-login-email">Email Address</label>
              <input
                id="auth-login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                placeholder="you@domain.com"
                onChange={e => setEmail(e.target.value)}
              />
            </div>
            <div className="field" style={{ marginBottom: 16 }}>
              <label htmlFor="auth-login-password">Password</label>
              <input
                id="auth-login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                placeholder="Enter your password"
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn" style={{ width: '100%', marginTop: 8 }} disabled={loading}>
              {loading ? 'Authenticating...' : 'Sign In'}
            </button>
          </form>
        ) : tab === 'register' ? (
          <form onSubmit={handleRegister} noValidate>
            {pilotStage === 'PAUSED' && (
              <div id="pilot-paused-banner" className="alert-box error" style={{ marginBottom: 12 }}>
                NH275 Pilot onboarding is temporarily paused for maintenance.
              </div>
            )}
            {pilotStage !== 'PAUSED' && closedBetaRequired && (
              <div id="pilot-closed-beta-banner" className="alert-box success" style={{ marginBottom: 12 }}>
                NH275 Closed Beta Active: A valid Beta Invite Code is required for new registrations.
              </div>
            )}
            <div className="formgrid">
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="auth-reg-name">Full Name</label>
                <input
                  id="auth-reg-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  placeholder="Ramesh Kumar"
                  onChange={e => setName(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="auth-reg-role">Role</label>
                <select
                  id="auth-reg-role"
                  value={role === 'TRAVELLER' ? 'BUYER' : role}
                  disabled={registerAsTraveller}
                  onChange={e => setRole(e.target.value as 'FARMER' | 'BUYER' | 'FPO')}
                >
                  <option value="FARMER">Farmer</option>
                  <option value="BUYER">Commercial Buyer</option>
                  <option value="FPO">Farmer Producer Org (FPO)</option>
                </select>
                <label
                  htmlFor="auth-reg-traveller-toggle"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12, fontWeight: 500, cursor: 'pointer' }}
                >
                  <input
                    id="auth-reg-traveller-toggle"
                    type="checkbox"
                    checked={registerAsTraveller}
                    onChange={e => setRegisterAsTraveller(e.target.checked)}
                  />
                  Sign up as Highway Traveller (Route-Pickup)
                </label>
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="auth-reg-location">Location</label>
                <input
                  id="auth-reg-location"
                  type="text"
                  value={location}
                  placeholder="e.g. Kolar, Karnataka"
                  onChange={e => setLocation(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginBottom: 12 }}>
                <label htmlFor="auth-reg-email">Email Address</label>
                <input
                  id="auth-reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  placeholder="name@domain.com"
                  onChange={e => setEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="auth-reg-password">Password (Minimum 8 chars)</label>
              <input
                id="auth-reg-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                placeholder="Minimum 8 characters"
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="auth-reg-invite-code">
                {closedBetaRequired ? 'Beta Invite Code (Required for Closed Beta)' : 'Beta Invite Code (Optional)'}
              </label>
              <input
                id="auth-reg-invite-code"
                type="text"
                value={inviteCode}
                placeholder="e.g. NH275-FARMER-BETA"
                onChange={e => setInviteCode(e.target.value)}
              />
            </div>
            <label
              htmlFor="auth-reg-consent"
              style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, fontSize: 12, cursor: 'pointer' }}
            >
              <input
                id="auth-reg-consent"
                type="checkbox"
                checked={consentAccepted}
                onChange={e => setConsentAccepted(e.target.checked)}
              />
              <span>I agree to Farmer Connect DPDP Privacy Policy &amp; Terms (dpdp-2026-v1)</span>
            </label>
            <button type="submit" className="btn" style={{ width: '100%', marginTop: 8 }} disabled={loading}>
              {loading ? 'Creating Account...' : 'Register'}
            </button>
          </form>
        ) : (
          <div>
            <div style={{ marginBottom: 12 }}>
              <span className="demo">SANDBOX · MOCK OTP IN DEV/TEST</span>
            </div>
            {!otpSent ? (
              <form onSubmit={handleRequestOtp} noValidate>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="auth-otp-phone">Mobile Number (+91 or 10 digits)</label>
                  <input
                    id="auth-otp-phone"
                    type="tel"
                    value={phone}
                    placeholder="+919876543210"
                    onChange={e => setPhone(e.target.value)}
                  />
                </div>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="auth-otp-role">Role (for new accounts)</label>
                  <select id="auth-otp-role" value={role} onChange={e => setRole(e.target.value as 'FARMER' | 'BUYER' | 'FPO' | 'TRAVELLER')}>
                    <option value="FARMER">Farmer</option>
                    <option value="BUYER">Commercial Buyer</option>
                    <option value="FPO">Farmer Producer Org (FPO)</option>
                    <option value="TRAVELLER">Highway Traveller (Route Pickup)</option>
                  </select>
                </div>
                <div className="field" style={{ marginBottom: 16 }}>
                  <label htmlFor="auth-otp-invite-code">
                    {closedBetaRequired ? 'Beta Invite Code (Required for New Accounts)' : 'Beta Invite Code (Optional)'}
                  </label>
                  <input
                    id="auth-otp-invite-code"
                    type="text"
                    value={inviteCode}
                    placeholder="e.g. NH275-TRAVELLER-BETA"
                    onChange={e => setInviteCode(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn" style={{ width: '100%' }} disabled={loading}>
                  {loading ? 'Sending OTP...' : 'Send 6-Digit OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} noValidate>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label htmlFor="auth-otp-code">Enter 6-Digit OTP</label>
                  <input
                    id="auth-otp-code"
                    type="text"
                    maxLength={6}
                    value={otpCode}
                    placeholder="6-digit code"
                    onChange={e => setOtpCode(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="btn" style={{ flex: 1 }} disabled={loading}>
                    {loading ? 'Verifying...' : 'Verify & Sign In'}
                  </button>
                  <button type="button" className="btn light" onClick={() => setOtpSent(false)} disabled={loading}>
                    Change Number
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
