import React, { useEffect, useState } from 'react';
import { Calendar, Check, X, Clock, Plus } from 'lucide-react';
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

interface AvailabilityRule {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const BookingsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');

  const [checkDate, setCheckDate] = useState(new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<Array<{ start: string; end: string; available: boolean }>>([]);

  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [slotDuration, setSlotDuration] = useState('30');

  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleStart, setRescheduleStart] = useState('');
  const [rescheduleEnd, setRescheduleEnd] = useState('');

  const load = () => {
    apiRequest<{ bookings: Booking[]; availabilityRules: AvailabilityRule[] }>('/api/bookings')
      .then((d) => {
        setBookings(d.bookings);
        setRules(d.availabilityRules || []);
      })
      .catch((e) => notify(e.message, 'error'));
  };

  const loadSlots = (dateStr: string) => {
    apiRequest<{ slots: typeof slots }>(`/api/bookings/slots?date=${dateStr}`)
      .then((d) => setSlots(d.slots))
      .catch(() => {});
  };

  useEffect(() => {
    load();
    loadSlots(checkDate);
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
      loadSlots(checkDate);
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
      loadSlots(checkDate);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed', 'error');
    }
  };

  const submitReschedule = async (id: string) => {
    if (!rescheduleStart || !rescheduleEnd) return;
    try {
      await apiRequest(`/api/bookings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          slotStart: new Date(rescheduleStart).toISOString(),
          slotEnd: new Date(rescheduleEnd).toISOString(),
        }),
      });
      setRescheduleId(null);
      notify('Booking rescheduled!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Reschedule failed', 'error');
    }
  };

  const addRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/bookings/availability', {
        method: 'POST',
        body: JSON.stringify({
          dayOfWeek: Number(dayOfWeek),
          startTime,
          endTime,
          slotDurationMinutes: Number(slotDuration),
        }),
      });
      notify('Availability rule saved!', 'success');
      load();
      loadSlots(checkDate);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed', 'error');
    }
  };

  return (
    <div className="stack">
      <h2 className="page-title">Bookings & Calendar</h2>

      <div className="grid-2">
        <form onSubmit={createBooking} className="card stack">
          <h3 className="section-title">Create Booking</h3>
          <div>
            <label className="label">Client Name</label>
            <input className="input" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          </div>
          <div className="row-between">
            <div style={{ flex: 1 }}>
              <label className="label">Start Time</label>
              <input className="input" type="datetime-local" required value={slotStart} onChange={(e) => setSlotStart(e.target.value)} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="label">End Time</label>
              <input className="input" type="datetime-local" required value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} />
            </div>
          </div>
          <button className="btn btn-primary" type="submit" style={{ alignSelf: 'flex-start' }}>
            <Calendar size={14} /> Schedule Booking
          </button>
        </form>

        <form onSubmit={addRule} className="card stack">
          <h3 className="section-title">Weekly Availability Rules</h3>
          <div className="row-between">
            <select className="select" style={{ flex: 1 }} value={dayOfWeek} onChange={(e) => setDayOfWeek(e.target.value)}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
            <input className="input" style={{ flex: 1 }} type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            <input className="input" style={{ flex: 1 }} type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            <input className="input" style={{ width: 80 }} type="number" min="15" value={slotDuration} onChange={(e) => setSlotDuration(e.target.value)} title="Duration (min)" />
          </div>
          <button className="btn btn-secondary" type="submit" style={{ alignSelf: 'flex-start' }}>
            <Plus size={14} /> Save Hours
          </button>
          {rules.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {rules.map((r) => (
                <span key={r.id} className="badge badge-primary tabular">
                  {DAYS[r.day_of_week]} {r.start_time}-{r.end_time} ({r.slot_duration_minutes}m)
                </span>
              ))}
            </div>
          )}
        </form>
      </div>

      <div className="card stack">
        <div className="row-between">
          <h3 className="section-title">Available Time Slots</h3>
          <input
            className="input"
            type="date"
            style={{ width: 170 }}
            value={checkDate}
            onChange={(e) => {
              setCheckDate(e.target.value);
              loadSlots(e.target.value);
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {slots.map((s) => (
            <button
              key={s.start}
              type="button"
              disabled={!s.available}
              className={`btn ${s.available ? 'btn-secondary' : ''}`}
              style={{ fontSize: 12, padding: '6px 10px' }}
              onClick={() => {
                setSlotStart(s.start.slice(0, 16));
                setSlotEnd(s.end.slice(0, 16));
                notify('Selected slot into booking form', 'info');
              }}
            >
              <Clock size={12} /> {new Date(s.start).toISOString().slice(11, 16)} UTC
            </button>
          ))}
        </div>
      </div>

      <div className="card stack">
        <h3 className="section-title tabular">Bookings ({bookings.length})</h3>
        {bookings.length === 0 ? (
          <p className="muted">No bookings yet.</p>
        ) : (
          bookings.map((b) => (
            <div key={b.id} className="subcard stack" style={{ gap: 8 }}>
              <div className="row-between">
                <div>
                  <strong>{b.customer_name}</strong>{' '}
                  <span className="badge badge-primary">{b.status}</span>
                  <div className="muted tabular">
                    {new Date(b.slot_start).toLocaleString()} – {new Date(b.slot_end).toLocaleTimeString()} ({b.timezone})
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {b.status === 'pending' && (
                    <button className="btn btn-primary" onClick={() => updateStatus(b.id, 'confirmed')}>
                      <Check size={13} /> Confirm
                    </button>
                  )}
                  {b.status !== 'canceled' && (
                    <>
                      <button className="btn btn-secondary" onClick={() => setRescheduleId(rescheduleId === b.id ? null : b.id)}>
                        Reschedule
                      </button>
                      <button className="btn btn-danger" onClick={() => updateStatus(b.id, 'canceled')}>
                        <X size={13} /> Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
              {rescheduleId === b.id && (
                <div className="row-between">
                  <input className="input" type="datetime-local" style={{ flex: 1 }} value={rescheduleStart} onChange={(e) => setRescheduleStart(e.target.value)} />
                  <input className="input" type="datetime-local" style={{ flex: 1 }} value={rescheduleEnd} onChange={(e) => setRescheduleEnd(e.target.value)} />
                  <button className="btn btn-primary" onClick={() => submitReschedule(b.id)}>Save</button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
