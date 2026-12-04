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

interface Order {
  id: string;
  order_type: string;
  item_title: string;
  amount_stars: number;
  status: string;
  buyer_telegram_id: number;
  created_at: string;
}

export const PaymentsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [view, setView] = useState<'payments' | 'orders'>('payments');

  const load = () => {
    apiRequest<{ payments: Payment[]; orders: Order[] }>('/api/payments')
      .then((d) => {
        setPayments(d.payments);
        setOrders(d.orders || []);
      })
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
      <div className="row-between">
        <div>
          <h2 className="page-title">Payments & Orders</h2>
          <p className="muted" style={{ margin: '2px 0 0' }}>
            0% platform commission — keep 100% of your Telegram Stars (XTR) revenue.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className={`btn ${view === 'payments' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('payments')}>
            Payments ({payments.length})
          </button>
          <button className={`btn ${view === 'orders' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('orders')}>
            Orders ({orders.length})
          </button>
        </div>
      </div>

      <div className="card stack">
        {view === 'payments' ? (
          payments.length === 0 ? (
            <p className="muted">No payment transactions yet.</p>
          ) : (
            payments.map((p) => (
              <div key={p.id} className="subcard row-between">
                <div>
                  <strong>{p.item_title}</strong> ({p.order_type}){' '}
                  <span className={`badge ${p.status === 'succeeded' ? 'badge-success' : p.status === 'refunded' ? 'badge-warning' : 'badge-danger'}`}>
                    {p.status}
                  </span>
                  <div className="muted tabular">
                    {p.amount} {p.currency} | Payer TG ID: {p.payer_telegram_id} | {new Date(p.created_at).toLocaleDateString()}
                  </div>
                </div>
                {p.status === 'succeeded' && (
                  <button className="btn btn-secondary" onClick={() => refund(p.id)}>
                    <RotateCcw size={13} /> Refund
                  </button>
                )}
              </div>
            ))
          )
        ) : orders.length === 0 ? (
          <p className="muted">No orders yet.</p>
        ) : (
          orders.map((o) => (
            <div key={o.id} className="subcard row-between">
              <div>
                <strong>{o.item_title}</strong> ({o.order_type}){' '}
                <span className="badge badge-primary">{o.status}</span>
                <div className="muted tabular">
                  {o.amount_stars} XTR | Buyer TG ID: {o.buyer_telegram_id} | {new Date(o.created_at).toLocaleDateString()}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
