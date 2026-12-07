import pandas as pd
import os

RAW_DIR = "data/raw"
STAGE_DIR = "data/staging"
os.makedirs(STAGE_DIR, exist_ok=True)

print("=== MEMULAI DATA CLEANING & TRANSFORMATION (FASE 3) ===")

# 1. Load data mentah
orders = pd.read_csv(os.path.join(RAW_DIR, "ecommerce_sales_customer_analytics_150k.csv"))
items = pd.read_csv(os.path.join(RAW_DIR, "order_items.csv"))
customers = pd.read_csv(os.path.join(RAW_DIR, "customer_master.csv"))
products = pd.read_csv(os.path.join(RAW_DIR, "product_catalog.csv"))

# 2. Hapus kolom PII sensitif (customer_name)
orders = orders.drop(columns=["customer_name"], errors="ignore")
customers = customers.drop(columns=["customer_name"], errors="ignore")

# 3. Standardisasi tipe data waktu & teks
orders["order_date"] = pd.to_datetime(orders["order_date"], format="%Y-%m-%d")
orders["order_year"] = orders["order_date"].dt.year
orders["order_month"] = orders["order_date"].dt.to_period("M").astype(str)

for df in [orders, items, customers, products]:
    str_cols = df.select_dtypes(include="object").columns
    for col in str_cols:
        df[col] = df[col].astype(str).str.strip()
        df[col] = df[col].replace({"nan": None, "None": None, "": None})

# 4. Penanganan Missing Value secara eksplisit & terdokumentasi
orders["return_status"] = orders["return_status"].fillna("Not Returned")
orders["return_reason"] = orders["return_reason"].fillna("No Return")
orders["campaign_name"] = orders["campaign_name"].fillna("Organic / No Campaign")
orders["coupon_code"] = orders["coupon_code"].fillna("No Coupon")
orders["review_sentiment"] = orders["review_sentiment"].fillna("No Review")

# 5. Deduplikasi Primary Key
for name, df, pk in [
    ("orders", orders, "order_id"),
    ("customers", customers, "customer_id"),
    ("products", products, "product_id")
]:
    before = len(df)
    df.drop_duplicates(subset=[pk], keep="first", inplace=True)
    print(f"- Deduplikasi {name}: {before:,} -> {len(df):,} baris")

# 6. Simpan hasil cleaning ke folder staging (lokal)
orders.to_csv(os.path.join(STAGE_DIR, "clean_orders.csv"), index=False)
items.to_csv(os.path.join(STAGE_DIR, "clean_order_items.csv"), index=False)
customers.to_csv(os.path.join(STAGE_DIR, "clean_customers.csv"), index=False)
products.to_csv(os.path.join(STAGE_DIR, "clean_products.csv"), index=False)

print("\n=== CEK STATISTIK PROFIT UNTUK VALIDASI KPI 1 ===")
print(f"- Mean profit per order (semua)       : ${orders['profit'].mean():.2f}")
print(f"- Median profit per order (semua)     : ${orders['profit'].median():.2f}")
completed = orders[orders["order_status"] == "Completed"]
print(f"- Mean profit per order (Completed)   : ${completed['profit'].mean():.2f}")
print(f"- Median profit per order (Completed) : ${completed['profit'].median():.2f}")
print(f"- Mean profit per baris order_items   : ${items['profit'].mean():.2f}")
print(f"- Median profit per baris order_items : ${items['profit'].median():.2f}")

print("\nSelesai! Data bersih tersimpan di data/staging/.")