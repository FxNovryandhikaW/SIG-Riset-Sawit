/**
 * Model: Kueri Spasial (Buffer, Point-in-Polygon & Within-Kabupaten)
 * - Mode Cloud (Supabase): menjalankan fungsi RPC PostGIS asli (ST_Contains, ST_DWithin, ST_Distance)
 * - Mode Lokal (SQLite)  : menjalankan algoritma Haversine & Ray-Casting pada geometri SQLite
 */

'use strict';

const { isSupabaseMode } = require('../config/env.js');
const { sbFetch } = require('../config/supabaseClient.js');
const sqliteClient = require('../config/sqliteClient.js');

// --- Fungsi Geometri Murni (untuk fallback SQLite lokal) ---
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInGeometry(lon, lat, geom) {
  if (!geom) return false;
  const pt = [lon, lat];
  if (geom.type === 'Polygon') {
    if (!pointInRing(pt, geom.coordinates[0])) return false;
    for (let i = 1; i < geom.coordinates.length; i++) {
      if (pointInRing(pt, geom.coordinates[i])) return false;
    }
    return true;
  }
  if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      if (pointInRing(pt, poly[0])) {
        let inHole = false;
        for (let i = 1; i < poly.length; i++) {
          if (pointInRing(pt, poly[i])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
  }
  return false;
}

function minDistanceToLineGeomKm(lat, lon, geom) {
  let minD = Infinity;
  const checkLine = (coords) => {
    for (let i = 0; i < coords.length; i++) {
      const d = haversineKm(lat, lon, coords[i][1], coords[i][0]);
      if (d < minD) minD = d;
    }
  };
  if (geom.type === 'LineString') checkLine(geom.coordinates);
  else if (geom.type === 'MultiLineString') {
    for (const line of geom.coordinates) checkLine(line);
  }
  return minD;
}

function detectKabupatenPIPSqlite(lon, lat) {
  const kabPolys = sqliteClient.getKabPolygons();
  for (const k of kabPolys) {
    if (pointInGeometry(lon, lat, k.geometry)) {
      return {
        inside_lampung: true,
        pcode: k.pcode,
        kabupaten: k.kabupaten,
        rerata_skor_wo: k.rerata_skor_wo,
        spi3_sep_2026: k.spi3_sep_2026,
      };
    }
  }
  return {
    inside_lampung: false,
    pcode: null,
    kabupaten: 'Di luar batas Provinsi Lampung',
    rerata_skor_wo: null,
    spi3_sep_2026: null,
  };
}

function computeWithinCountsSqlite() {
  const db = sqliteClient.getSqliteDb();
  const kabPolys = sqliteClient.getKabPolygons();
  const pts = db.prepare('SELECT id, nama_lokasi, nilai_skor, prioritas, lat_wgs84, lon_wgs84 FROM titik_embung').all();
  const counts = new Map();
  const idsByKab = new Map();
  for (const k of kabPolys) {
    counts.set(k.pcode, 0);
    idsByKab.set(k.pcode, []);
  }
  let outsideCount = 0;
  for (const p of pts) {
    const det = detectKabupatenPIPSqlite(p.lon_wgs84, p.lat_wgs84);
    if (det.inside_lampung && counts.has(det.pcode)) {
      counts.set(det.pcode, counts.get(det.pcode) + 1);
      idsByKab.get(det.pcode).push({
        id: p.id,
        nama_lokasi: p.nama_lokasi,
        nilai_skor: p.nilai_skor,
        prioritas: p.prioritas,
      });
    } else {
      outsideCount++;
    }
  }
  return { counts, idsByKab, totalPoints: pts.length, outsideCount };
}

// --- API Model Publik ---
async function detectPointInPolygon(lon, lat) {
  if (isSupabaseMode()) {
    const { data } = await sbFetch('rpc/spatial_pip_lampung', {
      method: 'POST',
      body: { p_lon: lon, p_lat: lat },
    });
    return data;
  }
  return detectKabupatenPIPSqlite(lon, lat);
}

async function getWithinKabupaten() {
  if (isSupabaseMode()) {
    const { data } = await sbFetch('rpc/spatial_within_kabupaten', { method: 'POST', body: {} });
    return data;
  }

  const db = sqliteClient.getSqliteDb();
  const pip = computeWithinCountsSqlite();
  const kabs = db
    .prepare('SELECT pcode, kabupaten, rerata_skor_wo, luas_sangat_tinggi_km2, spi3_sep_2026 FROM kabupaten_lampung ORDER BY pcode')
    .all();

  const hasil = kabs
    .map((k) => ({
      pcode: k.pcode,
      kabupaten: k.kabupaten,
      rerata_skor_wo: k.rerata_skor_wo,
      luas_sangat_tinggi_km2: k.luas_sangat_tinggi_km2,
      spi3_sep_2026: k.spi3_sep_2026,
      jumlah_embung_pip: pip.counts.get(k.pcode) || 0,
      daftar_embung: pip.idsByKab.get(k.pcode) || [],
    }))
    .sort((a, b) => b.jumlah_embung_pip - a.jumlah_embung_pip || b.rerata_skor_wo - a.rerata_skor_wo);

  return {
    metode: 'Ray-Casting Point-in-Polygon (titik_embung dalam poligon kabupaten_lampung SQLite)',
    total_titik_embung: pip.totalPoints,
    di_luar_batas_lampung: pip.outsideCount,
    per_kabupaten: hasil,
  };
}

async function queryBuffer(lat, lon, radiusKm) {
  if (isSupabaseMode()) {
    const { data } = await sbFetch('rpc/spatial_buffer_lampung', {
      method: 'POST',
      body: { p_lat: lat, p_lon: lon, p_radius_km: radiusKm },
    });
    return data;
  }

  const db = sqliteClient.getSqliteDb();
  const locationPip = detectKabupatenPIPSqlite(lon, lat);

  const embRows = db.prepare('SELECT * FROM titik_embung').all();
  const embungInRadius = [];
  for (const e of embRows) {
    const d = haversineKm(lat, lon, e.lat_wgs84, e.lon_wgs84);
    if (d <= radiusKm) {
      embungInRadius.push({
        id: e.id,
        nama_lokasi: e.nama_lokasi,
        kabupaten: e.kabupaten,
        nilai_skor: e.nilai_skor,
        prioritas: e.prioritas,
        elevasi_m: e.elevasi_m,
        lat_wgs84: e.lat_wgs84,
        lon_wgs84: e.lon_wgs84,
        jarak_km: Number(d.toFixed(2)),
      });
    }
  }
  embungInRadius.sort((a, b) => a.jarak_km - b.jarak_km);

  const bdgRows = db.prepare('SELECT * FROM titik_bendung').all();
  const bendungInRadius = [];
  for (const b of bdgRows) {
    const d = haversineKm(lat, lon, b.lat_wgs84, b.lon_wgs84);
    if (d <= radiusKm) {
      bendungInRadius.push({
        kode: b.kode,
        nama_bendung: b.nama_bendung,
        jenis: b.jenis,
        kabupaten: b.kabupaten,
        nama_das: b.nama_das,
        jarak_km: Number(d.toFixed(2)),
      });
    }
  }
  bendungInRadius.sort((a, b) => a.jarak_km - b.jarak_km);

  const dLat = radiusKm / 111.0;
  const dLon = radiusKm / (111.0 * Math.cos((lat * Math.PI) / 180));
  const rivCandidates = db
    .prepare('SELECT id, nama, tipe, panjang_km, geom_json FROM jaringan_sungai WHERE max_lon >= ? AND min_lon <= ? AND max_lat >= ? AND min_lat <= ?')
    .all(lon - dLon, lon + dLon, lat - dLat, lat + dLat);

  let sungaiCount = 0;
  let sungaiTotalKm = 0;
  let nearestSungai = null;
  for (const r of rivCandidates) {
    const geom = JSON.parse(r.geom_json);
    const d = minDistanceToLineGeomKm(lat, lon, geom);
    if (d <= radiusKm) {
      sungaiCount++;
      sungaiTotalKm += Number(r.panjang_km || 0);
      if (!nearestSungai || d < nearestSungai.jarak_km) {
        nearestSungai = {
          nama: r.nama || `Sungai OSM #${r.id}`,
          tipe: r.tipe,
          jarak_km: Number(d.toFixed(2)),
        };
      }
    }
  }

  return {
    query: { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)), radius_km: radiusKm },
    lokasi_wilayah: locationPip,
    ringkasan: {
      jumlah_embung_dalam_radius: embungInRadius.length,
      jumlah_bendung_dalam_radius: bendungInRadius.length,
      rerata_skor_embung: embungInRadius.length
        ? Number((embungInRadius.reduce((a, b) => a + b.nilai_skor, 0) / embungInRadius.length).toFixed(2))
        : null,
      jumlah_segmen_sungai: sungaiCount,
      total_panjang_sungai_km: Number(sungaiTotalKm.toFixed(2)),
      sungai_terdekat: nearestSungai,
    },
    embung_terdekat: embungInRadius,
    bendung_terdekat: bendungInRadius,
  };
}

module.exports = {
  detectPointInPolygon,
  getWithinKabupaten,
  queryBuffer,
  computeWithinCountsSqlite,
};
