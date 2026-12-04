import React, { useEffect, useState } from 'react';
import { Key, Zap, Trash2, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { getTelegramWebApp } from '../lib/telegram';

interface CreditPackage {
  id: string;
  name: string;
  credits: number;
  stars: number;
  usd_cents: number;
}

interface ByokConfig {
  provider: 'gemini' | 'openai' | 'openai_compatible';
  model: string;
  base_url: string;
  masked_key: string;
  is_enabled: boolean;
  last_test_status: string;
  usage_requests: number;
  usage_tokens: number;
}

export const CreditsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [summary, setSummary] = useState({ balance: 0, monthlyAllowance: 0, lifetimeConsumed: 0 });
  const [packages, setPackages] = useState<CreditPackage[]>([]);
  const [txs, setTxs] = useState<Array<{ id: string; amount: number; tx_type: string; description: string; created_at: string }>>([]);

  const [byok, setByok] = useState<ByokConfig | null>(null);
  const [provider, setProvider] = useState<'gemini' | 'openai' | 'openai_compatible'>('gemini');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');

  const load = () => {
    apiRequest<{ summary: typeof summary; packages: CreditPackage[]; transactions: typeof txs }>('/api/credits')
      .then((d) => {
        setSummary(d.summary);
        setPackages(d.packages);
        setTxs(d.transactions);
      })
      .catch((e) => notify(e.message, 'error'));

    apiRequest<{ config: ByokConfig | null }>('/api/byok')
      .then((d) => {
        setByok(d.config);
        if (d.config) {
          setProvider(d.config.provider);
          setModel(d.config.model);
          setBaseUrl(d.config.base_url || '');
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const buyPackage = async (pkgId: string) => {
    try {
      const { invoiceLink } = await apiRequest<{ invoiceLink: string }>('/api/payments/invoice', {
        method: 'POST',
        body: JSON.stringify({ orderType: 'credits', itemId: pkgId }),
      });
      const tg = getTelegramWebApp();
      if (tg && invoiceLink.includes('t.me/$')) {
        tg.openInvoice(invoiceLink, (status) => {
          notify(`Invoice status: ${status}`, status === 'paid' ? 'success' : 'info');
          if (status === 'paid') load();
        });
      } else {
        window.open(invoiceLink, '_blank');
      }
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Checkout failed', 'error');
    }
  };

  const saveByok = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/byok', {
        method: 'PUT',
        body: JSON.stringify({
          provider,
          model,
          baseUrl,
          apiKey: apiKey || undefined,
          isEnabled: true,
        }),
      });
      setApiKey('');
      notify('BYOK key encrypted & saved!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Save failed', 'error');
    }
  };

  const testByok = async () => {
    if (!apiKey) {
      notify('Enter an API key in the input to test connection', 'info');
      return;
    }
    try {
      const res = await apiRequest<{ ok: boolean; latencyMs: number; message: string }>('/api/byok/test', {
        method: 'POST',
        body: JSON.stringify({ provider, model, baseUrl, apiKey }),
      });
      notify(`${res.message} (${res.latencyMs}ms)`, res.ok ? 'success' : 'error');
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Test failed', 'error');
    }
  };

  const deleteByok = async () => {
    await apiRequest('/api/byok', { method: 'DELETE' });
    notify('BYOK key removed', 'info');
    load();
  };

  return (
    <div className="stack">
      <h2 style={{ margin: 0, fontSize: 22 }}>AI Credits & BYOK</h2>

      <div className="grid-stats">
        <div className="card">
          <div className="muted">Available Credits</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>{summary.balance}</div>
        </div>
        <div className="card">
          <div className="muted">Monthly Allowance</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>{summary.monthlyAllowance}</div>
        </div>
        <div className="card">
          <div className="muted">Lifetime Consumed</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>{summary.lifetimeConsumed}</div>
        </div>
      </div>

      <div className="grid-2">
        <form onSubmit={saveByok} className="card stack">
          <div className="row-between">
            <h3 style={{ margin: 0, fontSize: 16 }}>
              <Key size={16} /> Bring Your Own Key (BYOK)
            </h3>
            {byok && (
              <span className="badge badge-success">
                <CheckCircle2 size={12} /> {byok.masked_key}
              </span>
            )}
          </div>
          <p className="muted" style={{ margin: 0 }}>
            When BYOK is active, your encrypted provider key powers AI replies without consuming platform credits.
          </p>
          <div>
            <label className="label">Provider</label>
            <select
              className="select"
              value={provider}
              onChange={(e) => {
                const p = e.target.value as 'gemini' | 'openai' | 'openai_compatible';
                setProvider(p);
                setModel(p === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini');
              }}
            >
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="openai_compatible">OpenAI-Compatible Endpoint</option>
            </select>
          </div>
          <div>
            <label className="label">Model</label>
            <input className="input" required value={model} onChange={(e) => setModel(e.target.value)} />
          </div>
          {provider === 'openai_compatible' && (
            <div>
              <label className="label">Base URL</label>
              <input className="input" placeholder="https://api.together.xyz/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            </div>
          )}
          <div>
            <label className="label">{byok ? 'Replace API Key (optional)' : 'API Key'}</label>
            <input
              className="input"
              type="password"
              placeholder="Paste provider API key..."
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </div>
          <div className="row-between">
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-primary" type="submit">Save Key</button>
              <button className="btn btn-secondary" type="button" onClick={testByok}>Test</button>
            </div>
            {byok && (
              <button className="btn btn-danger" type="button" onClick={deleteByok}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
          {byok && (
            <div className="muted">
              BYOK Usage: {byok.usage_requests} requests | {byok.usage_tokens.toLocaleString()} tokens
            </div>
          )}
        </form>

        <div className="card stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>
            <Zap size={16} /> Top Up AI Credits (Telegram Stars)
          </h3>
          {packages.map((p) => (
            <div key={p.id} className="row-between" style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 10 }}>
              <div>
                <strong>{p.name}</strong>
                <div className="muted">{p.credits.toLocaleString()} credits</div>
              </div>
              <button className="btn btn-primary" onClick={() => buyPackage(p.id)}>
                {p.stars} Stars
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Credit Transaction History</h3>
        {txs.length === 0 ? (
          <p className="muted">No credit transactions yet.</p>
        ) : (
          txs.map((t) => (
            <div key={t.id} className="row-between" style={{ padding: 10, background: 'var(--surface-2)', borderRadius: 8 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{t.description}</div>
                <div className="muted">{new Date(t.created_at).toLocaleString()}</div>
              </div>
              <span className={`badge ${t.amount >= 0 ? 'badge-success' : 'badge-warning'}`}>
                {t.amount >= 0 ? `+${t.amount}` : t.amount}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
