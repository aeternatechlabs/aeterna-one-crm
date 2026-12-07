import React, { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Trash2,
  RotateCcw,
  Building2,
  Users,
  ClipboardList,
  Target,
  AlertTriangle,
  History,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { ROLES, BRANCHES } from '../config/constants';
import { trashService } from '../services/trash.service';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { LoadingSpinner } from '../components/common/LoadingSpinner';

const SECTIONS = [
  { key: 'organizations', label: 'Organizations', icon: Building2, restoreRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER] },
  { key: 'staff', label: 'Staff', icon: Users, restoreRoles: [ROLES.SUPER_ADMIN] },
  { key: 'tasks', label: 'Tasks', icon: ClipboardList, restoreRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR] },
  { key: 'leads', label: 'Leads', icon: Target, restoreRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER, ROLES.COUNSELLOR] },
];

export const TrashManagementPage = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const isSuperAdmin = user?.role === ROLES.SUPER_ADMIN;
  const isStaffAlias = location.pathname.includes('/employees/trash');
  const initialTab = searchParams.get('tab') || (isStaffAlias ? 'staff' : 'organizations');

  const [activeTab, setActiveTab] = useState(initialTab);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const [branchFilter, setBranchFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const [showAudit, setShowAudit] = useState(false);

  // Confirmation modal states
  const [confirmState, setConfirmState] = useState(null);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [activeTab, debouncedSearch, branchFilter]);

  const statsQuery = useQuery({
    queryKey: ['trash', 'stats'],
    queryFn: () => trashService.getStats(),
  });

  const itemsQuery = useQuery({
    queryKey: ['trash', 'items', activeTab, page, debouncedSearch, branchFilter],
    queryFn: () =>
      trashService.getItems(activeTab, {
        page,
        limit: 15,
        ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
        ...(branchFilter !== 'all' ? { branch: branchFilter } : {}),
      }),
    placeholderData: (prev) => prev,
  });

  const auditQuery = useQuery({
    queryKey: ['trash', 'audit'],
    queryFn: () => trashService.getAuditLogs(40),
    enabled: showAudit && (isSuperAdmin || user?.role === ROLES.DEVELOPER),
  });

  const stats = statsQuery.data?.stats || statsQuery.data?.data?.stats || {};
  const items = itemsQuery.data?.items || itemsQuery.data?.data?.items || [];
  const pagination = itemsQuery.data?.pagination || itemsQuery.data?.data?.pagination || { total: 0, page: 1, totalPages: 1 };
  const auditLogs = auditQuery.data?.logs || auditQuery.data?.data?.logs || [];

  const currentSection = SECTIONS.find((s) => s.key === activeTab) || SECTIONS[0];
  const canRestoreCurrent = currentSection.restoreRoles.includes(user?.role);

  const removeIdsFromCache = (removedIds) => {
    const idSet = new Set(removedIds.map(String));
    queryClient.setQueryData(['trash', 'items', activeTab, page, debouncedSearch, branchFilter], (old) => {
      if (!old) return old;
      const list = old.items || old.data?.items;
      if (!Array.isArray(list)) return old;
      const next = list.filter((item) => !idSet.has(String(item._id)));
      if (old.items) return { ...old, items: next };
      return { ...old, data: { ...old.data, items: next } };
    });
    queryClient.setQueryData(['trash', 'stats'], (old) => {
      if (!old) return old;
      const s = old.stats || old.data?.stats;
      if (!s) return old;
      const nextCount = Math.max(0, (s[activeTab] || 0) - idSet.size);
      const nextTotal = Math.max(0, (s.total || 0) - idSet.size);
      const updated = { ...s, [activeTab]: nextCount, total: nextTotal };
      if (old.stats) return { ...old, stats: updated };
      return { ...old, data: { ...old.data, stats: updated } };
    });
  };

  const restoreMutation = useMutation({
    mutationFn: ({ section, id }) => trashService.restoreItem(section, id),
    onSuccess: (res, { id }) => {
      removeIdsFromCache([id]);
      setConfirmState(null);
      toast.success(res?.data?.message || res?.message || 'Record restored successfully');
    },
  });

  const permanentDeleteMutation = useMutation({
    mutationFn: ({ section, id }) => trashService.permanentDeleteItem(section, id),
    onSuccess: (res, { id }) => {
      removeIdsFromCache([id]);
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      setConfirmState(null);
      toast.success(res?.data?.message || res?.message || 'Record permanently deleted');
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: ({ section, ids }) => trashService.bulkDeleteItems(section, ids),
    onSuccess: (res, { ids }) => {
      removeIdsFromCache(ids);
      setSelectedIds([]);
      setConfirmState(null);
      toast.success(res?.data?.message || res?.message || 'Selected records permanently deleted');
    },
  });

  const emptySectionMutation = useMutation({
    mutationFn: (section) => trashService.emptySection(section),
    onSuccess: (res) => {
      removeIdsFromCache(items.map((i) => i._id));
      setSelectedIds([]);
      setConfirmState(null);
      toast.success(res?.data?.message || res?.message || 'Trash section emptied');
    },
  });

  const emptyAllMutation = useMutation({
    mutationFn: () => trashService.emptyAll(),
    onSuccess: (res) => {
      setSelectedIds([]);
      setConfirmState(null);
      queryClient.setQueryData(['trash', 'stats'], {
        stats: { total: 0, organizations: 0, staff: 0, tasks: 0, leads: 0, warningThreshold: 100, warningActive: false },
      });
      queryClient.setQueryData(['trash', 'items', activeTab, page, debouncedSearch, branchFilter], {
        items: [],
        pagination: { total: 0, page: 1, totalPages: 1 },
      });
      toast.success(res?.data?.message || res?.message || 'All Trash sections emptied');
    },
  });

  const getItemTitle = (item) => {
    if (activeTab === 'staff') return `${item.first_name || ''} ${item.last_name || ''}`.trim() || item.email;
    if (activeTab === 'tasks') return item.title || item.candidateName || 'Untitled Task';
    return item.name || item.email || String(item._id);
  };

  const getItemSubtitle = (item) => {
    if (activeTab === 'organizations') return `${item.institution_type || ''} • ${item.city || ''}`;
    if (activeTab === 'staff') return `${item.employee_code || ''} • ${item.email || ''} • ${item.department || ''}`;
    if (activeTab === 'tasks') return `${item.candidateName || ''} • ${item.status || ''}`;
    return `${item.phone_number || ''} • ${item.current_status || ''}${item.institution_name ? ` • ${item.institution_name}` : ''}`;
  };

  const handleConfirmAction = () => {
    if (!confirmState) return;
    if (confirmState.type === 'restore') {
      restoreMutation.mutate({ section: activeTab, id: confirmState.item._id });
    } else if (confirmState.type === 'permanent') {
      permanentDeleteMutation.mutate({ section: activeTab, id: confirmState.item._id });
    } else if (confirmState.type === 'bulk') {
      bulkDeleteMutation.mutate({ section: activeTab, ids: selectedIds });
    } else if (confirmState.type === 'emptySection') {
      emptySectionMutation.mutate(activeTab);
    } else if (confirmState.type === 'emptyAll') {
      emptyAllMutation.mutate();
    }
  };

  const isMutating =
    restoreMutation.isPending ||
    permanentDeleteMutation.isPending ||
    bulkDeleteMutation.isPending ||
    emptySectionMutation.isPending ||
    emptyAllMutation.isPending;

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#2b0c14] flex items-center gap-2">
            <Trash2 className="text-[#5a0c1e]" size={22} />
            Centralized Trash Management
          </h1>
          <p className="text-xs text-[#6f5747] mt-0.5">
            Restore soft-deleted CRM records or permanently purge items (Super Admin only).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(isSuperAdmin || user?.role === ROLES.DEVELOPER) && (
            <Button
              variant={showAudit ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setShowAudit((v) => !v)}
            >
              <History size={14} />
              <span>{showAudit ? 'Hide Audit Logs' : 'Audit Logs'}</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              statsQuery.refetch();
              itemsQuery.refetch();
            }}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </Button>
          {isSuperAdmin && (stats.total || 0) > 0 && (
            <Button
              variant="danger"
              size="sm"
              onClick={() =>
                setConfirmState({
                  type: 'emptyAll',
                  title: 'Empty Entire Trash?',
                  message: `This will permanently delete all ${stats.total} record(s) across Organizations, Staff, Tasks, and Leads. This cannot be undone.`,
                })
              }
            >
              <Trash2 size={14} />
              <span>Empty All Trash ({stats.total})</span>
            </Button>
          )}
        </div>
      </div>

      {/* Section Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const active = activeTab === sec.key;
          return (
            <button
              key={sec.key}
              type="button"
              onClick={() => {
                setActiveTab(sec.key);
                setSearchParams({ tab: sec.key });
              }}
              className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between ${
                active
                  ? 'bg-[#5a0c1e] text-white border-[#5a0c1e] shadow-sm'
                  : 'bg-white text-[#2b0c14] border-[#ebd9c8] hover:border-[#caa050]'
              }`}
            >
              <div className="flex items-center gap-2">
                <Icon size={16} />
                <span className="text-sm font-semibold">{sec.label}</span>
              </div>
              <Badge variant={active ? 'warning' : 'neutral'}>{stats[sec.key] ?? 0}</Badge>
            </button>
          );
        })}
      </div>

      {/* Filters & Bulk Actions */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <div className="flex-1 min-w-[200px]">
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${currentSection.label.toLowerCase()} in trash...`}
              />
            </div>
            {isSuperAdmin && (
              <div className="w-44">
                <Select
                  variant="compact"
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  options={[
                    { value: 'all', label: 'All Branches' },
                    { value: BRANCHES.BENGALURU, label: 'Bengaluru' },
                    { value: BRANCHES.MYSURU, label: 'Mysuru' },
                    { value: BRANCHES.BELAGAVI, label: 'Belagavi' },
                  ]}
                />
              </div>
            )}
          </div>

          {isSuperAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.length > 0 && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() =>
                    setConfirmState({
                      type: 'bulk',
                      title: `Delete ${selectedIds.length} Selected Item(s)?`,
                      message: `Permanently delete ${selectedIds.length} selected record(s) from ${currentSection.label}? This action is irreversible.`,
                    })
                  }
                >
                  Delete Selected ({selectedIds.length})
                </Button>
              )}
              {(stats[activeTab] || 0) > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setConfirmState({
                      type: 'emptySection',
                      title: `Empty ${currentSection.label} Trash?`,
                      message: `Permanently delete all ${stats[activeTab] || 0} record(s) in ${currentSection.label}? This cannot be undone.`,
                    })
                  }
                >
                  Empty {currentSection.label}
                </Button>
              )}
            </div>
          )}
        </div>

        {itemsQuery.isLoading ? (
          <div className="py-10 flex justify-center">
            <LoadingSpinner />
          </div>
        ) : items.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#6f5747]">
            No records found in {currentSection.label} Trash.
          </div>
        ) : (
          <div className="divide-y divide-[#f1e6d8]">
            {items.map((item) => {
              const checked = selectedIds.includes(item._id);
              return (
                <div key={item._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {isSuperAdmin && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, item._id] : prev.filter((x) => x !== item._id)
                          )
                        }
                        aria-label={`Select ${getItemTitle(item)}`}
                        className="mt-1"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#2b0c14] truncate">
                        {getItemTitle(item)}
                      </div>
                      <div className="text-xs text-[#6f5747]">{getItemSubtitle(item)}</div>
                      <div className="text-[11px] text-[#9c8272] mt-0.5">
                        Branch: {item.branch || 'all'} • Deleted:{' '}
                        {item.deletedAt ? new Date(item.deletedAt).toLocaleString('en-IN') : 'Archived'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {canRestoreCurrent && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setConfirmState({
                            type: 'restore',
                            item,
                            title: `Restore ${getItemTitle(item)}?`,
                            message: `Restore this record back to active ${currentSection.label}?`,
                          })
                        }
                      >
                        <RotateCcw size={13} />
                        <span>Restore</span>
                      </Button>
                    )}
                    {isSuperAdmin && (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() =>
                          setConfirmState({
                            type: 'permanent',
                            item,
                            title: `Permanently Delete ${getItemTitle(item)}?`,
                            message: 'This record will be permanently erased from the database and cannot be restored.',
                          })
                        }
                      >
                        <Trash2 size={13} />
                        <span>Delete Forever</span>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="mt-4 pt-3 border-t border-[#f1e6d8] flex items-center justify-between text-xs text-[#6f5747]">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {showAudit && (
        <Card title="Recent Trash & Organization Audit Trail">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#6f5747]">No audit records logged yet.</p>
          ) : (
            <div className="divide-y divide-[#f1e6d8] max-h-72 overflow-y-auto text-xs">
              {auditLogs.map((log) => (
                <div key={log._id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#5a0c1e]">{log.action}</span>{' '}
                    <span className="text-[#4a3728]">({log.entityType})</span> — {log.actorEmail}
                  </div>
                  <span className="text-[#9c8272]">
                    {log.createdAt ? new Date(log.createdAt).toLocaleString('en-IN') : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        onConfirm={handleConfirmAction}
        title={confirmState?.title || 'Confirm Action'}
        message={confirmState?.message || ''}
        confirmText={confirmState?.type === 'restore' ? 'Restore' : 'Permanently Delete'}
        danger={confirmState?.type !== 'restore'}
        loading={isMutating}
      />
    </div>
  );
};
