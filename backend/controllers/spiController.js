/**
 * Controller: Parameter Gamma & Runtun Waktu Periode SPI (/api/gamma & /api/periods)
 */

'use strict';

const { isSupabaseMode } = require('../config/env.js');
const { MONTH_NAMES, sendJson, readJsonBody } = require('../config/http.js');
const SpiModel = require('../models/spiModel.js');

async function getGamma(_req, res) {
  const data = await SpiModel.getGammaPayload();
  return sendJson(res, 200, data);
}

async function listPeriods(_req, res) {
  const data = await SpiModel.getAllPeriods();
  return sendJson(res, 200, data);
}

async function createSimulationPeriod(req, res) {
  const b = await readJsonBody(req);
  const year = Number(b.year || 2026);
  const month = Number(b.month);
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return sendJson(res, 400, { error: 'Bulan tidak valid (harus 1 s.d. 12).' });
  }

  const periodId = String(b.period_id || `${year}-${String(month).padStart(2, '0')}`).trim();
  const status = await SpiModel.getPeriodStatus(periodId);
  if (status.exists && !status.isSimulation) {
    return sendJson(res, 400, {
      error: `Periode ${periodId} adalah data observasi baseline HDX. Gunakan periode baru (mis. 2026-12) untuk simulasi.`,
    });
  }

  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (rows.length === 0) {
    return sendJson(res, 400, { error: 'Data curah hujan (rows) tidak boleh kosong.' });
  }

  const dbLabel = isSupabaseMode() ? 'Supabase PostGIS' : 'SQLite';
  const label = String(b.label || `${MONTH_NAMES[month]} ${year} (Simulasi ${isSupabaseMode() ? 'Cloud DB' : 'DB'})`).trim();
  const result = await SpiModel.saveSimulationPeriod({ periodId, year, month, label, rows });

  return sendJson(res, 201, {
    message: `Periode ${label} (${periodId}) dihitung via Gamma & disimpan permanen ke ${dbLabel}.`,
    period_id: periodId,
    updated_kabupaten: result.updatedKabupaten,
  });
}

async function deleteSimulationPeriod(_req, res, periodId) {
  const status = await SpiModel.getPeriodStatus(periodId);
  if (!status.exists) return sendJson(res, 404, { error: `Periode ${periodId} tidak ditemukan.` });
  if (!status.isSimulation) {
    return sendJson(res, 403, {
      error: `Periode ${periodId} adalah data observasi baseline HDX dan tidak dapat dihapus.`,
    });
  }

  await SpiModel.deleteSimulationPeriod(periodId);
  const dbLabel = isSupabaseMode() ? 'Supabase PostGIS' : 'SQLite';
  return sendJson(res, 200, {
    message: `Periode simulasi ${periodId} berhasil dihapus dari ${dbLabel}.`,
  });
}

module.exports = {
  getGamma,
  listPeriods,
  createSimulationPeriod,
  deleteSimulationPeriod,
};
