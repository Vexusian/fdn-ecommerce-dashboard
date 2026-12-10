import pandas as pd
import os

STAGE_DIR = "data/staging"
PROC_DIR = "data/processed"
os.makedirs(PROC_DIR, exist_ok=True)

print("=== MEMULAI PEMODELAN STAR SCHEMA & EKSPOR (FASE 4) ===")

# 1. Load data bersih dari staging
orders = pd.read_csv(os.path.join(STAGE_DIR, "clean_orders.csv"))
items = pd.read_csv(os.path.join(STAGE_DIR, "clean_order_items.csv"))
customers = pd.read_csv(os.path.join(STAGE_DIR, "clean_customers.csv"))
products = pd.read_csv(os.path.join(STAGE_DIR, "clean_products.csv"))

# 2. Bangun Tabel Dimensi (Dimension Tables)
dim_customers = customers[[
    "customer_id", "customer_age", "gender", "customer_segment",
    "customer_city", "customer_state", "customer_country", "region",
    "customer_acquisition_cost"
]].copy()

dim_products = products[[
    "product_id", "product_name", "product_category", "product_subcategory",
    "brand", "supplier", "unit_price", "product_cost", "product_rating"
]].copy()

orders["order_date_dt"] = pd.to_datetime(orders["order_date"])
unique_dates = pd.DataFrame({"full_date": pd.date_range(
    orders["order_date_dt"].min(), orders["order_date_dt"].max(), freq="D"
)})
dim_date = pd.DataFrame({
    "date_key": unique_dates["full_date"].dt.strftime("%Y%m%d").astype(int),
    "full_date": unique_dates["full_date"].dt.strftime("%Y-%m-%d"),
    "year": unique_dates["full_date"].dt.year,
    "quarter": "Q" + unique_dates["full_date"].dt.quarter.astype(str),
    "month": unique_dates["full_date"].dt.month,
    "month_name": unique_dates["full_date"].dt.strftime("%b"),
    "year_month": unique_dates["full_date"].dt.strftime("%Y-%m"),
    "day_of_week": unique_dates["full_date"].dt.day_name(),
    "is_weekend": unique_dates["full_date"].dt.day_of_week.isin([5, 6]).astype(int)
})

# 3. Gabungkan relasi untuk membentuk Tabel Fakta Agregat Ramping (<= 10 MB)
items_enriched = items.merge(
    orders[["order_id", "order_year", "order_month", "customer_id",
            "order_status", "payment_status", "sales_channel", "return_reason"]],
    on="order_id", how="left"
).merge(
    customers[["customer_id", "customer_segment", "region"]],
    on="customer_id", how="left"
).merge(
    products[["product_id", "product_category", "product_subcategory"]],
    on="product_id", how="left"
)

# A. fact_sales_monthly (Tren penjualan & profit bulanan per wilayah, segmen, kategori & channel)
# Catatan frontend: total_orders di tabel ini bersifat per kategori produk; untuk total order keseluruhan gunakan fact_order_operations.csv agar tidak terhitung ganda.
fact_sales_monthly = items_enriched.groupby([
    "order_month", "region", "customer_segment", "product_category", "sales_channel"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    gross_sales=("gross_sales", "sum"),
    discount_amount=("discount_amount", "sum"),
    net_sales=("net_sales", "sum"),
    product_cost=("product_cost", "sum"),
    profit=("profit", "sum")
)

# B. fact_order_operations (Monitoring status order, retur, batal & gagal bayar untuk KPI 3, 4, 5)
fact_order_operations = orders.groupby([
    "order_month", "region", "sales_channel", "payment_method", "order_status", "payment_status"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    net_sales=("net_sales", "sum"),
    profit=("profit", "sum")
)

# C. fact_product_returns (Analisis subkategori produk & alasan retur)
fact_product_returns = items_enriched.groupby([
    "order_year", "product_category", "product_subcategory", "order_status", "return_reason"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    net_sales=("net_sales", "sum"),
    profit=("profit", "sum")
)

for df_agg in [fact_sales_monthly, fact_order_operations, fact_product_returns]:
    num_cols = df_agg.select_dtypes(include=["float64"]).columns
    df_agg[num_cols] = df_agg[num_cols].round(2)

# 4. Validasi 5 KPI Utama (Bilangan bulat sesuai kesepakatan tim; KPI_1 menggunakan pesanan Completed)
years_count = orders["order_year"].nunique()
kpi_summary = pd.DataFrame([
    {"kpi_id": "KPI_1", "kpi_name": "Rata-rata Profit per Order (Completed)", "value": int(round(orders.loc[orders["order_status"] == "Completed", "profit"].mean())), "unit": "USD"},
    {"kpi_id": "KPI_1_ALL", "kpi_name": "Rata-rata Profit per Order (All - Referensi)", "value": int(round(orders["profit"].mean())), "unit": "USD"},
    {"kpi_id": "KPI_2", "kpi_name": "Margin Profit per Unit", "value": int(round(orders["profit"].sum() / orders["quantity"].sum())), "unit": "USD/unit"},
    {"kpi_id": "KPI_3", "kpi_name": "Rata-rata Order Returned per Tahun", "value": int(round((orders["order_status"] == "Returned").sum() / years_count)), "unit": "orders/year"},
    {"kpi_id": "KPI_4", "kpi_name": "Rata-rata Order Cancelled per Tahun", "value": int(round((orders["order_status"] == "Cancelled").sum() / years_count)), "unit": "orders/year"},
    {"kpi_id": "KPI_5", "kpi_name": "Rata-rata Payment Failed per Tahun", "value": int(round((orders["payment_status"] == "Failed").sum() / years_count)), "unit": "orders/year"}
])

# 5. Bersihkan file lama di data/processed/ lalu ekspor hasil baru
for old_file in os.listdir(PROC_DIR):
    if old_file != ".gitkeep":
        os.remove(os.path.join(PROC_DIR, old_file))

exports = {
    "dim_customers.csv": dim_customers,
    "dim_products.csv": dim_products,
    "dim_date.csv": dim_date,
    "fact_sales_monthly.csv": fact_sales_monthly,
    "fact_order_operations.csv": fact_order_operations,
    "fact_product_returns.csv": fact_product_returns,
    "kpi_summary.csv": kpi_summary
}

for fname, df in exports.items():
    df.to_csv(os.path.join(PROC_DIR, fname), index=False)

print("\n=== AUDIT UKURAN FILE DI data/processed/ ===")
total_bytes = 0
for fname in sorted(os.listdir(PROC_DIR)):
    if fname == ".gitkeep":
        continue
    fpath = os.path.join(PROC_DIR, fname)
    size_mb = os.path.getsize(fpath) / (1024 * 1024)
    total_bytes += os.path.getsize(fpath)
    print(f"- {fname:<27}: {size_mb:.2f} MB")

total_mb = total_bytes / (1024 * 1024)
status = "AMAN (<= 10 MB)" if total_mb <= 10.0 else "MELEBIHI BATAS!"
print(f"\nTOTAL UKURAN FOLDER processed : {total_mb:.2f} MB -> {status}")

print("\n=== VALIDASI 5 KPI FINAL (BILANGAN BULAT) ===")
print(kpi_summary.to_string(index=False))