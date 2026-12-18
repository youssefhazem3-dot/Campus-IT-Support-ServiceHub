# Campus IT Support ServiceHub

**Course:** CSE362c / CSE5531 — Web Design Concepts (Fall 2026, MSA University)  
**Instructor:** Dr. Ahmed Ayoub  
**Live Demo (Vercel + Supabase):** https://campus-it-support-servicehub.vercel.app  
**Team Members:**
- Yousef Hazem Hanafi Ibrahem (`235359`, `youssef.hazem3@msa.edu.eg`) — Backend API, SQLite schema/transactions, security controls
- Omar Mohamed Abdelkarim Hassan (`235995`, `omar.mohamed195@msa.edu.eg`) — Semantic HTML5/CSS3 frontend, accessibility, testing & verification evidence

## Overview

Campus IT Support ServiceHub is a local, ticket-based web application for reporting and tracking university IT and classroom equipment issues (lab computers, campus Wi-Fi, classroom projectors, lab software, and wired Ethernet ports).

It follows the layered engineering architecture covered across CSE362c / CSE5531 Lectures 01–11:
- **Frontend (`public/`):** Semantic HTML5, responsive CSS3, and modular vanilla JavaScript with explicit application state, XSS-safe DOM text rendering (`textContent`), stale-search guards, and double-submit protection.
- **Backend (`src/`):** Node.js + Express REST API organized into pure domain rules (`rules.js`), transactional service orchestration (`ticketService.js`), transport controllers (`ticketController.js`), and defensive security controls (`security.js`).
- **Database (`src/db/`):** On-disk SQLite using Node.js 24's built-in `node:sqlite` (`DatabaseSync`), `STRICT` tables, `PRAGMA foreign_keys = ON`, `CHECK` constraints, `PRAGMA user_version` one-time seeding, parameterized `?` queries, and `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` transactions.

## Prerequisites

- **Node.js `>= 22.13`** (verified on **Node.js `v24.19.0`**)
- **npm** (included with Node.js)

## Setup and Run Instructions

1. Install dependencies:
   ```bash
   npm install
   ```
   *(On Windows PowerShell if script execution policy blocks `npm.ps1`, run `npm.cmd install`.)*

2. Optional — reset and reseed the local SQLite database (`data/servicehub.sqlite`):
   ```bash
   npm run db:reset
   ```

3. Start the local server:
   ```bash
   npm start
   ```
   Open **http://127.0.0.1:3000** in your browser.

4. Run the full automated test suite (domain rules, SQLite persistence/constraints/rollback/locking, security controls, and HTTP API integration):
   ```bash
   npm test
   ```

5. Run the standalone database & business-rules verification demo:
   ```bash
   npm run demo
   ```

## Prepared Local Demo Accounts

All accounts are seeded once (`PRAGMA user_version = 1`) with unique 16-byte random salts and 32-byte `scrypt` verifiers. Plaintext passwords are never stored in SQLite. *(Local coursework fixtures only; not for production use.)*

| Role | Username | Password | User ID |
|---|---|---|---|
| Student | `student1` | `Student1@MSA2026` | `STU-235359` |
| Student | `student2` | `Student2@MSA2026` | `STU-235995` |
| IT Staff | `staff1` | `Staff1@MSA2026` | `STAFF-01` |
| IT Staff | `staff2` | `Staff2@MSA2026` | `STAFF-02` |

## The Three Core User Journeys

1. **J1 — Browse or Discover:** Sign in as `student1`. Filter by status (`Open`, `In Progress`, `Resolved`), category, or keyword (`GET /api/tickets?status=open`). Student listings are strictly scoped on the server to `STU-235359`; `student2`'s tickets are never returned and direct access (`GET /api/tickets/4`) returns `403 Forbidden`.
2. **J2 — Create or Submit:** Click **+ New Support Ticket** and submit title, category, campus room/location, and description (`POST /api/tickets`). Invalid fields return `400` with field-specific errors and write zero rows. Valid input returns `201 Created`, assigns the authenticated student as reporter, sets status to `Open`, and persists in SQLite across server restarts.
3. **J3 — Review or Update:** Sign in as `staff1`. Inspect a ticket and transition it from `Open` to `In Progress` and then `Resolved` (`PATCH /api/tickets/:id`). Marking a ticket `Resolved` without a non-empty resolution note is rejected with `400` (and enforced at the SQLite `CHECK` constraint layer as well). Students attempting `PATCH` or `DELETE` receive `403 Forbidden`. Staff can also delete duplicate/invalid tickets (`DELETE /api/tickets/:id` -> `204`), retaining a `DELETED` audit record.

## Repository Layout

- `src/db/` — `schema.sql`, `seed.sql`, `repository.js`, `reset-db.js`
- `src/domain/rules.js` — Pure validation & status transition rules
- `src/security/security.js` — `scrypt` password hashing, server sessions, CSRF/Origin checks, RBAC policies, login rate limiter
- `src/services/ticketService.js` — Transactional business workflows
- `src/controllers/ticketController.js` — Domain-to-HTTP status mapping
- `src/app.js`, `src/server.js`, `src/demo.js` — Express REST API, entry point, and verification demo
- `public/` — Semantic HTML5, responsive CSS3, modular vanilla JS (`api.js`, `state.js`, `render.js`, `main.js`)
- `tests/` — Automated `node --test` suites (`rules`, `database`, `security`, `api.integration`)
- `evidence/` — Captured test runs, demo logs, DB inspection, screenshots, and diagnosis case
- `report/` — Full LaTeX project report (`main.tex`), figures, and live defense demo script
