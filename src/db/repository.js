import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { hashPasswordSync } from '../security/security.js';

const loadSql = (filename) => readFileSync(new URL(filename, import.meta.url), 'utf8');

// Prepared demo accounts for local coursework execution (non-production fictional credentials).
// Salted scrypt verifiers are derived once per process so test suites stay fast while every
// account receives its own unique 16-byte random salt and 32-byte scrypt hash.
const DEMO_USERS_RAW = [
  {
    id: 'STU-235359',
    username: 'student1',
    full_name: 'Yousef Hazem Hanafi',
    email: 'youssef.hazem3@msa.edu.eg',
    role: 'student',
    password: 'Student1@MSA2026'
  },
  {
    id: 'STU-235995',
    username: 'student2',
    full_name: 'Omar Mohamed Abdelkarim',
    email: 'omar.mohamed195@msa.edu.eg',
    role: 'student',
    password: 'Student2@MSA2026'
  },
  {
    id: 'STAFF-01',
    username: 'staff1',
    full_name: 'Eng. Karim Nabil',
    email: 'it.karim@msa.edu.eg',
    role: 'staff',
    password: 'Staff1@MSA2026'
  },
  {
    id: 'STAFF-02',
    username: 'staff2',
    full_name: 'Eng. Nadia Adel',
    email: 'it.nadia@msa.edu.eg',
    role: 'staff',
    password: 'Staff2@MSA2026'
  }
];

let cachedSeedUsers = null;
function getSeedUsers() {
  if (!cachedSeedUsers) {
    cachedSeedUsers = DEMO_USERS_RAW.map((u) => {
      const { salt, hash } = hashPasswordSync(u.password);
      return {
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        email: u.email,
        role: u.role,
        password_salt: salt,
        password_hash: hash
      };
    });
  }
  return cachedSeedUsers;
}

const INITIAL_SAMPLE_TICKETS = [
  {
    reporter_id: 'STU-235359',
    assigned_staff_id: null,
    title: 'Lab B204 Workstation 12 fails to boot',
    description: 'Workstation 12 displays a boot device not found message after power on during the morning lab.',
    category_code: 'lab_computer',
    location: 'Building B - Lab B204',
    status: 'Open',
    resolution_note: null,
    resolved_at: null
  },
  {
    reporter_id: 'STU-235359',
    assigned_staff_id: 'STAFF-01',
    title: 'Classroom C105 projector HDMI signal drops',
    description: 'The ceiling projector flickers every few minutes when connected to a laptop over HDMI.',
    category_code: 'projector',
    location: 'Building C - Room C105',
    status: 'In Progress',
    resolution_note: 'Inspecting wall-plate HDMI repeater and replacement cable.',
    resolved_at: null
  },
  {
    reporter_id: 'STU-235359',
    assigned_staff_id: 'STAFF-01',
    title: 'MSA Wi-Fi disconnects in Engineering Library',
    description: 'Student laptops lose IP lease on the second floor study area after 10 minutes.',
    category_code: 'campus_wifi',
    location: 'Engineering Library - Floor 2',
    status: 'Resolved',
    resolution_note: 'Restarted access point AP-ENG-04 and refreshed DHCP pool lease table.',
    resolved_at: '2026-12-10 11:30:00'
  },
  {
    reporter_id: 'STU-235995',
    assigned_staff_id: null,
    title: 'Lab A102 Ethernet wall port inactive',
    description: 'Bench 4 network jack shows no link light on two different tested patch cables.',
    category_code: 'network_port',
    location: 'Building A - Lab A102',
    status: 'Open',
    resolution_note: null,
    resolved_at: null
  },
  {
    reporter_id: 'STU-235995',
    assigned_staff_id: 'STAFF-02',
    title: 'VS Code Node.js runtime missing on Lab B108',
    description: 'Machines 1 through 6 in Lab B108 do not have Node.js 24 installed in system PATH.',
    category_code: 'software',
    location: 'Building B - Lab B108',
    status: 'In Progress',
    resolution_note: 'Deploying updated lab image to workstations 1-6.',
    resolved_at: null
  }
];

const TICKET_SELECT = `
  SELECT
    t.id,
    t.reporter_id,
    u.full_name AS reporter_name,
    u.username AS reporter_username,
    t.assigned_staff_id,
    s.full_name AS assigned_staff_name,
    t.title,
    t.description,
    t.category_code,
    c.label AS category_label,
    t.location,
    t.status,
    t.resolution_note,
    t.created_at,
    t.updated_at,
    t.resolved_at
  FROM tickets t
  JOIN users u ON u.id = t.reporter_id
  JOIN categories c ON c.code = t.category_code
  LEFT JOIN users s ON s.id = t.assigned_staff_id
`;

export function createRepository(file = ':memory:') {
  if (file !== ':memory:') {
    mkdirSync(dirname(file), { recursive: true });
  }

  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 3000;');
  if (file !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  /**
   * Synchronous write-serialized transaction wrapper (Lecture 10).
   * BEGIN IMMEDIATE acquires the SQLite write lock before reading state,
   * preventing check-then-act races between concurrent writers.
   */
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction was already aborted by SQLite
      }
      throw error;
    }
  }

  // Initialize schema and seed exactly once using PRAGMA user_version (Lecture 10 Slide 16)
  transaction(() => {
    db.exec(loadSql('schema.sql'));
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version === 0) {
      db.exec(loadSql('seed.sql'));

      const insertUser = db.prepare(`
        INSERT INTO users (id, username, full_name, email, role, password_salt, password_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const u of getSeedUsers()) {
        insertUser.run(u.id, u.username, u.full_name, u.email, u.role, u.password_salt, u.password_hash);
      }

      const insertTicket = db.prepare(`
        INSERT INTO tickets (
          reporter_id, assigned_staff_id, title, description,
          category_code, location, status, resolution_note, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertAudit = db.prepare(`
        INSERT INTO ticket_audit_log (ticket_id, ticket_ref, actor_id, action, old_status, new_status, note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      for (const t of INITIAL_SAMPLE_TICKETS) {
        const res = insertTicket.run(
          t.reporter_id,
          t.assigned_staff_id,
          t.title,
          t.description,
          t.category_code,
          t.location,
          t.status,
          t.resolution_note,
          t.resolved_at
        );
        const ticketId = Number(res.lastInsertRowid);
        insertAudit.run(ticketId, ticketId, t.reporter_id, 'CREATED', null, 'Open', 'Initial seeded ticket');
        if (t.status !== 'Open') {
          insertAudit.run(
            ticketId,
            ticketId,
            t.assigned_staff_id || 'STAFF-01',
            'STATUS_UPDATED',
            'Open',
            t.status,
            t.resolution_note
          );
        }
      }

      db.exec('PRAGMA user_version = 1');
    }
  });

  function findUserByUsername(username) {
    return db
      .prepare(
        `SELECT id, username, full_name, email, role, password_salt, password_hash
         FROM users WHERE lower(username) = lower(?)`
      )
      .get(username);
  }

  function findUserById(id) {
    return db
      .prepare('SELECT id, username, full_name, email, role FROM users WHERE id = ?')
      .get(id);
  }

  function listCategories() {
    return db.prepare('SELECT code, label, description FROM categories ORDER BY label ASC').all();
  }

  function categoryExists(code) {
    const row = db.prepare('SELECT 1 AS ok FROM categories WHERE code = ?').get(code);
    return Boolean(row);
  }

  function getTicketById(id) {
    const row = db.prepare(`${TICKET_SELECT} WHERE t.id = ?`).get(id);
    return row ? { ...row } : undefined;
  }

  function listTickets({ reporterId = null, status = null, category = null, q = null } = {}) {
    const clauses = [];
    const params = [];

    if (reporterId) {
      clauses.push('t.reporter_id = ?');
      params.push(reporterId);
    }
    if (status) {
      clauses.push('lower(t.status) = lower(?)');
      params.push(status);
    }
    if (category) {
      clauses.push('t.category_code = ?');
      params.push(category);
    }
    if (q) {
      const pattern = `%${q.toLowerCase()}%`;
      clauses.push(
        '(lower(t.title) LIKE ? OR lower(t.description) LIKE ? OR lower(t.location) LIKE ? OR CAST(t.id AS TEXT) = ?)'
      );
      params.push(pattern, pattern, pattern, q.trim());
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `${TICKET_SELECT} ${where} ORDER BY t.id DESC`;
    return db.prepare(sql).all(...params).map((r) => ({ ...r }));
  }

  /**
   * Derives ticket status totals directly from stored rows (Lecture 10 Slide 9:
   * store facts once; calculate derived values in SQL instead of drift-prone counters).
   */
  function getSummary({ reporterId = null } = {}) {
    const where = reporterId ? 'WHERE reporter_id = ?' : '';
    const params = reporterId ? [reporterId] : [];
    const rows = db
      .prepare(`SELECT status, COUNT(*) AS count FROM tickets ${where} GROUP BY status`)
      .all(...params);

    const summary = { total: 0, open: 0, inProgress: 0, resolved: 0 };
    for (const row of rows) {
      const count = Number(row.count);
      summary.total += count;
      if (row.status === 'Open') summary.open = count;
      else if (row.status === 'In Progress') summary.inProgress = count;
      else if (row.status === 'Resolved') summary.resolved = count;
    }
    return summary;
  }

  function createTicket({ reporterId, title, description, categoryCode, location }) {
    const res = db
      .prepare(
        `INSERT INTO tickets (reporter_id, title, description, category_code, location, status)
         VALUES (?, ?, ?, ?, ?, 'Open')`
      )
      .run(reporterId, title, description, categoryCode, location);

    const ticketId = Number(res.lastInsertRowid);
    db.prepare(
      `INSERT INTO ticket_audit_log (ticket_id, ticket_ref, actor_id, action, old_status, new_status, note)
       VALUES (?, ?, ?, 'CREATED', NULL, 'Open', NULL)`
    ).run(ticketId, ticketId, reporterId);

    return getTicketById(ticketId);
  }

  function updateTicketStatus({ id, staffId, oldStatus, status, resolutionNote }) {
    const resolvedAt = status === 'Resolved' ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null;
    const changes = db
      .prepare(
        `UPDATE tickets
         SET status = ?,
             resolution_note = ?,
             assigned_staff_id = ?,
             updated_at = CURRENT_TIMESTAMP,
             resolved_at = COALESCE(?, resolved_at)
         WHERE id = ?`
      )
      .run(status, resolutionNote, staffId, resolvedAt, id).changes;

    if (changes === 0) return undefined;

    db.prepare(
      `INSERT INTO ticket_audit_log (ticket_id, ticket_ref, actor_id, action, old_status, new_status, note)
       VALUES (?, ?, ?, 'STATUS_UPDATED', ?, ?, ?)`
    ).run(id, id, staffId, oldStatus, status, resolutionNote);

    return getTicketById(id);
  }

  function deleteTicket({ id, staffId, oldStatus, reason = 'Deleted as duplicate/invalid' }) {
    const existing = getTicketById(id);
    if (!existing) return false;

    db.prepare(
      `INSERT INTO ticket_audit_log (ticket_id, ticket_ref, actor_id, action, old_status, new_status, note)
       VALUES (?, ?, ?, 'DELETED', ?, NULL, ?)`
    ).run(id, id, staffId, oldStatus || existing.status, reason);

    const changes = db.prepare('DELETE FROM tickets WHERE id = ?').run(id).changes;
    return changes > 0;
  }

  function getAuditLog(ticketId) {
    return db
      .prepare(
        `SELECT a.id, a.ticket_ref, a.actor_id, u.full_name AS actor_name, u.role AS actor_role,
                a.action, a.old_status, a.new_status, a.note, a.created_at
         FROM ticket_audit_log a
         JOIN users u ON u.id = a.actor_id
         WHERE a.ticket_ref = ?
         ORDER BY a.id ASC`
      )
      .all(ticketId)
      .map((r) => ({ ...r }));
  }

  return {
    db,
    transaction,
    findUserByUsername,
    findUserById,
    listCategories,
    categoryExists,
    getTicketById,
    listTickets,
    getSummary,
    createTicket,
    updateTicketStatus,
    deleteTicket,
    getAuditLog,
    close: () => db.close()
  };
}
