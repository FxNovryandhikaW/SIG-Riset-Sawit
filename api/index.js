/**
 * Vercel Serverless Entry Point untuk seluruh endpoint /api/*
 * Menghubungkan frontend WebGIS di Vercel langsung ke Database Supabase (PostgreSQL + PostGIS).
 */

'use strict';

const { getSupabaseConfig, handleSupabaseApi, sendJson } = require('./_supabase-handler.js');

module.exports = async function handler(req, res) {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled) {
      return sendJson(res, 503, {
        error: 'Environment Variables SUPABASE_URL dan SUPABASE_KEY belum diatur di Vercel Project Settings.',
      });
    }

    // Rekonstruksi URL lengkap yang kompatibel dengan Vercel Rewrites (?__path=$1 maupun header)
    const rawUrl = req.headers['x-vercel-original-url'] || req.url || '/api/health';
    const urlObj = new URL(rawUrl, `https://${req.headers.host || 'localhost'}`);
    const rewrittenPath = urlObj.searchParams.get('__path');
    if (rewrittenPath !== null) {
      urlObj.searchParams.delete('__path');
      urlObj.pathname = `/api/${rewrittenPath.replace(/^\/+/, '')}`;
    }
    await handleSupabaseApi(req, res, urlObj);
  } catch (err) {
    console.error('[VERCEL API ERROR]', err);
    sendJson(res, 500, {
      error: 'Gagal berkomunikasi dengan database Supabase PostGIS.',
      detail: err.message,
    });
  }
};
