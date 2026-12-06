# Dashboard BI E-Commerce — PT Falih Desta Niaga Digital

Proyek Tugas Besar mata kuliah **Business Intelligence (Kelas B)** dengan tema *"Dari Data ke Keputusan: Merancang Solusi BI dan Dashboard Interaktif dengan D3.js"*.

- **Organisasi (Asumsi Skenario):** PT Falih Desta Niaga Digital (Fiktif) — *E-Commerce* skala nasional
- **Live Dashboard (GitHub Pages):** *(isi tautan setelah GitHub Pages diaktifkan)*
- **Dokumen Tugas 1:** [Google Docs Tugas 1](https://docs.google.com/document/d/1sH0G4aF-ZKTyMXUzoV6MQLsdJZ_HVQCOXCET0u2xxaw/edit)

---

## Tim Penyusun & Peran

| Anggota | Nama Lengkap | NIM | Peran Utama | Peran Review Silang |
| :---: | :--- | :---: | :--- | :--- |
| 1 | Vanessa Marie Tandiarru | 10251118 | Business Analyst & Ketua Proyek | Meninjau KPI di dashboard |
| 2 | Desta Rifqi Aunur Rahman | 10241020 | Data Engineer & Data Modeler | Meninjau akurasi angka & model data |
| 3 | Falih Dzakwan | 10241028 | Dashboard Developer | Meninjau kelayakan teknis & performa |
| 4 | Ade Putri Amanda | 10241002 | UX Designer & Penguji Kegunaan | Meninjau keterbacaan visual & insight |

---

## Sumber Dataset & Lisensi

- **Dataset:** *E-Commerce Sales and Customer Analytics* (periode Jan 2021 – Des 2025)
- **Tautan Kaggle:** https://www.kaggle.com/datasets/datascikhan/e-commerce-sales-and-customer-analytics
- **Pemilik & Lisensi:** Shair Khan (`@datascikhan`) — **CC0: Public Domain**

> **Catatan Ukuran Data:** File CSV mentah berukuran besar (`data/raw/`) diabaikan oleh `.gitignore`. Dashboard hanya membaca dataset bersih hasil agregasi di `data/processed/` (ukuran <= 10 MB, ideal 1–5 MB) agar tetap ringan di peramban.

---

## KPI Utama yang Dipantau

1. **Rata-rata Keuntungan Bersih per Pesanan** (`SUM(profit) / COUNT(order_id)`)
2. **Margin Keuntungan Bersih per Unit** (`SUM(profit) / SUM(quantity)`)
3. **Tingkat Pengembalian Barang (*Return Rate*)**
4. **Tingkat Pembatalan Pesanan (*Cancellation Rate*)**
5. **Tingkat Kegagalan Pembayaran (*Payment Failure Rate*)**

---

## Struktur Folder

```text
├── index.html              # Halaman utama dashboard D3.js v7
├── css/style.css           # Tata letak & styling visual
├── js/main.js              # Logika state tunggal, filter, dan visualisasi D3.js
├── data/
│   ├── raw/                # Data mentah dari Kaggle (tidak di-push ke GitHub)
│   └── processed/          # Data siap-visualisasi (CSV/JSON hasil ETL)
├── etl/                    # Skrip pembersihan, integrasi, dan agregasi data
└── docs/                   # Dokumentasi BI, model data, wireframe, & log kontribusi
```

---

## Cara Menjalankan Secara Lokal

Karena D3.js memuat file CSV/JSON menggunakan `fetch`, jalankan lewat server lokal (jangan dibuka langsung via `file://`):

1. Buka folder ini di **VS Code**.
2. Klik **Go Live** pada ekstensi **Live Server** (atau jalankan `python -m http.server 8000` di terminal).
3. Buka alamat lokal yang muncul di browser.

---

## Cara Publikasi ke GitHub Pages

1. Buka repositori ini di GitHub → masuk ke **Settings → Pages**.
2. Pada **Build and deployment**, pilih **Source: Deploy from a branch**.
3. Pilih branch `main` dan folder `/ (root)`, lalu klik **Save**.
4. Tunggu beberapa saat hingga tautan publik muncul, lalu tempelkan ke bagian atas `README.md` ini.

---

## Pernyataan Penggunaan AI

*(Isi bagian ini apabila menggunakan bantuan AI selama pengerjaan: sebutkan alat AI, bagian yang dibantu, dan tujuannya.)*
