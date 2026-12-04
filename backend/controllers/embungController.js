/**
 * Controller: CRUD Titik Potensial Embung (/api/embung & /api/embung/:id)
 * Menangani validasi koordinat/skor, deteksi otomatis kabupaten via SpatialModel (PIP),
 * dan penyimpanan melalui EmbungModel.
 */

'use strict';

const SpiMath = require('../../public/js/utils/spi-math.js');
const { isSupabaseMode } = require('../config/env.js');
const { sendJson, readJsonBody } = require('../config/http.js');
const EmbungModel = require('../models/embungModel.js');
const MapLayerModel = require('../models/mapLayerModel.js');
const SpatialModel = require('../models/spatialModel.js');

async function listEmbung(_req, res) {
  const geojson = await EmbungModel.getAllGeoJson();
  return sendJson(res, 200, geojson);
}

async function createEmbung(req, res) {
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

  const pip = await SpatialModel.detectPointInPolygon(lon, lat);
  const pcode = b.pcode || (pip && pip.pcode) || null;
  let kabupaten = String(b.kabupaten || '').trim() || (pip ? pip.kabupaten : 'Provinsi Lampung');
  if (pcode) {
    const dbKab = await MapLayerModel.getKabupatenNameByPcode(pcode);
    if (dbKab) kabupaten = dbKab;
  }

  const dbLabel = isSupabaseMode() ? 'Supabase PostGIS' : 'SQLite';
  const row = {
    nama_lokasi: nama,
    kabupaten,
    pcode,
    nilai_skor: skor,
    prioritas: String(b.prioritas || SpiMath.classifyPriority(skor)).trim(),
    elevasi_m: Number.isFinite(Number(b.elevasi_m)) ? Number(b.elevasi_m) : 0,
    jarak_sungai_m: Number.isFinite(Number(b.jarak_sungai_m)) ? Number(b.jarak_sungai_m) : 0,
    slope_deg: Number.isFinite(Number(b.slope_deg)) ? Number(b.slope_deg) : 0,
    spi3_sep_2026: Number.isFinite(Number(b.spi3_sep_2026)) ? Number(b.spi3_sep_2026) : ((pip && pip.spi3_sep_2026) || 0),
    lat_wgs84: lat,
    lon_wgs84: lon,
    keterangan: String(
      b.keterangan || `Ditambahkan melalui WebGIS (tersimpan di ${dbLabel}). Wajib survei teknis lapangan.`
    ).trim(),
    sumber_input: 'Input Dinamis WebGIS',
  };

  const created = await EmbungModel.create(row);
  return sendJson(res, 201, {
    message: `Titik potensial embung berhasil disimpan permanen ke ${dbLabel}.`,
    detected_pip: pip,
    data: created,
  });
}

async function updateEmbung(req, res, id) {
  const existing = await EmbungModel.findById(id);
  if (!existing) return sendJson(res, 404, { error: `Titik embung ID ${id} tidak ditemukan.` });

  const b = await readJsonBody(req);
  const nama = String(b.nama_lokasi ?? existing.nama_lokasi).trim();
  const lat = b.lat_wgs84 !== undefined ? Number(b.lat_wgs84) : existing.lat_wgs84;
  const lon = b.lon_wgs84 !== undefined ? Number(b.lon_wgs84) : existing.lon_wgs84;
  const skor = b.nilai_skor !== undefined ? Number(b.nilai_skor) : existing.nilai_skor;

  if (!nama) return sendJson(res, 400, { error: 'Nama lokasi wajib diisi.' });
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return sendJson(res, 400, { error: 'Koordinat tidak valid.' });
  if (!Number.isFinite(skor) || skor < 1.0 || skor > 5.0) return sendJson(res, 400, { error: 'Skor harus 1,00–5,00.' });

  const pip = await SpatialModel.detectPointInPolygon(lon, lat);
  const pcode = b.pcode !== undefined ? (b.pcode || (pip && pip.pcode)) : ((pip && pip.pcode) || existing.pcode);
  let kabupaten =
    b.kabupaten !== undefined
      ? String(b.kabupaten).trim()
      : (pip && pip.inside_lampung ? pip.kabupaten : existing.kabupaten);
  if (pcode) {
    const dbKab = await MapLayerModel.getKabupatenNameByPcode(pcode);
    if (dbKab) kabupaten = dbKab;
  }

  const patch = {
    nama_lokasi: nama,
    kabupaten,
    pcode,
    nilai_skor: skor,
    prioritas: String(b.prioritas ?? SpiMath.classifyPriority(skor)).trim(),
    elevasi_m: b.elevasi_m !== undefined ? Number(b.elevasi_m) : existing.elevasi_m,
    jarak_sungai_m: b.jarak_sungai_m !== undefined ? Number(b.jarak_sungai_m) : existing.jarak_sungai_m,
    slope_deg: b.slope_deg !== undefined ? Number(b.slope_deg) : existing.slope_deg,
    lat_wgs84: lat,
    lon_wgs84: lon,
    keterangan: String(b.keterangan ?? existing.keterangan).trim(),
  };

  const updated = await EmbungModel.update(id, patch);
  const dbLabel = isSupabaseMode() ? 'Supabase PostGIS' : 'database';
  return sendJson(res, 200, {
    message: `Titik embung #${id} berhasil diperbarui di ${dbLabel}.`,
    data: updated,
  });
}

async function deleteEmbung(_req, res, id) {
  const existing = await EmbungModel.findById(id);
  if (!existing) return sendJson(res, 404, { error: `Titik embung ID ${id} tidak ditemukan.` });

  await EmbungModel.remove(id);
  const dbLabel = isSupabaseMode() ? 'Supabase PostGIS' : 'database';
  return sendJson(res, 200, {
    message: `Titik embung #${id} (${existing.nama_lokasi}) berhasil dihapus dari ${dbLabel}.`,
  });
}

module.exports = {
  listEmbung,
  createEmbung,
  updateEmbung,
  deleteEmbung,
};
