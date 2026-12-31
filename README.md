# HEROES Delivery

Dibuat oleh [Lalu Arif Trasna Ashari](https://github.com/LALUARIFTA) · [Portofolio](https://porto.laluarif.site/)

Template frontend untuk dashboard operasional kurir. Bisa dibuka tanpa akun atau backend, dengan data contoh yang dapat diedit langsung dari browser.

**[Buka demo](https://laluarifta.github.io/heroes_delivery/)**

[![Preview dashboard HEROES Delivery di desktop](docs/images/dashboard-preview.png)](https://laluarifta.github.io/heroes_delivery/)

## Yang bisa dicoba

- Ringkasan performa dan grafik pengiriman per zona.
- Pencarian, filter, dan pengelolaan pesanan dalam tabel atau papan Kanban.
- Simulasi dispatch, pesan, statistik, profil, dan tiket bantuan.
- Mode gelap dan cadangan data JSON. Perubahan disimpan di browser masing-masing, bukan di server. Dispatch, pesan, dan pencairan saldo hanyalah simulasi.

## Menjalankan secara lokal

Prasyarat: Node.js 22+ dan Python 3 untuk server preview.

```bash
npm ci
npm run build
python -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Buka <http://127.0.0.1:4173/>. Jalankan kembali `npm run build` setelah mengubah frontend. Direktori `dist/` dapat diunggah ke hosting statis lain. Google Fonts dan foto contoh Unsplash dimuat dari layanan masing-masing.

## Struktur proyek

```text
.github/workflows/pages.yml    Deploy otomatis ke GitHub Pages
frontend/
├── index.html                 Kerangka dashboard
└── assets/
    ├── css/dashboard.css      Gaya dashboard dan input Tailwind CSS
    ├── images/                Ikon situs
    └── js/
        ├── dashboard.js       Antarmuka, interaksi, dan penyimpanan lokal
        └── demo-data.js       Data awal dan FAQ demo
docs/images/                   Gambar preview untuk README
scripts/build.mjs              Build statis ke dist/
tailwind.config.cjs            Warna, tipografi, dan tema dashboard
```

## Menggunakan template

Klik **Use this template** di GitHub, lalu ubah identitas di `frontend/index.html`, tema di `tailwind.config.cjs`, dan data awal di `frontend/assets/js/demo-data.js`. Untuk menerbitkan salinan, pilih **Settings → Pages → Source → GitHub Actions** di repositori baru, lalu jalankan workflow **Deploy to GitHub Pages** dari tab **Actions**. Push selanjutnya ke `main` akan menerbitkan versi baru. Perbarui tautan demo di README agar mengarah ke situs Anda.
