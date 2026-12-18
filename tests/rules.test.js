import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeStatus,
  parseTicketId,
  validateNewTicketInput,
  validateStatusUpdateInput
} from '../src/domain/rules.js';

const CATEGORIES = ['lab_computer', 'campus_wifi', 'projector', 'software', 'network_port', 'other'];

test('normalizeStatus accepts case-insensitive and underscore variants', () => {
  assert.equal(normalizeStatus('open'), 'Open');
  assert.equal(normalizeStatus('IN_PROGRESS'), 'In Progress');
  assert.equal(normalizeStatus('in-progress'), 'In Progress');
  assert.equal(normalizeStatus('Resolved'), 'Resolved');
  assert.equal(normalizeStatus('closed'), null);
});

test('parseTicketId accepts only positive integers', () => {
  assert.equal(parseTicketId(5), 5);
  assert.equal(parseTicketId('42'), 42);
  assert.equal(parseTicketId('0'), null);
  assert.equal(parseTicketId('-3'), null);
  assert.equal(parseTicketId('abc'), null);
});

test('validateNewTicketInput accepts valid boundary-length ticket', () => {
  const res = validateNewTicketInput(
    {
      title: '12345',
      category: 'projector',
      location: 'B1',
      description: '1234567890'
    },
    CATEGORIES
  );
  assert.equal(res.ok, true);
  assert.equal(res.data.categoryCode, 'projector');
});

test('validateNewTicketInput rejects missing fields and unknown category', () => {
  const res = validateNewTicketInput(
    {
      title: 'Hi',
      category: 'cafeteria',
      location: '',
      description: 'short'
    },
    CATEGORIES
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, 'VALIDATION_ERROR');
  assert.ok(res.fieldErrors.title);
  assert.ok(res.fieldErrors.category);
  assert.ok(res.fieldErrors.location);
  assert.ok(res.fieldErrors.description);
});

test('validateStatusUpdateInput rejects Resolved without a non-empty resolution note', () => {
  const res = validateStatusUpdateInput(
    { status: 'In Progress' },
    { status: 'Resolved', resolutionNote: '    ' }
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, 'VALIDATION_ERROR');
  assert.ok(res.fieldErrors.resolutionNote);
});

test('validateStatusUpdateInput accepts Open -> In Progress and In Progress -> Resolved with note', () => {
  const step1 = validateStatusUpdateInput(
    { status: 'Open' },
    { status: 'In Progress', resolutionNote: 'Technician assigned.' }
  );
  assert.equal(step1.ok, true);
  assert.equal(step1.data.status, 'In Progress');

  const step2 = validateStatusUpdateInput(
    { status: 'In Progress' },
    { status: 'Resolved', resolutionNote: 'Replaced faulty HDMI cable.' }
  );
  assert.equal(step2.ok, true);
  assert.equal(step2.data.status, 'Resolved');
  assert.equal(step2.data.resolutionNote, 'Replaced faulty HDMI cable.');
});

test('validateStatusUpdateInput rejects invalid transitions out of Resolved', () => {
  const res = validateStatusUpdateInput(
    { status: 'Resolved' },
    { status: 'Open', resolutionNote: 'Reopening' }
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, 'INVALID_STATUS_TRANSITION');
});
