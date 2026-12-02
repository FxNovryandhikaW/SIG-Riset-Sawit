/**
 * Frontend Model (MVC): State Terpusat, Store Data & Komunikasi REST API (/api/*)
 * Proyek Akhir SIG Kelompok IK-05 — WebGIS Prioritas Embung Provinsi Lampung
 */

(function (global) {
  'use strict';

  const STATE = {
    dbConnected: false,
    dbEngineLabel: 'Database',
    activeMap: 'P4',       // 'P1' | 'P2' | 'P3' | 'P4' | 'P5'
    p4Sub: 'raster4',      // 'raster4' (4 kelas 500m) | 'jenks3' (3 kelas Jenks Kab)
    p5Sub: 'rain',         // 'rain' (Curah Hujan 5 kelas mm/bln) | 'spi' (SPI Diverging)
    spiScale: 'spi_3',     // 'spi_1' | 'spi_3' | 'spi_6'
    periodIdx: 8,          // Default: 2026-09 (September 2026)
    playing: false,
    playTimer: null,
    sortKey: 'rank',
    sortDir: 'asc',
    searchQuery: '',
    selectedPcode: null,
    mapMode: null,         // null | 'add_embung' | 'repick_embung' | 'buffer_pick'
    bufferRadiusKm: 15,
    lastBufferPoint: null,
    spatialFilter: 'all',
  };

  const DATA = {
    kabupaten: null,
    prioritas: null,
    sungai: null,
    titik: null,
    bendung: null,
    gamma: null,
    periods: [],
    withinKab: null,
    nameToPcode: new Map(),
  };

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return body;
  }

  function buildNameIndex(normalizeKabName) {
    DATA.nameToPcode.clear();
    for (const f of (DATA.kabupaten && DATA.kabupaten.features) || []) {
      const pcode = f.properties.pcode;
      const nama = f.properties.kabupaten;
      DATA.nameToPcode.set(normalizeKabName(nama), pcode);
      DATA.nameToPcode.set(pcode.toUpperCase(), pcode);
    }
    DATA.nameToPcode.set('TULANGBAWANG', 'ID1808');
    DATA.nameToPcode.set('BANDAR LAMPUNG', 'ID1871');
    DATA.nameToPcode.set('METRO', 'ID1872');
    DATA.nameToPcode.set('TUBABA', 'ID1812');
  }

  async function loadAllData(normalizeKabName) {
    let health = null;
    try {
      health = await apiJson('/api/health');
      STATE.dbConnected = health.status === 'ok';
      STATE.dbEngineLabel = String(health.engine || '').toLowerCase().includes('postgis')
        ? 'PostGIS Cloud'
        : 'SQLite Lokal';

      const [kab, prio, riv, pts, bdg, gamma, per, within] = await Promise.all([
        apiJson('/api/kabupaten'),
        apiJson('/api/prioritas'),
        apiJson('/api/sungai'),
        apiJson('/api/embung'),
        apiJson('/api/bendung'),
        apiJson('/api/gamma'),
        apiJson('/api/periods'),
        apiJson('/api/spatial/within-kabupaten'),
      ]);

      DATA.kabupaten = kab;
      DATA.prioritas = prio;
      DATA.sungai = riv;
      DATA.titik = pts;
      DATA.bendung = bdg;
      DATA.gamma = gamma;
      DATA.periods = per.periods || [];
      DATA.withinKab = within;
    } catch (err) {
      console.warn('API database tidak tersedia, beralih ke fallback statis:', err);
      STATE.dbConnected = false;
      STATE.dbEngineLabel = 'Mode Statis';

      const [kab, prio, riv, pts, gamma, per] = await Promise.all([
        fetch('data/kabupaten_lampung.geojson').then((r) => r.json()),
        fetch('data/prioritas_embung.geojson').then((r) => r.json()),
        fetch('data/sungai_lampung.geojson').then((r) => r.json()),
        fetch('data/titik_embung_21.geojson').then((r) => r.json()),
        fetch('data/gamma_params_lampung.json').then((r) => r.json()),
        fetch('data/spi_2026_jan_nov.json').then((r) => r.json()),
      ]);
      DATA.kabupaten = kab;
      DATA.prioritas = prio;
      DATA.sungai = riv;
      DATA.titik = pts;
      DATA.bendung = { type: 'FeatureCollection', features: [] };
      DATA.gamma = gamma;
      DATA.periods = per.periods || [];
    }

    buildNameIndex(normalizeKabName);
    const sepIdx = DATA.periods.findIndex((p) => p.period_id === '2026-09');
    if (sepIdx >= 0) STATE.periodIdx = sepIdx;
    return health;
  }

  async function reloadDynamicData(keepPeriodId = null) {
    const [health, kab, pts, per, within] = await Promise.all([
      apiJson('/api/health'),
      apiJson('/api/kabupaten'),
      apiJson('/api/embung'),
      apiJson('/api/periods'),
      apiJson('/api/spatial/within-kabupaten'),
    ]);
    DATA.kabupaten = kab;
    DATA.titik = pts;
    DATA.periods = per.periods || [];
    DATA.withinKab = within;

    if (keepPeriodId) {
      const idx = DATA.periods.findIndex((p) => p.period_id === keepPeriodId);
      if (idx >= 0) STATE.periodIdx = idx;
    } else if (STATE.periodIdx >= DATA.periods.length) {
      STATE.periodIdx = Math.max(0, DATA.periods.length - 1);
    }
    return health;
  }

  function createEmbung(payload) {
    return apiJson('/api/embung', { method: 'POST', body: JSON.stringify(payload) });
  }

  function updateEmbung(id, payload) {
    return apiJson(`/api/embung/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }

  function deleteEmbung(id) {
    return apiJson(`/api/embung/${id}`, { method: 'DELETE' });
  }

  function saveSimulationPeriod(payload) {
    return apiJson('/api/periods', { method: 'POST', body: JSON.stringify(payload) });
  }

  function deleteSimulationPeriod(periodId) {
    return apiJson(`/api/periods/${periodId}`, { method: 'DELETE' });
  }

  function queryBuffer(lat, lon, radiusKm) {
    return apiJson(`/api/spatial/buffer?lat=${lat}&lon=${lon}&radius_km=${radiusKm}`);
  }

  function queryPointInPolygon(lat, lon) {
    return apiJson(`/api/spatial/point-in-polygon?lat=${lat}&lon=${lon}`);
  }

  global.WebGisModel = {
    STATE,
    DATA,
    apiJson,
    loadAllData,
    reloadDynamicData,
    createEmbung,
    updateEmbung,
    deleteEmbung,
    saveSimulationPeriod,
    deleteSimulationPeriod,
    queryBuffer,
    queryPointInPolygon,
  };
})(window);
