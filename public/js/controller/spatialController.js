/**
 * Spatial Controller (MVC): Analisis Buffer / Radius Haversine-PostGIS
 * & Filter Kueri Point-in-Polygon per Kabupaten.
 */
(function (global, Model, View) {
  'use strict';

  const { STATE } = Model;
  const { showToast, formatId, escapeHtml } = View;

  let callbacks = {};

  function setCallbacks(cb) {
    callbacks = cb || {};
  }

  async function runBufferQuery(lat, lon, radiusKm) {
    if (!STATE.dbConnected) {
      showToast('Kueri buffer memerlukan server database aktif.');
      return;
    }
    STATE.lastBufferPoint = { lat, lon };
    const box = document.getElementById('bufferResultBox');
    box.innerHTML = '<div class="spatial-summary">Menjalankan kueri buffer Haversine di server database...</div>';

    try {
      const res = await Model.queryBuffer(lat, lon, radiusKm);
      const map = callbacks.getMap();
      const bufferGroup = callbacks.getBufferGroup();
      bufferGroup.clearLayers();

      const circle = L.circle([lat, lon], {
        radius: radiusKm * 1000,
        color: '#0284c7', weight: 2, dashArray: '6, 4',
        fillColor: '#38bdf8', fillOpacity: 0.14,
      }).addTo(bufferGroup);

      L.circleMarker([lat, lon], {
        radius: 6, fillColor: '#dc2626', color: '#fff', weight: 2, fillOpacity: 1,
      })
        .bindTooltip(`Pusat Buffer (${res.lokasi_wilayah.kabupaten})`, { direction: 'top' })
        .addTo(bufferGroup);

      for (const e of res.embung_terdekat) {
        L.polyline([[lat, lon], [e.lat_wgs84, e.lon_wgs84]], {
          color: '#1e3a8a', weight: 1.5, dashArray: '3, 4', opacity: 0.75,
        }).addTo(bufferGroup);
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
          if (callbacks.onZoomEmbung) callbacks.onZoomEmbung(Number(rowEl.dataset.zoomEmb));
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="validation-box error">${escapeHtml(err.message)}</div>`;
    }
  }

  function clearBuffer() {
    STATE.lastBufferPoint = null;
    const bufferGroup = callbacks.getBufferGroup();
    if (bufferGroup) bufferGroup.clearLayers();
    document.getElementById('bufferResultBox').innerHTML = '';
  }

  function renderSpatialFilter(rows) {
    const matchSet = callbacks.getFilteredPcodes(rows);
    const filtered = matchSet ? rows.filter((r) => matchSet.has(r.pcode)) : [...rows];
    filtered.sort((a, b) => b.pipCount - a.pipCount || b.woScore - a.woScore);
    const totalPts = filtered.reduce((a, b) => a + b.pipCount, 0);

    document.getElementById('spatialFilterSummary').innerHTML =
      `Ditemukan <strong>${filtered.length}</strong> kabupaten/kota dengan total <strong>${totalPts} titik embung</strong> (<em>Point-in-Polygon</em> Database).`;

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
      el.addEventListener('click', () => {
        if (callbacks.onSelectKabupaten) callbacks.onSelectKabupaten(el.dataset.pcode, true);
      })
    );
  }

  function bindEvents() {
    document.getElementById('bufferRadiusSlider').addEventListener('input', (e) => {
      STATE.bufferRadiusKm = Number(e.target.value);
      document.getElementById('bufferRadiusVal').textContent = `${STATE.bufferRadiusKm} km`;
      if (STATE.lastBufferPoint) runBufferQuery(STATE.lastBufferPoint.lat, STATE.lastBufferPoint.lon, STATE.bufferRadiusKm);
    });
    document.getElementById('btnStartBufferMode').addEventListener('click', () => {
      if (callbacks.onSetMapMode) {
        callbacks.onSetMapMode('buffer_pick', `Klik lokasi di peta untuk Analisis Buffer Spasial (radius ${STATE.bufferRadiusKm} km)`);
      }
    });
    document.getElementById('btnClearBuffer').addEventListener('click', clearBuffer);
    document.getElementById('spatialFilterSelect').addEventListener('change', (e) => {
      STATE.spatialFilter = e.target.value;
      if (callbacks.onRefresh) callbacks.onRefresh();
    });
  }

  global.SpatialController = {
    setCallbacks,
    runBufferQuery,
    clearBuffer,
    renderSpatialFilter,
    bindEvents,
  };
})(window, window.WebGisModel, window.WebGisView);
