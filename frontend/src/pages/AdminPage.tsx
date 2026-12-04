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
  config: Record<string, unknown>;
}

export const AdminPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [monthlyUsdCents, setMonthlyUsdCents] = useState('150');
  const [monthlyStars, setMonthlyStars] = useState('75');

  const load = () => {
    apiRequest<AdminOverview>('/api/admin/overview')
      .then((d) => {
        setData(d);
        const pricing = d.config.subscription_pricing as { monthly_usd_cents?: number; monthly_stars?: number } | undefined;
        if (pricing) {
          setMonthlyUsdCents(String(pricing.monthly_usd_cents ?? 150));
          setMonthlyStars(String(pricing.monthly_stars ?? 75));
        }
      })
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  const updatePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/config/subscription_pricing', {
        method: 'PUT',
        body: JSON.stringify({
          value: {
            monthly_usd_cents: Number(monthlyUsdCents),
            monthly_stars: Number(monthlyStars),
            trial_days: 7,
            commission_percent: 0,
          },
        }),
      });
      notify('Platform subscription pricing updated!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Update failed', 'error');
    }
  };

  if (!data) return <div className="card">Loading Admin Console...</div>;

  return (
    <div className="stack">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Shield size={22} color="var(--primary)" />
        <h2 style={{ margin: 0, fontSize: 22 }}>Platform Admin Console</h2>
      </div>

      <div className="grid-stats">
        <div className="card">
          <div className="muted">Total Creators</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.totalCreators}</div>
        </div>
        <div className="card">
          <div className="muted">Founding Creators</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.foundingCreators} / 100</div>
          <div className="muted">{data.metrics.remainingFoundingSlots} slots left</div>
        </div>
        <div className="card">
          <div className="muted">Paying Creators</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.payingCreators}</div>
          <div className="muted">MRR: ${(data.metrics.mrrUsdCents / 100).toFixed(2)}</div>
        </div>
        <div className="card">
          <div className="muted">AI Credits Used</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.aiCreditsConsumed}</div>
          <div className="muted">Est. cost: ${data.metrics.estimatedAiInfraCostUsd}</div>
        </div>
        <div className="card">
          <div className="muted">Referrals</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data.metrics.totalReferrals}</div>
        </div>
      </div>

      <form onSubmit={updatePricing} className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Subscription Pricing Configuration (0% Commission)</h3>
        <div className="grid-2">
          <div>
            <label className="label">Monthly Price (USD Cents, e.g. 150 = $1.50)</label>
            <input className="input" type="number" min="100" max="200" value={monthlyUsdCents} onChange={(e) => setMonthlyUsdCents(e.target.value)} />
          </div>
          <div>
            <label className="label">Monthly Price (Telegram Stars)</label>
            <input className="input" type="number" min="1" value={monthlyStars} onChange={(e) => setMonthlyStars(e.target.value)} />
          </div>
        </div>
        <button className="btn btn-primary" type="submit" style={{ alignSelf: 'flex-start' }}>
          Save Platform Pricing
        </button>
      </form>
    </div>
  );
};
