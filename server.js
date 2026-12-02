/**
 * Server Backend REST API, Database SQLite (node:sqlite) & Mesin Kueri Spasial
 * Proyek Akhir SIG — Kelompok IK-05 (S1 Ilmu Komputer)
 * Judul: Pemetaan Lokasi Prioritas Pembangunan Embung Provinsi Lampung
 *
 * Fitur Backend (Zero npm dependencies — memakai Node.js >= 22.5 bawaan):
 *  - Auto-bootstrap SQLite (database/embung_lampung.db) dari database/init_database.sql
 *  - 100% data peta (Kabupaten, Poligon Prioritas, Sungai, Titik Embung, Gamma, SPI)
 *    disajikan langsung dari query database SQLite (bukan baca file GeoJSON statis)
 *  - Full CRUD Titik Embung via Web: GET / POST / PUT / DELETE /api/embung
 *  - Full CRUD Periode Simulasi CHIRPS & SPI: GET / POST / DELETE /api/periods
 *  - Kueri Spasial Backend:
 *      1. GET /api/spatial/buffer?lat=&lon=&radius_km=  (Radius/Buffer Haversine)
 *      2. GET /api/spatial/point-in-polygon?lat=&lon=   (Deteksi Kabupaten Ray-Casting)
 *      3. GET /api/spatial/within-kabupaten             (Hitungan Titik per Wilayah PIP)
 *
 * Menjalankan lokal: node PROYEK_EMBUNG/server.js -> http://localhost:3000
 * Siap deploy online di Render.com / Railway (menggunakan PORT & bind 0.0.0.0).
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const SpiMath = require('./07_WebGIS/js/spi-math.js');
const { getSupabaseConfig, handleSupabaseApi } = require('./api/_supabase-handler.js');

// Muat file .env lokal jika tersedia (zero dependencies)
const ENV_PATH = path.join(__dirname, '.env');
if (fs.existsSync(ENV_PATH)) {
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}
const SUPABASE_CFG = getSupabaseConfig();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const WEBGIS_DIR = path.join(ROOT, '07_WebGIS');
const DB_DIR = path.join(ROOT, 'database');
const DB_PATH = process.env.DB_PATH || path.join(DB_DIR, 'embung_lampung.db');
const INIT_SQL_PATH = path.join(DB_DIR, 'init_database.sql');

const MONTH_NAMES = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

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

// ============================================================================
// 1. INISIALISASI DATABASE SQLITE DARI database/init_database.sql
// ============================================================================
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');

function bootstrapDatabase() {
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
}

bootstrapDatabase();

// Cache geometri poligon kabupaten (dibaca dari SQLite) untuk mempercepat kueri PIP
function loadKabPolygonsFromDb() {
  const rows = db.prepare('SELECT pcode, kabupaten, rerata_skor_wo, spi3_sep_2026, geom_json FROM kabupaten_lampung ORDER BY pcode').all();
  return rows.map((r) => ({
    pcode: r.pcode,
    kabupaten: r.kabupaten,
    rerata_skor_wo: r.rerata_skor_wo,
    spi3_sep_2026: r.spi3_sep_2026,
    geometry: JSON.parse(r.geom_json),
  }));
}

const KAB_POLYS = loadKabPolygonsFromDb();

// ============================================================================
// 2. MESIN GEOMETRI SPASIAL (HAVERSINE BUFFER & RAY-CASTING POINT-IN-POLYGON)
// ============================================================================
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

function detectKabupatenPIP(lon, lat) {
  for (const k of KAB_POLYS) {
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

function computeWithinKabupatenCounts() {
  const pts = db.prepare('SELECT id, nama_lokasi, nilai_skor, prioritas, lat_wgs84, lon_wgs84 FROM titik_embung').all();
  const counts = new Map();
  const idsByKab = new Map();
  for (const k of KAB_POLYS) {
    counts.set(k.pcode, 0);
    idsByKab.set(k.pcode, []);
  }
  let outsideCount = 0;
  for (const p of pts) {
    const det = detectKabupatenPIP(p.lon_wgs84, p.lat_wgs84);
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

function normalizeKabName(str) {
  return String(str || '')
    .trim()
    .toUpperCase()
    .replace(/^(KABUPATEN|KAB\.|KOTA ADM\.|KOTA)\s+/, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const NAME_TO_PCODE = new Map();
for (const k of KAB_POLYS) {
  NAME_TO_PCODE.set(normalizeKabName(k.kabupaten), k.pcode);
  NAME_TO_PCODE.set(k.pcode.toUpperCase(), k.pcode);
}
NAME_TO_PCODE.set('TULANGBAWANG', 'ID1808');
NAME_TO_PCODE.set('BANDAR LAMPUNG', 'ID1871');
NAME_TO_PCODE.set('METRO', 'ID1872');
NAME_TO_PCODE.set('TUBABA', 'ID1812');

// ============================================================================
// 3. HELPER HTTP & VALIDASI JSON
// ============================================================================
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

function readJsonBody(req) {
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

// ============================================================================
// 4. HANDLER API (DATABASE SQLITE + CRUD + KUERI SPASIAL)
// ============================================================================
async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  // --- GET /api/health ---
  if (method === 'GET' && pathname === '/api/health') {
    const nKab = db.prepare('SELECT COUNT(*) AS c FROM kabupaten_lampung').get().c;
    const nEmb = db.prepare('SELECT COUNT(*) AS c FROM titik_embung').get().c;
    const nBdg = db.prepare('SELECT COUNT(*) AS c FROM titik_bendung').get().c;
    const nRiv = db.prepare('SELECT COUNT(*) AS c FROM jaringan_sungai').get().c;
    const nPer = db.prepare('SELECT COUNT(DISTINCT period_id) AS c FROM spi_bulanan').get().c;
    const nGam = db.prepare('SELECT COUNT(*) AS c FROM gamma_params').get().c;
    return sendJson(res, 200, {
      status: 'ok',
      engine: 'SQLite (node:sqlite)',
      db_file: path.basename(DB_PATH),
      crs_analisis: 'EPSG:32748',
      crs_web: 'EPSG:4326',
      counts: {
        kabupaten: nKab,
        titik_embung: nEmb,
        titik_bendung: nBdg,
        jaringan_sungai: nRiv,
        periode_spi: nPer,
        gamma_params: nGam,
      },
    });
  }

  // --- GET /api/kabupaten (GeoJSON langsung dari SQLite + live Point-in-Polygon count) ---
  if (method === 'GET' && pathname === '/api/kabupaten') {
    const rows = db.prepare('SELECT * FROM kabupaten_lampung ORDER BY peringkat_baseline ASC').all();
    const pip = computeWithinKabupatenCounts();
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
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'sqlite:kabupaten_lampung', features });
  }

  // --- GET /api/prioritas (GeoJSON poligon 4 kelas langsung dari SQLite) ---
  if (method === 'GET' && pathname === '/api/prioritas') {
    const rows = db.prepare('SELECT * FROM prioritas_poligon ORDER BY kelas_id DESC').all();
    const features = rows.map((r) => ({
      type: 'Feature',
      properties: { kelas_id: r.kelas_id, prioritas: r.prioritas, luas_km2: r.luas_km2 },
      geometry: JSON.parse(r.geom_json),
    }));
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'sqlite:prioritas_poligon', features });
  }

  // --- GET /api/sungai (GeoJSON jaringan sungai langsung dari SQLite) ---
  if (method === 'GET' && pathname === '/api/sungai') {
    const rows = db.prepare('SELECT id, nama, tipe, panjang_km, geom_json FROM jaringan_sungai').all();
    const features = rows.map((r) => ({
      type: 'Feature',
      properties: { id: r.id, nama: r.nama, tipe: r.tipe, panjang_km: r.panjang_km },
      geometry: JSON.parse(r.geom_json),
    }));
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'sqlite:jaringan_sungai', features });
  }

  // --- GET /api/bendung (GeoJSON 6 Titik Bendung/Bendungan Eksisting langsung dari SQLite untuk P2) ---
  if (method === 'GET' && pathname === '/api/bendung') {
    const rows = db.prepare('SELECT * FROM titik_bendung ORDER BY kode ASC').all();
    const features = rows.map((r) => ({
      type: 'Feature',
      properties: { ...r },
      geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
    }));
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'sqlite:titik_bendung', features });
  }

  // --- GET /api/embung (GeoJSON titik embung langsung dari SQLite) ---
  if (method === 'GET' && pathname === '/api/embung') {
    const rows = db.prepare('SELECT * FROM titik_embung ORDER BY nilai_skor DESC, id ASC').all();
    const features = rows.map((r) => ({
      type: 'Feature',
      properties: { ...r },
      geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
    }));
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'sqlite:titik_embung', features });
  }

  // --- POST /api/embung (CREATE titik embung baru lewat web -> SQLite) ---
  if (method === 'POST' && pathname === '/api/embung') {
    try {
      const b = await readJsonBody(req);
      const nama = String(b.nama_lokasi || '').trim();
      const lat = Number(b.lat_wgs84);
      const lon = Number(b.lon_wgs84);
      const skor = Number(b.nilai_skor);
      if (!nama) return sendJson(res, 400, { error: 'Nama lokasi embung wajib diisi.' });
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -7 || lat > -3 || lon < 103 || lon > 107) {
        return sendJson(res, 400, { error: 'Koordinat (lat, lon) tidak valid untuk wilayah Provinsi Lampung.' });
      }
      if (!Number.isFinite(skor) || skor < 1.0 || skor > 5.0) {
        return sendJson(res, 400, { error: 'Nilai skor harus berada di rentang 1,00 s.d. 5,00.' });
      }

      // Deteksi otomatis kabupaten secara geometris via Point-in-Polygon
      const pip = detectKabupatenPIP(lon, lat);
      const pcode = b.pcode || pip.pcode || null;
      let kabupaten = String(b.kabupaten || '').trim();
      if (!kabupaten) kabupaten = pip.kabupaten;
      if (pcode) {
        const kRow = db.prepare('SELECT kabupaten FROM kabupaten_lampung WHERE pcode = ?').get(pcode);
        if (kRow) kabupaten = kRow.kabupaten;
      }

      const prioritas = String(b.prioritas || SpiMath.classifyPriority(skor)).trim();
      const elev = Number.isFinite(Number(b.elevasi_m)) ? Number(b.elevasi_m) : 0;
      const jarakSng = Number.isFinite(Number(b.jarak_sungai_m)) ? Number(b.jarak_sungai_m) : 0;
      const slope = Number.isFinite(Number(b.slope_deg)) ? Number(b.slope_deg) : 0;
      const spi = Number.isFinite(Number(b.spi3_sep_2026)) ? Number(b.spi3_sep_2026) : (pip.spi3_sep_2026 || 0);
      const ket = String(
        b.keterangan ||
        'Ditambahkan melalui WebGIS (input dinamis SQLite). Tetap memerlukan survei teknis lapangan.'
      ).trim();

      const stmt = db.prepare(`
        INSERT INTO titik_embung
        (nama_lokasi, kabupaten, pcode, nilai_skor, prioritas, elevasi_m, jarak_sungai_m, slope_deg, spi3_sep_2026, lat_wgs84, lon_wgs84, keterangan, sumber_input, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Input Dinamis WebGIS', datetime('now'), datetime('now'))
      `);
      const info = stmt.run(nama, kabupaten, pcode, skor, prioritas, elev, jarakSng, slope, spi, lat, lon, ket);
      const created = db.prepare('SELECT * FROM titik_embung WHERE id = ?').get(info.lastInsertRowid);
      return sendJson(res, 201, {
        message: 'Titik potensial embung berhasil disimpan ke database SQLite.',
        detected_pip: pip,
        data: created,
      });
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }

  // --- PUT / DELETE /api/embung/:id ---
  const embMatch = pathname.match(/^\/api\/embung\/(\d+)$/);
  if (embMatch) {
    const id = Number(embMatch[1]);
    const existing = db.prepare('SELECT * FROM titik_embung WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: `Titik embung ID ${id} tidak ditemukan.` });

    if (method === 'PUT') {
      try {
        const b = await readJsonBody(req);
        const nama = String(b.nama_lokasi ?? existing.nama_lokasi).trim();
        const lat = b.lat_wgs84 !== undefined ? Number(b.lat_wgs84) : existing.lat_wgs84;
        const lon = b.lon_wgs84 !== undefined ? Number(b.lon_wgs84) : existing.lon_wgs84;
        const skor = b.nilai_skor !== undefined ? Number(b.nilai_skor) : existing.nilai_skor;
        if (!nama) return sendJson(res, 400, { error: 'Nama lokasi wajib diisi.' });
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return sendJson(res, 400, { error: 'Koordinat tidak valid.' });
        if (!Number.isFinite(skor) || skor < 1.0 || skor > 5.0) return sendJson(res, 400, { error: 'Skor harus 1,00–5,00.' });

        const pip = detectKabupatenPIP(lon, lat);
        const pcode = b.pcode !== undefined ? (b.pcode || pip.pcode) : (pip.pcode || existing.pcode);
        let kabupaten = b.kabupaten !== undefined ? String(b.kabupaten).trim() : (pip.inside_lampung ? pip.kabupaten : existing.kabupaten);
        if (pcode) {
          const kRow = db.prepare('SELECT kabupaten FROM kabupaten_lampung WHERE pcode = ?').get(pcode);
          if (kRow) kabupaten = kRow.kabupaten;
        }
        const prioritas = String(b.prioritas ?? SpiMath.classifyPriority(skor)).trim();
        const elev = b.elevasi_m !== undefined ? Number(b.elevasi_m) : existing.elevasi_m;
        const jarakSng = b.jarak_sungai_m !== undefined ? Number(b.jarak_sungai_m) : existing.jarak_sungai_m;
        const slope = b.slope_deg !== undefined ? Number(b.slope_deg) : existing.slope_deg;
        const ket = String(b.keterangan ?? existing.keterangan).trim();

        db.prepare(`
          UPDATE titik_embung
          SET nama_lokasi = ?, kabupaten = ?, pcode = ?, nilai_skor = ?, prioritas = ?,
              elevasi_m = ?, jarak_sungai_m = ?, slope_deg = ?, lat_wgs84 = ?, lon_wgs84 = ?,
              keterangan = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(nama, kabupaten, pcode, skor, prioritas, elev, jarakSng, slope, lat, lon, ket, id);

        const updated = db.prepare('SELECT * FROM titik_embung WHERE id = ?').get(id);
        return sendJson(res, 200, { message: `Titik embung #${id} berhasil diperbarui di database.`, data: updated });
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
    }

    if (method === 'DELETE') {
      db.prepare('DELETE FROM titik_embung WHERE id = ?').run(id);
      return sendJson(res, 200, { message: `Titik embung #${id} (${existing.nama_lokasi}) berhasil dihapus dari database.` });
    }
  }

  // --- GET /api/gamma (Parameter Gamma 1981-2025 dari SQLite) ---
  if (method === 'GET' && pathname === '/api/gamma') {
    const kabs = db.prepare('SELECT pcode, kabupaten, ch_tahunan_hist_mm FROM kabupaten_lampung ORDER BY pcode').all();
    const gRows = db.prepare('SELECT * FROM gamma_params ORDER BY pcode, skala, bulan').all();
    const histRows = db
      .prepare("SELECT pcode, year, month, ch_mm, version FROM spi_bulanan WHERE is_simulation = 0 AND n_dekad = 3 ORDER BY pcode, year, month")
      .all();

    const out = { kabupaten: {} };
    for (const k of kabs) {
      out.kabupaten[k.pcode] = {
        pcode: k.pcode,
        kabupaten: k.kabupaten,
        ch_tahunan_rerata_1981_2025_mm: k.ch_tahunan_hist_mm,
        riwayat_bulanan_2026_lengkap: [],
        gamma: { spi_1: {}, spi_3: {}, spi_6: {} },
      };
    }
    for (const h of histRows) {
      if (out.kabupaten[h.pcode]) {
        out.kabupaten[h.pcode].riwayat_bulanan_2026_lengkap.push({
          year: h.year, month: h.month, ch_bulanan_mm: h.ch_mm, version: h.version,
        });
      }
    }
    for (const g of gRows) {
      if (out.kabupaten[g.pcode] && out.kabupaten[g.pcode].gamma[g.skala]) {
        out.kabupaten[g.pcode].gamma[g.skala][String(g.bulan)] = {
          shape: g.shape, scale: g.scale, q: g.q, n_samples: g.n_samples,
          n_zeros: g.n_zeros, mean_mm: g.mean_mm, std_mm: g.std_mm,
        };
      }
    }
    return sendJson(res, 200, out);
  }

  // --- GET /api/periods (Runtun waktu SPI dari SQLite) ---
  if (method === 'GET' && pathname === '/api/periods') {
    const rows = db.prepare('SELECT * FROM spi_bulanan ORDER BY period_id ASC, pcode ASC').all();
    const byPeriod = new Map();
    for (const r of rows) {
      if (!byPeriod.has(r.period_id)) {
        byPeriod.set(r.period_id, {
          period_id: r.period_id,
          year: r.year,
          month: r.month,
          label: r.label,
          n_dekad: r.n_dekad,
          version: r.version,
          metode: r.metode,
          is_simulation: Boolean(r.is_simulation),
          data: {},
        });
      }
      byPeriod.get(r.period_id).data[r.pcode] = {
        kabupaten: r.kabupaten,
        ch_mm: r.ch_mm,
        acc_1m: r.acc_1m,
        acc_3m: r.acc_3m,
        acc_6m: r.acc_6m,
        spi_1: r.spi_1,
        spi_3: r.spi_3,
        spi_6: r.spi_6,
        skor_spi_1: r.skor_spi_1,
        skor_spi_3: r.skor_spi_3,
        skor_spi_6: r.skor_spi_6,
        kat_spi_3: r.kat_spi_3,
      };
    }
    return sendJson(res, 200, { source: 'sqlite:spi_bulanan', periods: Array.from(byPeriod.values()) });
  }

  // --- POST /api/periods (Simpan periode curah hujan baru + hitung SPI otomatis ke SQLite) ---
  if (method === 'POST' && pathname === '/api/periods') {
    try {
      const b = await readJsonBody(req);
      const year = Number(b.year || 2026);
      const month = Number(b.month);
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        return sendJson(res, 400, { error: 'Bulan tidak valid (harus 1 s.d. 12).' });
      }
      const periodId = String(b.period_id || `${year}-${String(month).padStart(2, '0')}`).trim();
      // Cegah menimpa data observasi baseline HDX (Jan-Nov 2026)
      const baseCheck = db.prepare('SELECT is_simulation FROM spi_bulanan WHERE period_id = ? LIMIT 1').get(periodId);
      if (baseCheck && baseCheck.is_simulation === 0) {
        return sendJson(res, 400, {
          error: `Periode ${periodId} adalah data observasi baseline HDX. Gunakan periode baru (mis. 2026-12) untuk simulasi.`,
        });
      }

      const entries = Array.isArray(b.rows) ? b.rows : [];
      if (entries.length === 0) {
        return sendJson(res, 400, { error: 'Data curah hujan (rows) tidak boleh kosong.' });
      }

      // Validasi & petakan input
      const inputMap = new Map();
      const errors = [];
      for (let i = 0; i < entries.length; i++) {
        const item = entries[i];
        const rawKab = String(item.kabupaten || item.pcode || '').trim();
        const pcode = NAME_TO_PCODE.get(normalizeKabName(rawKab)) || NAME_TO_PCODE.get(rawKab.toUpperCase());
        const chVal = Number(item.curah_hujan_mm);
        if (!pcode) errors.push(`Baris ${i + 1}: kabupaten "${rawKab}" tidak dikenali.`);
        else if (!Number.isFinite(chVal) || chVal < 0) errors.push(`Baris ${i + 1} (${rawKab}): curah hujan tidak valid/negatif.`);
        else inputMap.set(pcode, chVal);
      }
      if (errors.length > 0) return sendJson(res, 400, { error: errors.join(' ') });

      const label = String(b.label || `${MONTH_NAMES[month]} ${year} (Simulasi DB)`).trim();
      const kabs = db.prepare('SELECT pcode, kabupaten FROM kabupaten_lampung ORDER BY pcode').all();
      const getGamma = db.prepare('SELECT shape, scale, q, mean_mm FROM gamma_params WHERE pcode = ? AND skala = ? AND bulan = ?');
      const getTail = db.prepare(
        'SELECT ch_mm FROM spi_bulanan WHERE pcode = ? AND is_simulation = 0 AND n_dekad = 3 ORDER BY period_id DESC LIMIT 5'
      );
      const upsert = db.prepare(`
        INSERT OR REPLACE INTO spi_bulanan
        (period_id, year, month, label, pcode, kabupaten, n_dekad, version, metode, is_simulation,
         ch_mm, acc_1m, acc_3m, acc_6m, spi_1, spi_3, spi_6, skor_spi_1, skor_spi_3, skor_spi_6, kat_spi_3)
        VALUES (?, ?, ?, ?, ?, ?, 3, 'simulasi', 'input_web_gamma_db', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      db.exec('BEGIN TRANSACTION;');
      try {
        for (const k of kabs) {
          const g1 = getGamma.get(k.pcode, 'spi_1', month);
          const g3 = getGamma.get(k.pcode, 'spi_3', month);
          const g6 = getGamma.get(k.pcode, 'spi_6', month);
          const chNew = inputMap.has(k.pcode) ? inputMap.get(k.pcode) : g1.mean_mm;
          const tail = getTail.all(k.pcode).map((t) => Number(t.ch_mm)); // terbaru dulu

          const acc1 = chNew;
          const acc3 = chNew + (tail[0] || 0) + (tail[1] || 0);
          const acc6 = chNew + tail.slice(0, 5).reduce((a, c) => a + c, 0);

          const s1 = Number(SpiMath.computeSpiFromParams(acc1, g1.shape, g1.scale, g1.q).toFixed(4));
          const s3 = Number(SpiMath.computeSpiFromParams(acc3, g3.shape, g3.scale, g3.q).toFixed(4));
          const s6 = Number(SpiMath.computeSpiFromParams(acc6, g6.shape, g6.scale, g6.q).toFixed(4));

          upsert.run(
            periodId, year, month, label, k.pcode, k.kabupaten,
            Number(chNew.toFixed(2)), Number(acc1.toFixed(2)), Number(acc3.toFixed(2)), Number(acc6.toFixed(2)),
            s1, s3, s6,
            SpiMath.scoreSpiEmbung(s1), SpiMath.scoreSpiEmbung(s3), SpiMath.scoreSpiEmbung(s6),
            SpiMath.classifySpiWmo(s3)
          );
        }
        db.exec('COMMIT;');
      } catch (innerErr) {
        db.exec('ROLLBACK;');
        throw innerErr;
      }

      return sendJson(res, 201, {
        message: `Periode ${label} (${periodId}) berhasil dihitung dengan Gamma DB & disimpan ke SQLite.`,
        period_id: periodId,
        updated_kabupaten: inputMap.size,
      });
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
  }

  // --- DELETE /api/periods/:period_id (Hapus periode simulasi dari SQLite) ---
  const perMatch = pathname.match(/^\/api\/periods\/([0-9]{4}-[0-9]{2})$/);
  if (perMatch && method === 'DELETE') {
    const pid = perMatch[1];
    const row = db.prepare('SELECT is_simulation FROM spi_bulanan WHERE period_id = ? LIMIT 1').get(pid);
    if (!row) return sendJson(res, 404, { error: `Periode ${pid} tidak ditemukan.` });
    if (row.is_simulation === 0) {
      return sendJson(res, 403, { error: `Periode ${pid} adalah data observasi baseline HDX dan tidak dapat dihapus.` });
    }
    db.prepare('DELETE FROM spi_bulanan WHERE period_id = ? AND is_simulation = 1').run(pid);
    return sendJson(res, 200, { message: `Periode simulasi ${pid} berhasil dihapus dari database SQLite.` });
  }

  // --- KUERI SPASIAL 1: GET /api/spatial/buffer?lat=&lon=&radius_km= ---
  if (method === 'GET' && pathname === '/api/spatial/buffer') {
    const lat = Number(urlObj.searchParams.get('lat'));
    const lon = Number(urlObj.searchParams.get('lon'));
    const radiusKm = Math.min(80, Math.max(1, Number(urlObj.searchParams.get('radius_km') || 15)));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return sendJson(res, 400, { error: 'Parameter lat dan lon wajib berupa angka valid.' });
    }

    // 1. Deteksi kabupaten lokasi klik (Point-in-Polygon)
    const locationPip = detectKabupatenPIP(lon, lat);

    // 2. Kueri titik embung dalam radius (Haversine) dari SQLite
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

    // 2B. Kueri bendung eksisting dalam radius (Haversine) dari SQLite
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

    // 3. Kueri segmen sungai dalam radius (SQL BBox pre-filter + Haversine)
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

    return sendJson(res, 200, {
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
    });
  }

  // --- KUERI SPASIAL 2: GET /api/spatial/point-in-polygon?lat=&lon= ---
  if (method === 'GET' && pathname === '/api/spatial/point-in-polygon') {
    const lat = Number(urlObj.searchParams.get('lat'));
    const lon = Number(urlObj.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return sendJson(res, 400, { error: 'Parameter lat dan lon wajib valid.' });
    }
    return sendJson(res, 200, detectKabupatenPIP(lon, lat));
  }

  // --- KUERI SPASIAL 3: GET /api/spatial/within-kabupaten ---
  if (method === 'GET' && pathname === '/api/spatial/within-kabupaten') {
    const pip = computeWithinKabupatenCounts();
    const kabs = db.prepare('SELECT pcode, kabupaten, rerata_skor_wo, luas_sangat_tinggi_km2, spi3_sep_2026 FROM kabupaten_lampung ORDER BY pcode').all();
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

    return sendJson(res, 200, {
      metode: 'Ray-Casting Point-in-Polygon (titik_embung dalam poligon kabupaten_lampung SQLite)',
      total_titik_embung: pip.totalPoints,
      di_luar_batas_lampung: pip.outsideCount,
      per_kabupaten: hasil,
    });
  }

  return sendJson(res, 404, { error: `Endpoint API tidak ditemukan: ${method} ${pathname}` });
}

// ============================================================================
// 5. SERVER HTTP UTAMA (API + FILE FRONTEND 07_WebGIS)
// ============================================================================
const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (urlObj.pathname.startsWith('/api/')) {
    try {
      if (SUPABASE_CFG.enabled) {
        await handleSupabaseApi(req, res, urlObj);
      } else {
        await handleApi(req, res, urlObj);
      }
    } catch (err) {
      console.error('[API ERROR]', err);
      sendJson(res, 500, { error: 'Terjadi kesalahan internal server.', detail: err.message });
    }
    return;
  }

  const relPath = urlObj.pathname === '/' ? 'index.html' : decodeURIComponent(urlObj.pathname).replace(/^\/+/, '');
  const fullPath = path.resolve(WEBGIS_DIR, relPath);
  if (!fullPath.startsWith(WEBGIS_DIR)) {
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
  console.log(`URL Aplikasi   : http://localhost:${PORT}`);
  console.log(`Mode Database  : ${SUPABASE_CFG.enabled ? `Supabase PostGIS Cloud (${SUPABASE_CFG.url})` : `SQLite Lokal (${DB_PATH})`}`);
  console.log(`API Health     : http://localhost:${PORT}/api/health`);
  console.log('======================================================================');
});
