import pandas as pd
import os

RAW_DIR = "data/raw"

files = {
    "orders": "ecommerce_sales_customer_analytics_150k.csv",
    "order_items": "order_items.csv",
    "customers": "customer_master.csv",
    "products": "product_catalog.csv"
}

dfs = {}
print("=== 1. MEMUAT DATASET MENTAH ===")
for name, filename in files.items():
    path = os.path.join(RAW_DIR, filename)
    dfs[name] = pd.read_csv(path)
    print(f"- {name} ({filename}): {dfs[name].shape[0]:,} baris, {dfs[name].shape[1]} kolom")

print("\n=== 2. PROFILING KUALITAS DATA (MISSING & DUPLIKAT) ===")
pk_map = {
    "orders": "order_id",
    "order_items": None,
    "customers": "customer_id",
    "products": "product_id"
}

for name, df in dfs.items():
    print(f"\n--- Tabel: {name.upper()} ---")
    print(f"Total baris duplikat penuh: {df.duplicated().sum():,}")
    
    pk = pk_map[name]
    if pk and pk in df.columns:
        print(f"Duplikat Primary Key ({pk}): {df[pk].duplicated().sum():,}")
        
    missing = df.isnull().sum()
    missing = missing[missing > 0]
    if len(missing) > 0:
        print("Kolom dengan Missing Value:")
        for col, cnt in missing.items():
            pct = (cnt / len(df)) * 100
            print(f"  * {col}: {cnt:,} ({pct:.2f}%)")
    else:
        print("Kolom dengan Missing Value: Tidak ada (0%)")
        
    print("Daftar kolom & tipe data:")
    for col, dtype in df.dtypes.items():
        print(f"  - {col} ({dtype})")

print("\n=== 3. AUDIT INTEGRASI KUNCI (MATCH RATE) ===")
orders = dfs["orders"]
items = dfs["order_items"]
customers = dfs["customers"]
products = dfs["products"]

match_cust = orders["customer_id"].isin(customers["customer_id"]).mean() * 100
match_order_items = items["order_id"].isin(orders["order_id"]).mean() * 100
match_prod = items["product_id"].isin(products["product_id"]).mean() * 100

print(f"- Match rate orders.customer_id -> customers.customer_id : {match_cust:.2f}%")
print(f"- Match rate order_items.order_id -> orders.order_id       : {match_order_items:.2f}%")
print(f"- Match rate order_items.product_id -> products.product_id : {match_prod:.2f}%")

print("\n=== 4. CEK RENTANG TANGGAL & BASELINE KPI AWAL ===")
print(f"- Rentang order_date: {orders['order_date'].min()} s.d. {orders['order_date'].max()}")
print(f"- KPI 1 (Avg Profit/Order)   : ${orders['profit'].mean():.2f}")
print(f"- KPI 2 (Margin Profit/Unit) : ${orders['profit'].sum() / orders['quantity'].sum():.2f}")
print(f"- KPI 3 (Returned/tahun)     : {(orders['order_status'] == 'Returned').sum() / 5:,.0f}")
print(f"- KPI 4 (Cancelled/tahun)    : {(orders['order_status'] == 'Cancelled').sum() / 5:,.0f}")
print(f"- KPI 5 (Payment Failed/thn) : {(orders['payment_status'] == 'Failed').sum() / 5:,.0f}")