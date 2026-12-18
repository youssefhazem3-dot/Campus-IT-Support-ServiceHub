import { api, setCsrfToken } from './api.js';
import { appState, nextListRequestSeq, resetStateOnLogout } from './state.js';
import {
  renderCategoriesSelect,
  renderFieldErrors,
  renderSummary,
  renderTicketDetail,
  renderTicketList,
  showBanner
} from './render.js';

const els = {
  banner: document.getElementById('status-banner'),
  sessionControls: document.getElementById('session-controls'),
  navUserName: document.getElementById('nav-user-name'),
  navUserRole: document.getElementById('nav-user-role'),
  logoutBtn: document.getElementById('logout-btn'),

  loginView: document.getElementById('login-view'),
  loginForm: document.getElementById('login-form'),
  loginUsername: document.getElementById('login-username'),
  loginPassword: document.getElementById('login-password'),
  loginError: document.getElementById('login-error'),
  loginSubmitBtn: document.getElementById('login-submit-btn'),

  dashboardView: document.getElementById('dashboard-view'),
  scopeNote: document.getElementById('dashboard-scope-note'),
  openCreateBtn: document.getElementById('open-create-btn'),
  filterForm: document.getElementById('filter-form'),
  filterSearch: document.getElementById('filter-search'),
  filterStatus: document.getElementById('filter-status'),
  filterCategory: document.getElementById('filter-category'),
  clearFiltersBtn: document.getElementById('clear-filters-btn'),
  ticketList: document.getElementById('ticket-list'),
  emptyState: document.getElementById('empty-state'),
  resultsCount: document.getElementById('results-count'),

  createDialog: document.getElementById('create-dialog'),
  closeCreateBtn: document.getElementById('close-create-btn'),
  cancelCreateBtn: document.getElementById('cancel-create-btn'),
  createForm: document.getElementById('create-ticket-form'),
  createCategory: document.getElementById('ticket-category'),
  createGeneralError: document.getElementById('create-general-error'),
  submitCreateBtn: document.getElementById('submit-create-btn'),

  detailDialog: document.getElementById('detail-dialog'),
  closeDetailBtn: document.getElementById('close-detail-btn'),
  staffUpdateForm: document.getElementById('staff-update-form'),
  updateStatus: document.getElementById('update-status'),
  updateNote: document.getElementById('update-note'),
  staffUpdateError: document.getElementById('staff-update-error'),
  saveUpdateBtn: document.getElementById('save-update-btn'),
  deleteTicketBtn: document.getElementById('delete-ticket-btn')
};

const CREATE_ERROR_MAP = {
  title: 'err-title',
  category: 'err-category',
  location: 'err-location',
  description: 'err-description'
};

const UPDATE_ERROR_MAP = {
  status: 'err-update-status',
  resolutionNote: 'err-update-note'
};

function syncAuthView() {
  const signedIn = Boolean(appState.user);
  els.loginView.hidden = signedIn;
  els.dashboardView.hidden = !signedIn;
  els.sessionControls.hidden = !signedIn;

  if (signedIn) {
    els.navUserName.textContent = appState.user.fullName;
    els.navUserRole.textContent = appState.user.role === 'staff' ? 'IT Staff' : 'Student';
    els.scopeNote.textContent =
      appState.user.role === 'staff'
        ? 'Showing all campus IT support requests. Select any ticket to update status, add resolution notes, or remove duplicates.'
        : `Showing tickets reported by ${appState.user.fullName} (${appState.user.id}). Other students' tickets are private.`;
  }
}

async function loadCategories() {
  const res = await api.categories();
  if (!res.ok) return;
  appState.categories = res.data.categories || [];
  renderCategoriesSelect(els.filterCategory, appState.categories, { includeAll: true });
  renderCategoriesSelect(els.createCategory, appState.categories, { placeholder: 'Select a category...' });
}

// Guard against out-of-order search responses (Integrated Review Slide 8/9)
async function loadTickets() {
  const seq = nextListRequestSeq();
  const res = await api.listTickets(appState.filters);

  if (seq !== appState.latestFetchSeq) {
    return;
  }

  if (res.status === 401) {
    handleSessionExpired();
    return;
  }

  if (!res.ok) {
    showBanner(els.banner, res.data?.message || 'Could not load tickets.', 'error');
    return;
  }

  appState.tickets = res.data.tickets || [];
  appState.summary = res.data.summary || { total: 0, open: 0, inProgress: 0, resolved: 0 };
  renderSummary(appState.summary);
  renderTicketList(
    els.ticketList,
    els.emptyState,
    els.resultsCount,
    appState.tickets,
    appState.user,
    openTicketDetail
  );
}

function handleSessionExpired() {
  setCsrfToken(null);
  resetStateOnLogout();
  if (els.createDialog.open) els.createDialog.close();
  if (els.detailDialog.open) els.detailDialog.close();
  syncAuthView();
  showBanner(els.banner, 'Your session has expired. Please sign in again.', 'info');
}

async function openTicketDetail(ticketId) {
  renderFieldErrors(UPDATE_ERROR_MAP, {});
  els.staffUpdateError.hidden = true;

  const res = await api.getTicket(ticketId);
  if (res.status === 401) {
    handleSessionExpired();
    return;
  }
  if (!res.ok) {
    showBanner(els.banner, res.data?.message || 'Unable to load ticket details.', 'error');
    return;
  }

  appState.selectedTicket = res.data.ticket;
  appState.selectedAuditLog = res.data.auditLog || [];
  renderTicketDetail(appState.selectedTicket, appState.selectedAuditLog, appState.user);
  if (!els.detailDialog.open) {
    els.detailDialog.showModal();
  }
}

async function enterDashboard(user, csrfToken) {
  appState.user = user;
  setCsrfToken(csrfToken);
  syncAuthView();
  await loadCategories();
  await loadTickets();
}

// Event Listeners
document.querySelectorAll('[data-demo-user]').forEach((btn) => {
  btn.addEventListener('click', () => {
    els.loginUsername.value = btn.dataset.demoUser || '';
    els.loginPassword.value = btn.dataset.demoPass || '';
    els.loginError.hidden = true;
    els.loginSubmitBtn.focus();
  });
});

els.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (appState.busy.login) return;

  appState.busy.login = true;
  els.loginSubmitBtn.disabled = true;
  els.loginError.hidden = true;
  showBanner(els.banner, '');

  try {
    const res = await api.login(els.loginUsername.value.trim(), els.loginPassword.value);
    if (!res.ok) {
      els.loginError.textContent = res.data?.message || 'Sign in failed.';
      els.loginError.hidden = false;
      return;
    }
    els.loginForm.reset();
    await enterDashboard(res.data.user, res.data.csrfToken);
    showBanner(els.banner, `Signed in as ${res.data.user.fullName}.`, 'success');
  } finally {
    appState.busy.login = false;
    els.loginSubmitBtn.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', async () => {
  await api.logout();
  setCsrfToken(null);
  resetStateOnLogout();
  els.filterForm.reset();
  syncAuthView();
  showBanner(els.banner, 'You have been signed out.', 'info');
});

// J1: Filter & Search events
let searchDebounceId = null;
els.filterForm.addEventListener('submit', (event) => {
  event.preventDefault();
  appState.filters.q = els.filterSearch.value.trim();
  appState.filters.status = els.filterStatus.value;
  appState.filters.category = els.filterCategory.value;
  loadTickets();
});

els.filterStatus.addEventListener('change', () => {
  appState.filters.status = els.filterStatus.value;
  loadTickets();
});

els.filterCategory.addEventListener('change', () => {
  appState.filters.category = els.filterCategory.value;
  loadTickets();
});

els.filterSearch.addEventListener('input', () => {
  clearTimeout(searchDebounceId);
  searchDebounceId = setTimeout(() => {
    appState.filters.q = els.filterSearch.value.trim();
    loadTickets();
  }, 180);
});

els.clearFiltersBtn.addEventListener('click', () => {
  els.filterForm.reset();
  appState.filters = { q: '', status: 'all', category: 'all' };
  loadTickets();
});

// J2: Create Ticket modal & submit (with double-submit guard)
els.openCreateBtn.addEventListener('click', () => {
  els.createForm.reset();
  renderFieldErrors(CREATE_ERROR_MAP, {});
  els.createGeneralError.hidden = true;
  els.createDialog.showModal();
});

const closeCreateDialog = () => {
  if (els.createDialog.open) els.createDialog.close();
};
els.closeCreateBtn.addEventListener('click', closeCreateDialog);
els.cancelCreateBtn.addEventListener('click', closeCreateDialog);

els.createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (appState.busy.create) return;

  appState.busy.create = true;
  els.submitCreateBtn.disabled = true;
  renderFieldErrors(CREATE_ERROR_MAP, {});
  els.createGeneralError.hidden = true;

  try {
    const formData = new FormData(els.createForm);
    const payload = {
      title: String(formData.get('title') || ''),
      category: String(formData.get('category') || ''),
      location: String(formData.get('location') || ''),
      description: String(formData.get('description') || '')
    };

    const res = await api.createTicket(payload);
    if (res.status === 401) {
      handleSessionExpired();
      return;
    }

    if (!res.ok) {
      if (res.data?.fieldErrors) {
        renderFieldErrors(CREATE_ERROR_MAP, res.data.fieldErrors);
      }
      els.createGeneralError.textContent = res.data?.message || 'Could not submit ticket.';
      els.createGeneralError.hidden = false;
      return;
    }

    els.createDialog.close();
    els.createForm.reset();
    showBanner(
      els.banner,
      `Ticket #${res.data.ticket.id} created with status "${res.data.ticket.status}".`,
      'success'
    );
    await loadTickets();
  } finally {
    appState.busy.create = false;
    els.submitCreateBtn.disabled = false;
  }
});

// J3: Staff Detail Update & Delete
els.closeDetailBtn.addEventListener('click', () => {
  if (els.detailDialog.open) els.detailDialog.close();
});

els.staffUpdateForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (appState.busy.update || !appState.selectedTicket) return;

  appState.busy.update = true;
  els.saveUpdateBtn.disabled = true;
  renderFieldErrors(UPDATE_ERROR_MAP, {});
  els.staffUpdateError.hidden = true;

  try {
    const ticketId = appState.selectedTicket.id;
    const res = await api.updateTicket(ticketId, {
      status: els.updateStatus.value,
      resolutionNote: els.updateNote.value
    });

    if (res.status === 401) {
      handleSessionExpired();
      return;
    }

    if (!res.ok) {
      if (res.data?.fieldErrors) {
        renderFieldErrors(UPDATE_ERROR_MAP, res.data.fieldErrors);
      }
      els.staffUpdateError.textContent = res.data?.message || 'Status update failed.';
      els.staffUpdateError.hidden = false;
      return;
    }

    appState.selectedTicket = res.data.ticket;
    appState.selectedAuditLog = res.data.auditLog || [];
    renderTicketDetail(appState.selectedTicket, appState.selectedAuditLog, appState.user);
    showBanner(
      els.banner,
      `Ticket #${ticketId} updated to "${res.data.ticket.status}".`,
      'success'
    );
    await loadTickets();
  } finally {
    appState.busy.update = false;
    els.saveUpdateBtn.disabled = false;
  }
});

els.deleteTicketBtn.addEventListener('click', async () => {
  if (appState.busy.delete || !appState.selectedTicket) return;
  const ticketId = appState.selectedTicket.id;
  const confirmed = window.confirm(
    `Delete Ticket #${ticketId} ("${appState.selectedTicket.title}") as duplicate or invalid?`
  );
  if (!confirmed) return;

  appState.busy.delete = true;
  els.deleteTicketBtn.disabled = true;

  try {
    const res = await api.deleteTicket(ticketId, 'Removed by IT staff via dashboard');
    if (res.status === 401) {
      handleSessionExpired();
      return;
    }
    if (!res.ok) {
      els.staffUpdateError.textContent = res.data?.message || 'Delete failed.';
      els.staffUpdateError.hidden = false;
      return;
    }

    els.detailDialog.close();
    appState.selectedTicket = null;
    showBanner(els.banner, `Ticket #${ticketId} was permanently deleted.`, 'info');
    await loadTickets();
  } finally {
    appState.busy.delete = false;
    els.deleteTicketBtn.disabled = false;
  }
});

// Boot: restore existing session if valid cookie exists
async function init() {
  const me = await api.me();
  if (me.ok && me.data?.user) {
    await enterDashboard(me.data.user, me.data.csrfToken);
  } else {
    syncAuthView();
  }
}

init();
