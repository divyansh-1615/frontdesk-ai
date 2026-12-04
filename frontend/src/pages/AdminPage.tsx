import React, { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface AdminOverview {
  metrics: {
    totalCreators: number;
    foundingCreators: number;
    remainingFoundingSlots: number;
    payingCreators: number;
    activeSubscriptions: number;
    mrrUsdCents: number;
    aiCreditsConsumed: number;
    estimatedAiInfraCostUsd: number;
    creditPurchasesCount: number;
    creditPurchasesStars: number;
    totalReferrals: number;
  };
  recentPayments: Array<{
    id: string;
    amount: number;
    currency: string;
    status: string;
    payer_telegram_id: number;
    order_type: string;
    item_title: string;
    created_at: string;
  }>;
  config: Record<string, unknown>;
}

export const AdminPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [monthlyUsdCents, setMonthlyUsdCents] = useState('150');
  const [monthlyStars, setMonthlyStars] = useState('75');
  const [foundingEnabled, setFoundingEnabled] = useState(true);
  const [foundingCredits, setFoundingCredits] = useState('500');
  const [paidCredits, setPaidCredits] = useState('1000');
  const [supportHandle, setSupportHandle] = useState('@FrontdeskAISupport');

  const load = () => {
    apiRequest<AdminOverview>('/api/admin/overview')
      .then((d) => {
        setData(d);
        const pricing = d.config.subscription_pricing as { monthly_usd_cents?: number; monthly_stars?: number } | undefined;
        if (pricing) {
          setMonthlyUsdCents(String(pricing.monthly_usd_cents ?? 150));
          setMonthlyStars(String(pricing.monthly_stars ?? 75));
        }
        const fp = d.config.founding_program as { enabled?: boolean } | undefined;
        if (fp) setFoundingEnabled(fp.enabled !== false);
        const allow = d.config.ai_allowances as { founding_monthly_credits?: number; paid_monthly_credits?: number } | undefined;
        if (allow) {
          setFoundingCredits(String(allow.founding_monthly_credits ?? 500));
          setPaidCredits(String(allow.paid_monthly_credits ?? 1000));
        }
        const sup = d.config.support_settings as { support_handle?: string } | undefined;
        if (sup?.support_handle) setSupportHandle(sup.support_handle);
      })
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  const saveConfig = async (key: string, value: unknown) => {
    try {
      await apiRequest(`/api/admin/config/${key}`, {
        method: 'PUT',
        body: JSON.stringify({ value }),
      });
      notify(`Updated ${key}`, 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Update failed', 'error');
    }
  };

  if (!data) return <div className="card muted">Loading Admin Console...</div>;

  return (
    <div className="stack">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Shield size={20} color="var(--primary)" />
        <h2 className="page-title">Platform Admin Console</h2>
      </div>

      <div className="grid-stats">
        <div className="card">
          <div className="label">Total Creators</div>
          <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.totalCreators}</div>
        </div>
        <div className="card">
          <div className="label">Founding Creators</div>
          <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.foundingCreators} / 100</div>
          <div className="muted tabular">{data.metrics.remainingFoundingSlots} slots left</div>
        </div>
        <div className="card">
          <div className="label">Paying Creators</div>
          <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.payingCreators}</div>
          <div className="muted tabular">MRR: ${(data.metrics.mrrUsdCents / 100).toFixed(2)}</div>
        </div>
        <div className="card">
          <div className="label">AI Credits Used</div>
          <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.aiCreditsConsumed}</div>
          <div className="muted tabular">Est. cost: ${data.metrics.estimatedAiInfraCostUsd}</div>
        </div>
        <div className="card">
          <div className="label">Credit Sales</div>
          <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.creditPurchasesStars} XTR</div>
          <div className="muted tabular">{data.metrics.creditPurchasesCount} orders</div>
        </div>
        <div className="card">
          <div className="label">Referrals</div>
          <div className="tabular" style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.totalReferrals}</div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card stack">
          <h3 className="section-title">Subscription & Founding Program</h3>
          <div className="row-between">
            <div style={{ flex: 1 }}>
              <label className="label">Monthly USD Cents ($1–$2)</label>
              <input className="input" type="number" min="100" max="200" value={monthlyUsdCents} onChange={(e) => setMonthlyUsdCents(e.target.value)} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="label">Monthly Telegram Stars</label>
              <input className="input" type="number" min="1" value={monthlyStars} onChange={(e) => setMonthlyStars(e.target.value)} />
            </div>
          </div>
          <button
            className="btn btn-primary"
            style={{ alignSelf: 'flex-start' }}
            onClick={() =>
              saveConfig('subscription_pricing', {
                monthly_usd_cents: Number(monthlyUsdCents),
                monthly_stars: Number(monthlyStars),
                trial_days: 7,
                commission_percent: 0,
              })
            }
          >
            Save Pricing
          </button>

          <hr className="divider" />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={foundingEnabled} onChange={(e) => setFoundingEnabled(e.target.checked)} />
            Founding Creator Program Enabled (Max 100)
          </label>
          <button
            className="btn btn-secondary"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => saveConfig('founding_program', { enabled: foundingEnabled, max_slots: 100 })}
          >
            Update Founding Program
          </button>
        </div>

        <div className="card stack">
          <h3 className="section-title">AI Allowances & Support</h3>
          <div className="row-between">
            <div style={{ flex: 1 }}>
              <label className="label">Founding Monthly Credits</label>
              <input className="input" type="number" value={foundingCredits} onChange={(e) => setFoundingCredits(e.target.value)} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="label">Paid Monthly Credits</label>
              <input className="input" type="number" value={paidCredits} onChange={(e) => setPaidCredits(e.target.value)} />
            </div>
          </div>
          <button
            className="btn btn-primary"
            style={{ alignSelf: 'flex-start' }}
            onClick={() =>
              saveConfig('ai_allowances', {
                founding_monthly_credits: Number(foundingCredits),
                paid_monthly_credits: Number(paidCredits),
                free_trial_credits: 100,
                credit_cost_per_1k_tokens: 1,
              })
            }
          >
            Save Allowances
          </button>

          <hr className="divider" />
          <div>
            <label className="label">Support Handle</label>
            <input className="input" value={supportHandle} onChange={(e) => setSupportHandle(e.target.value)} />
          </div>
          <button
            className="btn btn-secondary"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => saveConfig('support_settings', { support_handle: supportHandle, status_message: 'All systems operational' })}
          >
            Save Support Handle
          </button>
        </div>
      </div>

      <div className="card stack">
        <h3 className="section-title">Recent Platform Payments</h3>
        {data.recentPayments.length === 0 ? (
          <p className="muted">No payments recorded yet.</p>
        ) : (
          data.recentPayments.map((p) => (
            <div key={p.id} className="subcard row-between">
              <div>
                <strong>{p.item_title}</strong> ({p.order_type}) — TG {p.payer_telegram_id}
              </div>
              <span className="badge badge-primary tabular">
                {p.amount} {p.currency} ({p.status})
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
