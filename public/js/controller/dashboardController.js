/**
 * Dashboard Controller (MVC): Panel Samping, KPI, Time Dock, Legenda,
 * Grafik Tren Chart.js, Tabel Peringkat Sortable, Detail Kabupaten & Ekspor.
 */
(function (global, Model, View) {
  'use strict';

  const { STATE, DATA } = Model;
  const {
    PRIO4_COLORS,
    RAIN5_COLORS,
    RAIN5_LABELS,
    P3_HIST_LABELS,
    getSpiPillClass,
    showToast,
    formatId,
    escapeHtml,
    triggerDownload,
  } = View;

  let trendChart = null;
  let callbacks = {};

  function setCallbacks(cb) {
    callbacks = cb || {};
  }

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

  function renderKpiAndTimeDock(rows) {
    const per = DATA.periods[STATE.periodIdx];
    const pMap = STATE.activeMap;

    const avgRain = rows.reduce((a, b) => a + b.chMm, 0) / rows.length;
    const avgSpi = rows.reduce((a, b) => a + b.spiVal, 0) / rows.length;
    const avgWo = rows.reduce((a, b) => a + b.woScore, 0) / rows.length;
    document.getElementById('kpiAvgRain').textContent = `${formatId(avgRain, 1)} mm`;
    document.getElementById('kpiAvgSpi').textContent = formatId(avgSpi, 2);
    document.getElementById('kpiAvgWoSmall').textContent = `WO ${formatId(avgWo, 2)}`;
    document.getElementById('kpiPeriodShort').textContent = per.period_id;

    document.getElementById('timeLabel').textContent = per.label;
    document.getElementById('timeSub').textContent =
      `${pMap} • ${STATE.spiScale.toUpperCase().replace('_', '-')} • ` +
      (per.is_simulation
        ? 'Periode simulasi tersimpan di database DB'
        : per.n_dekad === 3
          ? `3 dekad (${per.version})`
          : 'Parsial Dekad-1 (rolling apple-to-apple)');
    document.getElementById('timeBadge').textContent = `Bulan ${STATE.periodIdx + 1}/${DATA.periods.length}`;
    document.getElementById('btnDeletePeriod').hidden = !(STATE.dbConnected && per.is_simulation);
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
    const list = q ? rows.filter((r) => r.kabupaten.toLowerCase().includes(q)) : [...rows];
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
      tr.addEventListener('click', () => {
        if (callbacks.onSelectKabupaten) callbacks.onSelectKabupaten(tr.dataset.pcode, true);
      });
    });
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

  function downloadActiveCsv() {
    const rows = callbacks.getActiveRows().sort((a, b) => a.rank - b.rank);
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
    const rowMap = new Map(callbacks.getActiveRows().map((r) => [r.pcode, r]));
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

  function refresh(rows) {
    renderKpiAndTimeDock(rows);
    renderLegend(rows);
    renderTrendChart();
    renderTable(rows);
    if (STATE.selectedPcode) {
      renderDetail(rows.find((r) => r.pcode === STATE.selectedPcode));
    }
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

    document.getElementById('btnResetChartRegion').addEventListener('click', () => {
      STATE.selectedPcode = null;
      if (callbacks.onResetRegion) callbacks.onResetRegion();
    });

    rebuildTimeSliderTicks();
    const setPeriod = (idx) => {
      STATE.periodIdx = (idx + DATA.periods.length) % DATA.periods.length;
      document.getElementById('timeSlider').value = STATE.periodIdx;
      if (STATE.activeMap !== 'P5' && callbacks.onActivateP5) callbacks.onActivateP5();
      else if (callbacks.onRefresh) callbacks.onRefresh();
    };
    document.getElementById('timeSlider').addEventListener('input', (e) => setPeriod(Number(e.target.value)));
    document.getElementById('btnPrevMonth').addEventListener('click', () => setPeriod(STATE.periodIdx - 1));
    document.getElementById('btnNextMonth').addEventListener('click', () => setPeriod(STATE.periodIdx + 1));

    const playBtn = document.getElementById('btnPlayPause');
    playBtn.addEventListener('click', () => {
      STATE.playing = !STATE.playing;
      playBtn.classList.toggle('playing', STATE.playing);
      playBtn.textContent = STATE.playing ? '❚❚' : '▶';
      if (STATE.playing) {
        if (STATE.activeMap !== 'P5' && callbacks.onActivateP5) callbacks.onActivateP5();
        STATE.playTimer = setInterval(() => setPeriod(STATE.periodIdx + 1), 1300);
      } else {
        clearInterval(STATE.playTimer);
      }
    });

    document.querySelectorAll('#rankTable th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const k = th.dataset.sort;
        if (STATE.sortKey === k) STATE.sortDir = STATE.sortDir === 'asc' ? 'desc' : 'asc';
        else { STATE.sortKey = k; STATE.sortDir = k === 'rank' || k === 'kabupaten' ? 'asc' : 'desc'; }
        renderTable(callbacks.getActiveRows());
      });
    });

    document.getElementById('searchKab').addEventListener('input', (e) => {
      STATE.searchQuery = e.target.value;
      renderTable(callbacks.getActiveRows());
    });
    document.getElementById('btnDownloadCsv').addEventListener('click', downloadActiveCsv);
    document.getElementById('btnDownloadGeojson').addEventListener('click', downloadActiveGeojson);

    document.getElementById('btnOpenMethods').addEventListener('click', () => {
      document.getElementById('modalMethods').hidden = false;
    });
    document.querySelectorAll('[data-close]').forEach((btn) =>
      btn.addEventListener('click', () => { document.getElementById(btn.dataset.close).hidden = true; })
    );
    document.querySelectorAll('.modal-backdrop').forEach((bg) =>
      bg.addEventListener('click', (e) => { if (e.target === bg) bg.hidden = true; })
    );
  }

  global.DashboardController = {
    setCallbacks,
    renderTrendChart,
    renderLegend,
    renderTable,
    renderDetail,
    switchRightTab,
    rebuildTimeSliderTicks,
    refresh,
    bindEvents,
  };
})(window, window.WebGisModel, window.WebGisView);
