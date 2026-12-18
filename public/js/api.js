// Fetch API adapter with same-origin cookies and session-bound CSRF headers (Lecture 11).

let csrfToken = null;

export function setCsrfToken(token) {
  csrfToken = token || null;
}

export async function apiRequest(path, { method = 'GET', body = undefined } = {}) {
  const headers = { Accept: 'application/json' };
  const upperMethod = method.toUpperCase();

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(upperMethod) && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  const response = await fetch(path, {
    method: upperMethod,
    credentials: 'same-origin',
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  if (response.status === 204) {
    return { ok: true, status: 204, data: null };
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = { ok: false, message: 'Server returned an unexpected response.' };
  }

  return { ok: response.ok, status: response.status, data };
}

export const api = {
  me: () => apiRequest('/api/auth/me'),
  login: (username, password) =>
    apiRequest('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => apiRequest('/api/auth/logout', { method: 'POST' }),
  categories: () => apiRequest('/api/categories'),
  listTickets: ({ q = '', status = 'all', category = 'all' } = {}) => {
    const params = new URLSearchParams();
    if (status && status !== 'all') params.set('status', status);
    if (category && category !== 'all') params.set('category', category);
    if (q && q.trim()) params.set('q', q.trim());
    const qs = params.toString();
    return apiRequest(qs ? `/api/tickets?${qs}` : '/api/tickets');
  },
  getTicket: (id) => apiRequest(`/api/tickets/${encodeURIComponent(id)}`),
  createTicket: (payload) => apiRequest('/api/tickets', { method: 'POST', body: payload }),
  updateTicket: (id, payload) =>
    apiRequest(`/api/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  deleteTicket: (id, reason) =>
    apiRequest(`/api/tickets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: reason ? { reason } : {}
    })
};
