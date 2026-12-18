// Pure domain validation and business rules (Lecture 09 & 10 style).
// Contains no SQL, HTTP, Express, or DOM code so every rule is independently testable.

export const ALLOWED_STATUSES = Object.freeze(['Open', 'In Progress', 'Resolved']);

export const ALLOWED_TRANSITIONS = Object.freeze({
  Open: ['In Progress', 'Resolved'],
  'In Progress': ['In Progress', 'Resolved'],
  Resolved: []
});

const STATUS_LOOKUP = new Map([
  ['open', 'Open'],
  ['in progress', 'In Progress'],
  ['in_progress', 'In Progress'],
  ['in-progress', 'In Progress'],
  ['resolved', 'Resolved']
]);

export function normalizeStatus(raw) {
  if (typeof raw !== 'string') return null;
  return STATUS_LOOKUP.get(raw.trim().toLowerCase()) || null;
}

export function parseTicketId(raw) {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && /^[1-9]\d*$/.test(raw.trim())) {
    return Number(raw.trim());
  }
  return null;
}

export function validateNewTicketInput(payload, allowedCategoryCodes) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Request body must be a JSON object.',
      fieldErrors: { body: 'Expected a JSON object with title, category, location, and description.' }
    };
  }

  const fieldErrors = {};
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  const location = typeof payload.location === 'string' ? payload.location.trim() : '';
  const rawCategory =
    typeof payload.category === 'string'
      ? payload.category.trim()
      : typeof payload.category_code === 'string'
        ? payload.category_code.trim()
        : '';

  if (!title) {
    fieldErrors.title = 'Ticket title is required.';
  } else if (title.length < 5 || title.length > 120) {
    fieldErrors.title = 'Ticket title must be between 5 and 120 characters.';
  }

  if (!rawCategory) {
    fieldErrors.category = 'Category is required.';
  } else if (!allowedCategoryCodes.includes(rawCategory)) {
    fieldErrors.category = `Category must be one of: ${allowedCategoryCodes.join(', ')}.`;
  }

  if (!location) {
    fieldErrors.location = 'Campus room or location is required.';
  } else if (location.length < 2 || location.length > 100) {
    fieldErrors.location = 'Location must be between 2 and 100 characters.';
  }

  if (!description) {
    fieldErrors.description = 'Problem description is required.';
  } else if (description.length < 10 || description.length > 2000) {
    fieldErrors.description = 'Description must be between 10 and 2000 characters.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Please correct the highlighted ticket fields.',
      fieldErrors
    };
  }

  return {
    ok: true,
    data: {
      title,
      categoryCode: rawCategory,
      location,
      description
    }
  };
}

export function validateStatusUpdateInput(currentTicket, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Request body must be a JSON object.',
      fieldErrors: { body: 'Expected JSON object with status and optional resolutionNote.' }
    };
  }

  const fieldErrors = {};
  const nextStatus = normalizeStatus(payload.status);
  const rawNote =
    payload.resolutionNote !== undefined
      ? payload.resolutionNote
      : payload.resolution_note !== undefined
        ? payload.resolution_note
        : null;

  if (!nextStatus) {
    fieldErrors.status = `Status must be one of: ${ALLOWED_STATUSES.join(', ')}.`;
  }

  let normalizedNote = null;
  if (rawNote !== null && rawNote !== undefined) {
    if (typeof rawNote !== 'string') {
      fieldErrors.resolutionNote = 'Resolution note must be plain text.';
    } else {
      const trimmed = rawNote.trim();
      if (trimmed.length > 1000) {
        fieldErrors.resolutionNote = 'Resolution note cannot exceed 1000 characters.';
      } else {
        normalizedNote = trimmed.length > 0 ? trimmed : null;
      }
    }
  }

  // Core server-side rule from proposal Section 4:
  // A ticket cannot be marked Resolved unless a non-empty resolution note is supplied.
  if (nextStatus === 'Resolved' && !normalizedNote) {
    fieldErrors.resolutionNote = 'A non-empty resolution note is required when marking a ticket Resolved.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: Object.values(fieldErrors)[0],
      fieldErrors
    };
  }

  const allowedNext = ALLOWED_TRANSITIONS[currentTicket.status] || [];
  if (!allowedNext.includes(nextStatus)) {
    return {
      ok: false,
      code: 'INVALID_STATUS_TRANSITION',
      message: `Cannot change ticket status from "${currentTicket.status}" to "${nextStatus}".`
    };
  }

  return {
    ok: true,
    data: {
      status: nextStatus,
      resolutionNote: normalizedNote
    }
  };
}
