/**
 * Server HTTP Lokal — Arsitektur MVC (Dual-Mode: Supabase PostGIS Cloud / SQLite Lokal)
 * Proyek Akhir SIG Kelompok IK-05 — WebGIS Prioritas Pembangunan Embung Provinsi Lampung
 *
 * Arsitektur:
 *  - View       : public/ (HTML, CSS, Leaflet.js + Frontend MVC)
 *  - Router     : backend/routes/apiRouter.js
 *  - Controller : backend/controllers/*
 *  - Model      : backend/models/*
 *  - Config     : backend/config/*
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const { loadLocalEnv, getSupabaseConfig } = require('./config/env.js');
const { getSqliteDb, getDbPath } = require('./config/sqliteClient.js');
const { handleApiRequest } = require('./routes/apiRouter.js');

const ROOT_DIR = path.resolve(__dirname, '..');
loadLocalEnv(ROOT_DIR);
const SUPABASE_CFG = getSupabaseConfig();

if (!SUPABASE_CFG.enabled) {
  getSqliteDb();
}

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
};

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (urlObj.pathname.startsWith('/api/')) {
    await handleApiRequest(req, res, urlObj);
    return;
  }

  const relPath = urlObj.pathname === '/' ? 'index.html' : decodeURIComponent(urlObj.pathname).replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, relPath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log('======================================================================');
  console.log('WebGIS Prioritas Pembangunan Embung Provinsi Lampung (Kelompok IK-05)');
  console.log('Arsitektur     : MVC (backend/config, models, controllers, routes)');
  console.log(`URL Aplikasi   : http://localhost:${PORT}`);
  console.log(`Mode Database  : ${SUPABASE_CFG.enabled ? `Supabase PostGIS Cloud (${SUPABASE_CFG.url})` : `SQLite Lokal (${getDbPath()})`}`);
  console.log(`API Health     : http://localhost:${PORT}/api/health`);
  console.log('======================================================================');
});
