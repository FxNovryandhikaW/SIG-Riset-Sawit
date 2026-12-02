/**
 * Model: Titik Potensial Embung (Full CRUD — Supabase PostGIS & SQLite)
 */

'use strict';

const { isSupabaseMode } = require('../config/env.js');
const { sbFetch } = require('../config/supabaseClient.js');
const sqliteClient = require('../config/sqliteClient.js');

const SELECT_COLS =
  'id,nama_lokasi,kabupaten,pcode,nilai_skor,prioritas,elevasi_m,jarak_sungai_m,slope_deg,spi3_sep_2026,lat_wgs84,lon_wgs84,keterangan,sumber_input,created_at,updated_at';

async function getAllGeoJson() {
  if (isSupabaseMode()) {
    const { data } = await sbFetch(`titik_embung?select=${SELECT_COLS}&order=nilai_skor.desc,id.asc&limit=1000`);
    const features = (data || []).map((r) => ({
      type: 'Feature',
      properties: { ...r },
      geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
    }));
    return { type: 'FeatureCollection', source: 'supabase-postgis:titik_embung', features };
  }

  const db = sqliteClient.getSqliteDb();
  const rows = db.prepare('SELECT * FROM titik_embung ORDER BY nilai_skor DESC, id ASC').all();
  const features = rows.map((r) => ({
    type: 'Feature',
    properties: { ...r },
    geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
  }));
  return { type: 'FeatureCollection', source: 'sqlite:titik_embung', features };
}

async function findById(id) {
  if (isSupabaseMode()) {
    const { data } = await sbFetch(`titik_embung?select=${SELECT_COLS}&id=eq.${id}&limit=1`);
    return data && data[0] ? data[0] : null;
  }
  const db = sqliteClient.getSqliteDb();
  return db.prepare('SELECT * FROM titik_embung WHERE id = ?').get(id) || null;
}

async function create(row) {
  if (isSupabaseMode()) {
    const { data } = await sbFetch(`titik_embung?select=${SELECT_COLS}`, {
      method: 'POST',
      body: row,
      prefer: 'return=representation',
    });
    return Array.isArray(data) ? data[0] : data;
  }

  const db = sqliteClient.getSqliteDb();
  const stmt = db.prepare(`
    INSERT INTO titik_embung
    (nama_lokasi, kabupaten, pcode, nilai_skor, prioritas, elevasi_m, jarak_sungai_m, slope_deg, spi3_sep_2026, lat_wgs84, lon_wgs84, keterangan, sumber_input, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `);
  const info = stmt.run(
    row.nama_lokasi,
    row.kabupaten,
    row.pcode,
    row.nilai_skor,
    row.prioritas,
    row.elevasi_m,
    row.jarak_sungai_m,
    row.slope_deg,
    row.spi3_sep_2026,
    row.lat_wgs84,
    row.lon_wgs84,
    row.keterangan,
    row.sumber_input
  );
  return db.prepare('SELECT * FROM titik_embung WHERE id = ?').get(info.lastInsertRowid);
}

async function update(id, patch) {
  if (isSupabaseMode()) {
    const { data } = await sbFetch(`titik_embung?id=eq.${id}&select=${SELECT_COLS}`, {
      method: 'PATCH',
      body: patch,
      prefer: 'return=representation',
    });
    return Array.isArray(data) ? data[0] : data;
  }

  const db = sqliteClient.getSqliteDb();
  db.prepare(`
    UPDATE titik_embung
    SET nama_lokasi = ?, kabupaten = ?, pcode = ?, nilai_skor = ?, prioritas = ?,
        elevasi_m = ?, jarak_sungai_m = ?, slope_deg = ?, lat_wgs84 = ?, lon_wgs84 = ?,
        keterangan = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    patch.nama_lokasi,
    patch.kabupaten,
    patch.pcode,
    patch.nilai_skor,
    patch.prioritas,
    patch.elevasi_m,
    patch.jarak_sungai_m,
    patch.slope_deg,
    patch.lat_wgs84,
    patch.lon_wgs84,
    patch.keterangan,
    id
  );
  return db.prepare('SELECT * FROM titik_embung WHERE id = ?').get(id);
}

async function remove(id) {
  if (isSupabaseMode()) {
    await sbFetch(`titik_embung?id=eq.${id}`, { method: 'DELETE' });
    return;
  }
  const db = sqliteClient.getSqliteDb();
  db.prepare('DELETE FROM titik_embung WHERE id = ?').run(id);
}

module.exports = {
  getAllGeoJson,
  findById,
  create,
  update,
  remove,
};
