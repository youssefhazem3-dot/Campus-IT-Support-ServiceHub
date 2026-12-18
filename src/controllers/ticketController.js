// Transport adapter mapping domain service outcomes to HTTP status codes (Lecture 09/10).

export function statusForOutcome(result, successStatus = 200) {
  if (result.ok) return successStatus;
  switch (result.code) {
    case 'VALIDATION_ERROR':
      return 400;
    case 'AUTH_REQUIRED':
    case 'INVALID_CREDENTIALS':
      return 401;
    case 'FORBIDDEN':
    case 'CSRF_DENIED':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'INVALID_STATUS_TRANSITION':
      return 409;
    case 'RATE_LIMITED':
      return 429;
    default:
      return 500;
  }
}

export function createTicketController(service) {
  return {
    listCategories(_req, res) {
      const result = service.listCategories();
      return res.status(200).json({ categories: result.categories });
    },

    listTickets(req, res) {
      const result = service.listTickets(req.session?.actor, req.query);
      const status = statusForOutcome(result, 200);
      if (!result.ok) return res.status(status).json(result);
      return res.status(200).json({
        tickets: result.tickets,
        summary: result.summary
      });
    },

    getTicket(req, res) {
      const result = service.getTicket(req.session?.actor, req.params.id);
      const status = statusForOutcome(result, 200);
      if (!result.ok) return res.status(status).json(result);
      return res.status(200).json({
        ticket: result.ticket,
        auditLog: result.auditLog
      });
    },

    createTicket(req, res) {
      const result = service.createTicket(req.session?.actor, req.body);
      const status = statusForOutcome(result, 201);
      if (!result.ok) return res.status(status).json(result);
      res.set('Location', `/api/tickets/${result.ticket.id}`);
      return res.status(201).json({
        ticket: result.ticket
      });
    },

    updateTicket(req, res) {
      const result = service.updateTicket(req.session?.actor, req.params.id, req.body);
      const status = statusForOutcome(result, 200);
      if (!result.ok) return res.status(status).json(result);
      return res.status(200).json({
        ticket: result.ticket,
        auditLog: result.auditLog
      });
    },

    deleteTicket(req, res) {
      const reason = req.body?.reason;
      const result = service.deleteTicket(req.session?.actor, req.params.id, reason);
      const status = statusForOutcome(result, 204);
      if (!result.ok) return res.status(status).json(result);
      return res.status(204).end();
    }
  };
}
