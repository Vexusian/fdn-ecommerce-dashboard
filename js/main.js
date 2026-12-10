/**
 * State Engine, Star-Schema CSV Loader & Grain-Safe Aggregator
 * E-Commerce Analytics — PT Falih Desta Niaga Digital
 */
(function () {
  "use strict";

  const C = window.FDNCharts;
  const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

  const PAGE_META = {
    overview: {
      title: "Overview",
      subtitle: "Ringkasan umum performa penjualan, profitabilitas, dan operasional bisnis e-commerce."
    },
    sales: {
      title: "Sales Performance",
      subtitle: "Analisis tren penjualan bersih, margin profitabilitas, segmen pelanggan, dan saluran distribusi."
    },
    orders: {
      title: "Order & Payment",
      subtitle: "Pemantauan operasional pesanan, keberhasilan transaksi, metode pembayaran, dan performa saluran."
    },
    returns: {
      title: "Product Returns",
      subtitle: "Analisis pengembalian produk aktual dan faktor penyebab retur."
    }
  };

  const state = {
    activePage: "overview",
    year: "all",
    region: "all",
    salesChannel: "all",
    customerSegment: "all",
    selectedCategory: null
  };

  let raw = {
    ops: [],
    sales: [],
    returns: [],
    kpiRef: [],
    kpiMap: new Map()
  };

  let loaded = false;

  function getKpiBaseline(id, fallback) {
    const item = raw.kpiMap.get(id);
    return item && Number.isFinite(item.value) ? item.value : fallback;
  }

  async function init() {
    try {
      const [ops, sales, returns, kpiRef] = await Promise.all([
        d3.csv("data/processed/fact_order_operations.csv", d => ({
          order_month: d.order_month,
          year: d.order_month.slice(0, 4),
          month: Number(d.order_month.slice(5, 7)),
          region: d.region,
          sales_channel: d.sales_channel,
          payment_method: d.payment_method,
          order_status: d.order_status,
          payment_status: d.payment_status,
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          net_sales: +d.net_sales,
          profit: +d.profit
        })),
        d3.csv("data/processed/fact_sales_monthly.csv", d => ({
          order_month: d.order_month,
          year: d.order_month.slice(0, 4),
          month: Number(d.order_month.slice(5, 7)),
          region: d.region,
          customer_segment: d.customer_segment,
          product_category: d.product_category,
          sales_channel: d.sales_channel,
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          gross_sales: +d.gross_sales,
          discount_amount: +d.discount_amount,
          net_sales: +d.net_sales,
          product_cost: +d.product_cost,
          profit: +d.profit
        })),
        d3.csv("data/processed/fact_product_returns.csv", d => ({
          year: String(d.order_year),
          product_category: d.product_category,
          product_subcategory: d.product_subcategory,
          order_status: d.order_status,
          return_reason: d.return_reason,
          total_orders: +d.total_orders,
          total_quantity: +d.total_quantity,
          net_sales: +d.net_sales,
          profit: +d.profit
        })),
        d3.csv("data/processed/kpi_summary.csv", d => ({
          kpi_id: d.kpi_id,
          kpi_name: d.kpi_name,
          value: +d.value,
          unit: d.unit
        }))
      ]);

      const kpiMap = new Map(kpiRef.map(d => [d.kpi_id, d]));
      raw = { ops, sales, returns, kpiRef, kpiMap };
      loaded = true;
      document.getElementById("loading-banner").hidden = true;
      populateFilterDropdowns();
      bindEvents();
      renderDashboard();
    } catch (err) {
      console.error("Gagal memuat CSV dari data/processed/:", err);
      const banner = document.getElementById("loading-banner");
      banner.textContent = "Gagal memuat CSV dari data/processed/. Jalankan lewat server lokal (python -m http.server 8000).";
      banner.style.color = "#991b1b";
    }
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

  function updatePopoverBadge() {
    let cnt = 0;
    if (state.region !== "all") cnt++;
    if (state.salesChannel !== "all") cnt++;
    if (state.customerSegment !== "all") cnt++;
    const badge = document.getElementById("filter-popover-count");
    badge.hidden = cnt === 0;
    badge.textContent = String(cnt);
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
      renderDashboard();
    });
    document.getElementById("filter-region").addEventListener("change", e => {
      state.region = e.target.value;
      renderDashboard();
    });
    document.getElementById("filter-channel").addEventListener("change", e => {
      state.salesChannel = e.target.value;
      renderDashboard();
    });
    document.getElementById("filter-segment").addEventListener("change", e => {
      state.customerSegment = e.target.value;
      renderDashboard();
    });

    document.getElementById("btn-reset").addEventListener("click", () => {
      state.year = "all";
      state.region = "all";
      state.salesChannel = "all";
      state.customerSegment = "all";
      state.selectedCategory = null;
      syncFilterInputs();
      renderDashboard();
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
    document.getElementById("page-title").textContent = meta.title;
    document.getElementById("page-subtitle").textContent = meta.subtitle;
    document.getElementById("returns-only-pill").hidden = state.activePage !== "returns";
  }

  function renderActiveChips() {
    const box = document.getElementById("active-chips");
    const chips = [];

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
      chips.push({ label: `Kategori: ${state.selectedCategory}`, clear: () => { state.selectedCategory = null; } });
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
      span.innerHTML = `<span>${ch.label}</span><button type="button" title="Hapus">✕</button>`;
      span.querySelector("button").addEventListener("click", () => {
        ch.clear();
        syncFilterInputs();
        renderDashboard();
      });
      box.appendChild(span);
    });

    if (state.customerSegment !== "all" && state.activePage !== "sales") {
      const note = document.createElement("span");
      note.className = "chip chip-warn";
      note.textContent = "Catatan: Filter Segmen hanya memengaruhi data penjualan/kategori; metrik level pesanan menggunakan seluruh segmen.";
      box.appendChild(note);
    }
  }

  // ==================== DATA FILTER HELPERS ====================
  function filterOps() {
    return raw.ops.filter(d => {
      if (state.year !== "all" && d.year !== state.year) return false;
      if (state.region !== "all" && d.region !== state.region) return false;
      if (state.salesChannel !== "all" && d.sales_channel !== state.salesChannel) return false;
      return true;
    });
  }

  function filterSales(ignoreCategory = false) {
    return raw.sales.filter(d => {
      if (state.year !== "all" && d.year !== state.year) return false;
      if (state.region !== "all" && d.region !== state.region) return false;
      if (state.salesChannel !== "all" && d.sales_channel !== state.salesChannel) return false;
      if (state.customerSegment !== "all" && d.customer_segment !== state.customerSegment) return false;
      if (!ignoreCategory && state.selectedCategory && d.product_category !== state.selectedCategory) return false;
      return true;
    });
  }

  function filterReturns(ignoreYear = false, ignoreCategory = false) {
    return raw.returns.filter(d => {
      if (d.order_status !== "Returned" || d.return_reason === "No Return") return false;
      if (!ignoreYear && state.year !== "all" && d.year !== state.year) return false;
      if (!ignoreCategory && state.selectedCategory && d.product_category !== state.selectedCategory) return false;
      return true;
    });
  }

  function buildMonthlySeries(rows, valueAccessor, opts = {}) {
    const map = new Map();
    rows.forEach(d => {
      let cur = map.get(d.order_month);
      if (!cur) {
        cur = {
          ym: d.order_month,
          monthNum: d.month,
          label: `${MONTHS_ID[d.month - 1]} '${d.year.slice(-2)}`,
          shortLabel: MONTHS_ID[d.month - 1],
          value: 0,
          orders: opts.omitOrders ? undefined : 0,
          profit: 0
        };
        map.set(d.order_month, cur);
      }
      cur.value += valueAccessor(d);
      if (!opts.omitOrders && !opts.orderMap) {
        cur.orders += d.total_orders;
      }
      cur.profit += d.profit;
    });

    let arr = Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
    if (opts.orderMap && !opts.omitOrders) {
      arr.forEach(d => {
        d.orders = opts.orderMap.get(d.ym) || 0;
      });
    }
    if (state.year === "all" && arr.length > 12) {
      arr = arr.slice(-12);
    }
    return arr.map(d => ({
      ...d,
      label: d.shortLabel
    }));
  }

  function toggleFilter(key, val) {
    state[key] = state[key] === val ? "all" : val;
    syncFilterInputs();
    renderDashboard();
  }

  function toggleCategory(cat) {
    if (cat === "Lainnya") return;
    state.selectedCategory = state.selectedCategory === cat ? null : cat;
    renderDashboard();
  }

  function renderDashboard() {
    if (!loaded) return;
    updateHeaderMeta();
    updatePopoverBadge();
    renderActiveChips();

    const sidebarFy = state.year === "all" ? "Dataset FY 2021–2025" : `Dataset FY ${state.year}`;
    document.getElementById("sidebar-fy").textContent = sidebarFy;

    if (state.activePage === "overview") renderOverviewPage();
    else if (state.activePage === "sales") renderSalesPage();
    else if (state.activePage === "orders") renderOrdersPage();
    else if (state.activePage === "returns") renderReturnsPage();
  }

  // ==================== PAGE 1: OVERVIEW ====================
  function renderOverviewPage() {
    const ops = filterOps();
    const salesAllCat = filterSales(true);

    const yearsCount = state.year === "all" ? Math.max(1, new Set(ops.map(d => d.year)).size) : 1;
    const totalOrders = d3.sum(ops, d => d.total_orders);
    const totalQty = d3.sum(ops, d => d.total_quantity);
    const totalProfit = d3.sum(ops, d => d.profit);

    const compRows = ops.filter(d => d.order_status === "Completed");
    const compOrders = d3.sum(compRows, d => d.total_orders);
    const compProfit = d3.sum(compRows, d => d.profit);

    const retOrders = d3.sum(ops.filter(d => d.order_status === "Returned"), d => d.total_orders);
    const cancOrders = d3.sum(ops.filter(d => d.order_status === "Cancelled"), d => d.total_orders);
    const failOrders = d3.sum(ops.filter(d => d.payment_status === "Failed"), d => d.total_orders);

    const avgProfitAll = totalOrders > 0 ? Math.round(totalProfit / totalOrders) : 0;
    const avgProfitComp = compOrders > 0 ? Math.round(compProfit / compOrders) : 0;
    const marginPerUnit = totalQty > 0 ? Math.round(totalProfit / totalQty) : 0;
    const retPerYear = Math.round(retOrders / yearsCount);
    const cancPerYear = Math.round(cancOrders / yearsCount);
    const failPerYear = Math.round(failOrders / yearsCount);

    const compPct = totalOrders > 0 ? (compOrders / totalOrders) * 100 : 0;
    const diff1 = avgProfitComp - 575;
    document.getElementById("ov-kpi-1").textContent = `$${C.fmtInt(avgProfitComp)}`;
    document.getElementById("ov-kpi-1-sub").textContent = `Pesanan selesai (${C.fmtPct(compPct)}) • Target ≥ $575`;
    const pill1 = document.getElementById("ov-kpi-1-pill");
    pill1.textContent = diff1 >= 0 ? `+$${C.fmtInt(diff1)}` : `-$${C.fmtInt(Math.abs(diff1))}`;
    pill1.title = `KPI 1 Utama (Completed: ${C.fmtInt(compOrders)} pesanan / ${C.fmtPct(compPct)}) • Aktual $${C.fmtInt(avgProfitComp)} vs Target ≥ $575 (Baseline kpi_summary.csv: $${C.fmtInt(getKpiBaseline("KPI_1", 526))})`;
    pill1.className = `kpi-pill ${diff1 >= 0 ? "pill-mint" : "pill-amber"}`;

    document.getElementById("ov-kpi-1-all").textContent = `$${C.fmtInt(avgProfitAll)}`;
    const pill1All = document.getElementById("ov-kpi-1-all-pill");
    pill1All.textContent = "Referensi";
    pill1All.className = "kpi-pill pill-sky";
    pill1All.title = `Referensi seluruh status (${C.fmtInt(totalOrders)} pesanan) • Aktual $${C.fmtInt(avgProfitAll)} (Baseline kpi_summary.csv: $${C.fmtInt(getKpiBaseline("KPI_1_ALL", 551))})`;

    const diff2 = marginPerUnit - 105;
    document.getElementById("ov-kpi-2").textContent = `$${C.fmtInt(marginPerUnit)}`;
    const pill2 = document.getElementById("ov-kpi-2-pill");
    pill2.textContent = diff2 >= 0 ? `+$${C.fmtInt(diff2)}` : `-$${C.fmtInt(Math.abs(diff2))}`;
    pill2.title = `Aktual $${C.fmtInt(marginPerUnit)} vs Target ≥ $105 (Baseline kpi_summary.csv: $${C.fmtInt(getKpiBaseline("KPI_2", 98))}/unit)`;
    pill2.className = `kpi-pill ${diff2 >= 0 ? "pill-mint" : "pill-amber"}`;

    const yrSuffix = state.year === "all" ? "per Year" : `(${state.year})`;
    document.getElementById("ov-kpi-3-lbl").textContent = `Average Returned Orders ${yrSuffix}`;
    document.getElementById("ov-kpi-4-lbl").textContent = `Average Cancelled Orders ${yrSuffix}`;
    document.getElementById("ov-kpi-5-lbl").textContent = `Average Payment Failed ${yrSuffix}`;

    const retPct = totalOrders > 0 ? (retOrders / totalOrders) * 100 : 0;
    document.getElementById("ov-kpi-3").textContent = C.fmtInt(retPerYear);
    const pill3 = document.getElementById("ov-kpi-3-pill");
    pill3.textContent = C.fmtPct(retPct);
    pill3.title = `Rata-rata ${C.fmtInt(retPerYear)}/thn vs Target ≤ 1.693/thn (Baseline kpi_summary.csv: ${C.fmtInt(getKpiBaseline("KPI_3", 1892))}/thn)`;
    pill3.className = `kpi-pill ${retPerYear <= 1693 ? "pill-mint" : "pill-amber"}`;

    const cancPct = totalOrders > 0 ? (cancOrders / totalOrders) * 100 : 0;
    document.getElementById("ov-kpi-4").textContent = C.fmtInt(cancPerYear);
    const pill4 = document.getElementById("ov-kpi-4-pill");
    pill4.textContent = C.fmtPct(cancPct);
    pill4.title = `Rata-rata ${C.fmtInt(cancPerYear)}/thn vs Target ≤ 1.505/thn (Baseline kpi_summary.csv: ${C.fmtInt(getKpiBaseline("KPI_4", 1680))}/thn)`;
    pill4.className = `kpi-pill ${cancPerYear <= 1505 ? "pill-mint" : "pill-sky"}`;

    const failPct = totalOrders > 0 ? (failOrders / totalOrders) * 100 : 0;
    document.getElementById("ov-kpi-5").textContent = C.fmtInt(failPerYear);
    const pill5 = document.getElementById("ov-kpi-5-pill");
    pill5.textContent = C.fmtPct(failPct);
    pill5.title = `Rata-rata ${C.fmtInt(failPerYear)}/thn vs Target ≤ 1.885/thn (Baseline kpi_summary.csv: ${C.fmtInt(getKpiBaseline("KPI_5", 2086))}/thn)`;
    pill5.className = `kpi-pill ${failPerYear <= 1885 ? "pill-mint" : "pill-rose"}`;

    // 1. Tren Penjualan Bulanan
    const trendData = buildMonthlySeries(ops, d => d.net_sales);
    document.getElementById("ov-trend-sub").textContent =
      state.year !== "all"
        ? `Total penjualan bulanan tahun ${state.year}`
        : "Total penjualan bulanan (12 bulan terakhir, 2025)";

    C.renderAreaLineChart("#chart-ov-trend", trendData, {
      height: 190,
      highlightQ4: true,
      showPeakBadge: true,
      metricLabel: "Net Sales"
    });

    // 2. Penjualan Berdasarkan Wilayah
    const regRoll = d3.rollups(ops, v => d3.sum(v, d => d.net_sales), d => d.region)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const regTotal = d3.sum(regRoll, d => d.value) || 1;
    regRoll.forEach(d => { d.pct = (d.value / regTotal) * 100; });
    document.getElementById("ov-region-badge").textContent = `${regRoll.length} Wilayah`;

    C.renderVerticalColumns("#chart-ov-region", regRoll, {
      height: 190,
      metricLabel: "Net Sales",
      valueFmt: C.fmtMoneyCompact,
      yFmt: C.fmtMoneyAxis,
      activeKey: state.region === "all" ? null : state.region,
      onClick: key => toggleFilter("region", key)
    });

    // 3. Penjualan Berdasarkan Kategori Produk (Donut Top 4 + Lainnya)
    const catRoll = d3.rollups(salesAllCat, v => d3.sum(v, d => d.net_sales), d => d.product_category)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const catTotal = d3.sum(catRoll, d => d.value) || 1;
    const top4Cat = catRoll.slice(0, 4);
    const otherCatVal = d3.sum(catRoll.slice(4), d => d.value);
    const donutCat = [...top4Cat, ...(otherCatVal > 0 ? [{ key: "Lainnya", label: "Lainnya (11 Kat.)", value: otherCatVal }] : [])]
      .map(d => ({ ...d, pct: (d.value / catTotal) * 100 }));

    C.renderDonutWithLegend("#chart-ov-category", donutCat, {
      centerValue: C.fmtMoneyCompact(catTotal),
      centerSub: "Total Net",
      valueFmt: C.fmtMoneyCompact,
      activeKey: state.selectedCategory,
      onClick: toggleCategory
    });

    // 4. Penjualan Berdasarkan Saluran Penjualan
    const chRoll = d3.rollups(ops, v => d3.sum(v, d => d.net_sales), d => d.sales_channel)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const chTotal = d3.sum(chRoll, d => d.value) || 1;
    chRoll.forEach(d => { d.pct = (d.value / chTotal) * 100; });
    if (chRoll.length) {
      document.getElementById("ov-channel-top").textContent = `Top: ${chRoll[0].label} (${C.fmtPct(chRoll[0].pct)})`;
    }

    C.renderTrackBars("#chart-ov-channel", chRoll, {
      leftMargin: 112,
      rightMargin: 112,
      rowH: 40,
      metricLabel: "Net Sales",
      valueFmt: C.fmtMoneyCompact,
      rightFmt: d => `${C.fmtMoneyCompact(d.value)} (${C.fmtPct(d.pct)})`,
      activeKey: state.salesChannel === "all" ? null : state.salesChannel,
      onClick: key => toggleFilter("salesChannel", key)
    });
  }

  // ==================== PAGE 2: SALES PERFORMANCE ====================
  function renderSalesPage() {
    const sales = filterSales(false);
    const salesAllCat = filterSales(true);
    const ops = filterOps();

    const gross = d3.sum(sales, d => d.gross_sales);
    const net = d3.sum(sales, d => d.net_sales);
    const profit = d3.sum(sales, d => d.profit);
    const orders = d3.sum(ops, d => d.total_orders);
    const marginPct = net > 0 ? (profit / net) * 100 : 0;
    const netRatioPct = gross > 0 ? (net / gross) * 100 : 0;

    document.getElementById("sp-kpi-gross").textContent = C.fmtMoneyCompact(gross);
    document.getElementById("sp-kpi-gross-pill").textContent = `${sales.length > 0 ? "Aktual" : "-"}`;

    document.getElementById("sp-kpi-net").textContent = C.fmtMoneyCompact(net);
    document.getElementById("sp-kpi-net-pill").textContent = `${C.fmtPct(netRatioPct)} Gross`;

    document.getElementById("sp-kpi-profit").textContent = C.fmtMoneyCompact(profit);
    document.getElementById("sp-kpi-margin-sub").textContent = `Margin bersih ${C.fmtPct(marginPct)}`;
    document.getElementById("sp-kpi-profit-pill").textContent = C.fmtPct(marginPct);

    const hasSalesOnlyFilter = state.customerSegment !== "all" || Boolean(state.selectedCategory);
    document.getElementById("sp-kpi-orders").textContent = C.fmtInt(orders);
    document.getElementById("sp-kpi-orders-sub").textContent = hasSalesOnlyFilter
      ? "Semua segmen/kategori (order grain)"
      : "Total transaksi tercatat";
    const spOrdersPill = document.getElementById("sp-kpi-orders-pill");
    spOrdersPill.textContent = "Order Grain";
    spOrdersPill.title = hasSalesOnlyFilter
      ? "Total order tetap diambil dari fact_order_operations.csv agar tidak terhitung ganda lintas kategori."
      : "Dihitung dari fact_order_operations.csv (order grain, bebas double counting).";

    // 1. Tren Net Sales Bulanan + Average Line
    const opsMonthlyOrders = !hasSalesOnlyFilter
      ? d3.rollup(ops, v => d3.sum(v, d => d.total_orders), d => d.order_month)
      : null;
    const trendData = buildMonthlySeries(
      sales,
      d => d.net_sales,
      hasSalesOnlyFilter ? { omitOrders: true } : { orderMap: opsMonthlyOrders }
    );
    const avgMonthly = trendData.length ? d3.mean(trendData, d => d.value) : 0;
    document.getElementById("sp-trend-sub").textContent = `Realisasi net sales vs rata-rata (${C.fmtMoneyCompact(avgMonthly)}/bln)`;

    C.renderAreaLineChart("#chart-sp-trend", trendData, {
      height: 195,
      avgLine: avgMonthly,
      metricLabel: "Net Sales"
    });

    // 2. Profit Berdasarkan Kategori Produk (Top 5)
    const catProf = d3.rollups(salesAllCat, v => d3.sum(v, d => d.profit), d => d.product_category)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
    const totCatProf = d3.sum(salesAllCat, d => d.profit) || 1;
    catProf.forEach(d => { d.pct = (d.value / totCatProf) * 100; });

    C.renderTrackBars("#chart-sp-category", catProf, {
      leftMargin: 132,
      rightMargin: 76,
      rowH: 34,
      metricLabel: "Profit",
      valueFmt: C.fmtMoneyCompact,
      rightFmt: d => C.fmtMoneyCompact(d.value),
      activeKey: state.selectedCategory,
      onClick: toggleCategory
    });

    // 3. Penjualan Berdasarkan Wilayah
    const regSales = d3.rollups(sales, v => d3.sum(v, d => d.net_sales), d => d.region)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const regTot = d3.sum(regSales, d => d.value) || 1;
    regSales.forEach(d => { d.pct = (d.value / regTot) * 100; });

    C.renderVerticalColumns("#chart-sp-region", regSales, {
      height: 205,
      metricLabel: "Net Sales",
      valueFmt: v => v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : C.fmtMoneyCompact(v),
      yFmt: C.fmtMoneyAxis,
      activeKey: state.region === "all" ? null : state.region,
      onClick: key => toggleFilter("region", key)
    });

    // 4. Segmen Pelanggan (Donut)
    const segRoll = d3.rollups(sales, v => d3.sum(v, d => d.net_sales), d => d.customer_segment)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const segTot = d3.sum(segRoll, d => d.value) || 1;
    segRoll.forEach(d => { d.pct = (d.value / segTot) * 100; });
    const topSeg = segRoll[0];

    C.renderDonutWithLegend("#chart-sp-segment", segRoll, {
      stacked: true,
      centerValue: topSeg ? C.fmtPct(topSeg.pct) : "-",
      centerSub: topSeg ? topSeg.label : "",
      valueFmt: C.fmtMoneyCompact,
      legendFmt: d => `${C.fmtMoneyCompact(d.value)} (${C.fmtPct(d.pct)})`,
      activeKey: state.customerSegment === "all" ? null : state.customerSegment,
      onClick: key => toggleFilter("customerSegment", key)
    });

    // 5. Saluran Penjualan (Grouped Gross vs Net)
    const chGrp = d3.rollups(
      sales,
      v => ({
        gross: d3.sum(v, d => d.gross_sales),
        net: d3.sum(v, d => d.net_sales),
        profit: d3.sum(v, d => d.profit)
      }),
      d => d.sales_channel
    ).map(([key, vals]) => ({ key, label: key, ...vals }))
      .sort((a, b) => b.net - a.net);

    C.renderGroupedGrossNet("#chart-sp-channel", chGrp, {
      height: 205,
      onClick: key => toggleFilter("salesChannel", key)
    });
  }

  // ==================== PAGE 3: ORDER & PAYMENT ====================
  function renderOrdersPage() {
    const ops = filterOps();

    const total = d3.sum(ops, d => d.total_orders);
    const comp = d3.sum(ops.filter(d => d.order_status === "Completed"), d => d.total_orders);
    const canc = d3.sum(ops.filter(d => d.order_status === "Cancelled"), d => d.total_orders);
    const fail = d3.sum(ops.filter(d => d.payment_status === "Failed"), d => d.total_orders);

    document.getElementById("op-kpi-total").textContent = C.fmtInt(total);
    document.getElementById("op-kpi-completed").textContent = C.fmtInt(comp);
    document.getElementById("op-kpi-completed-pill").textContent = C.fmtPct(total > 0 ? comp / total * 100 : 0);
    document.getElementById("op-kpi-cancelled").textContent = C.fmtInt(canc);
    document.getElementById("op-kpi-cancelled-pill").textContent = C.fmtPct(total > 0 ? canc / total * 100 : 0);
    document.getElementById("op-kpi-failed").textContent = C.fmtInt(fail);
    document.getElementById("op-kpi-failed-pill").textContent = C.fmtPct(total > 0 ? fail / total * 100 : 0);

    // 1. Tren Pesanan Bulanan
    const trendData = buildMonthlySeries(ops, d => d.total_orders, { omitOrders: true });
    const peak = trendData.reduce((b, c) => (c.value > b.value ? c : b), trendData[0] || { value: 0, label: "-" });
    document.getElementById("op-peak-badge").textContent = `Puncak: ${C.fmtInt(peak.value)} (${peak.label})`;

    C.renderAreaLineChart("#chart-op-trend", trendData, {
      height: 195,
      metricLabel: "Pesanan",
      yFmt: C.fmtInt,
      tooltipValFmt: C.fmtInt
    });

    // 2. Status Pesanan Donut
    const osOrder = ["Completed", "Returned", "Pending", "Cancelled"];
    const osColors = { Completed: "#B3D2E3", Returned: "#E5B060", Pending: "#DCE7EE", Cancelled: "#4F6575" };
    const osRoll = osOrder.map(st => {
      const value = d3.sum(ops.filter(d => d.order_status === st), d => d.total_orders);
      return { key: st, label: st, value, pct: total > 0 ? value / total * 100 : 0, color: osColors[st] };
    });

    C.renderDonutWithLegend("#chart-op-order-status", osRoll, {
      stacked: true,
      centerValue: C.fmtPct(osRoll[0].pct),
      centerSub: "Completed",
      valueFmt: C.fmtInt
    });

    // 3. Status Pembayaran Donut
    const psOrder = ["Paid", "Pending", "Failed", "Refunded"];
    const psColors = { Paid: "#B3D2E3", Pending: "#DCE7EE", Failed: "#4F6575", Refunded: "#E5B060" };
    const psRoll = psOrder.map(st => {
      const value = d3.sum(ops.filter(d => d.payment_status === st), d => d.total_orders);
      return { key: st, label: st, value, pct: total > 0 ? value / total * 100 : 0, color: psColors[st] };
    });

    C.renderDonutWithLegend("#chart-op-payment-status", psRoll, {
      stacked: true,
      centerValue: C.fmtPct(psRoll[0].pct),
      centerSub: "Paid",
      valueFmt: C.fmtInt
    });

    // 4. Pesanan Berdasarkan Metode Pembayaran (7 metode)
    const pmRoll = d3.rollups(ops, v => d3.sum(v, d => d.total_orders), d => d.payment_method)
      .map(([key, value]) => ({ key, label: key, value, pct: total > 0 ? value / total * 100 : 0 }))
      .sort((a, b) => b.value - a.value);

    C.renderTrackBars("#chart-op-payment-method", pmRoll, {
      leftMargin: 132,
      rightMargin: 68,
      rowH: 27,
      metricLabel: "Pesanan",
      valueFmt: C.fmtInt,
      rightFmt: d => C.fmtInt(d.value)
    });

    // 5. Status Pesanan Berdasarkan Saluran Penjualan (Stacked)
    const chNames = Array.from(new Set(ops.map(d => d.sales_channel)));
    const chStacked = chNames.map(ch => {
      const sub = ops.filter(d => d.sales_channel === ch);
      const chTot = d3.sum(sub, d => d.total_orders);
      return {
        key: ch,
        label: ch,
        total: chTot,
        parts: osOrder.map(st => {
          const cnt = d3.sum(sub.filter(d => d.order_status === st), d => d.total_orders);
          return { status: st, count: cnt, pct: chTot > 0 ? cnt / chTot * 100 : 0 };
        })
      };
    }).sort((a, b) => b.total - a.total);

    C.renderStackedChannelStatus("#chart-op-channel-stacked", chStacked, {
      onClick: key => toggleFilter("salesChannel", key)
    });
  }

  // ==================== PAGE 4: PRODUCT RETURNS ====================
  function renderReturnsPage() {
    const ops = filterOps();
    const retAll = filterReturns(false, true);
    const retFiltered = filterReturns(false, false);

    // Order-grain totals from fact_order_operations.csv
    const totalAllOrders = d3.sum(ops, d => d.total_orders);
    const totalRetOrders = d3.sum(ops.filter(d => d.order_status === "Returned"), d => d.total_orders);
    const yearsCount = state.year === "all" ? Math.max(1, new Set(ops.map(d => d.year)).size) : 1;
    const avgRetPerYear = Math.round(totalRetOrders / yearsCount);
    const retRatePct = totalAllOrders > 0 ? (totalRetOrders / totalAllOrders) * 100 : 0;

    // Product/reason grain from fact_product_returns.csv (Returned only & exclude No Return)
    const catRoll = d3.rollups(retAll, v => d3.sum(v, d => d.total_orders), d => d.product_category)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const catRetTot = d3.sum(catRoll, d => d.value) || 1;
    catRoll.forEach(d => { d.pct = (d.value / catRetTot) * 100; });

    const reasonRoll = d3.rollups(retFiltered, v => d3.sum(v, d => d.total_orders), d => d.return_reason)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value);
    const reasonTot = d3.sum(reasonRoll, d => d.value) || 1;
    reasonRoll.forEach(d => { d.pct = (d.value / reasonTot) * 100; });

    const topCat = catRoll[0] || { label: "-", pct: 0 };
    const topReason = reasonRoll[0] || { label: "-", pct: 0 };

    document.getElementById("pr-kpi-total").textContent = C.fmtInt(totalRetOrders);
    document.getElementById("pr-kpi-total-sub").textContent = state.year === "all" ? "Akumulasi 2021–2025" : `Total tahun ${state.year}`;
    document.getElementById("pr-kpi-rate").textContent = `${C.fmtPct(retRatePct)} Rate`;

    document.getElementById("pr-kpi-avg-lbl").textContent = state.year === "all" ? "Average Returned Orders per Year" : `Returned Orders (${state.year})`;
    document.getElementById("pr-kpi-avg").textContent = C.fmtInt(avgRetPerYear);
    document.getElementById("pr-kpi-years").textContent = `${yearsCount} Tahun`;

    document.getElementById("pr-kpi-top-cat").textContent = topCat.label;
    document.getElementById("pr-kpi-top-cat-pct").textContent = C.fmtPct(topCat.pct);

    document.getElementById("pr-kpi-top-reason").textContent = topReason.label;
    document.getElementById("pr-kpi-top-reason-pct").textContent = C.fmtPct(topReason.pct);

    // 1. Jumlah Pengembalian Berdasarkan Tahun (dari fact_order_operations agar tepat order grain)
    const yearlyRoll = d3.rollups(
      ops.filter(d => d.order_status === "Returned"),
      v => d3.sum(v, d => d.total_orders),
      d => d.year
    ).map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const yrTot = d3.sum(yearlyRoll, d => d.value) || 1;
    yearlyRoll.forEach(d => { d.pct = (d.value / yrTot) * 100; });
    const avgYrBar = yearlyRoll.length ? Math.round(yrTot / yearlyRoll.length) : 0;

    document.getElementById("pr-yearly-sub").textContent = `Hanya pesanan berstatus Returned (rata-rata ${C.fmtInt(avgYrBar)}/tahun)`;
    document.getElementById("pr-yearly-badge").textContent = `Avg: ${C.fmtInt(avgYrBar)}`;

    C.renderVerticalColumns("#chart-pr-yearly", yearlyRoll, {
      height: 195,
      avgLine: avgYrBar,
      metricLabel: "Pesanan Retur",
      valueFmt: C.fmtInt,
      yFmt: C.fmtInt,
      colors: ["#DCE7EE", "#DCE7EE", "#B3D2E3", "#B3D2E3", "#4F6575"],
      onClick: key => {
        state.year = state.year === key ? "all" : key;
        syncFilterInputs();
        renderDashboard();
      }
    });

    // 2. Pengembalian Berdasarkan Kategori Produk (Donut Top 5 + Lainnya)
    const top5Cat = catRoll.slice(0, 5);
    const otherRet = d3.sum(catRoll.slice(5), d => d.value);
    const donutRetCat = [...top5Cat, ...(otherRet > 0 ? [{ key: "Lainnya", label: "Lainnya (10 Kat.)", value: otherRet, pct: (otherRet / catRetTot) * 100 }] : [])];

    C.renderDonutWithLegend("#chart-pr-category", donutRetCat, {
      centerValue: C.fmtInt(totalRetOrders),
      centerSub: "Returned",
      valueFmt: C.fmtInt,
      legendFmt: d => `${C.fmtInt(d.value)} (${C.fmtPct(d.pct)})`,
      activeKey: state.selectedCategory,
      onClick: toggleCategory
    });

    // 3. Top 5 Subkategori Pengembalian
    const subRoll = d3.rollups(retFiltered, v => d3.sum(v, d => d.total_orders), d => d.product_subcategory)
      .map(([key, value]) => ({ key, label: key, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
    const subTot = d3.sum(retFiltered, d => d.total_orders) || 1;
    subRoll.forEach(d => { d.pct = (d.value / subTot) * 100; });

    C.renderTrackBars("#chart-pr-subcategory", subRoll, {
      leftMargin: 138,
      rightMargin: 64,
      rowH: 34,
      metricLabel: "Retur",
      valueFmt: C.fmtInt,
      rightFmt: d => C.fmtInt(d.value)
    });

    // 4. Distribusi Alasan Pengembalian (8 alasan terverifikasi)
    C.renderTrackBars("#chart-pr-reason", reasonRoll, {
      leftMargin: 168,
      rightMargin: 102,
      rowH: 25,
      metricLabel: "Retur",
      valueFmt: C.fmtInt,
      rightFmt: d => `${C.fmtInt(d.value)} (${C.fmtPct(d.pct)})`
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
