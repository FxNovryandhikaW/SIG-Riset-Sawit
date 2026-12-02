# LAPORAN PROYEK AKHIR SISTEM INFORMASI GEOGRAFIS (SIG)

**Judul:** Pemetaan Lokasi Prioritas Pembangunan Embung Berdasarkan Indeks Kekeringan CHIRPS dan Jaringan Sungai di Provinsi Lampung  
**Kode / Kelompok:** IK-05 — Program Studi S1 Ilmu Komputer  
**Anggota Kelompok:**
1. Palwa Abiyyu Jaya
2. Muhamad Arif
3. Fx Novryandhika W.

**Tema:** Lingkungan (Sumber Daya Air & Mitigasi Kekeringan)  
**Pengguna Keputusan (DSS):** Pemerintah Provinsi Lampung dan Badan Penanggulangan Bencana Daerah (BPBD)  
**Sistem Koordinat Kerja:** `EPSG:32748` (WGS 84 / UTM Zone 48S) | **Tampil WebGIS:** `EPSG:4326` (WGS 84)  
**Perangkat Lunak:** QGIS 3.44.15, Python 3.12 (`pandas`, `numpy`, `scipy`, `geopandas`, `GDAL`), Leaflet.js 1.9.4

---

> **Catatan Penting Kelayakan:** Seluruh peta, peringkat kabupaten, dan 21 titik potensial embung yang dihasilkan pada laporan ini merupakan **penapisan (*screening*) spasial awal** berbasis data sekunder guna mendukung perencanaan awal Pemerintah Provinsi Lampung dan BPBD, **bukan bukti kelayakan teknis pembangunan fisik**. Penentuan tapak konstruksi embung tetap wajib melalui **survei teknis lapangan** (topografi detail, penyelidikan tanah/geoteknik, neraca air lokal, status kepemilikan lahan, dan kajian lingkungan).

---

## BAB 1. PENDAHULUAN

### 1.1 Latar Belakang
Provinsi Lampung merupakan salah satu lumbung pangan utama di Pulau Sumatra dengan dominasi lahan pertanian tadah hujan dan perkebunan yang sangat bergantung pada variabilitas curah hujan musiman. Pada periode musim kemarau, anomali penurunan curah hujan sering memicu defisit air pertanian, penurunan debit sungai, dan kekeringan meteorologis hingga hidrologis. Salah satu intervensi konservasi air skala lokal yang efektif adalah pembangunan **embung** (*small retention pond*) untuk menampung limpasan hujan dan aliran sungai pada musim basah sebagai cadangan air pada musim kemarau.

Namun, keterbatasan anggaran daerah menuntut penentuan lokasi prioritas yang terukur, transparan, dan berbasis bukti spasial. Oleh karena itu, diperlukan sistem pendukung keputusan (*Decision Support System* / DSS) berbasis Sistem Informasi Geografis (SIG) yang mengintegrasikan dinamika indeks kekeringan **Standardized Precipitation Index (SPI)** dari data satelit **CHIRPS**, kedekatan terhadap **jaringan sungai**, **kemiringan lereng (*slope*)**, dan **pola curah hujan historis** ke dalam metode *Weighted Overlay* serta memvisualisasikannya secara interaktif melalui WebGIS.

### 1.2 Rumusan Masalah
1. Bagaimana mengolah seri historis curah hujan dekadal CHIRPS subnasional HDX untuk menghitung indeks kekeringan SPI bulanan Provinsi Lampung secara valid secara statistik?
2. Bagaimana memetakan zona prioritas pembangunan embung di 15 kabupaten/kota Provinsi Lampung menggunakan pendekatan hibrida (*Weighted Overlay* pada grid raster 500 m) serta menguji sensitivitas model terhadap perubahan bobot dan arah skoring?
3. Bagaimana menentukan sebaran 21 titik kandidat embung secara objektif, terdokumentasi, dan tidak acak?
4. Bagaimana membangun WebGIS statis (Leaflet.js) yang mampu mensimulasikan pembaruan data curah hujan bulan terbaru secara *real-time* di sisi klien dengan hasil SPI yang konsisten terhadap perhitungan Python?

### 1.3 Tujuan Proyek
1. Menghasilkan seri waktu SPI-1, SPI-3 (utama), dan SPI-6 Provinsi Lampung (15 kabupaten/kota) berbasis distribusi Gamma terkalibrasi pada data historis 1981–2025 (45 tahun) serta tampilan dinamika Januari–November 2026.
2. Menyusun peta prioritas pembangunan embung (4 kelas) dan peringkat 15 kabupaten/kota melalui analisis spasial ter-align di QGIS 3.44 (`EPSG:32748`, resolusi 500 m), lengkap dengan uji sensitivitas bobot dan arah curah hujan.
3. Menetapkan 21 titik potensial embung (15 alokasi dasar + 6 alokasi tambahan berdasarkan luas kelas Sangat tinggi) dengan atribut skor hasil *sampling* raster langsung.
4. Mengembangkan WebGIS statis berbasis Leaflet.js (siap deploy di GitHub Pages) yang menyediakan *time slider* Jan–Nov 2026, simulasi unggah CSV bulan terbaru, tabel peringkat interaktif, dan fitur unduh hasil.

---

## BAB 2. DATA, SUMBER DATA, DAN PRA-PENGOLAHAN

### 2.1 Inventarisasi Sumber Data Aktual
Seluruh data yang diolah pada proyek ini berasal dari dataset terbuka resmi yang diperiksa langsung tanpa pembangkitan angka fiktif:

| No | Dataset | Sumber Resmi | Format & Skala / Resolusi | Rentang Waktu / Cakupan | CRS Asli |
|---|---|---|---|---|---|
| 1 | Curah Hujan Subnasional Indonesia (`idn-rainfall-subnat-full.csv`, 106,13 MB) | HDX / WFP / CHC UCSB (CHIRPS v2) | CSV dekadal (tgl 1, 11, 21), satuan `mm`, 903.097 baris (24.765 baris ADM2 Lampung) | `1981-01-01` s.d. `2026-11-01` (45 thn penuh + 2026) | Tabular (`PCODE`) |
| 2 | Batas Administrasi Kabupaten/Kota Indonesia (`idn_admin2.shp`) | HDX COD-AB Indonesia (UN OCHA / BPS) | Shapefile poligon ADM2 (15 kab/kota Lampung, luas `33.549,27 km²`) | Valid sejak 2020-04-01 (pemekaran Pesisir Barat tercakup) | `EPSG:4326` |
| 3 | Jaringan Sungai Utama Lampung (`osm_waterways_lampung_raw.json`) | OpenStreetMap (Overpass API) | LineString (`river`, `canal`, `stream` bernama): `1.051` segmen (`4.362,29 km`) | Ekstraksi 2026, wilayah Lampung | `EPSG:4326` |
| 4 | Digital Elevation Model (`copernicus_glo30_tiles`, 10 tile) | Copernicus DEM GLO-30 (ESA / AWS Open Data) | GeoTIFF COG resolusi 1 arcsec (~30 m) | Global DSM terbaru (10 tile `S04E103`–`S07E105`) | `EPSG:4326` |
| 5 | Filter Kawasan Lindung & Permukiman (Opsional) | OpenStreetMap / WDPA / KLHK | *Tidak berhasil diunduh akibat HTTP 502 Overpass saat pra-pengolahan* | Dicatat eksplisit sebagai keterbatasan pada Bab 5 | — |

### 2.2 Audit Data dan Pemetaan Kode Wilayah (Fase 1)
Pemeriksaan langsung terhadap `idn-rainfall-subnat-full.csv` dan `idn_admin2.shp` menemukan tiga fakta penting yang ditangani secara eksplisit sebelum analisis:
1. **Ketiadaan kolom nama kabupaten di CSV HDX & perbedaan ejaan:** CSV HDX hanya memuat kolom `PCODE` (`ID1801` s.d. `ID1813`, `ID1871`, `ID1872`), sedangkan di poligon COD-AB ditemukan perbedaan ejaan `Tulangbawang` (tanpa spasi) versus ejaan baku `Tulang Bawang`. Oleh karena itu, seluruh proses *join* dikunci menggunakan kunci **`PCODE == adm2_pcode`** (100% cocok untuk ke-15 kabupaten/kota; terdokumentasi di `05_Hasil_Analisis/tabel_pemetaan_kabupaten_fase1.csv`).
2. **Fitur non-kabupaten `ID1888 (Danau)`:** Pada `idn_admin2.shp` terdapat 16 fitur dengan `adm1_pcode = 'ID18'`, karena menyertakan poligon perairan **Danau Ranau (`ID1888`, luas 28,91 km²)** yang tidak ada di tabel curah hujan HDX. Fitur `ID1888` dikeluarkan secara eksplisit agar tepat tersisa 15 kabupaten/kota.
3. **Status data tahun 2026 pada HDX:**
   - **Januari–September 2026 (9 bulan):** Lengkap 3 dekad/bulan, seluruhnya berstatus `version = final`.
   - **Oktober 2026:** Lengkap 3 dekad, berstatus `version = prelim`.
   - **November 2026:** **Parsial — baru tersedia 1 dekad (`2026-11-01`, `version = prelim`)**.

---

## BAB 3. METODOLOGI

### 3.1 Pendekatan Hibrida dan Grid Acuan Tunggal
Sesuai desain sistem, digunakan **pendekatan hibrida**: indeks kekeringan **SPI** dihitung pada level kabupaten/kota menggunakan Python, di-*join* ke poligon batas kabupaten (`administrasi_lampung.gpkg`), lalu dirasterkan ke **satu grid acuan tunggal** agar sejajar piksel-per-piksel dengan raster jarak sungai, lereng (*slope*), dan curah hujan:
- **CRS Kerja:** `EPSG:32748` (WGS 84 / UTM Zone 48S — satuan meter untuk akurasi jarak dan luas).
- **Resolusi Piksel:** **`500 m × 500 m`** (`0,25 km²` = `25 Ha`/piksel). *Alasan asumsi:* Resolusi 500 m cukup tajam untuk merepresentasikan koridor 0–500 m di sekitar sungai dan variasi lereng topografi Lampung (~134.212 sel daratan, `590 × 545` sel) tanpa menimbulkan beban komputasi berlebihan pada QGIS maupun ukuran poligon WebGIS.
- **Extent Grid Acuan:** `(340500, 9317000, 635500, 9589500)` m, `NoData = -9999`.

### 3.2 Perhitungan SPI dengan Python (Distribusi Gamma Campuran)
Perhitungan dilakukan di Python (`hitung_spi_fase2.py`) mengacu pada panduan WMO (2012) dan McKee et al. (1993):
1. **Agregasi dekadal ke bulanan:** Menjumlahkan `rfh` dari 3 dekad penuh (`n_dekad == 3`). Uji konsistensi membuktikan selisih maksimum $|\sum \text{rfh}_{3\text{ dekad}} - \text{r1h}_{\text{tgl }21}| = 0{,}000070\text{ mm}$.
2. **Skala akumulasi:** Dihitung untuk **SPI-1**, **SPI-3 (skala utama)**, dan **SPI-6**. *Alasan pemilihan SPI-3:* Akumulasi 3 bulan menangkap defisit kelembaban tanah dan suplai air musiman yang paling relevan terhadap kebutuhan tampungan embung pertanian.
3. **Kalibrasi Gamma 2-parameter (MLE, `floc=0`):** Di-*fit* per kabupaten per bulan kalender (1–12) menggunakan periode historis **1981–2025 (45 tahun penuh, 100% `final`, melampaui syarat minimal WMO $\ge 30$ tahun)**. Probabilitas campuran menangani nilai curah hujan nol ($q = m/n$):
   $$H(x) = \begin{cases} q, & x \le 0 \\ q + (1 - q)\,G(x; \alpha, \beta), & x > 0 \end{cases}, \qquad \text{SPI} = \Phi^{-1}\!\big(\text{clip}(H(x),\,10^{-6},\,1-10^{-6})\big)$$
4. **Penanganan khusus November 2026 parsial:** Karena curah hujan transisi monsun Lampung meningkat tajam antara 1 November (`r3h` rerata historis `452,59 mm`) dan 30 November (`574,32 mm`), titik `2026-11` **tidak** dijumlahkan sebagai 1 dekad tunggal melainkan dievaluasi *apple-to-apple* menggunakan rolling aktual per `2026-11-01` (`r1h`, `r3h`, `sum18`) terhadap distribusi Gamma historis pada tanggal yang sama (`YYYY-11-01`, 1981–2025).

### 3.3 Perbandingan Jaringan Sungai (OSM vs Turunan DEM)
Sesuai keputusan desain, jaringan sungai **OSM** (`1.051` segmen, `4.362,29 km`) dibandingkan secara kuantitatif terhadap **sungai turunan Copernicus DEM** (`8.573` segmen, `5.021,44 km`) yang diekstraksi menggunakan algoritma *Priority-Flood depression filling* (Barnes et al., 2014) dan arah aliran D8 dengan ambang daerah tangkapan $\ge 25\text{ km}^2$. Hasil perbandingan (Bab 4.2) menunjukkan kesenjangan besar pemetaan OSM di pedalaman timur/utara (khususnya Mesuji), sementara OSM unggul menangkap saluran/kanal di perkotaan (Kota Metro & Bandar Lampung). Oleh karena itu, **digunakan jaringan sungai gabungan OSM + DEM (`9.624` segmen)** sebagai masukan perhitungan *Proximity (Raster Distance)* dalam satuan meter.

### 3.4 Skoring (1–5), Bobot Weighted Overlay, dan Alasan Asumsi
Seluruh parameter diubah menjadi skala skor **1–5** (makin tinggi = makin prioritas):

| Parameter | Kelas & Nilai Skor (5 → 1) | Bobot | Alasan Asumsi |
|---|---|---|---|
| **SPI-3 (Sep 2026)** | `≤-1,50`: 5 \| `-1,49..-1,00`: 4 \| `-0,99..0,99`: 3 \| `1,00..1,49`: 2 \| `≥1,50`: 1 | **40%** | Faktor pemicu utama urgensi kekeringan. Dipilih **September 2026** (status `final`, akhir kemarau) karena membedakan 8 kab skor 5 vs 7 kab skor 4; sedangkan Agustus 2026 bernilai ≤`-1,84` seragam di 15 kab (diuji dalam sensitivitas). |
| **Jarak dari Sungai (m)** | `0–500`: 5 \| `>500–1.000`: 4 \| `>1.000–2.000`: 3 \| `>2.000–3.000`: 2 \| `>3.000`: 1 | **30%** | Embung memerlukan sumber suplai aliran permukaan/sungai terdekat untuk pengisian tampungan dan efisiensi jaringan penyaluran. |
| **Kemiringan Lereng / Slope (°)** | `0–8°`: 5 \| `>8–15°`: 4 \| `>15–25°`: 3 \| `>25–40°`: 2 \| `>40°`: 1 | **20%** | Lereng datar–landai memudahkan konstruksi kolam tampungan, meminimalkan galian-timbunan, dan mengurangi risiko longsor. Slope dihitung di resolusi `90 m` terlebih dahulu sebelum dirata-ratakan ke `500 m`. |
| **Curah Hujan Tahunan Historis (1981–2025, Quantile)** | `2.267–2.426`: 5 \| `2.426–2.608`: 4 \| `2.608–2.692`: 3 \| `2.692–2.768`: 2 \| `2.768–2.869`: 1 (mm/thn) | **10%** | Arah utama: curah hujan lebih rendah = skor lebih tinggi (konsisten tema kekeringan kronis). Arah sebaliknya (CH lebih tinggi = suplai tampungan lebih besar) diuji pada analisis sensitivitas. |

Formula *Raster Calculator*:
$$\text{Skor\_WO} = (0{,}40 \times \text{SPI\_Skor}) + (0{,}30 \times \text{Sungai\_Skor}) + (0{,}20 \times \text{Slope\_Skor}) + (0{,}10 \times \text{CurahHujan\_Skor})$$

Klasifikasi 4 kelas prioritas: **`4,00–5,00` Sangat tinggi**, **`3,00–3,99` Tinggi**, **`2,00–2,99` Sedang**, **`1,00–1,99` Rendah**.

### 3.5 Metode Seleksi Semi-Otomatis 21 Titik Embung
Alokasi 21 titik mengikuti aturan deterministik: **15 titik dasar** (1 titik per kabupaten/kota) ditambah **6 titik tambahan** (+1 untuk masing-masing 6 kabupaten dengan luas kelas Sangat tinggi terbesar). Kandidat diekstrak dari sel raster berkelas minimal Tinggi (diutamakan skor maksimum/Sangat tinggi), menerapkan jarak minimal antar-titik $\ge 5\text{ km}$ secara global, *tie-breaker* hidrologis (menghindari zona pasang surut $< 15\text{ m}$ mdpl dan permukaan air datar mutlak $< 0{,}5^\circ$, memilih lereng landai ideal $\approx 2^\circ$ dan dekat sungai), serta mengekstrak `nilai_skor` langsung dari raster (`Sample Raster Values`).

---

## BAB 4. HASIL DAN PEMBAHASAN

### 4.1 Validasi SPI Historis (45 Tahun) dan Dinamika SPI-3 Tahun 2026
Kalibrasi Gamma pada periode **1981–2025 (45 tahun penuh, `final`)** menghasilkan distribusi SPI yang sangat mendekati distribusi normal standar $N(0,1)$:

| Skala SPI | Jumlah Observasi (15 Kab) | Rerata SPI (Target $\approx 0$) | Simpangan Baku (Target $\approx 1$) | Min | Max | % Kering ($\le -1$) | % Basah ($\ge +1$) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **SPI-1** | 8.100 | `0,00109` | `1,00021` | `-3,4988` | `+4,1622` | 17,42% | 15,04% |
| **SPI-3 (Utama)** | 8.070 | `0,00093` | `1,00019` | `-3,2953` | `+3,7399` | 17,41% | 14,47% |
| **SPI-6** | 8.025 | `0,00062` | `1,00014` | `-3,6190` | `+2,8487` | 16,11% | 14,73% |

Dinamika **SPI-3 Januari–November 2026** (visualisasi pada `05_Hasil_Analisis/validasi_spi_visual.png`) menunjukkan pola transisi musim yang tajam:
- **Januari–Mei 2026:** Kondisi Normal hingga Sangat Basah Ekstrem (puncak basah Maret 2026 di Lampung Timur `SPI-3 = +2,22`, Lampung Selatan `+1,88`, Kota Metro `+1,80`).
- **Juni–Juli 2026:** Awal kekeringan terdeteksi lebih dini di wilayah utara/tengah (`Tulang Bawang -1,21`, `Mesuji -1,04`, `Lampung Tengah -1,01` pada Juni 2026).
- **Agustus 2026 (Puncak Kekeringan):** Seluruh 15 kabupaten mengalami kekeringan berat hingga ekstrem (`-1,84` s.d. `-2,07`), dengan 5 kabupaten masuk kategori **Kering Ekstrem ($\le -2,00$)**: Way Kanan (`-2,07`), Tulang Bawang Barat (`-2,03`), Mesuji (`-2,01`), Lampung Tengah (`-2,00`), dan Kota Metro (`-2,00`).
- **September 2026 (Baseline Overlay):** Membedakan ketahanan kekeringan akhir kemarau antara **8 kabupaten Sangat Kering (Skor 5, $\le -1,50$)**: Lampung Timur (`-1,71`), Mesuji (`-1,70`), Way Kanan (`-1,62`), Lampung Selatan (`-1,57`), Tulang Bawang (`-1,56`), Kota Metro (`-1,56`), Tulang Bawang Barat (`-1,55`), dan Lampung Utara (`-1,51`), melawan **7 kabupaten Kering Sedang (Skor 4)**: Lampung Tengah (`-1,48`) hingga Pringsewu (`-1,27`).
- **Oktober (`prelim`) – November 2026 (`parsial Dekad-1`):** Kekeringan mulai mereda bertahap namun masih berada di kategori Kering Sedang (`-0,99` s.d. `-1,33`).

### 4.2 Perbandingan Jaringan Sungai OSM vs Turunan DEM

| Kabupaten/Kota | Luas (km²) | Panjang OSM (km) | Kerapatan OSM (km/km²) | Panjang DEM (km) | Kerapatan DEM (km/km²) | Rasio OSM/DEM |
|---|---:|---:|---:|---:|---:|---:|
| Mesuji | 2.174,73 | 135,44 | 0,0623 | 347,93 | 0,1600 | **0,39** |
| Tulang Bawang Barat | 1.305,40 | 138,01 | 0,1057 | 206,83 | 0,1584 | **0,67** |
| Lampung Selatan | 2.164,89 | 177,18 | 0,0818 | 244,37 | 0,1129 | **0,73** |
| Tulang Bawang | 3.090,62 | 360,60 | 0,1167 | 457,01 | 0,1479 | **0,79** |
| Lampung Timur | 3.911,83 | 471,09 | 0,1204 | 577,89 | 0,1477 | **0,82** |
| Pringsewu | 603,14 | 116,60 | 0,1933 | 142,86 | 0,2368 | 0,82 |
| Lampung Utara | 2.550,67 | 402,66 | 0,1579 | 491,19 | 0,1926 | 0,82 |
| Way Kanan | 3.648,30 | 533,25 | 0,1462 | 633,91 | 0,1738 | 0,84 |
| Lampung Tengah | 4.612,50 | 688,60 | 0,1493 | 801,48 | 0,1738 | 0,86 |
| Pesawaran | 1.357,86 | 145,33 | 0,1070 | 145,64 | 0,1072 | 1,00 |
| Pesisir Barat | 2.683,39 | 388,06 | 0,1446 | 366,81 | 0,1367 | 1,06 |
| Lampung Barat | 2.419,65 | 320,63 | 0,1325 | 268,37 | 0,1109 | 1,19 |
| Tanggamus | 2.773,30 | 442,92 | 0,1597 | 319,23 | 0,1151 | 1,39 |
| Kota Bandar Lampung | 175,65 | 20,29 | 0,1155 | 11,03 | 0,0628 | **1,84** |
| Kota Metro | 77,74 | 21,62 | 0,2781 | 6,92 | 0,0890 | **3,12** |
| **Total Provinsi** | **33.549,27** | **4.362,29** | **0,1300** | **5.021,44** | **0,1497** | **0,87** |

Tabel di atas membuktikan bahwa di wilayah pedalaman dataran utara–timur (terutama **Mesuji** dengan rasio `0,39` dan **Tulang Bawang Barat** `0,67`), data sungai OSM memang belum lengkap dibandingkan jaringan drainase alami turunan DEM. Sebaliknya, pada kota datar seperti **Kota Metro** (`3,12`) dan **Bandar Lampung** (`1,84`), OSM menangkap saluran/kanal irigasi buatan. Penggabungan keduanya (`9.624` segmen) menghasilkan distribusi jarak sungai yang jauh lebih utuh (`median = 1.500 m`, `26,28%` sel berada pada jarak 0–500 m).

### 4.3 Hasil Weighted Overlay dan Peringkat 15 Kabupaten/Kota
Pada grid 500 m (`134.211` sel valid = `33.552,75 km²`), skor *Weighted Overlay* Provinsi Lampung berada pada rentang **`2,40` s.d. `5,00`** (rerata `3,960`):
- **Sangat tinggi (`4,00–5,00`):** **`16.970,50 km²` (`50,58%`)**
- **Tinggi (`3,00–3,99`):** **`15.252,75 km²` (`45,46%`)**
- **Sedang (`2,00–2,99`):** **`1.329,50 km²` (`3,96%`)**
- **Rendah (`1,00–1,99`):** **`0,00 km²` (`0,00%`)** — *Catatan matematis:* tidak adanya kelas Rendah pada baseline September 2026 bersifat wajar karena seluruh kabupaten mengalami kekeringan (skor SPI minimum = 4, menyumbang minimal `1,60` poin), sehingga batas bawah matematis skor gabungan adalah `2,20` (aktual minimum `2,40` di lereng curam Bukit Barisan).

| Peringkat | Kabupaten/Kota | Rerata Skor WO | Luas Sangat Tinggi (km²) | % Sangat Tinggi | Luas Tinggi (km²) | Luas Sedang (km²) | SPI-3 Sep 2026 | CH Historis (mm/thn) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | **Kota Metro** | **4,3939** | 64,00 | 82,58% | 13,50 | 0,00 | -1,56 | 2.460,60 |
| 2 | **Lampung Selatan** | **4,3189** | 1.584,50 | 73,20% | 580,25 | 0,00 | -1,57 | 2.346,47 |
| 3 | **Lampung Timur** | **4,2899** | **2.994,75** | 76,56% | 916,75 | 0,00 | -1,71 | 2.555,89 |
| 4 | **Lampung Utara** | **4,2517** | 1.766,25 | 69,26% | 783,75 | 0,00 | -1,51 | 2.666,10 |
| 5 | **Tulang Bawang** | **4,1420** | 1.962,50 | 63,42% | 1.131,75 | 0,00 | -1,56 | 2.762,08 |
| 6 | **Way Kanan** | **4,1237** | 2.305,75 | 63,12% | 1.330,50 | 16,50 | -1,62 | 2.731,78 |
| 7 | **Mesuji** | **4,1083** | 1.328,25 | 61,10% | 845,50 | 0,00 | -1,70 | 2.759,32 |
| 8 | **Pringsewu** | **4,1051** | 412,50 | 68,21% | 192,00 | 0,25 | -1,27 | 2.419,75 |
| 9 | **Tulang Bawang Barat** | **3,9884** | 756,25 | 57,89% | 550,00 | 0,00 | -1,55 | 2.841,72 |
| 10 | **Kota Bandar Lampung** | **3,8871** | 87,00 | 49,79% | 87,75 | 0,00 | -1,43 | 2.267,34 |
| 11 | **Lampung Tengah** | **3,8364** | 1.861,00 | 40,37% | 2.709,50 | 39,00 | -1,48 | 2.642,62 |
| 12 | **Pesawaran** | **3,7039** | 431,75 | 31,86% | 789,00 | 134,25 | -1,41 | 2.428,09 |
| 13 | **Tanggamus** | **3,6377** | 753,75 | 27,15% | 1.829,75 | 192,75 | -1,34 | 2.663,28 |
| 14 | **Pesisir Barat** | **3,5153** | 391,50 | 14,59% | 1.952,00 | 339,75 | -1,40 | 2.869,10 |
| 15 | **Lampung Barat** | **3,3639** | 270,75 | 11,19% | 1.540,75 | 607,00 | -1,46 | 2.791,51 |

Secara spasial, wilayah dataran rendah bagian timur, selatan, dan utara (Kota Metro, Lampung Selatan, Lampung Timur, Lampung Utara, Tulang Bawang, Way Kanan, Mesuji) menempati peringkat tertinggi karena kombinasi kekeringan akhir kemarau (`SPI-3 ≤ -1,51`), topografi datar (`0–8°`), dan kerapatan alur sungai yang tinggi. Sebaliknya, koridor pegunungan Bukit Barisan (Lampung Barat, Pesisir Barat, Tanggamus) berada di peringkat bawah karena kelerengan curam (`>15°`) dan curah hujan tahunan historis lebih tinggi (`2.663–2.869 mm/thn`).

### 4.4 Sebaran 21 Titik Potensial Embung
Alokasi 6 titik tambahan berdasarkan **luas kelas Sangat tinggi terbesar** jatuh kepada: (1) **Lampung Timur** `2.994,75 km²`, (2) **Way Kanan** `2.305,75 km²`, (3) **Tulang Bawang** `1.962,50 km²`, (4) **Lampung Tengah** `1.861,00 km²`, (5) **Lampung Utara** `1.766,25 km²`, dan (6) **Lampung Selatan** `1.584,50 km²` (masing-masing 2 titik; 9 kabupaten/kota lainnya 1 titik = tepat **21 titik**).

Seluruh 21 titik memenuhi jarak minimal $\ge 5\text{ km}$ (jarak minimum aktual **`6,73 km`**), berada di kelas **Sangat tinggi** (`nilai_skor` hasil *sampling* raster **`4,20–5,00`**), berjarak `0 m` pada grid alur sungai, berelevasi daratan air tawar `15,3–841,8 m mdpl`, dan berlereng landai `1,68°–2,11°`:

| ID | Nama Lokasi | Kabupaten/Kota | Skor WO (Raster) | Prioritas | Elevasi (m) | Slope (°) | Titik Terdekat (km) | Lat (WGS84) | Lon (WGS84) |
|---:|---|---|---:|---|---:|---:|---:|---:|---:|
| 1 | Embung Potensial 01 - Lampung Selatan (Barat Laut #1) | Lampung Selatan | 5,00 | Sangat tinggi | 75,8 | 2,00 | 13,21 | -5,357993 | 105,385855 |
| 2 | Embung Potensial 02 - Lampung Selatan (Barat Laut #2) | Lampung Selatan | 5,00 | Sangat tinggi | 86,3 | 2,00 | 6,73 | -5,294777 | 105,124094 |
| 3 | Embung Potensial 03 - Lampung Timur (Timur Laut #1) | Lampung Timur | 4,90 | Sangat tinggi | 22,0 | 2,00 | 16,81 | -5,104467 | 105,665379 |
| 4 | Embung Potensial 04 - Lampung Timur (Timur Laut #2) | Lampung Timur | 4,90 | Sangat tinggi | 15,3 | 2,00 | 16,81 | -5,027429 | 105,796097 |
| 5 | Embung Potensial 05 - Kota Metro (Selatan) | Kota Metro | 4,90 | Sangat tinggi | 34,4 | 2,04 | 22,50 | -5,172596 | 105,286487 |
| 6 | Embung Potensial 06 - Lampung Utara (Utara #1) | Lampung Utara | 4,80 | Sangat tinggi | 36,7 | 2,00 | 25,46 | -4,611736 | 104,785877 |
| 7 | Embung Potensial 07 - Lampung Utara (Selatan #2) | Lampung Utara | 4,80 | Sangat tinggi | 81,8 | 2,00 | 8,28 | -4,996239 | 104,866943 |
| 8 | Embung Potensial 08 - Tulang Bawang (Barat #1) | Tulang Bawang | 4,70 | Sangat tinggi | 16,7 | 1,99 | 17,00 | -4,317707 | 105,250086 |
| 9 | Embung Potensial 09 - Way Kanan (Timur Laut #1) | Way Kanan | 4,70 | Sangat tinggi | 24,5 | 2,00 | 25,46 | -4,394634 | 104,862551 |
| 10 | Embung Potensial 10 - Way Kanan (Barat Daya #2) | Way Kanan | 4,70 | Sangat tinggi | 112,4 | 2,00 | 38,00 | -4,616073 | 104,443283 |
| 11 | Embung Potensial 11 - Mesuji (Barat Daya) | Mesuji | 4,70 | Sangat tinggi | 30,7 | 2,02 | 17,00 | -4,163913 | 105,250037 |
| 12 | Embung Potensial 12 - Tulang Bawang (Barat Daya #2) | Tulang Bawang | 4,70 | Sangat tinggi | 17,1 | 2,11 | 26,16 | -4,484995 | 105,416902 |
| 13 | Embung Potensial 13 - Kota Bandar Lampung (Timur) | Kota Bandar Lampung | 4,60 | Sangat tinggi | 77,8 | 1,68 | 13,21 | -5,416852 | 105,282086 |
| 14 | Embung Potensial 14 - Pringsewu (Barat Laut) | Pringsewu | 4,60 | Sangat tinggi | 137,0 | 2,00 | 22,68 | -5,285731 | 104,880421 |
| 15 | Embung Potensial 15 - Tulang Bawang Barat (Tenggara) | Tulang Bawang Barat | 4,60 | Sangat tinggi | 23,4 | 2,00 | 28,43 | -4,589128 | 105,182563 |
| 16 | Embung Potensial 16 - Pesawaran (Utara) | Pesawaran | 4,50 | Sangat tinggi | 97,7 | 1,99 | 6,73 | -5,335494 | 105,078974 |
| 17 | Embung Potensial 17 - Lampung Tengah (Barat #1) | Lampung Tengah | 4,40 | Sangat tinggi | 30,5 | 2,00 | 33,00 | -4,887669 | 105,178131 |
| 18 | Embung Potensial 18 - Lampung Tengah (Barat Daya #2) | Lampung Tengah | 4,40 | Sangat tinggi | 104,6 | 2,00 | 8,28 | -5,064081 | 104,835354 |
| 19 | Embung Potensial 19 - Tanggamus (Barat) | Tanggamus | 4,40 | Sangat tinggi | 25,4 | 2,01 | 37,71 | -5,466481 | 104,519290 |
| 20 | Embung Potensial 20 - Lampung Barat (Timur) | Lampung Barat | 4,20 | Sangat tinggi | 841,8 | 2,00 | 39,54 | -5,113631 | 104,460918 |
| 21 | Embung Potensial 21 - Pesisir Barat (Barat Daya) | Pesisir Barat | 4,20 | Sangat tinggi | 27,2 | 2,02 | 37,71 | -5,429932 | 104,180829 |

### 4.5 Analisis Sensitivitas Model
Empat skenario uji sensitivitas dijalankan pada grid 500 m (`05_Hasil_Analisis/analisis_sensitivitas_bobot_dan_ch.csv`):

| Skenario | Bobot (SPI/Sng/Slp/CH) | Luas Sangat Tinggi (km²) | Kesamaan Kelas Piksel | Korelasi Spearman ($\rho$) | Geser Rank Maks | Top 3 Kabupaten |
|---|---|---:|---:|---:|---:|---|
| **Baseline (Sep 2026, CH rendah=tinggi)** | 40/30/20/10 | 16.970,50 | 100,00% | `1,0000` | 0 | Kota Metro, Lampung Selatan, Lampung Timur |
| **Sens 1: Bobot SPI 30%** | 30/35/25/10 | 16.047,75 | 90,87% | **`0,9786`** | 3 | Kota Metro, Lampung Selatan, Lampung Timur |
| **Sens 2: Bobot SPI 50%** | 50/25/15/10 | 17.930,50 | 95,59% | **`1,0000`** | 0 | Kota Metro, Lampung Selatan, Lampung Timur |
| **Sens 3: Arah Curah Hujan Dibalik** | 40/30/20/10 | 18.993,75 | 81,87% | **`0,5429`** | **8** | Tulang Bawang Barat, Tulang Bawang, Way Kanan |
| **Sens 4: SPI Puncak Kering Agu 2026** | 40/30/20/10 | 20.995,75 | 84,18% | **`0,7464`** | 7 | Pringsewu, Kota Metro, Lampung Selatan |

**Temuan Utama Sensitivitas:**
1. **Stabilitas tinggi terhadap perubahan bobot SPI ($\pm 10\%$):** Mengubah bobot SPI dari 40% menjadi 30% atau 50% menghasilkan korelasi peringkat sangat kuat ($\rho = 0{,}9786$ dan $\rho = 1{,}0000$), kesamaan piksel $> 90\%$, dan **Top 3 kabupaten tidak berubah**.
2. **Sensitivitas tinggi terhadap arah skoring Curah Hujan:** Meskipun bobot Curah Hujan hanya 10%, membalik arah penilaian (CH tinggi = skor tinggi untuk memaksimalkan potensi pasokan air tampungan) menurunkan $\rho$ menjadi `0,5429` dengan pergeseran hingga 8 peringkat (Tulang Bawang Barat naik dari peringkat 9 ke 1; Lampung Selatan turun dari 2 ke 8). Hal ini terjadi karena variasi skor CH mencakup skala penuh `1–5`, sedangkan skor SPI Sep 2026 terkonsentrasi di `4–5`. Dengan demikian, **arah skoring curah hujan merupakan keputusan kebijakan utama** bagi Pemprov Lampung/BPBD: memprioritaskan daerah defisit kronis (*baseline*) vs memaksimalkan volume tangkapan hujan musiman (*sensitivitas balik*).

### 4.6 Peta Final 300 DPI dan Verifikasi WebGIS Statis
- **Peta Final & Tematik (`06_Peta_Final/`):** 1 Peta Final Utama (`Peta_Prioritas_Embung_Lampung_300DPI.pdf`) + 6 Peta Tematik terpisah (Curah Hujan, SPI-3, Jaringan Sungai, Slope, Kesesuaian Weighted Overlay, dan 21 Titik Embung), seluruhnya beresolusi 300 DPI, disertai file proyek QGIS 3.44 (`05_Hasil_Analisis/Pemetaan_Prioritas_Embung_Lampung.qgz`).
- **WebGIS Statis (`07_WebGIS/`):** Total aset GeoJSON/JSON hanya **`1,09 MB`** (ringan untuk GitHub Pages). Pengujian pembanding otomatis (`uji_spi_python_vs_js.py`) pada **15 kasus uji** (kering ekstrem, normal, basah, batas `x = 0` dengan `q = 0` maupun `q = 0,15`) membuktikan selisih absolut maksimum antara JavaScript (`spi-math.js`) dan Python SciPy hanyalah **`5,01 × 10⁻⁹`** (**15/15 LULUS**).

---

## BAB 5. KETERBATASAN ANALISIS

1. **Kelengkapan data HDX 2026:** Data Oktober 2026 berstatus `prelim` dan November 2026 baru tersedia Dekad-1 (`2026-11-01`, `prelim`), sehingga November 2026 dihitung secara *rolling apple-to-apple* dan perlu diperbarui saat HDX merilis versi `final`.
2. **Agregasi SPI tingkat kabupaten & resolusi grid 500 m:** Nilai SPI dihitung pada unit poligon kabupaten (15 unit), sehingga variasi hujan mikro di dalam satu kabupaten tidak terwakili; ukuran sel 500 m juga menyederhanakan mikrotografi lembah sungai.
3. **Kelengkapan jaringan sungai OSM:** OSM kurang padat di bagian utara–timur Lampung sehingga digabung dengan sungai turunan DEM (ambang tangkapan $\ge 25\text{ km}^2$); ambang tangkapan yang lebih kecil dapat memunculkan anak sungai ordo rendah tambahan.
4. **Belum tersedianya layer kawasan lindung & permukiman resmi:** Karena kendala akses unduh saat pra-pengolahan, 21 titik belum disaring otomatis terhadap batas resmi kawasan konservasi (mis. TN Way Kambas, TN Bukit Barisan Selatan, hutan lindung KLHK) dan kawasan permukiman padat, sehingga **wajib diverifikasi silang sebelum perencanaan lapangan**.
5. **Bukan bukti kelayakan pembangunan:** Analisis SIG tidak mencakup data kedalaman muka air tanah, permeabilitas/jenis tanah, stabilitas lereng geoteknik, status kepemilikan lahan, maupun analisis biaya-manfaat. **Survei teknis lapangan bersifat mutlak.**

---

## BAB 6. KESIMPULAN DAN SARAN

### 6.1 Kesimpulan
1. Seri historis CHIRPS HDX 1981–2025 (45 tahun penuh) memungkinkan kalibrasi Gamma SPI yang sangat valid (`mean SPI-3 = 0,00093`, `SD = 1,00019`), dan mengungkap kekeringan meluas di Provinsi Lampung pada puncak kemarau Agustus–September 2026.
2. Penggabungan jaringan sungai OSM (`4.362 km`) dan sungai turunan Copernicus DEM (`5.021 km`) efektif menutup kesenjangan data sungai di kabupaten utara–timur (khususnya Mesuji).
3. Sebanyak `16.970,50 km²` (`50,58%`) wilayah Provinsi Lampung termasuk kelas prioritas **Sangat tinggi**, dengan peringkat rerata skor tertinggi di **Kota Metro (`4,39`)**, **Lampung Selatan (`4,32`)**, dan **Lampung Timur (`4,29`)**, sedangkan luas kelas Sangat tinggi terbesar berada di **Lampung Timur (`2.994,75 km²`)** dan **Way Kanan (`2.305,75 km²`)**.
4. Model sangat stabil terhadap variasi bobot SPI 30%–50% ($\rho = 0{,}98–1{,}00$), namun sensitif terhadap pembalikan arah skoring curah hujan ($\rho = 0{,}54$).
5. Sebanyak **21 titik potensial embung** berhasil ditetapkan secara sistematis (seluruhnya skor `4,20–5,00`, jarak min `6,73 km`), dan WebGIS statis Leaflet.js telah terverifikasi menghasilkan nilai SPI identik dengan Python (`selisih maks 5,01 × 10⁻⁹`).

### 6.2 Saran
1. **Untuk Pemprov Lampung & BPBD:** Jadikan 21 titik dan 6 kabupaten prioritas terluas sebagai *shortlist* awal untuk **survei teknis lapangan** (geoteknik, topografi detail, status lahan, dan pemeriksaan kawasan lindung KLHK/ATR-BPN).
2. **Untuk Pengembangan Sistem:** Integrasikan pembaruan rutin CSV HDX pasca rilis `final` November–Desember 2026 serta tambahkan layer tata guna lahan (RTRW, kawasan hutan KLHK, dan permukiman RBI BIG) pada iterasi penapisan tahap berikutnya.

---

## DAFTAR PUSTAKA

- Barnes, R., Lehman, C., & Mulla, D. (2014). Priority-flood: An optimal depression-filling and watershed-labeling algorithm for digital elevation models. *Computers & Geosciences*, 62, 117–127.
- European Space Agency (ESA). (2024). *Copernicus Global Digital Elevation Model (GLO-30)*. Distributed via OpenTopography / AWS Public Open Data.
- Funk, C., Peterson, P., Landsfeld, M., Pedreros, D., Verdin, J., Shukla, S., ... & Michaelsen, J. (2015). The climate hazards infrared precipitation with stations—a new environmental record for monitoring extremes. *Scientific Data*, 2, 150066.
- Humanitarian Data Exchange (HDX) & World Food Programme (WFP). (2026). *Indonesia: Rainfall Indicators at Subnational Level (`idn-rainfall-subnat-full.csv`)*. https://data.humdata.org/dataset/idn-rainfall-subnational
- Humanitarian Data Exchange (HDX) & UN OCHA. (2024). *Indonesia – Subnational Administrative Boundaries (COD-AB)*. https://data.humdata.org/dataset/cod-ab-idn
- McKee, T. B., Doesken, N. J., & Kleist, J. (1993). The relationship of drought frequency and duration to time scales. *Proceedings of the 8th Conference on Applied Climatology*, 17(22), 179–183.
- OpenStreetMap Contributors. (2026). *OpenStreetMap Waterways Data — Provinsi Lampung*. https://www.openstreetmap.org
- World Meteorological Organization (WMO). (2012). *Standardized Precipitation Index User Guide* (M. Svoboda, M. Hayes, & D. Wood, Eds., WMO-No. 1090). Geneva: WMO.

---

## LAMPIRAN: ALUR PRESENTASI & DEMO 5 MENIT (KELOMPOK IK-05)

| Menit | Pembicara | Fokus Materi & Aksi Demo | Poin Kunci yang Disampaikan |
|---|---|---|---|
| **0:00 – 0:45** | Anggota 1 | Masalah, Data & Audit Fase 1 | Urgensi embung di Lampung untuk DSS Pemprov/BPBD; audit data nyata HDX 1981–2026 (45 thn `final`, temuan `Nov 2026 parsial` & pengeluaran `ID1888 Danau` pada COD-AB). |
| **0:45 – 1:45** | Anggota 1 | Perhitungan SPI (Python) & Validasi | Tunjukkan `validasi_spi_visual.png`: Gamma MLE + probabilitas nol, kalibrasi 45 tahun (`mean=0,0009`, `SD=1,0002`), puncak kemarau Agustus–September 2026. |
| **1:45 – 2:45** | Anggota 2 | Pengolahan QGIS, Sungai, Overlay & 21 Titik | Tunjukkan `Peta_Prioritas_Embung_Lampung_300DPI.pdf`: perbandingan sungai OSM vs DEM (celah di Mesuji), grid seragam 500 m, bobot 40/30/20/10, alokasi 15+6 = 21 titik (`Sample Raster Values`, min jarak `6,73 km`), dan hasil uji sensitivitas (stabil di bobot SPI $\rho \ge 0,98$, sensitif di arah CH $\rho = 0,54$). |
| **2:45 – 4:20** | Anggota 3 | **Live Demo WebGIS Statis (Leaflet.js)** | 1. Buka WebGIS (`index.html`), tunjukkan basemap OSM/Satelit, klik salah satu dari **21 titik embung** (tunjukkan popup skor raster & catatan survei lapangan).<br>2. Geser **Time Slider Jan–Nov 2026** (perlihatkan perubahan warna biru musim basah Maret → merah kering Agustus–September).<br>3. Klik **"+ Demo CSV Terbaru"** → klik **"Muat Contoh CSV (Desember 2026)"** → tunjukkan validasi (coba uji 1 nilai negatif lalu perbaiki) → klik **"Hitung Ulang SPI & Perbarui Peta"** → peta choropleth & tabel peringkat langsung berubah real-time tanpa backend, dengan akurasi identik Python (`selisih 5 × 10⁻⁹`) → klik **Unduh CSV**. |
| **4:20 – 5:00** | Semua | Keterbatasan & Penutup | Tegaskan keterbatasan (unit SPI kabupaten, Nov 2026 parsial, tanpa layer kawasan lindung/permukiman resmi) dan bahwa **hasil GIS bukan bukti kelayakan pembangunan — wajib survei teknis lapangan**. |
