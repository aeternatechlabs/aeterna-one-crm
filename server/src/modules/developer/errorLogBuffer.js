const MAX_LOGS = 100;
const errorBuffer = [];

const SENSITIVE_KEY_PATTERN = /(password|token|secret|apikey|api_key|authorization|cookie|mongo_uri|otp|key)/i;

function redactValue(val) {
  if (typeof val === 'string') {
    return val
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, 'mongodb://[REDACTED]')
      .replace(/re_[A-Za-z0-9_]+/g, 're_[REDACTED]');
  }
  if (Array.isArray(val)) {
    return val.map(redactValue);
  }
  if (val && typeof val === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(val)) {
      clean[k] = SENSITIVE_KEY_PATTERN.test(k) ? '[REDACTED]' : redactValue(v);
    }
    return clean;
  }
  return val;
}

function recordErrorLog(entry) {
  const sanitized = {
    id: entry.requestId || `err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    statusCode: entry.statusCode || 500,
    code: entry.code || 'INTERNAL_ERROR',
    method: entry.method || 'GET',
    path: redactValue(entry.path || ''),
    message: redactValue(entry.message || 'Unknown error'),
    userRole: entry.userRole || 'anonymous',
  };
  errorBuffer.unshift(sanitized);
  if (errorBuffer.length > MAX_LOGS) {
    errorBuffer.length = MAX_LOGS;
  }
  return sanitized;
}

function getErrorLogs() {
  return [...errorBuffer];
}

function clearErrorLogsForTesting() {
  errorBuffer.length = 0;
}

module.exports = {
  redactValue,
  recordErrorLog,
  getErrorLogs,
  clearErrorLogsForTesting,
};
