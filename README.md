# Dashboard BI E-Commerce — PT Falih Desta Niaga Digital

Proyek Tugas Besar mata kuliah **Business Intelligence (Kelas B)** dengan tema *"Dari Data ke Keputusan: Merancang Solusi BI dan Dashboard Interaktif dengan D3.js"*.

- **Organisasi (Asumsi Skenario):** PT Falih Desta Niaga Digital (Fiktif) — *E-Commerce* skala nasional
- **Live Dashboard (GitHub Pages):** https://vexusian.github.io/fdn-ecommerce-dashboard/
- **Dokumen Tugas 1:** [Google Docs Tugas 1](https://docs.google.com/document/d/1sH0G4aF-ZKTyMXUzoV6MQLsdJZ_HVQCOXCET0u2xxaw/edit)

---

## Tim Penyusun & Peran

| Anggota | Nama Lengkap | NIM | Peran Utama | Peran Review Silang |
| :---: | :--- | :---: | :--- | :--- |
| 1 | Vanessa Marie Tandiarru | 10251118 | Business Analyst & Ketua Project | Meninjau KPI di dashboard |
| 2 | Desta Rifqi Aunur Rahman | 10241020 | Data Engineer & Data Modeler | Meninjau akurasi angka & model data |
| 3 | Falih Dzakwan | 10241028 | Dashboard Developer | Meninjau kelayakan teknis & performa |
| 4 | Ade Putri Amanda | 10241002 | UX Designer & Penguji Kegunaan | Meninjau keterbacaan visual & insight |

---

## Sumber Dataset & Lisensi

- **Dataset:** *E-Commerce Sales and Customer Analytics* (periode Jan 2021 – Des 2025)
- **Link Kaggle:** https://www.kaggle.com/datasets/datascikhan/e-commerce-sales-and-customer-analytics
- **Pemilik & Lisensi:** Shair Khan (`@datascikhan`) — **CC0: Public Domain**

> **Catatan Ukuran Data:** File CSV mentah berukuran besar (`data/raw/`) diabaikan oleh `.gitignore`. Dashboard hanya membaca dataset bersih hasil agregasi di `data/processed/` (ukuran <= 10 MB, ideal 1–5 MB) agar tetap ringan di peramban.

---

## KPI Utama yang Dipantau

1. **Rata-rata Keuntungan Bersih per Pesanan (*Completed*):** `SUM(profit) / COUNT(order_id)` untuk `order_status = 'Completed'` (baseline `$526`, target `≥ $575`)
2. **Margin Keuntungan Bersih per Unit (*Completed*):** `SUM(profit) / SUM(quantity)` untuk `order_status = 'Completed'` (baseline `$92/unit`, target `≥ $105/unit`)
3. **Tingkat Pengembalian Barang (*Return Rate*)**
4. **Tingkat Pembatalan Pesanan (*Cancellation Rate*)**
5. **Tingkat Kegagalan Pembayaran (*Payment Failure Rate*)**
