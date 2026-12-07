const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');

const { ROLES, BRANCHES } = require('../src/config/constants');
const Student = require('../src/modules/students/student.model');
const { Lead } = require('../src/modules/leads/lead.model');
const { ExportAuditLog } = require('../src/modules/exports/exportAuditLog.model');
const {
  getExportMetadata,
  previewExport,
  generateExport,
} = require('../src/modules/exports/export.controller');
const {
  generateCsvBuffer,
  generateXlsxBuffer,
} = require('../src/modules/exports/exportFormats');

const invoke = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(k, v) {
        this.headers[k.toLowerCase()] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve({ res: this, err: null });
        return this;
      },
      send(payload) {
        this.body = payload;
        resolve({ res: this, err: null });
        return this;
      },
    };
    handler(req, res, (err) => resolve({ res, err }));
  });

describe('Smart Student & Lead Data Export System', () => {
  const orig = {
    stuCount: Student.countDocuments,
    stuFind: Student.find,
    leadCount: Lead.countDocuments,
    leadFind: Lead.find,
    auditCreate: ExportAuditLog.create,
  };

  afterEach(() => {
    Student.countDocuments = orig.stuCount;
    Student.find = orig.stuFind;
    Lead.countDocuments = orig.leadCount;
    Lead.find = orig.leadFind;
    ExportAuditLog.create = orig.auditCreate;
  });

  it('1. getExportMetadata separates Student & Lead catalogs and blocks unauthorized roles (403)', async () => {
    const forbidden = await invoke(getExportMetadata, {
      user: { _id: 'u1', role: ROLES.COUNSELLOR, branch: BRANCHES.BENGALURU },
      params: { module: 'students' },
    });
    assert.ok(forbidden.err);
    assert.equal(forbidden.err.statusCode, 403);

    const stuMeta = await invoke(getExportMetadata, {
      user: { _id: 'sa', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      params: { module: 'students' },
    });
    assert.equal(stuMeta.err, null);
    assert.ok(stuMeta.res.body.fields.some((f) => f.key === 'studentId'));
    assert.ok(!stuMeta.res.body.fields.some((f) => f.key === 'phone_number'));

    const leadMeta = await invoke(getExportMetadata, {
      user: { _id: 'sa', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      params: { module: 'leads' },
    });
    assert.equal(leadMeta.err, null);
    assert.ok(leadMeta.res.body.fields.some((f) => f.key === 'phone_number'));
    assert.ok(!leadMeta.res.body.fields.some((f) => f.key === 'studentId'));
  });

  it('2. Student export supports non-consecutive individual pages, custom column order, and audit logging', async () => {
    const allStudents = Array.from({ length: 6 }, (_, i) => ({
      _id: `stu_${i + 1}`,
      studentId: `AET-00${i + 1}`,
      studentName: `Student ${i + 1}`,
      email: `s${i + 1}@aeterna.com`,
      branch: BRANCHES.BENGALURU,
    }));

    Student.countDocuments = async () => allStudents.length;
    Student.find = () => ({
      select: () => ({
        sort: () => ({
          skip: (s) => ({
            limit: (l) => ({
              lean: async () => allStudents.slice(s, s + l),
            }),
          }),
        }),
      }),
    });

    let loggedAudit = null;
    ExportAuditLog.create = async (doc) => {
      loggedAudit = doc;
      return { _id: 'aud_1' };
    };

    const { res, err } = await invoke(generateExport, {
      user: { _id: 'sa', email: 'sa@aeterna.com', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      branchScope: 'all',
      body: {
        module: 'students',
        format: 'csv',
        fields: ['email', 'studentName'], // Custom order
        pagination: { mode: 'individual', pages: [1, 3], pageSize: 2 },
        sort: { field: 'createdAt', direction: 'asc' },
      },
    });

    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    const csvText = res.body.toString('utf8');
    const lines = csvText.replace(/^\uFEFF/, '').split('\r\n');
    assert.equal(lines[0], 'Email,Student Name');
    assert.equal(lines.length, 5); // header + 4 rows (pages 1 & 3 @ 2/page)
    assert.match(lines[1], /s1@aeterna\.com,Student 1/);
    assert.match(lines[3], /s5@aeterna\.com,Student 5/);
    assert.equal(loggedAudit.recordCount, 4);
    assert.deepEqual(loggedAudit.fields, ['email', 'studentName']);
  });

  it('3. Lead export validates invalid pages, invalid fields, and unauthorized branch (400/403)', async () => {
    Lead.countDocuments = async () => 5;

    const badPage = await invoke(generateExport, {
      user: { _id: 'sa', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      body: {
        module: 'leads',
        format: 'csv',
        fields: ['name'],
        pagination: { mode: 'single', page: 99, pageSize: 10 },
      },
    });
    assert.equal(badPage.err.statusCode, 400);

    const badField = await invoke(generateExport, {
      user: { _id: 'sa', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      body: {
        module: 'leads',
        format: 'csv',
        fields: ['passwordHash'],
        pagination: { mode: 'all', pageSize: 10 },
      },
    });
    assert.equal(badField.err.statusCode, 400);

    const badBranch = await invoke(generateExport, {
      user: { _id: 'bm', role: ROLES.BRANCH_MANAGER, branch: BRANCHES.BENGALURU },
      body: {
        module: 'leads',
        format: 'csv',
        fields: ['name'],
        filters: { branch: BRANCHES.MYSURU },
        pagination: { mode: 'all', pageSize: 10 },
      },
    });
    assert.equal(badBranch.err.statusCode, 403);
  });

  it('4. CSV handles UTF-8 & special chars; XLSX generates valid ZIP/OpenXML buffer', () => {
    const cols = [
      { key: 'name', label: 'Name' },
      { key: 'phone_number', label: 'Phone Number' },
      { key: 'score', label: 'Score' },
      { key: 'date', label: 'Date' },
    ];
    const rows = [
      {
        name: 'Riya, "Aeterna"\nHub',
        phone_number: '919012387311',
        score: 92,
        date: new Date('2026-01-15T00:00:00Z'),
      },
    ];

    const csvBuf = generateCsvBuffer(cols, rows);
    const csvStr = csvBuf.toString('utf8');
    assert.ok(csvStr.startsWith('\uFEFF'));
    assert.ok(csvStr.includes('"Riya, ""Aeterna""\nHub","=""919012387311""",92,2026-01-15'));

    const xlsxBuf = generateXlsxBuffer(cols, rows, 'Leads');
    assert.equal(xlsxBuf.slice(0, 2).toString('utf8'), 'PK');
    assert.ok(xlsxBuf.includes('xl/worksheets/sheet1.xml'));
    assert.ok(xlsxBuf.includes('xl/workbook.xml'));
  });

  it('5. previewExport returns totalRecords, totalPages & estimatedExportCount without generating file', async () => {
    Lead.countDocuments = async () => 55;

    const { res, err } = await invoke(previewExport, {
      user: { _id: 'sa', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      body: {
        module: 'leads',
        format: 'xlsx',
        fields: ['name', 'phone_number'],
        pagination: { mode: 'range', startPage: 2, endPage: 3, pageSize: 25 },
      },
    });

    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.preview.totalRecords, 55);
    assert.equal(res.body.preview.totalPages, 3);
    assert.equal(res.body.preview.estimatedExportCount, 30); // page 2 (25) + page 3 (5)
  });
});
