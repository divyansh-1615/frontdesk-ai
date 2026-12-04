import React, { useEffect, useState } from 'react';
import { Sparkles, Users, Calendar, Briefcase, Zap, Crown, Copy } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface OverviewData {
  metrics: {
    totalLeads: number;
    leadsToday: number;
    newInquiries: number;
    upcomingBookings: number;
    activeServices: number;
    aiCreditsBalance: number;
  };
  subscription: { plan_type: string; status: string } | null;
  foundingEntitlement: { slot_number: number; granted_at: string } | null;
  foundingProgram: { claimedSlots: number; remainingSlots: number; maxSlots: number };
  recentLeads: Array<{
    id: string;
    customer_name: string;
    customer_intent: string;
    qualification_status: string;
    ai_summary: string;
    created_at: string;
  }>;
  recentNotifications: Array<{
    id: string;
    title: string;
    body: string;
    created_at: string;
  }>;
}

export const OverviewPage: React.FC<{
  frontDeskLink: string;
  onNavigate: (tab: string) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ frontDeskLink, onNavigate, notify }) => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<OverviewData>('/api/dashboard/overview')
      .then(setData)
      .catch((err) => notify(err.message, 'error'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="card">Loading your front desk overview...</div>;
  if (!data) return <div className="card">Unable to load dashboard data.</div>;

  const copyLink = () => {
    navigator.clipboard.writeText(frontDeskLink);
    notify('Front desk link copied!', 'success');
  };

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 22 }}>Overview</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            0% commission. Keep 100% of what you earn.
          </p>
        </div>
        <button className="btn btn-primary" onClick={copyLink}>
          <Copy size={15} /> Copy Front Desk Link
        </button>
      </div>

      {data.foundingEntitlement ? (
        <div
          className="card"
          style={{
            background: 'linear-gradient(135deg, var(--primary-soft), var(--surface))',
            borderColor: 'var(--primary)',
          }}
        >
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Crown size={22} color="var(--primary)" />
              <div>
                <div style={{ fontWeight: 700 }}>
                  Founding Creator #{data.foundingEntitlement.slot_number} / {data.foundingProgram.maxSlots}
                </div>
                <div className="muted">
                  Permanent FREE access to Frontdesk AI core platform. {data.foundingProgram.remainingSlots} founding slots remaining.
                </div>
              </div>
            </div>
            <span className="badge badge-primary">Permanent Free</span>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="row-between">
            <div>
              <div style={{ fontWeight: 700 }}>
                Plan: {data.subscription?.plan_type || 'trial'} ({data.subscription?.status || 'active'})
              </div>
              <div className="muted">
                {data.foundingProgram.remainingSlots} of {data.foundingProgram.maxSlots} Founding Creator slots remaining.
              </div>
            </div>
            <button className="btn btn-secondary" onClick={() => onNavigate('credits')}>
              Manage Plan
            </button>
          </div>
        </div>
      )}

      <div className="grid-stats">
        <div className="card">
          <div className="row-between">
            <span className="muted">Total Leads</span>
            <Users size={16} color="var(--primary)" />
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6 }}>{data.metrics.totalLeads}</div>
          <div className="muted">{data.metrics.leadsToday} today</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="muted">New Inquiries</span>
            <Sparkles size={16} color="var(--warning)" />
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6 }}>{data.metrics.newInquiries}</div>
          <div className="muted">Awaiting qualification</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="muted">Bookings</span>
            <Calendar size={16} color="var(--success)" />
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6 }}>{data.metrics.upcomingBookings}</div>
          <div className="muted">Pending & confirmed</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="muted">Active Services</span>
            <Briefcase size={16} color="var(--primary)" />
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6 }}>{data.metrics.activeServices}</div>
          <div className="muted">Ready to sell</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="muted">AI Credits</span>
            <Zap size={16} color="var(--warning)" />
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6 }}>{data.metrics.aiCreditsBalance}</div>
          <div className="muted">Or connect BYOK</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: 16 }}>Recent Qualified Leads</h3>
            <button className="btn btn-secondary" onClick={() => onNavigate('leads')}>
              View All
            </button>
          </div>
          {data.recentLeads.length === 0 ? (
            <p className="muted">
              No leads yet. Share your Front Desk link or test the AI Lead Simulator in the Leads tab!
            </p>
          ) : (
            data.recentLeads.map((l) => (
              <div
                key={l.id}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface-2)',
                }}
              >
                <div className="row-between">
                  <strong>{l.customer_name}</strong>
                  <span className="badge badge-primary">{l.qualification_status}</span>
                </div>
                <div className="muted" style={{ marginTop: 4 }}>
                  {l.ai_summary || 'New inquiry captured'}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>Recent Activity & Alerts</h3>
          {data.recentNotifications.length === 0 ? (
            <p className="muted">No notifications yet. Escalations and payment alerts appear here.</p>
          ) : (
            data.recentNotifications.map((n) => (
              <div
                key={n.id}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface-2)',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{n.title}</div>
                <div className="muted" style={{ marginTop: 3 }}>
                  {n.body}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
