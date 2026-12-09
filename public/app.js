const tg = window.Telegram?.WebApp ?? null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const CENTER = { lat: 51.11006, lon: 17.03199 };
const FAV_KEY = "jd.favs.v2";
const REFRESH_MS = 25000;
const SHEET_MEDIUM = 0.46;
const SHEET_LARGE = 0.8;
const SHEET_MIN = 0.3;
const SHEET_MAX = 0.9;

const mapEl = document.getElementById("map");
const sheet = document.getElementById("sheet");
const sheetScroll = document.getElementById("sheetScroll");
const searchBtn = document.getElementById("searchBtn");
const locateBtn = document.getElementById("locateBtn");
const searchOverlay = document.getElementById("searchOverlay");
const searchInput = document.getElementById("searchInput");
const searchClear = document.getElementById("searchClear");
const searchCancel = document.getElementById("searchCancel");
const searchResults = document.getElementById("searchResults");
const lineOverlay = document.getElementById("lineOverlay");
const linePanel = document.getElementById("linePanel");
const toastEl = document.getElementById("toast");
const mapCredit = document.querySelector(".map-credit");

let map = null;
let stopLayer = null;
let userLayer = null;
let mapLightLayer = null;
let mapDarkLayer = null;
const markers = new Map();
const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");

const state = {
  view: "list",
  tab: "nearby",
  sheetDetent: "medium",
  user: null,
  nearby: [],
  favs: loadFavorites(),
  stop: null,
  departures: [],
  lineFilter: null,
  loadingStop: false,
  stopError: null,
  stopWarning: null,
  stopStale: false,
  lastUpdated: 0,
  lastStopId: null,
  lastEmptyRefreshAt: 0,
  stopToken: 0,
  nearbyToken: 0,
  warmTimer: null,
  refreshTimer: null,
  refreshingStop: false,
  locating: false,
  searchToken: 0,
  searchDebounce: null,
  searchStops: [],
  line: null,
  lineDir: 0,
  toastTimer: null,
  indexProgress: null,
};

const timeFormatter = new Intl.DateTimeFormat("pl-PL", {
  hour: "2-digit",
  minute: "2-digit",
});

/* ---------------- boot ---------------- */

initTelegram();
initMap();
initTheme();
bindUi();
renderStart();
loadNearby({ fit: true });
setTimeout(() => requestLocation({ silent: true }), 700);
setInterval(tick, 1000);

/* ---------------- telegram ---------------- */

function initTelegram() {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
  } catch {}
  try {
    tg.disableVerticalSwipes();
  } catch {}
  try {
    tg.MainButton?.hide();
  } catch {}
  try {
    tg.onEvent?.("viewportChanged", () => {
      setTimeout(() => {
        try {
          map?.invalidateSize();
        } catch {}
      }, 80);
    });
  } catch {}
  try {
    tg.onEvent?.("themeChanged", () => applyTheme());
  } catch {}
  try {
    tg.BackButton?.onClick(() => goBack());
    tg.BackButton?.hide();
  } catch {}
}

function haptic(style = "light") {
  try {
    tg?.HapticFeedback?.impactOccurred(style);
  } catch {}
}

function syncBackButton() {
  if (!tg?.BackButton) return;
  const visible = state.view === "stop" || !searchOverlay.hidden || !lineOverlay.hidden;
  try {
    if (visible) tg.BackButton.show();
    else tg.BackButton.hide();
  } catch {}
}

function goBack() {
  if (!lineOverlay.hidden) {
    closeLine();
    return;
  }
  if (!searchOverlay.hidden) {
    closeSearch();
    return;
  }
  if (state.view === "stop") {
    showList();
  }
}

/* ---------------- map ---------------- */

function initMap() {
  if (!window.L || !mapEl) return;
  try {
    map = L.map(mapEl, {
      zoomControl: false,
      attributionControl: false,
      preferCanvas: true,
      zoomSnap: 0.5,
    }).setView([CENTER.lat, CENTER.lon], 14);

    const tileOptions = { maxZoom: 19, maxNativeZoom: 16 };
    mapLightLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      tileOptions
    );
    mapDarkLayer = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      tileOptions
    );
    const initialTheme =
      document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    (initialTheme === "dark" ? mapDarkLayer : mapLightLayer).addTo(map);
    stopLayer =
      typeof L.markerClusterGroup === "function"
        ? L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 46,
            spiderfyOnMaxZoom: true,
            spiderfyDistanceMultiplier: 1.8,
            iconCreateFunction: (cluster) =>
              L.divIcon({
                className: "map-cluster-wrap",
                html: `<div class="map-cluster">${cluster.getChildCount()}</div>`,
                iconSize: [44, 44],
                iconAnchor: [22, 22],
              }),
          })
        : L.layerGroup();
    stopLayer.addTo(map);
    setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {}
    }, 250);
  } catch (error) {
    console.error("Mapa:", error);
    map = null;
  }
}

function initTheme() {
  if (themeMedia.addEventListener) themeMedia.addEventListener("change", applyTheme);
  else themeMedia.addListener?.(applyTheme);
  applyTheme();
}

function applyTheme() {
  const inTelegram = Boolean(tg?.initData);
  const tgScheme = tg?.colorScheme;
  const theme =
    inTelegram && (tgScheme === "dark" || tgScheme === "light")
      ? tgScheme
      : themeMedia.matches
        ? "dark"
        : "light";
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", theme === "dark" ? "#000000" : "#f2f2f7");
  }
  const bg = theme === "dark" ? "#000000" : "#f2f2f7";
  try {
    tg?.setHeaderColor?.(bg);
  } catch {}
  try {
    tg?.setBackgroundColor?.(bg);
  } catch {}
  applyMapTheme(theme);
}

function applyMapTheme(theme) {
  if (!map || !mapLightLayer || !mapDarkLayer) return;
  const show = theme === "dark" ? mapDarkLayer : mapLightLayer;
  const hide = theme === "dark" ? mapLightLayer : mapDarkLayer;
  if (map.hasLayer(hide)) map.removeLayer(hide);
  if (!map.hasLayer(show)) show.addTo(map);
}

function plotStops(stops = [], selectedId = null, { reveal = false } = {}) {
  if (!map || !stopLayer) return;
  stopLayer.clearLayers();
  markers.clear();
  const seen = new Set();

  for (const stop of stops) {
    if (!stop || !Number.isFinite(stop.x) || !Number.isFinite(stop.y) || seen.has(stop.id)) {
      continue;
    }
    seen.add(stop.id);
    const type = stop.types?.includes("tram") ? "tram" : "bus";
    const selected = stop.id === selectedId;
    const icon = L.divIcon({
      className: "map-pin-wrap",
      html: `<div class="map-pin ${type}${selected ? " selected" : ""}"><svg class="i"><use href="#i-${type}"></use></svg></div>`,
      iconSize: [38, 38],
      iconAnchor: [19, 19],
    });
    const marker = L.marker([stop.y, stop.x], { icon, keyboard: false }).addTo(stopLayer);
    marker.on("click", () => {
      haptic();
      openStop(stop.id);
    });
    markers.set(stop.id, marker);
  }

  if (reveal && selectedId) {
    const selected = stops.find((stop) => stop.id === selectedId);
    const marker = markers.get(selectedId);
    if (selected && marker) {
      if (typeof stopLayer.zoomToShowLayer === "function") {
        stopLayer.zoomToShowLayer(marker, () => flyToStop(selected));
      } else {
        flyToStop(selected);
      }
    }
  }
}

function drawUser() {
  if (!map) return;
  if (userLayer) {
    userLayer.remove();
    userLayer = null;
  }
  if (!state.user) return;
  const { lat, lon, accuracy } = state.user;
  userLayer = L.layerGroup().addTo(map);
  if (Number.isFinite(accuracy) && accuracy > 20 && accuracy < 600) {
    L.circle([lat, lon], {
      radius: accuracy,
      color: "#2f6bff",
      weight: 0,
      fillColor: "#2f6bff",
      fillOpacity: 0.07,
    }).addTo(userLayer);
  }
  L.circleMarker([lat, lon], {
    radius: 6,
    color: "#fbfaf7",
    weight: 3,
    fillColor: "#2f6bff",
    fillOpacity: 1,
  }).addTo(userLayer);
}

function fitStops(stops = []) {
  if (!map || !stops.length) return;
  const points = stops
    .filter((stop) => Number.isFinite(stop.x) && Number.isFinite(stop.y))
    .map((stop) => [stop.y, stop.x]);
  if (state.user) points.push([state.user.lat, state.user.lon]);
  if (!points.length) return;
  const bounds = L.latLngBounds(points);
  if (!bounds.isValid()) return;
  try {
    map.fitBounds(bounds, {
      paddingTopLeft: [26, 118],
      paddingBottomRight: [26, Math.round(window.innerHeight * 0.6)],
      maxZoom: 16,
      animate: true,
    });
  } catch {}
}

function flyToStop(stop) {
  if (!map || !stop) return;
  const zoom = 16;
  try {
    const point = map
      .project([stop.y, stop.x], zoom)
      .add([0, Math.round(window.innerHeight * 0.34)]);
    map.flyTo(map.unproject(point, zoom), zoom, { duration: 0.65 });
  } catch {}
}

/* ---------------- ui wiring ---------------- */

function updateMapCredit() {
  if (!mapCredit || !sheet) return;
  const rect = sheet.getBoundingClientRect();
  mapCredit.style.bottom = `${Math.max(10, window.innerHeight - rect.top + 10)}px`;
}

function setSheetDetent(detent, { animate = true } = {}) {
  const next = detent === "large" ? "large" : "medium";
  state.sheetDetent = next;
  const height =
    next === "large"
      ? Math.round(window.innerHeight * SHEET_LARGE)
      : Math.min(
          Math.round(window.innerHeight * 0.6),
          Math.max(340, Math.round(window.innerHeight * SHEET_MEDIUM))
        );
  if (!animate) sheet.style.transition = "none";
  sheet.style.height = `${height}px`;
  sheet.classList.toggle("large", next === "large");
  updateMapCredit();
  if (!animate) {
    requestAnimationFrame(() => {
      sheet.style.transition = "";
    });
  }
}

function initSheetDrag() {
  const grip = sheet.querySelector(".sheet-grip");
  if (!grip) return;

  let dragging = false;
  let moved = false;
  let toggleOnTap = false;
  let startY = 0;
  let startHeight = 0;

  const onDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    const target = event.target;
    const onGrip = Boolean(target.closest(".sheet-grip"));
    const head = target.closest(".sheet-head");
    const onHead = Boolean(head && !target.closest("button"));
    if (!onGrip && !onHead) return;
    event.preventDefault();
    dragging = true;
    moved = false;
    toggleOnTap = onGrip;
    startY = event.clientY;
    startHeight = sheet.getBoundingClientRect().height;
    sheet.style.transition = "none";
    sheet.classList.add("dragging");
    grip.classList.add("dragging");
    try {
      sheet.setPointerCapture(event.pointerId);
    } catch {}
  };

  const onMove = (event) => {
    if (!dragging) return;
    const delta = startY - event.clientY;
    if (Math.abs(delta) > 3) moved = true;
    const min = window.innerHeight * SHEET_MIN;
    const max = window.innerHeight * SHEET_MAX;
    const height = Math.max(min, Math.min(max, startHeight + delta));
    sheet.style.height = `${height}px`;
    updateMapCredit();
  };

  const finish = (event, cancelled = false) => {
    if (!dragging) return;
    dragging = false;
    sheet.classList.remove("dragging");
    grip.classList.remove("dragging");
    try {
      sheet.releasePointerCapture(event.pointerId);
    } catch {}
    sheet.style.transition = "";
    if (cancelled) {
      setSheetDetent(state.sheetDetent);
      return;
    }
    if (!moved) {
      if (toggleOnTap) {
        setSheetDetent(state.sheetDetent === "large" ? "medium" : "large");
        haptic("light");
      } else {
        setSheetDetent(state.sheetDetent);
      }
      return;
    }
    const ratio = sheet.getBoundingClientRect().height / window.innerHeight;
    const detent =
      Math.abs(ratio - SHEET_MEDIUM) <= Math.abs(ratio - SHEET_LARGE)
        ? "medium"
        : "large";
    setSheetDetent(detent);
    haptic("light");
  };

  sheet.addEventListener("pointerdown", onDown);
  sheet.addEventListener("pointermove", onMove);
  sheet.addEventListener("pointerup", (event) => finish(event, false));
  sheet.addEventListener("pointercancel", (event) => finish(event, true));
}

function bindUi() {
  initSheetDrag();
  setSheetDetent("medium", { animate: false });
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(updateMapCredit).observe(sheet);
  }
  window.addEventListener("resize", updateMapCredit);
  updateMapCredit();
  searchBtn?.addEventListener("click", openSearch);
  locateBtn?.addEventListener("click", () => requestLocation());
  searchCancel?.addEventListener("click", closeSearch);
  searchClear?.addEventListener("click", () => {
    searchInput.value = "";
    searchClear.hidden = true;
    state.searchToken += 1;
    renderSearchSuggestions();
    searchInput.focus();
  });

  searchInput?.addEventListener("input", onSearchInput);
  searchInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      const query = searchInput.value.trim();
      if (query.length >= 2) {
        clearTimeout(state.searchDebounce);
        runSearch(query);
      }
    }
    if (event.key === "Escape") closeSearch();
  });

  sheetScroll?.addEventListener("click", onSheetClick);
  searchResults?.addEventListener("click", (event) => {
    const card = event.target.closest("[data-stop]");
    if (!card) return;
    haptic();
    closeSearch();
    openStop(card.dataset.stop);
  });

  linePanel?.addEventListener("click", (event) => {
    if (event.target.closest('[data-act="line-close"]')) {
      closeLine();
      return;
    }
    const dirButton = event.target.closest("[data-dir]");
    if (dirButton) {
      state.lineDir = Number(dirButton.dataset.dir) || 0;
      renderLine();
      haptic();
    }
  });

  window.addEventListener("resize", () => {
    try {
      map?.invalidateSize();
    } catch {}
    setSheetDetent(state.sheetDetent, { animate: false });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.view === "stop") {
      refreshStop({ silent: true });
    }
  });
}

function onSheetClick(event) {
  const target = event.target;

  const tabButton = target.closest("[data-tab]");
  if (tabButton) {
    switchTab(tabButton.dataset.tab);
    return;
  }

  const stopButton = target.closest("[data-stop]");
  if (stopButton) {
    haptic();
    openStop(stopButton.dataset.stop);
    return;
  }

  const actionEl = target.closest("[data-act]");
  const action = actionEl?.dataset.act;

  if (action === "back") {
    showList();
    return;
  }
  if (action === "fav") {
    toggleFavorite();
    return;
  }
  if (action === "refresh") {
    refreshStop();
    return;
  }
  if (action === "retry-stop") {
    if (state.lastStopId) openStop(state.lastStopId);
    return;
  }
  if (action === "retry") {
    retryNearby();
    return;
  }
  if (action === "locate") {
    requestLocation();
    return;
  }
  if (action === "route") {
    const lineButton = target.closest("[data-line-id]");
    openLine(lineButton?.dataset.lineId);
    return;
  }

  const chip = target.closest("[data-line-filter]");
  if (chip) {
    setLineFilter(chip.getAttribute("data-line-filter"));
  }
}

/* ---------------- location ---------------- */

function requestLocation({ silent = false } = {}) {
  if (state.locating) return;
  if (!navigator.geolocation) {
    if (!silent) showToast("Brak dostępu do lokalizacji");
    return;
  }
  state.locating = true;
  locateBtn?.classList.add("busy");

  navigator.geolocation.getCurrentPosition(
    (position) => {
      state.locating = false;
      locateBtn?.classList.remove("busy");
      state.user = {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        accuracy: position.coords.accuracy,
      };
      const distanceToCity = haversineMeters(
        state.user.lat,
        state.user.lon,
        CENTER.lat,
        CENTER.lon
      );
      if (!Number.isFinite(distanceToCity) || distanceToCity > 60000) {
        state.user = null;
        drawUser();
        if (!silent) {
          showToast("Jesteś poza Wrocławiem — pokazuję centrum Wrocławia");
        }
        loadNearby({ fit: true });
        return;
      }
      drawUser();
      if (state.warmTimer) {
        clearTimeout(state.warmTimer);
        state.warmTimer = null;
      }
      if (state.view !== "stop") {
        loadNearby({ fit: true });
      } else {
        const list = state.tab === "favs" ? state.favs : state.nearby;
        plotStops(withSelected(list, state.stop), state.stop?.id ?? null);
      }
      haptic();
    },
    (error) => {
      state.locating = false;
      locateBtn?.classList.remove("busy");
      if (!silent) {
        const message =
          error.code === 1
            ? "Lokalizacja zablokowana — pokazuję centrum Wrocławia"
            : "Nie udało się ustalić lokalizacji — pokazuję centrum";
        showToast(message);
      }
      if (state.view !== "stop" && !state.nearby.length) {
        loadNearby({ fit: true });
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
  );
}

/* ---------------- nearby / list ---------------- */

async function loadNearby({ fit = false } = {}) {
  const token = ++state.nearbyToken;
  const center = state.user ?? CENTER;
  const url = `/api/nearby?lat=${encodeURIComponent(center.lat)}&lon=${encodeURIComponent(
    center.lon
  )}&limit=14`;

  try {
    const data = await api(url);
    if (token !== state.nearbyToken) return;
    state.nearby = Array.isArray(data.stops) ? data.stops : [];
    state.indexProgress = null;
    if (state.view !== "stop") {
      if (state.tab === "nearby") renderList();
      const list = state.tab === "favs" ? state.favs : state.nearby;
      plotStops(list);
      if (fit && state.tab === "nearby") fitStops(list);
    }
  } catch (error) {
    if (token !== state.nearbyToken) return;
    if (error.status === 503) {
      state.indexProgress = error.data?.progress ?? null;
      if (error.data?.retryAfter > 120) {
        renderError(
          `${error.data.error || "Jakdojade chwilowo ogranicza dostęp"} Odczekaj około ${Math.ceil(
            error.data.retryAfter / 60
          )} min.`
        );
        return;
      }
      renderWarming(state.indexProgress);
      if (!state.warmTimer) {
        state.warmTimer = setTimeout(() => {
          state.warmTimer = null;
          loadNearby({ fit });
        }, 1500);
      }
      return;
    }
    renderError(errorText(error));
  }
}

function retryNearby() {
  if (state.warmTimer) {
    clearTimeout(state.warmTimer);
    state.warmTimer = null;
  }
  renderWarming(state.indexProgress);
  loadNearby({ fit: true });
}

function onSearchInput() {
  const query = searchInput.value.trim();
  searchClear.hidden = !query;
  clearTimeout(state.searchDebounce);
  if (query.length < 2) {
    state.searchToken += 1;
    renderSearchSuggestions();
    return;
  }
  state.searchDebounce = setTimeout(() => runSearch(query), 180);
}

async function runSearch(query) {
  const token = ++state.searchToken;
  searchResults.innerHTML = skeletonRows(3);

  const params = new URLSearchParams({ q: query });
  if (state.user) {
    params.set("lat", String(state.user.lat));
    params.set("lon", String(state.user.lon));
  }

  try {
    const data = await api(`/api/search?${params}`);
    if (token !== state.searchToken) return;
    const stops = Array.isArray(data.stops) ? data.stops : [];
    state.searchStops = stops;
    if (!stops.length) {
      searchResults.innerHTML = `
        <div class="search-empty">
          <svg class="i"><use href="#i-cloud"></use></svg>
          <p>Brak przystanku o nazwie „${esc(query)}”.<br>Spróbuj krótszej nazwy.</p>
        </div>`;
      return;
    }
    searchResults.innerHTML = `
      <div class="results-label">Znaleziono ${stops.length}</div>
      ${stops.map(stopCard).join("")}`;
  } catch (error) {
    if (token !== state.searchToken) return;
    state.searchStops = [];
    searchResults.innerHTML = `
      <div class="search-empty">
        <svg class="i"><use href="#i-cloud"></use></svg>
        <p>${esc(error.message || "Nie udało się wyszukać przystanków")}</p>
      </div>`;
  }
}

function renderSearchSuggestions() {
  const local = state.nearby.slice(0, 8);
  state.searchStops = local;
  if (!local.length) {
    searchResults.innerHTML = `
      <div class="search-empty">
        <svg class="i"><use href="#i-search"></use></svg>
        <p>Wpisz nazwę przystanku, np. Rynek<br>albo Dworzec Główny.</p>
      </div>`;
    return;
  }
  searchResults.innerHTML = `
    <div class="results-label">W pobliżu</div>
    ${local.map(stopCard).join("")}`;
}

function switchTab(tab) {
  if (tab !== "nearby" && tab !== "favs") return;
  state.tab = tab;
  state.view = "list";
  state.stop = null;
  state.stopToken += 1;
  state.lineFilter = null;
  state.stopError = null;
  clearInterval(state.refreshTimer);
  sheet.classList.remove("stop-mode");
  renderList();
  const list = tab === "favs" ? state.favs : state.nearby;
  plotStops(list);
  if (list.length) fitStops(list);
  if (tab === "nearby" && !state.nearby.length) loadNearby({ fit: true });
  syncBackButton();
  haptic();
}

function showList() {
  state.view = "list";
  state.stop = null;
  state.departures = [];
  state.stopError = null;
  state.stopWarning = null;
  state.lineFilter = null;
  state.stopToken += 1;
  clearInterval(state.refreshTimer);
  sheet.classList.remove("stop-mode");
  setSheetDetent("medium");
  renderList();
  const list = state.tab === "favs" ? state.favs : state.nearby;
  plotStops(list);
  if (list.length) fitStops(list);
  if (state.tab === "nearby" && !state.nearby.length) loadNearby({ fit: true });
  syncBackButton();
}

function renderStart() {
  renderWarming({ done: 0, total: 0 });
}

function renderWarming(progress) {
  if (state.view === "stop") return;
  const done = Math.max(0, Number(progress?.done) || 0);
  const total = Math.max(0, Number(progress?.total) || 0);
  const percent = total ? Math.max(4, Math.min(100, Math.round((done / total) * 100))) : 8;
  const label = total
    ? `${done} / ${total} linii`
    : "Pobieram listę linii…";

  sheetScroll.innerHTML = `
    <div class="warming">
      <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
      <h2>Przygotowuję przystanki</h2>
      <p>Pierwsze uruchomienie pobiera rozkłady MPK Wrocław. Kolejne starty będą już natychmiastowe.</p>
      <div class="progress"><span style="width:${percent}%"></span></div>
      <div class="progress-label">${esc(label)}</div>
    </div>`;
}

function renderError(message) {
  sheet.classList.remove("stop-mode");
  sheetScroll.innerHTML = `
    <div class="state-card">
      <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
      <h2>Coś nie zagrało</h2>
      <p>${esc(message || "Spróbuj ponownie za chwilę.")}</p>
      <button class="primary-btn" type="button" data-act="retry">Spróbuj ponownie</button>
    </div>`;
}

function renderList() {
  const isFavs = state.tab === "favs";
  const list = isFavs ? state.favs : state.nearby;
  const originLabel = state.user ? "twoja lokalizacja" : "centrum Wrocławia";
  const subtitle = isFavs
    ? list.length
      ? `${list.length} ${plural(list.length, "zapisany przystanek", "zapisane przystanki", "zapisanych przystanków")}`
      : "Twoje zapisane przystanki"
    : `${list.length} ${plural(list.length, "najbliższy przystanek", "najbliższe przystanki", "najbliższych przystanków")} · ${originLabel}`;

  sheetScroll.innerHTML = `
    <div class="sheet-head">
      <div>
        <div class="eyebrow">WROCŁAW</div>
        <h1 class="sheet-title">Przystanki</h1>
      </div>
      <button class="round-btn small" type="button" data-act="locate" aria-label="Odśwież lokalizację">
        <svg class="i"><use href="#i-locate"></use></svg>
      </button>
    </div>
    <div class="tabs" data-active="${isFavs ? "favs" : "nearby"}" role="tablist">
      <span class="tabs-thumb" aria-hidden="true"></span>
      <button type="button" role="tab" aria-selected="${!isFavs}" data-tab="nearby" class="${isFavs ? "" : "active"}">Blisko</button>
      <button type="button" role="tab" aria-selected="${isFavs}" data-tab="favs" class="${isFavs ? "active" : ""}">Ulubione</button>
    </div>
    <div class="sheet-sub">${esc(subtitle)}</div>
    ${isFavs ? favoritesHtml(list) : stopListHtml(list)}`;
}

function stopListHtml(list) {
  if (!list.length) {
    return emptyState(
      "i-cloud",
      "Brak przystanków",
      "Nie udało się znaleźć przystanków w pobliżu. Spróbuj odświeżyć lokalizację."
    );
  }
  return `<div class="stop-list">${list.map(stopCard).join("")}</div>`;
}

function favoritesHtml(list) {
  if (!list.length) {
    return emptyState(
      "i-star",
      "Jeszcze pusto",
      "Otwórz przystanek i dotknij gwiazdki, żeby mieć go zawsze pod ręką."
    );
  }
  return `<div class="stop-list">${list.map(stopCard).join("")}</div>`;
}

function emptyState(icon, title, text) {
  return `
    <div class="state-card">
      <div class="state-icon"><svg class="i"><use href="#${icon}"></use></svg></div>
      <h2>${esc(title)}</h2>
      <p>${esc(text)}</p>
    </div>`;
}

function stopCard(stop) {
  const lines = Array.isArray(stop.lines) ? stop.lines : [];
  const badges = lines.slice(0, 4).map(lineBadge).join("");
  const more = lines.length > 4 ? `<span class="badge ghost">+${lines.length - 4}</span>` : "";
  const distance = stopDistance(stop);
  const favorite = isFavorite(stop.id);

  return `
    <button class="stop-card" type="button" data-stop="${esc(stop.id)}">
      <div class="stop-card-main">
        <div class="stop-name">${esc(stop.name)}</div>
        <div class="stop-lines">${badges}${more}</div>
      </div>
      <div class="stop-card-side">
        ${favorite ? '<svg class="i star-mini"><use href="#i-star"></use></svg>' : ""}
        ${distance != null ? `<span class="dist">${fmtDistance(distance)}</span>` : ""}
        <svg class="i chev"><use href="#i-chev"></use></svg>
      </div>
    </button>`;
}

function lineBadge(line) {
  const type = line?.type === "tram" ? "tram" : "bus";
  return `<span class="badge ${type}">${esc(line?.name ?? "?")}</span>`;
}

/* ---------------- stop detail ---------------- */

async function openStop(id) {
  if (!id) return;
  if (!searchOverlay.hidden) closeSearch();
  if (!lineOverlay.hidden) closeLine();

  const known =
    [...state.nearby, ...state.favs, ...state.searchStops].find(
      (stop) => stop.id === id
    ) ?? null;

  state.view = "stop";
  state.stop = known ? { ...known } : null;
  state.departures = [];
  state.loadingStop = true;
  state.stopError = null;
  state.stopWarning = null;
  state.stopStale = false;
  state.lineFilter = null;
  state.lastStopId = id;
  state.stopToken += 1;
  const token = state.stopToken;

  sheet.classList.add("stop-mode");
  setSheetDetent("large");
  renderStop();
  sheetScroll.scrollTop = 0;
  syncBackButton();
  haptic();
  if (known) flyToStop(known);

  const center = state.user ?? CENTER;
  const params = new URLSearchParams({
    id,
    lat: String(center.lat),
    lon: String(center.lon),
  });

  try {
    const data = await api(`/api/stop?${params}`);
    if (token !== state.stopToken) return;
    state.stop = data.stop;
    state.departures = Array.isArray(data.departures) ? data.departures : [];
    state.stopWarning = data.warning ?? null;
    state.stopStale = Boolean(data.stale);
    state.lastUpdated = data.updatedAt ?? Date.now();
    state.loadingStop = false;
    renderStop();
    if (!known) flyToStop(state.stop);
    const list = state.tab === "favs" ? state.favs : state.nearby;
    plotStops(withSelected(list, state.stop), state.stop.id, { reveal: true });
    startAutoRefresh();
  } catch (error) {
    if (token !== state.stopToken) return;
    state.loadingStop = false;
    state.stopError = errorText(error);
    renderStop();
  }
}

function withSelected(list, stop) {
  if (!stop) return list;
  if (list.some((item) => item.id === stop.id)) return list;
  return [...list, stop];
}

function renderStop() {
  const stop = state.stop;

  if (!stop) {
    const fallback = state.stopError
      ? `
        <div class="state-card">
          <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
          <h2>Nie udało się pobrać odjazdów</h2>
          <p>${esc(state.stopError)}</p>
          <button class="primary-btn" type="button" data-act="retry-stop">Spróbuj ponownie</button>
        </div>`
      : `<div class="skeleton hero"></div>${skeletonRows(3)}`;
    sheetScroll.innerHTML = `
      <div class="stop-hero">
        <div class="stop-hero-top">
          <button class="icon-btn" type="button" data-act="back" aria-label="Wróć">
            <svg class="i"><use href="#i-back"></use></svg>
          </button>
          <div class="spacer"></div>
        </div>
      </div>
      ${fallback}`;
    return;
  }

  const lines = Array.isArray(stop.lines) ? stop.lines : [];
  const typesLabel =
    stop.types?.includes("tram") && stop.types?.includes("bus")
      ? "tramwaje i autobusy"
      : stop.types?.includes("tram")
        ? "tramwaje"
        : "autobusy";
  const distance = stopDistance(stop);
  const metaParts = [typesLabel];
  if (distance != null) metaParts.push(fmtDistance(distance));
  metaParts.push(`${lines.length} ${plural(lines.length, "linia", "linie", "linii")}`);
  const favorite = isFavorite(stop.id);

  const chips = [
    `<button class="line-chip ${state.lineFilter ? "" : "active"}" type="button" data-line-filter="">Wszystkie</button>`,
    ...lines.map(
      (line) => `
        <button class="line-chip ${state.lineFilter === line.id ? "active" : ""}" type="button" data-line-filter="${esc(
          line.id
        )}">
          <span class="dot ${line.type === "tram" ? "tram" : "bus"}"></span>${esc(line.name)}
        </button>`
    ),
  ].join("");

  const selectedLine = state.lineFilter
    ? lines.find((line) => line.id === state.lineFilter)
    : null;

  const focus = selectedLine
    ? `
      <div class="line-focus">
        <div class="line-focus-copy">
          <div class="eyebrow">WYBRANA LINIA</div>
          <div class="line-focus-name">Linia ${esc(selectedLine.name)} · ${
            selectedLine.type === "tram" ? "tramwaj" : "autobus"
          }</div>
        </div>
        <button class="ghost-btn" type="button" data-act="route" data-line-id="${esc(
          selectedLine.id
        )}">
          Trasa
          <svg class="i"><use href="#i-chev"></use></svg>
        </button>
      </div>`
    : "";

  sheetScroll.innerHTML = `
    <div class="stop-hero">
      <div class="stop-hero-top">
        <button class="icon-btn" type="button" data-act="back" aria-label="Wróć">
          <svg class="i"><use href="#i-back"></use></svg>
        </button>
        <div class="spacer"></div>
        <button class="icon-btn" type="button" data-act="refresh" aria-label="Odśwież">
          <svg class="i"><use href="#i-refresh"></use></svg>
        </button>
        <button class="icon-btn ${favorite ? "active" : ""}" type="button" data-act="fav" aria-label="Ulubione">
          <svg class="i"><use href="#i-star"></use></svg>
        </button>
      </div>
      <h1 class="stop-title">${esc(stop.name)}</h1>
      <div class="stop-meta">${esc(metaParts.join(" · "))}</div>
    </div>
    <div class="line-rail">${chips}</div>
    ${focus}
    <div id="stopNotice">${staleNoticeHtml()}</div>
    <div id="depList" class="dep-list">${departuresHtml()}</div>
    <p class="updated">${
      state.lastUpdated ? `Zaktualizowano ${fmtClock(state.lastUpdated)}` : ""
    }</p>`;
}

function staleNoticeHtml() {
  if (!state.stopStale || !state.departures.length) return "";
  const when = state.lastUpdated ? ` · ${fmtClock(state.lastUpdated)}` : "";
  return `
    <div class="notice">
      <svg class="i"><use href="#i-clock"></use></svg>
      <span>Ostatnie znane odjazdy${when}. Jakdojade chwilowo nie odpowiada.</span>
    </div>`;
}

function departuresHtml() {
  if (state.loadingStop) return skeletonRows(3);

  if (state.stopError) {
    return `
      <div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
        <h2>Nie udało się pobrać odjazdów</h2>
        <p>${esc(state.stopError)}</p>
        <button class="primary-btn" type="button" data-act="retry-stop">Spróbuj ponownie</button>
      </div>`;
  }

  let list = (state.departures || []).filter(
    (departure) => Number(departure.at) > Date.now() - 5000
  );
  if (state.lineFilter) {
    list = list.filter((departure) => departure.lineId === state.lineFilter);
  }

  if (!list.length) {
    const text = state.lineFilter
      ? "Ta linia nie ma teraz najbliższych odjazdów z tego przystanku."
      : state.stopWarning || "Sprawdź ponownie za chwilę — rozkład mógł się zmienić.";
    return `
      <div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-clock"></use></svg></div>
        <h2>Brak odjazdów</h2>
        <p>${esc(text)}</p>
      </div>`;
  }

  return list
    .slice(0, 60)
    .map((departure) => departureRow(departure))
    .join("");
}

function departureRow(departure) {
  const type = departure.type === "tram" ? "tram" : departure.type === "bus" ? "bus" : "other";
  const live = departure.live
    ? '<span class="live-dot"></span><span>na żywo</span>'
    : "<span>rozkład</span>";
  const extras = [];
  if (departure.lowFloor) extras.push("<span class=\"sep\">·</span><span>niskopodłogowy</span>");
  if (departure.note) {
    extras.push(`<span class="sep">·</span><span>${esc(departure.note)}</span>`);
  }

  return `
    <div class="dep" data-at="${departure.at}" data-line="${esc(departure.lineId)}">
      <div class="dep-badge ${type}">${esc(departure.line)}</div>
      <div class="dep-main">
        <div class="dep-heading">${esc(departure.heading || "Kierunek")}</div>
        <div class="dep-sub">${live}${extras.join("")}</div>
      </div>
      <div class="dep-time">
        <b class="js-count">${countdown(departure.at)}</b>
        <span>${fmtTime(departure.at)}</span>
      </div>
    </div>`;
}

function skeletonRows(count = 3) {
  return Array.from({ length: count }, () => '<div class="skeleton stop"></div>').join("");
}

function setLineFilter(id) {
  state.lineFilter = id || null;
  const top = sheetScroll.scrollTop;
  renderStop();
  sheetScroll.scrollTop = top;
  haptic();
}

function toggleFavorite() {
  const stop = state.stop;
  if (!stop) return;
  const index = state.favs.findIndex((favorite) => favorite.id === stop.id);
  if (index >= 0) {
    state.favs.splice(index, 1);
    showToast("Usunięto z ulubionych");
  } else {
    state.favs.unshift({
      id: stop.id,
      name: stop.name,
      x: stop.x,
      y: stop.y,
      types: stop.types ?? [],
      lines: stop.lines ?? [],
      codes: stop.codes ?? [],
    });
    state.favs = state.favs.slice(0, 40);
    showToast("Dodano do ulubionych");
  }
  saveFavorites();
  renderStop();
  haptic("medium");
}

function isFavorite(id) {
  return state.favs.some((favorite) => favorite.id === id);
}

function startAutoRefresh() {
  clearInterval(state.refreshTimer);
  state.refreshTimer = setInterval(() => {
    if (state.view === "stop" && document.visibilityState === "visible") {
      refreshStop({ silent: true });
    }
  }, REFRESH_MS);
}

async function refreshStop({ silent = false } = {}) {
  if (!state.stop || state.refreshingStop) return;
  const id = state.stop.id;
  const token = state.stopToken;
  state.refreshingStop = true;
  const spin = sheetScroll.querySelector('[data-act="refresh"]');
  spin?.classList.add("spin");

  const center = state.user ?? CENTER;
  const params = new URLSearchParams({
    id,
    lat: String(center.lat),
    lon: String(center.lon),
  });

  try {
    const data = await api(`/api/stop?${params}`);
    if (token !== state.stopToken || state.stop?.id !== id) return;
    state.stop = data.stop;
    state.departures = Array.isArray(data.departures) ? data.departures : [];
    state.stopWarning = data.warning ?? null;
    state.stopStale = Boolean(data.stale);
    state.lastUpdated = data.updatedAt ?? Date.now();
    updateDepartures();
    if (!silent) haptic();
  } catch (error) {
    if (!silent) {
      showToast(errorText(error));
    }
  } finally {
    state.refreshingStop = false;
    spin?.classList.remove("spin");
  }
}

function updateDepartures() {
  const list = document.getElementById("depList");
  if (!list) {
    renderStop();
    return;
  }
  list.innerHTML = departuresHtml();
  const notice = document.getElementById("stopNotice");
  if (notice) notice.innerHTML = staleNoticeHtml();
  const updated = sheetScroll.querySelector(".updated");
  if (updated) {
    updated.textContent = state.lastUpdated
      ? `Zaktualizowano ${fmtClock(state.lastUpdated)}`
      : "";
  }
}

function tick() {
  const now = Date.now();
  for (const row of $$(".dep[data-at]")) {
    const at = Number(row.dataset.at);
    if (!Number.isFinite(at)) continue;
    if (at <= now) {
      if (!row.classList.contains("leaving")) {
        row.classList.add("leaving");
        setTimeout(() => {
          row.remove();
          if (state.view === "stop" && !document.querySelector(".dep[data-at]")) {
            if (Date.now() - (state.lastEmptyRefreshAt || 0) > 10000) {
              state.lastEmptyRefreshAt = Date.now();
              refreshStop({ silent: true });
            }
          }
        }, 280);
      }
      continue;
    }
    const count = row.querySelector(".js-count");
    if (count) count.textContent = countdown(at);
  }
}

/* ---------------- search overlay ---------------- */

function openSearch() {
  searchOverlay.hidden = false;
  searchInput.value = "";
  searchClear.hidden = true;
  state.searchToken += 1;
  state.searchStops = [];
  renderSearchSuggestions();
  syncBackButton();
  haptic();
  setTimeout(() => searchInput.focus(), 60);
}

function closeSearch() {
  searchOverlay.hidden = true;
  searchInput.blur();
  searchInput.value = "";
  searchClear.hidden = true;
  searchResults.innerHTML = "";
  state.searchToken += 1;
  syncBackButton();
}

/* ---------------- line route ---------------- */

async function openLine(lineId) {
  if (!lineId) return;
  lineOverlay.hidden = false;
  linePanel.innerHTML = `
    <div class="line-loading">
      <div class="skeleton hero"></div>
      ${skeletonRows(3)}
    </div>`;
  syncBackButton();
  haptic();

  try {
    const data = await api(`/api/line?id=${encodeURIComponent(lineId)}`);
    state.line = data;
    const codes = new Set(state.stop?.codes ?? []);
    const found = (data.directions ?? []).findIndex((direction) =>
      direction.stops.some((stop) => codes.has(stop.code))
    );
    state.lineDir = Math.max(0, found);
    renderLine();
  } catch (error) {
    linePanel.innerHTML = `
      <div class="line-head">
        <button class="icon-btn" type="button" data-act="line-close" aria-label="Zamknij">
          <svg class="i"><use href="#i-back"></use></svg>
        </button>
      </div>
      <div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
        <h2>Nie udało się pobrać trasy</h2>
        <p>${esc(errorText(error))}</p>
        <button class="primary-btn" type="button" data-act="line-close">Zamknij</button>
      </div>`;
  }
}

function renderLine() {
  const line = state.line;
  if (!line) return;
  const directions = line.directions ?? [];
  if (!directions.length) {
    linePanel.innerHTML = `
      <div class="line-head">
        <button class="icon-btn" type="button" data-act="line-close" aria-label="Zamknij">
          <svg class="i"><use href="#i-back"></use></svg>
        </button>
      </div>
      <div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
        <h2>Brak trasy</h2>
        <p>Ta linia nie zwróciła listy przystanków.</p>
      </div>`;
    return;
  }

  const index = Math.min(Math.max(0, state.lineDir), directions.length - 1);
  state.lineDir = index;
  const direction = directions[index];
  const currentCodes = new Set(state.stop?.codes ?? []);
  const lineInfo = line.line ?? {};
  const type = lineInfo.type === "tram" ? "tram" : "bus";
  let currentMarked = false;
  const routeStops = direction.stops.map((stop) => {
    const current = !currentMarked && currentCodes.has(stop.code);
    if (current) currentMarked = true;
    return { ...stop, current };
  });

  linePanel.innerHTML = `
    <div class="line-head">
      <button class="icon-btn" type="button" data-act="line-close" aria-label="Zamknij">
        <svg class="i"><use href="#i-back"></use></svg>
      </button>
      <div class="line-head-copy">
        <div class="eyebrow">TRASA LINII</div>
        <div class="line-name">
          <span class="badge big ${type}">${esc(lineInfo.name ?? "")}</span>
          ${type === "tram" ? "tramwaj" : "autobus"}
        </div>
      </div>
    </div>
    <div class="line-dirs">
      ${directions
        .map(
          (item, itemIndex) => `
            <button type="button" data-dir="${itemIndex}" class="${
              itemIndex === index ? "active" : ""
            }">→ ${esc(item.heading)}</button>`
        )
        .join("")}
    </div>
    <div class="route-list">
      ${routeStops
        .map(
          (stop) => `
            <div class="route-stop ${stop.current ? "current" : ""}">
              <span class="route-dot"></span>
              <span class="route-name">${esc(stop.name)}${
                stop.current ? '<span class="route-here">Tu jesteś</span>' : ""
              }</span>
              <span class="route-min">${
                Number.isFinite(stop.minutes) ? `${stop.minutes} min` : ""
              }</span>
            </div>`
        )
        .join("")}
    </div>`;
}

function closeLine() {
  lineOverlay.hidden = true;
  linePanel.innerHTML = "";
  state.line = null;
  syncBackButton();
}

/* ---------------- misc ---------------- */

async function api(path) {
  const response = await fetch(path, {
    headers: { accept: "application/json" },
    cache: "no-store",
  });
  let data = null;
  try {
    data = await response.json();
  } catch {}
  if (!response.ok) {
    const error = new Error(data?.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function stopDistance(stop) {
  if (!stop) return null;
  if (state.user && Number.isFinite(stop.x) && Number.isFinite(stop.y)) {
    return Math.round(
      haversineMeters(state.user.lat, state.user.lon, stop.y, stop.x)
    );
  }
  return Number.isFinite(stop.distance) ? stop.distance : null;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fmtDistance(meters) {
  if (!Number.isFinite(meters)) return "";
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

function fmtTime(at) {
  if (!Number.isFinite(at)) return "";
  return timeFormatter.format(new Date(at));
}

function fmtClock(at) {
  return fmtTime(at);
}

function countdown(at) {
  if (!Number.isFinite(at)) return "";
  const diff = at - Date.now();
  if (diff < 45000) return "teraz";
  const minutes = Math.ceil(diff / 60000);
  if (minutes < 60) return `${minutes} min`;
  return fmtTime(at);
}

function plural(count, one, few, many) {
  const absolute = Math.abs(count);
  if (absolute === 1) return one;
  const lastDigit = absolute % 10;
  const lastTwo = absolute % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return few;
  return many;
}

function errorText(error) {
  const message = error?.message || "Nie udało się pobrać danych";
  const retryAfter = Number(error?.data?.retryAfter) || 0;
  if (retryAfter > 60) {
    return `${message} Odczekaj około ${Math.ceil(retryAfter / 60)} min.`;
  }
  return message;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

function showToast(message) {
  if (!message) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2300);
}

function loadFavorites() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.id === "string").slice(0, 40);
  } catch {
    return [];
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(state.favs.slice(0, 40)));
  } catch {}
}