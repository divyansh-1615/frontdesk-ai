import React, { useEffect, useState } from 'react';
import { Calendar, Check, X } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface Booking {
  id: string;
  customer_name: string;
  service_name?: string;
  slot_start: string;
  slot_end: string;
  timezone: string;
  status: string;
  meeting_link: string;
}

export const BookingsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');

  const load = () => {
    apiRequest<{ bookings: Booking[] }>('/api/bookings')
      .then((d) => setBookings(d.bookings))
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  const createBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          customerName,
          customerTelegramId: 100001,
          slotStart: new Date(slotStart).toISOString(),
          slotEnd: new Date(slotEnd).toISOString(),
        }),
      });
      setCustomerName('');
      notify('Booking created (double-booking protected)!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Booking failed', 'error');
    }
  };

  const updateStatus = async (id: string, status: string) => {
    try {
      await apiRequest(`/api/bookings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Booking ${status}`, 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed', 'error');
    }
  };

  return (
    <div className="stack">
      <h2 style={{ margin: 0, fontSize: 22 }}>Bookings & Calendar</h2>

      <form onSubmit={createBooking} className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Schedule Manual Booking</h3>
        <div className="grid-2">
          <div>
            <label className="label">Client Name</label>
            <input className="input" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          </div>
          <div>
            <label className="label">Start Time</label>
            <input className="input" type="datetime-local" required value={slotStart} onChange={(e) => setSlotStart(e.target.value)} />
          </div>
          <div>
            <label className="label">End Time</label>
            <input className="input" type="datetime-local" required value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} />
          </div>
        </div>
        <button className="btn btn-primary" type="submit" style={{ alignSelf: 'flex-start' }}>
          <Calendar size={15} /> Create Booking
        </button>
      </form>

      <div className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Upcoming & Past Bookings</h3>
        {bookings.length === 0 ? (
          <p className="muted">No bookings yet.</p>
        ) : (
          bookings.map((b) => (
            <div key={b.id} className="row-between" style={{ padding: 12, background: 'var(--surface-2)', borderRadius: 10 }}>
              <div>
                <strong>{b.customer_name}</strong>{' '}
                <span className="badge badge-primary">{b.status}</span>
                <div className="muted">
                  {new Date(b.slot_start).toLocaleString()} – {new Date(b.slot_end).toLocaleTimeString()} ({b.timezone})
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {b.status === 'pending' && (
                  <button className="btn btn-primary" onClick={() => updateStatus(b.id, 'confirmed')}>
                    <Check size={14} /> Confirm
                  </button>
                )}
                {b.status !== 'canceled' && (
                  <button className="btn btn-danger" onClick={() => updateStatus(b.id, 'canceled')}>
                    <X size={14} /> Cancel
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
