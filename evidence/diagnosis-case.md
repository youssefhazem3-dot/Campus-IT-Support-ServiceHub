# Diagnosis Case & Defect Verification Record

## 1. Insufficient-Evidence Diagnosis Case (Required by M4 / Project Rules)

### Symptom Reported
During testing, an IT staff member reported: *"I clicked Save Status Update on Ticket #1 to mark it Resolved, and the ticket did not become Resolved."*

### Initial Evidence Provided
Only a single browser screenshot of the dashboard showing Ticket #1 still displaying status `Open`, with no DevTools Network entry, no HTTP status code, no JSON response body, and no SQLite row dump.

### Why Initial Evidence Is Insufficient
Multiple distinct root causes produce the exact same visual symptom (status remaining `Open`):
1. **Validation Failure (`400 VALIDATION_ERROR`):** The staff member submitted an empty or whitespace-only resolution note, so `validateStatusUpdateInput()` rejected the update.
2. **Authorization Failure (`403 FORBIDDEN`):** The browser session belonged to a student account rather than an IT staff account.
3. **CSRF or Origin Failure (`403 CSRF_DENIED`):** The client omitted `X-CSRF-Token` or sent a mismatched token after session rotation.
4. **Session Expiry (`401 AUTH_REQUIRED`):** The 15-minute server-side session expired prior to clicking Save.
5. **Database Write Contention (`503 DATABASE_BUSY`):** Another writer held the SQLite `BEGIN IMMEDIATE` write lock past `busy_timeout`.
6. **Stale UI Render Defect:** The server actually committed `Resolved` to SQLite (`200 OK`), but the frontend failed to re-fetch or re-render the ticket list.

### Additional Evidence Required Before Diagnosing
To isolate the true root cause, we must collect:
1. **Browser Network trace:** The exact `PATCH /api/tickets/1` request headers (`Cookie`, `X-CSRF-Token`, `Origin`), JSON request body, HTTP response status code, and JSON response body (`code`, `fieldErrors`).
2. **Server console log:** Any unhandled exception or `DATABASE_BUSY` event timestamped at the request.
3. **Direct SQLite inspection:** Running `SELECT id, status, resolution_note, updated_at FROM tickets WHERE id = 1;` and inspecting `ticket_audit_log` for `ticket_ref = 1` to determine whether the database state changed.

### Resolution Outcome
Only after matching the HTTP response (`400`, `401`, `403`, `503`, or `200`) against the actual SQLite row can a targeted fix be selected without guessing.

---

## 2. Reproducible Defect Diagnosed and Fixed (Live Browser Verification Before/After)

### Defect Observed
During live desktop (`1280x800`) and mobile (`375x812`) browser testing, the `<nav id="session-controls" hidden>` bar remained visible on the sign-in screen (see `screenshots/before_css_hidden_bug.png`), and `<section id="login-view" hidden>` remained visible above the ticket dashboard after signing in.

### Root Cause
In `public/styles.css`, the author-level rules `.header-nav { display: flex; }` and `.login-section { display: flex; }` overrode the browser user-agent stylesheet's default `[hidden] { display: none; }` rule because author origin rules take precedence over user-agent rules in the CSS cascade.

### Fix Implemented
Added an explicit author-origin rule at the top of `public/styles.css`:
```css
[hidden] {
  display: none !important;
}
```
### After-Fix Verification
Reloaded `http://127.0.0.1:3000` at both `1280x800` and `375x812`:
- On the login screen, `#session-controls` has `isVisible() === false` (`screenshots/01_login_desktop.png`).
- After signing in, `#login-view` has `isVisible() === false` and `#dashboard-view` renders immediately beneath the header (`screenshots/02_student_dashboard_desktop.png`, `screenshots/03_student_dashboard_mobile.png`).

---

## 3. Additional Concurrency Defect Prevented (Stale Search Guard)

### Defect Addressed
When a user typed quickly into `#filter-search`, overlapping `GET /api/tickets?q=...` requests could finish out of order so an earlier slower query overwrote a newer result.

### Prevention Implemented
Added a monotonic request sequence counter (`nextListRequestSeq()` in `public/js/state.js`) checked in `loadTickets()` (`public/js/main.js`), combined with a `180ms` input debounce and `appState.busy` guards around form submissions.
