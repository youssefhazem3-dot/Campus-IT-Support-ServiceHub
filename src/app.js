import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createTicketService } from './services/ticketService.js';
import { createTicketController } from './controllers/ticketController.js';
import {
  createLoginLimiter,
  createSessionStore,
  isAllowedOrigin,
  parseCookies,
  verifyCsrfToken
} from './security/security.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');
const SESSION_COOKIE = 'servicehub_sid';

function formatSessionCookie(token, maxAgeSec, secure) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${maxAgeSec}`
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function formatClearCookie(secure) {
  const parts = [
    `${SESSION_COOKIE}=`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    'Max-Age=0'
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function createApp({
  repo,
  sessions = createSessionStore(),
  loginLimiter = createLoginLimiter(),
  cookieSecure = process.env.COOKIE_SECURE === 'true'
}) {
  const app = express();
  const service = createTicketService(repo);
  const controller = createTicketController(service);

  app.disable('x-powered-by');

  // Defensive security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    );
    next();
  });

  // Strict JSON body parsing with size limit (Lecture 10/11)
  app.use(express.json({ limit: '16kb' }));

  // Attach parsed session (if present and unexpired)
  app.use(async (req, _res, next) => {
    try {
      const cookies = parseCookies(req.headers.cookie || '');
      const token = cookies[SESSION_COOKIE];
      req.sessionToken = token || null;
      req.session = token ? await sessions.get(token) : null;
      return next();
    } catch (err) {
      return next(err);
    }
  });

  function requireAuth(req, res, next) {
    if (!req.session) {
      return res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        message: 'Sign in is required to access this resource.'
      });
    }
    return next();
  }

  function requireCsrf(req, res, next) {
    if (!isAllowedOrigin(req.headers.origin, req.headers.host)) {
      return res.status(403).json({
        ok: false,
        code: 'CSRF_DENIED',
        message: 'Cross-origin write request rejected.'
      });
    }
    const headerToken = req.headers['x-csrf-token'];
    if (!verifyCsrfToken(req.session, headerToken)) {
      return res.status(403).json({
        ok: false,
        code: 'CSRF_DENIED',
        message: 'Missing or invalid CSRF token.'
      });
    }
    return next();
  }

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      database: repo.backend || 'sqlite'
    });
  });

  // Auth endpoints
  app.post('/api/auth/login', async (req, res, next) => {
    try {
      if (!isAllowedOrigin(req.headers.origin, req.headers.host)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_DENIED',
          message: 'Cross-origin login request rejected.'
        });
      }

      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const clientIp = req.ip || '127.0.0.1';

      if (loginLimiter.isLimited(clientIp, username)) {
        return res.status(429).json({
          ok: false,
          code: 'RATE_LIMITED',
          message: 'Too many failed login attempts. Please wait a few minutes and try again.'
        });
      }

      const authResult = await service.authenticate(username, password);
      if (!authResult.ok) {
        loginLimiter.recordFailure(clientIp, username);
        return res.status(401).json(authResult);
      }

      loginLimiter.reset(clientIp, username);
      // Session rotation on login (invalidates any previous session token)
      const created = await sessions.create(authResult.user, req.sessionToken);
      const maxAgeSec = Math.floor(sessions.ttlMs / 1000);
      res.setHeader('Set-Cookie', formatSessionCookie(created.token, maxAgeSec, cookieSecure));
      return res.status(200).json({
        user: authResult.user,
        csrfToken: created.csrfToken
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.status(200).json({
      user: req.session.actor,
      csrfToken: req.session.csrfToken
    });
  });

  app.post('/api/auth/logout', requireAuth, requireCsrf, async (req, res, next) => {
    try {
      await sessions.revoke(req.sessionToken);
      res.setHeader('Set-Cookie', formatClearCookie(cookieSecure));
      return res.status(200).json({ ok: true, message: 'Signed out successfully.' });
    } catch (err) {
      return next(err);
    }
  });

  // Categories metadata
  app.get('/api/categories', requireAuth, controller.listCategories);

  // Ticket REST API (J1, J2, J3, and staff deletion)
  app.get('/api/tickets', requireAuth, controller.listTickets);
  app.get('/api/tickets/:id', requireAuth, controller.getTicket);
  app.post('/api/tickets', requireAuth, requireCsrf, controller.createTicket);
  app.patch('/api/tickets/:id', requireAuth, requireCsrf, controller.updateTicket);
  app.delete('/api/tickets/:id', requireAuth, requireCsrf, controller.deleteTicket);

  // Unknown API routes return clean JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      ok: false,
      code: 'NOT_FOUND',
      message: 'API endpoint not found.'
    });
  });

  // Static frontend assets
  app.use(express.static(PUBLIC_DIR));

  // Controlled error handler (never leaks raw SQL/stack traces)
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the 16 KB limit.'
      });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.'
      });
    }
    if (err?.errcode === 5 || err?.errcode === 6) {
      res.setHeader('Retry-After', '1');
      return res.status(503).json({
        ok: false,
        code: 'DATABASE_BUSY',
        message: 'Database is temporarily busy. Please retry shortly.'
      });
    }
    console.error('[ServiceHub Error]', err?.message || err);
    return res.status(500).json({
      ok: false,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.'
    });
  });

  return app;
}
