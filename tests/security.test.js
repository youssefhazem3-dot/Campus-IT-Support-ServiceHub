import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRepository } from '../src/db/repository.js';
import {
  canDeleteTicket,
  canReadTicket,
  canUpdateTicket,
  createLoginLimiter,
  createSessionStore,
  hashPassword,
  isAllowedOrigin,
  verifyCsrfToken,
  verifyPassword
} from '../src/security/security.js';

test('scrypt password verifiers use unique random salts and never store plaintext in SQLite', async () => {
  const a = await hashPassword('SameSecret123!');
  const b = await hashPassword('SameSecret123!');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.equal(await verifyPassword('SameSecret123!', a.salt, a.hash), true);
  assert.equal(await verifyPassword('WrongSecret123!', a.salt, a.hash), false);

  const repo = createRepository(':memory:');
  const user = repo.findUserByUsername('student1');
  assert.notEqual(user.password_hash, 'Student1@MSA2026');
  assert.equal(user.password_salt.length, 32);
  assert.equal(user.password_hash.length, 64);
  repo.close();
});

test('session lifecycle enforces rotation, absolute expiry, and logout revocation', () => {
  let clock = 1_000_000;
  const store = createSessionStore({ ttlMs: 60_000, now: () => clock });
  const actor = { id: 'STU-235359', role: 'student' };

  const s1 = store.create(actor);
  assert.equal(store.get(s1.token).actor.id, 'STU-235359');

  // Rotation invalidates s1
  const s2 = store.create(actor, s1.token);
  assert.equal(store.get(s1.token), null);
  assert.equal(store.get(s2.token).actor.id, 'STU-235359');

  // Revocation invalidates s2
  store.revoke(s2.token);
  assert.equal(store.get(s2.token), null);

  // Expiry invalidates s3 after ttl
  const s3 = store.create(actor);
  clock += 60_001;
  assert.equal(store.get(s3.token), null);
});

test('CSRF token matching and Origin validation block cross-site writes', () => {
  const store = createSessionStore();
  const s = store.create({ id: 'STU-235359', role: 'student' });
  const record = store.get(s.token);

  assert.equal(verifyCsrfToken(record, s.csrfToken), true);
  assert.equal(verifyCsrfToken(record, 'tampered-token'), false);
  assert.equal(verifyCsrfToken(record, ''), false);

  assert.equal(isAllowedOrigin('http://127.0.0.1:3000', '127.0.0.1:3000'), true);
  assert.equal(isAllowedOrigin('https://evil.example', '127.0.0.1:3000'), false);
});

test('RBAC and ownership policies isolate students and restrict mutations to staff', () => {
  const student1 = { id: 'STU-235359', role: 'student' };
  const staff1 = { id: 'STAFF-01', role: 'staff' };
  const s1Ticket = { id: 1, reporter_id: 'STU-235359' };
  const s2Ticket = { id: 4, reporter_id: 'STU-235995' };

  assert.equal(canReadTicket(student1, s1Ticket), true);
  assert.equal(canReadTicket(student1, s2Ticket), false);
  assert.equal(canReadTicket(staff1, s2Ticket), true);

  assert.equal(canUpdateTicket(student1), false);
  assert.equal(canUpdateTicket(staff1), true);
  assert.equal(canDeleteTicket(student1), false);
  assert.equal(canDeleteTicket(staff1), true);
});

test('login rate limiter blocks after max failures and resets after success', () => {
  const limiter = createLoginLimiter({ maxAttempts: 3, windowMs: 60_000 });
  assert.equal(limiter.isLimited('127.0.0.1', 'student1'), false);
  limiter.recordFailure('127.0.0.1', 'student1');
  limiter.recordFailure('127.0.0.1', 'student1');
  limiter.recordFailure('127.0.0.1', 'student1');
  assert.equal(limiter.isLimited('127.0.0.1', 'student1'), true);
  limiter.reset('127.0.0.1', 'student1');
  assert.equal(limiter.isLimited('127.0.0.1', 'student1'), false);
});

test('SQL injection payloads in search and login remain harmless bound parameters', () => {
  const repo = createRepository(':memory:');
  assert.equal(repo.findUserByUsername("' OR '1'='1"), undefined);
  const rows = repo.listTickets({ reporterId: 'STU-235359', q: "' OR 1=1 --" });
  assert.equal(rows.length, 0);
  repo.close();
});

test('frontend renderer avoids untrusted innerHTML sinks for XSS defense', () => {
  const renderSource = readFileSync(new URL('../public/js/render.js', import.meta.url), 'utf8');
  assert.equal(/\.innerHTML\s*=/.test(renderSource), false);
  assert.equal(/\.outerHTML\s*=/.test(renderSource), false);
  assert.equal(/\.insertAdjacentHTML\s*\(/.test(renderSource), false);
});
