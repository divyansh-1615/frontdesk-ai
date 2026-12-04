import React, { useEffect, useState } from 'react';
import { Sparkles, Users, Calendar, Briefcase, Zap, Crown, Copy, CheckCircle2, ArrowRight } from 'lucide-react';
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
  onboardingCompleted: boolean;
  onOnboardingDone: () => void;
  onNavigate: (tab: string) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ frontDeskLink, onboardingCompleted, onOnboardingDone, onNavigate, notify }) => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<OverviewData>('/api/dashboard/overview')
      .then(setData)
      .catch((err) => notify(err.message, 'error'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="card muted">Loading front desk overview...</div>;
  if (!data) return <div className="card muted">Unable to load dashboard data.</div>;

  const copyLink = () => {
    navigator.clipboard.writeText(frontDeskLink);
    notify('Front desk link copied!', 'success');
  };

  const completeOnboarding = async () => {
    await apiRequest('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ onboardingCompleted: true }),
    });
    onOnboardingDone();
    notify('Setup marked complete!', 'success');
  };

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h2 className="page-title">Overview</h2>
          <p className="muted" style={{ margin: '2px 0 0' }}>
            0% commission. Keep 100% of what you earn.
          </p>
        </div>
        <button className="btn btn-primary" onClick={copyLink}>
          <Copy size={14} /> Copy Front Desk Link
        </button>
      </div>

      {data.foundingEntitlement ? (
        <div
          className="card"
          style={{
            borderColor: 'var(--primary-border)',
            background: 'linear-gradient(90deg, rgba(42,171,238,0.10) 0%, var(--surface) 60%)',
          }}
        >
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Crown size={20} color="var(--primary)" />
              <div>
                <div style={{ fontWeight: 700 }} className="tabular">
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
              <div className="muted tabular">
                {data.foundingProgram.remainingSlots} of {data.foundingProgram.maxSlots} Founding Creator slots remaining.
              </div>
            </div>
            <button className="btn btn-secondary" onClick={() => onNavigate('credits')}>
              Manage Plan
            </button>
          </div>
        </div>
      )}

      {!onboardingCompleted && (
        <div className="card stack">
          <div className="row-between">
            <h3 className="section-title">Quick Launch Checklist</h3>
            <button className="btn btn-secondary" onClick={completeOnboarding}>
              <CheckCircle2 size={14} /> Mark Complete
            </button>
          </div>
          <div className="grid-stats">
            <button className="subcard" style={{ textAlign: 'left', cursor: 'pointer', color: 'var(--text)' }} onClick={() => onNavigate('ai')}>
              <div className="label">Step 1</div>
              <div style={{ fontWeight: 600 }}>Configure Business & AI</div>
              <div className="muted" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                Description, FAQs & tone <ArrowRight size={12} />
              </div>
            </button>
            <button className="subcard" style={{ textAlign: 'left', cursor: 'pointer', color: 'var(--text)' }} onClick={() => onNavigate('services')}>
              <div className="label">Step 2</div>
              <div style={{ fontWeight: 600 }}>Add Services / Products</div>
              <div className="muted" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                Set Telegram Stars pricing <ArrowRight size={12} />
              </div>
            </button>
            <button className="subcard" style={{ textAlign: 'left', cursor: 'pointer', color: 'var(--text)' }} onClick={() => onNavigate('settings')}>
              <div className="label">Step 3</div>
              <div style={{ fontWeight: 600 }}>Connect Channel / Group</div>
              <div className="muted" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
                Verify bot & share link <ArrowRight size={12} />
              </div>
            </button>
          </div>
        </div>
      )}

      <div className="grid-stats">
        <div className="card">
          <div className="row-between">
            <span className="label" style={{ margin: 0 }}>Total Leads</span>
            <Users size={15} color="var(--primary)" />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{data.metrics.totalLeads}</div>
          <div className="muted tabular">{data.metrics.leadsToday} today</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="label" style={{ margin: 0 }}>New Inquiries</span>
            <Sparkles size={15} color="var(--primary)" />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{data.metrics.newInquiries}</div>
          <div className="muted">Awaiting qualification</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="label" style={{ margin: 0 }}>Bookings</span>
            <Calendar size={15} color="var(--primary)" />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{data.metrics.upcomingBookings}</div>
          <div className="muted">Pending & confirmed</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="label" style={{ margin: 0 }}>Services</span>
            <Briefcase size={15} color="var(--primary)" />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{data.metrics.activeServices}</div>
          <div className="muted">Active offerings</div>
        </div>
        <div className="card">
          <div className="row-between">
            <span className="label" style={{ margin: 0 }}>AI Credits</span>
            <Zap size={15} color="var(--primary)" />
          </div>
          <div className="tabular" style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{data.metrics.aiCreditsBalance}</div>
          <div className="muted">Or connect BYOK</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <div className="row-between">
            <h3 className="section-title">Recent Qualified Leads</h3>
            <button className="btn btn-secondary" onClick={() => onNavigate('leads')}>
              View All
            </button>
          </div>
          {data.recentLeads.length === 0 ? (
            <p className="muted">No leads yet. Share your Front Desk link or test the AI Lead Simulator in Leads.</p>
          ) : (
            data.recentLeads.map((l) => (
              <div key={l.id} className="subcard">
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
          <h3 className="section-title">Recent Activity & Alerts</h3>
          {data.recentNotifications.length === 0 ? (
            <p className="muted">No notifications yet. Escalations and payment alerts appear here.</p>
          ) : (
            data.recentNotifications.map((n) => (
              <div key={n.id} className="subcard">
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{n.title}</div>
                <div className="muted" style={{ marginTop: 3 }}>{n.body}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
