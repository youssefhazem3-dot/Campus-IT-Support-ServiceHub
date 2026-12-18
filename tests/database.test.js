import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRepository } from '../src/db/repository.js';

function tempDbPath(t) {
  const dir = mkdtempSync(join(tmpdir(), 'servicehub-db-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'test.sqlite');
}

test('SQLite persists new tickets across close and reopen without duplicating seed rows', (t) => {
  const file = tempDbPath(t);
  let repo = createRepository(file);
  const initialTotal = repo.getSummary().total;
  assert.equal(initialTotal, 5);

  const created = repo.createTicket({
    reporterId: 'STU-235359',
    title: 'Lab B201 keyboard unresponsive',
    description: 'USB keyboard on desk 4 does not register keys even after replugging.',
    categoryCode: 'lab_computer',
    location: 'Building B - Lab B201'
  });
  repo.close();

  // Reopen the same file on disk
  repo = createRepository(file);
  const loaded = repo.getTicketById(created.id);
  assert.equal(loaded.title, 'Lab B201 keyboard unresponsive');
  assert.equal(loaded.status, 'Open');
  assert.equal(repo.getSummary().total, initialTotal + 1);
  assert.equal(repo.db.prepare('PRAGMA user_version').get().user_version, 1);
  repo.close();
});

test('FOREIGN KEY constraints reject unknown reporter_id and category_code', () => {
  const repo = createRepository(':memory:');
  assert.throws(() => {
    repo.db
      .prepare(
        `INSERT INTO tickets (reporter_id, title, description, category_code, location)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run('NO-USER', 'Valid title', 'Valid description text here', 'lab_computer', 'Room 1');
  }, /FOREIGN KEY constraint failed/);

  assert.throws(() => {
    repo.db
      .prepare(
        `INSERT INTO tickets (reporter_id, title, description, category_code, location)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run('STU-235359', 'Valid title', 'Valid description text here', 'unknown_cat', 'Room 1');
  }, /FOREIGN KEY constraint failed/);
  repo.close();
});

test('CHECK constraint rejects resolving a ticket without a non-empty resolution note in SQL', () => {
  const repo = createRepository(':memory:');
  assert.throws(() => {
    repo.db.exec(`UPDATE tickets SET status = 'Resolved', resolution_note = '   ' WHERE id = 1`);
  }, /CHECK constraint failed/);
  assert.equal(repo.getTicketById(1).status, 'Open');
  repo.close();
});

test('transaction ROLLBACK removes inserted ticket and audit entry when an error occurs', () => {
  const repo = createRepository(':memory:');
  const beforeCount = repo.getSummary().total;
  const beforeAudit = repo.db.prepare('SELECT COUNT(*) AS n FROM ticket_audit_log').get().n;

  assert.throws(() => {
    repo.transaction(() => {
      repo.createTicket({
        reporterId: 'STU-235359',
        title: 'Rollback verification ticket',
        description: 'This row must vanish when an exception aborts the transaction.',
        categoryCode: 'other',
        location: 'Hall A'
      });
      throw new Error('Injected database failure');
    });
  }, /Injected database failure/);

  assert.equal(repo.getSummary().total, beforeCount);
  assert.equal(repo.db.prepare('SELECT COUNT(*) AS n FROM ticket_audit_log').get().n, beforeAudit);
  repo.close();
});

test('audit trail survives ticket deletion with ON DELETE SET NULL and preserved ticket_ref', () => {
  const repo = createRepository(':memory:');
  const deleted = repo.deleteTicket({
    id: 1,
    staffId: 'STAFF-01',
    oldStatus: 'Open',
    reason: 'Duplicate ticket submitted twice'
  });
  assert.equal(deleted, true);
  assert.equal(repo.getTicketById(1), undefined);

  const log = repo.getAuditLog(1);
  assert.ok(log.some((entry) => entry.action === 'DELETED' && entry.actor_id === 'STAFF-01'));
  repo.close();
});

test('BEGIN IMMEDIATE write lock prevents a second connection from writing concurrently', (t) => {
  const file = tempDbPath(t);
  const connA = createRepository(file);
  const connB = createRepository(file);
  connB.db.exec('PRAGMA busy_timeout = 0');

  connA.db.exec('BEGIN IMMEDIATE');
  try {
    assert.throws(() => connB.db.exec('BEGIN IMMEDIATE'), (err) => err.errcode === 5);
    connA.updateTicketStatus({
      id: 1,
      staffId: 'STAFF-01',
      oldStatus: 'Open',
      status: 'In Progress',
      resolutionNote: 'Locked update by connection A'
    });
    connA.db.exec('COMMIT');
    assert.equal(connB.getTicketById(1).status, 'In Progress');
  } finally {
    connA.close();
    connB.close();
  }
});
