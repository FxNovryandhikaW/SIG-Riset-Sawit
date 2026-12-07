# WebGIS Prioritas Pembangunan Embung — Provinsi Lampung (Kelompok IK-05)

**Pemetaan Lokasi Prioritas Pembangunan Embung Berdasarkan Indeks Kekeringan CHIRPS dan Jaringan Sungai di Provinsi Lampung**

Proyek Akhir Mata Kuliah **Sistem Informasi Geografis (SIG)** — Program Studi S1 Ilmu Komputer.

- **Tema & Manfaat:** Lingkungan (Sumber Daya Air & Mitigasi Kekeringan) — Sistem Pendukung Keputusan (DSS) awal bagi **Pemerintah Provinsi Lampung** dan **BPBD** untuk menentukan wilayah & titik prioritas pembangunan embung di 15 kabupaten/kota.
- **Anggota Kelompok IK-05:**
  1. **Palwa Abiyyu Jaya**
  2. **Muhamad Arif**
  3. **Fx Novryandhika W.**
- **Sistem Koordinat:** Analisis QGIS `EPSG:32748` (WGS 84 / UTM Zone 48S) • Database & WebGIS `EPSG:4326` (WGS 84).
- **Link Hosting Publik Online:** `_(Isi URL Render.com setelah deploy, mis. https://webgis-embung-lampung-ik05.onrender.com)_`

> **Catatan Keterbatasan:** Hasil analisis GIS ini merupakan penapisan (*screening*) spasial awal berbasis data sekunder dan **bukan bukti kelayakan teknis pembangunan fisik**. Setiap lokasi kandidat tetap wajib melalui **survei teknis lapangan** (topografi detail, geoteknik, hidrologi lokal, legalitas lahan, dan kajian lingkungan).

---

## 1. Fitur Utama Aplikasi (Memenuhi Seluruh Aspek Rubrik SIG)

1. **5 Peta Wajib (P1–P5) Sesuai Tab `Rencana Peta` Spreadsheet + Peta Dasar, Layer, Legenda, Label, Arah Utara & Popup:**
   - **P1 — Peta Administrasi Provinsi Lampung:** Poligon *Simbol Tunggal* + label 15 kabupaten/kota otomatis aktif (+ PDF 300 DPI `Peta_P1_Administrasi_Lampung_300DPI.pdf`).
   - **P2 — Peta Persebaran Jaringan Sungai & Lokasi Bendung:** Simbologi kualitatif *Unique Values* tipe sungai (`river`, `canal`, `stream`) + **6 Titik Bendung/Bendungan Eksisting** (Batutegi, Way Sekampung, Margatiga, Way Rarem, Way Jepara, Argoguruh) dari SQLite (+ PDF 300 DPI `Peta_P2_Sungai_dan_Bendung_Lampung_300DPI.pdf`).
   - **P3 — Peta Distribusi Curah Hujan CHIRPS:** Skema *Sequential* 5 kelas (`mm/bulan`, rerata bulanan historis 1981–2025).
   - **P4 — Peta Prioritas Pembangunan Embung (*Weighted Overlay*):** Sub-mode **4 Kelas Raster 500 m** (Sangat tinggi hijau tua, Tinggi hijau muda, Sedang kuning, Rendah merah) dan **3 Kelas Natural Breaks (Jenks)** per kabupaten + 21 titik potensial embung.
   - **P5 — Peta Dinamika Curah Hujan & SPI (Runtun Waktu Jan–Nov 2026 + Simulasi DB):** Sub-mode **Curah Hujan Bulanan (`mm/bulan`, Sequential 5 kelas)** dan **SPI (Diverging Merah–Putih–Biru)**, tersinkronisasi penuh dengan **Time Slider** dan **Grafik Tren Dual-Axis (Chart.js)** per provinsi/kabupaten.
   - Dilengkapi 3 basemap (*OpenStreetMap*, *Satelit Esri*, *CartoDB Light*), **Arah Utara (*North Arrow*)**, skala metrik, koordinat live `EPSG:4326`, legenda dinamis, dan popup interaktif (`Ubah`, `Hapus`, `Buffer`).
2. **Data Dinamis Full CRUD Lewat Web ke Database SQLite (Bukan GeoJSON Statis):**
   - **CRUD Titik Potensial Embung (`/api/embung`):**
     - **Tambah (`POST`):** Klik tombol `+ Titik Embung` → klik langsung di peta (kabupaten otomatis terdeteksi secara geometris via *Point-in-Polygon*) → simpan ke tabel SQLite `titik_embung`.
     - **Ubah (`PUT`):** Klik tombol `Ubah` di popup titik → perbarui atribut atau pindah koordinat di peta.
     - **Hapus (`DELETE`):** Klik tombol `Hapus` di popup titik → hapus permanen dari database SQLite.
   - **CRUD Periode Simulasi Curah Hujan & SPI (`/api/periods`):**
     - **Tambah/Hitung Ulang (`POST`):** Unggah/edit CSV (`kabupaten,bulan,curah_hujan_mm`) → server menghitung `SPI-1`, `SPI-3`, `SPI-6` menggunakan parameter distribusi Gamma 1981–2025 dari database SQLite (konsistensi Python SciPy vs JavaScript teruji hingga `5,01 × 10⁻⁹`) dan menyimpannya ke tabel `spi_bulanan`.
     - **Hapus (`DELETE`):** Hapus periode simulasi buatan pengguna dari database SQLite.
3. **Analisis & Kueri Spasial Interaktif (Backend SQLite + Frontend Leaflet):**
   - **Analisis Radius / Buffer Spasial (`/api/spatial/buffer`):** Klik lokasi mana saja di peta (atau tombol `Buffer` di popup embung) dengan radius `5–50 km` untuk menampilkan lingkaran buffer, menghitung jarak Haversine ke titik embung terdekat, serta jumlah & panjang segmen sungai OSM di dalam radius.
   - **Kueri Titik dalam Wilayah (*Point-in-Polygon*) & Hitungan per Wilayah (`/api/spatial/point-in-polygon`, `/api/spatial/within-kabupaten`):** Menghitung jumlah titik embung secara geometris (*ray-casting*) di dalam setiap poligon kabupaten secara *live* dan memfilter wilayah kritis (Prioritas Sangat Tinggi `WO ≥ 4,00`, Sangat Kering `SPI ≤ -1,50`, atau `≥ 2 Titik Embung`).
4. **Time Slider (Jan–Nov 2026 + Periode Simulasi), Tabel Peringkat Sortable & Ekspor:**
   - Animasi perubahan SPI bulanan, tabel peringkat 15 kabupaten/kota yang dapat diurutkan, dan tombol unduh hasil aktif (`CSV` & `GeoJSON`).

---

## 2. Data Spasial & Sumber Data Resmi

| No | Dataset | Sumber Resmi | Tipe Geometri / Format | CRS |
|---|---|---|---|---|
| 1 | Curah Hujan Subnasional CHIRPS (1981–2026) | HDX / WFP / CHC UCSB (`idn-rainfall-subnat-full.csv`) | Tabular dekadal (`PCODE`), 45 thn kalibrasi `final` + 2026 | Relasional (`PCODE`) |
| 2 | Batas Administrasi 15 Kab/Kota Lampung | HDX COD-AB Indonesia (`idn_admin2.shp`, `ID1888 Danau` dikeluarkan) | MultiPolygon | `EPSG:32748` → `EPSG:4326` |
| 3 | Jaringan Sungai Lampung | OpenStreetMap (4.362 km) + Turunan Copernicus DEM (5.021 km) | LineString | `EPSG:32748` → `EPSG:4326` |
| 4 | DEM & Kemiringan Lereng (Slope) | Copernicus DEM GLO-30 (30 m, ESA / AWS Open Data) | Raster GeoTIFF (grid overlay 500 m) | `EPSG:32748` |
| 5 | 21 Titik Potensial Embung | Seleksi semi-otomatis raster WO (15 dasar + 6 terluas Sangat tinggi) | Point (`titik_embung` SQLite) | `EPSG:32748` → `EPSG:4326` |

---

## 3. Struktur Folder & Skema SQL Database

```text
PROYEK_EMBUNG/
├── api/
│   └── index.js                           # Entry point Vercel Serverless API -> Router MVC
├── backend/                               # === BACKEND MVC (Vercel & Lokal) ===
│   ├── server.js                          # Server lokal dual-mode (Static public/ + Router MVC)
│   ├── config/
│   │   ├── env.js                         # Deteksi mode Supabase PostGIS Cloud vs SQLite Lokal
│   │   ├── http.js                        # Helper JSON, CORS & parser body HTTP
│   │   ├── supabaseClient.js              # Klien Supabase PostgREST & PostGIS RPC (0 deps)
│   │   └── sqliteClient.js                # Klien SQLite Lokal lazy-loaded (node:sqlite)
│   ├── models/
│   │   ├── mapLayerModel.js               # Model Layer Peta (Kabupaten, Prioritas, Sungai, Bendung)
│   │   ├── embungModel.js                 # Model CRUD Titik Potensial Embung
│   │   ├── spiModel.js                    # Model Parameter Gamma & Runtun Waktu SPI
│   │   └── spatialModel.js                # Model Kueri Spasial (Buffer, PIP, Within-Kabupaten)
│   ├── controllers/
│   │   ├── healthController.js            # Controller /api/health
│   │   ├── mapLayerController.js          # Controller /api/kabupaten, /prioritas, /sungai, /bendung
│   │   ├── embungController.js            # Controller CRUD /api/embung(/:id)
│   │   ├── spiController.js               # Controller /api/gamma & /api/periods(/:id)
│   │   └── spatialController.js           # Controller /api/spatial/*
│   └── routes/
│       └── apiRouter.js                   # Router terpusat memetakan /api/* -> Controller
├── public/                                # === FRONTEND STATIC & MVC (Leaflet.js) ===
│   ├── index.html                         # Template View utama
│   ├── css/style.css                      # Styling View
│   ├── data/                              # Fallback data statis GeoJSON, JSON & contoh CSV
│   └── js/
│       ├── utils/spi-math.js              # Modul domain matematika SPI Gamma campuran
│       ├── model/webgisModel.js           # Frontend Model (State, Data Store & REST Client)
│       ├── view/mapView.js                # Frontend View (Simbolisasi, Jenks, Toast & Badge)
│       └── controller/
│           ├── mapController.js           # Controller Peta Leaflet, Layer P1–P5 & Simbologi
│           ├── dashboardController.js     # Controller KPI, Time Dock, Chart.js, Tabel & Ekspor
│           ├── spatialController.js       # Controller Kueri Spasial (Buffer & Filter PIP)
│           ├── crudController.js          # Controller CRUD Titik Embung & Simulasi CSV
│           └── appController.js           # Orchestrator utama & inisialisasi aplikasi
├── vercel.json                            # Konfigurasi routing Vercel (outputDirectory public)
├── package.json                           # Konfigurasi Node.js 22 (0 npm dependencies)
├── README.md                              # Dokumentasi proyek, arsitektur MVC, hosting & tugas
├── Laporan_Proyek_Akhir_SIG_IK05.md       # Laporan proyek akhir lengkap + naskah demo 5 menit
├── database/
│   ├── 01_supabase_schema_postgis.sql     # Skema 7 tabel PostGIS + 6 fungsi RPC spasial Supabase
│   ├── 02_supabase_seed_core.sql          # Seed 15 kab, 21 embung, 6 bendung, 540 Gamma, 165 SPI
│   ├── 03a_prioritas_kelas4.sql           # Seed poligon prioritas Sangat tinggi (222 KB)
│   ├── 03b1_prioritas_kelas3_part1.sql    # Seed poligon prioritas Tinggi bagian 1/2 (163 KB)
│   ├── 03b2_prioritas_kelas3_part2.sql    # Gabung poligon prioritas Tinggi bagian 2/2 (137 KB)
│   ├── 03c1_prioritas_kelas2_sungai_part1.sql # Seed poligon Sedang + 400 sungai (183 KB)
│   ├── 03c2_sungai_part2.sql              # Seed 651 segmen sungai OSM sisanya (163 KB)
│   └── init_database.sql                  # Skema 7 tabel SQLite lokal + seed lengkap data nyata
├── 01_Data_Curah_Hujan/                   # Output SPI (CSV), parameter Gamma (JSON)
├── 02_Data_Administrasi/                  # administrasi_lampung.gpkg (15 kab, EPSG:32748)
├── 03_Data_Sungai/                        # sungai_osm, sungai_turunan_dem, sungai_lampung.gpkg
├── 04_Data_DEM/                           # dem_lampung_500m_utm48s.tif & flow_accum
├── 05_Hasil_Analisis/                     # Proyek QGIS (.qgz), raster skor, WO, sensitivitas, 21 titik
└── 06_Peta_Final/                         # Peta P1, P2, Peta Final & 6 Peta Tematik (PDF 300 DPI)
```

---

## 4. Cara Instalasi & Menjalankan Lokal

### Prasyarat
- **Node.js v22.5+** (sudah menyertakan modul bawaan `node:sqlite` sehingga **tidak perlu `npm install`**).

### Langkah Menjalankan
```bash
git clone <url-repo-github-ik05>
cd PROYEK_EMBUNG
npm start
```
Saat pertama kali dijalankan, `backend/server.js` otomatis membangun `database/embung_lampung.db` dari `database/init_database.sql`. Buka browser ke:
```text
http://localhost:3000
```

---

## 5. Cara Hosting Publik Online: Supabase (PostGIS) + Vercel (Gratis & Permanen)

### Langkah A — Siapkan Database Cloud PostGIS di Supabase (3 Menit)
1. Buat akun gratis di [https://supabase.com](https://supabase.com) → **New Project** (pilih Region: **Southeast Asia / Singapore**).
2. Buka menu **SQL Editor** → **New query**, lalu jalankan file SQL berikut **secara berurutan** (semua <225 KB agar lancar di browser SQL Editor Supabase):
   1. `database/01_supabase_schema_postgis.sql` *(aktif PostGIS, 7 tabel, GIST index, trigger, & 6 fungsi RPC `ST_Contains` / `ST_DWithin`)*
   2. `database/02_supabase_seed_core.sql` *(15 kabupaten, 21 embung, 6 bendung, 540 Gamma, 165 SPI Jan–Nov 2026)*
   3. `database/03a_prioritas_kelas4.sql` *(poligon Sangat tinggi)*
   4. `database/03b1_prioritas_kelas3_part1.sql` → `database/03b2_prioritas_kelas3_part2.sql` *(poligon Tinggi)*
   5. `database/03c1_prioritas_kelas2_sungai_part1.sql` → `database/03c2_sungai_part2.sql` *(poligon Sedang & 1.051 segmen sungai OSM)*
3. Buka **Project Settings → API** (atau **Data API**), catat:
   - **`Project URL`** (contoh: `https://xxxx.supabase.co`)
   - **`anon public` key** (atau **`service_role`** key)

### Langkah B — Deploy WebGIS & Serverless API di Vercel (2 Menit)
1. Push isi folder `PROYEK_EMBUNG/` ke repositori **GitHub Publik**.
2. Buka [https://vercel.com](https://vercel.com) → **Add New → Project** → pilih repositori GitHub Anda.
   - Framework Preset: **Other** (otomatis membaca [vercel.json](vercel.json) dan `api/index.js`, 0 `npm install`).
3. Pada bagian **Environment Variables**, tambahkan 2 variabel:
   - `SUPABASE_URL` = *Project URL Supabase Anda*
   - `SUPABASE_KEY` = *anon key / service_role key Supabase Anda*
4. Klik **Deploy** → tunggu ~20 detik! WebGIS langsung aktif online dengan lencana **`● PostGIS Cloud`** di kanan atas.
5. *(Opsional uji Supabase dari laptop sebelum deploy)*: Salin `.env.example` menjadi `.env`, isi `SUPABASE_URL` & `SUPABASE_KEY`, lalu jalankan `node backend/server.js` — server lokal pun otomatis tersambung ke Supabase PostGIS!

---

## 6. Pratinjau Peta & Validasi

- **Peta Final Prioritas Embung (300 DPI):** ![Peta Prioritas Embung Lampung](06_Peta_Final/Peta_Prioritas_Embung_Lampung_300DPI.png)
- **Validasi Statistik SPI-3 (1981–2025 & 2026):** ![Validasi SPI Lampung](05_Hasil_Analisis/validasi_spi_visual.png)
- *(Tambahkan tangkapan layar WebGIS online: halaman utama, CRUD tambah titik embung, dan hasil analisis buffer ke folder `docs/screenshots/` setelah deploy publik.)*

---

## 7. Pembagian Penjelasan Kode (Presentasi Kelompok IK-05)

1. **Palwa Abiyyu Jaya — Data Curah Hujan, Validasi SPI Gamma & Database PostGIS (`01_Data_Curah_Hujan/`, `database/01..03_supabase_*.sql`):**
   - Menjelaskan audit dataset HDX 1981–2026, perhitungan SPI Gamma campuran, validasi 45 tahun (`mean=0,00093`, `SD=1,00019`), serta struktur 7 tabel PostGIS Supabase & fungsi RPC spasial (`ST_Contains`, `ST_DWithin`).
2. **Muhamad Arif — Pengolahan QGIS, Weighted Overlay, Sensitivitas & 21 Titik (`05_Hasil_Analisis/`, `06_Peta_Final/`):**
   - Menjelaskan perbandingan sungai OSM vs turunan DEM, penyelarasan grid 500 m, *Weighted Overlay* (`40/30/20/10`), hasil uji sensitivitas, seleksi 21 titik embung & 6 bendung eksisting, serta proyek QGIS `.qgz` & peta PDF 300 DPI.
3. **Fx Novryandhika W. — Backend Serverless API, Kueri Spasial & Frontend WebGIS (`api/`, `backend/`, `public/`):**
   - Menjelaskan arsitektur Vercel Serverless API + Supabase PostGIS (`GET/POST/PUT/DELETE`), kueri spasial Buffer & Point-in-Polygon, rumus SPI di `spi-math.js`, serta demo langsung 5 Peta Wajib (P1–P5), CRUD embung & simulasi CSV.
