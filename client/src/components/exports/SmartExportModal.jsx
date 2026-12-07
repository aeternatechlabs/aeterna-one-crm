import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Eye,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { ROLES, BRANCHES } from '../../config/constants';
import { exportService } from '../../services/export.service';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Badge } from '../common/Badge';
import { LoadingSpinner } from '../common/LoadingSpinner';

const PAGE_SIZE_PRESETS = [10, 25, 50, 100];

export const SmartExportModal = ({
  isOpen,
  onClose,
  module = 'leads',
  initialFilters = {},
}) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === ROLES.SUPER_ADMIN;

  const [fieldsCatalog, setFieldsCatalog] = useState([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [fieldSearch, setFieldSearch] = useState('');
  const [selectedFields, setSelectedFields] = useState([]);
  const [dragIndex, setDragIndex] = useState(null);

  const [filters, setFilters] = useState({
    branch: isSuperAdmin ? 'all' : user?.branch || BRANCHES.BENGALURU,
    status: 'all',
    source: 'all',
    study_level: 'all',
    loanStatus: 'all',
    course: '',
    dateFrom: '',
    dateTo: '',
    ...initialFilters,
  });

  const [paginationMode, setPaginationMode] = useState('all');
  const [pageSize, setPageSize] = useState(25);
  const [singlePage, setSinglePage] = useState(1);
  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(1);
  const [individualPagesInput, setIndividualPagesInput] = useState('1');

  const [format, setFormat] = useState(''); // Must be chosen manually
  const [previewData, setPreviewData] = useState(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingMeta(true);
    setPreviewData(null);
    setFormat('');
    setFieldSearch('');

    exportService
      .getMetadata(module)
      .then((res) => {
        if (!active) return;
        const fields = res?.fields || res?.data?.fields || [];
        setFieldsCatalog(fields);
        setSelectedFields(fields.slice(0, 5).map((f) => f.key));
      })
      .catch(() => {
        if (active) setFieldsCatalog([]);
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, module]);

  const groupedFields = useMemo(() => {
    const term = fieldSearch.trim().toLowerCase();
    const groups = new Map();
    for (const f of fieldsCatalog) {
      if (term && !f.label.toLowerCase().includes(term) && !f.group.toLowerCase().includes(term)) {
        continue;
      }
      if (!groups.has(f.group)) groups.set(f.group, []);
      groups.get(f.group).push(f);
    }
    return Array.from(groups.entries());
  }, [fieldsCatalog, fieldSearch]);

  const fieldLabelMap = useMemo(
    () => new Map(fieldsCatalog.map((f) => [f.key, f.label])),
    [fieldsCatalog]
  );

  const toggleField = (key) => {
    setPreviewData(null);
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleGroup = (groupFields) => {
    setPreviewData(null);
    const keys = groupFields.map((f) => f.key);
    const allSelected = keys.every((k) => selectedFields.includes(k));
    if (allSelected) {
      setSelectedFields((prev) => prev.filter((k) => !keys.includes(k)));
    } else {
      setSelectedFields((prev) => Array.from(new Set([...prev, ...keys])));
    }
  };

  const moveField = (fromIdx, toIdx) => {
    if (toIdx < 0 || toIdx >= selectedFields.length || fromIdx === toIdx) return;
    setSelectedFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const buildPaginationPayload = () => {
    const safeSize = Math.min(200, Math.max(1, parseInt(pageSize, 10) || 25));
    if (paginationMode === 'individual') {
      const pages = individualPagesInput
        .split(',')
        .map((p) => parseInt(p.trim(), 10))
        .filter((n) => !Number.isNaN(n) && n > 0);
      return { mode: 'individual', pages, pageSize: safeSize };
    }
    if (paginationMode === 'range') {
      return {
        mode: 'range',
        startPage: parseInt(startPage, 10) || 1,
        endPage: parseInt(endPage, 10) || 1,
        pageSize: safeSize,
      };
    }
    if (paginationMode === 'single') {
      return { mode: 'single', page: parseInt(singlePage, 10) || 1, pageSize: safeSize };
    }
    return { mode: 'all', pageSize: safeSize };
  };

  const buildPayload = () => ({
    module,
    format,
    fields: selectedFields,
    filters: {
      ...(filters.branch && filters.branch !== 'all' ? { branch: filters.branch } : {}),
      ...(filters.status && filters.status !== 'all' ? { status: filters.status } : {}),
      ...(module === 'leads' && filters.source !== 'all' ? { source: filters.source } : {}),
      ...(module === 'leads' && filters.study_level !== 'all' ? { study_level: filters.study_level } : {}),
      ...(module === 'students' && filters.loanStatus !== 'all' ? { loanStatus: filters.loanStatus } : {}),
      ...(module === 'students' && filters.course?.trim() ? { course: filters.course.trim() } : {}),
      ...(filters.dateFrom ? { dateFrom: filters.dateFrom } : {}),
      ...(filters.dateTo ? { dateTo: filters.dateTo } : {}),
    },
    pagination: buildPaginationPayload(),
    sort: { field: 'createdAt', direction: 'desc' },
  });

  const handlePreview = async () => {
    if (selectedFields.length === 0) {
      toast.error('Please select at least one field.');
      return;
    }
    if (!format) {
      toast.error('Please choose Excel (.xlsx) or CSV (.csv) format.');
      return;
    }
    setIsPreviewing(true);
    try {
      const res = await exportService.previewExport(buildPayload());
      setPreviewData(res?.preview || res?.data?.preview || null);
    } catch {
      setPreviewData(null);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleGenerate = async () => {
    if (isGenerating) return;
    if (selectedFields.length === 0) {
      toast.error('Please select at least one field.');
      return;
    }
    if (!format) {
      toast.error('Please choose Excel (.xlsx) or CSV (.csv) format.');
      return;
    }
    setIsGenerating(true);
    try {
      const { filename } = await exportService.generateExport(buildPayload());
      toast.success(`Exported ${filename} successfully!`);
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to generate export.');
    } finally {
      setIsGenerating(false);
    }
  };

  const selectedPageCountLabel =
    paginationMode === 'all'
      ? 'All Pages'
      : paginationMode === 'single'
      ? `Page ${singlePage}`
      : paginationMode === 'range'
      ? `Pages ${startPage}–${endPage}`
      : `Pages [${individualPagesInput}]`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Smart ${module === 'students' ? 'Student' : 'Lead'} Data Export`}
      size="lg"
    >
      {loadingMeta ? (
        <div className="py-10 flex justify-center">
          <LoadingSpinner text="Loading export fields..." />
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          {/* Step 1 & 2: Field Selection + Ordering */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-[#2b0c14]">
                1. Select & Order Fields{' '}
                <Badge variant="primary">{selectedFields.length} selected</Badge>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPreviewData(null);
                    setSelectedFields(fieldsCatalog.map((f) => f.key));
                  }}
                >
                  Select All
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPreviewData(null);
                    setSelectedFields([]);
                  }}
                >
                  Deselect All
                </Button>
              </div>
            </div>

            <Input
              type="search"
              value={fieldSearch}
              onChange={(e) => setFieldSearch(e.target.value)}
              placeholder="Search exportable fields..."
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-52 overflow-y-auto p-3 rounded-xl border border-[#ebd9c8] bg-[#fcf9f2]">
              {groupedFields.map(([groupName, groupItems]) => {
                const allInGroup = groupItems.every((f) => selectedFields.includes(f.key));
                return (
                  <div key={groupName} className="space-y-1.5">
                    <div className="flex items-center justify-between border-b border-[#ebd9c8] pb-1">
                      <span className="font-bold text-[#5a0c1e]">{groupName}</span>
                      <button
                        type="button"
                        onClick={() => toggleGroup(groupItems)}
                        className="text-[11px] font-semibold text-[#9a6a24] hover:underline"
                      >
                        {allInGroup ? 'Clear group' : 'Select group'}
                      </button>
                    </div>
                    {groupItems.map((f) => (
                      <label key={f.key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedFields.includes(f.key)}
                          onChange={() => toggleField(f.key)}
                        />
                        <span className="text-[#2b0c14]">{f.label}</span>
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>

            {selectedFields.length > 0 && (
              <div className="space-y-1">
                <div className="font-semibold text-[#6f5747]">
                  Column Order (Drag & drop or use arrows):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedFields.map((key, idx) => (
                    <div
                      key={key}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null) moveField(dragIndex, idx);
                        setDragIndex(null);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#decbb7] text-[11px] font-medium cursor-grab"
                    >
                      <GripVertical size={11} className="text-[#9c8272]" />
                      <span>{fieldLabelMap.get(key) || key}</span>
                      <button type="button" onClick={() => moveField(idx, idx - 1)} aria-label={`Move ${key} left`}>
                        <ArrowUp size={10} />
                      </button>
                      <button type="button" onClick={() => moveField(idx, idx + 1)} aria-label={`Move ${key} right`}>
                        <ArrowDown size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Filters */}
          <div className="space-y-2 pt-2 border-t border-[#f1e6d8]">
            <div className="font-bold text-sm text-[#2b0c14]">2. Filters</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {isSuperAdmin && (
                <Select
                  label="Branch"
                  value={filters.branch}
                  onChange={(e) => {
                    setPreviewData(null);
                    setFilters((p) => ({ ...p, branch: e.target.value }));
                  }}
                  options={[
                    { value: 'all', label: 'All Branches' },
                    { value: BRANCHES.BENGALURU, label: 'Bengaluru' },
                    { value: BRANCHES.MYSURU, label: 'Mysuru' },
                    { value: BRANCHES.BELAGAVI, label: 'Belagavi' },
                  ]}
                />
              )}
              <Input
                label="From Date"
                type="date"
                value={filters.dateFrom}
                onChange={(e) => {
                  setPreviewData(null);
                  setFilters((p) => ({ ...p, dateFrom: e.target.value }));
                }}
              />
              <Input
                label="To Date"
                type="date"
                value={filters.dateTo}
                onChange={(e) => {
                  setPreviewData(null);
                  setFilters((p) => ({ ...p, dateTo: e.target.value }));
                }}
              />
              {module === 'students' ? (
                <>
                  <Select
                    label="Admission Status"
                    value={filters.status}
                    onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
                    options={[
                      { value: 'all', label: 'All Statuses' },
                      { value: 'active', label: 'Active' },
                      { value: 'enrolled', label: 'Enrolled' },
                      { value: 'withdrawn', label: 'Withdrawn' },
                    ]}
                  />
                  <Input
                    label="Course / Field"
                    value={filters.course}
                    onChange={(e) => setFilters((p) => ({ ...p, course: e.target.value }))}
                    placeholder="e.g. Computer Science"
                  />
                </>
              ) : (
                <>
                  <Select
                    label="Lead Status"
                    value={filters.status}
                    onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
                    options={[
                      { value: 'all', label: 'All Statuses' },
                      { value: 'New', label: 'New' },
                      { value: 'Assigned', label: 'Assigned' },
                      { value: 'Interested', label: 'Interested' },
                      { value: 'Follow Up', label: 'Follow Up' },
                      { value: 'Deal Closed', label: 'Deal Closed' },
                    ]}
                  />
                  <Select
                    label="Lead Source"
                    value={filters.source}
                    onChange={(e) => setFilters((p) => ({ ...p, source: e.target.value }))}
                    options={[
                      { value: 'all', label: 'All Sources' },
                      { value: 'manual', label: 'Manual' },
                      { value: 'website', label: 'Website' },
                      { value: 'walk_in', label: 'Walk-In' },
                      { value: 'meta_ads', label: 'Meta Ads' },
                      { value: 'referral', label: 'Referral' },
                    ]}
                  />
                </>
              )}
            </div>
          </div>

          {/* Step 4: Pagination & Page Size */}
          <div className="space-y-2 pt-2 border-t border-[#f1e6d8]">
            <div className="font-bold text-sm text-[#2b0c14]">
              3. Pagination & Page Size <Badge variant="neutral">{selectedPageCountLabel}</Badge>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Page Selection Mode"
                value={paginationMode}
                onChange={(e) => {
                  setPreviewData(null);
                  setPaginationMode(e.target.value);
                }}
                options={[
                  { value: 'all', label: 'All Pages' },
                  { value: 'individual', label: 'Individual Pages (e.g. 1,3,5)' },
                  { value: 'range', label: 'Page Range (Start to End)' },
                  { value: 'single', label: 'Specific Single Page' },
                ]}
              />
              <Input
                label="Records Per Page (1–200)"
                type="number"
                min={1}
                max={200}
                value={pageSize}
                onChange={(e) => {
                  setPreviewData(null);
                  setPageSize(e.target.value);
                }}
              />
              <div className="flex items-end gap-1.5 pb-1">
                {PAGE_SIZE_PRESETS.map((sz) => (
                  <Button
                    key={sz}
                    type="button"
                    size="sm"
                    variant={Number(pageSize) === sz ? 'primary' : 'outline'}
                    onClick={() => {
                      setPreviewData(null);
                      setPageSize(sz);
                    }}
                  >
                    {sz}
                  </Button>
                ))}
              </div>
            </div>

            {paginationMode === 'individual' && (
              <Input
                label="Page Numbers (comma-separated, starting from 1)"
                value={individualPagesInput}
                onChange={(e) => {
                  setPreviewData(null);
                  setIndividualPagesInput(e.target.value);
                }}
                placeholder="e.g. 1, 3, 5, 8"
              />
            )}
            {paginationMode === 'range' && (
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Start Page"
                  type="number"
                  min={1}
                  value={startPage}
                  onChange={(e) => {
                    setPreviewData(null);
                    setStartPage(e.target.value);
                  }}
                />
                <Input
                  label="End Page"
                  type="number"
                  min={1}
                  value={endPage}
                  onChange={(e) => {
                    setPreviewData(null);
                    setEndPage(e.target.value);
                  }}
                />
              </div>
            )}
            {paginationMode === 'single' && (
              <Input
                label="Page Number"
                type="number"
                min={1}
                value={singlePage}
                onChange={(e) => {
                  setPreviewData(null);
                  setSinglePage(e.target.value);
                }}
              />
            )}
          </div>

          {/* Step 5: Format Selection */}
          <div className="space-y-2 pt-2 border-t border-[#f1e6d8]">
            <div className="font-bold text-sm text-[#2b0c14]">4. Choose Export Format *</div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setPreviewData(null);
                  setFormat('xlsx');
                }}
                className={`p-3 rounded-xl border flex items-center gap-2.5 font-semibold ${
                  format === 'xlsx'
                    ? 'bg-[#5a0c1e] text-white border-[#5a0c1e]'
                    : 'bg-white text-[#2b0c14] border-[#ebd9c8]'
                }`}
              >
                <FileSpreadsheet size={18} />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewData(null);
                  setFormat('csv');
                }}
                className={`p-3 rounded-xl border flex items-center gap-2.5 font-semibold ${
                  format === 'csv'
                    ? 'bg-[#5a0c1e] text-white border-[#5a0c1e]'
                    : 'bg-white text-[#2b0c14] border-[#ebd9c8]'
                }`}
              >
                <FileText size={18} />
                <span>CSV (.csv)</span>
              </button>
            </div>
          </div>

          {/* Step 6: Preview Summary */}
          {previewData && (
            <div className="p-3 rounded-xl bg-[#fcf9f2] border border-[#caa050] space-y-1">
              <div className="font-bold text-[#5a0c1e]">Export Preview Summary</div>
              <div>
                Module: <strong>{previewData.module}</strong> • Format:{' '}
                <strong>{previewData.format?.toUpperCase()}</strong> • Fields:{' '}
                <strong>{previewData.selectedFieldsCount}</strong>
              </div>
              <div>
                Matching Records: <strong>{previewData.totalRecords}</strong> (
                {previewData.totalPages} pages @ {previewData.pageSize}/page) • Estimated Export:{' '}
                <strong>{previewData.estimatedExportCount}</strong>
              </div>
            </div>
          )}

          {/* Step 7: Actions */}
          <div className="pt-3 border-t border-[#f1e6d8] flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={isPreviewing}
                onClick={handlePreview}
              >
                <Eye size={14} />
                <span>Preview Configuration</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isGenerating || selectedFields.length === 0 || !format}
                loading={isGenerating}
                onClick={handleGenerate}
              >
                <Download size={14} />
                <span>Generate Export</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
