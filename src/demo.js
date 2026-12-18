import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRepository } from './db/repository.js';
import { createTicketService } from './services/ticketService.js';

const tempDir = mkdtempSync(join(tmpdir(), 'servicehub-demo-'));
const dbFile = join(tempDir, 'demo.sqlite');

try {
  console.log('=== EXPERIMENT 1: Database initialization, J1 scoping, J2 validation, J3 rules ===');
  let repo = createRepository(dbFile);
  let service = createTicketService(repo);

  const s1Auth = await service.authenticate('student1', 'Student1@MSA2026');
  const s2Auth = await service.authenticate('student2', 'Student2@MSA2026');
  const staffAuth = await service.authenticate('staff1', 'Staff1@MSA2026');
  console.log('Authenticated actors:', s1Auth.user.username, s2Auth.user.username, staffAuth.user.username);

  const s1List = await service.listTickets(s1Auth.user, { status: 'open' });
  console.log('J1 student1 open tickets:', s1List.tickets.map((t) => `#${t.id} (${t.reporter_id})`));

  const invalidCreate = await service.createTicket(s1Auth.user, {
    title: 'Hi',
    category: 'invalid_cat',
    location: '',
    description: 'short'
  });
  console.log('J2 invalid create rejected:', invalidCreate.code, Object.keys(invalidCreate.fieldErrors));

  const created = await service.createTicket(s1Auth.user, {
    title: 'Lab C202 Monitor flickering intermittently',
    category: 'lab_computer',
    location: 'Building C - Lab C202',
    description: 'Workstation 7 monitor blanks out for two seconds whenever moved.'
  });
  console.log('J2 valid create:', created.code, `Ticket #${created.ticket.id}`, `status=${created.ticket.status}`);

  const studentTryingUpdate = await service.updateTicket(s1Auth.user, created.ticket.id, {
    status: 'Resolved',
    resolutionNote: 'Self-attempt'
  });
  console.log('J3 student update blocked:', studentTryingUpdate.code);

  const resolveWithoutNote = await service.updateTicket(staffAuth.user, created.ticket.id, {
    status: 'Resolved',
    resolutionNote: '   '
  });
  console.log('J3 resolve without note blocked:', resolveWithoutNote.code);

  const inProgress = await service.updateTicket(staffAuth.user, created.ticket.id, {
    status: 'In Progress',
    resolutionNote: 'Technician assigned to replace DisplayPort cable.'
  });
  console.log('J3 staff -> In Progress:', inProgress.ticket.status);

  const resolved = await service.updateTicket(staffAuth.user, created.ticket.id, {
    status: 'Resolved',
    resolutionNote: 'Replaced faulty DisplayPort cable and tested workstation for 15 minutes.'
  });
  console.log('J3 staff -> Resolved:', resolved.ticket.status, '| note:', resolved.ticket.resolution_note);

  console.log('\n=== EXPERIMENT 2: Durability across database close and reopen ===');
  const createdId = created.ticket.id;
  repo.close();
  repo = createRepository(dbFile);
  service = createTicketService(repo);
  const reloaded = await service.getTicket(s1Auth.user, createdId);
  console.log(
    `Reloaded Ticket #${reloaded.ticket.id}:`,
    reloaded.ticket.status,
    '| audit entries:',
    reloaded.auditLog.map((a) => `${a.action}:${a.new_status}`)
  );

  console.log('\n=== EXPERIMENT 3: Transaction rollback after injected failure ===');
  const beforeCount = repo.getSummary().total;
  try {
    repo.transaction(() => {
      repo.createTicket({
        reporterId: s2Auth.user.id,
        title: 'Transient ticket before failure',
        description: 'This insert must be rolled back completely when the transaction throws.',
        categoryCode: 'other',
        location: 'Building D - Hall 1'
      });
      throw new Error('Simulated failure before COMMIT');
    });
  } catch (err) {
    console.log('Caught expected failure:', err.message);
  }
  const afterCount = repo.getSummary().total;
  console.log(`Ticket count before=${beforeCount}, after rollback=${afterCount}`);

  console.log('\n=== EXPERIMENT 4: Database-level CHECK & FOREIGN KEY constraints ===');
  try {
    repo.db.exec(`UPDATE tickets SET status = 'Resolved', resolution_note = '' WHERE id = 1`);
  } catch (err) {
    console.log('SQLite CHECK rejected direct resolve without note:', err.message);
  }
  try {
    repo.db.exec(
      `INSERT INTO tickets (reporter_id, title, description, category_code, location)
       VALUES ('NO-SUCH-USER', 'Bad FK title', 'Foreign key must block unknown reporter.', 'other', 'Room 1')`
    );
  } catch (err) {
    console.log('SQLite FOREIGN KEY rejected invalid reporter:', err.message);
  }

  repo.close();
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
