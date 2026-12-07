import React, { useState, useEffect, useMemo } from 'react';
import { Layout, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { authService } from '../../services/auth.service';
import { NAV_ITEMS } from '../../config/constants';

const LANDING_OPTIONS = [
  { key: 'dashboard', path: '/dashboard', label: 'Dashboard' },
  { key: 'leads', path: '/leads', label: 'Lead Management' },
  { key: 'pipeline', path: '/pipeline', label: 'Student Pipeline' },
  { key: 'tasks', path: '/tasks', label: 'Tasks & Follow-ups' },
  { key: 'students', path: '/students', label: 'Student 360 Directory' },
];

export const WorkspacePrefsTab = ({ user, onUserUpdated }) => {
  const allowedLandings = useMemo(() => {
    return LANDING_OPTIONS.filter((opt) => {
      const nav = NAV_ITEMS.find((item) => item.path === opt.path);
      if (!nav || !nav.roles) return true;
      return user?.role && nav.roles.includes(user.role);
    });
  }, [user?.role]);

  const [defaultLandingPage, setDefaultLandingPage] = useState('dashboard');
  const [leadsDefaultView, setLeadsDefaultView] = useState('table');
  const [defaultPageSize, setDefaultPageSize] = useState(20);
  const [tableDensity, setTableDensity] = useState('comfortable');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const p = user?.preferences || {};
    setDefaultLandingPage(p.defaultLandingPage || 'dashboard');
    setLeadsDefaultView(p.leadsDefaultView || 'table');
    setDefaultPageSize(p.defaultPageSize || 20);
    setTableDensity(p.tableDensity || 'comfortable');
  }, [user?.preferences]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authService.updateMyPreferences({
        defaultLandingPage,
        leadsDefaultView,
        defaultPageSize: Number(defaultPageSize),
        tableDensity,
      });
      const updatedUser = res?.user || res?.data?.user;
      if (updatedUser) onUserUpdated?.(updatedUser);
      toast.success('Workspace preferences saved');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save workspace preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="access-inspector-card">
      <div className="inspector-section-header">
        <h3>Workspace &amp; Display Preferences</h3>
        <p>Customize your default landing page, table view, and pagination size across CRM modules.</p>
      </div>

      <form onSubmit={handleSave} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Default Landing Page</label>
          <select
            value={defaultLandingPage}
            onChange={(e) => setDefaultLandingPage(e.target.value)}
            style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px', background: '#ffffff' }}
          >
            {allowedLandings.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Leads Default View</label>
          <select
            value={leadsDefaultView}
            onChange={(e) => setLeadsDefaultView(e.target.value)}
            style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px', background: '#ffffff' }}
          >
            <option value="table">Directory Table</option>
            <option value="cards">Inquiry Cards</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Default Rows Per Page</label>
          <select
            value={defaultPageSize}
            onChange={(e) => setDefaultPageSize(Number(e.target.value))}
            style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px', background: '#ffffff' }}
          >
            <option value={10}>10 records</option>
            <option value={20}>20 records</option>
            <option value={50}>50 records</option>
            <option value={100}>100 records</option>
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Table Density</label>
          <select
            value={tableDensity}
            onChange={(e) => setTableDensity(e.target.value)}
            style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px', background: '#ffffff' }}
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </div>

        <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
          <span style={{ fontSize: '12px', color: '#6b7280', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Layout size={14} color="#5a0c1e" />
            <span>Preferences apply automatically on your next page visit or login.</span>
          </span>
          <button
            type="submit"
            disabled={saving}
            className="action-pill-btn"
            style={{ background: '#5a0c1e', color: '#ffffff', padding: '9px 18px' }}
          >
            <Save size={14} />
            <span>{saving ? 'Saving...' : 'Save Workspace Defaults'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
