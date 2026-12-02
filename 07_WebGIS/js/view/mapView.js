/**
 * Frontend View Helpers (MVC): Simbolisasi Kartografi, Natural Breaks, Toast, Badge & Format
 * Proyek Akhir SIG Kelompok IK-05 — WebGIS Prioritas Embung Provinsi Lampung
 */

(function (global) {
  'use strict';

  const PRIO4_COLORS = {
    4: '#15803d', // Sangat tinggi: hijau tua
    3: '#86efac', // Tinggi: hijau muda
    2: '#facc15', // Sedang: kuning
    1: '#dc2626', // Rendah: merah
  };

  const RAIN5_BREAKS = [75, 150, 225, 300];
  const RAIN5_COLORS = ['#eff6ff', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'];
  const RAIN5_LABELS = [
    '< 75 mm/bln (Sangat Rendah)',
    '75 – 150 mm/bln (Rendah)',
    '150 – 225 mm/bln (Menengah)',
    '225 – 300 mm/bln (Tinggi)',
    '> 300 mm/bln (Sangat Tinggi)',
  ];

  const P3_HIST_BREAKS = [202, 217, 224, 231];
  const P3_HIST_LABELS = [
    '≤ 202 mm/bln (Sangat Rendah)',
    '202 – 217 mm/bln (Rendah)',
    '217 – 224 mm/bln (Menengah)',
    '224 – 231 mm/bln (Tinggi)',
    '> 231 mm/bln (Sangat Tinggi)',
  ];

  const RIVER_TYPE_COLORS = {
    river: '#1d4ed8',
    canal: '#9333ea',
    stream: '#0d9488',
  };

  const MONTH_NAMES = [
    '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];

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

  function updateDbBadge(health) {
    document.getElementById('dbDot').classList.remove('offline');
    const c = health.counts;
    const tag = String(health.engine || '').toLowerCase().includes('postgis')
      ? 'PostGIS Cloud'
      : 'SQLite Lokal';
    document.getElementById('dbStatusText').textContent =
      `${tag} (${c.titik_embung} Embung • ${c.titik_bendung || 0} Bendung • ${c.periode_spi} Bln)`;
  }

  function setDbOfflineBadge() {
    document.getElementById('dbDot').classList.add('offline');
    document.getElementById('dbStatusText').textContent = 'Mode Statis (Tanpa DB)';
  }

  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  global.WebGisView = {
    PRIO4_COLORS,
    RAIN5_BREAKS,
    RAIN5_COLORS,
    RAIN5_LABELS,
    P3_HIST_BREAKS,
    P3_HIST_LABELS,
    RIVER_TYPE_COLORS,
    MONTH_NAMES,
    normalizeKabName,
    jenksBreaks,
    getSeqColor,
    getSpiColor,
    getSpiPillClass,
    showToast,
    formatId,
    escapeHtml,
    updateDbBadge,
    setDbOfflineBadge,
    triggerDownload,
  };
})(window);
