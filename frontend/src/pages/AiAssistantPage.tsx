import React, { useEffect, useState } from 'react';
import { Save, Upload, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

export const AiAssistantPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [aiTone, setAiTone] = useState('');
  const [aiEnabled, setAiEnabled] = useState(true);
  const [qualQuestions, setQualQuestions] = useState('');
  const [faqs, setFaqs] = useState<Array<{ q: string; a: string }>>([]);
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');
  const [escalationRules, setEscalationRules] = useState<Record<string, boolean>>({
    escalate_on_refund: true,
    escalate_on_custom_quote: true,
    escalate_on_uncertainty: true,
  });
  const [timezone, setTimezone] = useState('UTC');
  const [alwaysOpen, setAlwaysOpen] = useState(true);

  const [kbTitle, setKbTitle] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbList, setKbList] = useState<Array<{ id: string; title: string; content: string; source_type: string }>>([]);

  const load = () => {
    apiRequest<{
      business: {
        name: string;
        description: string;
        welcome_message: string;
        ai_tone: string;
        ai_enabled: boolean;
        qualification_questions: string[];
        faqs: Array<{ q: string; a: string }>;
        escalation_rules: Record<string, boolean>;
        operating_hours: { always_open?: boolean };
        timezone: string;
      };
      knowledgeBase: Array<{ id: string; title: string; content: string; source_type: string }>;
    }>('/api/ai-config')
      .then((d) => {
        if (d.business) {
          setName(d.business.name);
          setDescription(d.business.description || '');
          setWelcomeMessage(d.business.welcome_message || '');
          setAiTone(d.business.ai_tone || '');
          setAiEnabled(d.business.ai_enabled);
          setQualQuestions((d.business.qualification_questions || []).join('\n'));
          setFaqs(d.business.faqs || []);
          setEscalationRules(d.business.escalation_rules || escalationRules);
          setTimezone(d.business.timezone || 'UTC');
          setAlwaysOpen(d.business.operating_hours?.always_open !== false);
        }
        setKbList(d.knowledgeBase || []);
      })
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/ai-config', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          description,
          welcomeMessage,
          aiTone,
          aiEnabled,
          timezone,
          operatingHours: { timezone, always_open: alwaysOpen },
          escalationRules,
          faqs,
          qualificationQuestions: qualQuestions
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      notify('AI Assistant configuration saved!', 'success');
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Save failed', 'error');
    }
  };

  const addFaq = () => {
    if (!newFaqQ.trim() || !newFaqA.trim()) return;
    setFaqs((prev) => [...prev, { q: newFaqQ.trim(), a: newFaqA.trim() }]);
    setNewFaqQ('');
    setNewFaqA('');
  };

  const addKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/ai-config/knowledge', {
        method: 'POST',
        body: JSON.stringify({ title: kbTitle, content: kbContent }),
      });
      setKbTitle('');
      setKbContent('');
      notify('Knowledge entry added!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed', 'error');
    }
  };

  const uploadDoc = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      await apiRequest('/api/ai-config/documents', { method: 'POST', body: fd });
      notify('Document ingested into Knowledge Base!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Upload failed', 'error');
    }
  };

  const deleteKb = async (id: string) => {
    await apiRequest(`/api/ai-config/knowledge/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="stack">
      <h2 className="page-title">AI Assistant & Knowledge Base</h2>

      <form onSubmit={saveConfig} className="card stack">
        <div className="row-between">
          <h3 className="section-title">Receptionist Configuration</h3>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} />
            AI Auto-Reply Enabled
          </label>
        </div>

        <div className="grid-2">
          <div>
            <label className="label">Business Name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Timezone</label>
            <input className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="UTC, Asia/Kolkata, America/New_York" />
          </div>
        </div>

        <div>
          <label className="label">Business Description</label>
          <textarea className="textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div>
          <label className="label">Welcome Message</label>
          <textarea className="textarea" rows={2} value={welcomeMessage} onChange={(e) => setWelcomeMessage(e.target.value)} />
        </div>
        <div>
          <label className="label">AI Tone & Personality</label>
          <input className="input" value={aiTone} onChange={(e) => setAiTone(e.target.value)} />
        </div>
        <div>
          <label className="label">Qualification Questions (One per line)</label>
          <textarea className="textarea" rows={3} value={qualQuestions} onChange={(e) => setQualQuestions(e.target.value)} />
        </div>

        <hr className="divider" />
        <div className="label">Escalation & Operating Rules</div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={Boolean(escalationRules.escalate_on_refund)}
              onChange={(e) => setEscalationRules({ ...escalationRules, escalate_on_refund: e.target.checked })}
            />
            Escalate on Refund Requests
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={Boolean(escalationRules.escalate_on_custom_quote)}
              onChange={(e) => setEscalationRules({ ...escalationRules, escalate_on_custom_quote: e.target.checked })}
            />
            Escalate on Custom Quotes
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={Boolean(escalationRules.escalate_on_uncertainty)}
              onChange={(e) => setEscalationRules({ ...escalationRules, escalate_on_uncertainty: e.target.checked })}
            />
            Escalate when Uncertain
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={alwaysOpen} onChange={(e) => setAlwaysOpen(e.target.checked)} />
            24/7 AI Availability
          </label>
        </div>

        <hr className="divider" />
        <div className="label">Business FAQs ({faqs.length})</div>
        <div className="grid-2">
          <input className="input" placeholder="Question..." value={newFaqQ} onChange={(e) => setNewFaqQ(e.target.value)} />
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="input" placeholder="Answer..." value={newFaqA} onChange={(e) => setNewFaqA(e.target.value)} />
            <button type="button" className="btn btn-secondary" onClick={addFaq}>
              <Plus size={14} />
            </button>
          </div>
        </div>
        {faqs.map((f, idx) => (
          <div key={idx} className="subcard row-between">
            <div>
              <strong>Q: {f.q}</strong>
              <div className="muted">A: {f.a}</div>
            </div>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setFaqs((prev) => prev.filter((_, i) => i !== idx))}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}

        <button className="btn btn-primary" type="submit" style={{ alignSelf: 'flex-start' }}>
          <Save size={14} /> Save AI Configuration
        </button>
      </form>

      <div className="grid-2">
        <form onSubmit={addKnowledge} className="card stack">
          <h3 className="section-title">Add Knowledge Document</h3>
          <input className="input" required placeholder="Title" value={kbTitle} onChange={(e) => setKbTitle(e.target.value)} />
          <textarea className="textarea" required rows={4} placeholder="Paste accurate details..." value={kbContent} onChange={(e) => setKbContent(e.target.value)} />
          <div className="row-between">
            <button className="btn btn-primary" type="submit">
              <Plus size={14} /> Add Entry
            </button>
            <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
              <Upload size={13} /> Upload .txt/.md/.csv
              <input
                type="file"
                accept=".txt,.md,.csv,.json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadDoc(f);
                }}
              />
            </label>
          </div>
        </form>

        <div className="card stack">
          <h3 className="section-title tabular">Knowledge Base ({kbList.length})</h3>
          {kbList.length === 0 ? (
            <p className="muted">No knowledge entries yet.</p>
          ) : (
            kbList.map((k) => (
              <div key={k.id} className="subcard row-between">
                <div>
                  <strong>{k.title}</strong>
                  <div className="muted">{k.content.slice(0, 90)}...</div>
                </div>
                <button className="btn btn-danger" onClick={() => deleteKb(k.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
