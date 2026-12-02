/**
 * Aplikasi Utama WebGIS — 5 Peta Wajib (P1-P5), Grafik Tren Chart.js,
 * Live SQLite REST API (Full CRUD) & Kueri Spasial (Buffer + Point-in-Polygon)
 * Proyek Akhir SIG Kelompok IK-05 — Prioritas Pembangunan Embung Provinsi Lampung
 */
(function () {
  'use strict';

  const STATE = {
    dbConnected: false,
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

  const LAYERS = {
    basemaps: {},
    activeBasemap: null,
    prioritas: null,
    thematicPoly: null,
    admin: null,
    labels: null,
    sungai: null,
    bendung: null,
    titik: null,
    bufferGroup: null,
  };

  let map = null;
  let trendChart = null;
  const kabLayerByPcode = new Map();
  const embungLayerById = new Map();

  // Simbolisasi warna wajib
  const PRIO4_COLORS = {
    4: '#15803d', // Sangat tinggi: hijau tua
    3: '#86efac', // Tinggi: hijau muda
    2: '#facc15', // Sedang: kuning
    1: '#dc2626', // Rendah: merah
  };

  // Sequential 5 kelas Curah Hujan Bulanan (mm/bulan) — untuk P3 & P5
  const RAIN5_BREAKS = [75, 150, 225, 300];
  const RAIN5_COLORS = ['#eff6ff', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'];
  const RAIN5_LABELS = [
    '< 75 mm/bln (Sangat Rendah)',
    '75 – 150 mm/bln (Rendah)',
    '150 – 225 mm/bln (Menengah)',
    '225 – 300 mm/bln (Tinggi)',
    '> 300 mm/bln (Sangat Tinggi)',
  ];

  // Sequential 5 kelas Curah Hujan Rerata Bulanan Historis (P3: 189–239 mm/bulan)
  const P3_HIST_BREAKS = [202, 217, 224, 231];
  const P3_HIST_LABELS = [
    '≤ 202 mm/bln (Sangat Rendah)',
    '202 – 217 mm/bln (Rendah)',
    '217 – 224 mm/bln (Menengah)',
    '224 – 231 mm/bln (Tinggi)',
    '> 231 mm/bln (Sangat Tinggi)',
  ];

  // Kualitatif Unique Values Sungai (P2)
  const RIVER_TYPE_COLORS = {
    river: '#1d4ed8',
    canal: '#9333ea',
    stream: '#0d9488',
  };

  const MONTH_NAMES = [
    '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];

  // =========================================================================
  // UTILITAS & NATURAL BREAKS (JENKS 1D UNTUK P4 SUB-MODE 3 KELAS)
  // =========================================================================
  function normalizeKabName(str) {
    return String(str || '')
      .trim()
      .toUpperCase()
      .replace(/^(KABUPATEN|KAB\.|KOTA ADM\.|KOTA)\s+/, '')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  function jenksBreaks(values, numClasses) {
    const sorted = values.slice().sort((a, b) => a - b);
    const n = sorted.length;
    if (n <= numClasses) return sorted.slice(0, numClasses - 1);

    const lower = Array.from({ length: n + 1 }, () => new Array(numClasses + 1).fill(0));
    const vmat = Array.from({ length: n + 1 }, () => new Array(numClasses + 1).fill(Infinity));
    for (let i = 1; i <= numClasses; i++) {
      lower[1][i] = 1;
      vmat[1][i] = 0;
    }
    for (let l = 2; l <= n; l++) {
      let sum = 0, sumSq = 0, w = 0;
      for (let m = 1; m <= l; m++) {
        const li = l - m + 1;
        const val = sorted[li - 1];
        w++; sum += val; sumSq += val * val;
        const variance = sumSq - (sum * sum) / w;
        const prev = li - 1;
        if (prev !== 0) {
          for (let j = 2; j <= numClasses; j++) {
            if (vmat[l][j] >= variance + vmat[prev][j - 1]) {
              lower[l][j] = li;
              vmat[l][j] = variance + vmat[prev][j - 1];
            }
          }
        }
      }
      lower[l][1] = 1;
      vmat[l][1] = sumSq - (sum * sum) / w;
    }
    const breaks = [];
    let k = n;
    for (let j = numClasses; j >= 2; j--) {
      const idx = lower[k][j] - 2;
      breaks.unshift(sorted[Math.max(0, idx)]);
      k = lower[k][j] - 1;
    }
    return breaks;
  }

  function getSeqColor(val, breaks, colors) {
    if (!Number.isFinite(val)) return '#cbd5e1';
    for (let i = 0; i < breaks.length; i++) {
      if (val <= breaks[i]) return colors[i];
    }
    return colors[colors.length - 1];
  }

  function getSpiColor(spi) {
    if (!Number.isFinite(spi)) return '#cbd5e1';
    if (spi <= -2.0) return '#7f1d1d';
    if (spi <= -1.5) return '#dc2626';
    if (spi <= -1.0) return '#f97316';
    if (spi < 1.0) return '#f8fafc';
    if (spi < 1.5) return '#93c5fd';
    if (spi < 2.0) return '#2563eb';
    return '#1e3a8a';
  }

  function getSpiPillClass(spi) {
    if (spi <= -1.5) return 'spi-dry-ext';
    if (spi <= -1.0) return 'spi-dry-mod';
    if (spi < 1.0) return 'spi-normal';
    return 'spi-wet';
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3600);
  }

  function formatId(num, decimals = 2) {
    if (!Number.isFinite(Number(num))) return '-';
    return Number(num).toLocaleString('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    return body;
  }

  // =========================================================================
  // INISIALISASI PETA & BASEMAP
  // =========================================================================
  function initMap() {
    map = L.map('map', {
      center: [-4.85, 105.05],
      zoom: 8,
      minZoom: 7,
      maxZoom: 16,
      zoomControl: true,
    });

    LAYERS.basemaps.osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    });
    LAYERS.basemaps.sat = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Tiles &copy; Esri — World Imagery', maxZoom: 18 }
    );
    LAYERS.basemaps.light = L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
      { attribution: '&copy; OpenStreetMap &copy; CARTO', maxZoom: 19 }
    );

    LAYERS.activeBasemap = LAYERS.basemaps.osm.addTo(map);
    LAYERS.bufferGroup = L.layerGroup().addTo(map);
    LAYERS.labels = L.layerGroup();
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

    map.on('mousemove', (e) => {
      document.getElementById('coordPill').textContent =
        `CRS: EPSG:4326 • Lat: ${e.latlng.lat.toFixed(4)}, Lon: ${e.latlng.lng.toFixed(4)}`;
    });
    map.on('click', onMapClick);
  }

  // =========================================================================
  // MEMUAT DATA LANGSUNG DARI DATABASE SQLITE
  // =========================================================================
  async function loadAllFromDatabase() {
    try {
      const health = await apiJson('/api/health');
      STATE.dbConnected = health.status === 'ok';
      updateDbBadge(health);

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
      console.warn('API SQLite tidak tersedia, fallback statis:', err);
      STATE.dbConnected = false;
      document.getElementById('dbDot').classList.add('offline');
      document.getElementById('dbStatusText').textContent = 'Mode Statis (Tanpa DB)';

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

    const selKab = document.getElementById('embKabSelect');
    selKab.innerHTML = '';
    for (const f of DATA.kabupaten.features) {
      const pcode = f.properties.pcode;
      const nama = f.properties.kabupaten;
      DATA.nameToPcode.set(normalizeKabName(nama), pcode);
      DATA.nameToPcode.set(pcode.toUpperCase(), pcode);
      const opt = document.createElement('option');
      opt.value = pcode;
      opt.textContent = nama;
      selKab.appendChild(opt);
    }
    DATA.nameToPcode.set('TULANGBAWANG', 'ID1808');
    DATA.nameToPcode.set('BANDAR LAMPUNG', 'ID1871');
    DATA.nameToPcode.set('METRO', 'ID1872');
    DATA.nameToPcode.set('TUBABA', 'ID1812');

    const sepIdx = DATA.periods.findIndex((p) => p.period_id === '2026-09');
    if (sepIdx >= 0) STATE.periodIdx = sepIdx;
  }

  function updateDbBadge(health) {
    document.getElementById('dbDot').classList.remove('offline');
    const c = health.counts;
    const tag = String(health.engine || '').toLowerCase().includes('postgis')
      ? 'PostGIS Cloud'
      : 'SQLite Lokal';
    document.getElementById('dbStatusText').textContent =
      `${tag} (${c.titik_embung} Embung • ${c.titik_bendung || 0} Bendung • ${c.periode_spi} Bln)`;
  }

  async function reloadDynamicDataFromDb(keepPeriodId = null) {
    const [health, kab, pts, per, within] = await Promise.all([
      apiJson('/api/health'),
      apiJson('/api/kabupaten'),
      apiJson('/api/embung'),
      apiJson('/api/periods'),
      apiJson('/api/spatial/within-kabupaten'),
    ]);
    updateDbBadge(health);
    DATA.kabupaten = kab;
    DATA.titik = pts;
    DATA.periods = per.periods || [];
    DATA.withinKab = within;

    if (keepPeriodId) {
      const idx = DATA.periods.findIndex((p) => p.period_id === keepPeriodId);
      if (idx >= 0) STATE.periodIdx = idx;
    } else if (STATE.periodIdx >= DATA.periods.length) {
      STATE.periodIdx = DATA.periods.length - 1;
    }

    rebuildEmbungLayer();
    rebuildTimeSliderTicks();
    refreshAll();
    if (STATE.lastBufferPoint) {
      await runBufferQuery(STATE.lastBufferPoint.lat, STATE.lastBufferPoint.lon, STATE.bufferRadiusKm);
    }
  }

  // =========================================================================
  // MEMBANGUN LAYER LEAFLET (P1-P5, SUNGAI, BENDUNG, EMBUNG, LABEL)
  // =========================================================================
  function buildLayers() {
    // 1. Poligon Prioritas 4 Kelas (Raster 500 m, untuk P4 raster4)
    LAYERS.prioritas = L.geoJSON(DATA.prioritas, {
      style: (feat) => ({
        fillColor: PRIO4_COLORS[feat.properties.kelas_id] || '#cbd5e1',
        fillOpacity: 0.72,
        color: '#ffffff',
        weight: 0.4,
      }),
      onEachFeature: (feat, layer) => {
        layer.bindTooltip(
          `<strong>Kelas: ${feat.properties.prioritas}</strong><br/>Luas Provinsi: ${formatId(feat.properties.luas_km2, 1)} km²`,
          { sticky: true }
        );
      },
    }).addTo(map);

    // 2. Poligon Tematik Kabupaten (untuk P1, P3, P4 jenks3, P5 rain & spi)
    LAYERS.thematicPoly = L.geoJSON(DATA.kabupaten, {
      style: { fillOpacity: 0, weight: 0 },
      onEachFeature: (feat, layer) => {
        const pcode = feat.properties.pcode;
        layer.on('click', (ev) => {
          if (STATE.mapMode) return;
          L.DomEvent.stopPropagation(ev);
          selectKabupaten(pcode);
        });
        layer.bindTooltip(() => buildKabTooltip(pcode), { sticky: true });
      },
    }).addTo(map);

    // 3. Batas 15 Kabupaten/Kota & Label Nama Wilayah
    LAYERS.admin = L.geoJSON(DATA.kabupaten, {
      style: { fillColor: '#ffffff', fillOpacity: 0.01, color: '#1e293b', weight: 1.4 },
      onEachFeature: (feat, layer) => {
        const pcode = feat.properties.pcode;
        kabLayerByPcode.set(pcode, layer);

        // Buat label permanen pada pusat bounds poligon
        const center = layer.getBounds().getCenter();
        const shortName = feat.properties.kabupaten
          .replace('Kota Bandar Lampung', 'B. Lampung')
          .replace('Kota Metro', 'Metro')
          .replace('Tulang Bawang Barat', 'Tubaba');
        L.marker(center, { opacity: 0, interactive: false })
          .bindTooltip(shortName, { permanent: true, direction: 'center', className: 'kab-label-tip' })
          .addTo(LAYERS.labels);

        layer.on('click', (ev) => {
          if (STATE.mapMode) return;
          L.DomEvent.stopPropagation(ev);
          selectKabupaten(pcode);
        });
        layer.on('mouseover', () => {
          if (!STATE.mapMode) layer.setStyle({ weight: 2.5, color: '#0369a1' });
        });
        layer.on('mouseout', () => applyAdminStyles());
        layer.bindTooltip(() => buildKabTooltip(pcode), { sticky: true });
      },
    }).addTo(map);

    // 4. Jaringan Sungai OSM (berubah warna Unique Values saat P2!)
    LAYERS.sungai = L.geoJSON(DATA.sungai, {
      style: (feat) => styleRiverFeature(feat),
      onEachFeature: (feat, layer) => {
        const p = feat.properties;
        layer.bindTooltip(
          `<strong>${escapeHtml(p.nama || 'Alur Sungai OSM')}</strong><br/>Tipe: ${escapeHtml(p.tipe)} • Panjang: ${formatId(p.panjang_km, 2)} km`,
          { sticky: true }
        );
      },
    }).addTo(map);

    // 5. 6 Titik Bendung / Bendungan Eksisting (SQLite, untuk P2 & overlay)
    buildBendungLayer();

    // 6. 21+ Titik Potensial Embung (SQLite, Full CRUD)
    rebuildEmbungLayer();

    map.fitBounds(LAYERS.admin.getBounds().pad(0.06));
  }

  function styleRiverFeature(feat) {
    const tipe = feat.properties.tipe || 'river';
    if (STATE.activeMap === 'P2') {
      return {
        color: RIVER_TYPE_COLORS[tipe] || '#1d4ed8',
        weight: tipe === 'river' ? 2.1 : 1.5,
        opacity: 0.92,
      };
    }
    return { color: '#0284c7', weight: 1.4, opacity: 0.82 };
  }

  function buildBendungLayer() {
    if (LAYERS.bendung && map.hasLayer(LAYERS.bendung)) map.removeLayer(LAYERS.bendung);
    const diamondIcon = L.divIcon({
      className: '',
      html: '<div style="width:13px;height:13px;background:#ea580c;border:2px solid #fff;box-shadow:0 0 0 1.5px #9a3412;transform:rotate(45deg);"></div>',
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });

    LAYERS.bendung = L.geoJSON(DATA.bendung, {
      pointToLayer: (_f, latlng) => L.marker(latlng, { icon: diamondIcon }),
      onEachFeature: (feat, layer) => {
        const p = feat.properties;
        const html = `
          <div class="embung-popup">
            <h4>${escapeHtml(p.kode)} — ${escapeHtml(p.nama_bendung)}</h4>
            <span class="pop-badge" style="background:#ffedd5;color:#9a3412">${escapeHtml(p.jenis)} • ${escapeHtml(p.status)}</span>
            <table>
              <tr><td>Kabupaten/Kota</td><td><strong>${escapeHtml(p.kabupaten)}</strong></td></tr>
              <tr><td>Wilayah DAS</td><td>${escapeHtml(p.nama_das)}</td></tr>
              <tr><td>Fungsi Utama</td><td>${escapeHtml(p.fungsi)}</td></tr>
              <tr><td>Koordinat WGS84</td><td><code>${Number(p.lat_wgs84).toFixed(5)}, ${Number(p.lon_wgs84).toFixed(5)}</code></td></tr>
            </table>
            <div class="popup-actions">
              <button class="btn btn-xs btn-primary" data-bdg-buf="1">Analisis Buffer dari Bendung Ini</button>
            </div>
          </div>`;
        layer.bindPopup(html, { maxWidth: 310 });
        layer.on('popupopen', (ev) => {
          const btn = ev.popup.getElement()?.querySelector('[data-bdg-buf]');
          if (btn) {
            btn.addEventListener('click', () => {
              map.closePopup();
              switchRightTab('spatial');
              runBufferQuery(p.lat_wgs84, p.lon_wgs84, STATE.bufferRadiusKm);
            });
          }
        });
      },
    });

    if (document.getElementById('chkBendung').checked) LAYERS.bendung.addTo(map);
    document.getElementById('lblBendungLayer').textContent = `${DATA.bendung.features.length} Bendung Eksisting`;
  }

  function rebuildEmbungLayer() {
    if (LAYERS.titik && map.hasLayer(LAYERS.titik)) map.removeLayer(LAYERS.titik);
    embungLayerById.clear();

    LAYERS.titik = L.geoJSON(DATA.titik, {
      pointToLayer: (feat, latlng) => {
        const isUserAdded = feat.properties.sumber_input === 'Input Dinamis WebGIS';
        return L.circleMarker(latlng, {
          radius: isUserAdded ? 8 : 7,
          fillColor: isUserAdded ? '#059669' : '#1e3a8a',
          color: '#ffffff',
          weight: 2,
          opacity: 1,
          fillOpacity: 0.95,
        });
      },
      onEachFeature: (feat, layer) => {
        const p = feat.properties;
        embungLayerById.set(p.id, layer);
        const crudBtns = STATE.dbConnected
          ? `
            <div class="popup-actions">
              <button class="btn btn-xs btn-outline" data-pop-act="edit" data-id="${p.id}">Ubah</button>
              <button class="btn btn-xs btn-danger" data-pop-act="delete" data-id="${p.id}">Hapus</button>
              <button class="btn btn-xs btn-primary" data-pop-act="buffer" data-id="${p.id}" style="margin-left:auto">Buffer</button>
            </div>`
          : '';
        const html = `
          <div class="embung-popup">
            <h4>#${p.id} — ${escapeHtml(p.nama_lokasi)}</h4>
            <span class="pop-badge">${escapeHtml(p.prioritas)} • Skor WO ${formatId(p.nilai_skor, 2)}</span>
            <table>
              <tr><td>Kabupaten/Kota</td><td><strong>${escapeHtml(p.kabupaten)}</strong></td></tr>
              <tr><td>Sumber</td><td>${escapeHtml(p.sumber_input || 'Analisis Raster Fase 4')}</td></tr>
              <tr><td>Elevasi / Lereng</td><td>${formatId(p.elevasi_m, 1)} m • ${formatId(p.slope_deg, 2)}°</td></tr>
              <tr><td>Jarak Sungai</td><td>${formatId(p.jarak_sungai_m, 0)} m</td></tr>
              <tr><td>Koordinat WGS84</td><td><code>${Number(p.lat_wgs84).toFixed(5)}, ${Number(p.lon_wgs84).toFixed(5)}</code></td></tr>
            </table>
            <div class="pop-note">${escapeHtml(p.keterangan)}</div>
            ${crudBtns}
          </div>`;
        layer.bindPopup(html, { maxWidth: 325 });
        layer.on('popupopen', (ev) => {
          const el = ev.popup.getElement();
          if (!el) return;
          el.querySelectorAll('[data-pop-act]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const act = btn.dataset.popAct;
              const id = Number(btn.dataset.id);
              map.closePopup();
              if (act === 'edit') openEditEmbungModal(id);
              else if (act === 'delete') deleteEmbungById(id);
              else if (act === 'buffer') {
                switchRightTab('spatial');
                runBufferQuery(p.lat_wgs84, p.lon_wgs84, STATE.bufferRadiusKm);
              }
            });
          });
        });
      },
    });

    if (document.getElementById('chkPoints').checked) LAYERS.titik.addTo(map);
    const totalPts = DATA.titik.features.length;
    document.getElementById('kpiEmbungCount').textContent = `${totalPts} Titik`;
    document.getElementById('lblPointsLayer').textContent = `Titik Embung (${totalPts})`;
  }

  // =========================================================================
  // PERHITUNGAN DATA AKTIF & JENKS 3 KELAS (P4)
  // =========================================================================
  function getActiveRows() {
    const period = DATA.periods[STATE.periodIdx];
    const scaleKey = STATE.spiScale;
    const skorKey = `skor_${scaleKey}`;
    const pipCountMap = new Map();
    if (DATA.withinKab?.per_kabupaten) {
      DATA.withinKab.per_kabupaten.forEach((k) => pipCountMap.set(k.pcode, k.jumlah_embung_pip));
    }

    const rows = DATA.kabupaten.features.map((f) => {
      const p = f.properties;
      const pcode = p.pcode;
      const rec = period.data[pcode];
      const spiVal = rec[scaleKey];
      const skorSpi = rec[skorKey];
      const isBaselineExact = period.period_id === '2026-09' && scaleKey === 'spi_3';
      const woScore = isBaselineExact
        ? Number(p.rerata_skor_wo)
        : Number((0.4 * skorSpi + Number(p.komponen_non_spi_wo)).toFixed(4));

      return {
        pcode,
        kabupaten: p.kabupaten,
        chMm: rec.ch_mm,
        chHistMonthMm: Number((p.ch_tahunan_hist_mm / 12.0).toFixed(1)),
        spiVal,
        skorSpi,
        katSpi: SpiMath.classifySpiWmo(spiVal),
        woScore,
        prioritas: SpiMath.classifyPriority(woScore),
        luasSt: p.luas_sangat_tinggi_km2,
        pctSt: p.pct_sangat_tinggi,
        pipCount: pipCountMap.has(pcode) ? pipCountMap.get(pcode) : (p.jumlah_embung_pip || 0),
      };
    });

    // Hitung batas 3 kelas Jenks Natural Breaks untuk sub-mode P4 (Prioritas Rendah/Sedang/Tinggi)
    const jBreaks = jenksBreaks(rows.map((r) => r.woScore), 3);
    const ranked = [...rows].sort((a, b) => b.woScore - a.woScore || b.luasSt - a.luasSt);
    const rankMap = new Map(ranked.map((r, i) => [r.pcode, i + 1]));
    rows.forEach((r) => {
      r.rank = rankMap.get(r.pcode);
      r.jenksBreaks = jBreaks;
      if (r.woScore <= jBreaks[0]) r.jenksClass = 'Prioritas Rendah';
      else if (r.woScore <= jBreaks[1]) r.jenksClass = 'Prioritas Sedang';
      else r.jenksClass = 'Prioritas Tinggi';
    });
    return rows;
  }

  function getRowByPcode(pcode) {
    return getActiveRows().find((r) => r.pcode === pcode);
  }

  function buildKabTooltip(pcode) {
    const r = getRowByPcode(pcode);
    if (!r) return pcode;
    const per = DATA.periods[STATE.periodIdx];
    return `
      <strong>#${r.rank} ${r.kabupaten}</strong><br/>
      Periode: ${per.label}<br/>
      Curah Hujan: <strong>${formatId(r.chMm, 1)} mm/bln</strong> (Hist. ${formatId(r.chHistMonthMm, 1)})<br/>
      ${STATE.spiScale.toUpperCase().replace('_', '-')}: <strong>${formatId(r.spiVal, 2)}</strong> (${r.katSpi})<br/>
      Skor WO: <strong>${formatId(r.woScore, 2)}</strong> • Titik Embung (PIP): <strong>${r.pipCount}</strong>
    `;
  }

  // =========================================================================
  // PENGGANTIAN 5 PETA WAJIB (P1 – P5)
  // =========================================================================
  function setActiveMap(pCode) {
    STATE.activeMap = pCode;
    document.querySelectorAll('.p-card').forEach((el) =>
      el.classList.toggle('active', el.dataset.pmap === pCode)
    );

    // Otomatis aktifkan label di P1, bendung & sungai di P2
    const chkLabels = document.getElementById('chkLabels');
    const chkBendung = document.getElementById('chkBendung');
    const chkRivers = document.getElementById('chkRivers');

    if (pCode === 'P1') {
      chkLabels.checked = true;
      if (!map.hasLayer(LAYERS.labels)) LAYERS.labels.addTo(map);
    }
    if (pCode === 'P2') {
      chkBendung.checked = true;
      chkRivers.checked = true;
      if (!map.hasLayer(LAYERS.bendung)) LAYERS.bendung.addTo(map);
      if (!map.hasLayer(LAYERS.sungai)) LAYERS.sungai.addTo(map);
    }

    refreshAll();
  }

  // =========================================================================
  // GRAFIK TREN DUAL-AXIS (CHART.JS: CURAH HUJAN mm/bulan + SPI BULANAN)
  // =========================================================================
  function renderTrendChart() {
    const canvas = document.getElementById('trendChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const pcode = STATE.selectedPcode;
    const scaleKey = STATE.spiScale;
    const labels = DATA.periods.map((p) => p.period_id.slice(2) + (p.is_simulation ? '★' : p.n_dekad < 3 ? '*' : ''));

    const rainData = [];
    const spiData = [];
    let regionName = 'Rata-rata Provinsi Lampung (15 Kab/Kota)';

    if (pcode) {
      const f = DATA.kabupaten.features.find((x) => x.properties.pcode === pcode);
      regionName = f ? f.properties.kabupaten : pcode;
    }

    for (const per of DATA.periods) {
      if (pcode && per.data[pcode]) {
        rainData.push(Number(per.data[pcode].ch_mm));
        spiData.push(Number(per.data[pcode][scaleKey]));
      } else {
        const vals = Object.values(per.data);
        const avgR = vals.reduce((a, b) => a + Number(b.ch_mm), 0) / vals.length;
        const avgS = vals.reduce((a, b) => a + Number(b[scaleKey]), 0) / vals.length;
        rainData.push(Number(avgR.toFixed(1)));
        spiData.push(Number(avgS.toFixed(2)));
      }
    }

    document.getElementById('chartRegionTitle').textContent = regionName;
    document.getElementById('btnResetChartRegion').hidden = !pcode;

    const activeIdx = STATE.periodIdx;
    const barColors = rainData.map((_v, i) =>
      i === activeIdx ? 'rgba(3, 105, 161, 0.92)' : 'rgba(56, 189, 248, 0.55)'
    );

    if (trendChart) {
      trendChart.data.labels = labels;
      trendChart.data.datasets[0].data = rainData;
      trendChart.data.datasets[0].backgroundColor = barColors;
      trendChart.data.datasets[1].label = scaleKey.toUpperCase().replace('_', '-');
      trendChart.data.datasets[1].data = spiData;
      trendChart.update('none');
      return;
    }

    trendChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: 'Curah Hujan (mm/bln)',
            data: rainData,
            backgroundColor: barColors,
            borderRadius: 4,
            yAxisID: 'yRain',
            order: 2,
          },
          {
            type: 'line',
            label: scaleKey.toUpperCase().replace('_', '-'),
            data: spiData,
            borderColor: '#dc2626',
            backgroundColor: '#dc2626',
            borderWidth: 2.2,
            pointRadius: 3.2,
            tension: 0.25,
            yAxisID: 'ySpi',
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { boxWidth: 10, font: { size: 10, family: 'Plus Jakarta Sans' }, padding: 8 },
          },
        },
        scales: {
          x: { ticks: { font: { size: 9, family: 'JetBrains Mono' } }, grid: { display: false } },
          yRain: {
            type: 'linear',
            position: 'left',
            beginAtZero: true,
            title: { display: true, text: 'mm', font: { size: 9.5 } },
            ticks: { font: { size: 9 } },
          },
          ySpi: {
            type: 'linear',
            position: 'right',
            min: -2.5,
            max: 2.5,
            title: { display: true, text: 'SPI', font: { size: 9.5 } },
            ticks: { font: { size: 9 } },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });
  }

  // =========================================================================
  // REFRESH SELURUH UI & SIMBOLOGI PETA P1-P5
  // =========================================================================
  function refreshAll() {
    const rows = getActiveRows();
    const rowMap = new Map(rows.map((r) => [r.pcode, r]));
    const per = DATA.periods[STATE.periodIdx];
    const pMap = STATE.activeMap;

    // 1. Tampilkan/Sembunyikan poligon raster P4 (4 kelas)
    const showRaster4 = pMap === 'P4' && STATE.p4Sub === 'raster4';
    if (showRaster4) {
      if (!map.hasLayer(LAYERS.prioritas)) LAYERS.prioritas.addTo(map);
    } else {
      if (map.hasLayer(LAYERS.prioritas)) map.removeLayer(LAYERS.prioritas);
    }

    // 2. Styling poligon tematik kabupaten berdasarkan P1–P5
    const jenksColors = ['#facc15', '#86efac', '#15803d']; // Rendah, Sedang, Tinggi (sequential hijau)
    LAYERS.thematicPoly.setStyle((feat) => {
      const r = rowMap.get(feat.properties.pcode);
      if (!r) return { fillOpacity: 0, weight: 0 };

      if (pMap === 'P1') {
        return { fillColor: '#dbeafe', fillOpacity: 0.58, color: '#1e293b', weight: 1.4 };
      }
      if (pMap === 'P2') {
        return { fillColor: '#f8fafc', fillOpacity: 0.45, color: '#64748b', weight: 1.0 };
      }
      if (pMap === 'P3') {
        return {
          fillColor: getSeqColor(r.chHistMonthMm, P3_HIST_BREAKS, RAIN5_COLORS),
          fillOpacity: 0.78,
          color: '#334155',
          weight: 1.1,
        };
      }
      if (pMap === 'P4' && STATE.p4Sub === 'jenks3') {
        const b = r.jenksBreaks;
        const c = r.woScore <= b[0] ? jenksColors[0] : r.woScore <= b[1] ? jenksColors[1] : jenksColors[2];
        return { fillColor: c, fillOpacity: 0.76, color: '#1e293b', weight: 1.1 };
      }
      if (pMap === 'P5') {
        const fill = STATE.p5Sub === 'rain'
          ? getSeqColor(r.chMm, RAIN5_BREAKS, RAIN5_COLORS)
          : getSpiColor(r.spiVal);
        return { fillColor: fill, fillOpacity: 0.78, color: '#334155', weight: 1.1 };
      }
      return { fillOpacity: 0, weight: 0 };
    });

    // 3. Perbarui simbologi sungai (Unique Values di P2 vs Biru tunggal di lainnya)
    if (LAYERS.sungai) {
      LAYERS.sungai.setStyle((feat) => styleRiverFeature(feat));
    }

    // Pastikan urutan layer benar (titik & bendung selalu di atas)
    LAYERS.admin.bringToFront();
    if (map.hasLayer(LAYERS.sungai)) LAYERS.sungai.bringToFront();
    if (map.hasLayer(LAYERS.titik)) LAYERS.titik.bringToFront();

    // 4. KPI ringkas
    const avgRain = rows.reduce((a, b) => a + b.chMm, 0) / rows.length;
    const avgSpi = rows.reduce((a, b) => a + b.spiVal, 0) / rows.length;
    const avgWo = rows.reduce((a, b) => a + b.woScore, 0) / rows.length;
    document.getElementById('kpiAvgRain').textContent = `${formatId(avgRain, 1)} mm`;
    document.getElementById('kpiAvgSpi').textContent = formatId(avgSpi, 2);
    document.getElementById('kpiAvgWoSmall').textContent = `WO ${formatId(avgWo, 2)}`;
    document.getElementById('kpiPeriodShort').textContent = per.period_id;

    // 5. Time Dock
    document.getElementById('timeLabel').textContent = per.label;
    document.getElementById('timeSub').textContent =
      `${pMap} • ${STATE.spiScale.toUpperCase().replace('_', '-')} • ` +
      (per.is_simulation
        ? 'Periode simulasi tersimpan di SQLite DB'
        : per.n_dekad === 3
          ? `3 dekad (${per.version})`
          : 'Parsial Dekad-1 (rolling apple-to-apple)');
    document.getElementById('timeBadge').textContent = `Bulan ${STATE.periodIdx + 1}/${DATA.periods.length}`;
    document.getElementById('btnDeletePeriod').hidden = !(STATE.dbConnected && per.is_simulation);

    applyAdminStyles();
    renderLegend(rows);
    renderTrendChart();
    renderTable(rows);
    renderSpatialFilter(rows);
    if (STATE.selectedPcode) {
      renderDetail(rows.find((r) => r.pcode === STATE.selectedPcode));
    }
  }

  function getFilteredPcodes(rows) {
    const f = STATE.spatialFilter;
    if (f === 'wo_st') return new Set(rows.filter((r) => r.woScore >= 4.0).map((r) => r.pcode));
    if (f === 'spi_st') return new Set(rows.filter((r) => r.spiVal <= -1.5).map((r) => r.pcode));
    if (f === 'pip_ge2') return new Set(rows.filter((r) => r.pipCount >= 2).map((r) => r.pcode));
    return null;
  }

  function applyAdminStyles() {
    const rows = getActiveRows();
    const matchSet = getFilteredPcodes(rows);
    kabLayerByPcode.forEach((lyr, code) => {
      const isSel = STATE.selectedPcode === code;
      const isMatch = matchSet ? matchSet.has(code) : false;
      lyr.setStyle({
        weight: isSel ? 3.0 : isMatch ? 2.6 : 1.4,
        color: isSel ? '#0369a1' : isMatch ? '#d97706' : '#1e293b',
        fillColor: isMatch ? '#f59e0b' : '#ffffff',
        fillOpacity: isMatch ? 0.22 : 0.01,
      });
    });
  }

  function renderLegend(rows) {
    const box = document.getElementById('legendBox');
    const pMap = STATE.activeMap;
    let html = '';

    if (pMap === 'P1') {
      html += `
        <div class="legend-title">P1 — Administrasi Lampung</div>
        <div class="legend-item"><span class="swatch" style="background:#dbeafe;border-color:#1e293b"></span> 15 Kabupaten/Kota (Simbol Tunggal)</div>
      `;
    } else if (pMap === 'P2') {
      html += `
        <div class="legend-title">P2 — Sungai (Unique Values) &amp; Bendung</div>
        <div class="legend-item"><span class="swatch-line" style="background:#1d4ed8"></span> Sungai Utama (River)</div>
        <div class="legend-item"><span class="swatch-line" style="background:#9333ea"></span> Saluran / Kanal (Canal)</div>
        <div class="legend-item"><span class="swatch-line" style="background:#0d9488"></span> Anak Sungai (Stream)</div>
        <div class="legend-item"><span class="swatch-diamond"></span> 6 Bendung/Bendungan Eksisting</div>
      `;
    } else if (pMap === 'P3') {
      html += `<div class="legend-title">P3 — Curah Hujan Rerata Historis</div>`;
      P3_HIST_LABELS.forEach((lbl, i) => {
        html += `<div class="legend-item"><span class="swatch" style="background:${RAIN5_COLORS[i]}"></span> ${lbl}</div>`;
      });
    } else if (pMap === 'P4' && STATE.p4Sub === 'raster4') {
      html += `
        <div class="legend-title">P4 — Prioritas Embung (4 Kelas Raster)</div>
        <div class="legend-item"><span class="swatch" style="background:${PRIO4_COLORS[4]}"></span> Sangat tinggi (4,00–5,00)</div>
        <div class="legend-item"><span class="swatch" style="background:${PRIO4_COLORS[3]}"></span> Tinggi (3,00–3,99)</div>
        <div class="legend-item"><span class="swatch" style="background:${PRIO4_COLORS[2]}"></span> Sedang (2,00–2,99)</div>
        <div class="legend-item"><span class="swatch" style="background:${PRIO4_COLORS[1]}"></span> Rendah (1,00–1,99)</div>
      `;
    } else if (pMap === 'P4' && STATE.p4Sub === 'jenks3') {
      const b = rows[0]?.jenksBreaks || [3.7, 4.15];
      html += `
        <div class="legend-title">P4 — Prioritas (3 Kelas Jenks Kab)</div>
        <div class="legend-item"><span class="swatch" style="background:#15803d"></span> Prioritas Tinggi (&gt; ${formatId(b[1], 2)})</div>
        <div class="legend-item"><span class="swatch" style="background:#86efac"></span> Prioritas Sedang (${formatId(b[0], 2)}–${formatId(b[1], 2)})</div>
        <div class="legend-item"><span class="swatch" style="background:#facc15"></span> Prioritas Rendah (≤ ${formatId(b[0], 2)})</div>
      `;
    } else if (pMap === 'P5' && STATE.p5Sub === 'rain') {
      html += `<div class="legend-title">P5 — Curah Hujan Bulanan (Sequential)</div>`;
      RAIN5_LABELS.forEach((lbl, i) => {
        html += `<div class="legend-item"><span class="swatch" style="background:${RAIN5_COLORS[i]}"></span> ${lbl}</div>`;
      });
    } else {
      html += `
        <div class="legend-title">P5 — ${STATE.spiScale.toUpperCase().replace('_', '-')} (Diverging)</div>
        <div class="legend-item"><span class="swatch" style="background:#7f1d1d"></span> ≤ -2,00 Kering Ekstrem (5)</div>
        <div class="legend-item"><span class="swatch" style="background:#dc2626"></span> -1,99..-1,50 Sangat Kering (5)</div>
        <div class="legend-item"><span class="swatch" style="background:#f97316"></span> -1,49..-1,00 Kering Sedang (4)</div>
        <div class="legend-item"><span class="swatch" style="background:#f8fafc"></span> -0,99..0,99 Normal (3)</div>
        <div class="legend-item"><span class="swatch" style="background:#93c5fd"></span> 1,00..1,49 Basah Sedang (2)</div>
        <div class="legend-item"><span class="swatch" style="background:#2563eb"></span> ≥ 1,50 Sangat Basah (1)</div>
      `;
    }

    html += `
      <div style="margin-top:6px;padding-top:6px;border-top:1px solid #e2e8f0">
        ${pMap !== 'P2' ? '<div class="legend-item"><span class="swatch-line" style="background:#0284c7"></span> Jaringan Sungai OSM</div>' : ''}
        ${pMap !== 'P2' ? '<div class="legend-item"><span class="swatch-diamond"></span> 6 Bendung Eksisting</div>' : ''}
        <div class="legend-item"><span class="swatch-dot" style="background:#1e3a8a"></span> Titik Embung (Raster Fase 4)</div>
        <div class="legend-item"><span class="swatch-dot" style="background:#059669"></span> Titik Tambahan Web (DB)</div>
      </div>
    `;
    box.innerHTML = html;
  }

  function renderTable(rows) {
    const q = STATE.searchQuery.trim().toLowerCase();
    let list = q ? rows.filter((r) => r.kabupaten.toLowerCase().includes(q)) : [...rows];
    const key = STATE.sortKey;
    const dir = STATE.sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => (typeof a[key] === 'string' ? a[key].localeCompare(b[key]) * dir : (a[key] - b[key]) * dir));

    document.querySelectorAll('#rankTable th.sortable').forEach((th) => {
      th.classList.remove('sorted-asc', 'sorted-desc');
      if (th.dataset.sort === key) th.classList.add(STATE.sortDir === 'asc' ? 'sorted-asc' : 'sorted-desc');
    });

    const tbody = document.getElementById('rankTableBody');
    tbody.innerHTML = list
      .map(
        (r) => `
        <tr data-pcode="${r.pcode}" class="${STATE.selectedPcode === r.pcode ? 'selected' : ''}">
          <td><strong>${r.rank}</strong></td>
          <td>${escapeHtml(r.kabupaten)}</td>
          <td class="num">${formatId(r.chMm, 0)}</td>
          <td class="num"><span class="pill-spi ${getSpiPillClass(r.spiVal)}">${formatId(r.spiVal, 2)}</span></td>
          <td class="num"><strong>${formatId(r.woScore, 2)}</strong></td>
          <td class="num"><span class="pip-badge">${r.pipCount}</span></td>
        </tr>`
      )
      .join('');

    tbody.querySelectorAll('tr').forEach((tr) => {
      tr.addEventListener('click', () => selectKabupaten(tr.dataset.pcode, true));
    });
  }

  function selectKabupaten(pcode, zoomTo = false) {
    STATE.selectedPcode = pcode;
    applyAdminStyles();
    const lyr = kabLayerByPcode.get(pcode);
    if (zoomTo && lyr) map.fitBounds(lyr.getBounds().pad(0.25));
    renderTrendChart();
    renderDetail(getRowByPcode(pcode));
    renderTable(getActiveRows());
  }

  function renderDetail(r) {
    const card = document.getElementById('detailCard');
    if (!r) { card.hidden = true; return; }
    card.hidden = false;
    document.getElementById('detailTitle').textContent = `Detail: ${r.kabupaten} (Peringkat #${r.rank})`;
    document.getElementById('detailGrid').innerHTML = `
      <div class="detail-cell"><span>Skor Prioritas WO</span><strong>${formatId(r.woScore, 2)} (${r.prioritas})</strong></div>
      <div class="detail-cell"><span>Curah Hujan / ${STATE.spiScale.toUpperCase().replace('_', '-')}</span><strong>${formatId(r.chMm, 1)} mm • ${formatId(r.spiVal, 2)}</strong></div>
      <div class="detail-cell"><span>Titik Embung (PIP)</span><strong>${r.pipCount} titik di wilayah</strong></div>
      <div class="detail-cell"><span>Luas Sangat Tinggi</span><strong>${formatId(r.luasSt, 1)} km² (${formatId(r.pctSt, 1)}%)</strong></div>
    `;
  }

  // =========================================================================
  // KUERI SPASIAL: BUFFER / RADIUS + POINT-IN-POLYGON FILTER
  // =========================================================================
  async function runBufferQuery(lat, lon, radiusKm) {
    if (!STATE.dbConnected) {
      showToast('Kueri buffer memerlukan server SQLite aktif.');
      return;
    }
    STATE.lastBufferPoint = { lat, lon };
    const box = document.getElementById('bufferResultBox');
    box.innerHTML = '<div class="spatial-summary">Menjalankan kueri buffer Haversine di server SQLite...</div>';

    try {
      const res = await apiJson(`/api/spatial/buffer?lat=${lat}&lon=${lon}&radius_km=${radiusKm}`);
      LAYERS.bufferGroup.clearLayers();

      const circle = L.circle([lat, lon], {
        radius: radiusKm * 1000,
        color: '#0284c7', weight: 2, dashArray: '6, 4',
        fillColor: '#38bdf8', fillOpacity: 0.14,
      }).addTo(LAYERS.bufferGroup);

      L.circleMarker([lat, lon], {
        radius: 6, fillColor: '#dc2626', color: '#fff', weight: 2, fillOpacity: 1,
      })
        .bindTooltip(`Pusat Buffer (${res.lokasi_wilayah.kabupaten})`, { direction: 'top' })
        .addTo(LAYERS.bufferGroup);

      for (const e of res.embung_terdekat) {
        L.polyline([[lat, lon], [e.lat_wgs84, e.lon_wgs84]], {
          color: '#1e3a8a', weight: 1.5, dashArray: '3, 4', opacity: 0.75,
        }).addTo(LAYERS.bufferGroup);
      }

      map.fitBounds(circle.getBounds().pad(0.2));

      const s = res.ringkasan;
      const rivInfo = s.sungai_terdekat
        ? `${escapeHtml(s.sungai_terdekat.nama)} (${formatId(s.sungai_terdekat.jarak_km, 2)} km)`
        : 'Tidak ada segmen OSM dalam radius';
      const bdgInfo = res.bendung_terdekat?.length
        ? res.bendung_terdekat.map((b) => `${escapeHtml(b.nama_bendung)} (${formatId(b.jarak_km, 1)} km)`).join(', ')
        : 'Tidak ada dalam radius';

      const listHtml = res.embung_terdekat.length
        ? `<div class="spatial-list">${res.embung_terdekat
            .map(
              (e) => `
              <div class="spatial-row" data-zoom-emb="${e.id}">
                <div>
                  <strong>#${e.id} ${escapeHtml(e.kabupaten)}</strong><br/>
                  <span style="color:#475569;font-size:10px">Skor WO ${formatId(e.nilai_skor, 2)} • ${escapeHtml(e.prioritas)}</span>
                </div>
                <span class="dist-tag">${formatId(e.jarak_km, 2)} km</span>
              </div>`
            )
            .join('')}</div>`
        : '<p style="font-size:11px;color:#64748b;margin-top:6px">Tidak ada titik embung dalam radius ini.</p>';

      box.innerHTML = `
        <div class="spatial-summary">
          <strong>Lokasi (PIP):</strong> ${escapeHtml(res.lokasi_wilayah.kabupaten)}<br/>
          <strong>Radius:</strong> ${radiusKm} km • <strong>Embung:</strong> ${s.jumlah_embung_dalam_radius} • <strong>Bendung:</strong> ${s.jumlah_bendung_dalam_radius || 0}<br/>
          <strong>Sungai OSM:</strong> ${s.jumlah_segmen_sungai} segmen (${formatId(s.total_panjang_sungai_km, 1)} km)<br/>
          <strong>Sungai Terdekat:</strong> ${rivInfo}<br/>
          <strong>Bendung dalam Radius:</strong> ${bdgInfo}
        </div>
        ${listHtml}
      `;

      box.querySelectorAll('[data-zoom-emb]').forEach((rowEl) => {
        rowEl.addEventListener('click', () => {
          const lyr = embungLayerById.get(Number(rowEl.dataset.zoomEmb));
          if (lyr) { map.setView(lyr.getLatLng(), 12); lyr.openPopup(); }
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="validation-box error">${escapeHtml(err.message)}</div>`;
    }
  }

  function clearBuffer() {
    STATE.lastBufferPoint = null;
    LAYERS.bufferGroup.clearLayers();
    document.getElementById('bufferResultBox').innerHTML = '';
  }

  function renderSpatialFilter(rows) {
    const matchSet = getFilteredPcodes(rows);
    const filtered = matchSet ? rows.filter((r) => matchSet.has(r.pcode)) : [...rows];
    filtered.sort((a, b) => b.pipCount - a.pipCount || b.woScore - a.woScore);
    const totalPts = filtered.reduce((a, b) => a + b.pipCount, 0);

    document.getElementById('spatialFilterSummary').innerHTML =
      `Ditemukan <strong>${filtered.length}</strong> kabupaten/kota dengan total <strong>${totalPts} titik embung</strong> (<em>Point-in-Polygon</em> SQLite).`;

    const listEl = document.getElementById('spatialFilterList');
    listEl.innerHTML = filtered
      .map(
        (r) => `
        <div class="spatial-row" data-pcode="${r.pcode}">
          <div>
            <strong>${escapeHtml(r.kabupaten)}</strong><br/>
            <span style="color:#475569;font-size:10px">WO ${formatId(r.woScore, 2)} • SPI ${formatId(r.spiVal, 2)}</span>
          </div>
          <span class="pip-badge">${r.pipCount} titik</span>
        </div>`
      )
      .join('');
    listEl.querySelectorAll('.spatial-row').forEach((el) =>
      el.addEventListener('click', () => selectKabupaten(el.dataset.pcode, true))
    );
  }

  // =========================================================================
  // CRUD TITIK EMBUNG & PERIODE SIMULASI CSV
  // =========================================================================
  function setMapMode(mode, text = '') {
    STATE.mapMode = mode;
    const mapEl = document.getElementById('map');
    const banner = document.getElementById('modeBanner');
    if (mode) {
      mapEl.classList.add('pick-cursor');
      document.getElementById('modeBannerText').textContent = text;
      banner.hidden = false;
    } else {
      mapEl.classList.remove('pick-cursor');
      banner.hidden = true;
    }
  }

  async function onMapClick(ev) {
    if (!STATE.mapMode) return;
    const lat = Number(ev.latlng.lat.toFixed(6));
    const lon = Number(ev.latlng.lng.toFixed(6));
    const activeMode = STATE.mapMode;
    setMapMode(null);

    if (activeMode === 'buffer_pick') {
      switchRightTab('spatial');
      await runBufferQuery(lat, lon, STATE.bufferRadiusKm);
      return;
    }

    if (activeMode === 'add_embung' || activeMode === 'repick_embung') {
      document.getElementById('embLat').value = lat;
      document.getElementById('embLon').value = lon;
      try {
        const pip = await apiJson(`/api/spatial/point-in-polygon?lat=${lat}&lon=${lon}`);
        document.getElementById('embPipResult').textContent = pip.inside_lampung
          ? `${pip.kabupaten} (${pip.pcode})`
          : 'Di luar batas Provinsi Lampung';
        if (pip.pcode) {
          document.getElementById('embKabSelect').value = pip.pcode;
          if (activeMode === 'add_embung' && pip.rerata_skor_wo) {
            const sk = Number(pip.rerata_skor_wo).toFixed(2);
            document.getElementById('embSkor').value = sk;
            document.getElementById('embPrio').value = SpiMath.classifyPriority(Number(sk));
          }
        }
      } catch (_e) {
        document.getElementById('embPipResult').textContent = 'Gagal deteksi PIP';
      }
      document.getElementById('modalEmbung').hidden = false;
    }
  }

  function openNewEmbungMode() {
    if (!STATE.dbConnected) { showToast('CRUD memerlukan server SQLite aktif.'); return; }
    document.getElementById('embIdInput').value = '';
    document.getElementById('embungModalTitle').textContent = 'Tambah Titik Potensial Embung Baru (SQLite DB)';
    document.getElementById('embNama').value = '';
    document.getElementById('embSkor').value = '4.50';
    document.getElementById('embPrio').value = 'Sangat tinggi';
    document.getElementById('embElev').value = '35.0';
    document.getElementById('embJarak').value = '150';
    document.getElementById('embSlope').value = '2.0';
    document.getElementById('embKet').value =
      'Titik kandidat ditambahkan melalui WebGIS (tersimpan di SQLite). Wajib verifikasi survei teknis lapangan.';
    document.getElementById('embValidationBox').hidden = true;
    setMapMode('add_embung', 'Klik lokasi di peta untuk menambah Titik Embung (kabupaten terdeteksi otomatis via Point-in-Polygon)');
  }

  function openEditEmbungModal(id) {
    const feat = DATA.titik.features.find((f) => f.properties.id === id);
    if (!feat) return;
    const p = feat.properties;
    document.getElementById('embIdInput').value = p.id;
    document.getElementById('embungModalTitle').textContent = `Ubah Titik Embung #${p.id} (SQLite DB)`;
    document.getElementById('embPipResult').textContent = `${p.kabupaten} (${p.pcode || '-'})`;
    document.getElementById('embNama').value = p.nama_lokasi;
    if (p.pcode) document.getElementById('embKabSelect').value = p.pcode;
    document.getElementById('embSkor').value = p.nilai_skor;
    document.getElementById('embPrio').value = p.prioritas;
    document.getElementById('embElev').value = p.elevasi_m ?? 0;
    document.getElementById('embJarak').value = p.jarak_sungai_m ?? 0;
    document.getElementById('embSlope').value = p.slope_deg ?? 0;
    document.getElementById('embLat').value = p.lat_wgs84;
    document.getElementById('embLon').value = p.lon_wgs84;
    document.getElementById('embKet').value = p.keterangan || '';
    document.getElementById('embValidationBox').hidden = true;
    document.getElementById('modalEmbung').hidden = false;
  }

  async function saveEmbungToDb() {
    const vbox = document.getElementById('embValidationBox');
    const id = document.getElementById('embIdInput').value.trim();
    const pcode = document.getElementById('embKabSelect').value;
    const kabName = document.getElementById('embKabSelect').selectedOptions[0]?.textContent || '';

    const payload = {
      nama_lokasi: document.getElementById('embNama').value.trim(),
      pcode, kabupaten: kabName,
      nilai_skor: Number(document.getElementById('embSkor').value),
      prioritas: document.getElementById('embPrio').value,
      elevasi_m: Number(document.getElementById('embElev').value),
      jarak_sungai_m: Number(document.getElementById('embJarak').value),
      slope_deg: Number(document.getElementById('embSlope').value),
      lat_wgs84: Number(document.getElementById('embLat').value),
      lon_wgs84: Number(document.getElementById('embLon').value),
      keterangan: document.getElementById('embKet').value.trim(),
    };

    try {
      const res = id
        ? await apiJson(`/api/embung/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await apiJson('/api/embung', { method: 'POST', body: JSON.stringify(payload) });

      vbox.hidden = true;
      document.getElementById('modalEmbung').hidden = true;
      await reloadDynamicDataFromDb(DATA.periods[STATE.periodIdx]?.period_id);
      showToast(res.message);
      const lyr = embungLayerById.get(res.data?.id);
      if (lyr) { map.setView(lyr.getLatLng(), Math.max(map.getZoom(), 10)); lyr.openPopup(); }
    } catch (err) {
      vbox.hidden = false;
      vbox.textContent = err.message;
    }
  }

  async function deleteEmbungById(id) {
    const feat = DATA.titik.features.find((f) => f.properties.id === id);
    if (!window.confirm(`Hapus "${feat ? feat.properties.nama_lokasi : `#${id}`}" secara permanen dari database SQLite?`)) return;
    try {
      const res = await apiJson(`/api/embung/${id}`, { method: 'DELETE' });
      await reloadDynamicDataFromDb(DATA.periods[STATE.periodIdx]?.period_id);
      showToast(res.message);
    } catch (err) {
      showToast(`Gagal menghapus: ${err.message}`);
    }
  }

  function parseCsvRows(rawText) {
    const errors = [];
    const lines = rawText.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return { ok: false, errors: ['CSV minimal berisi header dan 1 baris data.'] };
    const sep = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
    const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
    const iKab = headers.indexOf('kabupaten');
    const iBln = headers.indexOf('bulan');
    const iCh = headers.indexOf('curah_hujan_mm');
    if (iKab === -1 || iBln === -1 || iCh === -1) return { ok: false, errors: ['Header wajib: kabupaten,bulan,curah_hujan_mm'] };

    const rows = [];
    let monthNum = null;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      const rawKab = cols[iKab] || '', rawBln = cols[iBln] || '', rawCh = cols[iCh] || '';
      const pcode = DATA.nameToPcode.get(normalizeKabName(rawKab));
      if (!pcode) { errors.push(`Baris ${i + 1}: kabupaten "${rawKab}" tidak dikenali.`); continue; }
      const m = /^\d{4}-\d{1,2}$/.test(rawBln) ? parseInt(rawBln.split('-')[1], 10) : parseInt(rawBln, 10);
      if (!Number.isInteger(m) || m < 1 || m > 12) { errors.push(`Baris ${i + 1}: bulan "${rawBln}" tidak valid.`); continue; }
      if (monthNum === null) monthNum = m;
      const ch = Number(rawCh.replace(',', '.'));
      if (rawCh === '' || !Number.isFinite(ch) || ch < 0) {
        errors.push(`Baris ${i + 1} (${rawKab}): curah_hujan_mm tidak valid / negatif.`);
        continue;
      }
      rows.push({ kabupaten: rawKab, pcode, month: m, curah_hujan_mm: ch });
    }
    return errors.length ? { ok: false, errors } : { ok: true, rows, month: monthNum };
  }

  async function submitDemoCsvToDb() {
    const parsed = parseCsvRows(document.getElementById('csvTextarea').value);
    const vbox = document.getElementById('csvValidationBox');
    if (!parsed.ok) {
      vbox.hidden = false;
      vbox.className = 'validation-box error';
      vbox.innerHTML = `<strong>Validasi CSV Gagal:</strong><ul>${parsed.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>`;
      return;
    }
    const year = Number(document.getElementById('simYearInput').value || 2026);
    const month = parsed.month;
    const periodId = `${year}-${String(month).padStart(2, '0')}`;
    const label = document.getElementById('simLabelInput').value.trim() || `${MONTH_NAMES[month]} ${year} (Simulasi DB)`;

    try {
      const res = await apiJson('/api/periods', {
        method: 'POST',
        body: JSON.stringify({ year, month, period_id: periodId, label, rows: parsed.rows }),
      });
      vbox.hidden = true;
      document.getElementById('modalDemo').hidden = true;
      await reloadDynamicDataFromDb(res.period_id);
      setActiveMap('P5');
      showToast(res.message);
    } catch (err) {
      vbox.hidden = false;
      vbox.className = 'validation-box error';
      vbox.textContent = err.message;
    }
  }

  async function deleteActiveSimPeriod() {
    const per = DATA.periods[STATE.periodIdx];
    if (!per || !per.is_simulation) return;
    if (!window.confirm(`Hapus periode simulasi "${per.label}" (${per.period_id}) dari database SQLite?`)) return;
    try {
      const res = await apiJson(`/api/periods/${per.period_id}`, { method: 'DELETE' });
      await reloadDynamicDataFromDb('2026-09');
      showToast(res.message);
    } catch (err) {
      showToast(`Gagal menghapus periode: ${err.message}`);
    }
  }

  // =========================================================================
  // EKSPOR CSV & GEOJSON
  // =========================================================================
  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadActiveCsv() {
    const rows = getActiveRows().sort((a, b) => a.rank - b.rank);
    const per = DATA.periods[STATE.periodIdx];
    const header = 'peringkat,pcode,kabupaten,periode,skala_spi,curah_hujan_mm,nilai_spi,kategori_spi,skor_spi,skor_prioritas_wo,kelas_prioritas,jumlah_embung_pip,luas_sangat_tinggi_km2';
    const body = rows.map((r) => [
      r.rank, r.pcode, `"${r.kabupaten}"`, `"${per.period_id}"`, STATE.spiScale,
      r.chMm, r.spiVal, `"${r.katSpi}"`, r.skorSpi, r.woScore, `"${r.prioritas}"`, r.pipCount, r.luasSt,
    ].join(',')).join('\n');
    triggerDownload(`peringkat_embung_lampung_${per.period_id}.csv`, `${header}\n${body}`, 'text/csv;charset=utf-8');
    showToast('Tabel peringkat CSV berhasil diunduh.');
  }

  function downloadActiveGeojson() {
    const rowMap = new Map(getActiveRows().map((r) => [r.pcode, r]));
    const per = DATA.periods[STATE.periodIdx];
    const out = {
      type: 'FeatureCollection',
      name: `prioritas_embung_lampung_${per.period_id}`,
      features: DATA.kabupaten.features.map((f) => {
        const r = rowMap.get(f.properties.pcode);
        return {
          type: 'Feature',
          properties: {
            ...f.properties,
            periode_aktif: per.period_id,
            curah_hujan_aktif_mm: r.chMm,
            nilai_spi_aktif: r.spiVal,
            skor_wo_aktif: r.woScore,
            peringkat_aktif: r.rank,
            jumlah_embung_pip: r.pipCount,
          },
          geometry: f.geometry,
        };
      }),
    };
    triggerDownload(`prioritas_embung_lampung_${per.period_id}.geojson`, JSON.stringify(out), 'application/geo+json');
    showToast('GeoJSON hasil aktif berhasil diunduh.');
  }

  // =========================================================================
  // PENGIKATAN EVENT UI
  // =========================================================================
  function switchRightTab(tab) {
    document.querySelectorAll('.rtab-btn').forEach((b) => b.classList.toggle('active', b.dataset.rtab === tab));
    document.getElementById('rtabRanking').hidden = tab !== 'ranking';
    document.getElementById('rtabSpatial').hidden = tab !== 'spatial';
    if (document.getElementById('panelRight').classList.contains('collapsed')) {
      document.getElementById('panelRight').classList.remove('collapsed');
      document.body.classList.remove('right-collapsed');
    }
  }

  function rebuildTimeSliderTicks() {
    const slider = document.getElementById('timeSlider');
    slider.max = Math.max(0, DATA.periods.length - 1);
    slider.value = STATE.periodIdx;
    document.getElementById('timeTicks').innerHTML = DATA.periods
      .map((p) => `<span>${p.period_id.slice(5)}${p.is_simulation ? '★' : p.n_dekad < 3 ? '*' : ''}</span>`)
      .join('');
  }

  function bindEvents() {
    const toggleLeft = () => {
      document.getElementById('panelLeft').classList.toggle('collapsed');
      document.body.classList.toggle('left-collapsed');
    };
    const toggleRight = () => {
      document.getElementById('panelRight').classList.toggle('collapsed');
      document.body.classList.toggle('right-collapsed');
    };
    document.getElementById('btnToggleLeft').addEventListener('click', toggleLeft);
    document.getElementById('btnCloseLeft').addEventListener('click', toggleLeft);
    document.getElementById('btnToggleRight').addEventListener('click', toggleRight);
    document.getElementById('btnCloseRight').addEventListener('click', toggleRight);

    document.querySelectorAll('.rtab-btn').forEach((b) =>
      b.addEventListener('click', () => switchRightTab(b.dataset.rtab))
    );

    // Switcher 5 Peta Wajib (P1–P5)
    document.querySelectorAll('.p-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.sub-pill')) return;
        setActiveMap(card.dataset.pmap);
      });
    });

    // Sub-pills P4 (4 Kelas Raster vs 3 Kelas Jenks)
    document.querySelectorAll('[data-p4sub]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        STATE.p4Sub = btn.dataset.p4sub;
        document.querySelectorAll('[data-p4sub]').forEach((b) => b.classList.toggle('active', b === btn));
        setActiveMap('P4');
      });
    });

    // Sub-pills P5 (Curah Hujan 5 Kelas vs SPI Diverging)
    document.querySelectorAll('[data-p5sub]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        STATE.p5Sub = btn.dataset.p5sub;
        document.querySelectorAll('[data-p5sub]').forEach((b) => b.classList.toggle('active', b === btn));
        setActiveMap('P5');
      });
    });

    document.getElementById('spiScaleSelect').addEventListener('change', (e) => {
      STATE.spiScale = e.target.value;
      refreshAll();
    });

    // Layer Overlay checkboxes
    const bindToggle = (id, key) => {
      document.getElementById(id).addEventListener('change', (e) => {
        if (e.target.checked) LAYERS[key].addTo(map);
        else map.removeLayer(LAYERS[key]);
        if (map.hasLayer(LAYERS.titik)) LAYERS.titik.bringToFront();
      });
    };
    bindToggle('chkPoints', 'titik');
    bindToggle('chkBendung', 'bendung');
    bindToggle('chkRivers', 'sungai');
    bindToggle('chkLabels', 'labels');

    document.querySelectorAll('.bm-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (LAYERS.activeBasemap) map.removeLayer(LAYERS.activeBasemap);
        LAYERS.activeBasemap = LAYERS.basemaps[btn.dataset.bm].addTo(map);
        document.querySelectorAll('.bm-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    // Reset Chart ke Provinsi
    document.getElementById('btnResetChartRegion').addEventListener('click', () => {
      STATE.selectedPcode = null;
      applyAdminStyles();
      renderTrendChart();
      renderDetail(null);
      renderTable(getActiveRows());
    });

    // Time Slider
    rebuildTimeSliderTicks();
    const setPeriod = (idx) => {
      STATE.periodIdx = (idx + DATA.periods.length) % DATA.periods.length;
      document.getElementById('timeSlider').value = STATE.periodIdx;
      if (STATE.activeMap !== 'P5') setActiveMap('P5');
      else refreshAll();
    };
    document.getElementById('timeSlider').addEventListener('input', (e) => setPeriod(Number(e.target.value)));
    document.getElementById('btnPrevMonth').addEventListener('click', () => setPeriod(STATE.periodIdx - 1));
    document.getElementById('btnNextMonth').addEventListener('click', () => setPeriod(STATE.periodIdx + 1));
    document.getElementById('btnDeletePeriod').addEventListener('click', deleteActiveSimPeriod);

    const playBtn = document.getElementById('btnPlayPause');
    playBtn.addEventListener('click', () => {
      STATE.playing = !STATE.playing;
      playBtn.classList.toggle('playing', STATE.playing);
      playBtn.textContent = STATE.playing ? '❚❚' : '▶';
      if (STATE.playing) {
        if (STATE.activeMap !== 'P5') setActiveMap('P5');
        STATE.playTimer = setInterval(() => setPeriod(STATE.periodIdx + 1), 1300);
      } else {
        clearInterval(STATE.playTimer);
      }
    });

    // Sorting & Search
    document.querySelectorAll('#rankTable th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.dataset.sort;
        if (STATE.sortKey === k) STATE.sortDir = STATE.sortDir === 'asc' ? 'desc' : 'asc';
        else { STATE.sortKey = k; STATE.sortDir = k === 'rank' || k === 'kabupaten' ? 'asc' : 'desc'; }
        renderTable(getActiveRows());
      });
    });
    document.getElementById('searchKab').addEventListener('input', (e) => {
      STATE.searchQuery = e.target.value;
      renderTable(getActiveRows());
    });
    document.getElementById('btnDownloadCsv').addEventListener('click', downloadActiveCsv);
    document.getElementById('btnDownloadGeojson').addEventListener('click', downloadActiveGeojson);

    // CRUD & Spatial Query events
    document.getElementById('btnAddEmbungMode').addEventListener('click', openNewEmbungMode);
    document.getElementById('btnCancelMode').addEventListener('click', () => setMapMode(null));
    document.getElementById('btnRepickPoint').addEventListener('click', () => {
      document.getElementById('modalEmbung').hidden = true;
      setMapMode('repick_embung', 'Klik lokasi baru di peta untuk memindahkan koordinat titik embung');
    });
    document.getElementById('embSkor').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v)) document.getElementById('embPrio').value = SpiMath.classifyPriority(v);
    });
    document.getElementById('btnSaveEmbung').addEventListener('click', saveEmbungToDb);

    document.getElementById('bufferRadiusSlider').addEventListener('input', (e) => {
      STATE.bufferRadiusKm = Number(e.target.value);
      document.getElementById('bufferRadiusVal').textContent = `${STATE.bufferRadiusKm} km`;
      if (STATE.lastBufferPoint) runBufferQuery(STATE.lastBufferPoint.lat, STATE.lastBufferPoint.lon, STATE.bufferRadiusKm);
    });
    document.getElementById('btnStartBufferMode').addEventListener('click', () => {
      setMapMode('buffer_pick', `Klik lokasi di peta untuk Analisis Buffer Spasial (radius ${STATE.bufferRadiusKm} km)`);
    });
    document.getElementById('btnClearBuffer').addEventListener('click', clearBuffer);
    document.getElementById('spatialFilterSelect').addEventListener('change', (e) => {
      STATE.spatialFilter = e.target.value;
      refreshAll();
    });

    // Modals
    document.getElementById('btnOpenDemo').addEventListener('click', () => { document.getElementById('modalDemo').hidden = false; });
    document.getElementById('btnOpenMethods').addEventListener('click', () => { document.getElementById('modalMethods').hidden = false; });
    document.querySelectorAll('[data-close]').forEach((btn) =>
      btn.addEventListener('click', () => { document.getElementById(btn.dataset.close).hidden = true; })
    );
    document.querySelectorAll('.modal-backdrop').forEach((bg) =>
      bg.addEventListener('click', (e) => { if (e.target === bg) bg.hidden = true; })
    );

    document.getElementById('csvFileInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('csvTextarea').value = String(reader.result || '');
        const vbox = document.getElementById('csvValidationBox');
        vbox.hidden = false;
        vbox.className = 'validation-box ok';
        vbox.textContent = `File "${file.name}" dimuat. Klik "Hitung SPI & Simpan ke Database".`;
      };
      reader.readAsText(file);
    });

    document.getElementById('btnLoadSampleCsv').addEventListener('click', async () => {
      const txt = await fetch('data/contoh_curah_hujan_des2026.csv').then((r) => r.text());
      document.getElementById('csvTextarea').value = txt.trim();
      document.getElementById('simLabelInput').value = 'Desember 2026 (Simulasi DB)';
      const vbox = document.getElementById('csvValidationBox');
      vbox.hidden = false;
      vbox.className = 'validation-box ok';
      vbox.textContent = 'Contoh CSV skenario Desember 2026 dimuat (15 kabupaten). Klik "Hitung SPI & Simpan ke Database".';
    });

    document.getElementById('btnRunDemoCsv').addEventListener('click', submitDemoCsvToDb);
  }

  async function boot() {
    try {
      initMap();
      await loadAllFromDatabase();
      buildLayers();
      bindEvents();
      refreshAll();
    } catch (err) {
      console.error(err);
      showToast('Gagal memuat WebGIS. Pastikan server.js berjalan.');
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
