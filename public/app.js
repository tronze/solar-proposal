const state = {
  config: null,
  candidates: [],
  selectedId: null,
  map: {
    center: { lat: 37.5665, lon: 126.978 },
    zoom: 12,
    dragging: false,
    lastPoint: null
  }
};

const els = {
  dataSource: document.querySelector("#dataSource"),
  candidateCount: document.querySelector("#candidateCount"),
  refreshButton: document.querySelector("#refreshButton"),
  rankList: document.querySelector("#rankList"),
  detailPanel: document.querySelector("#detailPanel"),
  map: document.querySelector("#map"),
  zoomIn: document.querySelector("#zoomIn"),
  zoomOut: document.querySelector("#zoomOut")
};

init();

async function init() {
  state.config = await fetchJson("/api/config");
  state.map.center = state.config.defaultCenter;
  state.map.zoom = state.config.defaultCenter.zoom;
  bindMap();
  bindControls();
  await loadCandidates();
}

async function loadCandidates() {
  els.rankList.innerHTML = `<div class="empty-state">서울 후보 건물을 분석 중입니다.</div>`;
  const data = await fetchJson("/api/candidates");
  state.candidates = data.candidates;
  state.selectedId = state.candidates[0]?.id || null;
  els.candidateCount.textContent = String(state.candidates.length);
  els.dataSource.textContent = `${data.city} · ${state.candidates[0]?.solar.source || "일조량 데이터"}`;
  renderRankList();
  renderDetail();
  focusSelected();
  renderMap();
}

function bindControls() {
  els.refreshButton.addEventListener("click", loadCandidates);
  els.zoomIn.addEventListener("click", () => setZoom(state.map.zoom + 1));
  els.zoomOut.addEventListener("click", () => setZoom(state.map.zoom - 1));
  window.addEventListener("resize", renderMap);
}

function bindMap() {
  els.map.addEventListener("pointerdown", (event) => {
    state.map.dragging = true;
    state.map.lastPoint = { x: event.clientX, y: event.clientY };
    els.map.setPointerCapture(event.pointerId);
  });

  els.map.addEventListener("pointermove", (event) => {
    if (!state.map.dragging) return;
    const point = { x: event.clientX, y: event.clientY };
    const dx = point.x - state.map.lastPoint.x;
    const dy = point.y - state.map.lastPoint.y;
    panBy(dx, dy);
    state.map.lastPoint = point;
  });

  els.map.addEventListener("pointerup", () => {
    state.map.dragging = false;
  });

  els.map.addEventListener("wheel", (event) => {
    event.preventDefault();
    setZoom(state.map.zoom + (event.deltaY < 0 ? 1 : -1));
  });
}

function renderRankList() {
  els.rankList.innerHTML = state.candidates
    .map((candidate, index) => {
      const active = candidate.id === state.selectedId ? " active" : "";
      return `
        <button class="rank-card${active}" type="button" data-id="${candidate.id}">
          <span class="rank-number">${index + 1}</span>
          <span>
            <h3>${candidate.name}</h3>
            <p class="meta">${candidate.address}<br />${candidate.type} · 지붕 ${formatNumber(candidate.roofAreaM2)}m2</p>
            <span class="score-row">
              <strong class="score">${candidate.score}</strong>
              <span class="chip">${candidate.estimatedAnnualMwh.toLocaleString()} MWh/년</span>
            </span>
          </span>
        </button>
      `;
    })
    .join("");

  els.rankList.querySelectorAll(".rank-card").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedId = button.dataset.id;
      renderRankList();
      renderDetail();
      focusSelected();
      renderMap();
    });
  });
}

async function renderDetail() {
  const candidate = selectedCandidate();
  if (!candidate) return;

  els.detailPanel.innerHTML = `
    <div class="detail-title">
      <div>
        <h2>${candidate.name}</h2>
        <p class="meta">${candidate.address}<br />${candidate.type}</p>
      </div>
      <div class="big-score"><strong>${candidate.score}</strong><span>점</span></div>
    </div>

    <div class="metrics">
      <div class="metric"><span>일사량</span><strong>${candidate.solar.annualKwhM2Day} kWh/m2/day</strong></div>
      <div class="metric"><span>추정 설비용량</span><strong>${formatNumber(candidate.estimatedCapacityKw)} kW</strong></div>
      <div class="metric"><span>예상 발전량</span><strong>${formatNumber(candidate.estimatedAnnualMwh)} MWh/년</strong></div>
      <div class="metric"><span>음영 위험</span><strong>${Math.round(candidate.shadeRisk * 100)}%</strong></div>
    </div>

    <div class="analysis" id="analysis">
      <span class="verdict">분석 중</span>
      <p class="meta" style="margin-top: 12px;">OpenAI 또는 로컬 분석기로 지붕 설치 유효성을 정리하고 있습니다.</p>
    </div>
  `;

  const { analysis } = await fetchJson("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: candidate.id })
  });

  if (candidate.id !== state.selectedId) return;
  document.querySelector("#analysis").innerHTML = `
    <span class="verdict">${analysis.verdict}</span>
    <p class="meta" style="margin-top: 12px;">${analysis.summary}</p>
    ${renderList("강점", analysis.strengths)}
    ${renderList("리스크", analysis.risks)}
    ${renderList("다음 확인", analysis.nextChecks)}
  `;
}

function renderList(title, items) {
  return `
    <h3>${title}</h3>
    <ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>
  `;
}

function renderMap() {
  const { width, height } = els.map.getBoundingClientRect();
  if (!width || !height || !state.config) return;

  const zoom = state.map.zoom;
  const center = lonLatToWorld(state.map.center.lon, state.map.center.lat, zoom);
  const startX = Math.floor((center.x - width / 2) / 256) - 1;
  const endX = Math.floor((center.x + width / 2) / 256) + 1;
  const startY = Math.floor((center.y - height / 2) / 256) - 1;
  const endY = Math.floor((center.y + height / 2) / 256) + 1;

  const tiles = [];
  for (let x = startX; x <= endX; x += 1) {
    for (let y = startY; y <= endY; y += 1) {
      const left = x * 256 - center.x + width / 2;
      const top = y * 256 - center.y + height / 2;
      tiles.push(
        `<img class="tile" src="${tileUrl(x, y, zoom)}" style="left:${left}px;top:${top}px" alt="" />`
      );
    }
  }

  const markers = state.candidates
    .map((candidate, index) => {
      const point = lonLatToWorld(candidate.lon, candidate.lat, zoom);
      const left = point.x - center.x + width / 2;
      const top = point.y - center.y + height / 2;
      const active = candidate.id === state.selectedId ? " active" : "";
      return `<button class="marker${active}" data-id="${candidate.id}" style="left:${left}px;top:${top}px" title="${candidate.name}"><span>${index + 1}</span></button>`;
    })
    .join("");

  els.map.innerHTML = tiles.join("") + markers;
  els.map.querySelectorAll(".marker").forEach((marker) => {
    marker.addEventListener("click", (event) => {
      event.stopPropagation();
      state.selectedId = marker.dataset.id;
      renderRankList();
      renderDetail();
      focusSelected();
      renderMap();
    });
  });
}

function focusSelected() {
  const candidate = selectedCandidate();
  if (!candidate) return;
  state.map.center = { lat: candidate.lat, lon: candidate.lon };
}

function panBy(dx, dy) {
  const center = lonLatToWorld(state.map.center.lon, state.map.center.lat, state.map.zoom);
  const next = worldToLonLat(center.x - dx, center.y - dy, state.map.zoom);
  state.map.center = { lat: next.lat, lon: next.lon };
  renderMap();
}

function setZoom(zoom) {
  state.map.zoom = Math.max(10, Math.min(17, zoom));
  renderMap();
}

function selectedCandidate() {
  return state.candidates.find((candidate) => candidate.id === state.selectedId);
}

function tileUrl(x, y, z) {
  return `/api/vworld-tile/${z}/${y}/${x}.png`;
}

function lonLatToWorld(lon, lat, zoom) {
  const scale = 256 * 2 ** zoom;
  const x = ((lon + 180) / 360) * scale;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldToLonLat(x, y, zoom) {
  const scale = 256 * 2 ** zoom;
  const lon = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lon, lat };
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${url} ${response.status}`);
  return response.json();
}

function formatNumber(value) {
  return Math.round(value).toLocaleString();
}
