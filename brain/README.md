# Aeterna One CRM — Technical Knowledge Base (`brain/`)

Long-term technical documentation written from actual source code so a future
developer or agent can understand this project without rescanning the repo.

> Status legend: **LIVE** = verified against code + tests (last broad foundation
> verification 16 Nov 2026 — Day 5 Foundation Verification & Handover; historical
> Phase A test snapshot: 150 backend tests and 41 client accessibility tests).
> Current module state must be checked against the dated addenda below because
> several features have advanced since the original Phase A baseline.

## Index

| Doc | What it answers |
| :-- | :-- |
| `backend.md` | Express architecture, middleware chain, config, devil package integration, test infrastructure |
| `frontend.md` | React app structure, routing, auth context, API layer, permissions, styling system |
| `workflows.md` | End-to-end flows: login, staff registration, pipeline stage moves, branch scoping |
| `api-reference.md` | HTTP endpoints: method, auth, roles, params, response shape |
| `security.md` | Threat model, verified controls (with test evidence), remediated findings P1–P3, open informational/latent notes |
| `file-map.md` | File-by-file inventory of `server/` and `client/` with one-line purpose |
| `testing.md` | How to run tests, suite structure, conventions (todo findings, test DBs) |
| `agent-tracker-current-state.md` | Source-verified current employee identity, sessions, existing business-event/audit records, presence gaps, and discussion constraints for the Agent Tracker |

## Project at a glance

- **Stack:** MERN — React 19 + Vite 8 (`client/`), Express 4 + Mongoose 7 (`server/`), MongoDB.
- **Mandatory packages:** `devil-backend-nodejs` v4.1.0 (server responses/tokens/pagination),
  `devil-frontend` v1.0.4 (client utilities).
- **Auth:** JWT (HS256) in httpOnly `accessToken` cookie with
  `Authorization: Bearer` fallback; access+refresh pair issued at login.
- **Authorization:** 6 current roles (`super_admin`, `developer`, `branch_manager`,
  `counsellor`, `marketing`, `application_officer`) × route-level
  `requireRole` + record-level branch guards (`requireBranchAccess` and
  in-controller checks). Some older Phase A documents still describe 5 roles.
- **Branches:** `bengaluru`, `mysuru`, `belagavi`; `all` is the global
  scope reserved for `super_admin` by staff provisioning validation.
- **Responses:** devil `ApiResponse` spread — payload fields sit at the TOP
  level (`response.data`, `response.students`), not under `response.data.data`.
  Always read with the dual pattern: `data?.data?.field || data?.field`.

## Golden rules for future contributors

1. `server/.env` must contain `PORT`, `MONGO_URI`, `JWT_SECRET`;
   `server.js` exits(1) if any is missing. `app.js` itself loads NO dotenv —
   anything requiring `app` directly (tests) must set `JWT_SECRET` itself.
2. `protect` fails closed: missing `JWT_SECRET` → 500, not a default key.
3. Passwords: schema `select: false`, never serialized; login/register responses
   carry `user` without password.
4. Route registration order in `pipeline.routes.js` / `user.routes.js` matters:
   `protect` → `requireBranchAccess()` → `requireRole(...)` → controller
   (except users: protect → role → branch → controller).
5. Do not trust devil `paginate()` with `select` — it ignores it (see
   `security.md` F-07).
6. Tests must use dedicated `aeterna_one_crm_test*` databases and drop them.
7. **WebP image asset rule (Rule 21):** All raster images added to `client/src/assets/` or `client/public/` must be converted to `.webp` before committing or importing (preserving RGBA alpha transparency). Root favicons excepted.

## Current-state addenda

- **2 Dec 2026 — Agent Tracker discovery:** See `agent-tracker-current-state.md`.
  Existing CRM business-event records are fragmented by domain; a unified employee
  activity timeline and live presence/availability engine were not found in the
  inspected application source. The discovery is discussion-only and does not
  approve implementation.
