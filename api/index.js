import { createSupabaseRepository } from '../src/db/supabaseRepository.js';
import { createApp } from '../src/app.js';

let cachedApp = null;

function getApp() {
  if (cachedApp) return cachedApp;

  const bridgeUrl = process.env.SERVICEHUB_DB_BRIDGE_URL;
  const bridgeSecret = process.env.SERVICEHUB_DB_BRIDGE_SECRET;

  const repo = createSupabaseRepository({ bridgeUrl, bridgeSecret });
  const sessions = repo.createSessionStore();
  cachedApp = createApp({
    repo,
    sessions,
    cookieSecure: process.env.VERCEL === '1' || process.env.COOKIE_SECURE === 'true'
  });
  return cachedApp;
}

export default function handler(req, res) {
  return getApp()(req, res);
}
