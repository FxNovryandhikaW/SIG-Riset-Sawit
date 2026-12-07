/**
 * App Controller (MVC Orchestrator): Bootstrapping Aplikasi & Koordinasi
 * MapController, DashboardController, SpatialController, dan CrudController.
 */
(function (Model, View, MapCtrl, DashCtrl, SpatialCtrl, CrudCtrl) {
  'use strict';

  const { STATE, DATA } = Model;
  const { normalizeKabName, showToast, updateDbBadge, setDbOfflineBadge } = View;

  async function loadAllFromDatabase() {
    const health = await Model.loadAllData(normalizeKabName);
    if (health && STATE.dbConnected) updateDbBadge(health);
    else setDbOfflineBadge();

    const selKab = document.getElementById('embKabSelect');
    selKab.innerHTML = '';
    for (const f of DATA.kabupaten.features) {
      const opt = document.createElement('option');
      opt.value = f.properties.pcode;
      opt.textContent = f.properties.kabupaten;
      selKab.appendChild(opt);
    }
  }

  async function reloadDynamicDataFromDb(keepPeriodId = null) {
    const health = await Model.reloadDynamicData(keepPeriodId);
    updateDbBadge(health);
    MapCtrl.rebuildEmbungLayer();
    DashCtrl.rebuildTimeSliderTicks();
    refreshAll();
    if (STATE.lastBufferPoint) {
      await SpatialCtrl.runBufferQuery(
        STATE.lastBufferPoint.lat,
        STATE.lastBufferPoint.lon,
        STATE.bufferRadiusKm
      );
    }
  }

  function refreshAll() {
    const rows = MapCtrl.getActiveRows();
    MapCtrl.refreshMapStyles(rows);
    DashCtrl.refresh(rows);
    SpatialCtrl.renderSpatialFilter(rows);
  }

  function selectKabupaten(pcode, zoomTo = false) {
    STATE.selectedPcode = pcode;
    MapCtrl.applyAdminStyles();
    if (zoomTo) MapCtrl.zoomToKabupaten(pcode);
    DashCtrl.renderTrendChart();
    DashCtrl.renderDetail(MapCtrl.getRowByPcode(pcode));
    DashCtrl.renderTable(MapCtrl.getActiveRows());
  }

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
      DashCtrl.switchRightTab('spatial');
      await SpatialCtrl.runBufferQuery(lat, lon, STATE.bufferRadiusKm);
      return;
    }

    if (activeMode === 'add_embung' || activeMode === 'repick_embung') {
      await CrudCtrl.handleEmbungMapPick(lat, lon, activeMode);
    }
  }

  function openBufferAt(lat, lon) {
    DashCtrl.switchRightTab('spatial');
    SpatialCtrl.runBufferQuery(lat, lon, STATE.bufferRadiusKm);
  }

  function wireControllers() {
    MapCtrl.setCallbacks({
      onMapClick,
      onRefresh: refreshAll,
      onSelectKabupaten: selectKabupaten,
      onBufferAt: openBufferAt,
      onEditEmbung: CrudCtrl.openEditEmbungModal,
      onDeleteEmbung: CrudCtrl.deleteEmbungById,
    });

    DashCtrl.setCallbacks({
      getActiveRows: MapCtrl.getActiveRows,
      onSelectKabupaten: selectKabupaten,
      onRefresh: refreshAll,
      onActivateP5: () => MapCtrl.setActiveMap('P5'),
      onResetRegion: () => {
        MapCtrl.applyAdminStyles();
        DashCtrl.renderTrendChart();
        DashCtrl.renderDetail(null);
        DashCtrl.renderTable(MapCtrl.getActiveRows());
      },
    });

    SpatialCtrl.setCallbacks({
      getMap: MapCtrl.getMap,
      getBufferGroup: () => MapCtrl.LAYERS.bufferGroup,
      getFilteredPcodes: MapCtrl.getFilteredPcodes,
      onSelectKabupaten: selectKabupaten,
      onZoomEmbung: MapCtrl.zoomToEmbungById,
      onSetMapMode: setMapMode,
      onRefresh: refreshAll,
    });

    CrudCtrl.setCallbacks({
      onSetMapMode: setMapMode,
      reloadDynamicData: reloadDynamicDataFromDb,
      onFocusEmbung: MapCtrl.focusEmbungById,
      onActivateP5: () => MapCtrl.setActiveMap('P5'),
    });
  }

  function bindEvents() {
    document.getElementById('btnCancelMode').addEventListener('click', () => setMapMode(null));
    MapCtrl.bindEvents();
    DashCtrl.bindEvents();
    SpatialCtrl.bindEvents();
    CrudCtrl.bindEvents();
  }

  async function boot() {
    try {
      wireControllers();
      MapCtrl.initMap();
      await loadAllFromDatabase();
      MapCtrl.buildLayers();
      bindEvents();
      refreshAll();
    } catch (err) {
      console.error(err);
      showToast('Gagal memuat WebGIS. Pastikan backend/server.js berjalan.');
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})(
  window.WebGisModel,
  window.WebGisView,
  window.MapController,
  window.DashboardController,
  window.SpatialController,
  window.CrudController
);
