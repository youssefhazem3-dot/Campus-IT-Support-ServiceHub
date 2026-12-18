import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRepository } from '../src/db/repository.js';
import { createApp } from '../src/app.js';

function startTestServer(dbFile = ':memory:') {
  const repo = createRepository(dbFile);
  const app = createApp({ repo, cookieSecure: false });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        repo,
        server,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            server.close(() => {
              repo.close();
              done();
            });
          })
      });
    });
  });
}

async function loginAs(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('HttpOnly') && setCookie.includes('SameSite=Strict'));
  const cookie = setCookie.split(';')[0];
  const body = await res.json();
  return { cookie, csrfToken: body.csrfToken, user: body.user };
}

test('Unauthenticated requests are rejected with 401 AUTH_REQUIRED', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const res = await fetch(`${ctx.baseUrl}/api/tickets`);
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.code, 'AUTH_REQUIRED');
});

test('J1: Student browses/filters own tickets via GET /api/tickets?status=open and cannot read another student ticket', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const s1 = await loginAs(ctx.baseUrl, 'student1', 'Student1@MSA2026');
  const res = await fetch(`${ctx.baseUrl}/api/tickets?status=open`, {
    headers: { Cookie: s1.cookie }
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.tickets.length >= 1);
  assert.ok(data.tickets.every((tk) => tk.reporter_id === 'STU-235359' && tk.status === 'Open'));

  // Attempt to read student2's ticket (#4) directly
  const forbidden = await fetch(`${ctx.baseUrl}/api/tickets/4`, {
    headers: { Cookie: s1.cookie }
  });
  assert.equal(forbidden.status, 403);
});

test('J2: Valid create persists across server restart; invalid create returns 400 and writes nothing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'servicehub-restart-'));
  const dbFile = join(dir, 'restart.sqlite');
  let ctx2 = null;
  t.after(async () => {
    if (ctx2) await ctx2.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const ctx1 = await startTestServer(dbFile);
  const s1 = await loginAs(ctx1.baseUrl, 'student1', 'Student1@MSA2026');

  // Negative test: invalid input
  const beforeCount = ctx1.repo.getSummary().total;
  const badRes = await fetch(`${ctx1.baseUrl}/api/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s1.cookie,
      'X-CSRF-Token': s1.csrfToken
    },
    body: JSON.stringify({ title: 'No', category: 'bad_cat', location: '', description: 'short' })
  });
  assert.equal(badRes.status, 400);
  const badBody = await badRes.json();
  assert.ok(badBody.fieldErrors.title && badBody.fieldErrors.category);
  assert.equal(ctx1.repo.getSummary().total, beforeCount);

  // Positive test: valid create (even attempting to spoof reporter_id must be ignored)
  const goodRes = await fetch(`${ctx1.baseUrl}/api/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s1.cookie,
      'X-CSRF-Token': s1.csrfToken
    },
    body: JSON.stringify({
      reporter_id: 'STU-235995',
      title: 'Projector lamp warning in Lecture Hall D1',
      category: 'projector',
      location: 'Building D - Hall D1',
      description: 'The projector displays a red lamp replacement warning and dims after 5 minutes.'
    })
  });
  assert.equal(goodRes.status, 201);
  const created = (await goodRes.json()).ticket;
  assert.equal(goodRes.headers.get('location'), `/api/tickets/${created.id}`);
  assert.equal(created.reporter_id, 'STU-235359');
  assert.equal(created.status, 'Open');

  // Simulate full server restart
  await ctx1.close();
  ctx2 = await startTestServer(dbFile);

  const s1AfterRestart = await loginAs(ctx2.baseUrl, 'student1', 'Student1@MSA2026');
  const getAfter = await fetch(`${ctx2.baseUrl}/api/tickets/${created.id}`, {
    headers: { Cookie: s1AfterRestart.cookie }
  });
  assert.equal(getAfter.status, 200);
  const persisted = (await getAfter.json()).ticket;
  assert.equal(persisted.title, 'Projector lamp warning in Lecture Hall D1');
});

test('J3: Staff updates Open -> In Progress -> Resolved; student gets 403; empty resolution note gets 400; closed ticket transition gets 409', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const s1 = await loginAs(ctx.baseUrl, 'student1', 'Student1@MSA2026');
  const staff = await loginAs(ctx.baseUrl, 'staff1', 'Staff1@MSA2026');

  // Student attempting staff update -> 403 Forbidden
  const studentPatch = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s1.cookie,
      'X-CSRF-Token': s1.csrfToken
    },
    body: JSON.stringify({ status: 'Resolved', resolutionNote: 'Unauthorized attempt' })
  });
  assert.equal(studentPatch.status, 403);
  assert.equal(ctx.repo.getTicketById(1).status, 'Open');

  // Staff resolving without note -> 400 Validation Error, unchanged in SQLite
  const missingNote = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: staff.cookie,
      'X-CSRF-Token': staff.csrfToken
    },
    body: JSON.stringify({ status: 'Resolved', resolutionNote: '   ' })
  });
  assert.equal(missingNote.status, 400);
  assert.equal(ctx.repo.getTicketById(1).status, 'Open');

  // Staff: Open -> In Progress
  const step1 = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: staff.cookie,
      'X-CSRF-Token': staff.csrfToken
    },
    body: JSON.stringify({ status: 'In Progress', resolutionNote: 'Checking SSD boot order.' })
  });
  assert.equal(step1.status, 200);
  assert.equal((await step1.json()).ticket.status, 'In Progress');

  // Staff: In Progress -> Resolved with note
  const step2 = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: staff.cookie,
      'X-CSRF-Token': staff.csrfToken
    },
    body: JSON.stringify({
      status: 'Resolved',
      resolutionNote: 'Reseated NVMe drive and verified Windows boot.'
    })
  });
  assert.equal(step2.status, 200);
  const resolved = (await step2.json()).ticket;
  assert.equal(resolved.status, 'Resolved');
  assert.equal(resolved.resolution_note, 'Reseated NVMe drive and verified Windows boot.');

  // Student sees updated status
  const studentView = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    headers: { Cookie: s1.cookie }
  });
  assert.equal((await studentView.json()).ticket.status, 'Resolved');

  // Re-transitioning a Resolved ticket -> 409 Conflict
  const conflict = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: staff.cookie,
      'X-CSRF-Token': staff.csrfToken
    },
    body: JSON.stringify({ status: 'In Progress', resolutionNote: 'Try reopening' })
  });
  assert.equal(conflict.status, 409);
});

test('Staff deletes duplicate/invalid ticket (204); student delete blocked (403); CSRF & Origin enforced', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const s1 = await loginAs(ctx.baseUrl, 'student1', 'Student1@MSA2026');
  const staff = await loginAs(ctx.baseUrl, 'staff1', 'Staff1@MSA2026');

  // Missing CSRF token rejected
  const noCsrf = await fetch(`${ctx.baseUrl}/api/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: s1.cookie },
    body: JSON.stringify({
      title: 'Missing CSRF test',
      category: 'other',
      location: 'Room 1',
      description: 'Should be rejected without X-CSRF-Token header.'
    })
  });
  assert.equal(noCsrf.status, 403);

  // Foreign Origin rejected
  const foreignOrigin = await fetch(`${ctx.baseUrl}/api/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s1.cookie,
      'X-CSRF-Token': s1.csrfToken,
      Origin: 'https://malicious.example'
    },
    body: JSON.stringify({
      title: 'Cross origin test',
      category: 'other',
      location: 'Room 1',
      description: 'Should be rejected with foreign Origin header.'
    })
  });
  assert.equal(foreignOrigin.status, 403);

  // Student delete blocked
  const studentDel = await fetch(`${ctx.baseUrl}/api/tickets/1`, {
    method: 'DELETE',
    headers: { Cookie: s1.cookie, 'X-CSRF-Token': s1.csrfToken }
  });
  assert.equal(studentDel.status, 403);

  // Staff delete succeeds (204) and subsequent GET is 404
  const staffDel = await fetch(`${ctx.baseUrl}/api/tickets/4`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Cookie: staff.cookie,
      'X-CSRF-Token': staff.csrfToken
    },
    body: JSON.stringify({ reason: 'Duplicate report' })
  });
  assert.equal(staffDel.status, 204);

  const afterDel = await fetch(`${ctx.baseUrl}/api/tickets/4`, {
    headers: { Cookie: staff.cookie }
  });
  assert.equal(afterDel.status, 404);

  // Logout revokes session
  const logoutRes = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: staff.cookie, 'X-CSRF-Token': staff.csrfToken }
  });
  assert.equal(logoutRes.status, 200);
  const afterLogout = await fetch(`${ctx.baseUrl}/api/tickets`, {
    headers: { Cookie: staff.cookie }
  });
  assert.equal(afterLogout.status, 401);
});

test('Malformed JSON returns 400 INVALID_JSON and oversized body returns 413 PAYLOAD_TOO_LARGE', async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const s1 = await loginAs(ctx.baseUrl, 'student1', 'Student1@MSA2026');

  const badJson = await fetch(`${ctx.baseUrl}/api/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s1.cookie,
      'X-CSRF-Token': s1.csrfToken
    },
    body: '{"broken": '
  });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).code, 'INVALID_JSON');

  const huge = await fetch(`${ctx.baseUrl}/api/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: s1.cookie,
      'X-CSRF-Token': s1.csrfToken
    },
    body: JSON.stringify({ title: 'A'.repeat(20000) })
  });
  assert.equal(huge.status, 413);
});
