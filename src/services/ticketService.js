import {
  normalizeStatus,
  parseTicketId,
  validateNewTicketInput,
  validateStatusUpdateInput
} from '../domain/rules.js';
import {
  canCreateTicket,
  canDeleteTicket,
  canReadTicket,
  canUpdateTicket,
  verifyPassword
} from '../security/security.js';

export function createTicketService(repo) {
  const isAsyncRepo = repo.backend === 'supabase-postgres';

  async function authenticate(username, password) {
    if (typeof username !== 'string' || typeof password !== 'string') {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' };
    }
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Username and password are required.' };
    }

    const userRow = await repo.findUserByUsername(trimmedUser);
    if (!userRow) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' };
    }

    const matched = await verifyPassword(password, userRow.password_salt, userRow.password_hash);
    if (!matched) {
      return { ok: false, code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' };
    }

    return {
      ok: true,
      user: {
        id: userRow.id,
        username: userRow.username,
        fullName: userRow.full_name,
        email: userRow.email,
        role: userRow.role
      }
    };
  }

  async function listCategories() {
    const categories = await repo.listCategories();
    return { ok: true, categories };
  }

  async function listTickets(actor, query = {}) {
    if (!actor) {
      return { ok: false, code: 'AUTH_REQUIRED', message: 'Authentication is required.' };
    }

    let statusFilter = null;
    if (query.status !== undefined && String(query.status).trim() !== '' && String(query.status).toLowerCase() !== 'all') {
      statusFilter = normalizeStatus(String(query.status));
      if (!statusFilter) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Invalid status filter. Use Open, In Progress, or Resolved.',
          fieldErrors: { status: 'Invalid status filter value.' }
        };
      }
    }

    let categoryFilter = null;
    if (query.category !== undefined && String(query.category).trim() !== '' && String(query.category).toLowerCase() !== 'all') {
      const code = String(query.category).trim();
      const exists = await repo.categoryExists(code);
      if (!exists) {
        return {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Unknown category filter "${code}".`,
          fieldErrors: { category: 'Unknown category filter value.' }
        };
      }
      categoryFilter = code;
    }

    const keyword = typeof query.q === 'string' && query.q.trim() !== '' ? query.q.trim().slice(0, 100) : null;
    const scopedReporterId = actor.role === 'student' ? actor.id : null;

    const [tickets, summary] = await Promise.all([
      repo.listTickets({
        reporterId: scopedReporterId,
        status: statusFilter,
        category: categoryFilter,
        q: keyword
      }),
      repo.getSummary({ reporterId: scopedReporterId })
    ]);

    return { ok: true, tickets, summary };
  }

  async function getTicket(actor, rawId) {
    if (!actor) {
      return { ok: false, code: 'AUTH_REQUIRED', message: 'Authentication is required.' };
    }
    const id = parseTicketId(rawId);
    if (!id) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Ticket ID must be a positive integer.',
        fieldErrors: { id: 'Invalid ticket ID.' }
      };
    }

    const ticket = await repo.getTicketById(id);
    if (!ticket) {
      return { ok: false, code: 'NOT_FOUND', message: `Ticket #${id} was not found.` };
    }
    if (!canReadTicket(actor, ticket)) {
      return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to view this ticket.' };
    }

    const auditLog = await repo.getAuditLog(id);
    return { ok: true, ticket, auditLog };
  }

  async function createTicket(actor, payload) {
    if (!actor) {
      return { ok: false, code: 'AUTH_REQUIRED', message: 'Authentication is required.' };
    }
    if (!canCreateTicket(actor)) {
      return { ok: false, code: 'FORBIDDEN', message: 'You do not have permission to create tickets.' };
    }

    if (!isAsyncRepo) {
      return repo.transaction(() => {
        const allowedCategories = repo.listCategories().map((c) => c.code);
        const validation = validateNewTicketInput(payload, allowedCategories);
        if (!validation.ok) return validation;

        const created = repo.createTicket({
          reporterId: actor.id,
          title: validation.data.title,
          description: validation.data.description,
          categoryCode: validation.data.categoryCode,
          location: validation.data.location
        });
        return { ok: true, code: 'CREATED', ticket: created };
      });
    }

    const allowedCategories = (await repo.listCategories()).map((c) => c.code);
    const validation = validateNewTicketInput(payload, allowedCategories);
    if (!validation.ok) return validation;

    const created = await repo.createTicket({
      reporterId: actor.id,
      title: validation.data.title,
      description: validation.data.description,
      categoryCode: validation.data.categoryCode,
      location: validation.data.location
    });
    return { ok: true, code: 'CREATED', ticket: created };
  }

  async function updateTicket(actor, rawId, payload) {
    if (!actor) {
      return { ok: false, code: 'AUTH_REQUIRED', message: 'Authentication is required.' };
    }
    if (!canUpdateTicket(actor)) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Only authorized IT staff may update ticket status or add resolution notes.'
      };
    }

    const id = parseTicketId(rawId);
    if (!id) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Ticket ID must be a positive integer.',
        fieldErrors: { id: 'Invalid ticket ID.' }
      };
    }

    if (!isAsyncRepo) {
      return repo.transaction(() => {
        const current = repo.getTicketById(id);
        if (!current) {
          return { ok: false, code: 'NOT_FOUND', message: `Ticket #${id} was not found.` };
        }
        const validation = validateStatusUpdateInput(current, payload);
        if (!validation.ok) return validation;

        const updated = repo.updateTicketStatus({
          id,
          staffId: actor.id,
          oldStatus: current.status,
          status: validation.data.status,
          resolutionNote: validation.data.resolutionNote
        });
        const auditLog = repo.getAuditLog(id);
        return { ok: true, code: 'UPDATED', ticket: updated, auditLog };
      });
    }

    const current = await repo.getTicketById(id);
    if (!current) {
      return { ok: false, code: 'NOT_FOUND', message: `Ticket #${id} was not found.` };
    }
    const validation = validateStatusUpdateInput(current, payload);
    if (!validation.ok) return validation;

    const updated = await repo.updateTicketStatus({
      id,
      staffId: actor.id,
      oldStatus: current.status,
      status: validation.data.status,
      resolutionNote: validation.data.resolutionNote
    });
    const auditLog = await repo.getAuditLog(id);
    return { ok: true, code: 'UPDATED', ticket: updated, auditLog };
  }

  async function deleteTicket(actor, rawId, reason) {
    if (!actor) {
      return { ok: false, code: 'AUTH_REQUIRED', message: 'Authentication is required.' };
    }
    if (!canDeleteTicket(actor)) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        message: 'Only authorized IT staff may delete duplicate or invalid tickets.'
      };
    }

    const id = parseTicketId(rawId);
    if (!id) {
      return {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Ticket ID must be a positive integer.',
        fieldErrors: { id: 'Invalid ticket ID.' }
      };
    }

    const cleanReason =
      typeof reason === 'string' && reason.trim().length > 0
        ? reason.trim().slice(0, 300)
        : 'Deleted by IT staff as duplicate/invalid';

    if (!isAsyncRepo) {
      return repo.transaction(() => {
        const current = repo.getTicketById(id);
        if (!current) {
          return { ok: false, code: 'NOT_FOUND', message: `Ticket #${id} was not found.` };
        }
        repo.deleteTicket({ id, staffId: actor.id, oldStatus: current.status, reason: cleanReason });
        return { ok: true, code: 'DELETED', deletedId: id };
      });
    }

    const current = await repo.getTicketById(id);
    if (!current) {
      return { ok: false, code: 'NOT_FOUND', message: `Ticket #${id} was not found.` };
    }
    await repo.deleteTicket({ id, staffId: actor.id, oldStatus: current.status, reason: cleanReason });
    return { ok: true, code: 'DELETED', deletedId: id };
  }

  return {
    authenticate,
    listCategories,
    listTickets,
    getTicket,
    createTicket,
    updateTicket,
    deleteTicket
  };
}
