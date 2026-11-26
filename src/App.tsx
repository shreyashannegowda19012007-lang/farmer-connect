import React, { useState, useEffect } from 'react';
import {
  BarChart3, Bot, Box, Check, ClipboardList, Leaf,
  LineChart, LogOut, Menu, PackagePlus, ScanLine, ShoppingCart,
  Sprout, Users, X, AlertCircle, ShieldCheck
} from 'lucide-react';
import { apiFetch, clearToken, getToken } from './lib/api';
import { User, Role, Produce, Requirement, Order, EscrowEntry, MatchItem, OrderEvent } from './types';

import { Landing } from './components/Landing';
import { Auth } from './components/Auth';
import { ChatAssistant } from './components/ChatAssistant';
import { EditProduceModal } from './components/EditProduceModal';
import { DirectOrderModal } from './components/DirectOrderModal';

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
  FARMER: ['Dashboard', 'My Produce', 'Market Demand (Matches)', 'Orders & Tracking', 'AI Recommendations', 'Quality Check'],
  FPO: ['Dashboard', 'My Produce', 'Market Demand (Matches)', 'Orders & Tracking', 'AI Forecast', 'Price Intelligence', 'Quality Check'],
  BUYER: ['Dashboard', 'Find Produce', 'Post Requirement', 'Matches', 'Orders & Tracking', 'Price Intelligence'],
  ADMIN: ['Dashboard', 'All Orders', 'Escrow Ledger', 'Demand & Forecast', 'Price Intelligence', 'Quality Check']
};

const icons: Record<string, any> = {
  Dashboard: BarChart3,
  'My Produce': Sprout,
  'Find Produce': ShoppingCart,
  'Post Requirement': PackagePlus,
  Matches: Users,
  'Market Demand (Matches)': Users,
  'Orders & Tracking': ClipboardList,
  'All Orders': ClipboardList,
  'Escrow Ledger': ShieldCheck,
  'AI Recommendations': Bot,
  'AI Forecast': LineChart,
  'Demand & Forecast': LineChart,
  'Quality Check': ScanLine,
  'Price Intelligence': LineChart
};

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
  const [orderEvents, setOrderEvents] = useState<Record<string, OrderEvent[]>>({});

  // Modals
  const [editingProduce, setEditingProduce] = useState<Produce | null>(null);
  const [buyingProduce, setBuyingProduce] = useState<Produce | null>(null);

  // Fetch Helpers
  const fetchProduceMine = async () => {
    try {
      const res = await apiFetch('/produce/mine');
      setMyProduce(res.data.produce || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const fetchProduceAll = async () => {
    try {
      const res = await apiFetch('/produce');
      setAllProduce(res.data.produce || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const fetchReqsMine = async () => {
    try {
      const res = await apiFetch('/requirements/mine');
      setMyReqs(res.data.requirements || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const fetchMatches = async () => {
    try {
      const res = await apiFetch('/matches');
      setMatches(res.data.matches || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const fetchOrders = async () => {
    try {
      const endpoint = role === 'ADMIN' ? '/orders' : '/orders/mine';
      const res = await apiFetch(endpoint);
      const list: Order[] = res.data.orders || [];
      setOrders(list);
      // Fetch timeline events for active orders
      for (const order of list.slice(0, 10)) {
        apiFetch(`/orders/${order.id}/events`)
          .then(evRes => {
            setOrderEvents(prev => ({ ...prev, [order.id]: evRes.data.events || [] }));
          })
          .catch(() => {});
      }
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  const fetchEscrowLedger = async () => {
    try {
      const res = await apiFetch('/escrow');
      setEscrowEntries(res.data.escrowEntries || []);
    } catch (e: any) {
      setErrorMsg(e.message);
    }
  };

  useEffect(() => {
    setErrorMsg('');
    setSuccessMsg('');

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
    }
  }, [page, role]);

  // Handlers
  const handleProduceSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const fd = new FormData(e.currentTarget);
    const body = {
      crop: fd.get('crop'),
      quantity: Number(fd.get('qty')),
      harvestDate: fd.get('harvest'),
      location: fd.get('loc'),
      qualityGrade: fd.get('qual'),
      expectedPrice: Number(fd.get('price'))
    };
    try {
      setLoading(true);
      await apiFetch('/produce', { method: 'POST', data: body });
      e.currentTarget.reset();
      setSuccessMsg('Produce listing added successfully!');
      fetchProduceMine();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateProduce = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduce) return;
    setErrorMsg('');
    setSuccessMsg('');
    try {
      setLoading(true);
      await apiFetch(`/produce/${editingProduce.id}`, {
        method: 'PATCH',
        data: {
          quantity: Number(editingProduce.quantity),
          expectedPrice: Number(editingProduce.expectedPrice),
          status: editingProduce.status
        }
      });
      setSuccessMsg('Produce updated successfully!');
      setEditingProduce(null);
      fetchProduceMine();
      fetchMatches();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteProduce = async (produceId: string) => {
    if (!confirm('Are you sure you want to delete this produce listing?')) return;
    setErrorMsg('');
    setSuccessMsg('');
    try {
      setLoading(true);
      await apiFetch(`/produce/${produceId}`, { method: 'DELETE' });
      setSuccessMsg('Produce listing deleted.');
      fetchProduceMine();
      fetchMatches();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReqSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const fd = new FormData(e.currentTarget);
    const body = {
      crop: fd.get('crop'),
      quantity: Number(fd.get('qty')),
      qualityGrade: fd.get('qual'),
      deliveryLocation: fd.get('deliv')
    };
    try {
      setLoading(true);
      await apiFetch('/requirements', { method: 'POST', data: body });
      e.currentTarget.reset();
      setSuccessMsg('Requirement posted! Searching for matching produce...');
      fetchReqsMine();
      fetchMatches();
      setPage('Matches');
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
      fetchOrders();
      fetchProduceAll();
      fetchMatches();
      setPage('Orders & Tracking');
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
      fetchOrders();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!confirm('Are you sure you want to cancel this order? Any locked escrow will be refunded.')) return;
    setErrorMsg('');
    setSuccessMsg('');
    try {
      setLoading(true);
      await apiFetch(`/orders/${orderId}/status`, { method: 'PATCH', data: { status: 'CANCELLED' } });
      setSuccessMsg('Order cancelled and inventory restocked.');
      fetchOrders();
      if (role === 'ADMIN') fetchEscrowLedger();
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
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
  } else if (page === 'Post Requirement' || page === 'Matches' || page === 'Market Demand (Matches)') {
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
        orderEvents={orderEvents}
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
  } else if (page === 'AI Recommendations' || page === 'Price Intelligence') {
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
          <button type="button" className="mobile-close" onClick={() => setMenuOpen(false)}>
            <X size={20} />
          </button>
        </div>

        {nav[role]?.map(item => {
          const Icon = icons[item] || Box;
          return (
            <div
              key={item}
              className={`sideitem ${page === item ? 'active' : ''}`}
              onClick={() => {
                setPage(item);
                setMenuOpen(false);
              }}
            >
              <Icon size={17} />
              {item}
            </div>
          );
        })}
      </aside>

      {menuOpen && <div className="sidebar-overlay" onClick={() => setMenuOpen(false)} />}

      {/* Main Content Viewport */}
      <main className="content">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" className="mobile-menu" onClick={() => setMenuOpen(true)}>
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
          <div className="alert-box error">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
            </div>
            <button type="button" className="close-btn" onClick={() => setErrorMsg('')}>×</button>
          </div>
        )}

        {successMsg && (
          <div className="alert-box success">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Check size={16} />
              <span>{successMsg}</span>
            </div>
            <button type="button" className="close-btn" onClick={() => setSuccessMsg('')}>×</button>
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
            onChange={p => setEditingProduce(p)}
            onSubmit={handleUpdateProduce}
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

  useEffect(() => {
    const token = getToken();
    if (token) {
      apiFetch('/auth/me')
        .then(res => {
          setUser(res.data.user);
          setScreen('app');
        })
        .catch(() => {
          clearToken();
          setScreen('landing');
        });
    } else {
      setScreen('landing');
    }
  }, []);

  const handleLogout = () => {
    clearToken();
    setUser(null);
    setScreen('landing');
    setPage('Dashboard');
  };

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
    return <Landing go={() => setScreen('login')} />;
  }

  if (screen === 'login') {
    return (
      <Auth
        enter={u => {
          setUser(u);
          setPage('Dashboard');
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
