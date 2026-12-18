/**
 * D3.js v7 Chart Library for E-Commerce Analytics (PT Falih Desta Niaga Digital)
 * Implements visual patterns referenced in docs/wireframes/ (Overview, Sales Performance,
 * Order & Payment, Product Returns), plus Focus+Context d3.brushX(), Bullet Indicators,
 * Channel x Payment Heatmap, and Discount vs Profit Margin Scatter.
 */
window.FDNCharts = (function () {
  "use strict";

  const PALETTE = ["#B3D2E3", "#E5B060", "#4F6575", "#DCE7EE", "#F3DDA8", "#94A3B8", "#7DA7BE", "#C98D3E", "#6C8294", "#A7C4D4", "#DFC086", "#8197A8"];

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

  function emptyState(el, msg = "Tidak ada data untuk kombinasi filter ini.") {
    d3.select(el)
      .append("div")
      .style("padding", "42px 16px")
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

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function prefersReducedMotion() {
    return typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function dur(ms = 320) {
    return prefersReducedMotion() ? 0 : ms;
  }

  function renderExtraRowsHtml(extraRows) {
    if (!Array.isArray(extraRows) || !extraRows.length) return "";
    return extraRows
      .map(r => `<div class="tt-row"><span class="tt-label">${escHtml(r.label)}:</span><span class="tt-val">${escHtml(r.value)}</span></div>`)
      .join("");
  }

  function makeKeyHandler(cb, arg) {
    return event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        hideTooltip();
        cb(arg);
      }
    };
  }

  // 1. Area + Line Chart with Q4 Highlights, Peak Callout & Optional D3 Focus+Context Brush
  function renderAreaLineChart(target, data, opts = {}) {
    const ctx = prepContainer(target, 560);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const hasBrush = Boolean(opts.brushable && opts.contextData && opts.contextData.length >= 4);
    const ctxH = hasBrush ? 30 : 0;
    const ctxGap = hasBrush ? 26 : 0;
    const mainH = opts.height || 185;
    const margin = { top: 26, right: 24, bottom: 26, left: 56 };
    const totalH = mainH + ctxGap + ctxH + (hasBrush ? 14 : 0);
    const iw = width - margin.left - margin.right;
    const ih = mainH - margin.top - margin.bottom;

    const svg = makeSvg(el, width, totalH);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const x = d3.scalePoint().domain(data.map(d => d.ym)).range([0, iw]).padding(0.45);
    const labelByYm = new Map(data.map(d => [d.ym, d.label]));
    const vals = data.map(d => d.value);
    const minV = d3.min(vals);
    const maxV = Math.max(d3.max(vals), opts.avgLine || 0);
    const pad = Math.max((maxV - minV) * 0.24, maxV * 0.08, 1);
    const yMin = Math.max(0, minV - pad * 0.75);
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
    grad.append("stop").attr("offset", "0%").attr("stop-color", "#B3D2E3").attr("stop-opacity", 0.36);
    grad.append("stop").attr("offset", "100%").attr("stop-color", "#B3D2E3").attr("stop-opacity", 0.03);

    const area = d3.area()
      .x(d => x(d.ym))
      .y0(ih)
      .y1(d => y(d.value))
      .curve(d3.curveMonotoneX);

    const line = d3.line()
      .x(d => x(d.ym))
      .y(d => y(d.value))
      .curve(d3.curveMonotoneX);

    const areaPath = g.append("path")
      .datum(data)
      .attr("fill", `url(#${gid})`)
      .attr("d", area)
      .style("opacity", 0);

    // Optional Average Dashed Line
    if (opts.avgLine !== undefined) {
      g.append("line")
        .attr("x1", 0).attr("x2", iw)
        .attr("y1", y(opts.avgLine)).attr("y2", y(opts.avgLine))
        .attr("stroke", "#E5B060")
        .attr("stroke-width", 1.5)
        .attr("stroke-dasharray", "5,4");
    }

    const linePath = g.append("path")
      .datum(data)
      .attr("fill", "none")
      .attr("stroke", "#4F6575")
      .attr("stroke-width", data.length > 24 ? 1.85 : 2.15)
      .attr("d", line)
      .style("opacity", 0);

    const tArea = dur(240);
    if (tArea > 0) {
      areaPath.transition().duration(tArea).style("opacity", 1);
      linePath.transition().duration(tArea).style("opacity", 1);
    } else {
      areaPath.style("opacity", 1);
      linePath.style("opacity", 1);
    }

    const peakItem = data.reduce((best, cur) => (cur.value > best.value ? cur : best), data[0]);

    // Dots (all dots when <= 24 points; Q4/peak dots when 25-60 points)
    if (data.length <= 24) {
      g.selectAll(".line-dot")
        .data(data)
        .join("circle")
        .attr("cx", d => x(d.ym))
        .attr("cy", d => y(d.value))
        .attr("r", d => d === peakItem ? 4.4 : 3.2)
        .attr("fill", d => (opts.highlightQ4 && d.monthNum >= 10) ? "#E5B060" : "#FFFFFF")
        .attr("stroke", d => (opts.highlightQ4 && d.monthNum >= 10) ? "#C28426" : "#4F6575")
        .attr("stroke-width", 1.9);
    } else if (opts.highlightQ4) {
      g.selectAll(".line-dot-q4")
        .data(data.filter(d => d.monthNum >= 10 || d === peakItem))
        .join("circle")
        .attr("cx", d => x(d.ym))
        .attr("cy", d => y(d.value))
        .attr("r", d => d === peakItem ? 4.3 : 2.6)
        .attr("fill", "#E5B060")
        .attr("stroke", "#9A6712")
        .attr("stroke-width", 1.3);
    } else if (peakItem) {
      g.append("circle")
        .attr("cx", x(peakItem.ym))
        .attr("cy", y(peakItem.value))
        .attr("r", 4.3)
        .attr("fill", "#E5B060")
        .attr("stroke", "#9A6712")
        .attr("stroke-width", 1.5);
    }

    // Peak Callout Pill
    if (opts.showPeakBadge && peakItem) {
      const px = x(peakItem.ym);
      const py = y(peakItem.value);
      const valLabel = opts.peakFmt ? opts.peakFmt(peakItem.value) : fmtMoneyCompact(peakItem.value);
      const pillText = data.length > 12 ? `${peakItem.label}: ${valLabel}` : valLabel;
      const pw = Math.max(54, pillText.length * 6.5 + 14);
      const cx = Math.min(Math.max(px, pw / 2), iw - pw / 2);
      const cy = Math.max(12, py - 14);

      g.append("rect")
        .attr("x", cx - pw / 2).attr("y", cy - 11)
        .attr("width", pw).attr("height", 19)
        .attr("rx", 6)
        .attr("fill", "#FDF4DC")
        .attr("stroke", "#E5B060");
      g.append("text")
        .attr("x", cx).attr("y", cy + 2)
        .attr("text-anchor", "middle")
        .attr("font-size", 10.2).attr("font-weight", 700).attr("fill", "#854D0E")
        .text(pillText);
    }

    // X-Axis ticks: adaptive pixel spacing so labels (e.g. Jul '25 & Des '25) never collide
    const minTickPx = 46;
    let tickYms;
    if (data.length > 36) {
      const sixMonthCount = Math.ceil(data.length / 6);
      const step = (iw / sixMonthCount >= minTickPx) ? 6 : 12;
      tickYms = data.filter((_, i) => i % step === 0).map(d => d.ym);
      const last = data[data.length - 1];
      const lastTickYm = tickYms[tickYms.length - 1];
      if (last && lastTickYm !== last.ym && (x(last.ym) - x(lastTickYm) >= minTickPx)) {
        tickYms.push(last.ym);
      }
    } else if (data.length > 14) {
      tickYms = data.filter((_, i) => i % 3 === 0).map(d => d.ym);
    } else {
      tickYms = data.map(d => d.ym);
    }

    g.append("g")
      .attr("class", "axis")
      .attr("transform", `translate(0,${ih})`)
      .call(d3.axisBottom(x).tickValues(tickYms).tickSize(0).tickPadding(6).tickFormat(ym => labelByYm.get(ym) || ym))
      .select(".domain").remove();

    g.append("g")
      .attr("class", "axis")
      .call(d3.axisLeft(y).ticks(4).tickSize(0).tickPadding(7).tickFormat(opts.yFmt || fmtMoneyAxis))
      .select(".domain").remove();

    // Hover Crosshair
    const hLine = g.append("line").attr("y1", 0).attr("y2", ih).attr("stroke", "#94A3B8").attr("stroke-dasharray", "3,3").style("opacity", 0);
    const hDot = g.append("circle").attr("r", 4.5).attr("fill", "#4F6575").attr("stroke", "#FFFFFF").attr("stroke-width", 2).style("opacity", 0);
    const hitW = iw / Math.max(1, data.length);

    g.selectAll(".hit-rect")
      .data(data)
      .join("rect")
      .attr("x", d => x(d.ym) - hitW / 2)
      .attr("y", 0).attr("width", hitW).attr("height", ih)
      .attr("fill", "transparent")
      .on("mousemove", (event, d) => {
        hLine.attr("x1", x(d.ym)).attr("x2", x(d.ym)).style("opacity", 1);
        hDot.attr("cx", x(d.ym)).attr("cy", y(d.value)).style("opacity", 1);
        const valText = opts.tooltipValFmt ? opts.tooltipValFmt(d.value) : fmtMoneyCompact(d.value);
        showTooltip(`
          <div class="tt-title">${escHtml(d.fullLabel || d.label)}</div>
          <div class="tt-row"><span class="tt-label">${escHtml(opts.metricLabel || "Nilai")}:</span><span class="tt-val">${escHtml(valText)}</span></div>
          ${d.orders !== undefined ? `<div class="tt-row"><span class="tt-label">Pesanan:</span><span class="tt-val">${fmtInt(d.orders)}</span></div>` : ""}
          ${d.profit !== undefined ? `<div class="tt-row"><span class="tt-label">Profit:</span><span class="tt-val">${fmtMoneyCompact(d.profit)}</span></div>` : ""}
        `, event);
      })
      .on("mouseleave", () => {
        hLine.style("opacity", 0);
        hDot.style("opacity", 0);
        hideTooltip();
      });

    // Focus + Context Brush Strip (d3.brushX)
    if (hasBrush) {
      const ctxData = opts.contextData;
      const ctxYTop = mainH + 4;
      const cg = svg.append("g")
        .attr("class", "brush-strip")
        .attr("transform", `translate(${margin.left},${ctxYTop})`);

      const cx = d3.scalePoint().domain(ctxData.map(d => d.ym)).range([0, iw]).padding(0.15);
      const cyMax = (d3.max(ctxData, d => d.value) || 1) * 1.08;
      const cy = d3.scaleLinear().domain([0, cyMax]).range([ctxH, 2]);

      cg.append("rect")
        .attr("x", 0).attr("y", 0)
        .attr("width", iw).attr("height", ctxH)
        .attr("rx", 5)
        .attr("fill", "#F4F7FA")
        .attr("stroke", "#E2E8F0");

      const ctxArea = d3.area()
        .x(d => cx(d.ym))
        .y0(ctxH)
        .y1(d => cy(d.value))
        .curve(d3.curveMonotoneX);

      cg.append("path").datum(ctxData).attr("fill", "#CFE2EE").attr("d", ctxArea);
      cg.append("path")
        .datum(ctxData)
        .attr("fill", "none")
        .attr("stroke", "#64748B")
        .attr("stroke-width", 1.2)
        .attr("d", d3.line().x(d => cx(d.ym)).y(d => cy(d.value)).curve(d3.curveMonotoneX));

      const brush = d3.brushX()
        .extent([[0, 0], [iw, ctxH]])
        .on("end", event => {
          if (!event.sourceEvent) return;
          if (!event.selection) {
            if (opts.onBrush) opts.onBrush(null);
            return;
          }
          const [px0, px1] = event.selection;
          if (Math.abs(px1 - px0) < 6) {
            if (opts.onBrush) opts.onBrush(null);
            return;
          }
          const inside = ctxData.filter(d => {
            const pos = cx(d.ym);
            return pos >= px0 - 4 && pos <= px1 + 4;
          });
          if (inside.length >= 2) {
            if (opts.onBrush) opts.onBrush([inside[0].ym, inside[inside.length - 1].ym]);
          } else {
            // Find nearest 2 consecutive months around center
            const mid = (px0 + px1) / 2;
            let bestIdx = 0;
            let bestDist = Infinity;
            ctxData.forEach((d, idx) => {
              const dist = Math.abs(cx(d.ym) - mid);
              if (dist < bestDist) { bestDist = dist; bestIdx = idx; }
            });
            const sIdx = Math.max(0, Math.min(ctxData.length - 2, bestIdx));
            if (opts.onBrush) opts.onBrush([ctxData[sIdx].ym, ctxData[sIdx + 1].ym]);
          }
        });

      const brushG = cg.append("g").attr("class", "brush").call(brush);
      if (Array.isArray(opts.brushRange) && opts.brushRange.length === 2) {
        const p0 = cx(opts.brushRange[0]);
        const p1 = cx(opts.brushRange[1]);
        if (p0 !== undefined && p1 !== undefined) {
          brushG.call(brush.move, [Math.max(0, p0 - 4), Math.min(iw, p1 + 4)]);
        }
      }

      svg.append("text")
        .attr("x", margin.left)
        .attr("y", totalH - 3)
        .attr("font-size", 9.8)
        .attr("fill", "#64748B")
        .text("Seret timeline di atas untuk brush rentang bulan (klik area kosong untuk reset)");
    }
  }

  // 1b. Compact Inline D3 Bullet Indicator for KPI Cards (Actual vs Target)
  function renderKpiBullet(target, opts = {}) {
    const el = typeof target === "string" ? document.querySelector(target) : target;
    if (!el) return;
    d3.select(el).selectAll("*").remove();

    const actual = Number(opts.actual) || 0;
    const targetVal = Number(opts.targetVal) || 1;
    const maxVal = Math.max(opts.maxVal || Math.max(actual, targetVal) * 1.25, 1);
    const met = opts.lowerIsBetter ? actual <= targetVal : actual >= targetVal;
    const fillCol = met ? "#16A34A" : (opts.lowerIsBetter ? "#E5B060" : "#D97706");

    const width = 220;
    const height = 14;
    const x = d3.scaleLinear().domain([0, maxVal]).clamp(true).range([2, width - 4]);

    const svg = d3.select(el)
      .append("svg")
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("width", "100%")
      .attr("height", height)
      .style("display", "block")
      .on("mousemove", event => {
        const fmt = opts.unitFmt || fmtInt;
        const statusText = met ? "Tercapai" : (opts.lowerIsBetter ? "Perlu Penurunan" : "Di Bawah Target");
        showTooltip(`
          <div class="tt-title">Pencapaian Target KPI</div>
          <div class="tt-row"><span class="tt-label">Aktual:</span><span class="tt-val">${fmt(actual)}</span></div>
          <div class="tt-row"><span class="tt-label">Target:</span><span class="tt-val">${opts.lowerIsBetter ? "≤ " : "≥ "}${fmt(targetVal)}</span></div>
          <div class="tt-row"><span class="tt-label">Status:</span><span class="tt-val">${statusText}</span></div>
        `, event);
      })
      .on("mouseleave", hideTooltip);

    svg.append("rect")
      .attr("x", 0).attr("y", 4)
      .attr("width", width).attr("height", 6)
      .attr("rx", 3)
      .attr("fill", "#E2E8F0");

    const barW = Math.max(4, x(actual));
    const fillBar = svg.append("rect")
      .attr("x", 0).attr("y", 4)
      .attr("width", dur(320) > 0 ? 0 : barW).attr("height", 6)
      .attr("rx", 3)
      .attr("fill", fillCol);

    if (dur(320) > 0) {
      fillBar.transition().duration(dur(320)).ease(d3.easeCubicOut).attr("width", barW);
    }

    const tx = x(targetVal);
    svg.append("line")
      .attr("x1", tx).attr("x2", tx)
      .attr("y1", 1.5).attr("y2", 12.5)
      .attr("stroke", "#0F172A")
      .attr("stroke-width", 2.1);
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

    const tCol = dur(320);
    const bars = g.selectAll(".col-bar")
      .data(data)
      .join("rect")
      .attr("x", d => x(d.label))
      .attr("y", tCol > 0 ? ih : d => y(d.value))
      .attr("width", x.bandwidth())
      .attr("height", tCol > 0 ? 0 : d => Math.max(2, ih - y(d.value)))
      .attr("rx", 6)
      .attr("fill", (d, i) => d.color || colors[i % colors.length])
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.26)
      .attr("stroke", d => (opts.activeKey && opts.activeKey === d.key) ? "#0F172A" : "none")
      .attr("stroke-width", d => (opts.activeKey && opts.activeKey === d.key) ? 1.8 : 0)
      .style("cursor", opts.onClick ? "pointer" : "default");

    if (tCol > 0) {
      bars.transition()
        .duration(tCol)
        .ease(d3.easeCubicOut)
        .attr("y", d => y(d.value))
        .attr("height", d => Math.max(2, ih - y(d.value)));
    }

    if (opts.onClick) {
      bars
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", d => `${d.label}: ${opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value)}`)
        .on("click", (_, d) => { hideTooltip(); opts.onClick(d.key); })
        .on("keydown", (event, d) => makeKeyHandler(opts.onClick, d.key)(event));
    }

    bars
      .on("mousemove", (event, d) => {
        const valText = opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value);
        showTooltip(`
          <div class="tt-title">${escHtml(d.label)}</div>
          <div class="tt-row"><span class="tt-label">${escHtml(opts.metricLabel || "Total")}:</span><span class="tt-val">${escHtml(valText)}</span></div>
          ${d.pct !== undefined ? `<div class="tt-row"><span class="tt-label">Porsi:</span><span class="tt-val">${fmtPct(d.pct)}</span></div>` : ""}
          ${renderExtraRowsHtml(d.extraRows)}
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
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.38)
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
    const legBox = wrap.append("div").attr("class", `donut-legend${!stacked && data.length > 6 ? " donut-legend-scroll" : ""}`);

    const size = stacked ? 118 : 154;
    const rOuter = size / 2 - 6;
    const rInner = Math.round(rOuter * 0.67);
    const colors = opts.colors || PALETTE;

    const svg = svgBox.append("svg").attr("width", size).attr("height", size).on("mouseleave", hideTooltip);
    const g = svg.append("g").attr("transform", `translate(${size / 2},${size / 2})`);

    const pie = d3.pie().value(d => d.value).sort(null).padAngle(0.02);
    const arc = d3.arc().innerRadius(rInner).outerRadius(rOuter).cornerRadius(3);
    const arcActive = d3.arc().innerRadius(rInner).outerRadius(rOuter + 3).cornerRadius(3);

    const tDonut = dur(340);
    const paths = g.selectAll("path")
      .data(pie(data))
      .join("path")
      .attr("fill", (d, i) => d.data.color || colors[i % colors.length])
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.data.key) ? 1 : 0.25)
      .attr("stroke", d => (opts.activeKey && opts.activeKey === d.data.key) ? "#0F172A" : "none")
      .attr("stroke-width", d => (opts.activeKey && opts.activeKey === d.data.key) ? 1.6 : 0)
      .style("cursor", opts.onClick ? "pointer" : "default");

    if (tDonut > 0) {
      paths.transition()
        .duration(tDonut)
        .ease(d3.easeCubicOut)
        .attrTween("d", d => {
          const useArc = (opts.activeKey && opts.activeKey === d.data.key) ? arcActive : arc;
          const interp = d3.interpolate({ startAngle: d.startAngle, endAngle: d.startAngle }, d);
          return t => useArc(interp(t));
        });
    } else {
      paths.attr("d", d => (opts.activeKey && opts.activeKey === d.data.key) ? arcActive(d) : arc(d));
    }

    if (opts.onClick) {
      paths
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", d => `${d.data.label}: ${opts.valueFmt ? opts.valueFmt(d.data.value) : fmtInt(d.data.value)} (${fmtPct(d.data.pct)})`)
        .on("click", (_, d) => { hideTooltip(); opts.onClick(d.data.key); })
        .on("keydown", (event, d) => makeKeyHandler(opts.onClick, d.data.key)(event));
    }

    paths
      .on("mousemove", (event, d) => {
        const valText = opts.valueFmt ? opts.valueFmt(d.data.value) : fmtInt(d.data.value);
        showTooltip(`
          <div class="tt-title">${escHtml(d.data.label)}</div>
          <div class="tt-row"><span class="tt-label">Nilai:</span><span class="tt-val">${escHtml(valText)}</span></div>
          <div class="tt-row"><span class="tt-label">Persentase:</span><span class="tt-val">${fmtPct(d.data.pct)}</span></div>
          ${renderExtraRowsHtml(d.data.extraRows)}
        `, event);
      })
      .on("mouseleave", hideTooltip);

    // Center Total / Dominant Label
    if (opts.centerValue) {
      g.append("text")
        .attr("y", -2)
        .attr("text-anchor", "middle")
        .attr("font-size", stacked ? 16 : 17.5)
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
      const isSelected = opts.activeKey && opts.activeKey === d.key;
      const row = legBox.append("div")
        .attr("class", "donut-leg-row")
        .style("opacity", (!opts.activeKey || isSelected) ? 1 : 0.4)
        .style("font-weight", isSelected ? "700" : null);

      if (opts.onClick) {
        row
          .attr("tabindex", "0")
          .attr("role", "button")
          .attr("aria-label", `${d.label}: ${opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value)} (${fmtPct(d.pct)})`)
          .on("click", () => { hideTooltip(); opts.onClick(d.key); })
          .on("keydown", makeKeyHandler(opts.onClick, d.key));
      } else {
        row.style("cursor", "default");
      }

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
    const tTrack = dur(320);
    const fills = g.selectAll(".track-fill")
      .data(data)
      .join("rect")
      .attr("x", 0)
      .attr("y", d => y(d.label))
      .attr("width", tTrack > 0 ? 0 : d => Math.max(6, x(d.value)))
      .attr("height", Math.min(18, y.bandwidth()))
      .attr("rx", 6)
      .attr("fill", (d, i) => d.color || colors[i % colors.length])
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.26)
      .attr("stroke", d => (opts.activeKey && opts.activeKey === d.key) ? "#0F172A" : "none")
      .attr("stroke-width", d => (opts.activeKey && opts.activeKey === d.key) ? 1.4 : 0)
      .style("cursor", opts.onClick ? "pointer" : "default");

    if (tTrack > 0) {
      fills.transition()
        .duration(tTrack)
        .ease(d3.easeCubicOut)
        .attr("width", d => Math.max(6, x(d.value)));
    }

    // Invisible full-row hit rect so short bars are still easy to click/hover
    const hits = g.selectAll(".track-hit")
      .data(data)
      .join("rect")
      .attr("x", -leftM)
      .attr("y", d => y(d.label) - 3)
      .attr("width", width)
      .attr("height", Math.min(18, y.bandwidth()) + 6)
      .attr("fill", "transparent")
      .style("cursor", opts.onClick ? "pointer" : "default");

    if (opts.onClick) {
      hits
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", d => `${d.label}: ${opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value)}`)
        .on("click", (_, d) => { hideTooltip(); opts.onClick(d.key); })
        .on("keydown", (event, d) => makeKeyHandler(opts.onClick, d.key)(event));
    }

    hits
      .on("mousemove", (event, d) => {
        const valText = opts.valueFmt ? opts.valueFmt(d.value) : fmtInt(d.value);
        showTooltip(`
          <div class="tt-title">${escHtml(d.label)}</div>
          <div class="tt-row"><span class="tt-label">${escHtml(opts.metricLabel || "Jumlah")}:</span><span class="tt-val">${escHtml(valText)}</span></div>
          ${d.pct !== undefined ? `<div class="tt-row"><span class="tt-label">Proporsi:</span><span class="tt-val">${fmtPct(d.pct)}</span></div>` : ""}
          ${renderExtraRowsHtml(d.extraRows)}
        `, event);
      })
      .on("mouseleave", hideTooltip);

    // Keep reference for readability
    void fills;

    // Left category labels (clamp dynamically to leftM so labels never clip off left SVG edge)
    const maxChars = Math.max(12, Math.floor((leftM - 16) / 6.3));
    g.selectAll(".track-lbl")
      .data(data)
      .join("text")
      .attr("x", -10)
      .attr("y", d => y(d.label) + Math.min(18, y.bandwidth()) / 2 + 4)
      .attr("text-anchor", "end")
      .attr("font-size", 11.5)
      .attr("font-weight", d => opts.activeKey && opts.activeKey === d.key ? 700 : 500)
      .attr("fill", d => opts.activeKey && opts.activeKey === d.key ? "#0F172A" : "#334155")
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.42)
      .style("pointer-events", "none")
      .text(d => d.label.length > maxChars ? `${d.label.slice(0, maxChars - 1)}…` : d.label);

    // Right value + optional pct labels
    g.selectAll(".track-val")
      .data(data)
      .join("text")
      .attr("x", iw + 10)
      .attr("y", d => y(d.label) + Math.min(18, y.bandwidth()) / 2 + 4)
      .attr("font-size", 11.5)
      .attr("font-weight", 700)
      .attr("fill", "#0F172A")
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.42)
      .style("pointer-events", "none")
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

    const groups = g.selectAll(".grp")
      .data(data)
      .join("g")
      .attr("transform", d => `translate(${x0(d.label)},0)`)
      .attr("opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 1 : 0.25);

    const tGrp = dur(320);
    const grossBars = groups.append("rect")
      .attr("x", x1("gross"))
      .attr("y", tGrp > 0 ? ih : d => y(d.gross))
      .attr("width", x1.bandwidth())
      .attr("height", tGrp > 0 ? 0 : d => Math.max(2, ih - y(d.gross)))
      .attr("rx", 4)
      .attr("fill", "#DCE7EE");

    const netBars = groups.append("rect")
      .attr("x", x1("net"))
      .attr("y", tGrp > 0 ? ih : d => y(d.net))
      .attr("width", x1.bandwidth())
      .attr("height", tGrp > 0 ? 0 : d => Math.max(2, ih - y(d.net)))
      .attr("rx", 4)
      .attr("fill", "#4F6575")
      .attr("stroke", d => (opts.activeKey && opts.activeKey === d.key) ? "#0F172A" : "none")
      .attr("stroke-width", d => (opts.activeKey && opts.activeKey === d.key) ? 1.5 : 0);

    if (tGrp > 0) {
      grossBars.transition().duration(tGrp).ease(d3.easeCubicOut)
        .attr("y", d => y(d.gross))
        .attr("height", d => Math.max(2, ih - y(d.gross)));
      netBars.transition().duration(tGrp).ease(d3.easeCubicOut)
        .attr("y", d => y(d.net))
        .attr("height", d => Math.max(2, ih - y(d.net)));
    }

    const hits = groups.append("rect")
      .attr("x", 0).attr("y", 0).attr("width", x0.bandwidth()).attr("height", ih).attr("fill", "transparent")
      .style("cursor", opts.onClick ? "pointer" : "default");

    if (opts.onClick) {
      hits
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", d => `${d.label}: Gross ${fmtMoneyCompact(d.gross)}, Net ${fmtMoneyCompact(d.net)}`)
        .on("click", (_, d) => { hideTooltip(); opts.onClick(d.key); })
        .on("keydown", (event, d) => makeKeyHandler(opts.onClick, d.key)(event));
    }

    hits
      .on("mousemove", (event, d) => {
        const marginPct = d.net > 0 ? (d.profit / d.net) * 100 : 0;
        showTooltip(`
          <div class="tt-title">${escHtml(d.label)}</div>
          <div class="tt-row"><span class="tt-label">Gross Sales:</span><span class="tt-val">${fmtMoneyCompact(d.gross)}</span></div>
          <div class="tt-row"><span class="tt-label">Net Sales:</span><span class="tt-val">${fmtMoneyCompact(d.net)}</span></div>
          <div class="tt-row"><span class="tt-label">Profit:</span><span class="tt-val">${fmtMoneyCompact(d.profit)}</span></div>
          <div class="tt-row"><span class="tt-label">Margin:</span><span class="tt-val">${fmtPct(marginPct)}</span></div>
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

    const tStack = dur(320);
    data.forEach(row => {
      let acc = 0;
      const isSelectedRow = opts.activeKey && opts.activeKey === row.key;
      const rowOpacity = (!opts.activeKey || isSelectedRow) ? 1 : 0.25;
      const rowG = g.append("g");
      if (opts.onClick) {
        rowG
          .attr("tabindex", "0")
          .attr("role", "button")
          .attr("aria-label", `${row.label}: total ${fmtInt(row.total)} pesanan`)
          .style("cursor", "pointer")
          .on("click", () => {
            hideTooltip();
            opts.onClick(row.key);
          })
          .on("keydown", event => makeKeyHandler(opts.onClick, row.key)(event));
      }

      row.parts.forEach(p => {
        if (p.count <= 0) return;
        const xStart = x(acc);
        const w = Math.max(1, x(acc + p.count) - xStart);
        const rect = rowG.append("rect")
          .attr("x", tStack > 0 ? 0 : xStart)
          .attr("y", y(row.label))
          .attr("width", tStack > 0 ? 0 : w)
          .attr("height", Math.min(22, y.bandwidth()))
          .attr("fill", statusColors[p.status] || "#94A3B8")
          .attr("opacity", rowOpacity)
          .attr("stroke", "#FFFFFF")
          .attr("stroke-width", 1)
          .on("mousemove", event => {
            showTooltip(`
              <div class="tt-title">${escHtml(row.label)} • ${escHtml(p.status)}</div>
              <div class="tt-row"><span class="tt-label">Pesanan:</span><span class="tt-val">${fmtInt(p.count)}</span></div>
              <div class="tt-row"><span class="tt-label">Proporsi:</span><span class="tt-val">${fmtPct(p.pct)}</span></div>
            `, event);
          })
          .on("mouseleave", hideTooltip);
        if (tStack > 0) {
          rect.transition().duration(tStack).ease(d3.easeCubicOut)
            .attr("x", xStart)
            .attr("width", w);
        }
        acc += p.count;
      });

      if (isSelectedRow && row.total > 0) {
        rowG.append("rect")
          .attr("x", 0)
          .attr("y", y(row.label))
          .attr("width", Math.max(2, x(row.total)))
          .attr("height", Math.min(22, y.bandwidth()))
          .attr("fill", "none")
          .attr("stroke", "#0F172A")
          .attr("stroke-width", 1.5)
          .style("pointer-events", "none");
      }

      rowG.append("text")
        .attr("x", x(row.total) + 8)
        .attr("y", y(row.label) + Math.min(22, y.bandwidth()) / 2 + 4)
        .attr("font-size", 11.5)
        .attr("font-weight", isSelectedRow ? 700 : 600)
        .attr("fill", "#0F172A")
        .attr("opacity", rowOpacity)
        .text(fmtInt(row.total));
    });

    g.append("g").attr("class", "axis").call(d3.axisLeft(y).tickSize(0)).select(".domain").remove();
  }

  // 7. Channel x Payment Method Failure Rate Heatmap (Page 3)
  function renderChannelPaymentHeatmap(target, data, opts = {}) {
    const ctx = prepContainer(target, 760);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const channels = opts.channels || Array.from(new Set(data.map(d => d.channel)));
    const methods = opts.methods || Array.from(new Set(data.map(d => d.method)));
    const shortMethod = m => {
      if (m === "Buy Now Pay Later") return "BNPL";
      if (m === "Cash on Delivery") return "COD";
      if (m === "Digital Wallet") return "E-Wallet";
      if (m === "Bank Transfer") return "Transfer";
      return m;
    };

    const cellH = 38;
    const margin = { top: 28, right: 20, bottom: 32, left: 108 };
    const height = margin.top + margin.bottom + channels.length * cellH;
    const iw = Math.max(200, width - margin.left - margin.right);
    const ih = channels.length * cellH;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const x = d3.scaleBand().domain(methods).range([0, iw]).padding(0.08);
    const y = d3.scaleBand().domain(channels).range([0, ih]).padding(0.12);

    const minR = d3.min(data, d => d.failRate) || 0;
    const maxR = Math.max(d3.max(data, d => d.failRate) || 10, minR + 0.5);
    const color = d3.scaleLinear()
      .domain([minR, (minR + maxR) / 2, maxR])
      .range(["#E4EFF6", "#F4D392", "#D97742"]);

    const cells = g.selectAll(".hm-cell")
      .data(data)
      .join("g")
      .attr("transform", d => `translate(${x(d.method)},${y(d.channel)})`)
      .style("cursor", opts.onClick ? "pointer" : "default");

    const tHm = dur(240);
    const hmTargetOpacity = d => {
      if (!opts.activeChannel && !opts.activeMethod) return 1;
      const chMatch = !opts.activeChannel || opts.activeChannel === d.channel;
      const pmMatch = !opts.activeMethod || opts.activeMethod === d.method;
      return chMatch && pmMatch ? 1 : 0.35;
    };

    const hmRects = cells.append("rect")
      .attr("width", x.bandwidth())
      .attr("height", y.bandwidth())
      .attr("rx", 6)
      .attr("fill", d => d.total > 0 ? color(d.failRate) : "#F1F5F9")
      .attr("stroke", d => {
        const chMatch = !opts.activeChannel || opts.activeChannel === d.channel;
        const pmMatch = !opts.activeMethod || opts.activeMethod === d.method;
        return (opts.activeChannel || opts.activeMethod) && chMatch && pmMatch ? "#0F172A" : "#FFFFFF";
      })
      .attr("stroke-width", d => {
        const chMatch = !opts.activeChannel || opts.activeChannel === d.channel;
        const pmMatch = !opts.activeMethod || opts.activeMethod === d.method;
        return (opts.activeChannel || opts.activeMethod) && chMatch && pmMatch ? 2 : 1.5;
      })
      .attr("opacity", tHm > 0 ? 0 : hmTargetOpacity);

    if (tHm > 0) {
      hmRects.transition().duration(tHm).attr("opacity", hmTargetOpacity);
    }

    cells.append("text")
      .attr("x", x.bandwidth() / 2)
      .attr("y", y.bandwidth() / 2 + 4)
      .attr("text-anchor", "middle")
      .attr("font-size", width < 640 ? 10 : 11.2)
      .attr("font-weight", 700)
      .attr("fill", d => d.failRate >= (minR + (maxR - minR) * 0.72) ? "#FFFFFF" : "#0F172A")
      .style("pointer-events", "none")
      .text(d => d.total > 0 ? fmtPct(d.failRate, 2) : "-");

    if (opts.onClick) {
      cells
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", d => `${d.channel} × ${d.method}: gagal bayar ${fmtPct(d.failRate, 2)}`)
        .on("click", (_, d) => { hideTooltip(); opts.onClick(d.channel, d.method); })
        .on("keydown", (event, d) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            hideTooltip();
            opts.onClick(d.channel, d.method);
          }
        });
    }

    cells
      .on("mousemove", (event, d) => {
        showTooltip(`
          <div class="tt-title">${escHtml(d.channel)} • ${escHtml(d.method)}</div>
          <div class="tt-row"><span class="tt-label">Total Pesanan:</span><span class="tt-val">${fmtInt(d.total)}</span></div>
          <div class="tt-row"><span class="tt-label">Gagal Bayar:</span><span class="tt-val">${fmtInt(d.failed)} (${fmtPct(d.failRate, 2)})</span></div>
          <div class="tt-row"><span class="tt-label">Dibatalkan:</span><span class="tt-val">${fmtInt(d.cancelled)} (${fmtPct(d.cancelRate, 2)})</span></div>
        `, event);
      })
      .on("mouseleave", hideTooltip);

    g.append("g")
      .attr("class", "axis")
      .call(d3.axisTop(x).tickSize(0).tickFormat(shortMethod))
      .select(".domain").remove();

    g.append("g")
      .attr("class", "axis")
      .call(d3.axisLeft(y).tickSize(0))
      .select(".domain").remove();

    // Compact legend at bottom
    const lg = svg.append("g").attr("transform", `translate(${margin.left},${margin.top + ih + 14})`);
    const lgW = 130;
    const lgId = `hm-leg-${Math.random().toString(36).slice(2, 7)}`;
    const defs = svg.append("defs");
    const lgGrad = defs.append("linearGradient").attr("id", lgId);
    lgGrad.append("stop").attr("offset", "0%").attr("stop-color", "#E4EFF6");
    lgGrad.append("stop").attr("offset", "50%").attr("stop-color", "#F4D392");
    lgGrad.append("stop").attr("offset", "100%").attr("stop-color", "#D97742");

    lg.append("text").attr("x", 0).attr("y", 7).attr("font-size", 10.2).attr("fill", "#64748B")
      .text(`Risiko Gagal Bayar: ${fmtPct(minR, 2)}`);
    const barX = 136;
    lg.append("rect").attr("x", barX).attr("y", -1).attr("width", lgW).attr("height", 9).attr("rx", 4).attr("fill", `url(#${lgId})`);
    lg.append("text").attr("x", barX + lgW + 8).attr("y", 7).attr("font-size", 10.2).attr("fill", "#64748B")
      .text(`${fmtPct(maxR, 2)} (klik sel untuk filter silang)`);
  }

  // 8. Scatter / Bubble Chart: Discount Rate % vs Profit Margin % per Category (Page 2)
  function renderDiscountMarginScatter(target, data, opts = {}) {
    const ctx = prepContainer(target, 760);
    if (!ctx) return;
    const { el, width } = ctx;
    if (!data || !data.length) return emptyState(el);

    const height = opts.height || 265;
    const margin = { top: 24, right: 30, bottom: 38, left: 54 };
    const iw = Math.max(200, width - margin.left - margin.right);
    const ih = height - margin.top - margin.bottom;

    const svg = makeSvg(el, width, height);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const xVals = data.map(d => d.discountRate);
    const yVals = data.map(d => d.marginPct);
    const xMinRaw = d3.min(xVals);
    const xMaxRaw = d3.max(xVals);
    const yMinRaw = d3.min(yVals);
    const yMaxRaw = d3.max(yVals);

    const xSpan = Math.max(xMaxRaw - xMinRaw, 1.5);
    const ySpan = Math.max(yMaxRaw - yMinRaw, 2.0);
    const x = d3.scaleLinear()
      .domain([Math.max(0, xMinRaw - xSpan * 0.18), xMaxRaw + xSpan * 0.18])
      .nice(5)
      .range([0, iw]);
    const y = d3.scaleLinear()
      .domain([Math.max(0, yMinRaw - ySpan * 0.18), yMaxRaw + ySpan * 0.18])
      .nice(5)
      .range([ih, 0]);

    const maxNet = d3.max(data, d => d.netSales) || 1;
    const minNet = d3.min(data, d => d.netSales) || 0;
    const rScale = d3.scaleSqrt()
      .domain([Math.min(minNet, maxNet * 0.2), maxNet])
      .range([7, 20]);

    // Gridlines
    g.append("g")
      .attr("class", "grid-line")
      .call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(""))
      .select(".domain").remove();
    g.append("g")
      .attr("class", "grid-line")
      .attr("transform", `translate(0,${ih})`)
      .call(d3.axisBottom(x).ticks(5).tickSize(-ih).tickFormat(""))
      .select(".domain").remove();

    // Average Reference Lines (X & Y)
    const avgDisc = opts.avgDiscount ?? d3.mean(data, d => d.discountRate);
    const avgMarg = opts.avgMargin ?? d3.mean(data, d => d.marginPct);

    if (Number.isFinite(avgDisc)) {
      g.append("line")
        .attr("x1", x(avgDisc)).attr("x2", x(avgDisc))
        .attr("y1", 0).attr("y2", ih)
        .attr("stroke", "#94A3B8")
        .attr("stroke-width", 1.2)
        .attr("stroke-dasharray", "4,4");
      g.append("text")
        .attr("x", Math.min(iw - 4, x(avgDisc) + 5))
        .attr("y", 10)
        .attr("font-size", 9.8)
        .attr("font-weight", 600)
        .attr("fill", "#64748B")
        .text(`Rerata Diskon ${fmtPct(avgDisc, 2)}`);
    }

    if (Number.isFinite(avgMarg)) {
      g.append("line")
        .attr("x1", 0).attr("x2", iw)
        .attr("y1", y(avgMarg)).attr("y2", y(avgMarg))
        .attr("stroke", "#E5B060")
        .attr("stroke-width", 1.35)
        .attr("stroke-dasharray", "5,4");
      g.append("text")
        .attr("x", 4)
        .attr("y", Math.max(10, y(avgMarg) - 5))
        .attr("font-size", 9.8)
        .attr("font-weight", 600)
        .attr("fill", "#92400E")
        .text(`Rerata Margin ${fmtPct(avgMarg, 1)}`);
    }

    const sortedByNet = [...data].sort((a, b) => b.netSales - a.netSales);
    const tSc = dur(320);

    const nodes = g.selectAll(".scatter-node")
      .data(sortedByNet, d => d.key)
      .join("g")
      .attr("class", "scatter-node")
      .attr("transform", d => `translate(${x(d.discountRate)},${y(d.marginPct)})`)
      .style("cursor", opts.onClick ? "pointer" : "default");

    const circles = nodes.append("circle")
      .attr("r", tSc > 0 ? 0 : d => rScale(d.netSales))
      .attr("fill", d => {
        if (opts.activeKey && opts.activeKey === d.key) return "#E5B060";
        return d.marginPct >= avgMarg ? "#7DA7BE" : "#E5B060";
      })
      .attr("fill-opacity", d => (!opts.activeKey || opts.activeKey === d.key) ? 0.78 : 0.22)
      .attr("stroke", d => (opts.activeKey && opts.activeKey === d.key) ? "#0F172A" : "#4F6575")
      .attr("stroke-width", d => (opts.activeKey && opts.activeKey === d.key) ? 2.2 : 1.3);

    if (tSc > 0) {
      circles.transition().duration(tSc).ease(d3.easeCubicOut).attr("r", d => rScale(d.netSales));
    }

    if (opts.onClick) {
      nodes
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", d => `${d.label}: Diskon ${fmtPct(d.discountRate, 2)}, Margin ${fmtPct(d.marginPct, 1)}, Net Sales ${fmtMoneyCompact(d.netSales)}`)
        .on("click", (_, d) => { hideTooltip(); opts.onClick(d.key); })
        .on("keydown", (event, d) => makeKeyHandler(opts.onClick, d.key)(event));
    }

    nodes
      .on("mousemove", (event, d) => {
        showTooltip(`
          <div class="tt-title">${escHtml(d.label)}</div>
          <div class="tt-row"><span class="tt-label">Tingkat Diskon:</span><span class="tt-val">${fmtPct(d.discountRate, 2)}</span></div>
          <div class="tt-row"><span class="tt-label">Profit Margin:</span><span class="tt-val">${fmtPct(d.marginPct, 1)}</span></div>
          <div class="tt-row"><span class="tt-label">Net Sales:</span><span class="tt-val">${fmtMoneyCompact(d.netSales)}</span></div>
          <div class="tt-row"><span class="tt-label">Profit:</span><span class="tt-val">${fmtMoneyCompact(d.profit)}</span></div>
          <div class="tt-row"><span class="tt-label">Total Diskon:</span><span class="tt-val">${fmtMoneyCompact(d.discount)}</span></div>
        `, event);
      })
      .on("mouseleave", hideTooltip);

    // Pick notable categories to label while avoiding label overlaps
    const highMarg = [...data].sort((a, b) => b.marginPct - a.marginPct)[0];
    const lowMarg = [...data].sort((a, b) => a.marginPct - b.marginPct)[0];
    const highDisc = [...data].sort((a, b) => b.discountRate - a.discountRate)[0];
    const mustLabel = new Set([
      ...sortedByNet.slice(0, 4).map(d => d.key),
      highMarg?.key,
      lowMarg?.key,
      highDisc?.key,
      opts.activeKey
    ].filter(Boolean));

    const placedBoxes = [];
    sortedByNet.filter(d => mustLabel.has(d.key)).forEach(d => {
      const cx = x(d.discountRate);
      const cy = y(d.marginPct);
      const r = rScale(d.netSales);
      const ly = cy - r - 5 < 10 ? cy + r + 11 : cy - r - 5;
      const lbl = d.label.length > 18 ? `${d.label.slice(0, 17)}…` : d.label;
      const bw = lbl.length * 6;
      const bx0 = Math.max(bw / 2, Math.min(iw - bw / 2, cx)) - bw / 2;
      const box = { x0: bx0, x1: bx0 + bw, y0: ly - 9, y1: ly + 3 };
      const collides = placedBoxes.some(b =>
        !(box.x1 < b.x0 - 4 || box.x0 > b.x1 + 4 || box.y1 < b.y0 - 2 || box.y0 > b.y1 + 2)
      );
      if (!collides || d.key === opts.activeKey) {
        placedBoxes.push(box);
        g.append("text")
          .attr("x", Math.max(bw / 2, Math.min(iw - bw / 2, cx)))
          .attr("y", ly)
          .attr("text-anchor", "middle")
          .attr("font-size", 10.2)
          .attr("font-weight", d.key === opts.activeKey ? 700 : 600)
          .attr("fill", "#0F172A")
          .style("pointer-events", "none")
          .style("paint-order", "stroke")
          .style("stroke", "#FFFFFF")
          .style("stroke-width", "3.5px")
          .text(lbl);
      }
    });

    // Axes + Titles
    g.append("g")
      .attr("class", "axis")
      .attr("transform", `translate(0,${ih})`)
      .call(d3.axisBottom(x).ticks(5).tickSize(0).tickPadding(6).tickFormat(v => `${v.toFixed(1)}%`))
      .select(".domain").remove();

    g.append("g")
      .attr("class", "axis")
      .call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(7).tickFormat(v => `${v.toFixed(0)}%`))
      .select(".domain").remove();

    svg.append("text")
      .attr("x", margin.left + iw / 2)
      .attr("y", height - 5)
      .attr("text-anchor", "middle")
      .attr("font-size", 10.5)
      .attr("font-weight", 600)
      .attr("fill", "#64748B")
      .text("Tingkat Diskon (% dari Gross Sales)");

    svg.append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -(margin.top + ih / 2))
      .attr("y", 14)
      .attr("text-anchor", "middle")
      .attr("font-size", 10.5)
      .attr("font-weight", 600)
      .attr("fill", "#64748B")
      .text("Profit Margin (%)");
  }

  return {
    PALETTE,
    hideTooltip,
    fmtMoneyCompact,
    fmtMoneyAxis,
    fmtInt,
    fmtPct,
    renderAreaLineChart,
    renderKpiBullet,
    renderVerticalColumns,
    renderDonutWithLegend,
    renderTrackBars,
    renderGroupedGrossNet,
    renderStackedChannelStatus,
    renderChannelPaymentHeatmap,
    renderDiscountMarginScatter
  };
})();
