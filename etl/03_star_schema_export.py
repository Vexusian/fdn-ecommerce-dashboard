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

# 2. Bangun Tabel Dimensi (Dimension Tables) dengan Surrogate/Foreign Keys
# A. dim_customers (grain: region x customer_segment agar ramping <= 10 MB & terhubung ke fakta)
dim_customers = (
    customers[["region", "customer_segment"]]
    .drop_duplicates()
    .sort_values(["region", "customer_segment"])
    .reset_index(drop=True)
)
dim_customers.insert(0, "customer_key", range(1, len(dim_customers) + 1))

# B. dim_products (tambahkan subcat_key & category_key untuk FK dari tabel fakta agregat)
subcat_dim = (
    products[["product_category", "product_subcategory"]]
    .drop_duplicates()
    .sort_values(["product_category", "product_subcategory"])
    .reset_index(drop=True)
)
subcat_dim["subcat_key"] = range(1, len(subcat_dim) + 1)

cat_dim = (
    products[["product_category"]]
    .drop_duplicates()
    .sort_values(["product_category"])
    .reset_index(drop=True)
)
cat_dim["category_key"] = range(1, len(cat_dim) + 1)

dim_products = products[[
    "product_id", "product_name", "product_category", "product_subcategory",
    "brand", "supplier", "unit_price", "product_cost", "product_rating"
]].merge(cat_dim, on="product_category", how="left").merge(
    subcat_dim, on=["product_category", "product_subcategory"], how="left"
)

# C. dim_channel
dim_channel = (
    orders[["sales_channel"]]
    .drop_duplicates()
    .sort_values(["sales_channel"])
    .reset_index(drop=True)
)
dim_channel.insert(0, "channel_key", range(1, len(dim_channel) + 1))

# D. dim_date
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

# 3. Gabungkan relasi & rekonsiliasi metrik order_items ke orders (Item 2)
order_totals = orders[[
    "order_id", "order_year", "order_month", "customer_id",
    "order_status", "payment_status", "sales_channel", "return_reason",
    "quantity", "net_sales", "profit"
]].rename(columns={
    "quantity": "order_quantity",
    "net_sales": "order_net_sales",
    "profit": "order_profit"
})

items_enriched = items.merge(
    order_totals,
    on="order_id", how="inner"
).merge(
    customers[["customer_id", "customer_segment", "region"]],
    on="customer_id", how="left"
).merge(
    dim_customers[["customer_key", "region", "customer_segment"]],
    on=["region", "customer_segment"], how="left"
).merge(
    dim_products[["product_id", "category_key", "subcat_key", "product_category", "product_subcategory", "brand", "supplier"]],
    on="product_id", how="left"
).merge(
    dim_channel, on="sales_channel", how="left"
)

# Rekonsiliasi proporsional per order_id agar sum(order_items) == orders ($177.13M / $76.15M)
item_sums = items_enriched.groupby("order_id", as_index=False).agg(
    _item_qty_sum=("quantity", "sum"),
    _item_net_sum=("net_sales", "sum"),
    _item_profit_sum=("profit", "sum")
)
items_enriched = items_enriched.merge(item_sums, on="order_id", how="left")

qty_ratio = (items_enriched["order_quantity"] / items_enriched["_item_qty_sum"].replace(0, pd.NA)).fillna(1.0)
net_ratio = (items_enriched["order_net_sales"] / items_enriched["_item_net_sum"].replace(0, pd.NA)).fillna(1.0)
profit_ratio = (items_enriched["order_profit"] / items_enriched["_item_profit_sum"].replace(0, pd.NA)).fillna(1.0)

items_enriched["quantity"] = items_enriched["quantity"] * qty_ratio
items_enriched["gross_sales"] = items_enriched["gross_sales"] * net_ratio
items_enriched["discount_amount"] = items_enriched["discount_amount"] * net_ratio
items_enriched["net_sales"] = items_enriched["net_sales"] * net_ratio
items_enriched["product_cost"] = items_enriched["product_cost"] * net_ratio
items_enriched["profit"] = items_enriched["profit"] * profit_ratio
items_enriched = items_enriched.drop(
    columns=["order_quantity", "order_net_sales", "order_profit", "_item_qty_sum", "_item_net_sum", "_item_profit_sum"]
)

# Foreign Key date_key (YYYYMM01 untuk bulanan, YYYY0101 untuk tahunan) -> dim_date.date_key
items_enriched["date_key"] = (items_enriched["order_month"].str.replace("-", "", regex=False) + "01").astype(int)
items_enriched["year_date_key"] = (items_enriched["order_year"].astype(str) + "0101").astype(int)
orders["date_key"] = (orders["order_month"].str.replace("-", "", regex=False) + "01").astype(int)
orders = orders.merge(dim_channel, on="sales_channel", how="left")

# A. fact_sales_monthly (FK: date_key -> dim_date, customer_key -> dim_customers, category_key -> dim_products, channel_key -> dim_channel)
fact_sales_monthly = items_enriched.groupby([
    "date_key", "customer_key", "category_key", "channel_key"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    gross_sales=("gross_sales", "sum"),
    discount_amount=("discount_amount", "sum"),
    net_sales=("net_sales", "sum"),
    product_cost=("product_cost", "sum"),
    profit=("profit", "sum")
)

# B. fact_order_operations (FK: date_key -> dim_date, channel_key -> dim_channel)
fact_order_operations = orders.groupby([
    "date_key", "region", "channel_key", "payment_method", "order_status", "payment_status"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    net_sales=("net_sales", "sum"),
    profit=("profit", "sum")
)

# C. fact_product_returns (FK: date_key -> dim_date, customer_key -> dim_customers, subcat_key -> dim_products, channel_key -> dim_channel)
# Collapse non-returned status menjadi is_returned=0 agar ukuran <= 10 MB dengan dimensi region/channel/segment lengkap
items_enriched["is_returned"] = (items_enriched["order_status"] == "Returned").astype(int)
items_enriched["ret_reason"] = items_enriched["return_reason"].where(items_enriched["order_status"] == "Returned", "No Return")

fact_product_returns = items_enriched.groupby([
    "year_date_key", "customer_key", "channel_key", "subcat_key", "is_returned", "ret_reason"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    net_sales=("net_sales", "sum")
).rename(columns={
    "year_date_key": "date_key",
    "ret_reason": "return_reason"
})

# D. fact_returns_supplier_brand (Khusus Returned: FK date_key, customer_key, channel_key + brand & supplier untuk B5 P2)
fact_returns_supplier_brand = items_enriched[items_enriched["order_status"] == "Returned"].groupby([
    "year_date_key", "customer_key", "channel_key", "brand", "supplier"
], as_index=False).agg(
    total_orders=("order_id", "nunique"),
    total_quantity=("quantity", "sum"),
    net_sales=("net_sales", "sum")
).rename(columns={"year_date_key": "date_key"})

for df_agg in [fact_sales_monthly, fact_order_operations, fact_product_returns, fact_returns_supplier_brand]:
    num_cols = df_agg.select_dtypes(include=["float64"]).columns
    df_agg[num_cols] = df_agg[num_cols].round(2)

# 4. Validasi 5 KPI Utama (Completed-only untuk KPI 1 & KPI 2; orders/year & % untuk KPI 3-5)
years_count = orders["order_year"].nunique()
total_orders_count = len(orders)
completed_orders = orders[orders["order_status"] == "Completed"]
ret_count = int((orders["order_status"] == "Returned").sum())
canc_count = int((orders["order_status"] == "Cancelled").sum())
fail_count = int((orders["payment_status"] == "Failed").sum())

kpi_summary = pd.DataFrame([
    {"kpi_id": "KPI_1", "kpi_name": "Rata-rata Profit per Order (Completed)", "value": int(round(completed_orders["profit"].mean())), "unit": "USD"},
    {"kpi_id": "KPI_1_ALL", "kpi_name": "Rata-rata Profit per Order (All - Referensi)", "value": int(round(orders["profit"].mean())), "unit": "USD"},
    {"kpi_id": "KPI_2", "kpi_name": "Margin Profit per Unit (Completed)", "value": int(round(completed_orders["profit"].sum() / completed_orders["quantity"].sum())), "unit": "USD/unit"},
    {"kpi_id": "KPI_2_ALL", "kpi_name": "Margin Profit per Unit (All - Referensi)", "value": int(round(orders["profit"].sum() / orders["quantity"].sum())), "unit": "USD/unit"},
    {"kpi_id": "KPI_3", "kpi_name": "Rata-rata Order Returned per Tahun", "value": int(round(ret_count / years_count)), "unit": "orders/year"},
    {"kpi_id": "KPI_3_PCT", "kpi_name": "Tingkat Pengembalian Barang (Return Rate)", "value": round((ret_count / total_orders_count) * 100, 2), "unit": "%"},
    {"kpi_id": "KPI_4", "kpi_name": "Rata-rata Order Cancelled per Tahun", "value": int(round(canc_count / years_count)), "unit": "orders/year"},
    {"kpi_id": "KPI_4_PCT", "kpi_name": "Tingkat Pembatalan Pesanan (Cancellation Rate)", "value": round((canc_count / total_orders_count) * 100, 2), "unit": "%"},
    {"kpi_id": "KPI_5", "kpi_name": "Rata-rata Payment Failed per Tahun", "value": int(round(fail_count / years_count)), "unit": "orders/year"},
    {"kpi_id": "KPI_5_PCT", "kpi_name": "Tingkat Kegagalan Pembayaran (Payment Failure Rate)", "value": round((fail_count / total_orders_count) * 100, 2), "unit": "%"}
])

# 5. Bersihkan file lama di data/processed/ lalu ekspor hasil baru
for old_file in os.listdir(PROC_DIR):
    if old_file != ".gitkeep":
        os.remove(os.path.join(PROC_DIR, old_file))

exports = {
    "dim_customers.csv": dim_customers,
    "dim_products.csv": dim_products,
    "dim_channel.csv": dim_channel,
    "dim_date.csv": dim_date,
    "fact_sales_monthly.csv": fact_sales_monthly,
    "fact_order_operations.csv": fact_order_operations,
    "fact_product_returns.csv": fact_product_returns,
    "fact_returns_supplier_brand.csv": fact_returns_supplier_brand,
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
    print(f"- {fname:<33}: {size_mb:.2f} MB")

total_mb = total_bytes / (1024 * 1024)
status = "AMAN (<= 10 MB)" if total_mb <= 10.0 else "MELEBIHI BATAS!"
print(f"\nTOTAL UKURAN FOLDER processed : {total_mb:.2f} MB -> {status}")

print("\n=== VALIDASI 5 KPI FINAL (BILANGAN BULAT) ===")
print(kpi_summary.to_string(index=False))
