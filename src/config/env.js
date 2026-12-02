/**
 * Config: Environment & Deteksi Mode Database (Supabase PostGIS Cloud vs SQLite Lokal)
 * Proyek Akhir SIG Kelompok IK-05 — WebGIS Prioritas Embung Provinsi Lampung
 */

'use strict';

const fs = require('fs');
const path = require('path');

let envLoaded = false;

function loadLocalEnv(rootDir) {
  if (envLoaded) return;
  envLoaded = true;
  const envPath = path.join(rootDir || path.resolve(__dirname, '../..'), '.env');
  if (!fs.existsSync(envPath)) return;

  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return { url, key, enabled: Boolean(url && key) };
}

function isSupabaseMode() {
  return getSupabaseConfig().enabled;
}

module.exports = {
  loadLocalEnv,
  getSupabaseConfig,
  isSupabaseMode,
};
