import React from 'react';
import { ShieldCheck, Lock } from 'lucide-react';
import { ROLE_LABELS, ROLE_PERMISSIONS, hasPermission } from '../../config/roles';
import { BRANCH_LABELS } from '../../config/constants';

export const MyAccessSummaryTab = ({ user }) => {
  const role = user?.role;

  return (
    <div className="access-inspector-card">
      <div className="inspector-section-header">
        <h3>My Role &amp; Access Summary</h3>
        <p>
          Active Role: <b>{ROLE_LABELS[role] || role}</b> &bull; Branch: <b>{BRANCH_LABELS[user?.branch] || user?.branch}</b> (Read-only policy enforced by backend RBAC).
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
        {Object.entries(ROLE_PERMISSIONS).map(([resource, actions]) => (
          <div
            key={resource}
            style={{
              border: '1px solid #ebd9c8',
              borderRadius: '12px',
              padding: '14px',
              background: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '13px', fontWeight: 800, color: '#5a0c1e', textTransform: 'capitalize' }}>
              {resource}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {Object.keys(actions).map((action) => {
                const allowed = hasPermission(role, resource, action);
                return (
                  <span
                    key={action}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '9999px',
                      fontSize: '11px',
                      fontWeight: 600,
                      background: allowed ? '#ecfdf5' : '#f3f4f6',
                      color: allowed ? '#047857' : '#6b7280',
                      border: `1px solid ${allowed ? '#a7f3d0' : '#e5e7eb'}`,
                    }}
                  >
                    {allowed ? <ShieldCheck size={11} /> : <Lock size={11} />}
                    <span>{action}</span>
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
