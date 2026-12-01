import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Cpu,
  FlaskConical,
  History,
  Play,
  ShieldCheck,
  ExternalLink,
  Crown,
} from 'lucide-react';
import { developerService } from '../services/developer.service';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Card } from '../components/common/Card';
import { Input } from '../components/common/Input';
import { StatCard } from '../components/common/StatCard';

const TABS = [
  { id: 'health', label: 'System Health', icon: Activity },
  { id: 'errors', label: 'Error Logs', icon: AlertTriangle },
  { id: 'integrations', label: 'API & Integrations', icon: Cpu },
  { id: 'testing', label: 'Feature Testing', icon: FlaskConical },
  { id: 'activity', label: 'Activity History', icon: History },
];

const FEATURE_TESTS = [
  { key: 'jwt_roundtrip', label: 'Authentication & JWT Roundtrip' },
  { key: 'rbac_isolation', label: 'RBAC & Developer Boundary Check' },
  { key: 'sla_engine', label: 'SLA Business-Hours Calculation' },
  { key: 'email_validation', label: 'Email Format & Injection Guard' },
];

const MODULE_LINKS = [
  { to: '/leads', label: 'Inspect Leads' },
  { to: '/pipeline', label: 'Inspect Pipeline' },
  { to: '/students', label: 'Inspect Student 360°' },
  { to: '/tasks', label: 'Inspect Tasks' },
  { to: '/institutions', label: 'Inspect Institutions' },
  { to: '/reports', label: 'Inspect Reports' },
];

export const DeveloperConsolePage = () => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('health');
  const [diagnosticsData, setDiagnosticsData] = useState(null);
  const [featureResults, setFeatureResults] = useState({});
  const [otpSent, setOtpSent] = useState(false);
  const [superAdminForm, setSuperAdminForm] = useState({
    name: '',
    email: '',
    password: '',
    otp: '',
  });

  const healthQuery = useQuery({
    queryKey: ['developer', 'health'],
    queryFn: () => developerService.getHealth(),
  });

  const errorLogsQuery = useQuery({
    queryKey: ['developer', 'error-logs'],
    queryFn: () => developerService.getErrorLogs(),
    enabled: activeTab === 'errors',
  });

  const integrationsQuery = useQuery({
    queryKey: ['developer', 'integrations'],
    queryFn: () => developerService.getIntegrations(),
    enabled: activeTab === 'integrations',
  });

  const activityQuery = useQuery({
    queryKey: ['developer', 'activity'],
    queryFn: () => developerService.getActivity(50),
    enabled: activeTab === 'activity',
  });

  const diagnosticsMutation = useMutation({
    mutationFn: () => developerService.runDiagnostics(),
    onSuccess: (res) => {
      const payload = res?.data || res;
      setDiagnosticsData({
        summary: payload?.summary,
        results: payload?.results || [],
      });
      toast.success(
        res?.data?.message ||
          res?.message ||
          `Diagnostics complete: ${payload?.summary?.passed ?? 0}/${payload?.summary?.total ?? 0} passed`
      );
    },
  });

  const featureTestMutation = useMutation({
    mutationFn: (testKey) => developerService.runFeatureTest(testKey),
    onSuccess: (res, testKey) => {
      const result = res?.data?.result || res?.result;
      setFeatureResults((prev) => ({ ...prev, [testKey]: result }));
      toast.success(`Isolated test "${testKey}" executed`);
    },
  });

  const requestOtpMutation = useMutation({
    mutationFn: (payload) => developerService.requestSuperAdminOtp(payload),
    onSuccess: (res) => {
      setOtpSent(true);
      toast.success(res?.data?.message || res?.message || 'OTP sent to your Developer email');
    },
  });

  const createSuperAdminMutation = useMutation({
    mutationFn: (payload) => developerService.setupSuperAdminWithOtp(payload),
    onSuccess: (res) => {
      queryClient.setQueryData(['developer', 'health'], (old) => {
        if (!old) return old;
        if (old.data?.health) {
          return { ...old, data: { ...old.data, health: { ...old.data.health, superAdminExists: true } } };
        }
        if (old.health) {
          return { ...old, health: { ...old.health, superAdminExists: true } };
        }
        return old;
      });
      setOtpSent(false);
      setSuperAdminForm({ name: '', email: '', password: '', otp: '' });
      toast.success(res?.data?.message || res?.message || 'Super Admin created successfully');
    },
  });

  const health = healthQuery.data?.data?.health || healthQuery.data?.health;
  const superAdminExists = Boolean(health?.superAdminExists);
  const errorLogs = errorLogsQuery.data?.data?.logs || errorLogsQuery.data?.logs || [];
  const integrations =
    integrationsQuery.data?.data?.integrations || integrationsQuery.data?.integrations;
  const activities =
    activityQuery.data?.data?.activities || activityQuery.data?.activities || [];

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white border border-[#e8d7c4] p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#9a6a24]">
            <ShieldCheck size={14} />
            <span>Read-Only Troubleshooting Sandbox</span>
          </div>
          <h1 className="text-xl font-extrabold text-[#2d0d15] mt-1 mb-0">
            Developer Console & System Diagnostics
          </h1>
          <p className="text-xs text-[#6e4c55] mt-1 mb-0">
            Cross-branch CRM inspection, sanitized logs, and isolated diagnostics. Production writes are blocked.
          </p>
        </div>

        <Button
          variant="primary"
          onClick={() => diagnosticsMutation.mutate()}
          loading={diagnosticsMutation.isPending}
        >
          <Play size={14} className="mr-1.5" />
          <span>Run Diagnostics</span>
        </Button>
      </div>

      {diagnosticsData && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f3e6d8] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#2d0d15] m-0">
                Diagnostic Summary
              </h2>
              <p className="text-xs text-[#6e4c55] m-0">
                Executed at {new Date(diagnosticsData.summary?.executedAt).toLocaleString()}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="success">
                Passed: {diagnosticsData.summary?.passed ?? 0}
              </Badge>
              <Badge variant={diagnosticsData.summary?.failed > 0 ? 'danger' : 'secondary'}>
                Failed: {diagnosticsData.summary?.failed ?? 0}
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {diagnosticsData.results.map((item) => (
              <div
                key={item.module}
                className="flex items-start justify-between gap-3 rounded-xl border border-[#f3e6d8] bg-[#faf7f2] p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {item.status === 'passed' ? (
                      <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle size={15} className="text-red-600 shrink-0" />
                    )}
                    <span className="text-sm font-bold text-[#2d0d15]">{item.module}</span>
                  </div>
                  <p className="text-xs text-[#6e4c55] mt-1 mb-0 break-words">
                    {item.status === 'passed' ? item.detail : item.errorDetails}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <Badge variant={item.status === 'passed' ? 'success' : 'danger'}>
                    {item.status.toUpperCase()}
                  </Badge>
                  <div className="text-[11px] text-[#8c6e76] mt-1">{item.durationMs}ms</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#e8d7c4] pb-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                active
                  ? 'bg-[#680b22] text-white'
                  : 'bg-white text-[#6e4c55] border border-[#e8d7c4] hover:bg-[#faf7f2]'
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'health' && health && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard title="System Status" value={health.status?.toUpperCase()} subtitle={`Env: ${health.environment}`} />
            <StatCard title="Database" value={health.database?.toUpperCase()} subtitle={`Node ${health.nodeVersion}`} />
            <StatCard title="Uptime" value={`${health.uptimeSeconds}s`} subtitle="Backend process" />
            <StatCard
              title="Heap Memory"
              value={`${health.memoryMb?.heapUsed ?? 0} MB`}
              subtitle={`RSS: ${health.memoryMb?.rss ?? 0} MB`}
            />
          </div>

          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f3e6d8] pb-3">
              <div className="flex items-center gap-2">
                <Crown size={17} className="text-[#9a6a24]" />
                <div>
                  <h3 className="text-sm font-bold text-[#2d0d15] m-0">
                    Super Admin Provisioning (Developer OTP Verified)
                  </h3>
                  <p className="text-xs text-[#6e4c55] m-0">
                    OTP is sent only to your registered Developer email. Only one Super Admin can exist.
                  </p>
                </div>
              </div>
              <Badge variant={superAdminExists ? 'success' : 'warning'}>
                {superAdminExists ? 'Super Admin Already Provisioned' : 'Not Provisioned Yet'}
              </Badge>
            </div>

            {superAdminExists ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#6e4c55] m-0">
                  The Super Admin account is already active. Provisioning controls are locked.
                </p>
                <Button variant="outline" size="sm" disabled>
                  Create Super Admin (Disabled)
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {!otpSent ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (superAdminExists) return;
                      requestOtpMutation.mutate({
                        name: superAdminForm.name,
                        email: superAdminForm.email,
                        password: superAdminForm.password,
                      });
                    }}
                    className="grid grid-cols-1 md:grid-cols-2 gap-3"
                  >
                    <Input
                      label="Super Admin Name"
                      name="sa_name"
                      value={superAdminForm.name}
                      onChange={(e) => setSuperAdminForm({ ...superAdminForm, name: e.target.value })}
                      placeholder="e.g. Sachin Tiwari"
                      required
                      disabled={superAdminExists}
                    />
                    <Input
                      label="Super Admin Email"
                      name="sa_email"
                      type="email"
                      value={superAdminForm.email}
                      onChange={(e) => setSuperAdminForm({ ...superAdminForm, email: e.target.value })}
                      placeholder="owner@aeterna.com"
                      required
                      disabled={superAdminExists}
                    />
                    <div className="md:col-span-2">
                      <Input
                        label="Super Admin Password"
                        name="sa_password"
                        type="password"
                        value={superAdminForm.password}
                        onChange={(e) => setSuperAdminForm({ ...superAdminForm, password: e.target.value })}
                        placeholder="Strong password (min 8 chars)"
                        required
                        disabled={superAdminExists}
                      />
                    </div>
                    <div className="md:col-span-2 flex justify-end">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={superAdminExists}
                        loading={requestOtpMutation.isPending}
                      >
                        Send OTP to Developer Email
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (superAdminExists) return;
                      createSuperAdminMutation.mutate(superAdminForm);
                    }}
                    className="space-y-4"
                  >
                    <div className="p-3 rounded-lg bg-[#fcf9f2] border border-[#e5d5b7] text-xs text-[#4a3728] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">Pending Super Admin:</span>{' '}
                        {superAdminForm.name} ({superAdminForm.email})
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setOtpSent(false);
                          setSuperAdminForm((prev) => ({ ...prev, otp: '' }));
                        }}
                      >
                        Edit Details
                      </Button>
                    </div>

                    <Input
                      label="6-Digit Developer Email OTP"
                      name="sa_otp"
                      value={superAdminForm.otp}
                      onChange={(e) => setSuperAdminForm({ ...superAdminForm, otp: e.target.value })}
                      placeholder="Enter 6-digit OTP sent to your Developer email"
                      required
                      disabled={superAdminExists}
                    />

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={superAdminExists}
                        loading={requestOtpMutation.isPending}
                        onClick={() =>
                          requestOtpMutation.mutate({
                            name: superAdminForm.name,
                            email: superAdminForm.email,
                            password: superAdminForm.password,
                          })
                        }
                      >
                        Resend OTP
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={superAdminExists}
                        loading={createSuperAdminMutation.isPending}
                      >
                        Verify OTP & Create Super Admin
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'errors' && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-bold text-[#2d0d15] m-0">
            Recent Sanitized Error Logs ({errorLogs.length})
          </h3>
          {errorLogs.length === 0 ? (
            <p className="text-xs text-[#6e4c55] m-0">No recent errors recorded.</p>
          ) : (
            <div className="space-y-2">
              {errorLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-[#f3e6d8] bg-[#faf7f2] p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold text-[#680b22] mr-2">
                      [{log.statusCode}] {log.method} {log.path}
                    </span>
                    <span className="text-[#2d0d15]">{log.message}</span>
                  </div>
                  <span className="text-[#8c6e76]">{new Date(log.timestamp).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'integrations' && integrations && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-4">
            <h4 className="text-sm font-bold text-[#2d0d15] m-0">MongoDB</h4>
            <p className="text-xs text-[#6e4c55] mt-1 mb-0">
              Status: <strong>{integrations.mongodb?.status}</strong> • URI Configured: {String(integrations.mongodb?.configured)}
            </p>
          </Card>
          <Card className="p-4">
            <h4 className="text-sm font-bold text-[#2d0d15] m-0">Email Service</h4>
            <p className="text-xs text-[#6e4c55] mt-1 mb-0">
              Provider: <strong>{integrations.email?.provider}</strong> • Configured: {String(integrations.email?.configured)}
            </p>
          </Card>
          <Card className="p-4">
            <h4 className="text-sm font-bold text-[#2d0d15] m-0">Cloudflare R2 Storage</h4>
            <p className="text-xs text-[#6e4c55] mt-1 mb-0">
              Bucket: <strong>{integrations.storageR2?.bucketName}</strong> • Configured: {String(integrations.storageR2?.configured)}
            </p>
          </Card>
          <Card className="p-4">
            <h4 className="text-sm font-bold text-[#2d0d15] m-0">JWT Auth</h4>
            <p className="text-xs text-[#6e4c55] mt-1 mb-0">
              Configured: {String(integrations.jwtAuth?.configured)} • Access TTL: {integrations.jwtAuth?.accessExpiresIn}
            </p>
          </Card>
        </div>
      )}

      {activeTab === 'testing' && (
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#2d0d15] m-0">
              Isolated Functional Tests (Zero Production DB Writes)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {FEATURE_TESTS.map((t) => {
                const res = featureResults[t.key];
                return (
                  <div
                    key={t.key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#f3e6d8] bg-[#faf7f2] p-3"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#2d0d15]">{t.label}</div>
                      {res && (
                        <div className="text-[11px] text-[#6e4c55] mt-1">{res.detail}</div>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => featureTestMutation.mutate(t.key)}
                      loading={featureTestMutation.isPending}
                    >
                      Run
                    </Button>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#2d0d15] m-0">
              Manual Read-Only CRM Module Inspection
            </h3>
            <div className="flex flex-wrap gap-2">
              {MODULE_LINKS.map((m) => (
                <Link
                  key={m.to}
                  to={m.to}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#e8d7c4] bg-[#faf7f2] px-3 py-1.5 text-xs font-semibold text-[#680b22] hover:bg-[#f3e6d8]"
                >
                  <span>{m.label}</span>
                  <ExternalLink size={12} />
                </Link>
              ))}
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'activity' && (
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-bold text-[#2d0d15] m-0">
            Developer Audit Trail ({activities.length})
          </h3>
          {activities.length === 0 ? (
            <p className="text-xs text-[#6e4c55] m-0">No recorded developer activity yet.</p>
          ) : (
            <div className="space-y-2">
              {activities.map((act) => (
                <div
                  key={act._id}
                  className="rounded-xl border border-[#f3e6d8] bg-[#faf7f2] p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold text-[#2d0d15] mr-2">{act.action}</span>
                    <span className="text-[#6e4c55]">Target: {act.target}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={act.status === 'success' ? 'success' : 'danger'}>
                      {act.status}
                    </Badge>
                    <span className="text-[#8c6e76]">
                      {new Date(act.createdAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
