import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Briefcase,
  Bot,
  Calendar,
  CreditCard,
  Zap,
  Settings,
  Shield,
  Sun,
  Moon,
} from 'lucide-react';
import { initTelegramSdk } from './lib/telegram';
import { apiRequest, getAuthToken, setAuthToken } from './lib/api';
import { ToastContainer, ToastItem } from './components/Toast';
import { OverviewPage } from './pages/OverviewPage';
import { LeadsPage } from './pages/LeadsPage';
import { ServicesPage } from './pages/ServicesPage';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { BookingsPage } from './pages/BookingsPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { CreditsPage } from './pages/CreditsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminPage } from './pages/AdminPage';

interface MeResponse {
  auth: { isAdmin: boolean };
  business: { slug: string; name: string } | null;
  botUsername: string;
}

export const App: React.FC = () => {
  const [tab, setTab] = useState('overview');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const tg = initTelegramSdk();
    setTheme(tg.colorScheme);

    const authenticate = async () => {
      try {
        if (tg.initData) {
          const res = await apiRequest<{ token: string }>('/api/auth/telegram', {
            method: 'POST',
            body: JSON.stringify({ initData: tg.initData }),
          });
          setAuthToken(res.token);
        }

        if (getAuthToken()) {
          const profile = await apiRequest<MeResponse>('/api/auth/me');
          setMe(profile);
        } else {
          setAuthError(
            'Open this Mini App inside Telegram via your Frontdesk AI bot to authenticate securely.'
          );
        }
      } catch (err: unknown) {
        setAuthError(err instanceof Error ? err.message : 'Authentication failed');
      } finally {
        setAuthReady(true);
      }
    };

    authenticate();
  }, []);

  if (!authReady) {
    return (
      <div style={{ padding: 32, textAlign: 'center' }}>
        <h2>Frontdesk AI</h2>
        <p className="muted">Verifying Telegram Mini App session...</p>
      </div>
    );
  }

  if (authError || !me) {
    return (
      <div style={{ maxWidth: 460, margin: '60px auto', padding: 20 }}>
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Frontdesk AI</h2>
          <p className="muted" style={{ margin: 0 }}>
            {authError || 'Please launch this dashboard from your Telegram bot.'}
          </p>
          <div style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 10, fontSize: 13 }}>
            <strong>0% commission. Keep 100% of what you earn.</strong>
            <div className="muted" style={{ marginTop: 4 }}>
              First 100 creators receive permanent FREE access to the core platform.
            </div>
          </div>
        </div>
      </div>
    );
  }

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'leads', label: 'Leads', icon: Users },
    { id: 'services', label: 'Services', icon: Briefcase },
    { id: 'ai', label: 'AI Assistant', icon: Bot },
    { id: 'bookings', label: 'Bookings', icon: Calendar },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'credits', label: 'Credits & BYOK', icon: Zap },
    { id: 'settings', label: 'Settings', icon: Settings },
    ...(me.auth.isAdmin ? [{ id: 'admin', label: 'Admin', icon: Shield }] : []),
  ];

  const frontDeskLink = `https://t.me/${me.botUsername}?start=biz_${me.business?.slug ?? ''}`;

  return (
    <div className="app-shell">
      <ToastContainer toasts={toasts} />

      <aside className="sidebar">
        <div className="row-between" style={{ padding: '0 8px 14px' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16 }}>Frontdesk AI</div>
            <div className="muted" style={{ fontSize: 11.5 }}>{me.business?.name}</div>
          </div>
          <button
            className="btn btn-secondary"
            style={{ padding: 6 }}
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle theme"
          >
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              className={`nav-btn ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon size={17} /> {item.label}
            </button>
          );
        })}
      </aside>

      <main className="main-content">
        {tab === 'overview' && <OverviewPage frontDeskLink={frontDeskLink} onNavigate={setTab} notify={notify} />}
        {tab === 'leads' && <LeadsPage notify={notify} />}
        {tab === 'services' && <ServicesPage notify={notify} />}
        {tab === 'ai' && <AiAssistantPage notify={notify} />}
        {tab === 'bookings' && <BookingsPage notify={notify} />}
        {tab === 'payments' && <PaymentsPage notify={notify} />}
        {tab === 'credits' && <CreditsPage notify={notify} />}
        {tab === 'settings' && <SettingsPage notify={notify} />}
        {tab === 'admin' && me.auth.isAdmin && <AdminPage notify={notify} />}
      </main>

      <nav className="mobile-nav">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              style={{
                border: 'none',
                background: 'transparent',
                color: tab === item.id ? 'var(--primary)' : 'var(--text-muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                fontSize: 10.5,
                gap: 2,
                cursor: 'pointer',
                minWidth: 68,
                flexShrink: 0,
                padding: '4px 6px',
              }}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
