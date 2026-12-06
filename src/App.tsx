import React, { useState, useEffect, useCallback } from 'react';
import {
  BarChart3, Box, Check, ClipboardList, Leaf,
  LineChart, LogOut, Menu, ScanLine, ShoppingCart,
  Sprout, Users, X, AlertCircle, ShieldCheck
} from 'lucide-react';
import { apiFetch, clearToken, getToken, setUnauthorizedHandler } from './lib/api';
import { User, Role, Produce, Requirement, Order, EscrowEntry, MatchItem } from './types';

import { Landing } from './components/Landing';
import { Auth } from './components/Auth';
import { ChatAssistant } from './components/ChatAssistant';
import { EditProduceModal } from './components/EditProduceModal';
import { DirectOrderModal } from './components/DirectOrderModal';
import { ConfirmModal } from './components/ConfirmModal';

import { DashboardView } from './components/views/DashboardView';
import { ProduceView } from './components/views/ProduceView';
import { FindProduceView } from './components/views/FindProduceView';
import { MatchesView } from './components/views/MatchesView';
import { OrdersView } from './components/views/OrdersView';
import { EscrowLedgerView } from './components/views/EscrowLedgerView';
import { ForecastView } from './components/views/ForecastView';
import { PriceView } from './components/views/PriceView';
import { QualityView } from './components/views/QualityView';

const nav: Record<Role, string[]> = {
  FARMER: ['Dashboard', 'My Produce', 'Market Demand (Matches)', 'Orders & Tracking', 'AI Forecast', 'Price Intelligence', 'Quality Check'],
  FPO: ['Dashboard', 'My Produce', 'Market Demand (Matches)', 'Orders & Tracking', 'AI Forecast', 'Price Intelligence', 'Quality Check'],
  BUYER: ['Dashboard', 'Find Produce', 'Requirements & Matches', 'Orders & Tracking', 'Price Intelligence'],
  ADMIN: ['Dashboard', 'All Orders', 'Matches', 'Escrow Ledger', 'Demand & Forecast', 'Price Intelligence', 'Quality Check']
};

const icons: Record<string, any> = {
  Dashboard: BarChart3,
  'My Produce': Sprout,
  'Find Produce': ShoppingCart,
  'Requirements & Matches': Users,
  Matches: Users,
  'Market Demand (Matches)': Users,
  'Orders & Tracking': ClipboardList,
  'All Orders': ClipboardList,
  'Escrow Ledger': ShieldCheck,
  'AI Forecast': LineChart,
  'Demand & Forecast': LineChart,
  'Quality Check': ScanLine,
  'Price Intelligence': LineChart
};

function pageToSlug(page: string): string {
  return page.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function slugToPage(slug: string, role: Role): string {
  const allowed = nav[role] || ['Dashboard'];
  const found = allowed.find(item => pageToSlug(item) === slug);
  return found || 'Dashboard';
}

function DashboardApp({
  user,
  page,
  setPage,
  logout
}: {
  user: User;
  page: string;
  setPage: (s: string) => void;
  logout: () => void;
}) {
  const role: Role = user.role;
  const [menuOpen, setMenuOpen] = useState(false);
  const title = page === 'Dashboard' ? `${role} Dashboard` : page;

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

  // Fetch Helpers
  const fetchProduceMine = useCallback(async () => {
    try {
      const res = await apiFetch('/produce/mine');
      setMyProduce(res.data.produce || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  }, []);

  const fetchProduceAll = useCallback(async () => {
    try {
      const res = await apiFetch('/produce');
      setAllProduce(res.data.produce || []);
    } catch (e: any) {
      setErrorMsg(e.message);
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

  // Load role-relevant data once on mount/role change instead of hammering APIs on every tab click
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
    } else if (role === 'ADMIN') {
      fetchOrders();
      fetchEscrowLedger();
      fetchProduceAll();
      fetchMatches();
    }
  }, [role, fetchProduceMine, fetchProduceAll, fetchReqsMine, fetchMatches, fetchOrders, fetchEscrowLedger]);

  // Refresh dynamic views when explicitly navigated to by user (without clearing notification banners)
  const navigateTo = (nextPage: string, preserveBanner = false) => {
    if (!preserveBanner) {
      setErrorMsg('');
      setSuccessMsg('');
    }
    setPage(nextPage);
    setMenuOpen(false);
    window.location.hash = `#/${pageToSlug(nextPage)}`;
  };

  // Handlers
  const handleProduceSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const fd = new FormData(e.currentTarget);
    const body = {
      crop: String(fd.get('crop') || ''),
      quantity: Number(fd.get('qty')),
      harvestDate: String(fd.get('harvest') || ''),
      location: String(fd.get('loc') || ''),
      qualityGrade: String(fd.get('qual') || ''),
      expectedPrice: Number(fd.get('price'))
    };
    const formEl = e.currentTarget;
    try {
      setLoading(true);
      await apiFetch('/produce', { method: 'POST', data: body });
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
    data: { quantity: number; expectedPrice: number; status: Produce['status'] }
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
      navigateTo('Requirements & Matches', true);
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
      navigateTo('Orders & Tracking', true);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAdvanceStatus = async (orderId: string, currentStatus: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    const nextStatus: Record<string, string> = {
      PENDING: 'CONFIRMED',
      CONFIRMED: 'PROCESSING',
      PROCESSING: 'PICKUP',
      PICKUP: 'IN_TRANSIT',
      IN_TRANSIT: 'DELIVERED'
    };
    const status = nextStatus[currentStatus];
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
            role === 'ADMIN' ? fetchEscrowLedger() : Promise.resolve(),
            role === 'BUYER' ? Promise.all([fetchProduceAll(), fetchReqsMine(), fetchMatches()]) : fetchProduceMine(),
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

  // Page Routing Switch
  let pageContent: React.ReactNode;
  if (page === 'Dashboard') {
    pageContent = (
      <DashboardView
        role={role}
        myProduce={myProduce}
        allProduce={allProduce}
        myReqs={myReqs}
        matches={matches}
        orders={orders}
        escrowEntries={escrowEntries}
      />
    );
  } else if (page === 'My Produce') {
    pageContent = (
      <ProduceView
        user={user}
        myProduce={myProduce}
        loading={loading}
        onSubmit={handleProduceSubmit}
        onEdit={p => setEditingProduce(p)}
        onDelete={handleDeleteProduce}
      />
    );
  } else if (page === 'Find Produce') {
    pageContent = (
      <FindProduceView
        allProduce={allProduce}
        onSelectProduce={p => setBuyingProduce(p)}
      />
    );
  } else if (page === 'Requirements & Matches' || page === 'Matches' || page === 'Market Demand (Matches)') {
    pageContent = (
      <MatchesView
        role={role}
        matches={matches}
        myReqs={myReqs}
        loading={loading}
        onReqSubmit={handleReqSubmit}
        onPurchaseMatch={(prodId, reqId, qty) => handlePlaceOrder(prodId, reqId, qty)}
      />
    );
  } else if (page === 'Orders & Tracking' || page === 'All Orders') {
    pageContent = (
      <OrdersView
        orders={orders}
        role={role}
        loading={loading}
        onAdvanceStatus={handleAdvanceStatus}
        onCancelOrder={handleCancelOrder}
        onEscrowReleased={() => {
          fetchOrders();
          if (role === 'ADMIN') fetchEscrowLedger();
        }}
      />
    );
  } else if (page === 'Escrow Ledger') {
    pageContent = <EscrowLedgerView escrowEntries={escrowEntries} />;
  } else if (page === 'Price Intelligence') {
    pageContent = <PriceView />;
  } else if (page === 'AI Forecast' || page === 'Demand & Forecast') {
    pageContent = <ForecastView />;
  } else if (page === 'Quality Check') {
    pageContent = <QualityView onError={msg => setErrorMsg(msg)} />;
  } else {
    pageContent = (
      <DashboardView
        role={role}
        myProduce={myProduce}
        allProduce={allProduce}
        myReqs={myReqs}
        matches={matches}
        orders={orders}
        escrowEntries={escrowEntries}
      />
    );
  }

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
          {nav[role]?.map(item => {
            const Icon = icons[item] || Box;
            return (
              <button
                key={item}
                type="button"
                className={`sideitem ${page === item ? 'active' : ''}`}
                onClick={() => navigateTo(item)}
              >
                <Icon size={17} />
                <span>{item}</span>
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
                {user.name} ({user.email}) · <span className="badge green" style={{ fontSize: 10 }}>{user.role}</span>
              </span>
            </div>
          </div>
          <div className="topright">
            <button
              type="button"
              onClick={logout}
              className="btn light"
              style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <LogOut size={14} /> Logout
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

        {/* Dynamic Page Content */}
        {pageContent}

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
  const [screen, setScreen] = useState<'landing' | 'login' | 'app' | 'loading'>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [page, setPage] = useState('Dashboard');
  const [authNotice, setAuthNotice] = useState('');

  const handleLogout = useCallback(() => {
    clearToken();
    setUser(null);
    setAuthNotice('');
    setScreen('landing');
    setPage('Dashboard');
    window.location.hash = '';
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearToken();
      setUser(null);
      setPage('Dashboard');
      setAuthNotice('Your session expired or is invalid. Please sign in again.');
      setScreen('login');
      window.location.hash = '#/login';
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const token = getToken();
    if (token) {
      apiFetch('/auth/me')
        .then(res => {
          const me: User = res.data.user;
          setUser(me);
          setAuthNotice('');
          const hashSlug = window.location.hash.replace(/^#\/?/, '');
          const initialPage = hashSlug ? slugToPage(hashSlug, me.role) : 'Dashboard';
          setPage(initialPage);
          window.location.hash = `#/${pageToSlug(initialPage)}`;
          setScreen('app');
        })
        .catch(() => {
          clearToken();
          setScreen(window.location.hash === '#/login' ? 'login' : 'landing');
        });
    } else if (window.location.hash === '#/login') {
      setScreen('login');
    } else {
      setScreen('landing');
    }
  }, []);

  // Sync browser Back/Forward with URL hash
  useEffect(() => {
    const onHashChange = () => {
      const slug = window.location.hash.replace(/^#\/?/, '');
      if (user) {
        setPage(slug ? slugToPage(slug, user.role) : 'Dashboard');
      } else if (slug === 'login') {
        setScreen('login');
      } else if (slug === '') {
        setScreen('landing');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user]);

  if (screen === 'loading') {
    return (
      <div style={{ display: 'grid', height: '100vh', placeItems: 'center', fontFamily: 'DM Sans, sans-serif' }}>
        <div style={{ textAlign: 'center' }}>
          <span className="mark" style={{ margin: '0 auto 12px' }}><Leaf size={24} /></span>
          <p className="muted">Loading Farmer Connect...</p>
        </div>
      </div>
    );
  }

  if (screen === 'landing') {
    return (
      <Landing
        go={() => {
          setAuthNotice('');
          setScreen('login');
          window.location.hash = '#/login';
        }}
      />
    );
  }

  if (screen === 'login') {
    return (
      <Auth
        initialNotice={authNotice}
        enter={u => {
          setAuthNotice('');
          setUser(u);
          setPage('Dashboard');
          window.location.hash = '#/dashboard';
          setScreen('app');
        }}
      />
    );
  }

  return (
    <DashboardApp
      user={user!}
      page={page}
      setPage={setPage}
      logout={handleLogout}
    />
  );
}
