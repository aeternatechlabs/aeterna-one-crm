const { asyncHandler, ApiError, ApiResponse } = require('../../utils/devilWrapper');
const { hasPermission } = require('../../config/roles');
const { EXPORT_MODULES, getAuthorizedModuleFields } = require('./exportConfigs');
const { ExportAuditLog } = require('./exportAuditLog.model');
const { generateCsvBuffer, generateXlsxBuffer } = require('./exportFormats');

const MAX_PAGE_SIZE = 200;
const MAX_EXPORT_RECORDS = 10000;

function resolveExportModule(moduleKey, user) {
  const cfg = EXPORT_MODULES[moduleKey];
  if (!cfg) {
    throw new ApiError(400, `Invalid export module "${moduleKey}". Permitted: students, leads.`);
  }
  if (!hasPermission(user?.role, cfg.permissionResource, 'export')) {
    throw new ApiError(403, `Access denied: Role "${user?.role}" is not permitted to export ${moduleKey}.`);
  }
  return cfg;
}

function validateAndResolveColumns(moduleKey, requestedFields, userRole) {
  if (!Array.isArray(requestedFields) || requestedFields.length === 0) {
    throw new ApiError(400, 'Please select at least one field to export.');
  }

  const allModuleKeys = new Set(EXPORT_MODULES[moduleKey].fields.map((f) => f.key));
  const authorizedFields = getAuthorizedModuleFields(moduleKey, userRole);
  const authorizedMap = new Map(authorizedFields.map((f) => [f.key, f]));

  const seen = new Set();
  const columns = [];

  for (const fieldKey of requestedFields) {
    if (!allModuleKeys.has(fieldKey)) {
      throw new ApiError(400, `Invalid export field "${fieldKey}" for ${moduleKey}.`);
    }
    const def = authorizedMap.get(fieldKey);
    if (!def) {
      throw new ApiError(403, `Unauthorized field "${fieldKey}" for your role.`);
    }
    if (!seen.has(fieldKey)) {
      seen.add(fieldKey);
      columns.push(def);
    }
  }

  return columns;
}

function validatePaginationConfig(pagination = {}, totalRecords = 0) {
  const mode = pagination.mode || 'all';
  if (!['all', 'individual', 'range', 'single'].includes(mode)) {
    throw new ApiError(400, `Invalid pagination mode "${mode}". Permitted: all, individual, range, single.`);
  }

  const pageSize = parseInt(pagination.pageSize ?? 25, 10);
  if (Number.isNaN(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new ApiError(400, `Invalid pageSize. Must be between 1 and ${MAX_PAGE_SIZE}.`);
  }

  const totalPages = totalRecords > 0 ? Math.ceil(totalRecords / pageSize) : 0;

  if (mode === 'all') {
    return { mode, pageSize, totalPages, resolvedPages: [] };
  }

  if (totalRecords === 0) {
    return { mode, pageSize, totalPages: 0, resolvedPages: [] };
  }

  let resolvedPages = [];
  if (mode === 'single') {
    const p = parseInt(pagination.page, 10);
    if (Number.isNaN(p) || p < 1 || p > totalPages) {
      throw new ApiError(400, `Invalid page ${pagination.page}. Available pages: 1 to ${totalPages}.`);
    }
    resolvedPages = [p];
  } else if (mode === 'range') {
    const startPage = parseInt(pagination.startPage, 10);
    const endPage = parseInt(pagination.endPage, 10);
    if (
      Number.isNaN(startPage) ||
      Number.isNaN(endPage) ||
      startPage < 1 ||
      endPage < startPage ||
      endPage > totalPages
    ) {
      throw new ApiError(
        400,
        `Invalid page range (${pagination.startPage} to ${pagination.endPage}). Available pages: 1 to ${totalPages}.`
      );
    }
    for (let p = startPage; p <= endPage; p += 1) {
      resolvedPages.push(p);
    }
  } else if (mode === 'individual') {
    if (!Array.isArray(pagination.pages) || pagination.pages.length === 0) {
      throw new ApiError(400, 'Please select at least one page for individual page export.');
    }
    const uniquePages = new Set();
    for (const rawPage of pagination.pages) {
      const p = parseInt(rawPage, 10);
      if (Number.isNaN(p) || p < 1 || p > totalPages) {
        throw new ApiError(400, `Invalid page ${rawPage}. Available pages: 1 to ${totalPages}.`);
      }
      uniquePages.add(p);
    }
    resolvedPages = Array.from(uniquePages).sort((a, b) => a - b);
  }

  return { mode, pageSize, totalPages, resolvedPages };
}

function resolveSort(cfg, sort = {}) {
  const field = sort.field || cfg.defaultSortField;
  if (!cfg.allowedSortFields.has(field)) {
    throw new ApiError(400, `Invalid sort field "${field}".`);
  }
  const dir = sort.direction === 'asc' ? 1 : -1;
  return { [field]: dir, _id: 1 }; // Deterministic tie-breaker
}

const getExportMetadata = asyncHandler(async (req, res) => {
  const { module: moduleKey } = req.params;
  const cfg = resolveExportModule(moduleKey, req.user);
  const authorized = getAuthorizedModuleFields(moduleKey, req.user.role).map(
    ({ key, label, group }) => ({ key, label, group })
  );

  res.status(200).json(
    new ApiResponse(200, {
      module: cfg.key,
      label: cfg.label,
      fields: authorized,
      maxPageSize: MAX_PAGE_SIZE,
    })
  );
});

const previewExport = asyncHandler(async (req, res) => {
  const { module: moduleKey, fields, filters = {}, pagination = {}, format } = req.body || {};
  const cfg = resolveExportModule(moduleKey, req.user);
  const columns = validateAndResolveColumns(moduleKey, fields, req.user.role);

  if (!['xlsx', 'csv'].includes(format)) {
    throw new ApiError(400, 'Please select a valid export format (xlsx or csv).');
  }

  const query = cfg.buildFilterQuery(filters, req.user);
  const totalRecords = await cfg.model.countDocuments(query);
  const pageInfo = validatePaginationConfig(pagination, totalRecords);

  const estimatedExportCount =
    pageInfo.mode === 'all'
      ? totalRecords
      : pageInfo.resolvedPages.reduce((sum, p) => {
          const start = (p - 1) * pageInfo.pageSize;
          const remaining = Math.max(0, totalRecords - start);
          return sum + Math.min(pageInfo.pageSize, remaining);
        }, 0);

  res.status(200).json(
    new ApiResponse(200, {
      preview: {
        module: cfg.key,
        format,
        selectedFieldsCount: columns.length,
        totalRecords,
        totalPages: pageInfo.totalPages,
        pageSize: pageInfo.pageSize,
        paginationMode: pageInfo.mode,
        selectedPages: pageInfo.resolvedPages,
        estimatedExportCount,
      },
    })
  );
});

const generateExport = asyncHandler(async (req, res) => {
  const { module: moduleKey, format, fields, filters = {}, pagination = {}, sort = {} } = req.body || {};
  const cfg = resolveExportModule(moduleKey, req.user);

  if (!['xlsx', 'csv'].includes(format)) {
    throw new ApiError(400, 'Please select a valid export format (xlsx or csv).');
  }

  const columns = validateAndResolveColumns(moduleKey, fields, req.user.role);
  const query = cfg.buildFilterQuery(filters, req.user);
  const sortSpec = resolveSort(cfg, sort);

  const totalRecords = await cfg.model.countDocuments(query);
  const pageInfo = validatePaginationConfig(pagination, totalRecords);

  const dbSelect = Array.from(new Set(['_id', ...columns.map((c) => c.dbPath).join(' ').split(/\s+/)])).join(' ');
  const seenIds = new Set();
  const rows = [];

  const fetchBatch = async (skip, limit) => {
    let q = cfg.model.find(query).select(dbSelect).sort(sortSpec).skip(skip).limit(limit);
    for (const pop of cfg.populates) {
      q = q.populate(pop.path, pop.select);
    }
    const docs = await q.lean();
    for (const doc of docs) {
      const idStr = String(doc._id);
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);
      const flat = {};
      for (const col of columns) {
        flat[col.key] = col.extract(doc);
      }
      rows.push(flat);
    }
  };

  if (totalRecords > 0) {
    if (pageInfo.mode === 'all') {
      const cap = Math.min(totalRecords, MAX_EXPORT_RECORDS);
      for (let skip = 0; skip < cap; skip += pageInfo.pageSize) {
        await fetchBatch(skip, Math.min(pageInfo.pageSize, cap - skip));
      }
    } else {
      for (const p of pageInfo.resolvedPages) {
        if (rows.length >= MAX_EXPORT_RECORDS) break;
        const skip = (p - 1) * pageInfo.pageSize;
        await fetchBatch(skip, Math.min(pageInfo.pageSize, MAX_EXPORT_RECORDS - rows.length));
      }
    }
  }

  await ExportAuditLog.create({
    actorId: req.user._id,
    actorEmail: req.user.email || '',
    actorRole: req.user.role || '',
    module: cfg.key,
    format,
    fields: columns.map((c) => c.key),
    filters,
    pagination: {
      mode: pageInfo.mode,
      pageSize: pageInfo.pageSize,
      pages: pageInfo.resolvedPages,
    },
    recordCount: rows.length,
    branch: req.branchScope || req.user.branch || 'all',
  }).catch(() => null);

  const timestamp = new Date().toISOString().slice(0, 10);
  const filename = `aeterna-${cfg.key}-export-${timestamp}.${format}`;

  if (format === 'csv') {
    const buf = generateCsvBuffer(columns, rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(buf);
  }

  const buf = generateXlsxBuffer(columns, rows, cfg.label);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.status(200).send(buf);
});

module.exports = {
  getExportMetadata,
  previewExport,
  generateExport,
};
