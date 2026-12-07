/**
 * Map Controller (MVC): Pengelolaan Peta Leaflet, Layer P1-P5,
 * Simbologi Kartografi, Kalkulasi Data Aktif & Pengikatan Kontrol Peta.
 */
(function (global, Model, View, SpiMath) {
  'use strict';

  const { STATE, DATA } = Model;
  const {
    PRIO4_COLORS,
    RAIN5_BREAKS,
    RAIN5_COLORS,
    P3_HIST_BREAKS,
    RIVER_TYPE_COLORS,
    jenksBreaks,
    getSeqColor,
    getSpiColor,
    formatId,
    escapeHtml,
  } = View;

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
  const kabLayerByPcode = new Map();
  const embungLayerById = new Map();
  let callbacks = {};

  function setCallbacks(cb) {
    callbacks = cb || {};
  }

  function getMap() {
    return map;
  }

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
    map.on('click', (ev) => {
      if (callbacks.onMapClick) callbacks.onMapClick(ev);
    });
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
              if (callbacks.onBufferAt) callbacks.onBufferAt(p.lat_wgs84, p.lon_wgs84);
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
              if (act === 'edit' && callbacks.onEditEmbung) callbacks.onEditEmbung(id);
              else if (act === 'delete' && callbacks.onDeleteEmbung) callbacks.onDeleteEmbung(id);
              else if (act === 'buffer' && callbacks.onBufferAt) callbacks.onBufferAt(p.lat_wgs84, p.lon_wgs84);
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
          if (callbacks.onSelectKabupaten) callbacks.onSelectKabupaten(pcode, false);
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
          if (callbacks.onSelectKabupaten) callbacks.onSelectKabupaten(pcode, false);
        });
        layer.on('mouseover', () => {
          if (!STATE.mapMode) layer.setStyle({ weight: 2.5, color: '#0369a1' });
        });
        layer.on('mouseout', () => applyAdminStyles());
        layer.bindTooltip(() => buildKabTooltip(pcode), { sticky: true });
      },
    }).addTo(map);

    // 4. Jaringan Sungai OSM (berubah warna Unique Values saat P2)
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

    // 5. 6 Titik Bendung / Bendungan Eksisting
    buildBendungLayer();

    // 6. 21+ Titik Potensial Embung
    rebuildEmbungLayer();

    map.fitBounds(LAYERS.admin.getBounds().pad(0.06));
  }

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

  function getFilteredPcodes(rows) {
    const f = STATE.spatialFilter;
    if (f === 'wo_st') return new Set(rows.filter((r) => r.woScore >= 4.0).map((r) => r.pcode));
    if (f === 'spi_st') return new Set(rows.filter((r) => r.spiVal <= -1.5).map((r) => r.pcode));
    if (f === 'pip_ge2') return new Set(rows.filter((r) => r.pipCount >= 2).map((r) => r.pcode));
    return null;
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

  function applyAdminStyles(rows = getActiveRows()) {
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

  function refreshMapStyles(rows) {
    const rowMap = new Map(rows.map((r) => [r.pcode, r]));
    const pMap = STATE.activeMap;

    const showRaster4 = pMap === 'P4' && STATE.p4Sub === 'raster4';
    if (showRaster4) {
      if (!map.hasLayer(LAYERS.prioritas)) LAYERS.prioritas.addTo(map);
    } else {
      if (map.hasLayer(LAYERS.prioritas)) map.removeLayer(LAYERS.prioritas);
    }

    const jenksColors = ['#facc15', '#86efac', '#15803d'];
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

    if (LAYERS.sungai) {
      LAYERS.sungai.setStyle((feat) => styleRiverFeature(feat));
    }

    LAYERS.admin.bringToFront();
    if (map.hasLayer(LAYERS.sungai)) LAYERS.sungai.bringToFront();
    if (map.hasLayer(LAYERS.titik)) LAYERS.titik.bringToFront();

    applyAdminStyles(rows);
  }

  function setActiveMap(pCode) {
    STATE.activeMap = pCode;
    document.querySelectorAll('.p-card').forEach((el) =>
      el.classList.toggle('active', el.dataset.pmap === pCode)
    );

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

    if (callbacks.onRefresh) callbacks.onRefresh();
  }

  function zoomToKabupaten(pcode) {
    const lyr = kabLayerByPcode.get(pcode);
    if (lyr) map.fitBounds(lyr.getBounds().pad(0.25));
  }

  function focusEmbungById(id) {
    const lyr = embungLayerById.get(Number(id));
    if (lyr) {
      map.setView(lyr.getLatLng(), Math.max(map.getZoom(), 10));
      lyr.openPopup();
    }
  }

  function zoomToEmbungById(id) {
    const lyr = embungLayerById.get(Number(id));
    if (lyr) {
      map.setView(lyr.getLatLng(), 12);
      lyr.openPopup();
    }
  }

  function bindEvents() {
    document.querySelectorAll('.p-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.sub-pill')) return;
        setActiveMap(card.dataset.pmap);
      });
    });

    document.querySelectorAll('[data-p4sub]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        STATE.p4Sub = btn.dataset.p4sub;
        document.querySelectorAll('[data-p4sub]').forEach((b) => b.classList.toggle('active', b === btn));
        setActiveMap('P4');
      });
    });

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
      if (callbacks.onRefresh) callbacks.onRefresh();
    });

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
  }

  global.MapController = {
    LAYERS,
    setCallbacks,
    getMap,
    initMap,
    buildLayers,
    rebuildEmbungLayer,
    getActiveRows,
    getRowByPcode,
    getFilteredPcodes,
    applyAdminStyles,
    refreshMapStyles,
    setActiveMap,
    zoomToKabupaten,
    focusEmbungById,
    zoomToEmbungById,
    bindEvents,
  };
})(window, window.WebGisModel, window.WebGisView, window.SpiMath);
