/**
 * State Engine, Star-Schema CSV Loader & Grain-Safe Aggregator
 * E-Commerce Analytics — PT Falih Desta Niaga Digital
 * Menggunakan 100% dataset asli di data/processed/ tanpa memodifikasi skrip ETL/data.
 */
(function () {
  "use strict";

  const C = window.FDNCharts;
  const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const KPI_TARGETS = {
    KPI_1: 575,
    KPI_2: 105,
    KPI_3: 1693,
    KPI_4: 1505,
    KPI_5: 1885
  };

  const PAGE_META = {
    overview: { title: "Overview" },
    sales: { title: "Sales Performance" },
    orders: { title: "Order & Payment" },
    returns: { title: "Product Returns" }
  };

  const state = {
    activePage: "overview",
    year: "all",
    brushRange: null, // [startYM, endYM] or null
    region: "all",
    salesChannel: "all",
    customerSegment: "all",
    selectedCategory: null,
    selectedSubcategory: null,
    selectedPaymentMethod: null,
    selectedOrderStatus: null,
    selectedPaymentStatus: null,
    selectedReturnReason: null,
    selectedSupplier: null,
    selectedBrand: null,
    drillOtherOv: false,
    drillOtherPr: false,
    ovChannelMetric: "net",
    spCategoryRank: "top",
    spSegmentMetric: "net",
    prBarMode: "subcategory",
    spTable: { search: "", sortCol: "net_sales", sortDir: "desc", page: 1, pageSize: 10 },
    prTable: { mode: "subcategory", search: "", sortCol: "returned_qty", sortDir: "desc", page: 1, pageSize: 10 }
  };

  let raw = {
    ops: [],
    sales: [],
    returns: [],
    returnsSupplierBrand: [],
    suppliersBySub: new Map(),
    subcatsBySupplier: new Map(),
    subcatsByBrand: new Map(),
    kpiRef: [],
    kpiMap: new Map(),
    hasReturnDims: false,
    hasReturnSupplierBrand: false,
    returnsLoaded: false,
    returnsPromise: null,
    maps: null
  };

  let loaded = false;

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getKpiBaseline(id, fallback) {
    const item = raw.kpiMap.get(id);
    return item && Number.isFinite(item.value) ? item.value : fallback;
  }

  function fmtYmLabel(ym) {
    if (!ym || ym.length < 7) return ym || "-";
    const yr = ym.slice(0, 4);
    const m = Number(ym.slice(5, 7));
    return `${MONTHS_ID[m - 1] || "?"} ${yr}`;
  }

  async function init() {
    try {
      const [
        dimCustomers,
        dimChannel,
        dimDate,
        dimProducts,
        opsRaw,
        salesRaw,
        kpiRef
      ] = await Promise.all([
        d3.csv("data/processed/dim_customers.csv"),
        d3.csv("data/processed/dim_channel.csv"),
        d3.csv("data/processed/dim_date.csv"),
        d3.csv("data/processed/dim_products.csv"),
        d3.csv("data/processed/fact_order_operations.csv"),
        d3.csv("data/processed/fact_sales_monthly.csv"),
        d3.csv("data/processed/kpi_summary.csv", d => ({
          kpi_id: d.kpi_id,
          kpi_name: d.kpi_name,
          value: +d.value,
          unit: d.unit
        }))
      ]);

      const custMap = new Map(dimCustomers.map(d => [String(d.customer_key), {
        region: d.region,
        customer_segment: d.customer_segment
      }]));
      const chanMap = new Map(dimChannel.map(d => [String(d.channel_key), d.sales_channel]));
      const dateMap = new Map(dimDate.map(d => [String(d.date_key), {
        year_month: d.year_month,
        year: String(d.year),
        month: Number(d.month)
      }]));
      const catMap = new Map();
      const subcatMap = new Map();
      const suppliersBySub = new Map();
      const subcatsBySupplier = new Map();
      const subcatsByBrand = new Map();
      dimProducts.forEach(p => {
        if (p.category_key) catMap.set(String(p.category_key), p.product_category);
        if (p.subcat_key) {
          subcatMap.set(String(p.subcat_key), {
            product_category: p.product_category,
            product_subcategory: p.product_subcategory
          });
        }
        const key = `${p.product_category}|||${p.product_subcategory}`;
        if (!suppliersBySub.has(key)) suppliersBySub.set(key, new Set());
        if (p.supplier) {
          suppliersBySub.get(key).add(p.supplier);
          if (!subcatsBySupplier.has(p.supplier)) subcatsBySupplier.set(p.supplier, new Set());
          subcatsBySupplier.get(p.supplier).add(key);
        }
        if (p.brand) {
          if (!subcatsByBrand.has(p.brand)) subcatsByBrand.set(p.brand, new Set());
          subcatsByBrand.get(p.brand).add(key);
        }
      });

      const ops = opsRaw.map(d => {
        const dt = dateMap.get(String(d.date_key)) || {};
        const orderMonth = d.order_month || dt.year_month || "";
        return {
          order_month: orderMonth,
          year: dt.year || orderMonth.slice(0, 4),
          month: dt.month || Number(orderMonth.slice(5, 7)),
          region: d.region,
          sales_channel: d.sales_channel || chanMap.get(String(d.channel_key)) || "",
          payment_method: d.payment_method,
          order_status: d.order_status,
          payment_status: d.payment_status,
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          net_sales: +d.net_sales,
          profit: +d.profit
        };
      });

      const sales = salesRaw.map(d => {
        const dt = dateMap.get(String(d.date_key)) || {};
        const cust = custMap.get(String(d.customer_key)) || {};
        const orderMonth = d.order_month || dt.year_month || "";
        return {
          order_month: orderMonth,
          year: dt.year || orderMonth.slice(0, 4),
          month: dt.month || Number(orderMonth.slice(5, 7)),
          region: d.region || cust.region || "",
          customer_segment: d.customer_segment || cust.customer_segment || "",
          product_category: d.product_category || catMap.get(String(d.category_key)) || "",
          sales_channel: d.sales_channel || chanMap.get(String(d.channel_key)) || "",
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          gross_sales: +d.gross_sales,
          discount_amount: +d.discount_amount,
          net_sales: +d.net_sales,
          product_cost: +d.product_cost,
          profit: +d.profit
        };
      });

      const kpiMap = new Map(kpiRef.map(d => [d.kpi_id, d]));
      raw = {
        ops,
        sales,
        returns: [],
        returnsSupplierBrand: [],
        suppliersBySub,
        subcatsBySupplier,
        subcatsByBrand,
        kpiRef,
        kpiMap,
        hasReturnDims: false,
        hasReturnSupplierBrand: false,
        returnsLoaded: false,
        returnsPromise: null,
        maps: { custMap, chanMap, dateMap, subcatMap }
      };
      loaded = true;
      document.getElementById("loading-banner").hidden = true;
      populateFilterDropdowns();
      bindEvents();
      renderDashboard();

      // Prefetch tabel retur di latar belakang setelah tampilan awal tampil
      setTimeout(() => {
        ensureReturnsLoaded().catch(err => console.warn("Prefetch data retur tertunda:", err));
      }, 350);
    } catch (err) {
      console.error("Gagal memuat CSV dari data/processed/:", err);
      const banner = document.getElementById("loading-banner");
      banner.textContent = "Gagal memuat CSV dari data/processed/. Jalankan lewat server HTTP lokal (bukan file://).";
      banner.style.color = "#991b1b";
    }
  }

  async function ensureReturnsLoaded() {
    if (raw.returnsLoaded) return;
    if (raw.returnsPromise) return raw.returnsPromise;

    raw.returnsPromise = (async () => {
      const [returnsRaw, returnsSupBrandRaw] = await Promise.all([
        d3.csv("data/processed/fact_product_returns.csv"),
        d3.csv("data/processed/fact_returns_supplier_brand.csv")
      ]);
      const { custMap, chanMap, dateMap, subcatMap } = raw.maps;

      const returns = returnsRaw.map(d => {
        const dt = dateMap.get(String(d.date_key)) || {};
        const cust = custMap.get(String(d.customer_key)) || {};
        const sub = subcatMap.get(String(d.subcat_key)) || {};
        const isRet = d.is_returned !== undefined ? String(d.is_returned) === "1" : d.order_status === "Returned";
        return {
          year: dt.year || String(d.order_year || ""),
          region: d.region || cust.region || null,
          sales_channel: d.sales_channel || chanMap.get(String(d.channel_key)) || null,
          customer_segment: d.customer_segment || cust.customer_segment || null,
          product_category: d.product_category || sub.product_category || "",
          product_subcategory: d.product_subcategory || sub.product_subcategory || "",
          order_status: isRet ? "Returned" : "Non-Returned",
          return_reason: d.return_reason,
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          net_sales: +d.net_sales
        };
      });

      const returnsSupplierBrand = returnsSupBrandRaw.map(d => {
        const dt = dateMap.get(String(d.date_key)) || {};
        const cust = custMap.get(String(d.customer_key)) || {};
        return {
          year: dt.year || String(d.order_year || ""),
          region: cust.region || null,
          sales_channel: chanMap.get(String(d.channel_key)) || null,
          customer_segment: cust.customer_segment || null,
          brand: d.brand,
          supplier: d.supplier,
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          net_sales: +d.net_sales
        };
      });

      raw.returns = returns;
      raw.returnsSupplierBrand = returnsSupplierBrand;
      raw.hasReturnDims = returns.some(d => d.region && d.sales_channel && d.customer_segment);
      raw.hasReturnSupplierBrand = returnsSupplierBrand.length > 0;
      raw.returnsLoaded = true;
    })().catch(err => {
      raw.returnsPromise = null;
      throw err;
    });

    return raw.returnsPromise;
  }

  function populateFilterDropdowns() {
    const regions = Array.from(new Set(raw.ops.map(d => d.region))).sort();
    const channels = Array.from(new Set(raw.ops.map(d => d.sales_channel))).sort();
    const segments = Array.from(new Set(raw.sales.map(d => d.customer_segment))).sort();

    fillSelect("filter-region", regions);
    fillSelect("filter-channel", channels);
    fillSelect("filter-segment", segments);
  }

  function fillSelect(id, items) {
    const sel = document.getElementById(id);
    items.forEach(v => {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    });
  }

  function togglePopover(force) {
    const pop = document.getElementById("filter-popover");
    const btn = document.getElementById("btn-filter-popover");
    const isOpen = !pop.hidden;
    const next = force !== undefined ? force : !isOpen;
    pop.hidden = !next;
    btn.classList.toggle("open", next);
    btn.setAttribute("aria-expanded", String(next));
  }

  function hasAnyActiveFilter() {
    return (
      state.year !== "all" ||
      Boolean(state.brushRange) ||
      state.region !== "all" ||
      state.salesChannel !== "all" ||
      state.customerSegment !== "all" ||
      Boolean(state.selectedCategory) ||
      Boolean(state.selectedSubcategory) ||
      Boolean(state.selectedPaymentMethod) ||
      Boolean(state.selectedOrderStatus) ||
      Boolean(state.selectedPaymentStatus) ||
      Boolean(state.selectedReturnReason) ||
      Boolean(state.selectedSupplier) ||
      Boolean(state.selectedBrand) ||
      state.drillOtherOv ||
      state.drillOtherPr
    );
  }

  function updatePopoverBadge() {
    let cnt = 0;
    if (state.region !== "all") cnt++;
    if (state.salesChannel !== "all") cnt++;
    if (state.customerSegment !== "all") cnt++;
    const badge = document.getElementById("filter-popover-count");
    badge.hidden = cnt === 0;
    badge.textContent = String(cnt);

    const hasActive = hasAnyActiveFilter();
    const resetTopBtn = document.getElementById("btn-reset-top");
    if (resetTopBtn) resetTopBtn.disabled = !hasActive;
  }

  function resetAllFilters() {
    state.year = "all";
    state.brushRange = null;
    state.region = "all";
    state.salesChannel = "all";
    state.customerSegment = "all";
    state.selectedCategory = null;
    state.selectedSubcategory = null;
    state.selectedPaymentMethod = null;
    state.selectedOrderStatus = null;
    state.selectedPaymentStatus = null;
    state.selectedReturnReason = null;
    state.selectedSupplier = null;
    state.selectedBrand = null;
    state.drillOtherOv = false;
    state.drillOtherPr = false;
    state.spTable.page = 1;
    state.prTable.page = 1;
    syncFilterInputs();
    renderDashboard();
  }

  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.addEventListener("click", () => {
        const nextPage = btn.dataset.page;
        if (state.activePage === nextPage) return;
        C.hideTooltip();
        togglePopover(false);
        state.activePage = nextPage;
        document.querySelectorAll(".nav-item").forEach(b => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll(".page-section").forEach(sec => {
          sec.classList.toggle("active", sec.id === `page-${nextPage}`);
        });
        updateHeaderMeta();
        renderDashboard();
      });
    });

    document.getElementById("btn-filter-popover").addEventListener("click", e => {
      e.stopPropagation();
      togglePopover();
    });
    document.getElementById("filter-popover").addEventListener("click", e => e.stopPropagation());
    document.addEventListener("click", () => togglePopover(false));
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") togglePopover(false);
    });

    document.getElementById("filter-year").addEventListener("change", e => {
      state.year = e.target.value;
      state.brushRange = null;
      state.spTable.page = 1;
      state.prTable.page = 1;
      renderDashboard();
    });
    document.getElementById("filter-region").addEventListener("change", e => {
      state.region = e.target.value;
      state.spTable.page = 1;
      state.prTable.page = 1;
      renderDashboard();
    });
    document.getElementById("filter-channel").addEventListener("change", e => {
      state.salesChannel = e.target.value;
      state.spTable.page = 1;
      state.prTable.page = 1;
      renderDashboard();
    });
    document.getElementById("filter-segment").addEventListener("change", e => {
      state.customerSegment = e.target.value;
      state.spTable.page = 1;
      state.prTable.page = 1;
      renderDashboard();
    });

    document.getElementById("btn-reset-top").addEventListener("click", () => {
      resetAllFilters();
      togglePopover(false);
    });

    document.querySelectorAll("[data-pr-bar-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.prBarMode;
        if (state.prBarMode === next) return;
        state.prBarMode = next;
        document.querySelectorAll("[data-pr-bar-mode]").forEach(b => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderDashboard();
      });
    });

    document.querySelectorAll("[data-ov-ch-metric]").forEach(btn => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.ovChMetric;
        if (state.ovChannelMetric === next) return;
        state.ovChannelMetric = next;
        document.querySelectorAll("[data-ov-ch-metric]").forEach(b => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderDashboard();
      });
    });

    document.querySelectorAll("[data-sp-cat-rank]").forEach(btn => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.spCatRank;
        if (state.spCategoryRank === next) return;
        state.spCategoryRank = next;
        document.querySelectorAll("[data-sp-cat-rank]").forEach(b => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderDashboard();
      });
    });

    document.querySelectorAll("[data-sp-seg-metric]").forEach(btn => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.spSegMetric;
        if (state.spSegmentMetric === next) return;
        state.spSegmentMetric = next;
        document.querySelectorAll("[data-sp-seg-metric]").forEach(b => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderDashboard();
      });
    });

    document.getElementById("ov-cat-back").addEventListener("click", () => {
      state.drillOtherOv = false;
      state.selectedCategory = null;
      state.selectedSubcategory = null;
      state.spTable.page = 1;
      state.prTable.page = 1;
      renderDashboard();
    });
    document.getElementById("pr-cat-back").addEventListener("click", () => {
      state.drillOtherPr = false;
      state.selectedCategory = null;
      state.selectedSubcategory = null;
      state.spTable.page = 1;
      state.prTable.page = 1;
      renderDashboard();
    });

    // Page 2 Detail Table controls
    document.getElementById("sp-table-search").addEventListener("input", e => {
      state.spTable.search = e.target.value.trim().toLowerCase();
      state.spTable.page = 1;
      renderSalesDetailTable();
    });
    document.getElementById("sp-page-size").addEventListener("change", e => {
      state.spTable.pageSize = Number(e.target.value) || 10;
      state.spTable.page = 1;
      renderSalesDetailTable();
    });
    document.getElementById("sp-clear-drill").addEventListener("click", () => {
      state.selectedCategory = null;
      state.selectedSubcategory = null;
      state.spTable.page = 1;
      renderDashboard();
    });
    document.querySelectorAll("#sp-detail-table thead th.sort-th").forEach(th => {
      th.setAttribute("tabindex", "0");
      th.setAttribute("role", "button");
      const doSort = () => {
        const col = th.dataset.sort;
        if (state.spTable.sortCol === col) {
          state.spTable.sortDir = state.spTable.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.spTable.sortCol = col;
          state.spTable.sortDir = ["product_category", "region", "sales_channel", "customer_segment"].includes(col) ? "asc" : "desc";
        }
        state.spTable.page = 1;
        renderSalesDetailTable();
      };
      th.addEventListener("click", doSort);
      th.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          doSort();
        }
      });
    });

    // Page 4 Diagnostic Table controls
    document.querySelectorAll("[data-pr-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.prMode;
        if (state.prTable.mode === mode) return;
        state.prTable.mode = mode;
        state.prTable.sortCol = "returned_qty";
        state.prTable.sortDir = "desc";
        state.prTable.page = 1;
        document.querySelectorAll("[data-pr-mode]").forEach(b => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderReturnsDiagnosticTable();
      });
    });
    document.getElementById("pr-table-search").addEventListener("input", e => {
      state.prTable.search = e.target.value.trim().toLowerCase();
      state.prTable.page = 1;
      renderReturnsDiagnosticTable();
    });
    document.getElementById("pr-page-size").addEventListener("change", e => {
      state.prTable.pageSize = Number(e.target.value) || 10;
      state.prTable.page = 1;
      renderReturnsDiagnosticTable();
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (loaded) renderDashboard();
      }, 150);
    });
  }

  function syncFilterInputs() {
    document.getElementById("filter-year").value = state.year;
    document.getElementById("filter-region").value = state.region;
    document.getElementById("filter-channel").value = state.salesChannel;
    document.getElementById("filter-segment").value = state.customerSegment;
  }

  function updateHeaderMeta() {
    const meta = PAGE_META[state.activePage];
    setText("page-title", meta.title);
    document.getElementById("returns-only-pill").hidden = state.activePage !== "returns";
  }

  function renderActiveChips() {
    const box = document.getElementById("active-chips");
    const chips = [];

    if (state.year !== "all") {
      chips.push({ label: `Tahun: ${state.year}`, clear: () => { state.year = "all"; state.brushRange = null; } });
    }
    if (state.brushRange) {
      chips.push({
        label: `Brush: ${fmtYmLabel(state.brushRange[0])} – ${fmtYmLabel(state.brushRange[1])}`,
        clear: () => { state.brushRange = null; }
      });
    }
    if (state.region !== "all") {
      chips.push({ label: `Wilayah: ${state.region}`, clear: () => { state.region = "all"; } });
    }
    if (state.salesChannel !== "all") {
      chips.push({ label: `Saluran: ${state.salesChannel}`, clear: () => { state.salesChannel = "all"; } });
    }
    if (state.customerSegment !== "all") {
      chips.push({ label: `Segmen: ${state.customerSegment}`, clear: () => { state.customerSegment = "all"; } });
    }
    if (state.selectedCategory) {
      chips.push({
        label: `Kategori: ${state.selectedCategory}`,
        clear: () => { state.selectedCategory = null; state.selectedSubcategory = null; }
      });
    }
    if (state.selectedSubcategory) {
      chips.push({ label: `Subkategori: ${state.selectedSubcategory}`, clear: () => { state.selectedSubcategory = null; } });
    }
    if (state.selectedPaymentMethod) {
      chips.push({ label: `Metode Bayar: ${state.selectedPaymentMethod}`, clear: () => { state.selectedPaymentMethod = null; } });
    }
    if (state.selectedOrderStatus) {
      chips.push({ label: `Status Pesanan: ${state.selectedOrderStatus}`, clear: () => { state.selectedOrderStatus = null; } });
    }
    if (state.selectedPaymentStatus) {
      chips.push({ label: `Status Pembayaran: ${state.selectedPaymentStatus}`, clear: () => { state.selectedPaymentStatus = null; } });
    }
    if (state.selectedReturnReason) {
      chips.push({ label: `Alasan Retur: ${state.selectedReturnReason}`, clear: () => { state.selectedReturnReason = null; } });
    }
    if (state.selectedSupplier) {
      chips.push({ label: `Pemasok: ${state.selectedSupplier}`, clear: () => { state.selectedSupplier = null; } });
    }
    if (state.selectedBrand) {
      chips.push({ label: `Merek: ${state.selectedBrand}`, clear: () => { state.selectedBrand = null; } });
    }

    if (!chips.length) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }

    box.hidden = false;
    box.innerHTML = "";
    chips.forEach(ch => {
      const span = document.createElement("span");
      span.className = "chip";
      span.innerHTML = `<span>${escHtml(ch.label)}</span><button type="button" title="Hapus">✕</button>`;
      span.querySelector("button").addEventListener("click", () => {
        ch.clear();
        state.spTable.page = 1;
        state.prTable.page = 1;
        syncFilterInputs();
        renderDashboard();
      });
      box.appendChild(span);
    });
  }

  // ==================== DATA FILTER HELPERS ====================
  function inBrush(ym) {
    if (!state.brushRange) return true;
    return ym >= state.brushRange[0] && ym <= state.brushRange[1];
  }

  function getCoveredYearsSet() {
    if (state.brushRange) {
      const y0 = Number(state.brushRange[0].slice(0, 4));
      const y1 = Number(state.brushRange[1].slice(0, 4));
      const set = new Set();
      for (let y = y0; y <= y1; y++) set.add(String(y));
      return set;
    }
    if (state.year !== "all") return new Set([state.year]);
    return null;
  }

  function filterOps(ignore = {}) {
    return raw.ops.filter(d => {
      if (!ignore.year && state.year !== "all" && d.year !== state.year) return false;
      if (!ignore.brush && !inBrush(d.order_month)) return false;
      if (!ignore.region && state.region !== "all" && d.region !== state.region) return false;
      if (!ignore.channel && state.salesChannel !== "all" && d.sales_channel !== state.salesChannel) return false;
      if (!ignore.payment && state.selectedPaymentMethod && d.payment_method !== state.selectedPaymentMethod) return false;
      if (!ignore.orderStatus && state.selectedOrderStatus && d.order_status !== state.selectedOrderStatus) return false;
      if (!ignore.paymentStatus && state.selectedPaymentStatus && d.payment_status !== state.selectedPaymentStatus) return false;
      return true;
    });
  }

  function filterSales(ignore = {}) {
    return raw.sales.filter(d => {
      if (!ignore.year && state.year !== "all" && d.year !== state.year) return false;
      if (!ignore.brush && !inBrush(d.order_month)) return false;
      if (!ignore.region && state.region !== "all" && d.region !== state.region) return false;
      if (!ignore.channel && state.salesChannel !== "all" && d.sales_channel !== state.salesChannel) return false;
      if (!ignore.segment && state.customerSegment !== "all" && d.customer_segment !== state.customerSegment) return false;
      if (!ignore.category && state.selectedCategory && d.product_category !== state.selectedCategory) return false;
      return true;
    });
  }

  function filterReturns(returnedOnly = true, ignore = {}) {
    const yrs = getCoveredYearsSet();
    const supSubs = (!ignore.supplier && state.selectedSupplier) ? raw.subcatsBySupplier.get(state.selectedSupplier) : null;
    const brandSubs = (!ignore.brand && state.selectedBrand) ? raw.subcatsByBrand.get(state.selectedBrand) : null;
    return raw.returns.filter(d => {
      if (returnedOnly && (d.order_status !== "Returned" || d.return_reason === "No Return")) return false;
      if (yrs && !yrs.has(d.year)) return false;
      if (raw.hasReturnDims) {
        if (!ignore.region && state.region !== "all" && d.region !== state.region) return false;
        if (!ignore.channel && state.salesChannel !== "all" && d.sales_channel !== state.salesChannel) return false;
        if (!ignore.segment && state.customerSegment !== "all" && d.customer_segment !== state.customerSegment) return false;
      }
      if (!ignore.category && state.selectedCategory && d.product_category !== state.selectedCategory) return false;
      if (!ignore.sub && state.selectedSubcategory && d.product_subcategory !== state.selectedSubcategory) return false;
      if (!ignore.reason && state.selectedReturnReason && d.return_reason !== state.selectedReturnReason) return false;
      if (supSubs && !supSubs.has(`${d.product_category}|||${d.product_subcategory}`)) return false;
      if (brandSubs && !brandSubs.has(`${d.product_category}|||${d.product_subcategory}`)) return false;
      return true;
    });
  }

  // Build full chronological monthly series (NO silent .slice(-12) truncation!)
  function buildMonthlySeries(rows, valueAccessor, opts = {}) {
    const map = new Map();
    rows.forEach(d => {
      let cur = map.get(d.order_month);
      if (!cur) {
        const shortM = MONTHS_ID[d.month - 1];
        cur = {
          ym: d.order_month,
          year: d.year,
          monthNum: d.month,
          shortLabel: shortM,
          yrShortLabel: `${shortM} '${d.year.slice(-2)}`,
          fullLabel: `${shortM} ${d.year}`,
          value: 0,
          orders: opts.omitOrders ? undefined : 0,
          profit: opts.omitProfit ? undefined : 0
        };
        map.set(d.order_month, cur);
      }
      cur.value += valueAccessor(d);
      if (!opts.omitOrders && !opts.orderMap) {
        cur.orders += d.total_orders || 0;
      }
      if (!opts.omitProfit) {
        cur.profit += d.profit || 0;
      }
    });

    const arr = Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
    if (opts.orderMap && !opts.omitOrders) {
      arr.forEach(d => {
        d.orders = opts.orderMap.get(d.ym) || 0;
      });
    }
    const multiMonth = arr.length > 12;
    return arr.map(d => ({
      ...d,
      label: multiMonth ? d.yrShortLabel : d.shortLabel
    }));
  }

  function describePeriod(series) {
    if (state.brushRange) {
      return `Brush: ${fmtYmLabel(state.brushRange[0])} – ${fmtYmLabel(state.brushRange[1])} (${series.length} bln)`;
    }
    if (state.year !== "all") {
      return `Jan – Des ${state.year} (${series.length} bln)`;
    }
    return `Jan 2021 – Des 2025 (${series.length} bln)`;
  }

  function onBrushSelect(range) {
    const same = (!range && !state.brushRange) ||
      (range && state.brushRange && range[0] === state.brushRange[0] && range[1] === state.brushRange[1]);
    if (same) return;
    state.brushRange = range;
    state.spTable.page = 1;
    state.prTable.page = 1;
    renderDashboard();
  }

  function toggleFilter(key, val) {
    state[key] = state[key] === val ? "all" : val;
    state.spTable.page = 1;
    state.prTable.page = 1;
    syncFilterInputs();
    renderDashboard();
  }

  function toggleCategory(cat) {
    if (!cat || cat === "Lainnya") return;
    state.selectedCategory = state.selectedCategory === cat ? null : cat;
    state.selectedSubcategory = null;
    state.spTable.page = 1;
    state.prTable.page = 1;
    renderDashboard();
  }

  function toggleSubcategory(sub) {
    if (!sub) return;
    state.selectedSubcategory = state.selectedSubcategory === sub ? null : sub;
    state.prTable.page = 1;
    renderDashboard();
  }

  function togglePaymentMethod(pm) {
    if (!pm) return;
    state.selectedPaymentMethod = state.selectedPaymentMethod === pm ? null : pm;
    renderDashboard();
  }

  function toggleOrderStatus(st) {
    if (!st) return;
    state.selectedOrderStatus = state.selectedOrderStatus === st ? null : st;
    renderDashboard();
  }

  function togglePaymentStatus(st) {
    if (!st) return;
    state.selectedPaymentStatus = state.selectedPaymentStatus === st ? null : st;
    renderDashboard();
  }

  function toggleReturnReason(rr) {
    if (!rr) return;
    state.selectedReturnReason = state.selectedReturnReason === rr ? null : rr;
    renderDashboard();
  }

  function toggleSupplier(sup) {
    if (!sup) return;
    state.selectedSupplier = state.selectedSupplier === sup ? null : sup;
    state.prTable.page = 1;
    renderDashboard();
  }

  function toggleBrand(br) {
    if (!br) return;
    state.selectedBrand = state.selectedBrand === br ? null : br;
    state.prTable.page = 1;
    renderDashboard();
  }

  function renderDashboard() {
    if (!loaded) return;
    updateHeaderMeta();
    updatePopoverBadge();
    renderActiveChips();

    const sidebarFy = state.brushRange
      ? `Brush ${fmtYmLabel(state.brushRange[0])}–${fmtYmLabel(state.brushRange[1])}`
      : (state.year === "all" ? "Dataset FY 2021–2025" : `Dataset FY ${state.year}`);
    setText("sidebar-fy", sidebarFy);

    if (state.activePage === "overview") renderOverviewPage();
    else if (state.activePage === "sales") renderSalesPage();
    else if (state.activePage === "orders") renderOrdersPage();
    else if (state.activePage === "returns") {
      if (!raw.returnsLoaded) {
        const banner = document.getElementById("loading-banner");
        banner.textContent = "Memuat rincian data pengembalian produk...";
        banner.style.color = "";
        banner.hidden = false;
        ensureReturnsLoaded()
          .then(() => {
            banner.hidden = true;
            if (state.activePage === "returns") renderReturnsPage();
          })
          .catch(err => {
            console.error("Gagal memuat CSV retur:", err);
            banner.textContent = "Gagal memuat data pengembalian produk dari data/processed/.";
            banner.style.color = "#991b1b";
          });
      } else {
        renderReturnsPage();
      }
    }
  }

  // ==================== PAGE 1: OVERVIEW ====================
  function renderOverviewPage() {
    const ops = filterOps({});
    const salesAllCat = filterSales({ category: true });

    const monthsCov = Math.max(1, new Set(ops.map(d => d.order_month)).size);
    const yearsFactor = monthsCov / 12;

    const totalOrders = d3.sum(ops, d => d.total_orders);
    const totalQty = d3.sum(ops, d => d.total_quantity);
    const totalProfit = d3.sum(ops, d => d.profit);

    const compRows = ops.filter(d => d.order_status === "Completed");
    const compOrders = d3.sum(compRows, d => d.total_orders);
    const compQty = d3.sum(compRows, d => d.total_quantity);
    const compProfit = d3.sum(compRows, d => d.profit);

    const retOrders = d3.sum(ops.filter(d => d.order_status === "Returned"), d => d.total_orders);
    const cancOrders = d3.sum(ops.filter(d => d.order_status === "Cancelled"), d => d.total_orders);
    const failOrders = d3.sum(ops.filter(d => d.payment_status === "Failed"), d => d.total_orders);

    const avgProfitAll = totalOrders > 0 ? Math.round(totalProfit / totalOrders) : 0;
    const avgProfitComp = compOrders > 0 ? Math.round(compProfit / compOrders) : 0;
    const marginPerUnit = compQty > 0 ? Math.round(compProfit / compQty) : 0;
    const marginPerUnitAll = totalQty > 0 ? Math.round(totalProfit / totalQty) : 0;
    const retPerYear = Math.round(retOrders / yearsFactor);
    const cancPerYear = Math.round(cancOrders / yearsFactor);
    const failPerYear = Math.round(failOrders / yearsFactor);

    const t1 = KPI_TARGETS.KPI_1;
    const t2 = KPI_TARGETS.KPI_2;
    const t3 = KPI_TARGETS.KPI_3;
    const t4 = KPI_TARGETS.KPI_4;
    const t5 = KPI_TARGETS.KPI_5;

    const diff1 = avgProfitComp - t1;
    setText("ov-kpi-1", `$${C.fmtInt(avgProfitComp)}`);
    setText("ov-kpi-1-sub", `Target ≥ $${C.fmtInt(t1)}`);
    const pill1 = document.getElementById("ov-kpi-1-pill");
    pill1.textContent = diff1 >= 0 ? `✓ +$${C.fmtInt(diff1)}` : `▼ -$${C.fmtInt(Math.abs(diff1))}`;
    pill1.title = `KPI 1 (Completed: ${C.fmtInt(compOrders)} pesanan) • Aktual $${C.fmtInt(avgProfitComp)} vs Target ≥ $${C.fmtInt(t1)} (Baseline kpi_summary.csv: $${C.fmtInt(getKpiBaseline("KPI_1", 526))})`;
    pill1.className = `kpi-pill ${diff1 >= 0 ? "pill-mint" : "pill-amber"}`;
    C.renderKpiBullet("#ov-kpi-1-bullet", { actual: avgProfitComp, targetVal: t1, maxVal: Math.max(t1 * 1.35, avgProfitComp * 1.15), unitFmt: v => `$${C.fmtInt(v)}` });

    setText("ov-kpi-1-all", `$${C.fmtInt(avgProfitAll)}`);
    const pill1All = document.getElementById("ov-kpi-1-all-pill");
    pill1All.textContent = "Referensi";
    pill1All.className = "kpi-pill pill-sky";
    pill1All.title = `Referensi seluruh status (${C.fmtInt(totalOrders)} pesanan) • Baseline kpi_summary.csv: $${C.fmtInt(getKpiBaseline("KPI_1_ALL", 551))}`;

    const diff2 = marginPerUnit - t2;
    setText("ov-kpi-2", `$${C.fmtInt(marginPerUnit)}`);
    setText("ov-kpi-2-sub", `Completed • Target ≥ $${C.fmtInt(t2)}/unit`);
    const pill2 = document.getElementById("ov-kpi-2-pill");
    pill2.textContent = diff2 >= 0 ? `✓ +$${C.fmtInt(diff2)}` : `▼ -$${C.fmtInt(Math.abs(diff2))}`;
    pill2.title = `KPI 2 (Completed: ${C.fmtInt(compQty)} unit) • Aktual $${C.fmtInt(marginPerUnit)} vs Target ≥ $${C.fmtInt(t2)} (Baseline Tugas 1: $${C.fmtInt(getKpiBaseline("KPI_2", 92))}/unit Completed; Ref. All Status: $${C.fmtInt(marginPerUnitAll)}/unit)`;
    pill2.className = `kpi-pill ${diff2 >= 0 ? "pill-mint" : "pill-amber"}`;
    C.renderKpiBullet("#ov-kpi-2-bullet", { actual: marginPerUnit, targetVal: t2, maxVal: Math.max(t2 * 1.35, marginPerUnit * 1.15), unitFmt: v => `$${C.fmtInt(v)}/unit` });

    const isBrush = Boolean(state.brushRange);
    const isSingleYear = !isBrush && state.year !== "all";
    if (isBrush) {
      setText("ov-kpi-3-lbl", "Returned Orders / Thn (Brush)");
      setText("ov-kpi-4-lbl", "Cancelled Orders / Thn (Brush)");
      setText("ov-kpi-5-lbl", "Payment Failed / Thn (Brush)");
    } else if (isSingleYear) {
      setText("ov-kpi-3-lbl", `Total Returned Orders (${state.year})`);
      setText("ov-kpi-4-lbl", `Total Cancelled Orders (${state.year})`);
      setText("ov-kpi-5-lbl", `Total Payment Failed (${state.year})`);
    } else {
      setText("ov-kpi-3-lbl", "Average Returned Orders per Year");
      setText("ov-kpi-4-lbl", "Average Cancelled Orders per Year");
      setText("ov-kpi-5-lbl", "Average Payment Failed per Year");
    }

    const retPct = totalOrders > 0 ? (retOrders / totalOrders) * 100 : 0;
    const retValShown = isSingleYear ? retOrders : retPerYear;
    setText("ov-kpi-3", C.fmtInt(retValShown));
    const pill3 = document.getElementById("ov-kpi-3-pill");
    pill3.textContent = `${retValShown <= t3 ? "✓" : "▲"} ${C.fmtPct(retPct)}`;
    pill3.title = `Laju ${C.fmtInt(retPerYear)}/thn (Total periode: ${C.fmtInt(retOrders)} pesanan) vs Target ≤ ${C.fmtInt(t3)}/thn (Baseline kpi_summary.csv: ${C.fmtInt(getKpiBaseline("KPI_3", 1892))}/thn)`;
    pill3.className = `kpi-pill ${retValShown <= t3 ? "pill-mint" : "pill-amber"}`;
    C.renderKpiBullet("#ov-kpi-3-bullet", { actual: retValShown, targetVal: t3, maxVal: Math.max(t3 * 1.4, retValShown * 1.15), lowerIsBetter: true, unitFmt: v => `${C.fmtInt(v)}/thn` });

    const cancPct = totalOrders > 0 ? (cancOrders / totalOrders) * 100 : 0;
    const cancValShown = isSingleYear ? cancOrders : cancPerYear;
    setText("ov-kpi-4", C.fmtInt(cancValShown));
    const pill4 = document.getElementById("ov-kpi-4-pill");
    pill4.textContent = `${cancValShown <= t4 ? "✓" : "▲"} ${C.fmtPct(cancPct)}`;
    pill4.title = `Laju ${C.fmtInt(cancPerYear)}/thn (Total periode: ${C.fmtInt(cancOrders)} pesanan) vs Target ≤ ${C.fmtInt(t4)}/thn (Baseline kpi_summary.csv: ${C.fmtInt(getKpiBaseline("KPI_4", 1680))}/thn)`;
    pill4.className = `kpi-pill ${cancValShown <= t4 ? "pill-mint" : "pill-sky"}`;
    C.renderKpiBullet("#ov-kpi-4-bullet", { actual: cancValShown, targetVal: t4, maxVal: Math.max(t4 * 1.4, cancValShown * 1.15), lowerIsBetter: true, unitFmt: v => `${C.fmtInt(v)}/thn` });

    const failPct = totalOrders > 0 ? (failOrders / totalOrders) * 100 : 0;
    const failValShown = isSingleYear ? failOrders : failPerYear;
    setText("ov-kpi-5", C.fmtInt(failValShown));
    const pill5 = document.getElementById("ov-kpi-5-pill");
    pill5.textContent = `${failValShown <= t5 ? "✓" : "▲"} ${C.fmtPct(failPct)}`;
    pill5.title = `Laju ${C.fmtInt(failPerYear)}/thn (Total periode: ${C.fmtInt(failOrders)} pesanan) vs Target ≤ ${C.fmtInt(t5)}/thn (Baseline kpi_summary.csv: ${C.fmtInt(getKpiBaseline("KPI_5", 2086))}/thn)`;
    pill5.className = `kpi-pill ${failValShown <= t5 ? "pill-mint" : "pill-rose"}`;
    C.renderKpiBullet("#ov-kpi-5-bullet", { actual: failValShown, targetVal: t5, maxVal: Math.max(t5 * 1.4, failValShown * 1.15), lowerIsBetter: true, unitFmt: v => `${C.fmtInt(v)}/thn` });

    // 1. Tren Penjualan Bulanan (60 bulan + Focus+Context Brush; Order Grain dari ops)
    const trendData = buildMonthlySeries(ops, d => d.net_sales);
    const contextTrend = buildMonthlySeries(filterOps({ brush: true }), d => d.net_sales, { omitOrders: true, omitProfit: true });
    const peakOv = trendData.reduce((b, c) => (c.value > b.value ? c : b), trendData[0] || null);
    setText("ov-title-trend", peakOv
      ? `Penjualan Memuncak di ${peakOv.fullLabel} Sebesar ${C.fmtMoneyCompact(peakOv.value)}`
      : "Tren Penjualan Bulanan Kosong untuk Filter Ini");
    setText("ov-trend-sub", describePeriod(trendData));

    C.renderAreaLineChart("#chart-ov-trend", trendData, {
      height: 175,
      highlightQ4: true,
      showPeakBadge: true,
      metricLabel: "Net Sales",
      brushable: contextTrend.length >= 4,
      contextData: contextTrend,
      brushRange: state.brushRange,
      onBrush: onBrushSelect
    });

    // 2. Penjualan Berdasarkan Wilayah (Highlight-in-Place: seluruh 5 wilayah tetap tampil)
    const opsAllReg = filterOps({ region: true });
    const regRoll = d3.rollups(opsAllReg, v => d3.sum(v, d => d.net_sales), d => d.region)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const regTotal = d3.sum(regRoll, d => d.value) || 1;
    regRoll.forEach(d => { d.pct = (d.value / regTotal) * 100; });
    const selReg = state.region !== "all" ? regRoll.find(d => d.key === state.region) : null;
    setText("ov-region-badge", `${regRoll.length} Wilayah`);
    setText("ov-title-region", selReg
      ? `${selReg.label} Terpilih (${C.fmtMoneyCompact(selReg.value)} • ${C.fmtPct(selReg.pct)} dari ${C.fmtMoneyCompact(regTotal)})`
      : (regRoll.length
          ? `${regRoll[0].label} Memimpin Wilayah (${C.fmtPct(regRoll[0].pct)} dari ${C.fmtMoneyCompact(regTotal)})`
          : "Tidak Ada Data Wilayah"));

    C.renderVerticalColumns("#chart-ov-region", regRoll, {
      height: 205,
      metricLabel: "Net Sales",
      valueFmt: C.fmtMoneyCompact,
      yFmt: C.fmtMoneyAxis,
      activeKey: state.region === "all" ? null : state.region,
      onClick: key => toggleFilter("region", key)
    });

    // 3. Penjualan Berdasarkan Kategori Produk (Proporsi % + Drill-Down "Lainnya")
    const catRoll = d3.rollups(salesAllCat, v => d3.sum(v, d => d.net_sales), d => d.product_category)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const catTotal = d3.sum(catRoll, d => d.value) || 1;
    const top4Cat = catRoll.slice(0, 4);
    const otherSliceOv = catRoll.slice(4);
    const otherCatVal = d3.sum(otherSliceOv, d => d.value);
    const isDrilledOv = state.drillOtherOv && otherSliceOv.length > 0;

    document.getElementById("ov-cat-back").hidden = !isDrilledOv;

    const donutCat = (isDrilledOv
      ? otherSliceOv
      : [...top4Cat, ...(otherCatVal > 0 ? [{ key: "Lainnya", label: `Lainnya (${otherSliceOv.length} Kat.)`, value: otherCatVal }] : [])]
    ).map(d => ({
      ...d,
      pct: (d.value / catTotal) * 100,
      extraRows: [{ label: "Basis Data", value: "Item Pesanan (fact_sales_monthly)" }]
    }));

    const selectedInOtherOv = isDrilledOv && state.selectedCategory
      ? otherSliceOv.find(c => c.key === state.selectedCategory)
      : null;

    if (isDrilledOv) {
      setText("ov-title-category", selectedInOtherOv
        ? `${selectedInOtherOv.label} Sumbang ${C.fmtPct((selectedInOtherOv.value / catTotal) * 100)} dari Total Penjualan`
        : `Rincian ${otherSliceOv.length} Kategori Lainnya`);
    } else {
      setText("ov-title-category", catRoll.length
        ? `${catRoll[0].label} Sumbang ${C.fmtPct((catRoll[0].value / catTotal) * 100)} Penjualan dari ${catRoll.length} Kategori`
        : "Tidak Ada Data Kategori");
    }

    const focusCat = isDrilledOv
      ? selectedInOtherOv
      : (state.selectedCategory ? (catRoll.find(c => c.key === state.selectedCategory) || catRoll[0]) : catRoll[0]);

    if (isDrilledOv) {
      const drillBars = otherSliceOv.map(d => ({
        ...d,
        pct: (d.value / catTotal) * 100,
        extraRows: [{ label: "Basis Data", value: "Item Pesanan (fact_sales_monthly)" }]
      }));
      C.renderTrackBars("#chart-ov-category", drillBars, {
        leftMargin: 156,
        rightMargin: 102,
        rowH: 22,
        height: 255,
        metricLabel: "Net Sales",
        valueFmt: C.fmtMoneyCompact,
        rightFmt: d => `${C.fmtMoneyCompact(d.value)} (${C.fmtPct(d.pct)})`,
        activeKey: state.selectedCategory,
        onClick: toggleCategory
      });
    } else {
      C.renderDonutWithLegend("#chart-ov-category", donutCat, {
        centerValue: focusCat ? C.fmtPct((focusCat.value / catTotal) * 100) : "-",
        centerSub: focusCat ? focusCat.label : "Top Kategori",
        valueFmt: C.fmtMoneyCompact,
        legendFmt: d => C.fmtPct(d.pct),
        activeKey: state.selectedCategory,
        onClick: key => {
          if (key === "Lainnya") {
            state.drillOtherOv = true;
            renderDashboard();
          } else {
            toggleCategory(key);
          }
        }
      });
    }

    // 4. Penjualan / Profit Berdasarkan Saluran Penjualan (Highlight-in-Place + Toggle Net Sales / Profit)
    const opsAllCh = filterOps({ channel: true });
    const useProfitCh = state.ovChannelMetric === "profit";
    const chRoll = d3.rollups(
      opsAllCh,
      v => ({
        net: d3.sum(v, d => d.net_sales),
        profit: d3.sum(v, d => d.profit)
      }),
      d => d.sales_channel
    ).map(([key, vals]) => ({
      key,
      label: key,
      value: useProfitCh ? vals.profit : vals.net,
      extraRows: [
        useProfitCh
          ? { label: "Net Sales", value: C.fmtMoneyCompact(vals.net) }
          : { label: "Profit", value: C.fmtMoneyCompact(vals.profit) },
        { label: "Margin", value: C.fmtPct(vals.net > 0 ? (vals.profit / vals.net) * 100 : 0) }
      ]
    })).sort((a, b) => b.value - a.value);
    const chTotal = d3.sum(chRoll, d => d.value) || 1;
    chRoll.forEach(d => { d.pct = (d.value / chTotal) * 100; });
    const selChOv = state.salesChannel !== "all" ? chRoll.find(d => d.key === state.salesChannel) : null;
    const chMetricLabel = useProfitCh ? "Profit" : "Net Sales";
    setText("ov-channel-top", selChOv
      ? `Aktif: ${selChOv.label} (${C.fmtPct(selChOv.pct)})`
      : (chRoll.length ? `Top: ${chRoll[0].label} (${C.fmtPct(chRoll[0].pct)})` : "Top: -"));
    setText("ov-title-channel", selChOv
      ? `${selChOv.label} Terpilih (${C.fmtMoneyCompact(selChOv.value)} ${chMetricLabel} • ${C.fmtPct(selChOv.pct)})`
      : (chRoll.length >= 2
          ? (useProfitCh
              ? `${chRoll[0].label} Paling Menguntungkan (${C.fmtMoneyCompact(chRoll[0].value)} Profit • ${C.fmtPct(chRoll[0].pct)})`
              : `${chRoll[0].label} & ${chRoll[1].label} Menopang ${C.fmtPct(chRoll[0].pct + chRoll[1].pct)} Pendapatan`)
          : (chRoll.length === 1 ? `${chRoll[0].label} Mencatat ${C.fmtMoneyCompact(chRoll[0].value)} ${chMetricLabel}` : "Tidak Ada Data Saluran")));

    C.renderTrackBars("#chart-ov-channel", chRoll, {
      leftMargin: 112,
      rightMargin: 112,
      rowH: 40,
      metricLabel: chMetricLabel,
      valueFmt: C.fmtMoneyCompact,
      rightFmt: d => `${C.fmtMoneyCompact(d.value)} (${C.fmtPct(d.pct)})`,
      activeKey: state.salesChannel === "all" ? null : state.salesChannel,
      onClick: key => toggleFilter("salesChannel", key)
    });
  }

  // ==================== PAGE 2: SALES PERFORMANCE ====================
  function renderSalesPage() {
    const sales = filterSales({});
    const salesAllCat = filterSales({ category: true });
    const ops = filterOps({});

    const gross = d3.sum(sales, d => d.gross_sales);
    const net = d3.sum(sales, d => d.net_sales);
    const profit = d3.sum(sales, d => d.profit);
    const orders = d3.sum(ops, d => d.total_orders);
    const marginPct = net > 0 ? (profit / net) * 100 : 0;
    const netRatioPct = gross > 0 ? (net / gross) * 100 : 0;

    setText("sp-kpi-gross", C.fmtMoneyCompact(gross));
    setText("sp-kpi-gross-pill", sales.length > 0 ? "Item Grain" : "-");

    setText("sp-kpi-net", C.fmtMoneyCompact(net));
    setText("sp-kpi-net-pill", `${C.fmtPct(netRatioPct)} Gross`);

    setText("sp-kpi-profit", C.fmtMoneyCompact(profit));
    setText("sp-kpi-profit-pill", `${C.fmtPct(marginPct)} Margin`);

    const hasSalesOnlyFilter = state.customerSegment !== "all" || Boolean(state.selectedCategory);
    setText("sp-kpi-orders", C.fmtInt(orders));
    setText("sp-kpi-orders-sub", hasSalesOnlyFilter ? "Semua segmen/kategori (order grain)" : "Total transaksi tercatat");
    const spOrdersPill = document.getElementById("sp-kpi-orders-pill");
    spOrdersPill.textContent = "Order Grain";
    spOrdersPill.title = "Dihitung dari fact_order_operations.csv (order grain, bebas double counting lintas kategori).";

    // 1. Tren Net Sales Bulanan + Average Line + Focus+Context Brush
    const opsMonthlyOrders = !hasSalesOnlyFilter
      ? d3.rollup(ops, v => d3.sum(v, d => d.total_orders), d => d.order_month)
      : null;
    const trendData = buildMonthlySeries(
      sales,
      d => d.net_sales,
      hasSalesOnlyFilter ? { omitOrders: true } : { orderMap: opsMonthlyOrders }
    );
    const contextTrend = buildMonthlySeries(
      filterSales({ brush: true }),
      d => d.net_sales,
      { omitOrders: true, omitProfit: true }
    );
    const avgMonthly = trendData.length ? d3.mean(trendData, d => d.value) : 0;
    const peakSp = trendData.reduce((b, c) => (c.value > b.value ? c : b), trendData[0] || null);
    setText("sp-title-trend", peakSp
      ? `Net Sales Rata-rata ${C.fmtMoneyCompact(avgMonthly)}/Bln, Tertinggi di ${peakSp.fullLabel}`
      : "Tren Net Sales Kosong");
    setText("sp-trend-sub", `${describePeriod(trendData)} • Rerata ${C.fmtMoneyCompact(avgMonthly)}/bln`);

    C.renderAreaLineChart("#chart-sp-trend", trendData, {
      height: 175,
      avgLine: avgMonthly,
      highlightQ4: true,
      metricLabel: "Net Sales",
      brushable: contextTrend.length >= 4,
      contextData: contextTrend,
      brushRange: state.brushRange,
      onBrush: onBrushSelect
    });

    // 2. Profit Berdasarkan Kategori Produk (Top 5 / Bottom 5)
    const isBottomCat = state.spCategoryRank === "bottom";
    const catProfAll = d3.rollups(
      salesAllCat,
      v => ({ profit: d3.sum(v, d => d.profit), net: d3.sum(v, d => d.net_sales) }),
      d => d.product_category
    ).map(([key, vals]) => ({
      key,
      label: key,
      value: vals.profit,
      extraRows: [{ label: "Margin", value: C.fmtPct(vals.net > 0 ? (vals.profit / vals.net) * 100 : 0) }]
    })).sort((a, b) => isBottomCat ? (a.value - b.value) : (b.value - a.value));
    const catProf = catProfAll.slice(0, 5);
    const totCatProf = d3.sum(salesAllCat, d => d.profit) || 1;
    catProf.forEach(d => { d.pct = (d.value / totCatProf) * 100; });

    setText("sp-title-category", catProf.length
      ? (isBottomCat
          ? `${catProf[0].label} Hasilkan Profit Terendah (${C.fmtMoneyCompact(catProf[0].value)})`
          : `${catProf[0].label} Hasilkan Profit Tertinggi (${C.fmtMoneyCompact(catProf[0].value)})`)
      : "Tidak Ada Data Profit Kategori");

    C.renderTrackBars("#chart-sp-category", catProf, {
      leftMargin: 154,
      rightMargin: 76,
      rowH: 34,
      metricLabel: "Profit",
      valueFmt: C.fmtMoneyCompact,
      rightFmt: d => C.fmtMoneyCompact(d.value),
      activeKey: state.selectedCategory,
      onClick: toggleCategory
    });

    // 3. Penjualan Berdasarkan Wilayah (Highlight-in-Place)
    const salesAllReg = filterSales({ region: true });
    const regSales = d3.rollups(salesAllReg, v => d3.sum(v, d => d.net_sales), d => d.region)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const regTot = d3.sum(regSales, d => d.value) || 1;
    regSales.forEach(d => { d.pct = (d.value / regTot) * 100; });
    const selRegSp = state.region !== "all" ? regSales.find(d => d.key === state.region) : null;

    setText("sp-title-region", selRegSp
      ? `${selRegSp.label} Terpilih (${C.fmtMoneyCompact(selRegSp.value)} • ${C.fmtPct(selRegSp.pct)})`
      : (regSales.length
          ? `Wilayah ${regSales[0].label} Unggul dengan ${C.fmtMoneyCompact(regSales[0].value)} (${C.fmtPct(regSales[0].pct)})`
          : "Tidak Ada Data Wilayah"));

    C.renderVerticalColumns("#chart-sp-region", regSales, {
      height: 205,
      metricLabel: "Net Sales",
      valueFmt: v => v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : C.fmtMoneyCompact(v),
      yFmt: C.fmtMoneyAxis,
      activeKey: state.region === "all" ? null : state.region,
      onClick: key => toggleFilter("region", key)
    });

    // 4. Segmen Pelanggan (Donut Highlight-in-Place + Toggle Net Sales / Profit)
    const salesAllSeg = filterSales({ segment: true });
    const useProfitSeg = state.spSegmentMetric === "profit";
    const segRoll = d3.rollups(
      salesAllSeg,
      v => ({
        net: d3.sum(v, d => d.net_sales),
        profit: d3.sum(v, d => d.profit)
      }),
      d => d.customer_segment
    ).map(([key, vals]) => ({
      key,
      label: key,
      value: useProfitSeg ? vals.profit : vals.net,
      extraRows: [
        useProfitSeg
          ? { label: "Net Sales", value: C.fmtMoneyCompact(vals.net) }
          : { label: "Profit", value: C.fmtMoneyCompact(vals.profit) },
        { label: "Margin", value: C.fmtPct(vals.net > 0 ? (vals.profit / vals.net) * 100 : 0) }
      ]
    })).sort((a, b) => b.value - a.value);
    const segTot = d3.sum(segRoll, d => d.value) || 1;
    segRoll.forEach(d => { d.pct = (d.value / segTot) * 100; });
    const topSeg = segRoll[0];
    const focusSeg = (state.customerSegment !== "all" ? segRoll.find(d => d.key === state.customerSegment) : null) || topSeg;
    const segNoun = useProfitSeg ? "Profit" : "Pendapatan";

    setText("sp-title-segment", state.customerSegment !== "all" && focusSeg
      ? `Segmen ${focusSeg.label} Terpilih (${C.fmtPct(focusSeg.pct)} ${segNoun})`
      : (topSeg
          ? `Segmen ${topSeg.label} Mendominasi ${C.fmtPct(topSeg.pct)} ${segNoun}`
          : "Tidak Ada Data Segmen"));

    C.renderDonutWithLegend("#chart-sp-segment", segRoll, {
      stacked: true,
      centerValue: focusSeg ? C.fmtPct(focusSeg.pct) : "-",
      centerSub: focusSeg ? focusSeg.label : "",
      valueFmt: C.fmtMoneyCompact,
      legendFmt: d => `${C.fmtMoneyCompact(d.value)} (${C.fmtPct(d.pct)})`,
      activeKey: state.customerSegment === "all" ? null : state.customerSegment,
      onClick: key => toggleFilter("customerSegment", key)
    });

    // 5. Saluran Penjualan (Grouped Gross vs Net Highlight-in-Place)
    const salesAllCh = filterSales({ channel: true });
    const chGrp = d3.rollups(
      salesAllCh,
      v => ({
        gross: d3.sum(v, d => d.gross_sales),
        net: d3.sum(v, d => d.net_sales),
        profit: d3.sum(v, d => d.profit)
      }),
      d => d.sales_channel
    ).map(([key, vals]) => ({ key, label: key, ...vals }))
      .sort((a, b) => b.net - a.net);

    const topCh = chGrp[0];
    const selChSp = state.salesChannel !== "all" ? chGrp.find(d => d.key === state.salesChannel) : null;
    setText("sp-title-channel", selChSp
      ? `${selChSp.label} Terpilih (${C.fmtMoneyCompact(selChSp.net)} Net dari ${C.fmtMoneyCompact(selChSp.gross)} Gross)`
      : (topCh
          ? `${topCh.label} Tertinggi (${C.fmtMoneyCompact(topCh.net)} Net dari ${C.fmtMoneyCompact(topCh.gross)} Gross)`
          : "Tidak Ada Data Saluran"));

    C.renderGroupedGrossNet("#chart-sp-channel", chGrp, {
      height: 205,
      activeKey: state.salesChannel === "all" ? null : state.salesChannel,
      onClick: key => toggleFilter("salesChannel", key)
    });

    // 5b. Relationship: Tingkat Diskon % vs Profit Margin % per Kategori
    const scatterData = d3.rollups(
      salesAllCat,
      v => ({
        gross: d3.sum(v, d => d.gross_sales),
        discount: d3.sum(v, d => d.discount_amount),
        netSales: d3.sum(v, d => d.net_sales),
        profit: d3.sum(v, d => d.profit)
      }),
      d => d.product_category
    ).map(([key, vals]) => ({
      key,
      label: key,
      discountRate: vals.gross > 0 ? (vals.discount / vals.gross) * 100 : 0,
      marginPct: vals.netSales > 0 ? (vals.profit / vals.netSales) * 100 : 0,
      netSales: vals.netSales,
      profit: vals.profit,
      discount: vals.discount
    }));

    const totGrossSc = d3.sum(scatterData, d => d.discount ? d.discount : 0);
    const sumGrossAll = d3.sum(salesAllCat, d => d.gross_sales);
    const sumNetAll = d3.sum(salesAllCat, d => d.net_sales);
    const sumProfAll = d3.sum(salesAllCat, d => d.profit);
    const avgDiscAll = sumGrossAll > 0 ? (totGrossSc / sumGrossAll) * 100 : 0;
    const avgMargAll = sumNetAll > 0 ? (sumProfAll / sumNetAll) * 100 : 0;

    const topDiscCat = [...scatterData].sort((a, b) => b.discountRate - a.discountRate)[0];
    const selScatCat = state.selectedCategory ? scatterData.find(d => d.key === state.selectedCategory) : null;
    setText("sp-scatter-badge", `${scatterData.length} Kategori`);
    setText("sp-title-scatter", selScatCat
      ? `${selScatCat.label}: Diskon ${C.fmtPct(selScatCat.discountRate, 2)} dengan Profit Margin ${C.fmtPct(selScatCat.marginPct, 1)}`
      : (topDiscCat
          ? `${topDiscCat.label} Berdiskon Tertinggi (${C.fmtPct(topDiscCat.discountRate, 2)}) dengan Margin ${C.fmtPct(topDiscCat.marginPct, 1)} vs Rerata ${C.fmtPct(avgMargAll, 1)}`
          : "Hubungan Tingkat Diskon dan Profit Margin per Kategori"));

    C.renderDiscountMarginScatter("#chart-sp-scatter", scatterData, {
      avgDiscount: avgDiscAll,
      avgMargin: avgMargAll,
      activeKey: state.selectedCategory,
      onClick: toggleCategory
    });

    // 6. Tabel Detail dari fact_sales_monthly.csv (100% bereaksi ke semua filter + brush)
    renderSalesDetailTable(sales);
  }

  function renderSalesDetailTable(preFilteredSales) {
    const sales = preFilteredSales || filterSales({});
    const rolled = d3.rollups(
      sales,
      v => {
        const total_quantity = d3.sum(v, d => d.total_quantity);
        const gross_sales = d3.sum(v, d => d.gross_sales);
        const discount_amount = d3.sum(v, d => d.discount_amount);
        const net_sales = d3.sum(v, d => d.net_sales);
        const profit = d3.sum(v, d => d.profit);
        return {
          total_quantity,
          gross_sales,
          discount_amount,
          net_sales,
          profit,
          margin_pct: net_sales > 0 ? (profit / net_sales) * 100 : 0
        };
      },
      d => `${d.product_category}|||${d.region}|||${d.sales_channel}|||${d.customer_segment}`
    ).map(([key, vals]) => {
      const [product_category, region, sales_channel, customer_segment] = key.split("|||");
      return { product_category, region, sales_channel, customer_segment, ...vals };
    });

    const q = state.spTable.search;
    const filtered = q
      ? rolled.filter(r =>
          r.product_category.toLowerCase().includes(q) ||
          r.region.toLowerCase().includes(q) ||
          r.sales_channel.toLowerCase().includes(q) ||
          r.customer_segment.toLowerCase().includes(q)
        )
      : rolled;

    const { sortCol, sortDir, pageSize } = state.spTable;
    filtered.sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (typeof va === "string") return sortDir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
      return sortDir === "asc" ? va - vb : vb - va;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (state.spTable.page > totalPages) state.spTable.page = totalPages;
    const start = (state.spTable.page - 1) * pageSize;
    const pageRows = filtered.slice(start, start + pageSize);

    const topRow = [...rolled].sort((a, b) => b.profit - a.profit)[0];
    setText("sp-title-table", topRow
      ? `Kombinasi ${topRow.product_category} • ${topRow.region} • ${topRow.sales_channel} (${topRow.customer_segment}) Raih Profit Tertinggi ${C.fmtMoneyCompact(topRow.profit)}`
      : "Rincian Profitabilitas per Kategori, Wilayah, Saluran, dan Segmen");

    const catScope = state.selectedCategory ? `Kategori: ${state.selectedCategory}` : "Semua Kategori";
    const yrScope = state.brushRange ? `${fmtYmLabel(state.brushRange[0])}–${fmtYmLabel(state.brushRange[1])}` : (state.year === "all" ? "2021–2025" : state.year);
    setText("sp-table-badge", `${catScope} • ${yrScope}`);
    document.getElementById("sp-clear-drill").hidden = !state.selectedCategory;

    document.querySelectorAll("#sp-detail-table thead th.sort-th").forEach(th => {
      th.classList.remove("sorted-asc", "sorted-desc");
      if (th.dataset.sort === sortCol) {
        th.classList.add(sortDir === "asc" ? "sorted-asc" : "sorted-desc");
        th.setAttribute("aria-sort", sortDir === "asc" ? "ascending" : "descending");
      } else {
        th.setAttribute("aria-sort", "none");
      }
    });

    const tbody = document.querySelector("#sp-detail-table tbody");
    tbody.innerHTML = "";
    if (!pageRows.length) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:#64748b;padding:24px">Tidak ada baris penjualan yang cocok dengan filter/pencarian.</td></tr>`;
    } else {
      pageRows.forEach(r => {
        const tr = document.createElement("tr");
        tr.className = `clickable-row${state.selectedCategory === r.product_category ? " row-selected" : ""}`;
        tr.title = "Klik untuk drill-down kategori ini";
        tr.setAttribute("tabindex", "0");
        tr.setAttribute("role", "button");
        tr.setAttribute("aria-label", `${r.product_category}, ${r.region}, ${r.sales_channel}, ${r.customer_segment}, profit ${C.fmtMoneyCompact(r.profit)}`);
        tr.innerHTML = `
          <td>${escHtml(r.product_category)}</td>
          <td>${escHtml(r.region)}</td>
          <td>${escHtml(r.sales_channel)}</td>
          <td>${escHtml(r.customer_segment)}</td>
          <td class="num">${C.fmtInt(r.total_quantity)}</td>
          <td class="num">${C.fmtMoneyCompact(r.gross_sales)}</td>
          <td class="num">${C.fmtMoneyCompact(r.discount_amount)}</td>
          <td class="num">${C.fmtMoneyCompact(r.net_sales)}</td>
          <td class="num"><strong>${C.fmtMoneyCompact(r.profit)}</strong></td>
          <td class="num"><span class="risk-badge ${r.margin_pct >= 45 ? "risk-low" : (r.margin_pct >= 38 ? "risk-mid" : "risk-high")}">${C.fmtPct(r.margin_pct)}</span></td>
        `;
        tr.addEventListener("click", () => toggleCategory(r.product_category));
        tr.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggleCategory(r.product_category);
          }
        });
        tbody.appendChild(tr);
      });
    }

    renderPager("sp-table-pager", filtered.length, state.spTable.page, pageSize, nextPage => {
      state.spTable.page = nextPage;
      renderSalesDetailTable();
    });
  }

  // ==================== PAGE 3: ORDER & PAYMENT ====================
  function renderOrdersPage() {
    const ops = filterOps({});
    const opsAllPm = filterOps({ payment: true });
    const opsAllOs = filterOps({ orderStatus: true });
    const opsAllPs = filterOps({ paymentStatus: true });
    const opsAllCh = filterOps({ channel: true });

    const total = d3.sum(ops, d => d.total_orders);
    const comp = d3.sum(ops.filter(d => d.order_status === "Completed"), d => d.total_orders);
    const canc = d3.sum(ops.filter(d => d.order_status === "Cancelled"), d => d.total_orders);
    const fail = d3.sum(ops.filter(d => d.payment_status === "Failed"), d => d.total_orders);

    setText("op-kpi-total", C.fmtInt(total));
    setText("op-kpi-completed", C.fmtInt(comp));
    setText("op-kpi-completed-pill", C.fmtPct(total > 0 ? comp / total * 100 : 0));
    setText("op-kpi-cancelled", C.fmtInt(canc));
    setText("op-kpi-cancelled-pill", C.fmtPct(total > 0 ? canc / total * 100 : 0));
    setText("op-kpi-failed", C.fmtInt(fail));
    setText("op-kpi-failed-pill", C.fmtPct(total > 0 ? fail / total * 100 : 0));

    // 1. Tren Pesanan Bulanan (60 bulan + Focus+Context Brush)
    const trendData = buildMonthlySeries(ops, d => d.total_orders, { omitOrders: true });
    const contextTrend = buildMonthlySeries(filterOps({ brush: true }), d => d.total_orders, { omitOrders: true, omitProfit: true });
    const peak = trendData.reduce((b, c) => (c.value > b.value ? c : b), trendData[0] || { value: 0, label: "-", fullLabel: "-" });
    setText("op-peak-badge", `Puncak: ${C.fmtInt(peak.value)} (${peak.label})`);
    setText("op-title-trend", peak.value > 0
      ? `Volume Pesanan Tertinggi Tercapai pada ${peak.fullLabel} (${C.fmtInt(peak.value)} Pesanan)`
      : "Tren Volume Pesanan Kosong");
    setText("op-trend-sub", describePeriod(trendData));

    C.renderAreaLineChart("#chart-op-trend", trendData, {
      height: 175,
      highlightQ4: true,
      metricLabel: "Pesanan",
      yFmt: C.fmtInt,
      tooltipValFmt: C.fmtInt,
      brushable: contextTrend.length >= 4,
      contextData: contextTrend,
      brushRange: state.brushRange,
      onBrush: onBrushSelect
    });

    // 2. Status Pesanan Donut (Single-pass Map + Cross-filtering)
    const osOrder = ["Completed", "Returned", "Pending", "Cancelled"];
    const osColors = { Completed: "#B3D2E3", Returned: "#E5B060", Pending: "#DCE7EE", Cancelled: "#4F6575" };
    const osCounts = new Map();
    let osTotRaw = 0;
    opsAllOs.forEach(d => {
      osTotRaw += d.total_orders;
      osCounts.set(d.order_status, (osCounts.get(d.order_status) || 0) + d.total_orders);
    });
    const osTot = osTotRaw || 1;
    const osRoll = osOrder.map(st => {
      const value = osCounts.get(st) || 0;
      return { key: st, label: st, value, pct: value / osTot * 100, color: osColors[st] };
    });
    const focusOs = (state.selectedOrderStatus ? osRoll.find(d => d.key === state.selectedOrderStatus) : null) || osRoll[0];

    setText("op-title-order-status", state.selectedOrderStatus && focusOs
      ? `Status ${focusOs.label} Terpilih (${C.fmtInt(focusOs.value)} • ${C.fmtPct(focusOs.pct)})`
      : `${C.fmtPct(osRoll[0].pct)} Pesanan Selesai, ${C.fmtPct(osRoll[3].pct)} Dibatalkan`);
    C.renderDonutWithLegend("#chart-op-order-status", osRoll, {
      stacked: true,
      centerValue: focusOs ? C.fmtPct(focusOs.pct) : "-",
      centerSub: focusOs ? focusOs.label : "Completed",
      valueFmt: C.fmtInt,
      activeKey: state.selectedOrderStatus,
      onClick: toggleOrderStatus
    });

    // 3. Status Pembayaran Donut (Single-pass Map + Cross-filtering)
    const psOrder = ["Paid", "Pending", "Failed", "Refunded"];
    const psColors = { Paid: "#B3D2E3", Pending: "#DCE7EE", Failed: "#4F6575", Refunded: "#E5B060" };
    const psCounts = new Map();
    let psTotRaw = 0;
    opsAllPs.forEach(d => {
      psTotRaw += d.total_orders;
      psCounts.set(d.payment_status, (psCounts.get(d.payment_status) || 0) + d.total_orders);
    });
    const psTot = psTotRaw || 1;
    const psRoll = psOrder.map(st => {
      const value = psCounts.get(st) || 0;
      return { key: st, label: st, value, pct: value / psTot * 100, color: psColors[st] };
    });
    const focusPs = (state.selectedPaymentStatus ? psRoll.find(d => d.key === state.selectedPaymentStatus) : null) || psRoll[0];

    setText("op-title-payment-status", state.selectedPaymentStatus && focusPs
      ? `Pembayaran ${focusPs.label} Terpilih (${C.fmtInt(focusPs.value)} • ${C.fmtPct(focusPs.pct)})`
      : `Otorisasi Paid ${C.fmtPct(psRoll[0].pct)} vs Gagal Bayar ${C.fmtPct(psRoll[2].pct)}`);
    C.renderDonutWithLegend("#chart-op-payment-status", psRoll, {
      stacked: true,
      centerValue: focusPs ? C.fmtPct(focusPs.pct) : "-",
      centerSub: focusPs ? focusPs.label : "Paid",
      valueFmt: C.fmtInt,
      activeKey: state.selectedPaymentStatus,
      onClick: togglePaymentStatus
    });

    // 4. Pesanan Berdasarkan Metode Pembayaran (Single-pass Map)
    const pmMap = new Map();
    let totAllPmRaw = 0;
    opsAllPm.forEach(d => {
      totAllPmRaw += d.total_orders;
      let acc = pmMap.get(d.payment_method);
      if (!acc) {
        acc = { value: 0, failed: 0, cancelled: 0 };
        pmMap.set(d.payment_method, acc);
      }
      acc.value += d.total_orders;
      if (d.payment_status === "Failed") acc.failed += d.total_orders;
      if (d.order_status === "Cancelled") acc.cancelled += d.total_orders;
    });
    const totAllPm = totAllPmRaw || 1;
    const pmRoll = Array.from(pmMap.entries()).map(([key, vals]) => {
      const failRate = vals.value > 0 ? (vals.failed / vals.value) * 100 : 0;
      const cancelRate = vals.value > 0 ? (vals.cancelled / vals.value) * 100 : 0;
      return {
        key,
        label: key,
        value: vals.value,
        pct: (vals.value / totAllPm) * 100,
        failRate,
        cancelRate,
        extraRows: [
          { label: "Gagal Bayar", value: `${C.fmtInt(vals.failed)} (${C.fmtPct(failRate, 2)})` },
          { label: "Dibatalkan", value: `${C.fmtInt(vals.cancelled)} (${C.fmtPct(cancelRate, 2)})` }
        ]
      };
    }).sort((a, b) => b.value - a.value);

    const highestFailPm = [...pmRoll].sort((a, b) => b.failRate - a.failRate)[0];
    setText("op-title-payment-method", pmRoll.length && highestFailPm
      ? `${pmRoll[0].label} Terbanyak Dipakai; ${highestFailPm.label} Gagal Tertinggi (${C.fmtPct(highestFailPm.failRate, 2)})`
      : "Tidak Ada Data Metode Pembayaran");

    C.renderTrackBars("#chart-op-payment-method", pmRoll, {
      leftMargin: 132,
      rightMargin: 72,
      rowH: 27,
      metricLabel: "Pesanan",
      valueFmt: C.fmtInt,
      rightFmt: d => C.fmtInt(d.value),
      activeKey: state.selectedPaymentMethod,
      onClick: togglePaymentMethod
    });

    // 5. Status Pesanan Berdasarkan Saluran Penjualan (Single-pass Map)
    const chStatusMap = new Map();
    opsAllCh.forEach(d => {
      let acc = chStatusMap.get(d.sales_channel);
      if (!acc) {
        acc = { total: 0, byStatus: new Map() };
        chStatusMap.set(d.sales_channel, acc);
      }
      acc.total += d.total_orders;
      acc.byStatus.set(d.order_status, (acc.byStatus.get(d.order_status) || 0) + d.total_orders);
    });
    const chStacked = Array.from(chStatusMap.entries()).map(([ch, acc]) => ({
      key: ch,
      label: ch,
      total: acc.total,
      parts: osOrder.map(st => {
        const cnt = acc.byStatus.get(st) || 0;
        return { status: st, count: cnt, pct: acc.total > 0 ? cnt / acc.total * 100 : 0 };
      })
    })).sort((a, b) => b.total - a.total);

    const selChOp = state.salesChannel !== "all" ? chStacked.find(d => d.key === state.salesChannel) : null;
    setText("op-title-channel-stacked", selChOp
      ? `${selChOp.label} Terpilih (${C.fmtInt(selChOp.total)} Pesanan)`
      : (chStacked.length
          ? `${chStacked[0].label} Paling Padat (${C.fmtInt(chStacked[0].total)} Pesanan)`
          : "Tidak Ada Data Saluran"));

    C.renderStackedChannelStatus("#chart-op-channel-stacked", chStacked, {
      activeKey: state.salesChannel === "all" ? null : state.salesChannel,
      onClick: key => toggleFilter("salesChannel", key)
    });

    // 6. D3 Heatmap: Sales Channel x Payment Method (Single-pass Map aggregation)
    const opsForHeatmap = filterOps({ channel: true, payment: true, orderStatus: true, paymentStatus: true });
    const hmMap = new Map();
    const hmChannelSet = new Set();
    opsForHeatmap.forEach(d => {
      hmChannelSet.add(d.sales_channel);
      const cellKey = `${d.sales_channel}|||${d.payment_method}`;
      let acc = hmMap.get(cellKey);
      if (!acc) {
        acc = { total: 0, failed: 0, cancelled: 0 };
        hmMap.set(cellKey, acc);
      }
      acc.total += d.total_orders;
      if (d.payment_status === "Failed") acc.failed += d.total_orders;
      if (d.order_status === "Cancelled") acc.cancelled += d.total_orders;
    });
    const hmChannels = Array.from(hmChannelSet).sort();
    const hmMethods = pmRoll.map(d => d.key);
    const hmData = [];
    hmChannels.forEach(ch => {
      hmMethods.forEach(pm => {
        const acc = hmMap.get(`${ch}|||${pm}`) || { total: 0, failed: 0, cancelled: 0 };
        hmData.push({
          channel: ch,
          method: pm,
          total: acc.total,
          failed: acc.failed,
          cancelled: acc.cancelled,
          failRate: acc.total > 0 ? (acc.failed / acc.total) * 100 : 0,
          cancelRate: acc.total > 0 ? (acc.cancelled / acc.total) * 100 : 0
        });
      });
    });

    const worstCell = [...hmData].filter(d => d.total > 0).sort((a, b) => b.failRate - a.failRate)[0];
    setText("op-heatmap-badge", worstCell
      ? `Risiko Tertinggi: ${worstCell.channel} × ${worstCell.method} (${C.fmtPct(worstCell.failRate, 2)})`
      : "Risiko Tertinggi: -");
    setText("op-title-heatmap", worstCell
      ? `Kombinasi ${worstCell.channel} × ${worstCell.method} Mencatat Gagal Bayar Tertinggi (${C.fmtPct(worstCell.failRate, 2)})`
      : "Peta Risiko Kegagalan Pembayaran per Saluran & Metode Bayar");

    C.renderChannelPaymentHeatmap("#chart-op-heatmap", hmData, {
      channels: hmChannels,
      methods: hmMethods,
      activeChannel: state.salesChannel === "all" ? null : state.salesChannel,
      activeMethod: state.selectedPaymentMethod,
      onClick: (ch, pm) => {
        const already = state.salesChannel === ch && state.selectedPaymentMethod === pm;
        if (already) {
          state.salesChannel = "all";
          state.selectedPaymentMethod = null;
        } else {
          state.salesChannel = ch;
          state.selectedPaymentMethod = pm;
        }
        syncFilterInputs();
        renderDashboard();
      }
    });
  }

  // ==================== PAGE 4: PRODUCT RETURNS ====================
  function renderReturnsPage() {
    const ops = filterOps({});
    const opsNoYear = filterOps({ year: true, brush: true });

    const monthsCov = Math.max(1, new Set(ops.map(d => d.order_month)).size);
    const yearsFactor = monthsCov / 12;

    // Order-grain totals from fact_order_operations.csv
    const totalAllOrders = d3.sum(ops, d => d.total_orders);
    const totalRetOrders = d3.sum(ops.filter(d => d.order_status === "Returned"), d => d.total_orders);
    const avgRetPerYear = Math.round(totalRetOrders / yearsFactor);
    const retRatePct = totalAllOrders > 0 ? (totalRetOrders / totalAllOrders) * 100 : 0;

    // Unit-grain (total_quantity) from fact_product_returns.csv -> 100% aditif & konsisten antara pusat donut & potongan!
    const retAllCat = filterReturns(true, { category: true, sub: true });
    const retForSub = filterReturns(true, { sub: true });
    const retForReason = filterReturns(true, { reason: true });

    const catRoll = d3.rollups(
      retAllCat,
      v => ({ qty: d3.sum(v, d => d.total_quantity), net: d3.sum(v, d => d.net_sales) }),
      d => d.product_category
    ).map(([key, vals]) => ({
      key,
      label: key,
      value: vals.qty,
      extraRows: [{ label: "Nilai Retur", value: C.fmtMoneyCompact(vals.net) }]
    })).sort((a, b) => b.value - a.value);

    const catQtyTot = d3.sum(catRoll, d => d.value);
    const catDenom = catQtyTot || 1;
    catRoll.forEach(d => { d.pct = (d.value / catDenom) * 100; });

    const reasonRoll = d3.rollups(retForReason, v => d3.sum(v, d => d.total_quantity), d => d.return_reason)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const reasonTot = d3.sum(reasonRoll, d => d.value) || 1;
    reasonRoll.forEach(d => { d.pct = (d.value / reasonTot) * 100; });

    const topCat = catRoll[0] || { label: "-", pct: 0, value: 0 };
    const topReason = reasonRoll[0] || { label: "-", pct: 0, value: 0 };
    const hasNonGlobalFilter = state.region !== "all" || state.salesChannel !== "all" || state.customerSegment !== "all";
    const showGlobalWarning = !raw.hasReturnDims && hasNonGlobalFilter;

    setText("pr-kpi-total", C.fmtInt(totalRetOrders));
    setText("pr-kpi-rate", `${C.fmtPct(retRatePct)} Rate`);

    const isBrushPr = Boolean(state.brushRange);
    const isSingleYearPr = !isBrushPr && state.year !== "all";
    if (isBrushPr) {
      setText("pr-kpi-avg-lbl", "Laju Retur Disetahunkan");
      setText("pr-kpi-avg", C.fmtInt(avgRetPerYear));
      setText("pr-kpi-years", `${monthsCov} Bln (Annualized)`);
    } else if (isSingleYearPr) {
      setText("pr-kpi-avg-lbl", `Returned Orders (${state.year})`);
      setText("pr-kpi-avg", C.fmtInt(totalRetOrders));
      setText("pr-kpi-years", state.year);
    } else {
      setText("pr-kpi-avg-lbl", "Average Returned Orders per Year");
      setText("pr-kpi-avg", C.fmtInt(avgRetPerYear));
      setText("pr-kpi-years", `${yearsFactor.toFixed(yearsFactor % 1 === 0 ? 0 : 1)} Tahun`);
    }
    const prAvgEl = document.getElementById("pr-kpi-avg");
    if (prAvgEl) {
      prAvgEl.title = isBrushPr
        ? `Laju disetahunkan dari ${C.fmtInt(totalRetOrders)} pesanan retur dalam ${monthsCov} bulan terpilih`
        : "";
    }

    setText("pr-kpi-top-cat", topCat.label);
    setText("pr-kpi-top-cat-pct", C.fmtPct(topCat.pct));
    document.getElementById("pr-kpi-top-cat-scope").hidden = !showGlobalWarning;

    setText("pr-kpi-top-reason", topReason.label);
    setText("pr-kpi-top-reason-pct", C.fmtPct(topReason.pct));
    document.getElementById("pr-kpi-top-reason-scope").hidden = !showGlobalWarning;

    // Pilihan 3A: badge kecil Global + tooltip muncul HANYA saat filter Wilayah/Saluran/Segmen aktif & CSV belum punya dimensi tsb
    const catBadgeEl = document.getElementById("pr-cat-badge");
    const reasonBadgeEl = document.getElementById("pr-reason-badge");
    const globalTip = "Data produk & alasan retur berdimensi global (belum dipisah per Wilayah/Saluran/Segmen).";
    if (showGlobalWarning) {
      catBadgeEl.textContent = "Global";
      catBadgeEl.title = globalTip;
      catBadgeEl.className = "card-badge pill-amber";
      reasonBadgeEl.textContent = "Global";
      reasonBadgeEl.title = globalTip;
      reasonBadgeEl.className = "card-badge pill-amber";
    } else {
      catBadgeEl.textContent = `${C.fmtInt(catQtyTot)} Unit`;
      catBadgeEl.title = "Total unit produk retur";
      catBadgeEl.className = "card-badge pill-cream";
      reasonBadgeEl.textContent = state.selectedSubcategory || state.selectedCategory || "Unit Retur";
      reasonBadgeEl.title = "";
      reasonBadgeEl.className = "card-badge pill-slate";
    }

    // 1. Jumlah Pengembalian Berdasarkan Tahun (Order Grain dari fact_order_operations)
    const yearlyRoll = d3.rollups(
      opsNoYear.filter(d => d.order_status === "Returned"),
      v => d3.sum(v, d => d.total_orders),
      d => d.year
    ).map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const yrTot = d3.sum(yearlyRoll, d => d.value) || 1;
    yearlyRoll.forEach(d => { d.pct = (d.value / yrTot) * 100; });
    const avgYrBar = yearlyRoll.length ? Math.round(yrTot / yearlyRoll.length) : 0;

    const firstYr = yearlyRoll[0];
    const lastYr = yearlyRoll[yearlyRoll.length - 1];
    setText("pr-title-yearly", (firstYr && lastYr && yearlyRoll.length > 1)
      ? `Pesanan Retur ${lastYr.value >= firstYr.value ? "Naik" : "Turun"} dari ${C.fmtInt(firstYr.value)} (${firstYr.label}) ke ${C.fmtInt(lastYr.value)} (${lastYr.label})`
      : "Tren Tahunan Pesanan Retur (Order Grain)");
    setText("pr-yearly-badge", `Avg: ${C.fmtInt(avgYrBar)}`);

    C.renderVerticalColumns("#chart-pr-yearly", yearlyRoll, {
      height: 195,
      avgLine: avgYrBar,
      metricLabel: "Pesanan Retur",
      valueFmt: C.fmtInt,
      yFmt: C.fmtInt,
      colors: ["#DCE7EE", "#DCE7EE", "#B3D2E3", "#B3D2E3", "#4F6575"],
      activeKey: state.year === "all" ? null : state.year,
      onClick: key => {
        state.year = state.year === key ? "all" : key;
        state.brushRange = null;
        state.prTable.page = 1;
        syncFilterInputs();
        renderDashboard();
      }
    });

    // 2. Pengembalian Berdasarkan Kategori Produk (100% UNIT GRAIN + Drill-Down "Lainnya" -> Track Bar)
    const top4Cat = catRoll.slice(0, 4);
    const otherSlicePr = catRoll.slice(4);
    const otherRet = d3.sum(otherSlicePr, d => d.value);
    const isDrilledPr = state.drillOtherPr && otherSlicePr.length > 0;

    document.getElementById("pr-cat-back").hidden = !isDrilledPr;

    const donutRetCat = [
      ...top4Cat,
      ...(otherRet > 0
        ? [{
            key: "Lainnya",
            label: `Lainnya (${otherSlicePr.length} Kat.)`,
            value: otherRet,
            pct: (otherRet / catDenom) * 100
          }]
        : [])
    ];

    const selectedInOtherPr = isDrilledPr && state.selectedCategory
      ? otherSlicePr.find(c => c.key === state.selectedCategory)
      : null;

    if (isDrilledPr) {
      setText("pr-title-category", selectedInOtherPr
        ? `${selectedInOtherPr.label} Catat ${C.fmtInt(selectedInOtherPr.value)} Unit Retur (${C.fmtPct(selectedInOtherPr.pct)})`
        : `Rincian ${otherSlicePr.length} Kategori Lainnya — ${otherSlicePr[0].label} Teratas (${C.fmtInt(otherSlicePr[0].value)} Unit)`);
      C.renderTrackBars("#chart-pr-category", otherSlicePr, {
        leftMargin: 156,
        rightMargin: 96,
        rowH: 22,
        height: 255,
        metricLabel: "Unit Retur",
        valueFmt: C.fmtInt,
        rightFmt: d => `${C.fmtInt(d.value)} (${C.fmtPct(d.pct)})`,
        activeKey: state.selectedCategory,
        onClick: toggleCategory
      });
    } else {
      setText("pr-title-category", topCat.value > 0
        ? `${topCat.label} Teratas (${C.fmtInt(topCat.value)} dari ${C.fmtInt(catQtyTot)} Unit Retur)`
        : "Tidak Ada Data Kategori Retur");
      C.renderDonutWithLegend("#chart-pr-category", donutRetCat, {
        centerValue: C.fmtInt(catQtyTot),
        centerSub: "Unit Retur",
        valueFmt: C.fmtInt,
        legendFmt: d => `${C.fmtInt(d.value)} (${C.fmtPct(d.pct)})`,
        activeKey: state.selectedCategory,
        onClick: key => {
          if (key === "Lainnya") {
            state.drillOtherPr = true;
            renderDashboard();
          } else {
            toggleCategory(key);
          }
        }
      });
    }

    // 3. Rincian Retur: Subkategori | Pemasok | Merek (1 kartu bertab agar selaras layout 2 bar chart)
    const breakdownBadge = document.getElementById("pr-breakdown-badge");
    if (state.prBarMode === "subcategory") {
      const subRoll = d3.rollups(
        retForSub,
        v => ({ qty: d3.sum(v, d => d.total_quantity), net: d3.sum(v, d => d.net_sales) }),
        d => d.product_subcategory
      ).map(([key, vals]) => ({
        key,
        label: key,
        value: vals.qty,
        extraRows: [{ label: "Nilai Retur", value: C.fmtMoneyCompact(vals.net) }]
      })).sort((a, b) => b.value - a.value).slice(0, 5);
      const subTot = d3.sum(retForSub, d => d.total_quantity) || 1;
      subRoll.forEach(d => { d.pct = (d.value / subTot) * 100; });

      setText("pr-title-breakdown", subRoll.length
        ? `${subRoll[0].label} Paling Banyak Diretur (${C.fmtInt(subRoll[0].value)} Unit)`
        : "Tidak Ada Data Subkategori Retur");
      breakdownBadge.textContent = showGlobalWarning ? "Global" : (state.selectedCategory ? state.selectedCategory : "Top 5");
      breakdownBadge.title = showGlobalWarning ? globalTip : "";
      breakdownBadge.className = `card-badge ${showGlobalWarning ? "pill-amber" : "pill-slate"}`;

      C.renderTrackBars("#chart-pr-breakdown", subRoll, {
        leftMargin: 145,
        rightMargin: 64,
        rowH: 34,
        metricLabel: "Unit Retur",
        valueFmt: C.fmtInt,
        rightFmt: d => C.fmtInt(d.value),
        activeKey: state.selectedSubcategory,
        onClick: toggleSubcategory
      });
    } else {
      const isSupplier = state.prBarMode === "supplier";
      const dimField = isSupplier ? "supplier" : "brand";
      const activeDimVal = isSupplier ? state.selectedSupplier : state.selectedBrand;
      const yrsSup = getCoveredYearsSet();
      const retForSupBrand = raw.returnsSupplierBrand.filter(d => {
        if (yrsSup && !yrsSup.has(d.year)) return false;
        if (state.region !== "all" && d.region !== state.region) return false;
        if (state.salesChannel !== "all" && d.sales_channel !== state.salesChannel) return false;
        if (state.customerSegment !== "all" && d.customer_segment !== state.customerSegment) return false;
        if (isSupplier && state.selectedBrand && d.brand !== state.selectedBrand) return false;
        if (!isSupplier && state.selectedSupplier && d.supplier !== state.selectedSupplier) return false;
        return true;
      });
      if (raw.hasReturnSupplierBrand) {
        const hasCatSubReason = Boolean(state.selectedCategory || state.selectedSubcategory || state.selectedReturnReason);
        const dimRollAll = d3.rollups(
          retForSupBrand.filter(d => d[dimField]),
          v => ({ qty: d3.sum(v, d => d.total_quantity), net: d3.sum(v, d => d.net_sales) }),
          d => d[dimField]
        ).map(([key, vals]) => ({
          key,
          label: key,
          value: vals.qty,
          extraRows: [{ label: "Nilai Retur", value: C.fmtMoneyCompact(vals.net) }]
        })).sort((a, b) => b.value - a.value);
        const dimTot = d3.sum(retForSupBrand, d => d.total_quantity) || 1;
        dimRollAll.forEach(d => { d.pct = (d.value / dimTot) * 100; });
        const dimRoll = dimRollAll.slice(0, 5);
        if (activeDimVal && !dimRoll.some(d => d.key === activeDimVal)) {
          const foundSel = dimRollAll.find(d => d.key === activeDimVal);
          if (foundSel) dimRoll[dimRoll.length - 1] = foundSel;
        }
        const selDim = activeDimVal ? dimRoll.find(d => d.key === activeDimVal) : null;

        setText("pr-title-breakdown", selDim
          ? `${selDim.label} Terpilih (${C.fmtInt(selDim.value)} Unit • ${C.fmtPct(selDim.pct)})`
          : (dimRoll.length
              ? (isSupplier
                  ? `${dimRoll[0].label} Paling Banyak Diretur (${C.fmtInt(dimRoll[0].value)} Unit)`
                  : `Merek ${dimRoll[0].label} Mencatat Retur Tertinggi (${C.fmtInt(dimRoll[0].value)} Unit)`)
              : (isSupplier ? "Tidak Ada Data Pemasok Retur" : "Tidak Ada Data Merek Retur")));
        breakdownBadge.textContent = hasCatSubReason ? `Top ${dimRoll.length} • Semua Kategori` : `Top ${dimRoll.length}`;
        breakdownBadge.className = `card-badge ${hasCatSubReason ? "pill-amber" : "pill-slate"}`;
        breakdownBadge.title = hasCatSubReason
          ? "Mencakup seluruh kategori (tidak difilter oleh kategori/subkategori/alasan retur)."
          : "Klik batang untuk filter silang.";

        C.renderTrackBars("#chart-pr-breakdown", dimRoll, {
          leftMargin: isSupplier ? 150 : 140,
          rightMargin: 96,
          rowH: 34,
          metricLabel: "Unit Retur",
          valueFmt: C.fmtInt,
          rightFmt: d => `${C.fmtInt(d.value)} (${C.fmtPct(d.pct)})`,
          activeKey: activeDimVal,
          onClick: isSupplier ? toggleSupplier : toggleBrand
        });
      } else {
        setText("pr-title-breakdown", isSupplier
          ? "Top Pemasok (Supplier) dengan Unit Retur Tertinggi"
          : "Top Merek (Brand) dengan Unit Retur Tertinggi");
        breakdownBadge.textContent = "Perlu Re-run ETL";
        breakdownBadge.className = "card-badge pill-slate";
        document.getElementById("chart-pr-breakdown").innerHTML = `<div class="chart-empty">Data <code>supplier</code> &amp; <code>brand</code> belum tersedia. Jalankan ulang ETL (<code>etl/03_star_schema_export.py</code>).</div>`;
      }
    }

    // 4. Distribusi Alasan Pengembalian (Unit Grain, klik untuk filter)
    setText("pr-title-reason", reasonRoll.length
      ? `${topReason.label} Mendominasi Unit Retur (${C.fmtPct(topReason.pct)})`
      : "Tidak Ada Data Alasan Retur");

    C.renderTrackBars("#chart-pr-reason", reasonRoll, {
      leftMargin: 168,
      rightMargin: 102,
      rowH: 25,
      metricLabel: "Unit Retur",
      valueFmt: C.fmtInt,
      rightFmt: d => `${C.fmtInt(d.value)} (${C.fmtPct(d.pct)})`,
      activeKey: state.selectedReturnReason,
      onClick: toggleReturnReason
    });

    // 6. Tabel Diagnostik Retur (dari fact_product_returns.csv + dim_products.csv)
    renderReturnsDiagnosticTable();
  }

  function renderReturnsDiagnosticTable() {
    const allStatusRows = filterReturns(false, { reason: true });
    const mode = state.prTable.mode;

    let rows;
    if (mode === "category") {
      rows = d3.rollups(
        allStatusRows,
        v => {
          const total_qty = d3.sum(v, d => d.total_quantity);
          const retRows = v.filter(x => x.order_status === "Returned" && x.return_reason !== "No Return");
          const returned_qty = d3.sum(retRows, d => d.total_quantity);
          const returned_net = d3.sum(retRows, d => d.net_sales);
          const reasons = d3.rollups(retRows, x => d3.sum(x, k => k.total_quantity), x => x.return_reason)
            .sort((a, b) => b[1] - a[1]);
          return {
            product_category: v[0].product_category,
            subcat_count: new Set(v.map(x => x.product_subcategory)).size,
            total_qty,
            returned_qty,
            return_rate_pct: total_qty > 0 ? (returned_qty / total_qty) * 100 : 0,
            returned_net,
            top_return_reason: reasons[0] ? reasons[0][0] : "-"
          };
        },
        d => d.product_category
      ).map(([, vals]) => vals);
    } else {
      rows = d3.rollups(
        allStatusRows,
        v => {
          const total_qty = d3.sum(v, d => d.total_quantity);
          const retRows = v.filter(x => x.order_status === "Returned" && x.return_reason !== "No Return");
          const returned_qty = d3.sum(retRows, d => d.total_quantity);
          const returned_net = d3.sum(retRows, d => d.net_sales);
          const reasons = d3.rollups(retRows, x => d3.sum(x, k => k.total_quantity), x => x.return_reason)
            .sort((a, b) => b[1] - a[1]);
          const supSet = raw.suppliersBySub.get(`${v[0].product_category}|||${v[0].product_subcategory}`);
          const supList = supSet ? Array.from(supSet).sort() : [];
          const suppliers_text = supList.length > 2 ? `${supList.slice(0, 2).join(", ")} (+${supList.length - 2})` : (supList.join(", ") || "-");
          return {
            product_category: v[0].product_category,
            product_subcategory: v[0].product_subcategory,
            total_qty,
            returned_qty,
            return_rate_pct: total_qty > 0 ? (returned_qty / total_qty) * 100 : 0,
            returned_net,
            top_return_reason: reasons[0] ? reasons[0][0] : "-",
            suppliers_text
          };
        },
        d => `${d.product_category}|||${d.product_subcategory}`
      ).map(([, vals]) => vals);
    }

    const q = state.prTable.search;
    const filtered = q
      ? rows.filter(r => Object.values(r).some(v => String(v).toLowerCase().includes(q)))
      : rows;

    const { sortCol, sortDir, pageSize } = state.prTable;
    filtered.sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (typeof va === "string") return sortDir === "asc" ? va.localeCompare(vb) : vb.localeCompare(va);
      return sortDir === "asc" ? va - vb : vb - va;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (state.prTable.page > totalPages) state.prTable.page = totalPages;
    const start = (state.prTable.page - 1) * pageSize;
    const pageRows = filtered.slice(start, start + pageSize);

    const topRow = [...rows].sort((a, b) => b.returned_qty - a.returned_qty)[0];
    if (mode === "category") {
      setText("pr-title-table", topRow
        ? `Kategori ${topRow.product_category} Catat Unit Retur Tertinggi (${C.fmtInt(topRow.returned_qty)} Unit • ${C.fmtPct(topRow.return_rate_pct, 2)})`
        : "Ringkasan Diagnostik Retur per Kategori");
    } else {
      setText("pr-title-table", topRow
        ? `Subkategori ${topRow.product_subcategory} (${topRow.product_category}) Catat Retur Tertinggi (${C.fmtInt(topRow.returned_qty)} Unit)`
        : "Diagnostik Retur per Subkategori Produk");
    }

    const catParts = [];
    catParts.push(state.selectedSubcategory
      ? `${state.selectedCategory || "Semua"} › ${state.selectedSubcategory}`
      : (state.selectedCategory || "Semua Kategori"));
    if (state.selectedSupplier) catParts.push(`Pemasok: ${state.selectedSupplier}`);
    if (state.selectedBrand) catParts.push(`Merek: ${state.selectedBrand}`);
    const catScope = catParts.join(" • ");
    const yrScope = state.brushRange ? `${state.brushRange[0].slice(0, 4)}–${state.brushRange[1].slice(0, 4)}` : (state.year === "all" ? "2021–2025" : state.year);
    const hasNonGlobal = state.region !== "all" || state.salesChannel !== "all" || state.customerSegment !== "all";
    const showGlobalBadge = !raw.hasReturnDims && hasNonGlobal;
    const tblBadge = document.getElementById("pr-table-badge");
    tblBadge.textContent = showGlobalBadge ? `${catScope} • ${yrScope} • Global` : `${catScope} • ${yrScope}`;
    tblBadge.className = `card-badge ${showGlobalBadge ? "pill-amber" : "pill-slate"}`;

    const cols = mode === "category"
      ? [
          { key: "product_category", label: "Kategori", num: false },
          { key: "subcat_count", label: "Subkategori", num: true },
          { key: "total_qty", label: "Unit Terjual", num: true },
          { key: "returned_qty", label: "Unit Retur", num: true },
          { key: "return_rate_pct", label: "Rasio Retur %", num: true },
          { key: "returned_net", label: "Nilai Retur", num: true },
          { key: "top_return_reason", label: "Alasan Utama", num: false }
        ]
      : [
          { key: "product_category", label: "Kategori", num: false },
          { key: "product_subcategory", label: "Subkategori", num: false },
          { key: "total_qty", label: "Unit Terjual", num: true },
          { key: "returned_qty", label: "Unit Retur", num: true },
          { key: "return_rate_pct", label: "Rasio Retur %", num: true },
          { key: "returned_net", label: "Nilai Retur", num: true },
          { key: "top_return_reason", label: "Alasan Utama", num: false },
          { key: "suppliers_text", label: "Pemasok Terkait (Katalog)", num: false }
        ];

    const thead = document.querySelector("#pr-detail-table thead");
    thead.innerHTML = "";
    const hdrTr = document.createElement("tr");
    cols.forEach(col => {
      const th = document.createElement("th");
      const isSorted = sortCol === col.key;
      th.className = `sort-th${col.num ? " num" : ""}${isSorted ? (sortDir === "asc" ? " sorted-asc" : " sorted-desc") : ""}`;
      th.textContent = col.label;
      th.setAttribute("tabindex", "0");
      th.setAttribute("role", "button");
      th.setAttribute("aria-sort", isSorted ? (sortDir === "asc" ? "ascending" : "descending") : "none");
      const doPrSort = () => {
        if (state.prTable.sortCol === col.key) {
          state.prTable.sortDir = state.prTable.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.prTable.sortCol = col.key;
          state.prTable.sortDir = col.num ? "desc" : "asc";
        }
        state.prTable.page = 1;
        renderReturnsDiagnosticTable();
      };
      th.addEventListener("click", doPrSort);
      th.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          doPrSort();
        }
      });
      hdrTr.appendChild(th);
    });
    thead.appendChild(hdrTr);

    const tbody = document.querySelector("#pr-detail-table tbody");
    tbody.innerHTML = "";
    if (!pageRows.length) {
      tbody.innerHTML = `<tr><td colspan="${cols.length}" style="text-align:center;color:#64748b;padding:24px">Tidak ada data diagnostik yang cocok.</td></tr>`;
    } else {
      pageRows.forEach(r => {
        const tr = document.createElement("tr");
        tr.className = "clickable-row";
        tr.title = mode === "category" ? "Klik untuk drill-down kategori ini" : "Klik untuk menyaring subkategori ini";
        tr.setAttribute("tabindex", "0");
        tr.setAttribute("role", "button");
        const onRowSelect = () => {
          if (mode === "category") toggleCategory(r.product_category);
          else toggleSubcategory(r.product_subcategory);
        };
        tr.addEventListener("click", onRowSelect);
        tr.addEventListener("keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onRowSelect();
          }
        });
        cols.forEach(col => {
          const td = document.createElement("td");
          if (col.num) td.className = "num";
          const val = r[col.key];
          if (col.key === "return_rate_pct") {
            const cls = val >= 7.5 ? "risk-high" : (val >= 6.0 ? "risk-mid" : "risk-low");
            td.innerHTML = `<span class="risk-badge ${cls}">${C.fmtPct(val, 2)}</span>`;
          } else if (col.key === "returned_net") {
            td.textContent = C.fmtMoneyCompact(val);
          } else if (col.key === "returned_qty") {
            td.innerHTML = `<strong>${C.fmtInt(val)}</strong>`;
          } else if (col.num) {
            td.textContent = C.fmtInt(val);
          } else {
            td.textContent = val;
          }
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
    }

    renderPager("pr-table-pager", filtered.length, state.prTable.page, pageSize, nextPage => {
      state.prTable.page = nextPage;
      renderReturnsDiagnosticTable();
    });
  }

  function renderPager(targetId, totalRows, curPage, pageSize, onPage) {
    const el = document.getElementById(targetId);
    if (!el) return;
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const startIdx = totalRows ? (curPage - 1) * pageSize + 1 : 0;
    const endIdx = Math.min(totalRows, curPage * pageSize);

    el.innerHTML = `
      <span>Menampilkan ${C.fmtInt(startIdx)}–${C.fmtInt(endIdx)} dari ${C.fmtInt(totalRows)} entri</span>
      <div class="pager-btns">
        <button type="button" class="pager-btn" data-act="prev" ${curPage <= 1 ? "disabled" : ""}>‹ Sebelumnya</button>
        <span>Hal ${curPage} / ${totalPages}</span>
        <button type="button" class="pager-btn" data-act="next" ${curPage >= totalPages ? "disabled" : ""}>Berikutnya ›</button>
      </div>
    `;
    el.querySelector('[data-act="prev"]').addEventListener("click", () => {
      if (curPage > 1) onPage(curPage - 1);
    });
    el.querySelector('[data-act="next"]').addEventListener("click", () => {
      if (curPage < totalPages) onPage(curPage + 1);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
