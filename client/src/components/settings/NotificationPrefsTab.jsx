import React, { useState, useEffect } from 'react';
import { Bell, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { authService } from '../../services/auth.service';

const NOTIFICATION_OPTIONS = [
  { key: 'leads', label: 'Lead Assignments & Updates', desc: 'New leads assigned to you or lead status changes.' },
  { key: 'followUps', label: 'Follow-up & Callback Reminders', desc: 'Upcoming and overdue follow-up notifications.' },
  { key: 'tasks', label: 'Task Assignments & SLA Alerts', desc: 'Tasks assigned, updated, or overdue.' },
  { key: 'staffUpdates', label: 'Staff & HR Updates', desc: 'Team or staff-related operational updates.' },
  { key: 'announcements', label: 'System & Organization Announcements', desc: 'Organization-wide notices and trash warnings.' },
  { key: 'emailAlerts', label: 'Email Alerts (When Enabled)', desc: 'Receive important notifications via email.' },
];

export const NotificationPrefsTab = ({ user, onUserUpdated }) => {
  const [prefs, setPrefs] = useState({
    leads: true,
    followUps: true,
    tasks: true,
    staffUpdates: true,
    announcements: true,
    emailAlerts: false,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const current = user?.preferences?.notifications || {};
    setPrefs({
      leads: current.leads !== false,
      followUps: current.followUps !== false,
      tasks: current.tasks !== false,
      staffUpdates: current.staffUpdates !== false,
      announcements: current.announcements !== false,
      emailAlerts: Boolean(current.emailAlerts),
    });
  }, [user?.preferences?.notifications]);

  const toggle = (key) => {
    setPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authService.updateMyPreferences({ notifications: prefs });
      const updatedUser = res?.user || res?.data?.user;
      if (updatedUser) onUserUpdated?.(updatedUser);
      toast.success('Notification preferences saved');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save notification preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="access-inspector-card">
      <div className="inspector-section-header">
        <h3>Notification Preferences</h3>
        <p>Choose which non-critical CRM notifications you want to receive in your notification bell.</p>
      </div>

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {NOTIFICATION_OPTIONS.map((opt) => (
          <label
            key={opt.key}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px',
              padding: '12px 16px',
              borderRadius: '10px',
              border: '1px solid #ebd9c8',
              background: '#faf7f2',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Bell size={16} color="#5a0c1e" />
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>{opt.label}</div>
                <div style={{ fontSize: '12px', color: '#6b7280' }}>{opt.desc}</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(prefs[opt.key])}
              onChange={() => toggle(opt.key)}
              style={{ width: '18px', height: '18px', accentColor: '#5a0c1e', cursor: 'pointer' }}
            />
          </label>
        ))}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
          <button
            type="submit"
            disabled={saving}
            className="action-pill-btn"
            style={{ background: '#5a0c1e', color: '#ffffff', padding: '9px 18px' }}
          >
            <Save size={14} />
            <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
