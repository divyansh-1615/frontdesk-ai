import React, { useEffect, useState } from 'react';
import { Copy, Share2, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

export const SettingsPage: React.FC<{
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ notify }) => {
  const [channels, setChannels] = useState<Array<{ id: string; title: string; username: string | null; bot_is_admin: boolean }>>([]);
  const [groups, setGroups] = useState<Array<{ id: string; title: string; username: string | null; bot_is_admin: boolean }>>([]);
  const [chatIdentifier, setChatIdentifier] = useState('');
  const [chatKind, setChatKind] = useState<'channel' | 'group'>('channel');

  const [referralLink, setReferralLink] = useState('');
  const [frontDeskLink, setFrontDeskLink] = useState('');
  const [brandingEnabled, setBrandingEnabled] = useState(true);
  const [referralsCount, setReferralsCount] = useState(0);

  const load = () => {
    apiRequest<{ channels: typeof channels; groups: typeof groups }>('/api/channels')
      .then((d) => {
        setChannels(d.channels);
        setGroups(d.groups);
      })
      .catch(() => {});

    apiRequest<{
      referralLink: string;
      frontDeskLink: string;
      business: { branding_enabled: boolean };
      referrals: unknown[];
    }>('/api/referrals')
      .then((d) => {
        setReferralLink(d.referralLink);
        setFrontDeskLink(d.frontDeskLink);
        setBrandingEnabled(d.business?.branding_enabled ?? true);
        setReferralsCount(d.referrals.length);
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const connectChat = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/channels/connect', {
        method: 'POST',
        body: JSON.stringify({ chatIdentifier, kind: chatKind }),
      });
      setChatIdentifier('');
      notify(`Connected ${chatKind}!`, 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Connection failed', 'error');
    }
  };

  const removeChat = async (kind: 'channel' | 'group', id: string) => {
    await apiRequest(`/api/channels/${kind}/${id}`, { method: 'DELETE' });
    load();
  };

  const toggleBranding = async (val: boolean) => {
    setBrandingEnabled(val);
    await apiRequest('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ brandingEnabled: val }),
    });
    notify('Branding setting updated', 'success');
  };

  return (
    <div className="stack">
      <h2 style={{ margin: 0, fontSize: 22 }}>Channels, Growth & Settings</h2>

      <div className="grid-2">
        <form onSubmit={connectChat} className="card stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>Connect Telegram Channel or Group</h3>
          <p className="muted" style={{ margin: 0 }}>
            1. Add your Frontdesk bot as an Administrator in your channel or group.
            <br />
            2. Enter the @username or numeric chat ID below to verify permissions.
          </p>
          <select className="select" value={chatKind} onChange={(e) => setChatKind(e.target.value as 'channel' | 'group')}>
            <option value="channel">Telegram Channel</option>
            <option value="group">Telegram Group / Supergroup</option>
          </select>
          <input
            className="input"
            required
            placeholder="@mychannel or -1001234567890"
            value={chatIdentifier}
            onChange={(e) => setChatIdentifier(e.target.value)}
          />
          <button className="btn btn-primary" type="submit">
            <Plus size={15} /> Verify & Connect
          </button>
        </form>

        <div className="card stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>
            <Share2 size={16} /> Growth & Referral Engine
          </h3>
          <div>
            <label className="label">Your Shareable Front Desk Link</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="input" readOnly value={frontDeskLink} />
              <button
                className="btn btn-secondary"
                onClick={() => {
                  navigator.clipboard.writeText(frontDeskLink);
                  notify('Front Desk link copied!', 'success');
                }}
              >
                <Copy size={14} />
              </button>
            </div>
          </div>
          <div>
            <label className="label">Creator Referral Link ({referralsCount} signups)</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="input" readOnly value={referralLink} />
              <button
                className="btn btn-secondary"
                onClick={() => {
                  navigator.clipboard.writeText(referralLink);
                  notify('Referral link copied!', 'success');
                }}
              >
                <Copy size={14} />
              </button>
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
            <input
              type="checkbox"
              checked={brandingEnabled}
              onChange={(e) => toggleBranding(e.target.checked)}
            />
            Show "Create your own AI Front Desk" footer
          </label>
        </div>
      </div>

      <div className="card stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Connected Channels ({channels.length}) & Groups ({groups.length})</h3>
        {[...channels.map((c) => ({ ...c, kind: 'channel' as const })), ...groups.map((g) => ({ ...g, kind: 'group' as const }))].map(
          (item) => (
            <div key={item.id} className="row-between" style={{ padding: 10, background: 'var(--surface-2)', borderRadius: 10 }}>
              <div>
                <strong>{item.title}</strong> <span className="badge badge-primary">{item.kind}</span>{' '}
                {item.bot_is_admin && (
                  <span className="badge badge-success">
                    <CheckCircle2 size={12} /> Admin Verified
                  </span>
                )}
              </div>
              <button className="btn btn-danger" onClick={() => removeChat(item.kind, item.id)}>
                <Trash2 size={14} />
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
};
