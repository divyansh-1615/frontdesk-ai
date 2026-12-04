import React, { useEffect, useState } from 'react';
import { Search, Send, Sparkles, UserCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface Lead {
  id: string;
  customer_name: string;
  customer_username?: string;
  customer_telegram_id?: number;
  source: string;
  initial_inquiry: string;
  ai_summary: string;
  customer_intent: string;
  qualification_status: string;
  follow_up_status: string;
  creator_notes: string;
  matched_service_name?: string;
  created_at: string;
}

export const LeadsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState<{
    lead: Lead;
    conversation: { human_takeover: boolean } | null;
    messages: Array<{ id: string; sender_role: string; content: string; created_at: string }>;
  } | null>(null);
  const [notes, setNotes] = useState('');
  const [replyText, setReplyText] = useState('');
  const [simText, setSimText] = useState('');
  const [simLoading, setSimLoading] = useState(false);

  const loadLeads = () => {
    const params = new URLSearchParams();
    if (status !== 'all') params.set('status', status);
    if (search.trim()) params.set('search', search.trim());
    apiRequest<{ leads: Lead[] }>(`/api/leads?${params.toString()}`)
      .then((d) => setLeads(d.leads))
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    loadLeads();
  }, [status]);

  const openLead = async (id: string) => {
    try {
      const detail = await apiRequest<{
        lead: Lead;
        conversation: { human_takeover: boolean } | null;
        messages: Array<{ id: string; sender_role: string; content: string; created_at: string }>;
      }>(`/api/leads/${id}`);
      setSelected(detail);
      setNotes(detail.lead.creator_notes || '');
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed to load lead', 'error');
    }
  };

  const updateLead = async (patch: Record<string, string>) => {
    if (!selected) return;
    try {
      await apiRequest(`/api/leads/${selected.lead.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notify('Lead updated', 'success');
      loadLeads();
      openLead(selected.lead.id);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Update failed', 'error');
    }
  };

  const sendTakeoverReply = async () => {
    if (!selected || !replyText.trim()) return;
    try {
      await apiRequest(`/api/leads/${selected.lead.id}/takeover`, {
        method: 'POST',
        body: JSON.stringify({ humanTakeover: true, replyText }),
      });
      setReplyText('');
      notify('Reply sent & human takeover enabled', 'success');
      openLead(selected.lead.id);
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed to send reply', 'error');
    }
  };

  const runSimulator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simText.trim()) return;
    setSimLoading(true);
    try {
      const res = await apiRequest<{ reply: string; leadSummary: string; qualificationStatus: string }>(
        '/api/leads/simulate',
        {
          method: 'POST',
          body: JSON.stringify({ customerName: 'Demo Prospect', messageText: simText }),
        }
      );
      setSimText('');
      notify(`Lead captured (${res.qualificationStatus}): ${res.leadSummary}`, 'success');
      loadLeads();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Simulation failed', 'error');
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <div className="stack">
      <h2 style={{ margin: 0, fontSize: 22 }}>Leads & Qualification</h2>

      <form onSubmit={runSimulator} className="card stack">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <Sparkles size={16} color="var(--primary)" /> Test Your AI Lead Qualification Engine
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder='Try: "Hi, I have 6 months exp and want SDE mentorship + resume review"'
            value={simText}
            onChange={(e) => setSimText(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={simLoading}>
            {simLoading ? 'Qualifying...' : 'Simulate'}
          </button>
        </div>
      </form>

      <div className="card row-between">
        <div style={{ display: 'flex', gap: 8, flex: 1, minWidth: 200 }}>
          <input
            className="input"
            placeholder="Search leads by name or summary..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn btn-secondary" onClick={loadLeads}>
            <Search size={15} />
          </button>
        </div>
        <select
          className="select"
          style={{ width: 170 }}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">All Statuses</option>
          <option value="new">New</option>
          <option value="qualifying">Qualifying</option>
          <option value="qualified">Qualified</option>
          <option value="escalated">Escalated</option>
          <option value="converted">Converted</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      <div className="grid-2">
        <div className="stack">
          {leads.length === 0 ? (
            <div className="card muted">No matching leads found.</div>
          ) : (
            leads.map((l) => (
              <div
                key={l.id}
                className="card"
                style={{ cursor: 'pointer' }}
                onClick={() => openLead(l.id)}
              >
                <div className="row-between">
                  <strong>{l.customer_name}</strong>
                  <span className="badge badge-primary">{l.qualification_status}</span>
                </div>
                <div className="muted" style={{ marginTop: 6 }}>
                  {l.ai_summary || l.initial_inquiry}
                </div>
                <div className="row-between" style={{ marginTop: 8 }}>
                  <span className="badge badge-warning">{l.customer_intent}</span>
                  <span className="muted">{l.source}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {selected && (
          <div className="card stack">
            <div className="row-between">
              <h3 style={{ margin: 0 }}>{selected.lead.customer_name}</h3>
              <span className="badge badge-success">{selected.lead.follow_up_status}</span>
            </div>
            <div className="muted">
              Telegram ID: {selected.lead.customer_telegram_id || 'N/A'} | Intent: {selected.lead.customer_intent}
            </div>
            <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13.5 }}>
              <strong>AI Summary:</strong> {selected.lead.ai_summary}
            </div>

            <div className="row-between">
              <select
                className="select"
                value={selected.lead.qualification_status}
                onChange={(e) => updateLead({ qualificationStatus: e.target.value })}
              >
                <option value="new">New</option>
                <option value="qualifying">Qualifying</option>
                <option value="qualified">Qualified</option>
                <option value="escalated">Escalated</option>
                <option value="converted">Converted</option>
                <option value="archived">Archived</option>
              </select>
              <select
                className="select"
                value={selected.lead.follow_up_status}
                onChange={(e) => updateLead({ followUpStatus: e.target.value })}
              >
                <option value="pending">Pending Follow-up</option>
                <option value="contacted">Contacted</option>
                <option value="scheduled">Scheduled</option>
                <option value="completed">Completed</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label className="label">Creator Notes</label>
              <textarea
                className="textarea"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <button
                className="btn btn-secondary"
                style={{ marginTop: 6 }}
                onClick={() => updateLead({ creatorNotes: notes })}
              >
                Save Notes
              </button>
            </div>

            <div>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <span className="label" style={{ margin: 0 }}>Conversation</span>
                {selected.conversation?.human_takeover && (
                  <span className="badge badge-warning">
                    <UserCheck size={12} /> Human Takeover Active
                  </span>
                )}
              </div>
              <div
                style={{
                  maxHeight: 200,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: 8,
                  background: 'var(--surface-2)',
                  borderRadius: 10,
                }}
              >
                {selected.messages.map((m) => (
                  <div key={m.id} style={{ fontSize: 13 }}>
                    <strong>{m.sender_role}:</strong> {m.content}
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <input
                  className="input"
                  placeholder="Take over & reply directly..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
                <button className="btn btn-primary" onClick={sendTakeoverReply}>
                  <Send size={14} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
