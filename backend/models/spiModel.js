/**
 * Model: Parameter Distribusi Gamma (1981-2025) & Runtun Waktu SPI Bulanan
 * Menangani baca parameter Gamma, baca/simpan/hapus simulasi periode SPI
 * secara seragam untuk Supabase PostGIS maupun SQLite lokal.
 */

'use strict';

const SpiMath = require('../../public/js/utils/spi-math.js');
const { isSupabaseMode } = require('../config/env.js');
const { sbFetch } = require('../config/supabaseClient.js');
const sqliteClient = require('../config/sqliteClient.js');
const { normalizeKabName, createHttpError } = require('../config/http.js');

function buildKabupatenNameMap(kabs) {
  const nameMap = new Map();
  for (const k of kabs || []) {
    nameMap.set(normalizeKabName(k.kabupaten), k.pcode);
    nameMap.set(k.pcode.toUpperCase(), k.pcode);
  }
  nameMap.set('TULANGBAWANG', 'ID1808');
  nameMap.set('BANDAR LAMPUNG', 'ID1871');
  nameMap.set('METRO', 'ID1872');
  nameMap.set('TUBABA', 'ID1812');
  return nameMap;
}

async function getGammaPayload() {
  let kabs, gRows, histRows;

  if (isSupabaseMode()) {
    const [kRes, gRes, hRes] = await Promise.all([
      sbFetch('kabupaten_lampung?select=pcode,kabupaten,ch_tahunan_hist_mm&order=pcode.asc'),
      sbFetch('gamma_params?select=*&order=pcode.asc,skala.asc,bulan.asc&limit=1000'),
      sbFetch('spi_bulanan?select=pcode,year,month,ch_mm,version&is_simulation=eq.false&n_dekad=eq.3&order=pcode.asc,year.asc,month.asc&limit=1000'),
    ]);
    kabs = kRes.data || [];
    gRows = gRes.data || [];
    histRows = hRes.data || [];
  } else {
    const db = sqliteClient.getSqliteDb();
    kabs = db.prepare('SELECT pcode, kabupaten, ch_tahunan_hist_mm FROM kabupaten_lampung ORDER BY pcode').all();
    gRows = db.prepare('SELECT * FROM gamma_params ORDER BY pcode, skala, bulan').all();
    histRows = db
      .prepare('SELECT pcode, year, month, ch_mm, version FROM spi_bulanan WHERE is_simulation = 0 AND n_dekad = 3 ORDER BY pcode, year, month')
      .all();
  }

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
        year: h.year,
        month: h.month,
        ch_bulanan_mm: h.ch_mm,
        version: h.version,
      });
    }
  }
  for (const g of gRows) {
    if (out.kabupaten[g.pcode] && out.kabupaten[g.pcode].gamma[g.skala]) {
      out.kabupaten[g.pcode].gamma[g.skala][String(g.bulan)] = {
        shape: g.shape,
        scale: g.scale,
        q: g.q,
        n_samples: g.n_samples,
        n_zeros: g.n_zeros,
        mean_mm: g.mean_mm,
        std_mm: g.std_mm,
      };
    }
  }
  return out;
}

async function getAllPeriods() {
  const cloud = isSupabaseMode();
  let rows;
  if (cloud) {
    const res = await sbFetch('spi_bulanan?select=*&order=period_id.asc,pcode.asc&limit=5000');
    rows = res.data || [];
  } else {
    const db = sqliteClient.getSqliteDb();
    rows = db.prepare('SELECT * FROM spi_bulanan ORDER BY period_id ASC, pcode ASC').all();
  }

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

  return {
    source: cloud ? 'supabase-postgis:spi_bulanan' : 'sqlite:spi_bulanan',
    periods: Array.from(byPeriod.values()),
  };
}

async function getPeriodStatus(periodId) {
  if (isSupabaseMode()) {
    const { data } = await sbFetch(
      `spi_bulanan?select=is_simulation&period_id=eq.${encodeURIComponent(periodId)}&limit=1`
    );
    if (!data || !data[0]) return { exists: false, isSimulation: false };
    return { exists: true, isSimulation: Boolean(data[0].is_simulation) };
  }

  const db = sqliteClient.getSqliteDb();
  const row = db.prepare('SELECT is_simulation FROM spi_bulanan WHERE period_id = ? LIMIT 1').get(periodId);
  if (!row) return { exists: false, isSimulation: false };
  return { exists: true, isSimulation: row.is_simulation !== 0 };
}

async function saveSimulationPeriod({ periodId, year, month, label, rows }) {
  const cloud = isSupabaseMode();
  let kabs, gRows, histRows;

  if (cloud) {
    const [kRes, gRes, hRes] = await Promise.all([
      sbFetch('kabupaten_lampung?select=pcode,kabupaten&order=pcode.asc'),
      sbFetch(`gamma_params?select=pcode,skala,shape,scale,q,mean_mm&bulan=eq.${month}&limit=100`),
      sbFetch('spi_bulanan?select=pcode,period_id,ch_mm&is_simulation=eq.false&n_dekad=eq.3&order=period_id.desc&limit=500'),
    ]);
    kabs = kRes.data || [];
    gRows = gRes.data || [];
    histRows = hRes.data || [];
  } else {
    const db = sqliteClient.getSqliteDb();
    kabs = db.prepare('SELECT pcode, kabupaten FROM kabupaten_lampung ORDER BY pcode').all();
    gRows = db
      .prepare('SELECT pcode, skala, shape, scale, q, mean_mm FROM gamma_params WHERE bulan = ?')
      .all(month);
    histRows = db
      .prepare('SELECT pcode, period_id, ch_mm FROM spi_bulanan WHERE is_simulation = 0 AND n_dekad = 3 ORDER BY period_id DESC')
      .all();
  }

  const nameMap = buildKabupatenNameMap(kabs);
  const inputMap = new Map();
  const errors = [];
  for (let i = 0; i < rows.length; i++) {
    const item = rows[i];
    const rawKab = String(item.kabupaten || item.pcode || '').trim();
    const pcode = nameMap.get(normalizeKabName(rawKab)) || nameMap.get(rawKab.toUpperCase());
    const chVal = Number(item.curah_hujan_mm);
    if (!pcode) errors.push(`Baris ${i + 1}: kabupaten "${rawKab}" tidak dikenali.`);
    else if (!Number.isFinite(chVal) || chVal < 0) {
      errors.push(`Baris ${i + 1} (${rawKab}): curah hujan tidak valid/negatif.`);
    } else {
      inputMap.set(pcode, chVal);
    }
  }
  if (errors.length > 0) {
    throw createHttpError(400, errors.join(' '));
  }

  const gMap = new Map();
  for (const g of gRows) gMap.set(`${g.pcode}|${g.skala}`, g);

  const tailByPcode = new Map();
  for (const h of histRows) {
    if (!tailByPcode.has(h.pcode)) tailByPcode.set(h.pcode, []);
    if (tailByPcode.get(h.pcode).length < 5) tailByPcode.get(h.pcode).push(Number(h.ch_mm));
  }

  const batch = [];
  for (const k of kabs) {
    const g1 = gMap.get(`${k.pcode}|spi_1`);
    const g3 = gMap.get(`${k.pcode}|spi_3`);
    const g6 = gMap.get(`${k.pcode}|spi_6`);
    const chNew = inputMap.has(k.pcode) ? inputMap.get(k.pcode) : g1.mean_mm;
    const tail = tailByPcode.get(k.pcode) || [];

    const acc1 = chNew;
    const acc3 = chNew + (tail[0] || 0) + (tail[1] || 0);
    const acc6 = chNew + tail.slice(0, 5).reduce((a, c) => a + c, 0);

    const s1 = Number(SpiMath.computeSpiFromParams(acc1, g1.shape, g1.scale, g1.q).toFixed(4));
    const s3 = Number(SpiMath.computeSpiFromParams(acc3, g3.shape, g3.scale, g3.q).toFixed(4));
    const s6 = Number(SpiMath.computeSpiFromParams(acc6, g6.shape, g6.scale, g6.q).toFixed(4));

    batch.push({
      period_id: periodId,
      year,
      month,
      label,
      pcode: k.pcode,
      kabupaten: k.kabupaten,
      n_dekad: 3,
      version: 'simulasi',
      metode: cloud ? 'input_web_gamma_postgis' : 'input_web_gamma_db',
      is_simulation: cloud ? true : 1,
      ch_mm: Number(chNew.toFixed(2)),
      acc_1m: Number(acc1.toFixed(2)),
      acc_3m: Number(acc3.toFixed(2)),
      acc_6m: Number(acc6.toFixed(2)),
      spi_1: s1,
      spi_3: s3,
      spi_6: s6,
      skor_spi_1: SpiMath.scoreSpiEmbung(s1),
      skor_spi_3: SpiMath.scoreSpiEmbung(s3),
      skor_spi_6: SpiMath.scoreSpiEmbung(s6),
      kat_spi_3: SpiMath.classifySpiWmo(s3),
    });
  }

  if (cloud) {
    await sbFetch('spi_bulanan?on_conflict=period_id,pcode', {
      method: 'POST',
      body: batch,
      prefer: 'resolution=merge-duplicates',
    });
  } else {
    const db = sqliteClient.getSqliteDb();
    const upsert = db.prepare(`
      INSERT OR REPLACE INTO spi_bulanan
      (period_id, year, month, label, pcode, kabupaten, n_dekad, version, metode, is_simulation,
       ch_mm, acc_1m, acc_3m, acc_6m, spi_1, spi_3, spi_6, skor_spi_1, skor_spi_3, skor_spi_6, kat_spi_3)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN TRANSACTION;');
    try {
      for (const row of batch) {
        upsert.run(
          row.period_id, row.year, row.month, row.label, row.pcode, row.kabupaten,
          row.n_dekad, row.version, row.metode, row.is_simulation,
          row.ch_mm, row.acc_1m, row.acc_3m, row.acc_6m,
          row.spi_1, row.spi_3, row.spi_6,
          row.skor_spi_1, row.skor_spi_3, row.skor_spi_6, row.kat_spi_3
        );
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  return { updatedKabupaten: inputMap.size };
}

async function deleteSimulationPeriod(periodId) {
  if (isSupabaseMode()) {
    await sbFetch(`spi_bulanan?period_id=eq.${encodeURIComponent(periodId)}&is_simulation=eq.true`, {
      method: 'DELETE',
    });
    return;
  }
  const db = sqliteClient.getSqliteDb();
  db.prepare('DELETE FROM spi_bulanan WHERE period_id = ? AND is_simulation = 1').run(periodId);
}

module.exports = {
  getGammaPayload,
  getAllPeriods,
  getPeriodStatus,
  saveSimulationPeriod,
  deleteSimulationPeriod,
};
