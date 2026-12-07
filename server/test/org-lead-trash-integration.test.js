const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { ROLES, BRANCHES } = require('../src/config/constants');
const { Institution } = require('../src/modules/institutions/institution.model');
const { Lead } = require('../src/modules/leads/lead.model');
const Employee = require('../src/modules/employees/employee.model');
const Task = require('../src/modules/tasks/task.model');
const PipelineStudent = require('../src/modules/pipeline/pipeline.model');
const Student = require('../src/modules/students/student.model');
const { TrashAuditLog } = require('../src/modules/trash/trashAuditLog.model');
const {
  getInstitutionOptions,
  deleteInstitution,
} = require('../src/modules/institutions/institution.controller');
const { createLead, updateLead } = require('../src/modules/leads/lead.controller');
const {
  restoreTrashItem,
  permanentDeleteTrashItem,
  bulkDeleteTrashItems,
  emptyTrashSection,
  emptyAllTrash,
} = require('../src/modules/trash/trash.controller');
const { getDashboardSummary } = require('../src/modules/pipeline/pipeline.controller');

const invoke = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        resolve({ res: this, err: null });
        return this;
      },
    };
    handler(req, res, (err) => resolve({ res, err }));
  });

describe('Organization, Lead Integration & Centralized Trash Suite', () => {
  const orig = {
    instFind: Institution.find,
    instCount: Institution.countDocuments,
    instFindById: Institution.findById,
    instFindOne: Institution.findOne,
    instDeleteMany: Institution.deleteMany,
    leadCount: Lead.countDocuments,
    leadFindOne: Lead.findOne,
    leadFindById: Lead.findById,
    leadCreate: Lead.create,
    leadDeleteMany: Lead.deleteMany,
    empCount: Employee.countDocuments,
    empFind: Employee.find,
    empDeleteMany: Employee.deleteMany,
    taskCount: Task.countDocuments,
    taskDeleteMany: Task.deleteMany,
    pipeCount: PipelineStudent.countDocuments,
    stuCount: Student.countDocuments,
    auditCreate: TrashAuditLog.create,
  };

  afterEach(() => {
    Institution.find = orig.instFind;
    Institution.countDocuments = orig.instCount;
    Institution.findById = orig.instFindById;
    Institution.findOne = orig.instFindOne;
    Institution.deleteMany = orig.instDeleteMany;
    Lead.countDocuments = orig.leadCount;
    Lead.findOne = orig.leadFindOne;
    Lead.findById = orig.leadFindById;
    Lead.create = orig.leadCreate;
    Lead.deleteMany = orig.leadDeleteMany;
    Employee.countDocuments = orig.empCount;
    Employee.find = orig.empFind;
    Employee.deleteMany = orig.empDeleteMany;
    Task.countDocuments = orig.taskCount;
    Task.deleteMany = orig.taskDeleteMany;
    PipelineStudent.countDocuments = orig.pipeCount;
    Student.countDocuments = orig.stuCount;
    TrashAuditLog.create = orig.auditCreate;
  });

  it('1. getInstitutionOptions returns minimal ID/name payload and hasMore pagination', async () => {
    Institution.find = () => ({
      select: () => ({
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () => [
                { _id: 'org_1', name: 'RV College', institution_type: 'college', city: 'Bengaluru' },
              ],
            }),
          }),
        }),
      }),
    });
    Institution.countDocuments = async () => 25;

    const { res, err } = await invoke(getInstitutionOptions, {
      user: { role: ROLES.COUNSELLOR, branch: BRANCHES.BENGALURU },
      query: { page: '1', limit: '15', search: 'RV' },
    });

    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.options.length, 1);
    assert.equal(res.body.options[0].name, 'RV College');
    assert.equal(res.body.pagination.hasMore, true);
  });

  it('2. deleteInstitution blocks Trash move (409) when active leads exist across any branch', async () => {
    Institution.findById = async () => ({
      _id: 'org_1',
      name: 'Christ University',
      branch: BRANCHES.BENGALURU,
      deletionStage: 'ACTIVE',
      save: async () => {},
    });
    Lead.countDocuments = async () => 3;

    const { err } = await invoke(deleteInstitution, {
      user: { _id: 'u1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      params: { id: 'org_1' },
    });

    assert.ok(err);
    assert.equal(err.statusCode, 409);
    assert.match(err.message, /3 active lead/i);
  });

  it('3. createLead & updateLead validate organization existence and ACTIVE status', async () => {
    Lead.findOne = () => ({
      select: () => ({ populate: async () => null }),
    });
    Institution.findById = () => ({
      select: async () => ({ _id: 'org_trashed', name: 'Old Org', deletionStage: 'TRASH', branch: BRANCHES.BENGALURU }),
    });

    const { err } = await invoke(createLead, {
      user: { _id: 'u1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      body: { name: 'Aarav', phone_number: '+919876543210', institution_id: 'org_trashed' },
    });
    assert.ok(err);
    assert.equal(err.statusCode, 400);

    let savedLead = null;
    Lead.findById = async () => ({
      _id: 'lead_1',
      branch: BRANCHES.BENGALURU,
      deletionStage: 'ACTIVE',
      current_status: 'New',
      assigned_to: null,
      save: async function () {
        savedLead = this;
      },
    });
    Institution.findById = () => ({
      select: async () => ({ _id: 'org_2', name: 'MS Ramaiah', deletionStage: 'ACTIVE', branch: BRANCHES.ALL }),
    });

    const updateResult = await invoke(updateLead, {
      user: { _id: 'u2', role: ROLES.COUNSELLOR, branch: BRANCHES.BENGALURU },
      params: { id: 'lead_1' },
      body: { institution_id: 'org_2' },
    });
    assert.equal(updateResult.err, null);
    assert.equal(updateResult.res.statusCode, 200);
    assert.equal(savedLead.institution_id, 'org_2');
    assert.equal(savedLead.institution_name, 'MS Ramaiah');
  });

  it('4. restoreTrashItem blocks duplicate active organization conflict (409) and logs restore on success', async () => {
    Institution.findOne = (filter) => {
      if (filter._id && filter._id.$ne) {
        return { select: async () => ({ _id: 'org_active', name: 'RV College', city: 'Bengaluru' }) };
      }
      return Promise.resolve({
        _id: 'org_trash',
        name: 'RV College',
        branch: BRANCHES.BENGALURU,
        deletionStage: 'TRASH',
        save: async () => {},
      });
    };

    const conflictRes = await invoke(restoreTrashItem, {
      user: { _id: 'u1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      params: { section: 'organizations', id: 'org_trash' },
    });
    assert.ok(conflictRes.err);
    assert.equal(conflictRes.err.statusCode, 409);

    let auditLogged = false;
    TrashAuditLog.create = async (doc) => {
      if (doc.action === 'RESTORE' && doc.entityType === 'organizations') auditLogged = true;
      return { _id: 'aud_1' };
    };
    Institution.findOne = (filter) => {
      if (filter._id && filter._id.$ne) {
        return { select: async () => null };
      }
      return Promise.resolve({
        _id: 'org_trash',
        name: 'RV College',
        branch: BRANCHES.BENGALURU,
        deletionStage: 'TRASH',
        save: async () => {},
      });
    };

    const okRes = await invoke(restoreTrashItem, {
      user: { _id: 'u1', role: ROLES.BRANCH_MANAGER, branch: BRANCHES.BENGALURU },
      params: { section: 'organizations', id: 'org_trash' },
    });
    assert.equal(okRes.err, null);
    assert.equal(okRes.res.statusCode, 200);
    assert.equal(auditLogged, true);
  });

  it('5. Permanent deletion, bulk delete, empty section & empty all are strictly Super Admin ONLY', async () => {
    const nonAdmin = { _id: 'u2', role: ROLES.BRANCH_MANAGER, branch: BRANCHES.BENGALURU };
    for (const [fn, req] of [
      [permanentDeleteTrashItem, { user: nonAdmin, params: { section: 'leads', id: 'l1' } }],
      [bulkDeleteTrashItems, { user: nonAdmin, params: { section: 'leads' }, body: { ids: ['l1'] } }],
      [emptyTrashSection, { user: nonAdmin, params: { section: 'leads' } }],
      [emptyAllTrash, { user: nonAdmin }],
    ]) {
      const { err } = await invoke(fn, req);
      assert.ok(err);
      assert.equal(err.statusCode, 403);
    }

    let emptyAllAudit = false;
    TrashAuditLog.create = async (doc) => {
      if (doc.action === 'EMPTY_ALL') emptyAllAudit = true;
      return { _id: 'aud_2' };
    };
    Employee.find = () => ({ select: () => ({ lean: async () => [] }) });
    Institution.deleteMany = async () => ({ deletedCount: 2 });
    Employee.deleteMany = async () => ({ deletedCount: 1 });
    Task.deleteMany = async () => ({ deletedCount: 3 });
    Lead.deleteMany = async () => ({ deletedCount: 4 });

    const superRes = await invoke(emptyAllTrash, {
      user: { _id: 'sa1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
    });
    assert.equal(superRes.err, null);
    assert.equal(superRes.res.statusCode, 200);
    assert.equal(superRes.res.body.affectedCount, 10);
    assert.equal(emptyAllAudit, true);
  });

  it('6. getDashboardSummary includes Super Admin-only trashStats with 100-record warning threshold', async () => {
    PipelineStudent.countDocuments = async () => 0;
    Student.countDocuments = async () => 0;
    Institution.countDocuments = async () => 30;
    Employee.countDocuments = async () => 20;
    Task.countDocuments = async () => 25;
    Lead.countDocuments = async () => 25; // total = 100

    const saRes = await invoke(getDashboardSummary, {
      user: { _id: 'sa1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      query: { branch: 'all', period: '30' },
      branchScope: 'all',
    });
    assert.equal(saRes.err, null);
    assert.equal(saRes.res.body.trashStats.total, 100);
    assert.equal(saRes.res.body.trashStats.warningActive, true);

    Lead.countDocuments = async () => 24; // total = 99
    const saBelowRes = await invoke(getDashboardSummary, {
      user: { _id: 'sa1', role: ROLES.SUPER_ADMIN, branch: BRANCHES.ALL },
      query: { branch: 'all', period: '30' },
      branchScope: 'all',
    });
    assert.equal(saBelowRes.res.body.trashStats.total, 99);
    assert.equal(saBelowRes.res.body.trashStats.warningActive, false);
  });
});
