import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Upload, Copy, Edit3 } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface Service {
  id: string;
  name: string;
  description: string;
  category: string;
  price_stars: number;
  price_usd_cents: number;
  duration_minutes: number | null;
  requires_booking: boolean;
  availability_note: string;
  meeting_link_template: string;
  is_active: boolean;
}

interface Product {
  id: string;
  title: string;
  description: string;
  product_type: string;
  price_stars: number;
  file_name: string | null;
  external_url: string | null;
  download_count: number;
}

export const ServicesPage: React.FC<{
  botUsername: string;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ botUsername, notify }) => {
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('consultation');
  const [priceStars, setPriceStars] = useState('100');
  const [duration, setDuration] = useState('30');
  const [meetingLink, setMeetingLink] = useState('');

  const [prodTitle, setProdTitle] = useState('');
  const [prodType, setProdType] = useState('pdf');
  const [prodDesc, setProdDesc] = useState('');
  const [prodStars, setProdStars] = useState('50');
  const [prodUrl, setProdUrl] = useState('');

  const load = () => {
    apiRequest<{ services: Service[] }>('/api/services')
      .then((d) => setServices(d.services))
      .catch((e) => notify(e.message, 'error'));
    apiRequest<{ products: Product[] }>('/api/products')
      .then((d) => setProducts(d.products))
      .catch((e) => notify(e.message, 'error'));
  };

  useEffect(() => {
    load();
  }, []);

  const saveService = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name,
        description,
        category,
        priceStars: Number(priceStars),
        priceUsdCents: Number(priceStars) * 2,
        durationMinutes: Number(duration) || 30,
        meetingLinkTemplate: meetingLink,
      };
      if (editingId) {
        await apiRequest(`/api/services/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify('Service updated!', 'success');
        setEditingId(null);
      } else {
        await apiRequest('/api/services', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Service created!', 'success');
      }
      setName('');
      setDescription('');
      setMeetingLink('');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed', 'error');
    }
  };

  const startEdit = (s: Service) => {
    setEditingId(s.id);
    setName(s.name);
    setDescription(s.description);
    setCategory(s.category);
    setPriceStars(String(s.price_stars));
    setDuration(String(s.duration_minutes ?? 30));
    setMeetingLink(s.meeting_link_template || '');
  };

  const toggleService = async (s: Service) => {
    await apiRequest(`/api/services/${s.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !s.is_active }),
    });
    load();
  };

  const deleteService = async (id: string) => {
    await apiRequest(`/api/services/${id}`, { method: 'DELETE' });
    notify('Service deleted', 'info');
    load();
  };

  const addProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          title: prodTitle,
          productType: prodType,
          description: prodDesc,
          priceStars: Number(prodStars),
          priceUsdCents: Number(prodStars) * 2,
          externalUrl: prodUrl || undefined,
        }),
      });
      setProdTitle('');
      setProdDesc('');
      setProdUrl('');
      notify('Digital product created!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Failed', 'error');
    }
  };

  const uploadProductFile = async (productId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      await apiRequest(`/api/products/${productId}/upload`, { method: 'POST', body: fd });
      notify('File attached to digital product!', 'success');
      load();
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Upload failed', 'error');
    }
  };

  return (
    <div className="stack">
      <h2 className="page-title">Services & Digital Products</h2>

      <div className="grid-2">
        <form onSubmit={saveService} className="card stack">
          <div className="row-between">
            <h3 className="section-title">{editingId ? 'Edit Service' : 'Create Paid Service'}</h3>
            {editingId && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setEditingId(null);
                  setName('');
                  setDescription('');
                }}
              >
                Cancel
              </button>
            )}
          </div>
          <div>
            <label className="label">Service Name</label>
            <input className="input" required placeholder="e.g. 1:1 Resume Review" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="consultation">Paid Consultation</option>
              <option value="resume_review">Resume Review</option>
              <option value="mentorship">Mentorship Session</option>
              <option value="priority_dm">Priority DM</option>
              <option value="digital_service">Digital Service</option>
              <option value="custom">Custom</option>
            </select>
          </div>
          <div className="row-between">
            <div style={{ flex: 1 }}>
              <label className="label">Price (Telegram Stars)</label>
              <input className="input" type="number" min="0" value={priceStars} onChange={(e) => setPriceStars(e.target.value)} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="label">Duration (mins)</label>
              <input className="input" type="number" min="5" value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">Meeting Link (Optional)</label>
            <input className="input" placeholder="https://cal.com/you or Zoom link" value={meetingLink} onChange={(e) => setMeetingLink(e.target.value)} />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <button className="btn btn-primary" type="submit">
            <Plus size={14} /> {editingId ? 'Save Changes' : 'Add Service'}
          </button>
        </form>

        <form onSubmit={addProduct} className="card stack">
          <h3 className="section-title">Create Digital Product</h3>
          <div>
            <label className="label">Product Title</label>
            <input className="input" required placeholder="e.g. System Design Interview Guide" value={prodTitle} onChange={(e) => setProdTitle(e.target.value)} />
          </div>
          <div className="row-between">
            <div style={{ flex: 1 }}>
              <label className="label">Type</label>
              <select className="select" value={prodType} onChange={(e) => setProdType(e.target.value)}>
                <option value="pdf">PDF</option>
                <option value="guide">Guide</option>
                <option value="template">Template</option>
                <option value="report">Report</option>
                <option value="resource">Learning Material</option>
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <label className="label">Price (Stars)</label>
              <input className="input" type="number" min="0" value={prodStars} onChange={(e) => setProdStars(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">External Delivery URL (Optional)</label>
            <input className="input" placeholder="https://... or upload file below" value={prodUrl} onChange={(e) => setProdUrl(e.target.value)} />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="textarea" rows={2} value={prodDesc} onChange={(e) => setProdDesc(e.target.value)} />
          </div>
          <button className="btn btn-primary" type="submit">
            <Plus size={14} /> Add Digital Product
          </button>
        </form>
      </div>

      <div className="card stack">
        <h3 className="section-title tabular">Your Services ({services.length})</h3>
        {services.length === 0 ? (
          <p className="muted">No services configured yet.</p>
        ) : (
          services.map((s) => (
            <div key={s.id} className="subcard row-between">
              <div>
                <strong>{s.name}</strong>{' '}
                <span className="badge badge-primary tabular">{s.price_stars} Stars</span>
                <div className="muted">{s.description}</div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(`https://t.me/${botUsername}?start=svc_${s.id}`);
                    notify('Shareable service link copied!', 'success');
                  }}
                >
                  <Copy size={13} /> Link
                </button>
                <button className="btn btn-secondary" onClick={() => startEdit(s)}>
                  <Edit3 size={13} />
                </button>
                <button className="btn btn-secondary" onClick={() => toggleService(s)}>
                  {s.is_active ? 'Active' : 'Paused'}
                </button>
                <button className="btn btn-danger" onClick={() => deleteService(s.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="card stack">
        <h3 className="section-title tabular">Your Digital Products ({products.length})</h3>
        {products.length === 0 ? (
          <p className="muted">No digital products yet.</p>
        ) : (
          products.map((p) => (
            <div key={p.id} className="subcard row-between">
              <div>
                <strong>{p.title}</strong>{' '}
                <span className="badge badge-success tabular">{p.price_stars} Stars</span>
                <div className="muted tabular">
                  File: {p.file_name || p.external_url || 'No file attached'} | Downloads: {p.download_count}
                </div>
              </div>
              <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> Upload File
                <input
                  type="file"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadProductFile(p.id, f);
                  }}
                />
              </label>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
