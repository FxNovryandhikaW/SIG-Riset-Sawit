-- ============================================================================
-- SKEMA REFERENSI POSTGRESQL / POSTGIS — WEBGIS EMBUNG LAMPUNG (KELOMPOK IK-05)
-- CRS: EPSG:4326 (WGS 84) | Geografi untuk perhitungan jarak meter akurat
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS kabupaten_lampung (
  pcode VARCHAR(10) PRIMARY KEY,
  kabupaten VARCHAR(100) NOT NULL,
  peringkat_baseline INTEGER NOT NULL,
  luas_poligon_km2 DOUBLE PRECISION NOT NULL,
  spi3_sep_2026 DOUBLE PRECISION NOT NULL,
  skor_spi3_sep INTEGER NOT NULL,
  ch_tahunan_hist_mm DOUBLE PRECISION NOT NULL,
  skor_ch_utama INTEGER NOT NULL,
  rerata_skor_wo DOUBLE PRECISION NOT NULL,
  luas_sangat_tinggi_km2 DOUBLE PRECISION NOT NULL,
  pct_sangat_tinggi DOUBLE PRECISION NOT NULL,
  komponen_non_spi_wo DOUBLE PRECISION NOT NULL,
  geom GEOMETRY(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kab_geom ON kabupaten_lampung USING GIST (geom);

CREATE TABLE IF NOT EXISTS titik_embung (
  id SERIAL PRIMARY KEY,
  nama_lokasi VARCHAR(200) NOT NULL,
  kabupaten VARCHAR(100) NOT NULL,
  pcode VARCHAR(10) REFERENCES kabupaten_lampung(pcode) ON DELETE SET NULL,
  nilai_skor DOUBLE PRECISION NOT NULL,
  prioritas VARCHAR(40) NOT NULL,
  elevasi_m DOUBLE PRECISION DEFAULT 0,
  jarak_sungai_m DOUBLE PRECISION DEFAULT 0,
  slope_deg DOUBLE PRECISION DEFAULT 0,
  spi3_sep_2026 DOUBLE PRECISION DEFAULT 0,
  keterangan TEXT NOT NULL,
  sumber_input VARCHAR(80) DEFAULT 'Analisis Raster Fase 4',
  geom GEOMETRY(Point, 4326) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_embung_geom ON titik_embung USING GIST (geom);

CREATE TABLE IF NOT EXISTS titik_bendung (
  id SERIAL PRIMARY KEY,
  kode VARCHAR(20) NOT NULL UNIQUE,
  nama_bendung VARCHAR(150) NOT NULL,
  jenis VARCHAR(40) NOT NULL,
  kabupaten VARCHAR(100) NOT NULL,
  pcode VARCHAR(10) REFERENCES kabupaten_lampung(pcode) ON DELETE SET NULL,
  nama_das VARCHAR(100) NOT NULL,
  status VARCHAR(60) NOT NULL,
  fungsi TEXT NOT NULL,
  geom GEOMETRY(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bendung_geom ON titik_bendung USING GIST (geom);

CREATE TABLE IF NOT EXISTS jaringan_sungai (
  id SERIAL PRIMARY KEY,
  nama VARCHAR(150),
  tipe VARCHAR(40),
  panjang_km DOUBLE PRECISION,
  geom GEOMETRY(LineString, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sungai_geom ON jaringan_sungai USING GIST (geom);

CREATE TABLE IF NOT EXISTS gamma_params (
  pcode VARCHAR(10) REFERENCES kabupaten_lampung(pcode) ON DELETE CASCADE,
  skala VARCHAR(10) NOT NULL,
  bulan INTEGER NOT NULL CHECK (bulan BETWEEN 1 AND 12),
  shape DOUBLE PRECISION NOT NULL,
  scale DOUBLE PRECISION NOT NULL,
  q DOUBLE PRECISION NOT NULL,
  n_samples INTEGER NOT NULL,
  n_zeros INTEGER NOT NULL,
  mean_mm DOUBLE PRECISION NOT NULL,
  std_mm DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (pcode, skala, bulan)
);

CREATE TABLE IF NOT EXISTS spi_bulanan (
  period_id VARCHAR(10) NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  label VARCHAR(80) NOT NULL,
  pcode VARCHAR(10) REFERENCES kabupaten_lampung(pcode) ON DELETE CASCADE,
  kabupaten VARCHAR(100) NOT NULL,
  n_dekad INTEGER NOT NULL DEFAULT 3,
  version VARCHAR(20) NOT NULL DEFAULT 'final',
  metode VARCHAR(60) NOT NULL DEFAULT 'bulanan_penuh_3dekad',
  is_simulation BOOLEAN NOT NULL DEFAULT FALSE,
  ch_mm DOUBLE PRECISION NOT NULL,
  acc_1m DOUBLE PRECISION NOT NULL,
  acc_3m DOUBLE PRECISION NOT NULL,
  acc_6m DOUBLE PRECISION NOT NULL,
  spi_1 DOUBLE PRECISION NOT NULL,
  spi_3 DOUBLE PRECISION NOT NULL,
  spi_6 DOUBLE PRECISION NOT NULL,
  skor_spi_1 INTEGER NOT NULL,
  skor_spi_3 INTEGER NOT NULL,
  skor_spi_6 INTEGER NOT NULL,
  kat_spi_3 VARCHAR(40) NOT NULL,
  PRIMARY KEY (period_id, pcode)
);

-- ============================================================================
-- CONTOH KUERI SPASIAL POSTGIS YANG DIEKIVALENKAN OLEH BACKEND SQLITE
-- ============================================================================
-- 1. Analisis Radius / Buffer (15 km dari titik klik lon, lat):
-- SELECT id, nama_lokasi, kabupaten, nilai_skor,
--        ROUND((ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(105.30, -5.12), 4326)::geography) / 1000.0)::numeric, 2) AS jarak_km
-- FROM titik_embung
-- WHERE ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(105.30, -5.12), 4326)::geography, 15000)
-- ORDER BY jarak_km ASC;

-- 2. Kueri Titik dalam Wilayah (Point-in-Polygon & Hitungan per Kabupaten):
-- SELECT k.pcode, k.kabupaten, COUNT(e.id) AS jumlah_embung_pip
-- FROM kabupaten_lampung k
-- LEFT JOIN titik_embung e ON ST_Contains(k.geom, e.geom)
-- GROUP BY k.pcode, k.kabupaten
-- ORDER BY jumlah_embung_pip DESC, k.kabupaten ASC;
