# Live Demo & Individual Defense Script (5 Minutes)

**Project:** Campus IT Support ServiceHub (`CSE5531 / CSE362c`, Fall 2026)  
**Target:** Individual oral discussion with Dr. Ahmed Ayoub  
**Submitted Release Tag:** `v1.0.0`

---

## 1. Quick Startup (30 seconds)
Open a terminal in the project folder:
```bash
npm test
npm run demo
npm start
```
- Point out: `26/26` automated tests pass (rules, SQLite durability/constraints/rollback/locking, security, and HTTP integration) and the server starts locally at `http://127.0.0.1:3000` backed by `data/servicehub.sqlite`.

## 2. Live Walkthrough of J1, J2, J3 (2.5 minutes)
1. **Sign-in & J1 (Student Scoping):**
   - Click `Student 1 (Yousef)` -> `Sign In`.
   - Show that only Yousef's 3 tickets appear (Omar's tickets `#4` and `#5` are excluded on the server).
   - Select Status `Open` -> explain `GET /api/tickets?status=open` returns `200` with SQL-filtered rows and SQL `GROUP BY` derived summary counts.
2. **J2 (Validation, Creation & Persistence):**
   - Click `+ New Support Ticket` -> submit empty first to show server `400` field-specific errors (zero rows written).
   - Fill valid fields and submit -> `201 Created`, new ticket ID appears as `Open`.
   - Explain persistence: stopping (`Ctrl+C`) and restarting `npm start` retains the new ticket because SQLite writes to disk and `PRAGMA user_version = 1` prevents re-seeding from wiping data.
3. **J3 (IT Staff Review, Resolution Note Rule & Audit Log):**
   - Sign out -> sign in as `IT Staff 1 (Eng. Karim)` -> show all campus tickets appear.
   - Open the newly created ticket -> try setting `Resolved` with a blank note -> server returns `400` (`A non-empty resolution note is required...`).
   - Change status `Open -> In Progress` -> then `In Progress -> Resolved` with a real note -> show the `Activity Audit Log` recording every transition.
   - Optionally demonstrate `Delete Ticket` (`DELETE /api/tickets/:id` -> `204`) on a duplicate ticket and explain that `ticket_audit_log` retains the `DELETED` row via `ON DELETE SET NULL` + `ticket_ref`.

## 3. High-Probability Professor Questions & Exact Answers (2 minutes)

**Q1: Why is `PRAGMA foreign_keys = ON` inside `repository.js` instead of only `schema.sql`?**  
SQLite disables foreign-key enforcement by default on every new connection. Putting `PRAGMA foreign_keys = ON` in `createRepository()` guarantees enforcement every time the app or a test opens the database.

**Q2: Why do you use `PRAGMA user_version` when seeding?**  
If we seeded whenever `tickets` was empty, deleting all tickets would unexpectedly re-insert demo rows after a restart. Checking `PRAGMA user_version === 0` inside the initial transaction seeds the schema exactly once.

**Q3: Why `BEGIN IMMEDIATE` instead of plain `BEGIN`?**  
Plain `BEGIN` defers acquiring a write lock until the first `INSERT`/`UPDATE`, allowing two concurrent writers to both read stale state before either writes. `BEGIN IMMEDIATE` acquires the write lock up front before reading rules, serializing writers and rolling back cleanly on any failure.

**Q4: Why enforce the resolution-note rule in BOTH `rules.js` AND a SQLite `CHECK` constraint?**  
`rules.js` gives clean, field-specific `400` API errors without touching the database. The SQLite `CHECK (status <> 'Resolved' OR ...)` guarantees the invariant still holds even if another script writes to SQLite directly.

**Q5: How do you separate authentication, authorization, and CSRF?**  
- **Authentication (`401`):** Verifies username + salted `scrypt` password (`timingSafeEqual`) and binds an `HttpOnly; SameSite=Strict` opaque session cookie (stored as SHA-256 digest server-side).
- **Authorization (`403`):** Pure policy checks (`canReadTicket`, `canUpdateTicket`, `canDeleteTicket`) verify role and ticket ownership using the server session actor, never trusting client-sent `reporter_id`.
- **CSRF (`403`):** All write routes (`POST`, `PATCH`, `DELETE`) verify both a matching `Origin` header and a session-bound `X-CSRF-Token`.

**Q6: Why don't 26 passing tests prove production readiness?**  
Our tests verify local rules, SQLite persistence, and API security controls, but we have not tested HTTPS/TLS termination, persistent multi-node session stores, load limits, or automated backup restoration.
