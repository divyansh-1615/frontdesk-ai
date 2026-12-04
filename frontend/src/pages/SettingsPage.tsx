import React, { useEffect, useState } from 'react';
import { Copy, Share2, Plus, Trash2, CheckCircle2, Save } from 'lucide-react';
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
  const [customFooter, setCustomFooter] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [privacyHideHandle, setPrivacyHideHandle] = useState(false);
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
      business: { branding_enabled: boolean; custom_brand_footer: string };
      referrals: unknown[];
    }>('/api/referrals')
      .then((d) => {
        setReferralLink(d.referralLink);
        setFrontDeskLink(d.frontDeskLink);
        setBrandingEnabled(d.business?.branding_enabled ?? true);
        setCustomFooter(d.business?.custom_brand_footer ?? '');
        setReferralsCount(d.referrals.length);
      })
      .catch(() => {});

    apiRequest<{ business: { notifications_enabled?: boolean; privacy_hide_customer_handle?: boolean } }>('/api/auth/me')
      .then((d) => {
        if (d.business) {
          setNotificationsEnabled(d.business.notifications_enabled !== false);
          setPrivacyHideHandle(Boolean(d.business.privacy_hide_customer_handle));
        }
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

  const saveSettings = async () => {
    await apiRequest('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        brandingEnabled,
        customBrandFooter: customFooter,
        notificationsEnabled,
        privacyHideCustomerHandle: privacyHideHandle,
      }),
    });
    notify('Settings saved!', 'success');
  };

  return (
    <div className="stack">
      <h2 className="page-title">Channels, Growth & Settings</h2>

      <div className="grid-2">
        <form onSubmit={connectChat} className="card stack">
          <h3 className="section-title">Connect Telegram Channel or Group</h3>
          <p className="muted" style={{ margin: 0 }}>
            1. Add <strong>@frontdeskerbot</strong> as an Administrator in your channel or group.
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
            <Plus size={14} /> Verify & Connect
          </button>
        </form>

        <div className="card stack">
          <h3 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Share2 size={15} color="var(--primary)" /> Growth & Referral Engine
          </h3>
          <div>
            <label className="label">Shareable Front Desk Link</label>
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
        </div>
      </div>

      <div className="card stack">
        <h3 className="section-title">Branding, Notifications & Privacy</h3>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={brandingEnabled} onChange={(e) => setBrandingEnabled(e.target.checked)} />
          Show "Create your own AI Front Desk → @frontdeskerbot" attribution footer
        </label>
        <div>
          <label className="label">Custom Brand Footer (Optional)</label>
          <input className="input" placeholder="e.g. Powered by Acme Mentorship" value={customFooter} onChange={(e) => setCustomFooter(e.target.value)} />
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={notificationsEnabled} onChange={(e) => setNotificationsEnabled(e.target.checked)} />
          Send Telegram notifications on lead escalations & payments
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={privacyHideHandle} onChange={(e) => setPrivacyHideHandle(e.target.checked)} />
          Privacy mode: mask customer @usernames in exports
        </label>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={saveSettings}>
          <Save size={14} /> Save Preferences
        </button>
      </div>

      <div className="card stack">
        <h3 className="section-title tabular">Connected Channels ({channels.length}) & Groups ({groups.length})</h3>
        {channels.length === 0 && groups.length === 0 ? (
          <p className="muted">No channels or groups connected yet.</p>
        ) : (
          [...channels.map((c) => ({ ...c, kind: 'channel' as const })), ...groups.map((g) => ({ ...g, kind: 'group' as const }))].map(
            (item) => (
              <div key={item.id} className="subcard row-between">
                <div>
                  <strong>{item.title}</strong> <span className="badge badge-primary">{item.kind}</span>{' '}
                  {item.bot_is_admin && (
                    <span className="badge badge-success">
                      <CheckCircle2 size={12} /> Admin Verified
                    </span>
                  )}
                </div>
                <button className="btn btn-danger" onClick={() => removeChat(item.kind, item.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            )
          )
        )}
      </div>
    </div>
  );
};
