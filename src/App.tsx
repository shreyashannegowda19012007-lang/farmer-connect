import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import {
  BarChart3, Box, Check, ClipboardList, Cpu, FileText, Landmark, Leaf, LifeBuoy,
  LineChart, Lock, LogOut, Menu, Navigation, Repeat, Rocket, ScanLine, ShieldAlert, ShoppingCart,
  Sprout, Users, X, AlertCircle, ShieldCheck, UserCheck
} from 'lucide-react';
import { apiFetch, apiUpload, clearRefreshToken, clearToken, getToken, logoutSession, setUnauthorizedHandler } from './lib/api';
import { useI18n } from './i18n/I18nContext';
import { LANG_LABELS, SupportedLang } from './i18n/translations';
import { User, Role, Produce, Requirement, Order, EscrowEntry, MatchItem, ProduceUnit, ListingTier } from './types';

import { Landing } from './components/Landing';
import { Auth } from './components/Auth';
import { ChatAssistant } from './components/ChatAssistant';
import { EditProduceModal } from './components/EditProduceModal';
import { DirectOrderModal } from './components/DirectOrderModal';
import { ConfirmModal } from './components/ConfirmModal';

import { DashboardView } from './components/views/DashboardView';
import { ProduceView } from './components/views/ProduceView';
import { FindProduceView, ProduceFilterValues } from './components/views/FindProduceView';
import { MatchesView } from './components/views/MatchesView';
import { OrdersView } from './components/views/OrdersView';
import { EscrowLedgerView } from './components/views/EscrowLedgerView';
import { ForecastView } from './components/views/ForecastView';
import { PriceView } from './components/views/PriceView';
import { QualityView } from './components/views/QualityView';
import { OnboardingView } from './components/views/OnboardingView';
import { AdminKycView } from './components/views/AdminKycView';
import { FpoMembersView } from './components/views/FpoMembersView';
import { TravellerTripsView } from './components/views/TravellerTripsView';
import { TravellerCartView } from './components/views/TravellerCartView';
import { AdminSettlementsView } from './components/views/AdminSettlementsView';
import { InvoicesAndPayoutsView } from './components/views/InvoicesAndPayoutsView';
import { SupportView } from './components/views/SupportView';
import { AdminOpsConsoleView } from './components/views/AdminOpsConsoleView';
import { AdminPilotView } from './components/views/AdminPilotView';
import { AdminAnalyticsView } from './components/views/AdminAnalyticsView';
import { AdminScaleView } from './components/views/AdminScaleView';
import { B2bContractsView } from './components/views/B2bContractsView';
import { PrivacyAccountView } from './components/views/PrivacyAccountView';
import { NotificationBell } from './components/NotificationBell';

interface NavItem {
  key: string;
  label: string;
  path: string;
}

const NAV_BY_ROLE: Record<Role, NavItem[]> = {
  FARMER: [
    { key: 'nav.dashboard', label: 'Dashboard', path: '/dashboard' },
    { key: 'nav.onboarding', label: 'Verification & KYC', path: '/onboarding' },
    { key: 'nav.myProduce', label: 'My Produce', path: '/produce' },
    { key: 'nav.matches', label: 'Market Demand (Matches)', path: '/matches' },
    { key: 'nav.b2bContracts', label: 'B2B Standing Orders', path: '/b2b/contracts' },
    { key: 'nav.orders', label: 'Orders & Tracking', path: '/orders' },
    { key: 'nav.invoices', label: 'Invoices & Payouts', path: '/invoices' },
    { key: 'nav.support', label: 'Disputes & Support', path: '/support' },
    { key: 'nav.forecast', label: 'AI Forecast', path: '/forecast' },
    { key: 'nav.price', label: 'Price Intelligence', path: '/price' },
    { key: 'nav.quality', label: 'Quality Check', path: '/quality' },
    { key: 'nav.privacyAccount', label: 'Account & Privacy', path: '/account/privacy' },
  ],
  FPO: [
    { key: 'nav.dashboard', label: 'Dashboard', path: '/dashboard' },
    { key: 'nav.onboarding', label: 'Verification & KYC', path: '/onboarding' },
    { key: 'nav.fpoMembers', label: 'FPO Members & Payouts', path: '/fpo/members' },
    { key: 'nav.myProduce', label: 'My Produce', path: '/produce' },
    { key: 'nav.matches', label: 'Market Demand (Matches)', path: '/matches' },
    { key: 'nav.b2bContracts', label: 'B2B Standing Orders', path: '/b2b/contracts' },
    { key: 'nav.orders', label: 'Orders & Tracking', path: '/orders' },
    { key: 'nav.invoices', label: 'Invoices & Payouts', path: '/invoices' },
    { key: 'nav.support', label: 'Disputes & Support', path: '/support' },
    { key: 'nav.forecast', label: 'AI Forecast', path: '/forecast' },
    { key: 'nav.price', label: 'Price Intelligence', path: '/price' },
    { key: 'nav.quality', label: 'Quality Check', path: '/quality' },
    { key: 'nav.privacyAccount', label: 'Account & Privacy', path: '/account/privacy' },
  ],
  BUYER: [
    { key: 'nav.dashboard', label: 'Dashboard', path: '/dashboard' },
    { key: 'nav.findProduce', label: 'Find Produce', path: '/find-produce' },
    { key: 'nav.reqMatches', label: 'Requirements & Matches', path: '/matches' },
    { key: 'nav.b2bContracts', label: 'B2B Standing Orders', path: '/b2b/contracts' },
    { key: 'nav.orders', label: 'Orders & Tracking', path: '/orders' },
    { key: 'nav.invoices', label: 'Invoices & Payouts', path: '/invoices' },
    { key: 'nav.support', label: 'Disputes & Support', path: '/support' },
    { key: 'nav.price', label: 'Price Intelligence', path: '/price' },
    { key: 'nav.privacyAccount', label: 'Account & Privacy', path: '/account/privacy' },
  ],
  ADMIN: [
    { key: 'nav.dashboard', label: 'Dashboard', path: '/dashboard' },
    { key: 'nav.allOrders', label: 'All Orders', path: '/orders' },
    { key: 'nav.adminMatches', label: 'Matches', path: '/matches' },
    { key: 'nav.escrow', label: 'Escrow Ledger', path: '/escrow' },
    { key: 'nav.adminSettlements', label: 'Settlements & Reconciliation', path: '/admin/settlements' },
    { key: 'nav.invoices', label: 'Invoices & Payouts', path: '/invoices' },
    { key: 'nav.adminKyc', label: 'Farmer KYC Queue', path: '/admin/kyc' },
    { key: 'nav.adminOps', label: 'Operations Console', path: '/admin/ops' },
    { key: 'nav.adminPilot', label: 'Pilot Launch Command', path: '/admin/pilot' },
    { key: 'nav.adminAnalytics', label: 'AI & Data Analytics', path: '/admin/analytics' },
    { key: 'nav.adminScale', label: 'Scale & FinOps', path: '/admin/scale' },
    { key: 'nav.b2bContracts', label: 'B2B Standing Orders', path: '/b2b/contracts' },
    { key: 'nav.support', label: 'Disputes & Support', path: '/support' },
    { key: 'nav.adminForecast', label: 'Demand & Forecast', path: '/forecast' },
    { key: 'nav.price', label: 'Price Intelligence', path: '/price' },
    { key: 'nav.quality', label: 'Quality Check', path: '/quality' },
  ],
  TRAVELLER: [
    { key: 'nav.dashboard', label: 'Dashboard', path: '/dashboard' },
    { key: 'nav.trips', label: 'My Trips & Route Search', path: '/trips' },
    { key: 'nav.cart', label: 'Route Cart & Booking', path: '/cart' },
    { key: 'nav.orders', label: 'Orders & Tracking', path: '/orders' },
    { key: 'nav.invoices', label: 'Invoices & Payouts', path: '/invoices' },
    { key: 'nav.support', label: 'Disputes & Support', path: '/support' },
    { key: 'nav.privacyAccount', label: 'Account & Privacy', path: '/account/privacy' },
  ],
};

const icons: Record<string, typeof Box> = {
  '/dashboard': BarChart3,
  '/onboarding': UserCheck,
  '/fpo/members': Users,
  '/trips': Navigation,
  '/cart': ShoppingCart,
  '/produce': Sprout,
  '/find-produce': ShoppingCart,
  '/matches': Users,
  '/orders': ClipboardList,
  '/escrow': ShieldCheck,
  '/admin/settlements': Landmark,
  '/admin/ops': ShieldAlert,
  '/admin/pilot': Rocket,
  '/admin/analytics': BarChart3,
  '/admin/scale': Cpu,
  '/b2b/contracts': Repeat,
  '/account/privacy': Lock,
  '/support': LifeBuoy,
  '/invoices': FileText,
  '/admin/kyc': ShieldCheck,
  '/forecast': LineChart,
  '/quality': ScanLine,
  '/price': LineChart,
};

function RoleRoute({
  userRole,
  allowedRoles,
  children,
}: {
  userRole: Role;
  allowedRoles: Role[];
  children: React.ReactElement;
}) {
  if (!allowedRoles.includes(userRole)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

function DashboardShell({
  user,
  logout,
  onUserUpdated,
  onAccountDeleted,
}: {
  user: User;
  logout: () => void;
  onUserUpdated: (u: User) => void;
  onAccountDeleted: () => void;
}) {
  const role: Role = user.role;
  const navigate = useNavigate();
  const location = useLocation();
  const { lang, setLang, t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems = NAV_BY_ROLE[role] || NAV_BY_ROLE.FARMER;
  const activeNav = navItems.find(item => item.path === location.pathname);
  const title =
    !activeNav || activeNav.path === '/dashboard'
      ? `${role} ${t('nav.dashboard')}`
      : t(activeNav.key, activeNav.label);

  // Global UI State
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Data States
  const [myProduce, setMyProduce] = useState<Produce[]>([]);
  const [allProduce, setAllProduce] = useState<Produce[]>([]);
  const [myReqs, setMyReqs] = useState<Requirement[]>([]);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [escrowEntries, setEscrowEntries] = useState<EscrowEntry[]>([]);

  // Modals & Confirmations
  const [editingProduce, setEditingProduce] = useState<Produce | null>(null);
  const [buyingProduce, setBuyingProduce] = useState<Produce | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  const produceReqIdRef = useRef(0);

  // Fetch Helpers
  const fetchProduceMine = useCallback(async () => {
    try {
      const res = await apiFetch('/produce/mine');
      setMyProduce(res.data.produce || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  }, []);

  const fetchProduceAll = useCallback(async (filters?: ProduceFilterValues) => {
    const reqId = ++produceReqIdRef.current;
    try {
      const params = new URLSearchParams();
      if (filters) {
        if (filters.crop.trim()) params.set('crop', filters.crop.trim());
        if (filters.location.trim()) params.set('location', filters.location.trim());
        if (filters.grade && filters.grade !== 'ALL') params.set('grade', filters.grade);
        if (filters.minQuantity.trim()) params.set('minQuantity', filters.minQuantity.trim());
        if (filters.maxPrice.trim()) params.set('maxPrice', filters.maxPrice.trim());
        if (filters.harvestDate) params.set('harvestDate', filters.harvestDate);
        if (filters.listingTier && filters.listingTier !== 'ALL') params.set('listingTier', filters.listingTier);
        if (filters.unit && filters.unit !== 'ALL') params.set('unit', filters.unit);
        if (filters.verifiedOnly) params.set('verifiedOnly', 'true');
        if (filters.availableNow) params.set('availableNow', 'true');
      }
      const qs = params.toString();
      const res = await apiFetch(qs ? `/produce?${qs}` : '/produce');
      if (reqId === produceReqIdRef.current) {
        setAllProduce(res.data.produce || []);
      }
    } catch (e: any) {
      if (reqId === produceReqIdRef.current) {
        setErrorMsg(e.message);
      }
    }
  }, []);

  const fetchReqsMine = useCallback(async () => {
    try {
      const res = await apiFetch('/requirements/mine');
      setMyReqs(res.data.requirements || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  }, []);

  const fetchMatches = useCallback(async () => {
    try {
      const res = await apiFetch('/matches');
      setMatches(res.data.matches || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const endpoint = role === 'ADMIN' ? '/orders' : '/orders/mine';
      const res = await apiFetch(endpoint);
      setOrders(res.data.orders || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  }, [role]);

  const fetchEscrowLedger = useCallback(async () => {
    try {
      const res = await apiFetch('/escrow');
      setEscrowEntries(res.data.escrowEntries || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  }, []);

  // Load role-relevant data once on mount/role change
  useEffect(() => {
    if (role === 'FARMER' || role === 'FPO') {
      fetchProduceMine();
      fetchOrders();
      fetchMatches();
    } else if (role === 'BUYER') {
      fetchProduceAll();
      fetchReqsMine();
      fetchOrders();
      fetchMatches();
    } else if (role === 'TRAVELLER') {
      fetchOrders();
    } else if (role === 'ADMIN') {
      fetchOrders();
      fetchEscrowLedger();
      fetchProduceAll();
      fetchMatches();
    }
  }, [role, fetchProduceMine, fetchProduceAll, fetchReqsMine, fetchMatches, fetchOrders, fetchEscrowLedger]);

  const navigateTo = (path: string, preserveBanner = false) => {
    if (!preserveBanner) {
      setErrorMsg('');
      setSuccessMsg('');
    }
    setMenuOpen(false);
    navigate(path);
  };

  // Handlers
  const handleProduceSubmit = async (e: React.FormEvent<HTMLFormElement>, initialPhotoFiles?: File[]) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const fd = new FormData(e.currentTarget);
    const minOrderRaw = String(fd.get('minOrderQty') || '').trim();
    const maxOrderRaw = String(fd.get('maxOrderQty') || '').trim();
    const availFromRaw = String(fd.get('availableFrom') || '').trim();
    const availUntilRaw = String(fd.get('availableUntil') || '').trim();
    const pickupPointRaw = String(fd.get('pickupPointName') || '').trim();
    const pickupInstRaw = String(fd.get('pickupInstructions') || '').trim();
    const forFarmerRaw = String(fd.get('forFarmerUserId') || '').trim();

    const body = {
      crop: String(fd.get('crop') || ''),
      quantity: Number(fd.get('qty')),
      harvestDate: String(fd.get('harvest') || ''),
      location: String(fd.get('loc') || ''),
      qualityGrade: String(fd.get('qual') || ''),
      expectedPrice: Number(fd.get('price')),
      unit: (String(fd.get('unit') || 'KG') as ProduceUnit),
      listingTier: (String(fd.get('listingTier') || 'BOTH') as ListingTier),
      minOrderQty: minOrderRaw ? Number(minOrderRaw) : 1,
      maxOrderQty: maxOrderRaw ? Number(maxOrderRaw) : undefined,
      availableFrom: availFromRaw || undefined,
      availableUntil: availUntilRaw || undefined,
      pickupPointName: pickupPointRaw || undefined,
      pickupInstructions: pickupInstRaw || undefined,
      forFarmerUserId: forFarmerRaw || undefined,
    };
    const formEl = e.currentTarget;
    try {
      setLoading(true);
      const created = await apiFetch('/produce', { method: 'POST', data: body });
      const createdId: string | undefined = created?.data?.produce?.id;
      if (createdId && initialPhotoFiles && initialPhotoFiles.length > 0) {
        for (let i = 0; i < Math.min(5, initialPhotoFiles.length); i++) {
          const photoFd = new FormData();
          photoFd.append('file', initialPhotoFiles[i]);
          photoFd.append('isPrimary', i === 0 ? 'true' : 'false');
          await apiUpload(`/media/produce/${createdId}/photos`, photoFd, 'POST');
        }
      }
      formEl.reset();
      setSuccessMsg('Produce listing added successfully!');
      await Promise.all([fetchProduceMine(), fetchMatches()]);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateProduce = async (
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
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      setLoading(true);
      await apiFetch(`/produce/${id}`, { method: 'PATCH', data });
      setSuccessMsg('Produce updated successfully!');
      setEditingProduce(null);
      await Promise.all([fetchProduceMine(), fetchMatches()]);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteProduce = (produceId: string) => {
    setPendingConfirm({
      title: 'Delete Produce Listing',
      message: 'Are you sure you want to delete this produce listing? This action cannot be undone.',
      confirmLabel: 'Delete Listing',
      action: async () => {
        setErrorMsg('');
        setSuccessMsg('');
        try {
          setLoading(true);
          await apiFetch(`/produce/${produceId}`, { method: 'DELETE' });
          setSuccessMsg('Produce listing deleted.');
          await Promise.all([fetchProduceMine(), fetchMatches()]);
        } catch (e: any) {
          setErrorMsg(e.message);
        } finally {
          setLoading(false);
          setPendingConfirm(null);
        }
      }
    });
  };

  const handleReqSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const fd = new FormData(e.currentTarget);
    const body = {
      crop: String(fd.get('crop') || ''),
      quantity: Number(fd.get('qty')),
      qualityGrade: String(fd.get('qual') || ''),
      deliveryLocation: String(fd.get('deliv') || '')
    };
    const formEl = e.currentTarget;
    try {
      setLoading(true);
      await apiFetch('/requirements', { method: 'POST', data: body });
      formEl.reset();
      setSuccessMsg('Requirement posted! Matching produce updated.');
      await Promise.all([fetchReqsMine(), fetchMatches()]);
      navigateTo('/matches', true);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePlaceOrder = async (produceId: string, requirementId: string | null, quantity: number) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      setLoading(true);
      await apiFetch('/orders', {
        method: 'POST',
        data: {
          produceId,
          requirementId: requirementId || undefined,
          quantity
        }
      });
      setSuccessMsg(`Order placed successfully for ${quantity} kg!`);
      setBuyingProduce(null);
      await Promise.all([fetchOrders(), fetchProduceAll(), fetchReqsMine(), fetchMatches()]);
      navigateTo('/orders', true);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAdvanceStatus = async (orderId: string, currentStatus: string, targetStatus?: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    const nextStatus: Record<string, string> = {
      PENDING: 'CONFIRMED',
      CONFIRMED: 'PROCESSING',
      PROCESSING: 'PICKUP',
      PICKUP: 'IN_TRANSIT',
      IN_TRANSIT: 'DELIVERED'
    };
    const status = targetStatus || nextStatus[currentStatus];
    if (!status) return;
    try {
      setLoading(true);
      await apiFetch(`/orders/${orderId}/status`, { method: 'PATCH', data: { status } });
      setSuccessMsg(`Order advanced to ${status}`);
      await fetchOrders();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelOrder = (orderId: string) => {
    setPendingConfirm({
      title: 'Cancel Order',
      message: 'Are you sure you want to cancel this order? Inventory will be restocked and any locked escrow will be refunded.',
      confirmLabel: 'Cancel Order',
      action: async () => {
        setErrorMsg('');
        setSuccessMsg('');
        try {
          setLoading(true);
          await apiFetch(`/orders/${orderId}/status`, { method: 'PATCH', data: { status: 'CANCELLED' } });
          setSuccessMsg('Order cancelled, inventory restocked, and payments/escrow settled.');
          await Promise.all([
            fetchOrders(),
            role === 'ADMIN' ? Promise.all([fetchEscrowLedger(), fetchProduceAll()]) : Promise.resolve(),
            role === 'BUYER'
              ? Promise.all([fetchProduceAll(), fetchReqsMine(), fetchMatches()])
              : role === 'FARMER' || role === 'FPO'
                ? fetchProduceMine()
                : Promise.resolve(),
          ]);
        } catch (e: any) {
          setErrorMsg(e.message);
        } finally {
          setLoading(false);
          setPendingConfirm(null);
        }
      }
    });
  };

  const dashboardElement = (
    <DashboardView
      role={role}
      verificationStatus={user.verificationStatus}
      myProduce={myProduce}
      allProduce={allProduce}
      myReqs={myReqs}
      matches={matches}
      orders={orders}
      escrowEntries={escrowEntries}
      onOpenOnboarding={() => navigateTo('/onboarding')}
    />
  );

  return (
    <div className="shell">
      {/* Sidebar Navigation */}
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="mark"><Leaf size={18} /></span>
            Farmer Connect
          </div>
          <button type="button" className="mobile-close" aria-label="Close navigation menu" onClick={() => setMenuOpen(false)}>
            <X size={20} />
          </button>
        </div>

        <nav aria-label="Main navigation">
          {navItems.map(item => {
            const Icon = icons[item.path] || Box;
            const isActive = location.pathname === item.path;
            return (
              <button
                key={item.path}
                type="button"
                className={`sideitem ${isActive ? 'active' : ''}`}
                onClick={() => navigateTo(item.path)}
              >
                <Icon size={17} />
                <span>{t(item.key, item.label)}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {menuOpen && <div className="sidebar-overlay" onClick={() => setMenuOpen(false)} />}

      {/* Main Content Viewport */}
      <main className="content">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" className="mobile-menu" aria-label="Open navigation menu" onClick={() => setMenuOpen(true)}>
              <Menu size={20} />
            </button>
            <div>
              <h1>{title}</h1>
              <span className="muted">
                {user.name} ({user.email || user.phone || 'Verified'}) · <span className="badge green" style={{ fontSize: 10 }}>{user.role}</span>
                {user.verificationStatus && (user.role === 'FARMER' || user.role === 'FPO') && (
                  <>
                    {' '}·{' '}
                    <span className={`badge ${user.verificationStatus === 'VERIFIED' ? 'green' : user.verificationStatus === 'REJECTED' ? 'red' : 'orange'}`} style={{ fontSize: 10 }}>
                      {user.verificationStatus}
                    </span>
                  </>
                )}
              </span>
            </div>
          </div>
          <div className="topright" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <NotificationBell userId={user.id} />
            <select
              aria-label="Language"
              value={lang}
              onChange={e => setLang(e.target.value as SupportedLang)}
              style={{
                padding: '6px 8px',
                borderRadius: 8,
                border: '1px solid #d5dfd7',
                fontSize: 12,
                background: '#fff',
              }}
            >
              {(Object.keys(LANG_LABELS) as SupportedLang[]).map(code => (
                <option key={code} value={code}>
                  {LANG_LABELS[code]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={logout}
              className="btn light"
              style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <LogOut size={14} /> {t('common.logout')}
            </button>
          </div>
        </header>

        {/* Global Notifications */}
        {errorMsg && (
          <div className="alert-box error" role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
            </div>
            <button type="button" className="close-btn" aria-label="Dismiss error" onClick={() => setErrorMsg('')}>×</button>
          </div>
        )}

        {successMsg && (
          <div className="alert-box success" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Check size={16} />
              <span>{successMsg}</span>
            </div>
            <button type="button" className="close-btn" aria-label="Dismiss message" onClick={() => setSuccessMsg('')}>×</button>
          </div>
        )}

        {/* Role-Guarded Route Content */}
        <Routes>
          <Route path="/dashboard" element={dashboardElement} />
          <Route
            path="/onboarding"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO']}>
                <OnboardingView user={user} onUserUpdated={onUserUpdated} />
              </RoleRoute>
            }
          />
          <Route
            path="/fpo/members"
            element={
              <RoleRoute userRole={role} allowedRoles={['FPO']}>
                <FpoMembersView onMembersChanged={() => { fetchProduceMine(); fetchOrders(); }} />
              </RoleRoute>
            }
          />
          <Route
            path="/admin/kyc"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <AdminKycView />
              </RoleRoute>
            }
          />
          <Route
            path="/produce"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO']}>
                <ProduceView
                  user={user}
                  myProduce={myProduce}
                  loading={loading}
                  onSubmit={handleProduceSubmit}
                  onEdit={p => setEditingProduce(p)}
                  onDelete={handleDeleteProduce}
                  onRefreshProduce={() => {
                    fetchProduceMine();
                    fetchMatches();
                  }}
                  onOpenOnboarding={() => navigateTo('/onboarding')}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/find-produce"
            element={
              <RoleRoute userRole={role} allowedRoles={['BUYER']}>
                <FindProduceView
                  allProduce={allProduce}
                  onSelectProduce={p => setBuyingProduce(p)}
                  onFilterProduce={fetchProduceAll}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/matches"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'ADMIN']}>
                <MatchesView
                  role={role}
                  matches={matches}
                  myReqs={myReqs}
                  loading={loading}
                  onReqSubmit={handleReqSubmit}
                  onPurchaseMatch={(prodId, reqId, qty) => handlePlaceOrder(prodId, reqId, qty)}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/trips"
            element={
              <RoleRoute userRole={role} allowedRoles={['TRAVELLER']}>
                <TravellerTripsView onGoToCart={() => navigateTo('/cart')} />
              </RoleRoute>
            }
          />
          <Route
            path="/cart"
            element={
              <RoleRoute userRole={role} allowedRoles={['TRAVELLER']}>
                <TravellerCartView
                  onBrowseTrips={() => navigateTo('/trips')}
                  onCheckoutComplete={async () => {
                    await fetchOrders();
                    navigateTo('/orders', true);
                  }}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/orders"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'TRAVELLER', 'ADMIN']}>
                <OrdersView
                  orders={orders}
                  role={role}
                  currentUserId={user.id}
                  loading={loading}
                  onAdvanceStatus={handleAdvanceStatus}
                  onCancelOrder={handleCancelOrder}
                  onOrderMutated={fetchOrders}
                  onEscrowReleased={() => {
                    fetchOrders();
                    if (role === 'ADMIN') fetchEscrowLedger();
                  }}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/escrow"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <EscrowLedgerView escrowEntries={escrowEntries} />
              </RoleRoute>
            }
          />
          <Route
            path="/admin/settlements"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <AdminSettlementsView
                  orders={orders}
                  onOrdersUpdated={async () => {
                    await Promise.all([fetchOrders(), fetchEscrowLedger()]);
                  }}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/invoices"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'TRAVELLER', 'ADMIN']}>
                <InvoicesAndPayoutsView role={role} />
              </RoleRoute>
            }
          />
          <Route
            path="/support"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'TRAVELLER', 'ADMIN']}>
                <SupportView orders={orders} />
              </RoleRoute>
            }
          />
          <Route
            path="/admin/ops"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <AdminOpsConsoleView />
              </RoleRoute>
            }
          />
          <Route
            path="/admin/pilot"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <AdminPilotView />
              </RoleRoute>
            }
          />
          <Route
            path="/admin/analytics"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <AdminAnalyticsView />
              </RoleRoute>
            }
          />
          <Route
            path="/admin/scale"
            element={
              <RoleRoute userRole={role} allowedRoles={['ADMIN']}>
                <AdminScaleView />
              </RoleRoute>
            }
          />
          <Route
            path="/b2b/contracts"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'ADMIN']}>
                <B2bContractsView
                  role={role}
                  availableProduce={allProduce}
                  onOrderExecuted={async () => {
                    await Promise.all([fetchOrders(), fetchProduceAll()]);
                  }}
                />
              </RoleRoute>
            }
          />
          <Route
            path="/account/privacy"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'TRAVELLER']}>
                <PrivacyAccountView onAccountDeleted={onAccountDeleted} />
              </RoleRoute>
            }
          />
          <Route
            path="/price"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'BUYER', 'ADMIN']}>
                <PriceView />
              </RoleRoute>
            }
          />
          <Route
            path="/forecast"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'ADMIN']}>
                <ForecastView />
              </RoleRoute>
            }
          />
          <Route
            path="/quality"
            element={
              <RoleRoute userRole={role} allowedRoles={['FARMER', 'FPO', 'ADMIN']}>
                <QualityView onError={msg => setErrorMsg(msg)} />
              </RoleRoute>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>

        {/* Edit Produce Modal */}
        {editingProduce && (
          <EditProduceModal
            produce={editingProduce}
            loading={loading}
            onClose={() => setEditingProduce(null)}
            onSave={handleUpdateProduce}
          />
        )}

        {/* Direct Order Modal for Buyers */}
        {buyingProduce && (
          <DirectOrderModal
            produce={buyingProduce}
            loading={loading}
            onClose={() => setBuyingProduce(null)}
            onConfirm={(prodId, qty) => handlePlaceOrder(prodId, null, qty)}
          />
        )}

        {/* Confirmation Modal */}
        {pendingConfirm && (
          <ConfirmModal
            title={pendingConfirm.title}
            message={pendingConfirm.message}
            confirmLabel={pendingConfirm.confirmLabel}
            loading={loading}
            onCancel={() => setPendingConfirm(null)}
            onConfirm={pendingConfirm.action}
          />
        )}

        {/* AI Chat Assistant Widget */}
        <ChatAssistant />
      </main>
    </div>
  );
}

export default function App() {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(() => Boolean(getToken()));
  const [authNotice, setAuthNotice] = useState('');

  const handleLogout = useCallback(() => {
    void logoutSession();
    React.startTransition(() => {
      setAuthNotice('');
      setUser(null);
      navigate('/', { replace: true });
    });
  }, [navigate]);

  const handleAccountDeleted = useCallback(() => {
    clearToken();
    clearRefreshToken();
    React.startTransition(() => {
      setAuthNotice('Your account has been permanently deleted and anonymized.');
      setUser(null);
      navigate('/login', { replace: true });
    });
  }, [navigate]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearToken();
      clearRefreshToken();
      React.startTransition(() => {
        setUser(null);
        setAuthNotice('Your session expired or is invalid. Please sign in again.');
        navigate('/login', { replace: true });
      });
    });
    return () => setUnauthorizedHandler(null);
  }, [navigate]);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }

    apiFetch('/auth/me')
      .then(res => {
        setUser(res.data.user);
        setAuthNotice('');
      })
      .catch(() => {
        // Unauthorized handler redirects to /login with authNotice; ensure clean state
        clearToken();
        clearRefreshToken();
        setUser(null);
      })
      .finally(() => {
        setCheckingAuth(false);
      });
  }, []);

  if (checkingAuth) {
    return (
      <div style={{ display: 'grid', height: '100vh', placeItems: 'center', fontFamily: 'DM Sans, sans-serif' }}>
        <div style={{ textAlign: 'center' }}>
          <span className="mark" style={{ margin: '0 auto 12px' }}><Leaf size={24} /></span>
          <p className="muted">Loading Farmer Connect...</p>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          user ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <Landing
              go={() => {
                setAuthNotice('');
                navigate('/login');
              }}
            />
          )
        }
      />
      <Route
        path="/login"
        element={
          user ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <Auth
              initialNotice={authNotice}
              enter={u => {
                React.startTransition(() => {
                  setAuthNotice('');
                  setUser(u);
                  navigate('/dashboard', { replace: true });
                });
              }}
            />
          )
        }
      />
      <Route
        path="/*"
        element={
          user ? (
            <DashboardShell
              user={user}
              logout={handleLogout}
              onUserUpdated={setUser}
              onAccountDeleted={handleAccountDeleted}
            />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}
