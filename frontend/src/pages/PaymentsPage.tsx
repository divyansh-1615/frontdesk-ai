import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface Payment {
  id: string;
  order_type: string;
  item_title: string;
  amount: number;
  currency: string;
  status: string;
  payer_telegram_id: number;
  created_at: string;
}

export const PaymentsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [payments, setPayments] = useState<Payment[]>([]);

  const load = () => {
    apiRequest<{ payments: Payment[] }>('/api/payments')
      .then((d) => setPayments(d.payments))
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  const refund = async (id: string) => {
    try {
      await apiRequest(`/api/payments/${id}/refund`, { method: 'POST', body: '{}' });
      notify('Refund processed', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Refund failed', 'error');
    }
  };

  return (
    <div className="stack">
      <div>
        <h2 style={{ margin: 0, fontSize: 22 }}>Payments & Orders</h2>
        <p className="muted" style={{ margin: '4px 0 0' }}>
          0% platform commission — all Telegram Stars (XTR) revenue goes directly to you.
        </p>
      </div>

      <div className="card stack">
        {payments.length === 0 ? (
          <p className="muted">No payment transactions yet.</p>
        ) : (
          payments.map((p) => (
            <div key={p.id} className="row-between" style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 10 }}>
              <div>
                <strong>{p.item_title}</strong> ({p.order_type}){' '}
                <span className={`badge ${p.status === 'succeeded' ? 'badge-success' : p.status === 'refunded' ? 'badge-warning' : 'badge-danger'}`}>
                  {p.status}
                </span>
                <div className="muted">
                  {p.amount} {p.currency} | Payer TG ID: {p.payer_telegram_id} | {new Date(p.created_at).toLocaleDateString()}
                </div>
              </div>
              {p.status === 'succeeded' && (
                <button className="btn btn-secondary" onClick={() => refund(p.id)}>
                  <RotateCcw size={14} /> Refund
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
