import { randomBytes } from 'node:crypto';
import { sha256Hex } from '../security/security.js';

/**
 * Supabase Postgres repository & session store adapter.
 * Communicates with the authenticated Supabase Edge Function (`servicehub-db`),
 * which holds `service_role` access to the locked-down RLS Postgres tables.
 */
export function createSupabaseRepository({ bridgeUrl, bridgeSecret }) {
  if (!bridgeUrl || !bridgeSecret) {
    throw new Error('SERVICEHUB_DB_BRIDGE_URL and SERVICEHUB_DB_BRIDGE_SECRET are required for Supabase mode.');
  }

  async function callBridge(action, payload = {}) {
    const res = await fetch(bridgeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-servicehub-key': bridgeSecret
      },
      body: JSON.stringify({ action, payload })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Supabase bridge failed (${res.status})`);
    }
    return data.result;
  }

  return {
    backend: 'supabase-postgres',
    async transaction(work) {
      return await work();
    },
    findUserByUsername: (username) => callBridge('findUserByUsername', { username }),
    listCategories: () => callBridge('listCategories'),
    categoryExists: (code) => callBridge('categoryExists', { code }),
    getTicketById: (id) => callBridge('getTicketById', { id }),
    listTickets: (filters = {}) => callBridge('listTickets', filters),
    getSummary: (filters = {}) => callBridge('getSummary', filters),
    createTicket: (data) => callBridge('createTicket', data),
    updateTicketStatus: (data) => callBridge('updateTicketStatus', data),
    deleteTicket: (data) => callBridge('deleteTicket', data),
    getAuditLog: (ticketId) => callBridge('getAuditLog', { ticketId }),
    createSessionStore({ ttlMs = 15 * 60 * 1000 } = {}) {
      return {
        ttlMs,
        async create(actor, previousToken = null) {
          const token = randomBytes(32).toString('hex');
          const csrfToken = randomBytes(32).toString('hex');
          const expiresAt = Date.now() + ttlMs;
          await callBridge('sessionCreate', {
            tokenHash: sha256Hex(token),
            previousTokenHash: previousToken ? sha256Hex(previousToken) : null,
            userId: actor.id,
            csrfToken,
            expiresAt
          });
          return { token, csrfToken, expiresAt };
        },
        async get(token) {
          if (!token || typeof token !== 'string') return null;
          return await callBridge('sessionGet', { tokenHash: sha256Hex(token) });
        },
        async revoke(token) {
          if (!token || typeof token !== 'string') return;
          await callBridge('sessionRevoke', { tokenHash: sha256Hex(token) });
        }
      };
    },
    close: () => {}
  };
}
