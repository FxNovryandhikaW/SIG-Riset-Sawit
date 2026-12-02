/**
 * Config: Klien Supabase PostgREST & PostGIS RPC (Node.js native fetch, 0 dependencies)
 * Kompatibel otomatis dengan kunci baru Supabase (sb_publishable_ / sb_secret_)
 * maupun kunci JWT lama (anon / service_role).
 */

'use strict';

const { getSupabaseConfig } = require('./env.js');

async function sbFetch(restPath, { method = 'GET', body = null, prefer = null } = {}) {
  const { url, key, enabled } = getSupabaseConfig();
  if (!enabled) {
    throw new Error('SUPABASE_URL dan SUPABASE_KEY belum dikonfigurasi.');
  }

  const headers = {
    apikey: key,
    Accept: 'application/json',
  };
  if (key.split('.').length === 3) {
    headers.Authorization = `Bearer ${key}`;
  }
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (prefer) headers['Prefer'] = prefer;

  const resp = await fetch(`${url}/rest/v1/${restPath}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  const text = await resp.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_e) {
      data = text;
    }
  }

  if (!resp.ok) {
    const msg = (data && (data.message || data.error || data.hint)) || `Supabase HTTP ${resp.status}`;
    throw new Error(msg);
  }

  const contentRange = resp.headers.get('content-range') || '';
  const totalMatch = contentRange.match(/\/(\d+)$/);
  const totalCount = totalMatch ? Number(totalMatch[1]) : null;
  return { data, totalCount };
}

module.exports = {
  sbFetch,
};
