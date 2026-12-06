# Pipeline ETL & Data Modeling

Folder ini berisi skrip pemrosesan data terpisah dari dashboard D3.js (dikelola oleh Data Engineer & Data Modeler).

## Tugas Utama di Folder Ini
1. Membaca dataset mentah dari `../data/raw/` (tidak di-push ke GitHub).
2. Melakukan *data profiling*, pembersihan (*missing values*, format tanggal, duplikasi), serta penggabungan tabel (`ecommerce_sales_customer_analytics_150k.csv`, `order_items.csv`, `product_catalog.csv`, `customer_master.csv`).
3. Menjaga *grain* agar metrik level pesanan (retur, pembatalan, gagal bayar) tidak mengalami *double counting* saat digabung dengan `order_items.csv`.
4. Mengekspor hasil agregasi ke `../data/processed/` dalam format CSV/JSON dengan total ukuran **<= 10 MB** (ideal 1–5 MB).
5. Memverifikasi akurasi 5 KPI sebelum digunakan di dashboard D3.js.
