const Student = require('../students/student.model');
const { Lead } = require('../leads/lead.model');
const { ROLES, BRANCHES } = require('../../config/constants');
const { ApiError } = require('../../utils/devilWrapper');

const EXPORT_MODULES = {
  students: {
    key: 'students',
    label: 'Students',
    permissionResource: 'students',
    model: Student,
    baseQuery: { isDeleted: false },
    allowedSortFields: new Set(['createdAt', 'updatedAt', 'studentName', 'studentId', 'status']),
    defaultSortField: 'createdAt',
    populates: [],
    fields: [
      // Identity & Contact
      { key: 'studentId', label: 'Student ID', group: 'Identity & Contact', dbPath: 'studentId', extract: (d) => d.studentId || '' },
      { key: 'studentName', label: 'Student Name', group: 'Identity & Contact', dbPath: 'studentName', extract: (d) => d.studentName || '' },
      { key: 'email', label: 'Email', group: 'Identity & Contact', dbPath: 'email', extract: (d) => d.email || '' },
      { key: 'phone', label: 'Phone / Mobile', group: 'Identity & Contact', dbPath: 'phone', extract: (d) => d.phone || '' },
      { key: 'gender', label: 'Gender', group: 'Identity & Contact', dbPath: 'identity.gender', extract: (d) => d.identity?.gender || '' },
      { key: 'dob', label: 'Date of Birth', group: 'Identity & Contact', dbPath: 'identity.dob', extract: (d) => (d.identity?.dob ? new Date(d.identity.dob) : '') },
      { key: 'city', label: 'City', group: 'Identity & Contact', dbPath: 'identity.address.city', extract: (d) => d.identity?.address?.city || '' },
      { key: 'state', label: 'State', group: 'Identity & Contact', dbPath: 'identity.address.state', extract: (d) => d.identity?.address?.state || '' },
      {
        key: 'passportNumber',
        label: 'Passport Number',
        group: 'Identity & Contact',
        dbPath: 'identity.passport.passportNumber',
        allowedRoles: [ROLES.SUPER_ADMIN, ROLES.BRANCH_MANAGER],
        extract: (d) => d.identity?.passport?.passportNumber || '',
      },
      // Admission & Branch
      { key: 'branch', label: 'Branch', group: 'Admission & Branch', dbPath: 'branch', extract: (d) => d.branch || '' },
      { key: 'status', label: 'Admission Status', group: 'Admission & Branch', dbPath: 'status', extract: (d) => d.status || '' },
      { key: 'assignedCounsellorName', label: 'Assigned Counsellor', group: 'Admission & Branch', dbPath: 'assignedCounsellorName', extract: (d) => d.assignedCounsellorName || '' },
      { key: 'assignedApplicationOfficerName', label: 'Application Officer', group: 'Admission & Branch', dbPath: 'assignedApplicationOfficerName', extract: (d) => d.assignedApplicationOfficerName || '' },
      { key: 'createdAt', label: 'Admission / Created Date', group: 'Admission & Branch', dbPath: 'createdAt', extract: (d) => (d.createdAt ? new Date(d.createdAt) : '') },
      // Academics & Preferences
      { key: 'highestQualification', label: 'Highest Qualification', group: 'Academics & Preferences', dbPath: 'academics.highestQualification', extract: (d) => d.academics?.highestQualification || '' },
      { key: 'undergradCgpa', label: 'Undergrad CGPA', group: 'Academics & Preferences', dbPath: 'academics.undergradCgpa', extract: (d) => (d.academics?.undergradCgpa ?? '') },
      { key: 'targetDegreeLevel', label: 'Target Degree Level', group: 'Academics & Preferences', dbPath: 'preferences.targetDegreeLevel', extract: (d) => d.preferences?.targetDegreeLevel || '' },
      { key: 'targetFieldsOfStudy', label: 'Course / Fields of Study', group: 'Academics & Preferences', dbPath: 'preferences.targetFieldsOfStudy', extract: (d) => (Array.isArray(d.preferences?.targetFieldsOfStudy) ? d.preferences.targetFieldsOfStudy.join(', ') : '') },
      { key: 'destinationCountries', label: 'Destination Countries', group: 'Academics & Preferences', dbPath: 'preferences.destinationCountries', extract: (d) => (Array.isArray(d.preferences?.destinationCountries) ? d.preferences.destinationCountries.join(', ') : '') },
      { key: 'targetIntakes', label: 'Target Intakes', group: 'Academics & Preferences', dbPath: 'preferences.targetIntakes', extract: (d) => (Array.isArray(d.preferences?.targetIntakes) ? d.preferences.targetIntakes.join(', ') : '') },
      // Financial
      { key: 'annualBudget', label: 'Annual Budget', group: 'Financial', dbPath: 'financial.annualBudget', extract: (d) => (d.financial?.annualBudget ?? 0) },
      { key: 'budgetCurrency', label: 'Budget Currency', group: 'Financial', dbPath: 'financial.budgetCurrency', extract: (d) => d.financial?.budgetCurrency || 'INR' },
      { key: 'fundingSource', label: 'Funding Source', group: 'Financial', dbPath: 'financial.fundingSource', extract: (d) => d.financial?.fundingSource || '' },
      { key: 'loanStatus', label: 'Fee / Loan Status', group: 'Financial', dbPath: 'financial.loanStatus', extract: (d) => d.financial?.loanStatus || '' },
    ],
    buildFilterQuery: (filters = {}, user) => {
      const q = { isDeleted: false };
      applyBranchScope(q, filters.branch, user);
      if (Array.isArray(filters.status) && filters.status.length > 0) {
        q.status = { $in: filters.status.map(String) };
      } else if (typeof filters.status === 'string' && filters.status && filters.status !== 'all') {
        q.status = filters.status;
      }
      if (typeof filters.loanStatus === 'string' && filters.loanStatus && filters.loanStatus !== 'all') {
        q['financial.loanStatus'] = filters.loanStatus;
      }
      if (typeof filters.course === 'string' && filters.course.trim()) {
        const escaped = filters.course.trim().slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        q['preferences.targetFieldsOfStudy'] = new RegExp(escaped, 'i');
      }
      applyDateRange(q, filters.dateFrom, filters.dateTo);
      if (Array.isArray(filters.recordIds) && filters.recordIds.length > 0) {
        q._id = { $in: filters.recordIds };
      }
      return q;
    },
  },

  leads: {
    key: 'leads',
    label: 'Leads',
    permissionResource: 'leads',
    model: Lead,
    baseQuery: { deletionStage: 'ACTIVE' },
    allowedSortFields: new Set(['createdAt', 'updatedAt', 'name', 'current_status', 'priority']),
    defaultSortField: 'createdAt',
    populates: [
      { path: 'assigned_to', select: 'name' },
      { path: 'institution_id', select: 'name' },
    ],
    fields: [
      // Lead Identity
      { key: 'name', label: 'Lead Name', group: 'Lead Identity', dbPath: 'name', extract: (d) => d.name || '' },
      { key: 'phone_number', label: 'Phone Number', group: 'Lead Identity', dbPath: 'phone_number', extract: (d) => d.phone_number || '' },
      { key: 'email', label: 'Email', group: 'Lead Identity', dbPath: 'email', extract: (d) => d.email || '' },
      { key: 'branch', label: 'Branch', group: 'Lead Identity', dbPath: 'branch', extract: (d) => d.branch || '' },
      { key: 'department', label: 'Department', group: 'Lead Identity', dbPath: 'department', extract: (d) => d.department || '' },
      // Study & Organization
      { key: 'destination_country', label: 'Destination Country', group: 'Study & Organization', dbPath: 'destination_country', extract: (d) => d.destination_country || '' },
      { key: 'study_level', label: 'Interested Course / Level', group: 'Study & Organization', dbPath: 'study_level', extract: (d) => d.study_level || '' },
      { key: 'intake_target', label: 'Target Intake', group: 'Study & Organization', dbPath: 'intake_target', extract: (d) => d.intake_target || '' },
      { key: 'organization', label: 'Primary Organization', group: 'Study & Organization', dbPath: 'institution_id institution_name', extract: (d) => d.institution_id?.name || d.institution_name || '' },
      // Pipeline & Follow-up
      { key: 'current_status', label: 'Lead Status', group: 'Pipeline & Follow-up', dbPath: 'current_status', extract: (d) => d.current_status || '' },
      { key: 'priority', label: 'Priority', group: 'Pipeline & Follow-up', dbPath: 'priority', extract: (d) => d.priority || '' },
      { key: 'source', label: 'Lead Source', group: 'Pipeline & Follow-up', dbPath: 'source', extract: (d) => d.source || '' },
      { key: 'assignedTelecaller', label: 'Assigned Telecaller / Staff', group: 'Pipeline & Follow-up', dbPath: 'assigned_to', extract: (d) => d.assigned_to?.name || '' },
      { key: 'follow_up_date', label: 'Follow-up Date', group: 'Pipeline & Follow-up', dbPath: 'follow_up_date', extract: (d) => (d.follow_up_date ? new Date(d.follow_up_date) : '') },
      { key: 'total_call_attempts', label: 'Call Attempts', group: 'Pipeline & Follow-up', dbPath: 'total_call_attempts', extract: (d) => (d.total_call_attempts ?? 0) },
      { key: 'createdAt', label: 'Created Date', group: 'Pipeline & Follow-up', dbPath: 'createdAt', extract: (d) => (d.createdAt ? new Date(d.createdAt) : '') },
    ],
    buildFilterQuery: (filters = {}, user) => {
      const q = { deletionStage: 'ACTIVE' };
      applyBranchScope(q, filters.branch, user);
      if (Array.isArray(filters.status) && filters.status.length > 0) {
        q.current_status = { $in: filters.status.map(String) };
      } else if (typeof filters.status === 'string' && filters.status && filters.status !== 'all') {
        q.current_status = filters.status;
      }
      if (typeof filters.source === 'string' && filters.source && filters.source !== 'all') {
        q.source = filters.source;
      }
      if (typeof filters.study_level === 'string' && filters.study_level && filters.study_level !== 'all') {
        q.study_level = filters.study_level;
      }
      if (typeof filters.assigned_to === 'string' && filters.assigned_to && filters.assigned_to !== 'all') {
        q.assigned_to = filters.assigned_to;
      }
      if (typeof filters.institution_id === 'string' && filters.institution_id && filters.institution_id !== 'all') {
        q.institution_id = filters.institution_id;
      }
      applyDateRange(q, filters.dateFrom, filters.dateTo);
      if (Array.isArray(filters.recordIds) && filters.recordIds.length > 0) {
        q._id = { $in: filters.recordIds };
      }
      return q;
    },
  },
};

function applyBranchScope(query, requestedBranch, user) {
  const isGlobal =
    user &&
    (user.role === ROLES.SUPER_ADMIN ||
      user.role === ROLES.DEVELOPER ||
      user.branch === BRANCHES.ALL);

  if (!isGlobal) {
    if (!user?.branch) {
      throw new ApiError(403, 'Branch access denied: Account has no assigned branch.');
    }
    if (Array.isArray(requestedBranch) && requestedBranch.some((b) => b !== user.branch && b !== 'all')) {
      throw new ApiError(403, `Branch access denied: You are restricted to '${user.branch}' branch.`);
    }
    if (typeof requestedBranch === 'string' && requestedBranch && requestedBranch !== 'all' && requestedBranch !== user.branch) {
      throw new ApiError(403, `Branch access denied: You are restricted to '${user.branch}' branch.`);
    }
    query.branch = user.branch;
    return;
  }

  if (Array.isArray(requestedBranch) && requestedBranch.length > 0 && !requestedBranch.includes('all')) {
    query.branch = { $in: requestedBranch.map(String) };
  } else if (typeof requestedBranch === 'string' && requestedBranch && requestedBranch !== 'all') {
    query.branch = requestedBranch;
  }
}

function applyDateRange(query, dateFrom, dateTo) {
  if (!dateFrom && !dateTo) return;
  const range = {};
  if (dateFrom) {
    const d = new Date(dateFrom);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }
  if (dateTo) {
    const d = new Date(dateTo);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      range.$lte = d;
    }
  }
  if (Object.keys(range).length > 0) {
    query.createdAt = range;
  }
}

function getAuthorizedModuleFields(moduleKey, userRole) {
  const cfg = EXPORT_MODULES[moduleKey];
  if (!cfg) return [];
  return cfg.fields.filter(
    (f) => !Array.isArray(f.allowedRoles) || f.allowedRoles.includes(userRole)
  );
}

module.exports = {
  EXPORT_MODULES,
  getAuthorizedModuleFields,
};
