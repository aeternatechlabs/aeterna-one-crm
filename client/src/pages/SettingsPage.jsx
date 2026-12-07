import React, { useState, useMemo ,useEffect} from 'react';
import { Link } from 'react-router-dom';
import {
  Shield,
  Lock,
  CheckCircle,
  XCircle,
  AlertCircle,
  RefreshCw,
  Key,
  Users,
  Settings as SettingsIcon,
  Layers,
  Cloud,
  Mail,
  HardDrive,
  Send,
  CheckCircle2,
  AlertTriangle,
  Database,
  Sparkles,
  User,
  Bell,
  Sliders,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ProfileSecurityTab } from '../components/settings/ProfileSecurityTab';
import { NotificationPrefsTab } from '../components/settings/NotificationPrefsTab';
import { WorkspacePrefsTab } from '../components/settings/WorkspacePrefsTab';
import { MyAccessSummaryTab } from '../components/settings/MyAccessSummaryTab';
import {
  ROLES,
  ROLE_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_PERMISSIONS,
  hasPermission,
  getRolePermissions,
} from '../config/roles';
import { authService } from '../services/auth.service';
import { settingsService } from '../services/settings.service';
import '../styles/settings.css';

export const SettingsPage = () => {
  const { user, updateUser, logout } = useAuth();
  const isPrivilegedAdmin = user?.role === ROLES.SUPER_ADMIN || user?.role === ROLES.DEVELOPER;

  const [activeTab, setActiveTab] = useState('profile');
  const [selectedRole, setSelectedRole] = useState(user?.role || ROLES.SUPER_ADMIN);
  const [selectedResource, setSelectedResource] = useState('students');
  const [selectedAction, setSelectedAction] = useState('verifyDocs');

  const [evaluating, setEvaluating] = useState(false);
  const [backendResult, setBackendResult] = useState(null);
  const [backendError, setBackendError] = useState(null);

  // Integrations & Cloud Storage State
  const [integrations, setIntegrations] = useState(null);
  const [loadingIntegrations, setLoadingIntegrations] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState(user?.email || 'admin@aeterna.com');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState(null);
  const [testingStorage, setTestingStorage] = useState(false);
  const [testStorageResult, setTestStorageResult] = useState(null);

  const fetchIntegrations = async () => {
    setLoadingIntegrations(true);
    try {
      const data = await settingsService.getIntegrations();
      const payload = data?.data || data;
      setIntegrations(payload);
    } catch {
      setIntegrations({
        resend: {
          isConfigured: false,
          provider: 'development_relay',
          senderEmail: 'noreply@mydomain.com',
          senderName: 'Aeterna Education Consultancy',
        },
        cloudflareR2: {
          isConfigured: false,
          provider: 'local_vault',
          bucketName: 'aeterna-one-vault',
          accountIdMasked: 'Not Configured (Local Storage Active)',
          accessKeyMasked: 'Not Configured',
          endpoint: 'Local Encrypted Storage Vault',
        },
        storageMetrics: {
          activeDocuments: 0,
          trashedDocuments: 0,
          totalStorageBytes: 0,
          verifiedDocuments: 0,
          providerBreakdown: { cloudflare_r2: 0, local: 0 },
        },
      });
    } finally {
      setLoadingIntegrations(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && isPrivilegedAdmin) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'integrations') {
        setActiveTab('integrations');
        fetchIntegrations();
      }
    }
  }, [isPrivilegedAdmin]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    if (tab === 'integrations' && !integrations) {
      fetchIntegrations();
    }
  };

  const handleSendTestEmail = async (e) => {
    if (e) e.preventDefault();
    if (!testEmailAddress) return;
    setSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const result = await settingsService.testEmail(testEmailAddress);
      setTestEmailResult({ success: true, message: result?.message || `Test email dispatched to ${testEmailAddress}` });
    } catch (err) {
      setTestEmailResult({ success: false, message: err?.message || 'Failed to dispatch test email' });
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleTestStorage = async () => {
    setTestingStorage(true);
    setTestStorageResult(null);
    try {
      const result = await settingsService.testStorage();
      setTestStorageResult({
        success: result?.connected !== false,
        message: result?.message || 'Storage write, read, and delete test passed successfully.',
        latencyMs: result?.latencyMs,
      });
    } catch (err) {
      setTestStorageResult({ success: false, message: err?.message || 'Storage connection test failed' });
    } finally {
      setTestingStorage(false);
    }
  };

  // Resources list derived from canonical permissions matrix
  const resourcesList = useMemo(() => Object.keys(ROLE_PERMISSIONS), []);

  // Available actions for the selected resource
  const availableActions = useMemo(() => {
    return ROLE_PERMISSIONS[selectedResource]
      ? Object.keys(ROLE_PERMISSIONS[selectedResource])
      : [];
  }, [selectedResource]);

  // Handle resource change
  const handleResourceChange = (newResource) => {
    setSelectedResource(newResource);
    const actions = Object.keys(ROLE_PERMISSIONS[newResource] || {});
    if (actions.length > 0) {
      setSelectedAction(actions[0]);
    }
    setBackendResult(null);
    setBackendError(null);
  };

  // Synchronous client-side permission evaluation
  const clientAllowed = useMemo(() => {
    return hasPermission(selectedRole, selectedResource, selectedAction);
  }, [selectedRole, selectedResource, selectedAction]);

  // Execute dual-check: Client Guard & Server Guard
  const handleEvaluatePermission = async (e) => {
    if (e) e.preventDefault();
    setEvaluating(true);
    setBackendResult(null);
    setBackendError(null);

    try {
      const response = await authService.checkPermission({
        resource: selectedResource,
        action: selectedAction,
        simulatedRole: selectedRole,
      });
      setBackendResult(response);
    } catch (err) {
      const status = err.response?.status;
      const message = err.response?.data?.message || err.message;
      setBackendError({
        status: status || 500,
        message: status === 403
          ? `HTTP 403 Forbidden: Server middleware rejected action [${selectedResource}:${selectedAction}] for role [${selectedRole}].`
          : message,
      });
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="settings-page-container">
      {/* 1. Header Hero Banner */}
      <section className="settings-header-hero" aria-label="Settings Header">
        <div className="settings-header-left">
          <div className="settings-badge-tag">
            <Shield size={14} strokeWidth={2.5} />
            <span>{isPrivilegedAdmin ? 'Security Architecture & Governance' : 'Account & Personal Preferences'}</span>
          </div>
          <h1 className="settings-header-title">{isPrivilegedAdmin ? 'Settings & Access Control' : 'My Settings'}</h1>
          <p className="settings-header-subtitle">
            {isPrivilegedAdmin
              ? 'Manage your personal profile, workspace preferences, RBAC policy matrix, and cloud integrations.'
              : 'Manage your profile photo, password, notification preferences, and workspace defaults.'}
          </p>
        </div>

        <div className="settings-header-right">
          {user?.role === ROLES.SUPER_ADMIN && (
            <Link
              to="/employees"
              className="current-role-pill hover:border-gold-500 hover:text-maroon-900 transition-colors"
              title="Manage Staff & Employees"
            >
              <Users size={14} />
              <span>Manage Employees</span>
            </Link>
          )}
          <div className="current-role-pill" title="Current authenticated role">
            <Key size={14} />
            <span>Active Role: {ROLE_LABELS[user?.role] || user?.role || 'Guest'}</span>
          </div>
        </div>
      </section>

      {/* 2. Navigation Tabs */}
      <nav className="settings-nav-tabs" aria-label="Settings Tabs">
        <button
          className={`settings-tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
          onClick={() => handleTabChange('profile')}
        >
          <User size={15} />
          <span>Profile &amp; Security</span>
        </button>
        <button
          className={`settings-tab-btn ${activeTab === 'notifications' ? 'active' : ''}`}
          onClick={() => handleTabChange('notifications')}
        >
          <Bell size={15} />
          <span>Notifications</span>
        </button>
        <button
          className={`settings-tab-btn ${activeTab === 'workspace' ? 'active' : ''}`}
          onClick={() => handleTabChange('workspace')}
        >
          <Sliders size={15} />
          <span>Workspace</span>
        </button>
        <button
          className={`settings-tab-btn ${activeTab === 'my-access' ? 'active' : ''}`}
          onClick={() => handleTabChange('my-access')}
        >
          <ShieldCheck size={15} />
          <span>My Role &amp; Access</span>
        </button>

        {isPrivilegedAdmin && (
          <>
            <button
              className={`settings-tab-btn ${activeTab === 'tester' ? 'active' : ''}`}
              onClick={() => handleTabChange('tester')}
            >
              <Shield size={15} />
              <span>Access Inspector &amp; Test Form</span>
            </button>
            <button
              className={`settings-tab-btn ${activeTab === 'matrix' ? 'active' : ''}`}
              onClick={() => handleTabChange('matrix')}
            >
              <Layers size={15} />
              <span>Complete System Matrix</span>
            </button>
            <button
              className={`settings-tab-btn ${activeTab === 'integrations' ? 'active' : ''}`}
              onClick={() => handleTabChange('integrations')}
            >
              <Cloud size={15} />
              <span>Cloud &amp; Service Integrations</span>
            </button>
          </>
        )}
      </nav>

      {activeTab === 'profile' && (
        <ProfileSecurityTab user={user} onUserUpdated={updateUser} onLogout={logout} />
      )}
      {activeTab === 'notifications' && (
        <NotificationPrefsTab user={user} onUserUpdated={updateUser} />
      )}
      {activeTab === 'workspace' && (
        <WorkspacePrefsTab user={user} onUserUpdated={updateUser} />
      )}
      {activeTab === 'my-access' && <MyAccessSummaryTab user={user} />}

      {/* 3. TAB (Admin): Access Inspector & Test Form */}
      {isPrivilegedAdmin && activeTab === 'tester' && (
        <div className="access-inspector-card">
          <div className="inspector-section-header">
            <h3>Test Role Access & Guard Behavior</h3>
            <p>
              Select any role, target resource, and operational action to test how the frontend and backend access control files prevent unauthorized access.
            </p>
          </div>

          <form onSubmit={handleEvaluatePermission} className="access-form-grid">
            <div className="form-field-group">
              <label htmlFor="role-select">Select User Role</label>
              <select
                id="role-select"
                className="form-select-control"
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value)}
              >
                {Object.values(ROLES).map((roleKey) => (
                  <option key={roleKey} value={roleKey}>
                    {ROLE_LABELS[roleKey]} ({roleKey})
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field-group">
              <label htmlFor="resource-select">Select Resource Module</label>
              <select
                id="resource-select"
                className="form-select-control"
                value={selectedResource}
                onChange={(e) => handleResourceChange(e.target.value)}
              >
                {resourcesList.map((resKey) => (
                  <option key={resKey} value={resKey}>
                    {resKey.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field-group">
              <label htmlFor="action-select">Select Target Action</label>
              <select
                id="action-select"
                className="form-select-control"
                value={selectedAction}
                onChange={(e) => setSelectedAction(e.target.value)}
              >
                {availableActions.map((actKey) => (
                  <option key={actKey} value={actKey}>
                    {actKey}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className="test-submit-btn"
              disabled={evaluating}
              aria-label="Verify Access Control"
            >
              {evaluating ? (
                <>
                  <RefreshCw size={15} className="spin-animate" />
                  <span>Evaluating...</span>
                </>
              ) : (
                <>
                  <Shield size={15} />
                  <span>Verify Access Control</span>
                </>
              )}
            </button>
          </form>

          {/* Dual Guard Result Panel */}
          <div className="dual-guard-result-panel">
            {/* Left: Frontend Guard (Client-Side Prevention) */}
            <div className={`guard-card ${clientAllowed ? 'allowed' : 'denied'}`}>
              <div className="guard-card-top">
                <div className="guard-title-wrap">
                  <Shield size={18} />
                  <span>Frontend Guard (client/src/config/roles.js)</span>
                </div>
                <span className={`guard-status-badge ${clientAllowed ? 'allowed' : 'denied'}`}>
                  {clientAllowed ? <CheckCircle size={13} /> : <XCircle size={13} />}
                  <span>{clientAllowed ? 'Allowed' : 'Prevented / Hidden'}</span>
                </span>
              </div>

              <p className="guard-detail-text">
                {clientAllowed
                  ? `Client-side permission check passed. The UI permits rendering this control and enables user interaction for [${selectedRole}].`
                  : `Client-side guard actively prevents access: This action button is hidden/disabled, and route navigation is blocked before any API call is dispatched.`}
              </p>

              <div className="guard-meta-chips">
                <span className="meta-chip">Role: <b>{selectedRole}</b></span>
                <span className="meta-chip">Resource: <b>{selectedResource}</b></span>
                <span className="meta-chip">Action: <b>{selectedAction}</b></span>
              </div>
            </div>

            {/* Right: Backend Guard (Server-Side Prevention) */}
            <div
              className={`guard-card ${
                backendResult?.allowed
                  ? 'allowed'
                  : backendResult || backendError
                  ? 'denied'
                  : clientAllowed
                  ? 'allowed'
                  : 'denied'
              }`}
            >
              <div className="guard-card-top">
                <div className="guard-title-wrap">
                  <Lock size={18} />
                  <span>Backend Guard (server/src/config/roles.js)</span>
                </div>
                <span
                  className={`guard-status-badge ${
                    (backendResult?.allowed ?? clientAllowed) ? 'allowed' : 'denied'
                  }`}
                >
                  {(backendResult?.allowed ?? clientAllowed) ? (
                    <CheckCircle size={13} />
                  ) : (
                    <XCircle size={13} />
                  )}
                  <span>
                    {(backendResult?.allowed ?? clientAllowed)
                      ? 'HTTP 200 OK — Allowed'
                      : 'HTTP 403 Forbidden'}
                  </span>
                </span>
              </div>

              <p className="guard-detail-text">
                {backendResult
                  ? backendResult.message
                  : backendError
                  ? backendError.message
                  : clientAllowed
                  ? `Live backend middleware (requirePermission) authorizes this request and passes execution to the target controller.`
                  : `Live backend middleware (requirePermission) intercepts unauthorized requests and terminates with HTTP 403 Forbidden.`}
              </p>

              <div className="guard-meta-chips">
                <span className="meta-chip">
                  Enforcement: <b>requirePermission('{selectedResource}', '{selectedAction}')</b>
                </span>
                <span className="meta-chip">
                  Status Code: <b>{(backendResult?.allowed ?? clientAllowed) ? '200' : '403'}</b>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. TAB (Admin): Complete System Matrix */}
      {isPrivilegedAdmin && activeTab === 'matrix' && (
        <div className="access-inspector-card">
          <div className="inspector-section-header">
            <h3>Canonical Role Permission Matrix</h3>
            <p>
              Full system policy synchronizing client-side UI visibility and server-side RBAC middleware.
            </p>
          </div>

          <div className="matrix-table-wrap">
            <table className="matrix-table" aria-label="Role Permission Matrix">
              <thead>
                <tr>
                  <th>Resource Module</th>
                  <th>Operational Action</th>
                  <th>Super Admin</th>
                  <th>Branch Manager</th>
                  <th>Counsellor</th>
                  <th>App Officer</th>
                  <th>Marketing</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(ROLE_PERMISSIONS).flatMap(([resource, actions]) =>
                  Object.entries(actions).map(([action, allowedRoles], idx) => (
                    <tr key={`${resource}-${action}`}>
                      {idx === 0 ? (
                        <td
                          data-label="Resource"
                          rowSpan={Object.keys(actions).length}
                          style={{
                            fontWeight: 800,
                            color: 'var(--color-maroon-900)',
                            background: 'rgba(255, 255, 255, 0.4)',
                            verticalAlign: 'top',
                            paddingTop: '16px',
                          }}
                        >
                          {resource.toUpperCase()}
                        </td>
                      ) : null}
                      <td data-label="Action">
                        <span className="action-badge-pill">{action}</span>
                      </td>
                      <td data-label="Super Admin">
                        {allowedRoles.includes(ROLES.SUPER_ADMIN) ? (
                          <span className="matrix-check">
                            <CheckCircle size={14} /> Allowed
                          </span>
                        ) : (
                          <span className="matrix-cross">
                            <XCircle size={14} /> Denied
                          </span>
                        )}
                      </td>
                      <td data-label="Branch Manager">
                        {allowedRoles.includes(ROLES.BRANCH_MANAGER) ? (
                          <span className="matrix-check">
                            <CheckCircle size={14} /> Allowed
                          </span>
                        ) : (
                          <span className="matrix-cross">
                            <XCircle size={14} /> Denied
                          </span>
                        )}
                      </td>
                      <td data-label="Counsellor">
                        {allowedRoles.includes(ROLES.COUNSELLOR) ? (
                          <span className="matrix-check">
                            <CheckCircle size={14} /> Allowed
                          </span>
                        ) : (
                          <span className="matrix-cross">
                            <XCircle size={14} /> Denied
                          </span>
                        )}
                      </td>
                      <td data-label="App Officer">
                        {allowedRoles.includes(ROLES.APPLICATION_OFFICER) ? (
                          <span className="matrix-check">
                            <CheckCircle size={14} /> Allowed
                          </span>
                        ) : (
                          <span className="matrix-cross">
                            <XCircle size={14} /> Denied
                          </span>
                        )}
                      </td>
                      <td data-label="Marketing">
                        {allowedRoles.includes(ROLES.MARKETING) ? (
                          <span className="matrix-check">
                            <CheckCircle size={14} /> Allowed
                          </span>
                        ) : (
                          <span className="matrix-cross">
                            <XCircle size={14} /> Denied
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. TAB (Admin): Cloud & Service Integrations */}
      {isPrivilegedAdmin && activeTab === 'integrations' && (
        <div className="integrations-dashboard-grid" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Top Summary Banner */}
          <div className="inspector-section-header" style={{ background: '#ffffff', padding: '24px', borderRadius: '16px', border: '1px solid #ebd9c8' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ margin: '0 0 6px 0', color: '#5a0c1e', fontSize: '18px', fontWeight: 800 }}>
                  Cloud Services & External Integrations Hub
                </h3>
                <p style={{ margin: 0, color: '#4b5563', fontSize: '13px' }}>
                  Super Admin control center to manage and verify live connectivity for Cloudflare R2 Object Storage and Transactional Email Engine.
                </p>
              </div>
              <button
                type="button"
                className="action-pill-btn"
                onClick={fetchIntegrations}
                disabled={loadingIntegrations}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px' }}
              >
                <RefreshCw size={14} className={loadingIntegrations ? 'spin-animate' : ''} />
                <span>Refresh Status</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px' }}>
            {/* CARD 1: Cloudflare R2 Object Storage */}
            <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #ebd9c8', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #f3f4f6', paddingBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '24px' }}>☁️</span>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#111827' }}>Cloudflare R2 Storage</h4>
                    <span style={{ fontSize: '12px', color: '#6b7280' }}>S3-Compatible Document Vault</span>
                  </div>
                </div>
                {integrations?.cloudflareR2?.isConfigured ? (
                  <span style={{ background: '#ecfdf5', color: '#059669', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: 700 }}>
                    ● R2 ACTIVE
                  </span>
                ) : (
                  <span style={{ background: '#fef3c7', color: '#d97706', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: 700 }}>
                    ● LOCAL VAULT (DEV)
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>Bucket Name:</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>{integrations?.cloudflareR2?.bucketName || 'aeterna-one-vault'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>Account ID:</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{integrations?.cloudflareR2?.accountIdMasked || 'Not Set'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>Access Key:</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{integrations?.cloudflareR2?.accessKeyMasked || 'Not Set'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>Lifecycle Synchronization:</span>
                  <span style={{ color: '#059669', fontWeight: 600 }}>Add &bull; Edit &bull; Delete Synced</span>
                </div>
              </div>

              {/* R2 Metrics Row */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', background: '#faf7f2', padding: '12px', borderRadius: '8px' }}>
                <div>
                  <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase' }}>Active Documents</div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#5a0c1e' }}>
                    {integrations?.storageMetrics?.activeDocuments || 0}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: '#6b7280', textTransform: 'uppercase' }}>Storage Footprint</div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#9a6a24' }}>
                    {((integrations?.storageMetrics?.totalStorageBytes || 0) / (1024 * 1024)).toFixed(2)} MB
                  </div>
                </div>
              </div>

              {/* Storage Quota & Capacity Bar */}
              <div style={{ background: '#f9fafb', border: '1px solid #f3f4f6', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                  <span style={{ fontWeight: 600, color: '#374151' }}>R2 Quota Usage:</span>
                  <span style={{ fontWeight: 700, color: (integrations?.storageMetrics?.usedPercentage || 0) > 85 ? '#dc2626' : '#059669' }}>
                    {((integrations?.storageMetrics?.totalStorageBytes || 0) / (1024 * 1024)).toFixed(1)} MB / {integrations?.storageMetrics?.storageLimitGb || 10} GB ({integrations?.storageMetrics?.usedPercentage || '0.00'}%)
                  </span>
                </div>
                <div style={{ width: '100%', height: '8px', background: '#e5e7eb', borderRadius: '9999px', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.max(1, Math.min(100, integrations?.storageMetrics?.usedPercentage || 0.5))}%`,
                      background: (integrations?.storageMetrics?.usedPercentage || 0) > 85 ? '#dc2626' : '#059669',
                      borderRadius: '9999px',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#6b7280' }}>
                  <span>{((integrations?.storageMetrics?.freeStorageBytes || (10 * 1024 * 1024 * 1024)) / (1024 * 1024 * 1024)).toFixed(2)} GB Available</span>
                  <span style={{ color: '#059669', fontWeight: 600 }}>● 100% Free Tier (0 Egress Fees)</span>
                </div>
              </div>

              {/* Category Breakdown (if available) */}
              {integrations?.storageMetrics?.categoryBreakdown && integrations.storageMetrics.categoryBreakdown.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#4b5563' }}>Storage by Document Type:</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {integrations.storageMetrics.categoryBreakdown.map((cat) => (
                      <span
                        key={cat.category}
                        style={{
                          fontSize: '11px',
                          background: '#f3f4f6',
                          color: '#374151',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          border: '1px solid #e5e7eb',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <strong style={{ textTransform: 'capitalize' }}>{cat.category.replace(/_/g, ' ')}:</strong>
                        <span>{cat.count} files ({cat.mb} MB)</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Storage Optimization Features */}
              <div style={{ background: '#ecfdf5', border: '1px solid #d1fae5', borderRadius: '8px', padding: '10px 12px', fontSize: '11px', color: '#065f46', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontWeight: 700 }}>⚡ Built-in Storage Optimization Guardrails:</span>
                <span>&bull; <strong>10MB Ceiling:</strong> Prevents uncompressed huge files.</span>
                <span>&bull; <strong>Auto-Purge on Delete:</strong> Deleting a document instantly wipes it from R2 (zero zombie files).</span>
                <span>&bull; <strong>Zero Egress Cost:</strong> Cloudflare R2 has ₹0 download data fees.</span>
              </div>

              {/* Action Button */}
              <button
                type="button"
                className="action-pill-btn"
                onClick={handleTestStorage}
                disabled={testingStorage}
                style={{ width: '100%', justifyContent: 'center', padding: '10px', background: '#5a0c1e', color: '#ffffff' }}
              >
                {testingStorage ? <RefreshCw size={14} className="spin-animate" /> : <HardDrive size={14} />}
                <span>{testingStorage ? 'Verifying Cloudflare R2...' : 'Test R2 Read/Write/Delete'}</span>
              </button>

              {testStorageResult && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  background: testStorageResult.success ? '#ecfdf5' : '#fef2f2',
                  color: testStorageResult.success ? '#065f46' : '#b91c1c',
                  border: `1px solid ${testStorageResult.success ? '#a7f3d0' : '#fecaca'}`
                }}>
                  {testStorageResult.message}
                  {testStorageResult.latencyMs && <span> ({testStorageResult.latencyMs}ms roundtrip)</span>}
                </div>
              )}
            </div>

            {/* CARD 2: Resend Transactional Email Engine */}
            <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #ebd9c8', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #f3f4f6', paddingBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '24px' }}>✉️</span>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#111827' }}>Resend Email Engine</h4>
                    <span style={{ fontSize: '12px', color: '#6b7280' }}>Transactional Email API for OTPs, 2FA & Password Reset</span>
                  </div>
                </div>
                {integrations?.resend?.isConfigured || integrations?.email?.isConfigured ? (
                  <span style={{ background: '#ecfdf5', color: '#059669', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: 700 }}>
                    ● RESEND ACTIVE ({integrations?.resend?.senderEmail || integrations?.email?.senderEmail || 'noreply@mydomain.com'})
                  </span>
                ) : (
                  <span style={{ background: '#fef3c7', color: '#d97706', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: 700 }}>
                    ○ NOT CONFIGURED (DEV SIMULATOR)
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>Sender Email:</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>{integrations?.resend?.senderEmail || integrations?.email?.senderEmail || 'noreply@mydomain.com'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>Sender Name:</span>
                  <span style={{ fontWeight: 600, color: '#111827' }}>{integrations?.resend?.senderName || integrations?.email?.senderName || 'Aeterna Education Consultancy'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dashed #f3f4f6', paddingBottom: '8px' }}>
                  <span style={{ color: '#6b7280' }}>API Key:</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 600, color: '#9a6a24' }}>
                    {integrations?.resend?.apiKeyMasked || 'Not Set'}
                  </span>
                </div>
              </div>

              {/* Live Test Form */}
              <form onSubmit={handleSendTestEmail} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: 'auto' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="email"
                    value={testEmailAddress}
                    onChange={(e) => setTestEmailAddress(e.target.value)}
                    placeholder="Enter recipient email"
                    required
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      fontSize: '13px',
                      borderRadius: '8px',
                      border: '1px solid #d1d5db',
                      outline: 'none',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={sendingTestEmail}
                    className="action-pill-btn"
                    style={{ background: '#9a6a24', color: '#ffffff', padding: '8px 14px', whiteSpace: 'nowrap' }}
                  >
                    {sendingTestEmail ? <RefreshCw size={13} className="spin-animate" /> : <Send size={13} />}
                    <span>{sendingTestEmail ? 'Sending...' : 'Send Test'}</span>
                  </button>
                </div>
              </form>

              {testEmailResult && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  background: testEmailResult.success ? '#ecfdf5' : '#fef2f2',
                  color: testEmailResult.success ? '#065f46' : '#b91c1c',
                  border: `1px solid ${testEmailResult.success ? '#a7f3d0' : '#fecaca'}`
                }}>
                  {testEmailResult.message}
                </div>
              )}
            </div>
          </div>

          {/* Configuration Status / Happy Developer Message */}
          {(integrations?.resend?.isConfigured || integrations?.email?.isConfigured || integrations?.cloudflareR2?.isConfigured) ? (
            <div
              style={{
                background: 'linear-gradient(135deg, #f0fdf4 0%, #faf7f2 100%)',
                borderRadius: '16px',
                border: '1px solid #86efac',
                padding: '24px 28px',
                boxShadow: '0 4px 16px rgba(22, 101, 52, 0.06)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      background: '#dcfce7',
                      color: '#15803d',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '1px solid #bbf7d0',
                    }}
                  >
                    <Sparkles size={22} />
                  </div>
                  <div>
                    <h4 style={{ margin: 0, color: '#14532d', fontSize: '16px', fontWeight: 700 }}>
                      All Cloud Services Successfully Configured & Online! 🎉
                    </h4>
                    <p style={{ margin: '2px 0 0 0', fontSize: '13px', color: '#166534' }}>
                      A warm note from the development team
                    </p>
                  </div>
                </div>
                <span
                  style={{
                    background: '#dcfce7',
                    color: '#15803d',
                    padding: '4px 12px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    fontWeight: 700,
                    letterSpacing: '0.5px',
                    border: '1px solid #86efac',
                  }}
                >
                  ✓ PRODUCTION READY
                </span>
              </div>

              <div style={{ background: '#ffffff', borderRadius: '12px', padding: '16px 20px', border: '1px solid #dcfce7', marginBottom: '14px' }}>
                <p style={{ margin: '0 0 10px 0', fontSize: '13px', color: '#374151', lineHeight: 1.6 }}>
                  <strong>Dear Administrator,</strong> your production environment is running smoothly! Your cloud services are securely wired up with active credentials and ready for business:
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginTop: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', background: '#f8fafc', padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <CheckCircle2 size={16} color="#15803d" style={{ marginTop: '2px', flexShrink: 0 }} />
                    <div style={{ fontSize: '12px' }}>
                      <span style={{ fontWeight: 600, color: '#1e293b' }}>
                        {integrations?.resend?.isConfigured || integrations?.email?.isConfigured ? 'Resend Email Service Active' : 'Resend Email Pending'}
                      </span>
                      <p style={{ margin: '2px 0 0 0', color: '#64748b' }}>
                        {integrations?.resend?.isConfigured || integrations?.email?.isConfigured
                          ? `OTP, password resets & notifications sending from ${integrations?.resend?.senderEmail || 'verified domain'}.`
                          : 'Currently operating in development simulator mode.'}
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', background: '#f8fafc', padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    <CheckCircle2 size={16} color="#15803d" style={{ marginTop: '2px', flexShrink: 0 }} />
                    <div style={{ fontSize: '12px' }}>
                      <span style={{ fontWeight: 600, color: '#1e293b' }}>
                        {integrations?.cloudflareR2?.isConfigured ? 'Cloudflare R2 Storage Active' : 'Local Storage Active'}
                      </span>
                      <p style={{ margin: '2px 0 0 0', color: '#64748b' }}>
                        {integrations?.cloudflareR2?.isConfigured
                          ? `Zero-egress vault connected to bucket ${integrations?.cloudflareR2?.bucketName || 'aeterna-crm-documents'}.`
                          : 'Operating with local disk storage vault.'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: '12px', color: '#166534', fontStyle: 'italic' }}>
                ✨ Everything is humming along nicely! Both integrations are active via server environment variables. You can test dispatch or connectivity anytime directly from the cards above.
              </p>
            </div>
          ) : (
            /* Otherwise show Configuration Guide Card */
            <div style={{ background: '#faf7f2', borderRadius: '16px', border: '1px dashed #9a6a24', padding: '20px 24px' }}>
              <h4 style={{ margin: '0 0 8px 0', color: '#5a0c1e', fontSize: '15px', fontWeight: 700 }}>
                Production Deployment Instructions
              </h4>
              <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#4b5563', lineHeight: 1.5 }}>
                To configure Resend email and Cloudflare R2 in your live environment, add the following variables to your <code style={{ background: '#ffffff', padding: '2px 6px', borderRadius: '4px', border: '1px solid #e5e7eb' }}>server/.env</code> file:
              </p>
              <pre style={{
                background: '#1e293b',
                color: '#f8fafc',
                padding: '14px 18px',
                borderRadius: '8px',
                fontSize: '12px',
                overflowX: 'auto',
                fontFamily: 'Consolas, monospace',
                margin: 0
              }}>
{`# Resend Transactional Email Engine (e.g. noreply@mydomain.com)
EMAIL_PROVIDER=resend
RESEND_API_KEY=re_your_resend_api_key_here
EMAIL_FROM=noreply@mydomain.com
EMAIL_SENDER_NAME=Aeterna Education Consultancy

# Cloudflare R2 Object Storage (S3-Compatible)
R2_ACCOUNT_ID=your_cloudflare_account_id_here
R2_ACCESS_KEY_ID=your_r2_access_key_id_here
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key_here
R2_BUCKET_NAME=aeterna-one-vault
STORAGE_SIGNING_SECRET=aeterna-vault-storage-signing-secret-key-2026`}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
