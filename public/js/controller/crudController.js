/**
 * CRUD Controller (MVC): Tambah/Ubah/Hapus Titik Embung
 * & Unggah/Simulasi/Hapus Periode Curah Hujan CSV ke Database.
 */
(function (global, Model, View, SpiMath) {
  'use strict';

  const { STATE, DATA } = Model;
  const { MONTH_NAMES, normalizeKabName, showToast, escapeHtml } = View;

  let callbacks = {};

  function setCallbacks(cb) {
    callbacks = cb || {};
  }

  async function handleEmbungMapPick(lat, lon, activeMode) {
    document.getElementById('embLat').value = lat;
    document.getElementById('embLon').value = lon;
    try {
      const pip = await Model.queryPointInPolygon(lat, lon);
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

  function openNewEmbungMode() {
    if (!STATE.dbConnected) { showToast('CRUD memerlukan server database aktif.'); return; }
    document.getElementById('embIdInput').value = '';
    document.getElementById('embungModalTitle').textContent = 'Tambah Titik Potensial Embung Baru (Database)';
    document.getElementById('embNama').value = '';
    document.getElementById('embSkor').value = '4.50';
    document.getElementById('embPrio').value = 'Sangat tinggi';
    document.getElementById('embElev').value = '35.0';
    document.getElementById('embJarak').value = '150';
    document.getElementById('embSlope').value = '2.0';
    document.getElementById('embKet').value =
      'Titik kandidat ditambahkan melalui WebGIS (tersimpan di database). Wajib verifikasi survei teknis lapangan.';
    document.getElementById('embValidationBox').hidden = true;
    if (callbacks.onSetMapMode) {
      callbacks.onSetMapMode('add_embung', 'Klik lokasi di peta untuk menambah Titik Embung (kabupaten terdeteksi otomatis via Point-in-Polygon)');
    }
  }

  function openEditEmbungModal(id) {
    const feat = DATA.titik.features.find((f) => f.properties.id === id);
    if (!feat) return;
    const p = feat.properties;
    document.getElementById('embIdInput').value = p.id;
    document.getElementById('embungModalTitle').textContent = `Ubah Titik Embung #${p.id} (Database)`;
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
      pcode,
      kabupaten: kabName,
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
        ? await Model.updateEmbung(id, payload)
        : await Model.createEmbung(payload);

      vbox.hidden = true;
      document.getElementById('modalEmbung').hidden = true;
      await callbacks.reloadDynamicData(DATA.periods[STATE.periodIdx]?.period_id);
      showToast(res.message);
      if (callbacks.onFocusEmbung && res.data?.id) callbacks.onFocusEmbung(res.data.id);
    } catch (err) {
      vbox.hidden = false;
      vbox.textContent = err.message;
    }
  }

  async function deleteEmbungById(id) {
    const feat = DATA.titik.features.find((f) => f.properties.id === id);
    if (!window.confirm(`Hapus "${feat ? feat.properties.nama_lokasi : `#${id}`}" secara permanen dari database?`)) return;
    try {
      const res = await Model.deleteEmbung(id);
      await callbacks.reloadDynamicData(DATA.periods[STATE.periodIdx]?.period_id);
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
      const res = await Model.saveSimulationPeriod({ year, month, period_id: periodId, label, rows: parsed.rows });
      vbox.hidden = true;
      document.getElementById('modalDemo').hidden = true;
      await callbacks.reloadDynamicData(res.period_id);
      if (callbacks.onActivateP5) callbacks.onActivateP5();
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
    if (!window.confirm(`Hapus periode simulasi "${per.label}" (${per.period_id}) dari database?`)) return;
    try {
      const res = await Model.deleteSimulationPeriod(per.period_id);
      await callbacks.reloadDynamicData('2026-09');
      showToast(res.message);
    } catch (err) {
      showToast(`Gagal menghapus periode: ${err.message}`);
    }
  }

  function bindEvents() {
    document.getElementById('btnAddEmbungMode').addEventListener('click', openNewEmbungMode);
    document.getElementById('btnRepickPoint').addEventListener('click', () => {
      document.getElementById('modalEmbung').hidden = true;
      if (callbacks.onSetMapMode) {
        callbacks.onSetMapMode('repick_embung', 'Klik lokasi baru di peta untuk memindahkan koordinat titik embung');
      }
    });
    document.getElementById('embSkor').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (Number.isFinite(v)) document.getElementById('embPrio').value = SpiMath.classifyPriority(v);
    });
    document.getElementById('btnSaveEmbung').addEventListener('click', saveEmbungToDb);

    document.getElementById('btnDeletePeriod').addEventListener('click', deleteActiveSimPeriod);
    document.getElementById('btnOpenDemo').addEventListener('click', () => {
      document.getElementById('modalDemo').hidden = false;
    });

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

  global.CrudController = {
    setCallbacks,
    handleEmbungMapPick,
    openNewEmbungMode,
    openEditEmbungModal,
    deleteEmbungById,
    bindEvents,
  };
})(window, window.WebGisModel, window.WebGisView, window.SpiMath);
