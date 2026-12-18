// Explicit client application state (Lecture 04/05 + Integrated Review).

export const appState = {
  user: null,
  categories: [],
  tickets: [],
  summary: { total: 0, open: 0, inProgress: 0, resolved: 0 },
  filters: {
    q: '',
    status: 'all',
    category: 'all'
  },
  selectedTicket: null,
  selectedAuditLog: [],
  latestFetchSeq: 0,
  busy: {
    login: false,
    create: false,
    update: false,
    delete: false
  }
};

export function nextListRequestSeq() {
  appState.latestFetchSeq += 1;
  return appState.latestFetchSeq;
}

export function resetStateOnLogout() {
  appState.user = null;
  appState.tickets = [];
  appState.summary = { total: 0, open: 0, inProgress: 0, resolved: 0 };
  appState.filters = { q: '', status: 'all', category: 'all' };
  appState.selectedTicket = null;
  appState.selectedAuditLog = [];
}
