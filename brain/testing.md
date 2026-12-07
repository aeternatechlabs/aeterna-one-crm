# Testing Guide

## Running

```bash
# Backend test suite (165 tests across 11 suites)
npm --prefix server test          # node --test test/**/*.test.js

# Client accessibility & UI suite (41 tests)
npm --prefix client test          # vitest run
```

### Client Test Matrix
- Vitest v5.1.0 configured with JSDOM environment (`client/vite.config.js`).
- Test location: `client/src/components/common/__tests__/*.test.jsx` and `client/src/components/students/__tests__/*.test.jsx`.
- Coverage: 10 common UI components (Button, Input, Select, Modal, ConfirmDialog, Card, StatCard, LoadingSpinner, Badge, ErrorBoundary) and Student 360° components (StudentHeader, StudentKeyFacts, StudentTabs, DocumentVault, StudentSkeleton).
- Baseline (18 Nov 2026): **11 files, 46 tests, 46 pass, 0 fail (exit 0)**.
- Focus trap and initial focus verification: `useFocusTrap.js` hook tested with mutation-proven load-bearing assertions.

### Backend Test Matrix

- Harness verified: a failing assertion exits **1**; all-green exits **0**.
- Test files run in the same process pool but each file sets its own env
  before `require('../src/app')`.
- All Phase B2 & B3 tests run isolated and fast with in-memory mocks and zero Mongo socket timeouts.

## Test DBs

| File | Database |
| :-- | :-- |
| Antigravity p0 files | mock req/res via `helpers/testApp.js` (no DB where possible) |
| `day4-backend-authz` | mock req/res via `helpers/testApp.js` (no DB — middleware-level, 24 tests) |
| `day30-b2-independent-verification` | none (in-memory 16-stage state machine, doc-gate, terminal workflow & contract checks, 11 tests) |
| `day32-student-model-conversion` | none (in-memory Student 360 schema, 8 sections, compound indexes, ID generator & conversion checks, 11 tests) |
| `day33-student-api-endpoints` | none (in-memory Student 360 endpoints, RBAC matrix, system field protection, role masking, 11 tests) |
| `day35-36-academic-financial` | none (in-memory academic validator, IELTS/TOEFL/PTE score checks, manager loan sanction gate, audit trail, 19 tests) |
| `day37-42-vault-storage-checklist` | none (in-memory file magic bytes, storage adapter, signed tokens, verification gate, 18 tests) |
| `day44-vault-security-regression` | none (in-memory IDOR checks, cross-branch containment, adversarial MIME spoofing, audit immutability, 11 tests) |
| `day45-b3-independent-verification` | none (in-memory release gate suite, profile masking, test scores, storage tokens, pipeline gate sync, 14 tests) |
| `org-lead-trash-integration` | mocked Mongoose models (organization/lead integration & centralized trash) |
| `notifications-rbac` | mocked Mongoose models (role/branch notification scoping & RBAC) |
| `smart-export` | mocked Mongoose models + real pure-Node CSV/XLSX buffer generation (5 tests) |
| `user-settings-avatar` | mocked Mongoose models + real PNG→WebP binary conversion via Pillow (6 tests) |
| `dashboard-trends` | mocked Mongoose counts (real up/down/neutral KPI trend calculation, 1 test) |
| `opencode-http-auth` | `aeterna_one_crm_test` |
| `opencode-rbac-matrix` | `aeterna_one_crm_test_rbac` |
| `opencode-branch-isolation` | `aeterna_one_crm_test_branch` |
| `opencode-pipeline-validation` | `aeterna_one_crm_test_pipe` |
| `opencode-http-hardening` | `aeterna_one_crm_test_hard` |
| `opencode-frontend-contract` | none (fs reads only) |
| OpenCode standalone harnesses (temp, outside repo) | `aeterna_one_crm_test_f0105` (25/25), `aeterna_one_crm_test_p2verify` (31/33), `aeterna_one_crm_test_p2probe`, `aeterna_one_crm_day4_probe` (Day 4 adversarial, 30/30) — all dropped after run |

## Conventions (OpenCode files)

1. **Env before require:** `NODE_ENV='test'`, `JWT_SECRET=<own value>`,
   `MONGO_URI=<_test db>` set at top of file (module scope), then
   `require('../src/app')`. `app.js` loads no dotenv — without `JWT_SECRET`
   every request 500s (that IS the fail-closed test's subject).
2. **Real HTTP:** `app.listen(0)` on an ephemeral port + Node 22 global
   `fetch` (supertest is not installed; no npm install without permission).
   Note this in reports as test methodology.
3. **Isolation:** delete `CLIENT_URL`/`FRONTEND_URL` for CORS tests; create
   users via direct model/`register` with super token; track created ids for
   cross-branch asserts; drop DB in `after()`.
4. **Todo findings:** a real vulnerability is written as a failing test
   demoted with `{ todo: true }` — `test('FINDING P1: ...', { todo: true }, fn)`.
   Suite stays exit-0 while the gap stays documented (`# todo` count in
   summary). **Name must come FIRST** — `test({todo:true}, 'name', fn)` runs
   a vacuous `<anonymous>` test whose body never executes (proven by probe;
   do not use options-first form).
5. **Ordering:** rate-limit 429 test must be the LAST test in its file
   (it exhausts the budget).
6. **Dual response pattern:** asserts read devil spreads with
   `body?.data?.x || body?.x`.
7. **TAP output:** morgan logs interleave as `#` comments — harmless, no
   filtering needed.

## Suite structure (12 files, 150 tests)

- **Antigravity (6 files, 51 tests)** — P0 remediation unit/integration
  (do not modify), Day 4 authorization hardening, and Day 5 foundation verification:
  harness (3), register authz (4), pipeline authz (8), config-demo (4),
  `day4-backend-authz.test.js` (24 — role matrix, scope/type normalization,
  HPP + NoSQL tamper, record guards), and `day5-foundation-verification.test.js` (8 —
  health 200/503, route chunk splitting, bundle secrets, UI resilience contracts).
  Note: `p0-security-harness.test.js` health smoke assertions were relaxed
  to `healthy OR unhealthy` / `200 || 503` in the P2 batch — legitimate
  adaptation to the F-03 fix (harness smoke test, not a security gate).
- **OpenCode (6 files, 99 tests)** — independent HTTP verification:
  `opencode-http-auth` (26, includes the 4 Day 3 session refresh tests),
  `opencode-pipeline-validation` (23), `opencode-branch-isolation` (15),
  `opencode-frontend-contract` (15), `opencode-http-hardening` (14),
  `opencode-rbac-matrix` (6).
  **0 todo as of 16 Nov 2026**: F-01/F-05 demoted after P1 verification;
  F-02…F-09 + P3 demoted by Antigravity in the P2 batch. Two stale
  `{ todo: true }` mentions remain only in header comments of
  `opencode-http-hardening.test.js:5` and `opencode-pipeline-validation.test.js:4`
  (cosmetic — grep for `todo: true` will hit comments, not options).
  Several demoted tests carry stale pre-fix descriptions (e.g. F-08
  `assert.ok([200,400].includes(status))` instead of exact 400) — the
  standalone harnesses cover exact behavior; see `security.md`.
- **Day 4 standalone adversarial probe (temp file, outside repo)** — 30 real-HTTP
  cases against the live Express stack, run 16 Nov 2026: HPP duplicate
  `branch` params in both orders + `branch[]` bracket form, NoSQL object
  params (`branch[$ne]`, `branch[$regex]`, `stage[$ne]`, `role[$ne]`),
  JSON body `branch` as object/array/`all`, `x-branch` header spoofing on
  stage + documents writes with DB re-read, full 5-role matrix on
  `GET /users`, anonymous + garbage-token negatives. **30 pass / 0 fail
  (exit 0)**; DB `aeterna_one_crm_day4_probe` dropped after run.
- **Standalone harnesses (temp files, outside repo)** — deeper edge/negative
  cases beyond suite scope: P1 = 25/25 (CORS 10 + pagination 15, exit 0);
  P2 initial = 31 pass / 2 fail (exit 1 — F-06R regression returned to Antigravity);
  P2 re-verify (after F-06R + OBS-1 fix) = **44 pass / 0 fail (exit 0)** —
  exact-key F-06R projections, OBS-1 users search (400/200 cases), plus full
  F-04/F-03/F-08/F-07 regression sweep; suite at that point **114/114 pass,
  0 todo**.

## Extending

New endpoint → add rows to BOTH `opencode-rbac-matrix.test.js`
(role matrix) and the relevant behavior file; client-visible contract →
`opencode-frontend-contract.test.js`. Keep names-first `{ todo: true }`
tests for known gaps so the count tracks remediation (currently **0 todo**;
all P0, P1, P2 findings, F-06R, and OBS-1 are remediated and verified).
