// XSS-safe DOM renderer (Lecture 11 Slide 26: use textContent and DOM nodes, never untrusted innerHTML).

function statusClassName(status) {
  if (status === 'In Progress') return 'status-badge status-in-progress';
  if (status === 'Resolved') return 'status-badge status-resolved';
  return 'status-badge status-open';
}

export function showBanner(el, message, type = 'info') {
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'status-banner';
    return;
  }
  el.textContent = String(message);
  el.className = `status-banner ${type}`;
  el.hidden = false;
}

export function renderCategoriesSelect(selectEl, categories, { includeAll = false, placeholder = '' } = {}) {
  selectEl.replaceChildren();
  if (includeAll) {
    const opt = document.createElement('option');
    opt.value = 'all';
    opt.textContent = 'All Categories';
    selectEl.appendChild(opt);
  } else if (placeholder) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = placeholder;
    selectEl.appendChild(opt);
  }

  for (const cat of categories) {
    const opt = document.createElement('option');
    opt.value = cat.code;
    opt.textContent = cat.label;
    selectEl.appendChild(opt);
  }
}

export function renderSummary(summary) {
  document.getElementById('stat-total').textContent = String(summary?.total ?? 0);
  document.getElementById('stat-open').textContent = String(summary?.open ?? 0);
  document.getElementById('stat-progress').textContent = String(summary?.inProgress ?? 0);
  document.getElementById('stat-resolved').textContent = String(summary?.resolved ?? 0);
}

export function renderTicketList(containerEl, emptyEl, countEl, tickets, currentUser, onInspect) {
  containerEl.replaceChildren();
  const count = tickets.length;
  countEl.textContent = count === 1 ? 'Showing 1 ticket' : `Showing ${count} tickets`;

  if (count === 0) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;

  const fragment = document.createDocumentFragment();

  for (const ticket of tickets) {
    const card = document.createElement('article');
    card.className = 'ticket-card';

    const top = document.createElement('div');
    top.className = 'ticket-card-top';

    const idSpan = document.createElement('span');
    idSpan.className = 'ticket-id';
    idSpan.textContent = `TICKET #${ticket.id}`;

    const badge = document.createElement('span');
    badge.className = statusClassName(ticket.status);
    badge.textContent = ticket.status;

    top.append(idSpan, badge);

    const title = document.createElement('h4');
    title.className = 'ticket-title';
    title.textContent = ticket.title;

    const meta = document.createElement('div');
    meta.className = 'ticket-meta';

    const locLine = document.createElement('span');
    locLine.textContent = `Location: ${ticket.location}`;
    meta.appendChild(locLine);

    if (currentUser?.role === 'staff') {
      const repLine = document.createElement('span');
      repLine.textContent = `Reporter: ${ticket.reporter_name} (${ticket.reporter_id})`;
      meta.appendChild(repLine);
    }

    const footer = document.createElement('div');
    footer.className = 'ticket-card-footer';

    const catTag = document.createElement('span');
    catTag.className = 'category-tag';
    catTag.textContent = ticket.category_label;

    const inspectBtn = document.createElement('button');
    inspectBtn.type = 'button';
    inspectBtn.className = 'btn btn-outline';
    inspectBtn.textContent = currentUser?.role === 'staff' ? 'Review / Update' : 'View Details';
    inspectBtn.addEventListener('click', () => onInspect(ticket.id));

    footer.append(catTag, inspectBtn);
    card.append(top, title, meta, footer);
    fragment.appendChild(card);
  }

  containerEl.appendChild(fragment);
}

export function renderTicketDetail(ticket, auditLog, currentUser) {
  document.getElementById('detail-ticket-id').textContent = `TICKET #${ticket.id}`;
  document.getElementById('detail-dialog-title').textContent = ticket.title;

  const statusEl = document.getElementById('detail-status');
  statusEl.className = statusClassName(ticket.status);
  statusEl.textContent = ticket.status;

  document.getElementById('detail-category').textContent = ticket.category_label;
  document.getElementById('detail-location').textContent = ticket.location;
  document.getElementById('detail-reporter').textContent = `${ticket.reporter_name} (${ticket.reporter_id})`;
  document.getElementById('detail-created').textContent = ticket.created_at;
  document.getElementById('detail-updated').textContent = ticket.updated_at;
  document.getElementById('detail-description').textContent = ticket.description;

  const resBlock = document.getElementById('detail-resolution-block');
  const resText = document.getElementById('detail-resolution-note');
  if (ticket.resolution_note) {
    resText.textContent = ticket.resolution_note;
    resBlock.hidden = false;
  } else {
    resText.textContent = '';
    resBlock.hidden = true;
  }

  // Staff actions (J3)
  const staffPanel = document.getElementById('staff-actions-panel');
  const staffForm = document.getElementById('staff-update-form');
  const closedNotice = document.getElementById('staff-closed-notice');
  const statusSelect = document.getElementById('update-status');
  const noteInput = document.getElementById('update-note');

  if (currentUser?.role === 'staff') {
    staffPanel.hidden = false;
    const isResolved = ticket.status === 'Resolved';
    staffForm.hidden = isResolved;
    closedNotice.hidden = !isResolved;
    if (!isResolved) {
      statusSelect.value = ticket.status === 'Open' ? 'In Progress' : 'Resolved';
      noteInput.value = ticket.resolution_note || '';
    }
  } else {
    staffPanel.hidden = true;
  }

  // Audit log
  const auditEl = document.getElementById('detail-audit-list');
  auditEl.replaceChildren();
  for (const entry of auditLog || []) {
    const li = document.createElement('li');
    const transition =
      entry.old_status && entry.new_status
        ? `${entry.old_status} -> ${entry.new_status}`
        : entry.new_status || entry.action;
    const suffix = entry.note ? ` — "${entry.note}"` : '';
    li.textContent = `[${entry.created_at}] ${entry.action} (${transition}) by ${entry.actor_name}${suffix}`;
    auditEl.appendChild(li);
  }
}

export function renderFieldErrors(map, errors = {}) {
  for (const [key, elementId] of Object.entries(map)) {
    const el = document.getElementById(elementId);
    if (!el) continue;
    if (errors[key]) {
      el.textContent = errors[key];
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }
}
