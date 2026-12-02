/**
 * Modul Matematika SPI (Standardized Precipitation Index) — Pure JavaScript
 * Proyek SIG Kelompok IK-05 — WebGIS Prioritas Pembangunan Embung Provinsi Lampung
 *
 * Dirancang agar menghasilkan nilai IDENTIK dengan Python (scipy.stats.gamma + norm.ppf)
 * pada hitung_spi_fase2.py:
 *   - Distribusi Gamma 2-parameter (loc = 0) dengan CDF via regularized lower incomplete gamma P(a, x/scale)
 *   - Probabilitas campuran untuk curah hujan nol:
 *       H(x) = q                             jika x <= 0
 *       H(x) = q + (1 - q) * G(x; a, scale)  jika x > 0
 *   - Penjepit probabilitas identik: [1e-6, 1 - 1e-6]
 *   - Transformasi Inverse Normal Standar Phi^{-1}(H(x)) menggunakan pendekatan rasional Acklam
 *     (akurasi relatif < 1.15e-9 di seluruh domain).
 *
 * Kompatibel dengan Browser (window.SpiMath) dan Node.js (module.exports) untuk uji pembanding otomatis.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SpiMath = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PROB_EPS = 1e-6;

  /**
   * Log-Gamma ln(Gamma(z)) menggunakan pendekatan Lanczos (g=7, n=9).
   * Akurasi ~15 digit signifikan untuk semua z > 0.
   */
  function logGamma(z) {
    const p = [
      0.99999999999980993,
      676.5203681218851,
      -1259.1392167224028,
      771.32342877765313,
      -176.61502916214059,
      12.507343278686905,
      -0.13857109526572012,
      9.9843695780195716e-6,
      1.5056327351493116e-7,
    ];
    if (z < 0.5) {
      return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
    }
    const zz = z - 1;
    let x = p[0];
    for (let i = 1; i < p.length; i++) {
      x += p[i] / (zz + i);
    }
    const t = zz + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (zz + 0.5) * Math.log(t) - t + Math.log(x);
  }

  /**
   * Regularized lower incomplete gamma P(a, x) via representasi deret (untuk x < a + 1).
   */
  function gammaPSeries(a, x) {
    const MAX_IT = 500;
    const EPS = 1e-13;
    const gln = logGamma(a);
    let ap = a;
    let sum = 1.0 / a;
    let del = sum;
    for (let n = 1; n <= MAX_IT; n++) {
      ap += 1.0;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * EPS) {
        break;
      }
    }
    return sum * Math.exp(-x + a * Math.log(x) - gln);
  }

  /**
   * Regularized upper incomplete gamma Q(a, x) via pecahan kontinu Lentz termodifikasi (untuk x >= a + 1).
   */
  function gammaQCF(a, x) {
    const MAX_IT = 500;
    const EPS = 1e-13;
    const FPMIN = 1e-300;
    const gln = logGamma(a);
    let b = x + 1.0 - a;
    let c = 1.0 / FPMIN;
    let d = 1.0 / b;
    let h = d;
    for (let i = 1; i <= MAX_IT; i++) {
      const an = -i * (i - a);
      b += 2.0;
      d = an * d + b;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1.0 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1.0) < EPS) {
        break;
      }
    }
    return Math.exp(-x + a * Math.log(x) - gln) * h;
  }

  /**
   * CDF distribusi Gamma 2-parameter (loc = 0): G(x; shape, scale) = P(shape, x / scale).
   */
  function gammaCdf(x, shape, scale) {
    if (x <= 0) return 0.0;
    if (shape <= 0 || scale <= 0) return NaN;
    const z = x / scale;
    let p;
    if (z < shape + 1.0) {
      p = gammaPSeries(shape, z);
    } else {
      p = 1.0 - gammaQCF(shape, z);
    }
    if (p < 0.0) return 0.0;
    if (p > 1.0) return 1.0;
    return p;
  }

  /**
   * Inverse CDF Normal Standar Phi^{-1}(p) — Pendekatan rasional Peter John Acklam.
   * Akurasi relatif < 1.15e-9, cocok dengan scipy.stats.norm.ppf.
   */
  function normInv(p) {
    if (p <= 0.0) return -Infinity;
    if (p >= 1.0) return Infinity;

    const a = [
      -3.969683028665376e+01,
       2.209460984245205e+02,
      -2.759285104469687e+02,
       1.383577518672690e+02,
      -3.066479806614716e+01,
       2.506628277459239e+00,
    ];
    const b = [
      -5.447609879822406e+01,
       1.615858368580409e+02,
      -1.556989798598866e+02,
       6.680131188771972e+01,
      -1.328068155288572e+01,
    ];
    const c = [
      -7.784894002430293e-03,
      -3.223964580411365e-01,
      -2.400758277161838e+00,
      -2.549732539343734e+00,
       4.374664141464968e+00,
       2.938163982698783e+00,
    ];
    const d = [
       7.784695709041462e-03,
       3.224671290700398e-01,
       2.445134137142996e+00,
       3.754408661907416e+00,
    ];

    const pLow = 0.02425;
    const pHigh = 1.0 - pLow;
    let q, r;

    if (p < pLow) {
      q = Math.sqrt(-2.0 * Math.log(p));
      return (
        (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
      );
    } else if (p <= pHigh) {
      q = p - 0.5;
      r = q * q;
      return (
        ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0)
      );
    } else {
      q = Math.sqrt(-2.0 * Math.log(1.0 - p));
      return -(
        (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
      );
    }
  }

  /**
   * Hitung nilai SPI dari curah hujan akumulasi x dan parameter Gamma (shape, scale, q).
   */
  function computeSpiFromParams(x, shape, scale, q) {
    if (x === null || x === undefined || Number.isNaN(Number(x))) return NaN;
    const xv = Number(x);
    let h;
    if (xv <= 0.0) {
      h = q;
    } else {
      h = q + (1.0 - q) * gammaCdf(xv, shape, scale);
    }
    const hClipped = Math.min(1.0 - PROB_EPS, Math.max(PROB_EPS, h));
    return normInv(hClipped);
  }

  /**
   * Klasifikasi standar WMO (McKee et al., 1993) — identik dengan Python.
   */
  function classifySpiWmo(spiVal) {
    if (!Number.isFinite(spiVal)) return 'Tidak Tersedia';
    if (spiVal >= 2.0) return 'Sangat Basah Ekstrem';
    if (spiVal >= 1.5) return 'Sangat Basah';
    if (spiVal >= 1.0) return 'Basah Sedang';
    if (spiVal > -1.0) return 'Normal';
    if (spiVal > -1.5) return 'Kering Sedang';
    if (spiVal > -2.0) return 'Sangat Kering';
    return 'Kering Ekstrem';
  }

  /**
   * Skor prioritas embung 1-5 berdasarkan SPI — identik dengan Python.
   */
  function scoreSpiEmbung(spiVal) {
    if (!Number.isFinite(spiVal)) return null;
    if (spiVal <= -1.5) return 5;
    if (spiVal <= -1.0) return 4;
    if (spiVal < 1.0) return 3;
    if (spiVal < 1.5) return 2;
    return 1;
  }

  /**
   * Klasifikasi 4 kelas prioritas Weighted Overlay (1.00 - 5.00).
   */
  function classifyPriority(score) {
    if (!Number.isFinite(score)) return 'Tidak Tersedia';
    if (score >= 4.0) return 'Sangat tinggi';
    if (score >= 3.0) return 'Tinggi';
    if (score >= 2.0) return 'Sedang';
    return 'Rendah';
  }

  return {
    PROB_EPS,
    logGamma,
    gammaCdf,
    normInv,
    computeSpiFromParams,
    classifySpiWmo,
    scoreSpiEmbung,
    classifyPriority,
  };
});
