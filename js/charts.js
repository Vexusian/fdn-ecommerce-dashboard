/**
 * D3.js v7 Chart Library for E-Commerce Analytics (PT Falih Desta Niaga Digital)
 * Implements the 6 core visual patterns from UX Design Mockups (Pages 1-4).
 */
window.FDNCharts = (function () {
  "use strict";

  const PALETTE = ["#B3D2E3", "#E5B060", "#4F6575", "#DCE7EE", "#F3DDA8", "#94A3B8"];

  function getTooltip() {
    return d3.select("#tooltip");
  }

  function showTooltip(html, event) {
    const tt = getTooltip();
    tt.attr("hidden", null).html(html);
    const node = tt.node();
    const w = node.offsetWidth || 180;
    const h = node.offsetHeight || 60;
    const pad = 12;
    let left = event.clientX + pad;
    let top = event.clientY - h / 2;
    if (left + w > window.innerWidth - 10) left = event.clientX - w - pad;
    if (top < 10) top = 10;
    if (top + h > window.innerHeight - 10) top = window.innerHeight - h - 10;
    tt.style("left", `${left}px`).style("top", `${top}px`);
  }

  function hideTooltip() {
    getTooltip().attr("hidden", true);
  }

  function prepContainer(target, fallbackW = 480) {
    hideTooltip();
    const el = typeof target === "string" ? document.querySelector(target) : target;
    if (!el) return null;
    d3.select(el).selectAll("*").remove();
    const rect = el.getBoundingClientRect();
    const width = Math.max(240, Math.floor(rect.width || el.clientWidth || fallbackW));
    return { el, width };
  }

  function emptyState(el, msg = "Tidak ada data untuk filter ini.") {
    d3.select(el)
      .append("div")
      .style("padding", "48px 16px")
      .style("text-align", "center")
      .style("color", "#64748b")
      .style("font-size", "12.5px")
      .text(msg);
  }

  function makeSvg(el, width, height) {
    return d3.select(el)
      .append("svg")
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("width", width)
      .attr("height", height)
      .on("mouseleave", hideTooltip);
  }

  function fmtMoneyCompact(v) {
    const abs = Math.abs(v);
    if (abs >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
    return `$${Math.round(v).toLocaleString("en-US")}`;
  }

  function fmtMoneyAxis(v) {
    if (v === 0) return "$0";
    if (Math.abs(v) >= 1e6) {
      const m = v / 1e6;
      return `$${Number.isInteger(m) ? m : m.toFixed(1)}M`;
    }
    if (Math.abs(v) >= 1e3) return `$${Math.round(v / 1e3)}K`;
    return `$${Math.round(v)}`;
  }

  function fmtInt(v) {
    return Math.round(v).toLocaleString("id-ID");
  }

  function fmtPct(v, dec = 1) {
    return `${Number(v).toFixed(dec)}%`;
  }

  // 1. Area + Line Chart with Q4 Highlights & Peak Callout
  function renderAreaLineChart(target, data, opts = {}) {
    const ctx = prepContainer(target, 560);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const height = opts.height || 235;
    const margin = { top: 28, right: 24, bottom: 28, left: 52 };
    const iw = width - margin.left - margin.right;
    const ih = height - margin.top - margin.bottom;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const x = d3.scalePoint().domain(data.map(d => d.label)).range([0, iw]).padding(0.35);
    const vals = data.map(d => d.value);
    const minV = d3.min(vals);
    const maxV = Math.max(d3.max(vals), opts.avgLine || 0);
    const pad = Math.max((maxV - minV) * 0.22, maxV * 0.08, 1);
    const yMin = Math.max(0, minV - pad * 0.7);
    const yMax = maxV + pad;
    const y = d3.scaleLinear().domain([yMin, yMax]).nice(4).range([ih, 0]);

    // Horizontal grid lines
    g.append("g")
      .attr("class", "grid-line")
      .call(d3.axisLeft(y).ticks(4).tickSize(-iw).tickFormat(""))
      .select(".domain").remove();

    // Gradient fill
    const gid = `area-grad-${Math.random().toString(36).slice(2, 8)}`;
    const defs = svg.append("defs");
    const grad = defs.append("linearGradient").attr("id", gid).attr("x1", "0%").attr("y1", "0%").attr("x2", "0%").attr("y2", "100%");
    grad.append("stop").attr("offset", "0%").attr("stop-color", "#B3D2E3").attr("stop-opacity", 0.34);
    grad.append("stop").attr("offset", "100%").attr("stop-color", "#B3D2E3").attr("stop-opacity", 0.02);

    const area = d3.area()
      .x(d => x(d.label))
      .y0(ih)
      .y1(d => y(d.value))
      .curve(d3.curveMonotoneX);

    const line = d3.line()
      .x(d => x(d.label))
      .y(d => y(d.value))
      .curve(d3.curveMonotoneX);

    g.append("path").datum(data).attr("fill", `url(#${gid})`).attr("d", area);

    // Optional Average Dashed Line
    if (opts.avgLine !== undefined) {
      g.append("line")
        .attr("x1", 0).attr("x2", iw)
        .attr("y1", y(opts.avgLine)).attr("y2", y(opts.avgLine))
        .attr("stroke", "#E5B060")
        .attr("stroke-width", 1.5)
        .attr("stroke-dasharray", "5,4");
    }

    g.append("path").datum(data).attr("fill", "none").attr("stroke", "#4F6575").attr("stroke-width", 2.1).attr("d", line);

    // Dots
    const showAllDots = data.length <= 18;
    const peakItem = data.reduce((best, cur) => (cur.value > best.value ? cur : best), data[0]);

    if (showAllDots) {
      g.selectAll(".line-dot")
        .data(data)
        .join("circle")
        .attr("cx", d => x(d.label))
        .attr("cy", d => y(d.value))
        .attr("r", d => d === peakItem ? 4.5 : 3.4)
        .attr("fill", d => (opts.highlightQ4 && d.monthNum >= 10) ? "#E5B060" : "#FFFFFF")
        .attr("stroke", d => (opts.highlightQ4 && d.monthNum >= 10) ? "#C28426" : "#4F6575")
        .attr("stroke-width", 2);
    }

    // Peak Callout Pill
    if (opts.showPeakBadge && peakItem) {
      const px = x(peakItem.label);
      const py = y(peakItem.value);
      const pillText = opts.peakFmt ? opts.peakFmt(peakItem.value) : fmtMoneyCompact(peakItem.value);
      const pw = Math.max(48, pillText.length * 6.8 + 14);
      const cx = Math.min(Math.max(px, pw / 2), iw - pw / 2);
      const cy = Math.max(14, py - 14);

      g.append("rect")
        .attr("x", cx - pw / 2).attr("y", cy - 11)
        .attr("width", pw).attr("height", 19)
        .attr("rx", 6)
        .attr("fill", "#FDF4DC")
        .attr("stroke", "#E5B060");
      g.append("text")
        .attr("x", cx).attr("y", cy + 2)
        .attr("text-anchor", "middle")
        .attr("font-size", 10.5).attr("font-weight", 700).attr("fill", "#854D0E")
        .text(pillText);
    }

    // Axes
    const step = data.length > 36 ? 6 : (data.length > 15 ? 3 : 1);
    const ticks = data.filter((_, i) => i % step === 0).map(d => d.label);

    g.append("g").attr("class", "axis").attr("transform", `translate(0,${ih})`).call(d3.axisBottom(x).tickValues(ticks).tickSize(0)).select(".domain").remove();
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(4).tickSize(0).tickFormat(opts.yFmt || fmtMoneyAxis)).select(".domain").remove();

    // Hover Crosshair
    const hLine = g.append("line").attr("y1", 0).attr("y2", ih).attr("stroke", "#94A3B8").attr("stroke-dasharray", "3,3").style("opacity", 0);
    const hDot = g.append("circle").attr("r", 4.5).attr("fill", "#4F6575").attr("stroke", "#FFFFFF").attr("stroke-width", 2).style("opacity", 0);
    const hitW = iw / Math.max(1, data.length);

    g.selectAll(".hit-rect")
      .data(data)
      .join("rect")
      .attr("x", d => x(d.label) - hitW / 2)
      .attr("y", 0).attr("width", hitW).attr("height", ih)
      .attr("fill", "transparent")
      .on("mousemove", (event, d) => {
        hLine.attr("x1", x(d.label)).attr("x2", x(d.label)).style("opacity", 1);
        hDot.attr("cx", x(d.label)).attr("cy", y(d.value)).style("opacity", 1);
        const valText = opts.tooltipValFmt ? opts.tooltipValFmt(d.value) : fmtMoneyCompact(d.value);
        showTooltip(`
          <div class="tt-title">${d.label}</div>
          <div class="tt-row"><span class="tt-label">${opts.metricLabel || "Nilai"}:</span><span class="tt-val">${valText}</span></div>
          ${d.orders !== undefined ? `<div class="tt-row"><span class="tt-label">Pesanan:</span><span class="tt-val">${fmtInt(d.orders)}</span></div>` : ""}
          ${d.profit !== undefined ? `<div class="tt-row"><span class="tt-label">Profit:</span><span class="tt-val">${fmtMoneyCompact(d.profit)}</span></div>` : ""}
        `, event);
      })
      .on("mouseleave", () => {
        hLine.style("opacity", 0);
        hDot.style("opacity", 0);
        hideTooltip();
      });
  }

  // 2. Vertical Column Chart (Region, Yearly Returns)
  function renderVerticalColumns(target, data, opts = {}) {
    const ctx = prepContainer(target, 380);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const height = opts.height || 235;
    const margin = { top: 26, right: 16, bottom: 30, left: 48 };
    const iw = width - margin.left - margin.right;
    const ih = height - margin.top - margin.bottom;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const x = d3.scaleBand().domain(data.map(d => d.label)).range([0, iw]).padding(0.36);
    const maxV = Math.max(d3.max(data, d => d.value) || 1, opts.avgLine || 0) * 1.18;
    const y = d3.scaleLinear().domain([0, maxV]).nice(4).range([ih, 0]);

    g.append("g").attr("class", "grid-line").call(d3.axisLeft(y).ticks(4).tickSize(-iw).tickFormat("")).select(".domain").remove();

    const colors = opts.colors || PALETTE;

    g.selectAll(".col-bar")
      .data(data)
      .join("rect")
      .attr("x", d => x(d.label))
      .attr("y", d => y(d.value))
      .attr("width", x.bandwidth())
      .attr("height", d => Math.max(2, ih - y(d.value)))
      .attr("rx", 6)
      .attr("fill", (d, i) => d.color || colors[i % colors.length])
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.35)
      .style("cursor", opts.onClick ? "pointer" : "default")
      .on("click", (_, d) => {
        if (opts.onClick) {
          hideTooltip();
          opts.onClick(d.key);
        }
      })
      .on("mousemove", (event, d) => {
        const valText = opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value);
        showTooltip(`
          <div class="tt-title">${d.label}</div>
          <div class="tt-row"><span class="tt-label">${opts.metricLabel || "Total"}:</span><span class="tt-val">${valText}</span></div>
          ${d.pct !== undefined ? `<div class="tt-row"><span class="tt-label">Porsi:</span><span class="tt-val">${fmtPct(d.pct)}</span></div>` : ""}
        `, event);
      })
      .on("mouseleave", hideTooltip);

    // Optional Average Dashed Line
    if (opts.avgLine !== undefined) {
      g.append("line")
        .attr("x1", 0).attr("x2", iw)
        .attr("y1", y(opts.avgLine)).attr("y2", y(opts.avgLine))
        .attr("stroke", "#E5B060")
        .attr("stroke-width", 1.6)
        .attr("stroke-dasharray", "5,4");
    }

    // Value Labels above bars
    const isNarrowCol = iw < 260;
    g.selectAll(".col-val")
      .data(data)
      .join("text")
      .attr("x", d => x(d.label) + x.bandwidth() / 2)
      .attr("y", d => y(d.value) - 6)
      .attr("text-anchor", "middle")
      .attr("font-size", isNarrowCol ? 9.5 : 11)
      .attr("font-weight", 700)
      .attr("fill", "#0F172A")
      .style("paint-order", "stroke")
      .style("stroke", "#FFFFFF")
      .style("stroke-width", isNarrowCol ? "3.5px" : "5px")
      .style("stroke-linejoin", "round")
      .text(d => opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value));

    g.append("g").attr("class", "axis").attr("transform", `translate(0,${ih})`).call(d3.axisBottom(x).tickSize(0)).select(".domain").remove();
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(4).tickSize(0).tickFormat(opts.yFmt || fmtInt)).select(".domain").remove();
  }

  // 3. Donut Chart + Crisp Legend (Side or Stacked)
  function renderDonutWithLegend(target, data, opts = {}) {
    hideTooltip();
    const el = typeof target === "string" ? document.querySelector(target) : target;
    if (!el) return;
    d3.select(el).selectAll("*").remove();
    if (!data || !data.length) return emptyState(el);

    const stacked = Boolean(opts.stacked);
    const wrap = d3.select(el).append("div").attr("class", `donut-wrap ${stacked ? "donut-stacked" : ""}`);
    const svgBox = wrap.append("div").attr("class", "donut-svg-box");
    const legBox = wrap.append("div").attr("class", "donut-legend");

    const size = stacked ? 112 : 150;
    const rOuter = size / 2 - 4;
    const rInner = Math.round(rOuter * 0.67);
    const colors = opts.colors || PALETTE;

    const svg = svgBox.append("svg").attr("width", size).attr("height", size).on("mouseleave", hideTooltip);
    const g = svg.append("g").attr("transform", `translate(${size / 2},${size / 2})`);

    const pie = d3.pie().value(d => d.value).sort(null).padAngle(0.02);
    const arc = d3.arc().innerRadius(rInner).outerRadius(rOuter).cornerRadius(3);

    g.selectAll("path")
      .data(pie(data))
      .join("path")
      .attr("d", arc)
      .attr("fill", (d, i) => d.data.color || colors[i % colors.length])
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.data.key) ? 1 : 0.35)
      .style("cursor", opts.onClick ? "pointer" : "default")
      .on("click", (_, d) => {
        if (opts.onClick) {
          hideTooltip();
          opts.onClick(d.data.key);
        }
      })
      .on("mousemove", (event, d) => {
        const valText = opts.valueFmt ? opts.valueFmt(d.data.value) : fmtInt(d.data.value);
        showTooltip(`
          <div class="tt-title">${d.data.label}</div>
          <div class="tt-row"><span class="tt-label">Nilai:</span><span class="tt-val">${valText}</span></div>
          <div class="tt-row"><span class="tt-label">Persentase:</span><span class="tt-val">${fmtPct(d.data.pct)}</span></div>
        `, event);
      })
      .on("mouseleave", hideTooltip);

    // Center Total / Dominant Label
    if (opts.centerValue) {
      g.append("text")
        .attr("y", -2)
        .attr("text-anchor", "middle")
        .attr("font-size", stacked ? 16 : 18)
        .attr("font-weight", 700)
        .attr("fill", "#0F172A")
        .text(opts.centerValue);
      if (opts.centerSub) {
        g.append("text")
          .attr("y", 15)
          .attr("text-anchor", "middle")
          .attr("font-size", 10.5)
          .attr("font-weight", 500)
          .attr("fill", "#64748B")
          .text(opts.centerSub);
      }
    }

    // Legend Rows
    data.forEach((d, i) => {
      const col = d.color || colors[i % colors.length];
      const row = legBox.append("div")
        .attr("class", "donut-leg-row")
        .style("opacity", (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.45)
        .on("click", () => {
          if (opts.onClick) opts.onClick(d.key);
        });

      const left = row.append("div").attr("class", "donut-leg-left");
      left.append("span").attr("class", "donut-leg-dot").style("background", col);
      left.append("span").attr("class", "donut-leg-name").attr("title", d.label).text(d.label);

      const rightText = opts.legendFmt ? opts.legendFmt(d) : fmtPct(d.pct);
      row.append("span").attr("class", "donut-leg-val").text(rightText);
    });
  }

  // 4. Horizontal Track Bars (Channels, Categories, Payment Methods, Subcategories, Reasons)
  function renderTrackBars(target, data, opts = {}) {
    const ctx = prepContainer(target, 480);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const rowH = opts.rowH || 32;
    const height = opts.height || Math.max(170, data.length * rowH + 14);
    const leftM = opts.leftMargin || 145;
    const rightM = opts.rightMargin || 105;
    const margin = { top: 6, right: rightM, bottom: 6, left: leftM };
    const iw = Math.max(80, width - margin.left - margin.right);
    const ih = height - margin.top - margin.bottom;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const maxV = opts.maxVal || d3.max(data, d => d.value) || 1;
    const x = d3.scaleLinear().domain([0, maxV]).range([0, iw]);
    const y = d3.scaleBand().domain(data.map(d => d.label)).range([0, ih]).padding(0.32);
    const colors = opts.colors || PALETTE;

    // Background full-width tracks
    g.selectAll(".track-bg")
      .data(data)
      .join("rect")
      .attr("x", 0)
      .attr("y", d => y(d.label))
      .attr("width", iw)
      .attr("height", Math.min(18, y.bandwidth()))
      .attr("rx", 6)
      .attr("fill", "#EDF2F7");

    // Filled rounded bars
    g.selectAll(".track-fill")
      .data(data)
      .join("rect")
      .attr("x", 0)
      .attr("y", d => y(d.label))
      .attr("width", d => Math.max(6, x(d.value)))
      .attr("height", Math.min(18, y.bandwidth()))
      .attr("rx", 6)
      .attr("fill", (d, i) => d.color || colors[i % colors.length])
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.35)
      .style("cursor", opts.onClick ? "pointer" : "default")
      .on("click", (_, d) => {
        if (opts.onClick) {
          hideTooltip();
          opts.onClick(d.key);
        }
      })
      .on("mousemove", (event, d) => {
        const valText = opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value);
        showTooltip(`
          <div class="tt-title">${d.label}</div>
          <div class="tt-row"><span class="tt-label">${opts.metricLabel || "Jumlah"}:</span><span class="tt-val">${valText}</span></div>
          ${d.pct !== undefined ? `<div class="tt-row"><span class="tt-label">Proporsi:</span><span class="tt-val">${fmtPct(d.pct)}</span></div>` : ""}
        `, event);
      })
      .on("mouseleave", hideTooltip);

    // Left category labels
    g.selectAll(".track-lbl")
      .data(data)
      .join("text")
      .attr("x", -10)
      .attr("y", d => y(d.label) + Math.min(18, y.bandwidth()) / 2 + 4)
      .attr("text-anchor", "end")
      .attr("font-size", 11.5)
      .attr("font-weight", 500)
      .attr("fill", "#334155")
      .text(d => d.label.length > 28 ? `${d.label.slice(0, 27)}…` : d.label);

    // Right value + optional pct labels
    g.selectAll(".track-val")
      .data(data)
      .join("text")
      .attr("x", iw + 10)
      .attr("y", d => y(d.label) + Math.min(18, y.bandwidth()) / 2 + 4)
      .attr("font-size", 11.5)
      .attr("font-weight", 700)
      .attr("fill", "#0F172A")
      .text(d => opts.rightFmt ? opts.rightFmt(d) : (opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value)));
  }

  // 5. Grouped Columns: Gross vs Net per Sales Channel (Page 2)
  function renderGroupedGrossNet(target, data, opts = {}) {
    const ctx = prepContainer(target, 360);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const height = opts.height || 235;
    const margin = { top: 20, right: 12, bottom: 30, left: 46 };
    const iw = width - margin.left - margin.right;
    const ih = height - margin.top - margin.bottom;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const x0 = d3.scaleBand().domain(data.map(d => d.label)).range([0, iw]).padding(0.28);
    const x1 = d3.scaleBand().domain(["gross", "net"]).range([0, x0.bandwidth()]).padding(0.14);
    const maxV = (d3.max(data, d => Math.max(d.gross, d.net)) || 1) * 1.15;
    const y = d3.scaleLinear().domain([0, maxV]).nice(4).range([ih, 0]);

    g.append("g").attr("class", "grid-line").call(d3.axisLeft(y).ticks(4).tickSize(-iw).tickFormat("")).select(".domain").remove();

    const groups = g.selectAll(".grp").data(data).join("g").attr("transform", d => `translate(${x0(d.label)},0)`);

    groups.append("rect")
      .attr("x", x1("gross")).attr("y", d => y(d.gross))
      .attr("width", x1.bandwidth()).attr("height", d => Math.max(2, ih - y(d.gross)))
      .attr("rx", 4).attr("fill", "#DCE7EE");

    groups.append("rect")
      .attr("x", x1("net")).attr("y", d => y(d.net))
      .attr("width", x1.bandwidth()).attr("height", d => Math.max(2, ih - y(d.net)))
      .attr("rx", 4).attr("fill", (d, i) => i === 2 ? "#E5B060" : "#4F6575")
      .style("cursor", opts.onClick ? "pointer" : "default")
      .on("click", (_, d) => {
        if (opts.onClick) {
          hideTooltip();
          opts.onClick(d.key);
        }
      });

    groups.append("rect")
      .attr("x", 0).attr("y", 0).attr("width", x0.bandwidth()).attr("height", ih).attr("fill", "transparent")
      .style("cursor", opts.onClick ? "pointer" : "default")
      .on("click", (_, d) => {
        if (opts.onClick) {
          hideTooltip();
          opts.onClick(d.key);
        }
      })
      .on("mousemove", (event, d) => {
        showTooltip(`
          <div class="tt-title">${d.label}</div>
          <div class="tt-row"><span class="tt-label">Gross Sales:</span><span class="tt-val">${fmtMoneyCompact(d.gross)}</span></div>
          <div class="tt-row"><span class="tt-label">Net Sales:</span><span class="tt-val">${fmtMoneyCompact(d.net)}</span></div>
          <div class="tt-row"><span class="tt-label">Profit:</span><span class="tt-val">${fmtMoneyCompact(d.profit)}</span></div>
        `, event);
      })
      .on("mouseleave", hideTooltip);

    g.append("g").attr("class", "axis").attr("transform", `translate(0,${ih})`)
      .call(d3.axisBottom(x0).tickSize(0).tickFormat(d => {
        if (d === "Mobile App") return "Mobile";
        if (d === "Marketplace") return "Market";
        if (d === "Social Media") return "Social";
        return d;
      }))
      .select(".domain").remove();
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(4).tickSize(0).tickFormat(fmtMoneyAxis)).select(".domain").remove();
  }

  // 6. Horizontal Stacked Bar: Order Status x Sales Channel (Page 3)
  function renderStackedChannelStatus(target, data, opts = {}) {
    const ctx = prepContainer(target, 480);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const rowH = 38;
    const height = Math.max(175, data.length * rowH + 22);
    const margin = { top: 8, right: 64, bottom: 12, left: 108 };
    const iw = Math.max(100, width - margin.left - margin.right);
    const ih = height - margin.top - margin.bottom;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const maxTot = d3.max(data, d => d.total) || 1;
    const x = d3.scaleLinear().domain([0, maxTot]).range([0, iw]);
    const y = d3.scaleBand().domain(data.map(d => d.label)).range([0, ih]).padding(0.4);

    const statusColors = {
      Completed: "#B3D2E3",
      Returned: "#E5B060",
      Pending: "#DCE7EE",
      Cancelled: "#4F6575"
    };

    data.forEach(row => {
      let acc = 0;
      row.parts.forEach(p => {
        if (p.count <= 0) return;
        const w = Math.max(1, x(acc + p.count) - x(acc));
        g.append("rect")
          .attr("x", x(acc))
          .attr("y", y(row.label))
          .attr("width", w)
          .attr("height", Math.min(22, y.bandwidth()))
          .attr("fill", statusColors[p.status] || "#94A3B8")
          .attr("stroke", "#FFFFFF")
          .attr("stroke-width", 1)
          .style("cursor", opts.onClick ? "pointer" : "default")
          .on("click", () => {
            if (opts.onClick) {
              hideTooltip();
              opts.onClick(row.key);
            }
          })
          .on("mousemove", (event) => {
            showTooltip(`
              <div class="tt-title">${row.label} • ${p.status}</div>
              <div class="tt-row"><span class="tt-label">Pesanan:</span><span class="tt-val">${fmtInt(p.count)}</span></div>
              <div class="tt-row"><span class="tt-label">Proporsi:</span><span class="tt-val">${fmtPct(p.pct)}</span></div>
            `, event);
          })
          .on("mouseleave", hideTooltip);
        acc += p.count;
      });

      g.append("text")
        .attr("x", x(row.total) + 8)
        .attr("y", y(row.label) + Math.min(22, y.bandwidth()) / 2 + 4)
        .attr("font-size", 11.5)
        .attr("font-weight", 700)
        .attr("fill", "#0F172A")
        .text(fmtInt(row.total));
    });

    g.append("g").attr("class", "axis").call(d3.axisLeft(y).tickSize(0)).select(".domain").remove();
  }

  return {
    PALETTE,
    hideTooltip,
    fmtMoneyCompact,
    fmtMoneyAxis,
    fmtInt,
    fmtPct,
    renderAreaLineChart,
    renderVerticalColumns,
    renderDonutWithLegend,
    renderTrackBars,
    renderGroupedGrossNet,
    renderStackedChannelStatus
  };
})();
