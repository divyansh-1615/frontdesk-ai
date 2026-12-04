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
      <h2 style={{ margin: 0, fontSize: 22 }}>AI Assistant & Knowledge Base</h2>

      <form onSubmit={saveConfig} className="card stack">
        <div className="row-between">
          <h3 style={{ margin: 0, fontSize: 16 }}>Receptionist Persona</h3>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5 }}>
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
            />
            AI Auto-Reply Enabled
          </label>
        </div>

        <div>
          <label className="label">Business Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Business Description (What you offer, who you help)</label>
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
        <button className="btn btn-primary" type="submit">
          <Save size={15} /> Save AI Settings
        </button>
      </form>

      <div className="grid-2">
        <form onSubmit={addKnowledge} className="card stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>Add Knowledge / FAQ</h3>
          <input
            className="input"
            required
            placeholder="Title (e.g. Refund Policy or Mentorship Curriculum)"
            value={kbTitle}
            onChange={(e) => setKbTitle(e.target.value)}
          />
          <textarea
            className="textarea"
            required
            rows={4}
            placeholder="Paste accurate details here..."
            value={kbContent}
            onChange={(e) => setKbContent(e.target.value)}
          />
          <div className="row-between">
            <button className="btn btn-primary" type="submit">
              <Plus size={15} /> Add Entry
            </button>
            <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Upload .txt/.md/.csv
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
          <h3 style={{ margin: 0, fontSize: 16 }}>Knowledge Base ({kbList.length})</h3>
          {kbList.length === 0 ? (
            <p className="muted">No knowledge entries yet.</p>
          ) : (
            kbList.map((k) => (
              <div key={k.id} className="row-between" style={{ padding: 10, background: 'var(--surface-2)', borderRadius: 10 }}>
                <div>
                  <strong>{k.title}</strong>
                  <div className="muted">{k.content.slice(0, 90)}...</div>
                </div>
                <button className="btn btn-danger" onClick={() => deleteKb(k.id)}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
