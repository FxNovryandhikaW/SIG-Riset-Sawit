/**
 * Config: Utilitas HTTP JSON, CORS, Parser Body & Konstanta Domain
 * Dipakai bersama oleh seluruh Controller (Vercel Serverless & Server Lokal).
 */

'use strict';

const MONTH_NAMES = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendOptions(res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end();
}

function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return Promise.resolve(req.body);
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(req.body ? JSON.parse(req.body) : {});
      } catch (_e) {
        return Promise.reject(new Error('Payload JSON tidak valid.'));
      }
    }
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Body terlalu besar (maks 5 MB).'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_e) {
        reject(new Error('Payload JSON tidak valid.'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeKabName(str) {
  return String(str || '')
    .trim()
    .toUpperCase()
    .replace(/^(KABUPATEN|KAB\.|KOTA ADM\.|KOTA)\s+/, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function createHttpError(status, message) {
  const err = new Error(message);
  err.statusCode = status;
  return err;
}

module.exports = {
  MONTH_NAMES,
  sendJson,
  sendOptions,
  readJsonBody,
  normalizeKabName,
  createHttpError,
};
