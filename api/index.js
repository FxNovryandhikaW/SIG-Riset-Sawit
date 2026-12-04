/**
 * Vercel Serverless Entry Point (/api/*) — Arsitektur MVC
 * Meneruskan seluruh permintaan /api/* ke Router MVC -> Controller -> Model (Supabase PostGIS).
 */

'use strict';

const { isSupabaseMode } = require('../backend/config/env.js');
const { sendJson } = require('../backend/config/http.js');
const { handleApiRequest } = require('../backend/routes/apiRouter.js');

module.exports = async function handler(req, res) {
  try {
    if (!isSupabaseMode()) {
      return sendJson(res, 503, {
        error: 'Environment Variables SUPABASE_URL dan SUPABASE_KEY belum diatur di Vercel Project Settings.',
      });
    }

    const rawUrl = req.headers['x-vercel-original-url'] || req.url || '/api/health';
    const urlObj = new URL(rawUrl, `https://${req.headers.host || 'localhost'}`);
    const rewrittenPath = urlObj.searchParams.get('__path');
    if (rewrittenPath !== null) {
      urlObj.searchParams.delete('__path');
      urlObj.pathname = `/api/${rewrittenPath.replace(/^\/+/, '')}`;
    }

    await handleApiRequest(req, res, urlObj);
  } catch (err) {
    console.error('[VERCEL API ERROR]', err);
    sendJson(res, 500, {
      error: 'Gagal berkomunikasi dengan database Supabase PostGIS.',
      detail: err.message,
    });
  }
};
