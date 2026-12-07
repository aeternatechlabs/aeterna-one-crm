const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const PipelineStudent = require('../src/modules/pipeline/pipeline.model');
const Student = require('../src/modules/students/student.model');
const Task = require('../src/modules/tasks/task.model');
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

describe('Dashboard Summary Real KPI Trends', () => {
  const orig = {
    pipelineCount: PipelineStudent.countDocuments,
    pipelineAgg: PipelineStudent.aggregate,
    studentCount: Student.countDocuments,
    taskFind: Task.find,
  };

  afterEach(() => {
    PipelineStudent.countDocuments = orig.pipelineCount;
    PipelineStudent.aggregate = orig.pipelineAgg;
    Student.countDocuments = orig.studentCount;
    Task.find = orig.taskFind;
  });

  it('computes real up, down, and neutral period-over-period percentages from DB counts', async () => {
    PipelineStudent.aggregate = async () => [];
    Task.find = () => ({
      sort: () => ({
        limit: () => ({
          lean: async () => [],
        }),
      }),
    });

    PipelineStudent.countDocuments = async (query = {}) => {
      // Total leads (no stage, no createdAt)
      if (!query.stage && !query.createdAt) return 30;
      // Leads: curr = 15, prev = 10 => +50% (up)
      if (!query.stage && query.createdAt?.$gte && !query.createdAt?.$lt) return 15;
      if (!query.stage && query.createdAt?.$gte && query.createdAt?.$lt) return 10;

      const stages = query.stage?.$in || [];
      // Applications (11 stages) => curr = 4, prev = 8 => -50% (down)
      if (stages.length > 5 && !query.createdAt) return 17;
      if (stages.length > 5 && query.createdAt?.$gte && !query.createdAt?.$lt) return 4;
      if (stages.length > 5 && query.createdAt?.$gte && query.createdAt?.$lt) return 8;

      // Visas approved (4 stages) => curr = 0, prev = 0 => 0% (neutral)
      if (stages.length === 4 && !query.createdAt) return 7;
      if (stages.length === 4 && query.createdAt) return 0;

      return 0;
    };

    Student.countDocuments = async (query = {}) => {
      if (!query.createdAt) return 5;
      // Active students: curr = 3, prev = 4 => -25% (down)
      if (query.createdAt?.$gte && !query.createdAt?.$lt) return 3;
      if (query.createdAt?.$gte && query.createdAt?.$lt) return 4;
      return 0;
    };

    const { res, err } = await invoke(getDashboardSummary, {
      user: { _id: 'u1', role: 'branch_manager', branch: 'bengaluru' },
      branchScope: 'bengaluru',
      query: { period: '30' },
    });

    assert.equal(err, null);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.trends.totalLeads, {
      changePercent: 50,
      direction: 'up',
      currentCount: 15,
      previousCount: 10,
    });
    assert.deepEqual(res.body.trends.activeStudents, {
      changePercent: -25,
      direction: 'down',
      currentCount: 3,
      previousCount: 4,
    });
    assert.deepEqual(res.body.trends.totalApplications, {
      changePercent: -50,
      direction: 'down',
      currentCount: 4,
      previousCount: 8,
    });
    assert.deepEqual(res.body.trends.visasApproved, {
      changePercent: 0,
      direction: 'neutral',
      currentCount: 0,
      previousCount: 0,
    });
  });
});
