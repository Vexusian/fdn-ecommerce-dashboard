// Satu state tunggal untuk menyinkronkan seluruh tab dan grafik D3.js
const state = {
  activeTab: "overview",
  year: "all",
  salesChannel: "all",
  customerSegment: "all",
  selectedCategory: null
};

function setupTabs() {
  const buttons = document.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      buttons.forEach((b) => b.classList.toggle("active", b === btn));
      panels.forEach((p) => p.classList.toggle("active", p.id === `tab-${state.activeTab}`));
      renderDashboard();
    });
  });
}

function setupFilters() {
  const yearEl = document.getElementById("filter-year");
  const channelEl = document.getElementById("filter-channel");
  const segmentEl = document.getElementById("filter-segment");
  const resetEl = document.getElementById("btn-reset");

  yearEl.addEventListener("change", (e) => {
    state.year = e.target.value;
    renderDashboard();
  });

  channelEl.addEventListener("change", (e) => {
    state.salesChannel = e.target.value;
    renderDashboard();
  });

  segmentEl.addEventListener("change", (e) => {
    state.customerSegment = e.target.value;
    renderDashboard();
  });

  resetEl.addEventListener("click", () => {
    state.year = "all";
    state.salesChannel = "all";
    state.customerSegment = "all";
    state.selectedCategory = null;
    yearEl.value = "all";
    channelEl.value = "all";
    segmentEl.value = "all";
    renderDashboard();
  });
}

function renderDashboard() {
  // TODO: Ganti placeholder ini dengan pembacaan data dari data/processed/*.csv atau *.json via d3.csv / d3.json
  // lalu hitung KPI dan gambar grafik sesuai state aktif.
  console.log("State dashboard aktif:", { ...state, d3Version: d3.version });
}

document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  setupFilters();
  renderDashboard();
});
