/**
 * Backend REST API & Kueri Spasial untuk Supabase (PostgreSQL + PostGIS)
 * Proyek Akhir SIG Kelompok IK-05 — WebGIS Prioritas Embung Provinsi Lampung
 *
 * Menggunakan Supabase PostgREST & PostGIS RPC via Node.js native fetch()
 * (0 npm dependencies, aman dari masalah IPv6/pooler di Vercel Serverless).
 *
 * Environment Variables wajib (di Vercel Project Settings atau file .env lokal):
 *   SUPABASE_URL = https://<project-ref>.supabase.co
 *   SUPABASE_KEY = <anon key atau service_role key>
 */

'use strict';

const SpiMath = require('../07_WebGIS/js/spi-math.js');

const MONTH_NAMES = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return { url, key, enabled: Boolean(url && key) };
}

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
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return Promise.resolve(req.body);
    if (typeof req.body === 'string') {
      try { return Promise.resolve(req.body ? JSON.parse(req.body) : {}); }
      catch (_e) { return Promise.reject(new Error('Payload JSON tidak valid.')); }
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
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (_e) { reject(new Error('Payload JSON tidak valid.')); }
    });
    req.on('error', reject);
  });
}

async function sbFetch(restPath, { method = 'GET', body = null, prefer = null } = {}) {
  const { url, key } = getSupabaseConfig();
  const headers = {
    apikey: key,
    Accept: 'application/json',
  };
  // Kunci JWT lama (anon/service_role: 3 bagian dipisah titik) memakai Authorization Bearer;
  // kunci baru Supabase (sb_publishable_... / sb_secret_...) cukup memakai header apikey.
  if (key.split('.').length === 3) {
    headers.Authorization = `Bearer ${key}`;
  }
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (prefer) headers['Prefer'] = prefer;

  const resp = await fetch(`${url}/rest/v1/${restPath}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  const text = await resp.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (_e) { data = text; }
  }
  if (!resp.ok) {
    const msg = (data && (data.message || data.error || data.hint)) || `Supabase HTTP ${resp.status}`;
    throw new Error(msg);
  }
  const contentRange = resp.headers.get('content-range') || '';
  const totalMatch = contentRange.match(/\/(\d+)$/);
  const totalCount = totalMatch ? Number(totalMatch[1]) : null;
  return { data, totalCount };
}

function normalizeKabName(str) {
  return String(str || '')
    .trim()
    .toUpperCase()
    .replace(/^(KABUPATEN|KAB\.|KOTA ADM\.|KOTA)\s+/, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

async function handleSupabaseApi(req, res, urlObj) {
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
    const [kab, emb, bdg, riv, gam, per] = await Promise.all([
      sbFetch('kabupaten_lampung?select=pcode&limit=1', { prefer: 'count=exact' }),
      sbFetch('titik_embung?select=id&limit=1', { prefer: 'count=exact' }),
      sbFetch('titik_bendung?select=id&limit=1', { prefer: 'count=exact' }),
      sbFetch('jaringan_sungai?select=id&limit=1', { prefer: 'count=exact' }),
      sbFetch('gamma_params?select=pcode&limit=1', { prefer: 'count=exact' }),
      sbFetch('spi_bulanan?select=period_id&limit=5000'),
    ]);
    const uniqPeriods = new Set((per.data || []).map((r) => r.period_id)).size;
    return sendJson(res, 200, {
      status: 'ok',
      engine: 'Supabase PostgreSQL + PostGIS',
      db_file: 'Cloud PostGIS',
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
    });
  }

  // --- GET /api/kabupaten (PostGIS RPC ST_AsGeoJSON + ST_Contains live) ---
  if (method === 'GET' && pathname === '/api/kabupaten') {
    const { data } = await sbFetch('rpc/get_kabupaten_geojson', { method: 'POST', body: {} });
    return sendJson(res, 200, data);
  }

  // --- GET /api/prioritas (PostGIS RPC) ---
  if (method === 'GET' && pathname === '/api/prioritas') {
    const { data } = await sbFetch('rpc/get_prioritas_geojson', { method: 'POST', body: {} });
    return sendJson(res, 200, data);
  }

  // --- GET /api/sungai (PostGIS RPC) ---
  if (method === 'GET' && pathname === '/api/sungai') {
    const { data } = await sbFetch('rpc/get_sungai_geojson', { method: 'POST', body: {} });
    return sendJson(res, 200, data);
  }

  // --- GET /api/bendung ---
  if (method === 'GET' && pathname === '/api/bendung') {
    const { data } = await sbFetch(
      'titik_bendung?select=id,kode,nama_bendung,jenis,kabupaten,pcode,nama_das,status,fungsi,lat_wgs84,lon_wgs84&order=kode.asc'
    );
    const features = (data || []).map((r) => ({
      type: 'Feature',
      properties: { ...r },
      geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
    }));
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'supabase-postgis:titik_bendung', features });
  }

  // --- GET /api/embung ---
  if (method === 'GET' && pathname === '/api/embung') {
    const { data } = await sbFetch(
      'titik_embung?select=id,nama_lokasi,kabupaten,pcode,nilai_skor,prioritas,elevasi_m,jarak_sungai_m,slope_deg,spi3_sep_2026,lat_wgs84,lon_wgs84,keterangan,sumber_input,created_at,updated_at&order=nilai_skor.desc,id.asc&limit=1000'
    );
    const features = (data || []).map((r) => ({
      type: 'Feature',
      properties: { ...r },
      geometry: { type: 'Point', coordinates: [r.lon_wgs84, r.lat_wgs84] },
    }));
    return sendJson(res, 200, { type: 'FeatureCollection', source: 'supabase-postgis:titik_embung', features });
  }

  // --- POST /api/embung (CREATE + deteksi PostGIS ST_Contains) ---
  if (method === 'POST' && pathname === '/api/embung') {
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

    const { data: pip } = await sbFetch('rpc/spatial_pip_lampung', {
      method: 'POST',
      body: { p_lon: lon, p_lat: lat },
    });

    const pcode = b.pcode || (pip && pip.pcode) || null;
    let kabupaten = String(b.kabupaten || '').trim() || (pip ? pip.kabupaten : 'Provinsi Lampung');
    if (pcode) {
      const { data: kRows } = await sbFetch(`kabupaten_lampung?select=kabupaten&pcode=eq.${encodeURIComponent(pcode)}&limit=1`);
      if (kRows && kRows[0]) kabupaten = kRows[0].kabupaten;
    }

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
        b.keterangan || 'Ditambahkan melalui WebGIS (tersimpan di Supabase PostGIS). Wajib survei teknis lapangan.'
      ).trim(),
      sumber_input: 'Input Dinamis WebGIS',
    };

    const { data: inserted } = await sbFetch(
      'titik_embung?select=id,nama_lokasi,kabupaten,pcode,nilai_skor,prioritas,elevasi_m,jarak_sungai_m,slope_deg,spi3_sep_2026,lat_wgs84,lon_wgs84,keterangan,sumber_input',
      { method: 'POST', body: row, prefer: 'return=representation' }
    );
    return sendJson(res, 201, {
      message: 'Titik potensial embung berhasil disimpan permanen ke Supabase PostGIS.',
      detected_pip: pip,
      data: Array.isArray(inserted) ? inserted[0] : inserted,
    });
  }

  // --- PUT / DELETE /api/embung/:id ---
  const embMatch = pathname.match(/^\/api\/embung\/(\d+)$/);
  if (embMatch) {
    const id = Number(embMatch[1]);
    const { data: found } = await sbFetch(
      `titik_embung?select=id,nama_lokasi,kabupaten,pcode,nilai_skor,prioritas,elevasi_m,jarak_sungai_m,slope_deg,lat_wgs84,lon_wgs84,keterangan&id=eq.${id}&limit=1`
    );
    const existing = found && found[0];
    if (!existing) return sendJson(res, 404, { error: `Titik embung ID ${id} tidak ditemukan.` });

    if (method === 'PUT') {
      const b = await readJsonBody(req);
      const nama = String(b.nama_lokasi ?? existing.nama_lokasi).trim();
      const lat = b.lat_wgs84 !== undefined ? Number(b.lat_wgs84) : existing.lat_wgs84;
      const lon = b.lon_wgs84 !== undefined ? Number(b.lon_wgs84) : existing.lon_wgs84;
      const skor = b.nilai_skor !== undefined ? Number(b.nilai_skor) : existing.nilai_skor;
      if (!nama) return sendJson(res, 400, { error: 'Nama lokasi wajib diisi.' });
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return sendJson(res, 400, { error: 'Koordinat tidak valid.' });
      if (!Number.isFinite(skor) || skor < 1.0 || skor > 5.0) return sendJson(res, 400, { error: 'Skor harus 1,00–5,00.' });

      const { data: pip } = await sbFetch('rpc/spatial_pip_lampung', {
        method: 'POST',
        body: { p_lon: lon, p_lat: lat },
      });
      const pcode = b.pcode !== undefined ? (b.pcode || (pip && pip.pcode)) : ((pip && pip.pcode) || existing.pcode);
      let kabupaten = b.kabupaten !== undefined ? String(b.kabupaten).trim() : ((pip && pip.inside_lampung) ? pip.kabupaten : existing.kabupaten);
      if (pcode) {
        const { data: kRows } = await sbFetch(`kabupaten_lampung?select=kabupaten&pcode=eq.${encodeURIComponent(pcode)}&limit=1`);
        if (kRows && kRows[0]) kabupaten = kRows[0].kabupaten;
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

      const { data: updated } = await sbFetch(
        `titik_embung?id=eq.${id}&select=id,nama_lokasi,kabupaten,pcode,nilai_skor,prioritas,elevasi_m,jarak_sungai_m,slope_deg,lat_wgs84,lon_wgs84,keterangan,sumber_input`,
        { method: 'PATCH', body: patch, prefer: 'return=representation' }
      );
      return sendJson(res, 200, {
        message: `Titik embung #${id} berhasil diperbarui di Supabase PostGIS.`,
        data: Array.isArray(updated) ? updated[0] : updated,
      });
    }

    if (method === 'DELETE') {
      await sbFetch(`titik_embung?id=eq.${id}`, { method: 'DELETE' });
      return sendJson(res, 200, {
        message: `Titik embung #${id} (${existing.nama_lokasi}) berhasil dihapus dari Supabase PostGIS.`,
      });
    }
  }

  // --- GET /api/gamma ---
  if (method === 'GET' && pathname === '/api/gamma') {
    const [kabs, gRows, histRows] = await Promise.all([
      sbFetch('kabupaten_lampung?select=pcode,kabupaten,ch_tahunan_hist_mm&order=pcode.asc'),
      sbFetch('gamma_params?select=*&order=pcode.asc,skala.asc,bulan.asc&limit=1000'),
      sbFetch('spi_bulanan?select=pcode,year,month,ch_mm,version&is_simulation=eq.false&n_dekad=eq.3&order=pcode.asc,year.asc,month.asc&limit=1000'),
    ]);
    const out = { kabupaten: {} };
    for (const k of kabs.data || []) {
      out.kabupaten[k.pcode] = {
        pcode: k.pcode,
        kabupaten: k.kabupaten,
        ch_tahunan_rerata_1981_2025_mm: k.ch_tahunan_hist_mm,
        riwayat_bulanan_2026_lengkap: [],
        gamma: { spi_1: {}, spi_3: {}, spi_6: {} },
      };
    }
    for (const h of histRows.data || []) {
      if (out.kabupaten[h.pcode]) {
        out.kabupaten[h.pcode].riwayat_bulanan_2026_lengkap.push({
          year: h.year, month: h.month, ch_bulanan_mm: h.ch_mm, version: h.version,
        });
      }
    }
    for (const g of gRows.data || []) {
      if (out.kabupaten[g.pcode] && out.kabupaten[g.pcode].gamma[g.skala]) {
        out.kabupaten[g.pcode].gamma[g.skala][String(g.bulan)] = {
          shape: g.shape, scale: g.scale, q: g.q, n_samples: g.n_samples,
          n_zeros: g.n_zeros, mean_mm: g.mean_mm, std_mm: g.std_mm,
        };
      }
    }
    return sendJson(res, 200, out);
  }

  // --- GET /api/periods ---
  if (method === 'GET' && pathname === '/api/periods') {
    const { data: rows } = await sbFetch('spi_bulanan?select=*&order=period_id.asc,pcode.asc&limit=5000');
    const byPeriod = new Map();
    for (const r of rows || []) {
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
    return sendJson(res, 200, { source: 'supabase-postgis:spi_bulanan', periods: Array.from(byPeriod.values()) });
  }

  // --- POST /api/periods (Hitung SPI Gamma + UPSERT permanen ke Supabase) ---
  if (method === 'POST' && pathname === '/api/periods') {
    const b = await readJsonBody(req);
    const year = Number(b.year || 2026);
    const month = Number(b.month);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return sendJson(res, 400, { error: 'Bulan tidak valid (harus 1 s.d. 12).' });
    }
    const periodId = String(b.period_id || `${year}-${String(month).padStart(2, '0')}`).trim();

    const { data: existingBase } = await sbFetch(
      `spi_bulanan?select=is_simulation&period_id=eq.${encodeURIComponent(periodId)}&limit=1`
    );
    if (existingBase && existingBase[0] && existingBase[0].is_simulation === false) {
      return sendJson(res, 400, {
        error: `Periode ${periodId} adalah data observasi baseline HDX. Gunakan periode baru (mis. 2026-12) untuk simulasi.`,
      });
    }

    const entries = Array.isArray(b.rows) ? b.rows : [];
    if (!entries.length) return sendJson(res, 400, { error: 'Data curah hujan (rows) tidak boleh kosong.' });

    const [{ data: kabs }, { data: gRows }, { data: histRows }] = await Promise.all([
      sbFetch('kabupaten_lampung?select=pcode,kabupaten&order=pcode.asc'),
      sbFetch(`gamma_params?select=pcode,skala,shape,scale,q,mean_mm&bulan=eq.${month}&limit=100`),
      sbFetch('spi_bulanan?select=pcode,period_id,ch_mm&is_simulation=eq.false&n_dekad=eq.3&order=period_id.desc&limit=500'),
    ]);

    const nameMap = new Map();
    for (const k of kabs || []) {
      nameMap.set(normalizeKabName(k.kabupaten), k.pcode);
      nameMap.set(k.pcode.toUpperCase(), k.pcode);
    }
    nameMap.set('TULANGBAWANG', 'ID1808');
    nameMap.set('BANDAR LAMPUNG', 'ID1871');
    nameMap.set('METRO', 'ID1872');
    nameMap.set('TUBABA', 'ID1812');

    const inputMap = new Map();
    const errors = [];
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      const rawKab = String(item.kabupaten || item.pcode || '').trim();
      const pcode = nameMap.get(normalizeKabName(rawKab)) || nameMap.get(rawKab.toUpperCase());
      const chVal = Number(item.curah_hujan_mm);
      if (!pcode) errors.push(`Baris ${i + 1}: kabupaten "${rawKab}" tidak dikenali.`);
      else if (!Number.isFinite(chVal) || chVal < 0) errors.push(`Baris ${i + 1} (${rawKab}): curah hujan tidak valid/negatif.`);
      else inputMap.set(pcode, chVal);
    }
    if (errors.length) return sendJson(res, 400, { error: errors.join(' ') });

    const gMap = new Map();
    for (const g of gRows || []) gMap.set(`${g.pcode}|${g.skala}`, g);

    const tailByPcode = new Map();
    for (const h of histRows || []) {
      if (!tailByPcode.has(h.pcode)) tailByPcode.set(h.pcode, []);
      if (tailByPcode.get(h.pcode).length < 5) tailByPcode.get(h.pcode).push(Number(h.ch_mm));
    }

    const label = String(b.label || `${MONTH_NAMES[month]} ${year} (Simulasi Cloud DB)`).trim();
    const batch = [];
    for (const k of kabs || []) {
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
        metode: 'input_web_gamma_postgis',
        is_simulation: true,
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

    await sbFetch('spi_bulanan?on_conflict=period_id,pcode', {
      method: 'POST',
      body: batch,
      prefer: 'resolution=merge-duplicates',
    });

    return sendJson(res, 201, {
      message: `Periode ${label} (${periodId}) dihitung via Gamma & disimpan permanen ke Supabase PostGIS.`,
      period_id: periodId,
      updated_kabupaten: inputMap.size,
    });
  }

  // --- DELETE /api/periods/:period_id ---
  const perMatch = pathname.match(/^\/api\/periods\/([0-9]{4}-[0-9]{2})$/);
  if (perMatch && method === 'DELETE') {
    const pid = perMatch[1];
    const { data: found } = await sbFetch(`spi_bulanan?select=is_simulation&period_id=eq.${encodeURIComponent(pid)}&limit=1`);
    if (!found || !found[0]) return sendJson(res, 404, { error: `Periode ${pid} tidak ditemukan.` });
    if (found[0].is_simulation === false) {
      return sendJson(res, 403, { error: `Periode ${pid} adalah data observasi baseline HDX dan tidak dapat dihapus.` });
    }
    await sbFetch(`spi_bulanan?period_id=eq.${encodeURIComponent(pid)}&is_simulation=eq.true`, { method: 'DELETE' });
    return sendJson(res, 200, { message: `Periode simulasi ${pid} berhasil dihapus dari Supabase PostGIS.` });
  }

  // --- KUERI SPASIAL POSTGIS 1: GET /api/spatial/buffer ---
  if (method === 'GET' && pathname === '/api/spatial/buffer') {
    const lat = Number(urlObj.searchParams.get('lat'));
    const lon = Number(urlObj.searchParams.get('lon'));
    const radiusKm = Math.min(80, Math.max(1, Number(urlObj.searchParams.get('radius_km') || 15)));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return sendJson(res, 400, { error: 'Parameter lat dan lon wajib valid.' });
    }
    const { data } = await sbFetch('rpc/spatial_buffer_lampung', {
      method: 'POST',
      body: { p_lat: lat, p_lon: lon, p_radius_km: radiusKm },
    });
    return sendJson(res, 200, data);
  }

  // --- KUERI SPASIAL POSTGIS 2: GET /api/spatial/point-in-polygon ---
  if (method === 'GET' && pathname === '/api/spatial/point-in-polygon') {
    const lat = Number(urlObj.searchParams.get('lat'));
    const lon = Number(urlObj.searchParams.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return sendJson(res, 400, { error: 'Parameter lat dan lon wajib valid.' });
    }
    const { data } = await sbFetch('rpc/spatial_pip_lampung', {
      method: 'POST',
      body: { p_lon: lon, p_lat: lat },
    });
    return sendJson(res, 200, data);
  }

  // --- KUERI SPASIAL POSTGIS 3: GET /api/spatial/within-kabupaten ---
  if (method === 'GET' && pathname === '/api/spatial/within-kabupaten') {
    const { data } = await sbFetch('rpc/spatial_within_kabupaten', { method: 'POST', body: {} });
    return sendJson(res, 200, data);
  }

  return sendJson(res, 404, { error: `Endpoint API tidak ditemukan: ${method} ${pathname}` });
}

module.exports = {
  getSupabaseConfig,
  handleSupabaseApi,
  sendJson,
};
