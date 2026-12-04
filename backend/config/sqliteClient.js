/**
 * Config: Klien Database SQLite Lokal (Lazy-loaded node:sqlite)
 * Hanya dimuat ketika aplikasi berjalan lokal tanpa kredensial Supabase Cloud.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '../..');
const DB_DIR = path.join(ROOT_DIR, 'database');
const DB_PATH = process.env.DB_PATH || path.join(DB_DIR, 'embung_lampung.db');
const INIT_SQL_PATH = path.join(DB_DIR, 'init_database.sql');

let dbInstance = null;
let kabPolygonsCache = null;

function getSqliteDb() {
  if (dbInstance) return dbInstance;

  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');

  const tbl = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='titik_bendung'")
    .get();
  const hasRows = tbl
    ? db.prepare('SELECT COUNT(*) AS c FROM kabupaten_lampung').get().c > 0
    : false;

  if (!hasRows) {
    if (!fs.existsSync(INIT_SQL_PATH)) {
      throw new Error(`File SQL seed tidak ditemukan: ${INIT_SQL_PATH}`);
    }
    console.log('[DB] Menginisialisasi SQLite dari database/init_database.sql ...');
    const sql = fs.readFileSync(INIT_SQL_PATH, 'utf8');
    db.exec(sql);
    console.log('[DB] Bootstrap SQLite selesai:', DB_PATH);
  }

  dbInstance = db;
  return dbInstance;
}

function getKabPolygons() {
  if (kabPolygonsCache) return kabPolygonsCache;
  const db = getSqliteDb();
  const rows = db
    .prepare('SELECT pcode, kabupaten, rerata_skor_wo, spi3_sep_2026, geom_json FROM kabupaten_lampung ORDER BY pcode')
    .all();
  kabPolygonsCache = rows.map((r) => ({
    pcode: r.pcode,
    kabupaten: r.kabupaten,
    rerata_skor_wo: r.rerata_skor_wo,
    spi3_sep_2026: r.spi3_sep_2026,
    geometry: JSON.parse(r.geom_json),
  }));
  return kabPolygonsCache;
}

function getDbPath() {
  return DB_PATH;
}

module.exports = {
  getSqliteDb,
  getKabPolygons,
  getDbPath,
};
