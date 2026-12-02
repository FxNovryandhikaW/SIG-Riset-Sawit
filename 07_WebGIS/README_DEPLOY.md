# Panduan Deploy WebGIS Statis ke GitHub Pages (Kelompok IK-05)

Folder `07_WebGIS/` berisi aplikasi **WebGIS statis murni** (`HTML + CSS + JavaScript`, tanpa server/backend) dengan total ukuran seluruh data GeoJSON & JSON hanya **1,09 MB**, sehingga langsung siap di-host gratis di **GitHub Pages**.

## Struktur Folder `07_WebGIS/`

```text
07_WebGIS/
├── index.html
├── css/
│   └── style.css
├── js/
│   ├── spi-math.js                      # Mesin SPI Gamma + Inverse Normal (identik Python SciPy)
│   └── app.js                           # Aplikasi Leaflet.js, Time Slider & Demo CSV Dinamis
└── data/
    ├── kabupaten_lampung.geojson        # 15 kab/kota (EPSG:4326, 79 KB)
    ├── prioritas_embung.geojson         # Poligon prioritas 4 kelas (EPSG:4326, 601 KB)
    ├── sungai_lampung.geojson           # Jaringan sungai OSM (EPSG:4326, 297 KB)
    ├── titik_embung_21.geojson          # 21 titik potensial embung (EPSG:4326, 14 KB)
    ├── gamma_params_lampung.json        # Parameter Gamma 1981–2025 (93 KB)
    ├── spi_2026_jan_nov.json            # Seri waktu SPI Jan–Nov 2026 (37 KB)
    └── contoh_curah_hujan_des2026.csv   # File contoh CSV demo dinamis
```

## Uji Lokal Sebelum Deploy
Karena browser memblokir `fetch()` pada protokol `file://`, jalankan server statis lokal dari dalam folder `07_WebGIS/`:

```powershell
cd D:\Tugas\SIG\finalProject\PROYEK_EMBUNG\07_WebGIS
& "C:\Program Files\QGIS 3.44.15\bin\python-qgis-ltr.bat" -m http.server 8080
```
Lalu buka `http://localhost:8080` di browser.

## Langkah Deploy ke GitHub Pages (5 Menit)
1. Buat repositori publik baru di GitHub (misalnya `webgis-embung-lampung-ik05`).
2. Unggah **seluruh isi folder `07_WebGIS/`** ke root repositori (`index.html` berada di root branch `main`) atau ke folder `docs/`:
   ```bash
   cd D:\Tugas\SIG\finalProject\PROYEK_EMBUNG\07_WebGIS
   git init
   git add .
   git commit -m "Deploy WebGIS Prioritas Embung Lampung (Kelompok IK-05)"
   git branch -M main
   git remote add origin https://github.com/<username>/webgis-embung-lampung-ik05.git
   git push -u origin main
   ```
3. Buka repositori di GitHub → **Settings** → **Pages**.
4. Pada **Build and deployment → Source**, pilih **Deploy from a branch**, pilih branch `main` dan folder `/ (root)` → klik **Save**.
5. Tunggu 1–2 menit; WebGIS langsung aktif di `https://<username>.github.io/webgis-embung-lampung-ik05/`.
