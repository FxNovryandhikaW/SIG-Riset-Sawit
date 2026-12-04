/**
 * Model: Layer Peta Dasar & Status Kesehatan Database
 * (Kabupaten, Poligon Prioritas, Jaringan Sungai, Bendung Eksisting & Health Check)
 */

'use strict';

const path = require('path');
const { isSupabaseMode } = require('../config/env.js');
const { sbFetch } = require('../config/supabaseClient.js');
const sqliteClient = require('../config/sqliteClient.js');
const SpatialModel = require('./spatialModel.js');

async function getHealthSummary() {
  if (isSupabaseMode()) {
    const [kab, emb, bdg, riv, gam, per] = await Promise.all([
      sbFetch('kabupaten_lampung?select=pcode&limit=1', { prefer: 'count=exact' }),
      sbFetch('titik_embung?select=id&limit=1', { prefer: 'count=exact' }),
      sbFetch('titik_bendung?select=id&limit=1', { prefer: 'count=exact' }),
      sbFetch('jaringan_sungai?select=id&limit=1', { prefer: 'count=exact' }),
      sbFetch('gamma_params?select=pcode&limit=1', { prefer: 'count=exact' }),
      sbFetch('spi_bulanan?select=period_id&limit=5000'),
    ]);
    const uniqPeriods = new Set((per.data || []).map((r) => r.period_id)).size;
    return {
      status: 'ok',
      engine: 'Supabase PostgreSQL + PostGIS',
      db_file: 'Cloud PostGIS',
      architecture: 'MVC',
      crs_analisis: 'EPSG:32748',
      crs_web: 'EPSG:4326',
      counts: {
        kabupaten: kab.totalCount ?? 0,
        titik_embung: emb.totalCount ?? 0,
        titik_bendung: bdg.totalCount ?? 0,
        jaringan_sungai: riv.totalCount ?? 0,
        periode_spi: uniqPeriods,
        gamma_params: gam.totalCount ?? 0,
      },
    };
  }

  const db = sqliteClient.getSqliteDb();
  return {
    status: 'ok',
    engine: 'SQLite (node:sqlite)',
    db_file: path.basename(sqliteClient.getDbPath()),
    architecture: 'MVC',
    crs_analisis: 'EPSG:32748',
    crs_web: 'EPSG:4326',
    counts: {
      kabupaten: db.prepare('SELECT COUNT(*) AS c FROM kabupaten_lampung').get().c,
      titik_embung: db.prepare('SELECT COUNT(*) AS c FROM titik_embung').get().c,
      titik_bendung: db.prepare('SELECT COUNT(*) AS c FROM titik_bendung').get().c,
      jaringan_sungai: db.prepare('SELECT COUNT(*) AS c FROM jaringan_sungai').get().c,
      periode_spi: db.prepare('SELECT COUNT(DISTINCT period_id) AS c FROM spi_bulanan').get().c,
      gamma_params: db.prepare('SELECT COUNT(*) AS c FROM gamma_params').get().c,
    },
  };
}

async function getKabupatenGeoJson() {
  if (isSupabaseMode()) {
    const { data } = await sbFetch('rpc/get_kabupaten_geojson', { method: 'POST', body: {} });
    return data;
  }

  const db = sqliteClient.getSqliteDb();
  const rows = db.prepare('SELECT * FROM kabupaten_lampung ORDER BY peringkat_baseline ASC').all();
  const pip = SpatialModel.computeWithinCountsSqlite();
  const features = rows.map((r) => {
    const { geom_json, ...props } = r;
    return {
      type: 'Feature',
      properties: {
        ...props,
        peringkat: r.peringkat_baseline,
        jumlah_embung_pip: pip.counts.get(r.pcode) || 0,
      },
      geometry: JSON.parse(geom_json),
    };
  });
  return { type: 'FeatureCollection', source: 'sqlite:kabupaten_lampung', features };
}

async function getPrioritasGeoJson() {
  if (isSupabaseMode()) {
    const { data } = await sbFetch('rpc/get_prioritas_geojson', { method: 'POST', body: {} });
    return data;
  }

  const db = sqliteClient.getSqliteDb();
  const rows = db.prepare('SELECT * FROM prioritas_poligon ORDER BY kelas_id DESC').all();
  const features = rows.map((r) => ({
    type: 'Feature',
    properties: { kelas_id: r.kelas_id, prioritas: r.prioritas, luas_km2: r.luas_km2 },
    geometry: JSON.parse(r.geom_json),
  }));
  return { type: 'FeatureCollection', source: 'sqlite:prioritas_poligon', features };
}

async function getSungaiGeoJson() {
  if (isSupabaseMode()) {
    const { data } = await sbFetch('rpc/get_sungai_geojson', { method: 'POST', body: {} });
    return data;
  }

  const db = sqliteClient.getSqliteDb();
  const rows = db.prepare('SELECT id, nama, tipe, panjang_km, geom_json FROM jaringan_sungai').all();
  const features = rows.map((r) => ({
    type: 'Feature',
    properties: { id: r.id, nama: r.nama, tipe: r.tipe, panjang_km: r.panjang_km },
    geometry: JSON.parse(r.geom_json),
  }));
  return { type: 'FeatureCollection', source: 'sqlite:jaringan_sungai', features };
}

async function getBendungGeoJson() {
  if (isSupabaseMode()) {
    const { data } = await sbFetch(
      'titik_bendung?select=id,kode,nama_bendung,jenis,kabupaten,pcode,nama_das,status,fungsi,lat_wgs84,lon_wgs84&order=kode.asc'
    );
    const features = (data || []).map((r) => ({
      type: 'Feature',
      properties: { ...r },
      geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
    }));
    return { type: 'FeatureCollection', source: 'supabase-postgis:titik_bendung', features };
  }

  const db = sqliteClient.getSqliteDb();
  const rows = db.prepare('SELECT * FROM titik_bendung ORDER BY kode ASC').all();
  const features = rows.map((r) => ({
    type: 'Feature',
    properties: { ...r },
    geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
  }));
  return { type: 'FeatureCollection', source: 'sqlite:titik_bendung', features };
}

async function getKabupatenNameByPcode(pcode) {
  if (!pcode) return null;
  if (isSupabaseMode()) {
    const { data } = await sbFetch(`kabupaten_lampung?select=kabupaten&pcode=eq.${encodeURIComponent(pcode)}&limit=1`);
    return data && data[0] ? data[0].kabupaten : null;
  }
  const db = sqliteClient.getSqliteDb();
  const row = db.prepare('SELECT kabupaten FROM kabupaten_lampung WHERE pcode = ?').get(pcode);
  return row ? row.kabupaten : null;
}

module.exports = {
  getHealthSummary,
  getKabupatenGeoJson,
  getPrioritasGeoJson,
  getSungaiGeoJson,
  getBendungGeoJson,
  getKabupatenNameByPcode,
};
