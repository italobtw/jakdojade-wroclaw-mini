const tg = window.Telegram?.WebApp ?? null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const CENTER = { lat: 51.11006, lon: 17.03199 };
const FAV_KEY = "jd.favs.v2";
const HABITS_KEY = "jd.habits.v1";
const REFRESH_MS = 25000;
const NEAREST_LIMIT = 5;
const NEARBY_MAX_METERS = 3000;
const SHEET_MIN = 0.26;

const mapEl = document.getElementById("map");
const sheet = document.getElementById("sheet");
const sheetScroll = document.getElementById("sheetScroll");
const topChrome = document.querySelector(".top");
const tabbar = document.getElementById("tabbar");
const tripPage = document.getElementById("tripPage");
const tripScroll = document.getElementById("tripScroll");
const favPage = document.getElementById("favPage");
const favScroll = document.getElementById("favScroll");
const searchShell = document.getElementById("searchShell");
const locateBtn = document.getElementById("locateBtn");
const searchOverlay = document.getElementById("searchOverlay");
const searchInput = document.getElementById("searchInput");
const searchClear = document.getElementById("searchClear");
const searchCancel = document.getElementById("searchCancel");
const searchResults = document.getElementById("searchResults");
const lineOverlay = document.getElementById("lineOverlay");
const linePanel = document.getElementById("linePanel");
const toastEl = document.getElementById("toast");

let map = null;
let stopLayer = null;
let overviewLayer = null;
let routeLayer = null;
let userLayer = null;
let mapLightLayer = null;
let mapDarkLayer = null;
const markers = new Map();
const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");

const state = {
  nav: "map",
  view: "list",
  sheetDetent: "medium",
  user: null,
  nearby: [],
  nearbyMode: "city",
  locationFar: false,
  mapStops: [],
  mapStopsLoaded: false,
  favs: loadFavorites(),
  habits: loadHabits(),
  searchMode: "stop",
  trip: {
    from: { mode: "location" },
    to: null,
    loading: false,
    data: null,
    error: null,
    needsOrigin: false,
    token: 0,
  },
  favPreviews: {},
  favPreviewToken: 0,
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
  const visible =
    state.nav !== "map" ||
    state.view === "stop" ||
    !searchOverlay.hidden ||
    !lineOverlay.hidden;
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
  if (state.nav !== "map") {
    switchNav("map");
    return;
  }
  if (state.view === "stop") {
    showList();
  }
}

/* ---------------- navigation ---------------- */

function switchNav(nav) {
  if (nav !== "map" && nav !== "trip" && nav !== "favs") return;
  state.nav = nav;
  document.body.dataset.nav = nav;
  $$("#tabbar [data-nav]").forEach((button) => {
    const active = button.dataset.nav === nav;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  tripPage.hidden = nav !== "trip";
  favPage.hidden = nav !== "favs";
  if (nav === "map") {
    setTimeout(() => {
      try {
        map?.invalidateSize();
      } catch {}
    }, 40);
    if (state.view === "stop") {
      setSheetDetent("large", { animate: false });
      renderStop();
      updateMapMode();
    } else {
      setSheetDetent("medium", { animate: false });
      renderList();
      updateMapMode();
      if (state.nearbyMode === "empty") centerOnUser(false);
      else fitStops(state.nearby);
    }
  } else if (nav === "trip") {
    renderTripPage();
  } else {
    renderFavoritesPage();
  }
  syncBackButton();
  haptic();
}

/* ---------------- map ---------------- */

function initMap() {
  if (!window.L || !mapEl) return;
  try {
    map = L.map(mapEl, {
      zoomControl: false,
      attributionControl: false,
      preferCanvas: false,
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
    overviewLayer =
      typeof L.markerClusterGroup === "function"
        ? L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 52,
            disableClusteringAtZoom: 16,
            spiderfyOnMaxZoom: false,
            zoomToBoundsOnClick: true,
            iconCreateFunction: (cluster) =>
              L.divIcon({
                className: "map-cluster-wrap",
                html: `<div class="map-cluster">${cluster.getChildCount()}</div>`,
                iconSize: [38, 38],
                iconAnchor: [19, 19],
              }),
          })
        : L.layerGroup();
    overviewLayer.addTo(map);
    stopLayer = L.layerGroup();
    stopLayer.addTo(map);
    routeLayer = L.layerGroup().addTo(map);
    map.on("zoomend moveend", scheduleMapMode);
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
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    });
    const marker = L.marker([stop.y, stop.x], {
      icon,
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(stopLayer);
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

function syncUserLayer() {
  if (!map) return;
  if (state.user) {
    drawUser();
  } else if (userLayer) {
    userLayer.remove();
    userLayer = null;
  }
}

let mapModeTimer = null;

function scheduleMapMode() {
  clearTimeout(mapModeTimer);
  mapModeTimer = setTimeout(updateMapMode, 120);
}

async function loadMapStops() {
  if (state.mapStopsLoaded) return;
  try {
    const data = await api("/api/map-stops");
    state.mapStops = Array.isArray(data.stops) ? data.stops : [];
    state.mapStopsLoaded = true;
    updateMapMode();
  } catch {
    state.mapStopsLoaded = false;
  }
}

function renderOverview() {
  if (!map || !overviewLayer || !state.mapStopsLoaded) return;
  const zoom = map.getZoom();
  const bounds = map.getBounds().pad(0.06);
  const nearestIds =
    zoom >= 14 ? new Set(state.nearby.map((stop) => stop.id)) : null;
  const dotIcon = L.divIcon({
    className: "map-dot-wrap",
    html: '<div class="map-dot"></div>',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
  const markers = [];
  for (const stop of state.mapStops) {
    if (!Number.isFinite(stop.x) || !Number.isFinite(stop.y)) continue;
    if (nearestIds && nearestIds.has(stop.id)) continue;
    if (!bounds.contains([stop.y, stop.x])) continue;
    const marker = L.marker([stop.y, stop.x], {
      icon: dotIcon,
      keyboard: false,
      zIndexOffset: 0,
    });
    marker.on("click", () => openStop(stop.id));
    markers.push(marker);
  }
  overviewLayer.clearLayers();
  if (markers.length) {
    if (typeof overviewLayer.addLayers === "function") {
      overviewLayer.addLayers(markers);
    } else {
      for (const marker of markers) overviewLayer.addLayer(marker);
    }
  }
}

function updateMapMode() {
  if (!map || state.nav !== "map") return;
  if (state.view === "stop" || !lineOverlay.hidden) {
    if (overviewLayer) overviewLayer.clearLayers();
    return;
  }
  const zoom = map.getZoom();
  if (!state.mapStopsLoaded) {
    plotStops(state.nearby);
    return;
  }
  renderOverview();
  if (zoom >= 14) {
    plotStops(state.nearby);
  } else if (stopLayer) {
    stopLayer.clearLayers();
  }
}
function centerOnUser(animate = true) {
  if (!map || !state.user) return;
  map.flyTo([state.user.lat, state.user.lon], 13, {
    duration: animate ? 0.65 : 0,
  });
}

function fitStops(stops = []) {
  if (!map || state.nav !== "map" || !stops.length) return;
  const list = stops.slice(0, NEAREST_LIMIT);
  const points = list
    .filter((stop) => Number.isFinite(stop.x) && Number.isFinite(stop.y))
    .map((stop) => [stop.y, stop.x]);
  if (state.user && state.nearbyMode === "nearby") {
    points.push([state.user.lat, state.user.lon]);
  }
  if (!points.length) return;
  const bounds = L.latLngBounds(points);
  if (!bounds.isValid()) return;
  const sheetTop = sheet?.getBoundingClientRect().top ?? window.innerHeight * 0.5;
  const topBottom = topChrome?.getBoundingClientRect().bottom ?? 0;
  try {
    map.fitBounds(bounds, {
      paddingTopLeft: [28, Math.round(topBottom + 14)],
      paddingBottomRight: [
        28,
        Math.max(120, Math.round(window.innerHeight - sheetTop + 18)),
      ],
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

function updateStopPins() {
  if (!map || !stopLayer || state.view !== "stop" || !state.stop) return;
  if (state.sheetDetent === "medium") {
    plotStops([state.stop], state.stop.id);
  } else {
    stopLayer.clearLayers();
  }
}

function getSheetMetrics() {
  const navTop = tabbar?.getBoundingClientRect().top ?? window.innerHeight;
  const topBottom = topChrome?.getBoundingClientRect().bottom ?? 0;
  const max = Math.max(240, Math.round(navTop - 10 - (topBottom + 8)));
  const empty = state.nearbyMode === "empty";
  const base = empty ? 300 : Math.round(max * 0.62);
  const medium = Math.min(max, Math.max(empty ? 300 : 260, base));
  return { max, medium };
}

function setSheetDetent(detent, { animate = true } = {}) {
  const next = detent === "large" ? "large" : "medium";
  state.sheetDetent = next;
  const metrics = getSheetMetrics();
  const height = next === "large" ? metrics.max : metrics.medium;
  if (!animate) sheet.style.transition = "none";
  sheet.style.height = `${height}px`;
  sheet.classList.toggle("large", next === "large");
  updateStopPins();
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
    const metrics = getSheetMetrics();
    const min = Math.min(metrics.max, Math.max(230, window.innerHeight * SHEET_MIN));
    const height = Math.max(min, Math.min(metrics.max, startHeight + delta));
    sheet.style.height = `${height}px`;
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
    const metrics = getSheetMetrics();
    const height = sheet.getBoundingClientRect().height;
    const detent =
      Math.abs(height - metrics.medium) <= Math.abs(height - metrics.max)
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
  document.body.dataset.nav = "map";
  initSheetDrag();
  setSheetDetent("medium", { animate: false });
  searchInput?.addEventListener("focus", () => {
    if (document.body.dataset.search !== "open") openSearch("stop");
  });
  const openSearchFromShell = () => {
    if (document.body.dataset.search !== "open") openSearch("stop");
    else searchInput.focus({ preventScroll: true });
  };
  searchShell?.addEventListener("pointerdown", (event) => {
    if (!event.target.closest("button")) openSearchFromShell();
  });
  searchShell?.addEventListener("click", (event) => {
    if (!event.target.closest("button")) openSearchFromShell();
  });
  tabbar?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-nav]");
    if (button) switchNav(button.dataset.nav);
  });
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
  tripScroll?.addEventListener("click", onTripClick);
  favScroll?.addEventListener("click", onFavClick);
  searchResults?.addEventListener("click", (event) => {
    if (event.target.closest("[data-use-location]")) {
      state.trip.from = { mode: "location" };
      closeSearch();
      if (state.trip.to) runTripSearch();
      else renderTripPage();
      return;
    }
    const card = event.target.closest("[data-stop]");
    if (!card) return;
    const stop =
      state.searchStops.find((item) => item.id === card.dataset.stop) ?? {
        id: card.dataset.stop,
        name: card.querySelector(".stop-name")?.textContent ?? "",
      };
    haptic();
    handleSearchPick(stop);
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
    if (state.nav === "map") {
      setSheetDetent(state.sheetDetent, { animate: false });
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.view === "stop") {
      refreshStop({ silent: true });
    }
  });
}

function onSheetClick(event) {
  const target = event.target;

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
  if (action === "refresh-nearby") {
    loadNearby({ fit: true });
    return;
  }
  if (action === "plan-trip") {
    switchNav("trip");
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
      if (state.warmTimer) {
        clearTimeout(state.warmTimer);
        state.warmTimer = null;
      }
      loadNearby({
        fit: state.nav === "map" && state.view !== "stop",
      }).then(() => {
        if (state.nav === "trip" && state.trip.from.mode === "location") {
          renderTripPage();
        }
        if (!silent && state.locationFar) {
          showToast("Poza Wrocławiem — pokazuję centrum");
        }
        haptic();
      });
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
  const fetchStops = async (lat, lon) => {
    const url =
      "/api/nearby?lat=" +
      encodeURIComponent(lat) +
      "&lon=" +
      encodeURIComponent(lon) +
      "&limit=" +
      NEAREST_LIMIT;
    const data = await api(url);
    return Array.isArray(data.stops) ? data.stops : [];
  };

  try {
    let stops = [];
    let mode = "city";
    if (state.user) {
      stops = await fetchStops(state.user.lat, state.user.lon);
      if (token !== state.nearbyToken) return;
      const nearest = stops[0]?.distance;
      if (Number.isFinite(nearest) && nearest <= NEARBY_MAX_METERS) {
        mode = "nearby";
      } else {
        mode = "empty";
        stops = [];
      }
    } else {
      stops = await fetchStops(CENTER.lat, CENTER.lon);
    }
    if (token !== state.nearbyToken) return;

    state.nearbyMode = mode;
    state.locationFar = mode === "empty";
    state.nearby = stops.slice(0, NEAREST_LIMIT);
    state.indexProgress = null;
    syncUserLayer();
    if (!state.mapStopsLoaded) loadMapStops();

    if (state.nav !== "map") return;
    if (state.view === "stop" && state.stop) {
      updateStopPins();
      return;
    }
    renderList();
    setSheetDetent(state.sheetDetent, { animate: false });
    updateMapMode();
    if (fit) {
      if (mode === "empty") centerOnUser();
      else fitStops(state.nearby);
    }
  } catch (error) {
    if (token !== state.nearbyToken) return;
    if (state.nav !== "map") return;
    if (error.status === 503) {
      state.indexProgress = error.data?.progress ?? null;
      if (error.data?.retryAfter > 120) {
        renderError(
          (error.data.error || "Jakdojade chwilowo ogranicza dostęp") +
            " Odczekaj około " +
            Math.ceil(error.data.retryAfter / 60) +
            " min."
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

function showList() {
  if (state.nav !== "map") {
    switchNav("map");
    return;
  }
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
  updateMapMode();
  if (!state.nearby.length) loadNearby({ fit: true });
  else {
    setTimeout(() => {
      if (state.nav === "map" && state.view === "list") {
        fitStops(state.nearby);
      }
    }, 360);
  }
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

function quickAccessStops() {
  const favorites = state.favs.slice(0, 5).map((stop) => ({ ...stop, quick: "fav" }));
  const favoriteIds = new Set(favorites.map((stop) => stop.id));
  const frequent = habitStopList(6, favoriteIds)
    .slice(0, 3)
    .map((stop) => ({ ...stop, quick: "freq" }));
  return [...favorites, ...frequent].slice(0, 5);
}

function quickRailHtml(list) {
  if (!list.length) return "";
  return `
    <div class="quick-block">
      <div class="section-head"><span class="eyebrow">SZYBKO</span></div>
      <div class="quick-rail">
        ${list
          .map(
            (stop) => `
              <button class="quick-chip" type="button" data-stop="${esc(stop.id)}">
                <svg class="i"><use href="#i-${stop.quick === "fav" ? "star" : "clock"}"></use></svg>
                ${esc(stop.name)}
              </button>`
          )
          .join("")}
      </div>
    </div>`;
}

function renderList() {
  const list = state.nearby;
  const empty = state.nearbyMode === "empty";
  const quick = empty ? [] : quickAccessStops();
  const farthest = list[list.length - 1]?.distance;

  let subtitle;
  if (empty) {
    subtitle = "W promieniu 3 km";
  } else if (!list.length) {
    subtitle = "Brak przystanków w pobliżu";
  } else if (state.nearbyMode === "city") {
    subtitle = "Centrum · " + list.length + " najbliższych";
  } else {
    subtitle =
      list.length +
      " najbliższych" +
      (Number.isFinite(farthest) ? " · do " + fmtDistance(farthest) : "");
  }

  const title = empty
    ? "Brak przystanków"
    : state.nearbyMode === "nearby"
      ? "W pobliżu"
      : "Wrocław";

  sheetScroll.innerHTML = `
    <div class="sheet-head">
      <h1 class="sheet-title">${esc(title)}</h1>
      <button class="icon-btn" type="button" data-act="refresh-nearby" aria-label="Odśwież przystanki">
        <svg class="i"><use href="#i-refresh"></use></svg>
      </button>
    </div>
    <div class="sheet-sub">${esc(subtitle)}</div>
    ${quickRailHtml(quick)}
    ${
      empty
        ? `<div class="state-card nearby-empty">
            <div class="state-icon"><svg class="i"><use href="#i-walk"></use></svg></div>
            <p>Spróbuj wyszukać przystanek albo zaplanuj dojazd z innego miejsca.</p>
            <button class="primary-btn" type="button" data-act="plan-trip">Zaplanuj dojazd</button>
          </div>`
        : list.length
          ? `<div class="stop-list">${list.map(stopCard).join("")}</div>`
          : emptyState(
              "i-cloud",
              "Brak przystanków",
              "Nie udało się znaleźć przystanków. Spróbuj odświeżyć."
            )
    }`;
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

function stopCard(stop, { preview = "", previewKey = "" } = {}) {
  const lines = Array.isArray(stop.lines) ? stop.lines : [];
  const badges = lines.slice(0, 4).map(lineBadge).join("");
  const more = lines.length > 4 ? `<span class="badge ghost">+${lines.length - 4}</span>` : "";
  const distance = stopDistance(stop);
  const favorite = isFavorite(stop);
  const previewId = previewKey || stop.id;

  return `
    <button class="stop-card" type="button" data-stop="${esc(stop.id)}">
      <div class="stop-card-main">
        <div class="stop-name">${esc(stop.name)}</div>
        <div class="stop-lines">${badges}${more}</div>
      </div>
      <div class="stop-card-side">
        <div class="stop-side-copy">
          ${favorite ? '<svg class="i star-mini"><use href="#i-star"></use></svg>' : ""}
          ${distance != null ? `<span class="dist">${fmtDistance(distance)}</span>` : ""}
          <span class="stop-next" data-preview="${esc(previewId)}">${esc(preview)}</span>
        </div>
        <svg class="i chev"><use href="#i-chev"></use></svg>
      </div>
    </button>`;
}

function lineBadge(line) {
  const type = line?.type === "tram" ? "tram" : "bus";
  return `<span class="badge ${type}">${esc(line?.name ?? "?")}</span>`;
}

/* ---------------- stop detail ---------------- */

async function openStop(id, { lineFilter = null } = {}) {
  if (!id) return;
  if (!searchOverlay.hidden) closeSearch();
  if (!lineOverlay.hidden) closeLine();
  if (state.nav !== "map") switchNav("map");

  const known =
    [
      ...state.nearby,
      ...state.favs,
      ...state.searchStops,
      ...(state.trip.data?.origins ?? []),
      ...(state.trip.data?.connections ?? []).map((connection) => connection.from),
    ].find((stop) => stop.id === id) ?? null;

  state.view = "stop";
  state.stop = known ? { ...known } : null;
  state.departures = [];
  state.loadingStop = true;
  state.stopError = null;
  state.stopWarning = null;
  state.stopStale = false;
  state.lineFilter = lineFilter;
  state.lastStopId = id;
  state.stopToken += 1;
  const token = state.stopToken;

  sheet.classList.add("stop-mode");
  setSheetDetent("large");
  renderStop();
  updateMapMode();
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
    if (lineFilter && !(state.stop.lines ?? []).some((line) => line.id === lineFilter)) {
      state.lineFilter = null;
    }
    migrateFavoriteStop(state.stop);
    recordStopHabit(state.stop);
    renderStop();
    if (!known) flyToStop(state.stop);
    updateStopPins();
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

function centerActiveLine() {
  if (!state.lineFilter) return;
  requestAnimationFrame(() => {
    const rail = sheetScroll.querySelector(".line-rail");
    const chip = rail?.querySelector(".line-chip.active");
    if (!rail || !chip) return;
    const railRect = rail.getBoundingClientRect();
    const chipRect = chip.getBoundingClientRect();
    const left =
      rail.scrollLeft +
      (chipRect.left - railRect.left) -
      (railRect.width - chipRect.width) / 2;
    rail.scrollTo({ left, behavior: "smooth" });
  });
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
  const favorite = isFavorite(stop);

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
  centerActiveLine();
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
  const current = favoriteEntry(stop);
  const index = current ? state.favs.indexOf(current) : -1;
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
      aliases: stop.aliases ?? [stop.id],
    });
    state.favs = state.favs.slice(0, 40);
    showToast("Dodano do ulubionych");
  }
  saveFavorites();
  renderStop();
  haptic("medium");
}

function favoriteEntry(value) {
  if (!value) return null;
  const ids =
    typeof value === "string"
      ? [value]
      : [value.id, ...(value.aliases ?? [])].filter(Boolean);
  return (
    state.favs.find(
      (favorite) =>
        ids.includes(favorite.id) ||
        (favorite.aliases ?? []).some((alias) => ids.includes(alias))
    ) ?? null
  );
}

function isFavorite(value) {
  return Boolean(favoriteEntry(value));
}

function migrateFavoriteStop(stop) {
  if (!stop?.id) return;
  const ids = new Set([stop.id, ...(stop.aliases ?? [])].filter(Boolean));
  const favorite = state.favs.find(
    (entry) =>
      ids.has(entry.id) ||
      (entry.aliases ?? []).some((alias) => ids.has(alias))
  );
  if (!favorite) return;
  if (
    favorite.id === stop.id &&
    favorite.name === stop.name &&
    Array.isArray(favorite.aliases)
  ) {
    return;
  }
  favorite.id = stop.id;
  favorite.name = stop.name;
  favorite.x = stop.x;
  favorite.y = stop.y;
  favorite.types = stop.types ?? [];
  favorite.lines = stop.lines ?? [];
  favorite.codes = stop.codes ?? [];
  favorite.aliases = stop.aliases ?? [stop.id];
  saveFavorites();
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

function openSearch(mode = "stop") {
  const alreadyOpen = document.body.dataset.search === "open";
  state.searchMode = mode;
  document.body.dataset.search = "open";
  searchOverlay.hidden = false;
  locateBtn.hidden = true;
  searchCancel.hidden = false;
  if (!alreadyOpen) {
    searchInput.value = "";
    searchClear.hidden = true;
    state.searchToken += 1;
    state.searchStops = [];
  }
  searchInput.placeholder =
    mode === "tripTo"
      ? "Dokąd jedziesz?"
      : mode === "tripFrom"
        ? "Skąd jedziesz?"
        : "Szukaj przystanku";
  renderSearchSuggestions();
  syncBackButton();
  haptic();
  searchInput.focus({ preventScroll: true });
}

function closeSearch() {
  document.body.dataset.search = "";
  searchOverlay.hidden = true;
  locateBtn.hidden = false;
  searchCancel.hidden = true;
  searchInput.blur();
  searchInput.value = "";
  searchClear.hidden = true;
  searchResults.innerHTML = "";
  state.searchToken += 1;
  syncBackButton();
}

function searchSuggestionCard(item) {
  const lines = Array.isArray(item.lines) ? item.lines : [];
  const badges = lines.slice(0, 3).map(lineBadge).join("");
  const distance = stopDistance(item);
  return `
    <button class="stop-card" type="button" data-stop="${esc(item.id)}">
      <div class="stop-card-main">
        <div class="stop-name">${esc(item.name)}</div>
        ${badges ? `<div class="stop-lines">${badges}</div>` : ""}
      </div>
      <div class="stop-card-side">
        ${distance != null ? `<span class="dist">${fmtDistance(distance)}</span>` : ""}
        <svg class="i chev"><use href="#i-chev"></use></svg>
      </div>
    </button>`;
}

function renderSearchSuggestions() {
  if (state.searchMode === "tripFrom") {
    const showLocation = state.nearbyMode !== "empty";
    const useCenter = !state.user;
    const originName = useCenter ? "Centrum Wrocławia" : "Moja lokalizacja";
    const originHint = useCenter ? "Połączenia w mieście" : "5 najbliższych przystanków";
    const favorites = state.favs.slice(0, 4);
    const favoriteIds = new Set(favorites.map((stop) => stop.id));
    const frequent = habitStopList(5, favoriteIds).map((stop) => ({
      ...stop,
      lines: [],
    }));
    const list = [...favorites, ...frequent, ...state.nearby].filter(
      (stop, index, items) => items.findIndex((item) => item.id === stop.id) === index
    ).slice(0, 8);
    state.searchStops = list;
    searchResults.innerHTML = `
      ${
        showLocation
          ? `<button class="search-location" type="button" data-use-location>
              <span class="search-location-icon"><svg class="i"><use href="#i-locate"></use></svg></span>
              <span class="search-location-copy">
                <strong>${originName}</strong>
                <small>${originHint}</small>
              </span>
              <svg class="i chev"><use href="#i-chev"></use></svg>
            </button>`
          : ""
      }
      ${
        list.length
          ? `<div class="results-label">Twoje przystanki</div>${list
              .map(searchSuggestionCard)
              .join("")}`
          : ""
      }`;
    return;
  }

  if (state.searchMode === "tripTo") {
    const recent = recentDestinationList(6);
    const favoriteIds = new Set();
    const favorites = state.favs.filter((stop) => {
      if (favoriteIds.has(stop.id)) return false;
      favoriteIds.add(stop.id);
      return true;
    }).slice(0, 4);
    const list = [...recent, ...favorites, ...state.nearby]
      .filter(
        (stop, index, items) =>
          items.findIndex((item) => item.id === stop.id) === index
      )
      .slice(0, 8);
    state.searchStops = list;
    searchResults.innerHTML = list.length
      ? `<div class="results-label">Ostatnio i ulubione</div>${list
          .map(searchSuggestionCard)
          .join("")}`
      : `
        <div class="search-empty">
          <svg class="i"><use href="#i-search"></use></svg>
          <p>Wpisz nazwę przystanku, np. Rynek<br>albo Dworzec Główny.</p>
        </div>`;
    return;
  }

  const local = state.nearby.slice(0, NEAREST_LIMIT);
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
    ${local.map(searchSuggestionCard).join("")}`;
}

function handleSearchPick(stop) {
  if (!stop?.id) return;
  const mode = state.searchMode;
  closeSearch();
  if (mode === "tripTo") {
    state.trip.to = stop;
    recordTripHabit(stop, state.trip.from);
    runTripSearch();
    return;
  }
  if (mode === "tripFrom") {
    state.trip.from = { mode: "stop", stop };
    state.trip.needsOrigin = false;
    if (state.trip.to) runTripSearch();
    else renderTripPage();
    return;
  }
  openStop(stop.id);
}
/* ---------------- trip planner ---------------- */

function tripOriginLabel() {
  if (state.trip.from.mode === "stop") return state.trip.from.stop.name;
  if (state.nearbyMode === "empty") return "Wybierz przystanek";
  return state.user ? "Moja lokalizacja" : "Centrum Wrocławia";
}

function tripSuggestionChip(item, index, kind) {
  return `
    <button class="suggest-chip" type="button" data-trip-to="${index}">
      <svg class="i"><use href="#i-${kind === "fav" ? "star" : "clock"}"></use></svg>
      ${esc(item.name)}
    </button>`;
}

function renderTripSuggestions() {
  const time = timeDestinationList(3);
  const recent = recentDestinationList(5);
  const favorites = state.favs.slice(0, 4);
  const used = new Set();
  const timePicks = [];
  for (const item of time) {
    if (used.has(item.id)) continue;
    used.add(item.id);
    timePicks.push({ ...item, kind: "time" });
  }
  const recentPicks = [];
  for (const item of recent) {
    if (used.has(item.id)) continue;
    used.add(item.id);
    recentPicks.push({ ...item, kind: "recent" });
  }
  const favPicks = [];
  for (const item of favorites) {
    if (used.has(item.id)) continue;
    used.add(item.id);
    favPicks.push({ ...item, kind: "fav" });
  }
  state.trip.suggestions = [...timePicks, ...recentPicks, ...favPicks];

  if (!timePicks.length && !recentPicks.length && !favPicks.length) {
    return `
      <div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-route"></use></svg></div>
        <h2>Dokąd jedziesz?</h2>
        <p>Wpisz nazwę przystanku. Sprawdzę, z których najbliższych przystanków dojedziesz tam bezpośrednio.</p>
      </div>`;
  }

  const timeIndex = 0;
  const recentIndex = timePicks.length;
  const favIndex = timePicks.length + recentPicks.length;
  return `
    ${
      timePicks.length
        ? `<div class="section-block">
            <div class="section-head"><span class="section-title">O tej porze</span></div>
            <div class="suggest-list">
              ${timePicks
                .map((item, index) =>
                  tripSuggestionChip(item, timeIndex + index, "recent")
                )
                .join("")}
            </div>
          </div>`
        : ""
    }
    ${
      recentPicks.length
        ? `<div class="section-block">
            <div class="section-head"><span class="section-title">Ostatnio</span></div>
            <div class="suggest-list">
              ${recentPicks
                .map((item, index) =>
                  tripSuggestionChip(item, recentIndex + index, "recent")
                )
                .join("")}
            </div>
          </div>`
        : ""
    }
    ${
      favPicks.length
        ? `<div class="section-block">
            <div class="section-head"><span class="section-title">Ulubione</span></div>
            <div class="suggest-list">
              ${favPicks
                .map((item, index) =>
                  tripSuggestionChip(item, favIndex + index, "fav")
                )
                .join("")}
            </div>
          </div>`
        : ""
    }`;
}
function tripLegHtml(part) {
  if (part.type === "walk") {
    return `
      <div class="trip-leg trip-leg-walk">
        <span class="trip-leg-icon"><svg class="i"><use href="#i-walk"></use></svg></span>
        <span class="trip-leg-copy">
          <span class="trip-leg-title">${part.minutes} min pieszo</span>
          <span class="trip-leg-sub">${fmtDistance(part.meters)}</span>
        </span>
      </div>`;
  }
  if (part.type === "transfer") {
    const walk = part.meters > 0
      ? ` · ${part.minutes} min pieszo · ${fmtDistance(part.meters)}`
      : ` · ${part.minutes} min`;
    return `
      <div class="trip-step transfer">
        <svg class="i"><use href="#i-swap"></use></svg>
        <span>Przesiadka${walk}</span>
      </div>`;
  }
  if (part.type !== "transit") return "";
  const type = part.lineType === "tram" ? "tram" : "bus";
  return `
    <div class="trip-leg">
      <span class="dep-badge ${type}">${esc(part.line)}</span>
      <span class="trip-leg-copy">
        <span class="trip-leg-title">${esc(part.from)} → ${esc(part.to)}</span>
        <span class="trip-leg-sub">kier. ${esc(part.direction)} · ${part.stops} ${plural(
          part.stops,
          "przystanek",
          "przystanki",
          "przystanków"
        )} · ${part.minutes} min</span>
      </span>
      <span class="trip-leg-time">${fmtTime(part.departureAt)}</span>
    </div>`;
}

function tripRouteCard(route, index) {
  const departure = Number.isFinite(route.startAt) ? fmtTime(route.startAt) : "—";
  const arrival = Number.isFinite(route.endAt) ? fmtTime(route.endAt) : "—";
  const transferText = route.transfers
    ? `${route.transfers} ${plural(route.transfers, "przesiadka", "przesiadki", "przesiadek")}`
    : "bez przesiadki";
  const walkText = route.walkMeters > 0 ? `${fmtDistance(route.walkMeters)} pieszo` : "";
  const meta = [transferText, walkText].filter(Boolean).join(" · ");
  return `
    <article class="trip-route">
      <div class="trip-route-head">
        <div class="trip-route-when">
          <b>${departure}</b><span>→</span><b>${arrival}</b>
        </div>
        <span class="trip-route-duration">${route.durationMinutes} min</span>
      </div>
      <div class="trip-route-meta">${esc(meta)}</div>
      <div class="trip-route-legs">${route.parts.map(tripLegHtml).join("")}</div>
    </article>`;
}

function renderTripResults() {
  const data = state.trip.data;
  if (!data) return "";
  const routes = Array.isArray(data.routes) ? data.routes : [];
  if (!routes.length) {
    return `
      <div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-route"></use></svg></div>
        <h2>Brak połączenia</h2>
        <p>Nie znalazłem trasy do „${esc(
          data.to?.name || state.trip.to?.name || ""
        )}”. Spróbuj innego celu albo przystanku startowego.</p>
        <button class="primary-btn" type="button" data-trip-act="dest">Zmień cel</button>
      </div>`;
  }

  return `
    <div class="trip-results-head">
      <div class="eyebrow">POŁĄCZENIA</div>
      <h2 class="trip-results-title">${esc(data.to?.name || state.trip.to?.name || "")}</h2>
      <p class="trip-results-sub">${routes.length} ${plural(
        routes.length,
        "propozycja",
        "propozycje",
        "propozycji"
      )} · start: ${esc(tripOriginLabel())}</p>
    </div>
    ${routes.slice(0, 4).map(tripRouteCard).join("")}
    ${
      data.warning
        ? `<div class="notice"><svg class="i"><use href="#i-cloud"></use></svg><span>${esc(
            data.warning
          )}</span></div>`
        : ""
    }`;
}
async function runTripSearch() {
  const to = state.trip.to;
  if (!to?.id) return;
  if (state.trip.from.mode === "location" && state.nearbyMode === "empty") {
    state.trip.loading = false;
    state.trip.error = null;
    state.trip.data = null;
    state.trip.needsOrigin = true;
    renderTripPage();
    return;
  }
  state.trip.needsOrigin = false;
  const token = ++state.trip.token;
  state.trip.loading = true;
  state.trip.error = null;
  state.trip.data = null;
  renderTripPage();

  const params = new URLSearchParams({ toId: to.id, count: "4" });
  if (state.trip.from.mode === "stop") {
    params.set("fromId", state.trip.from.stop.id);
  } else {
    const center = state.user ?? CENTER;
    params.set("fromLat", String(center.lat));
    params.set("fromLon", String(center.lon));
    params.set("fromName", state.user ? "Moja lokalizacja" : "Centrum Wrocławia");
  }

  try {
    const data = await api(`/api/plan?${params.toString()}`);
    if (token !== state.trip.token) return;
    state.trip.data = data;
    state.trip.loading = false;
    renderTripPage();
    haptic();
  } catch (error) {
    if (token !== state.trip.token) return;
    state.trip.loading = false;
    state.trip.error = errorText(error);
    renderTripPage();
  }
}

function renderTripPage() {
  const origin = tripOriginLabel();
  const destination = state.trip.to?.name ?? "";
  const content = state.trip.needsOrigin
    ? `<div class="state-card">
        <div class="state-icon"><svg class="i"><use href="#i-locate"></use></svg></div>
        <h2>Wybierz przystanek początkowy</h2>
        <p>W pobliżu nie ma przystanków. Wskaż, skąd chcesz sprawdzić połączenie.</p>
        <button class="primary-btn" type="button" data-trip-act="origin">Wybierz przystanek</button>
      </div>`
    : state.trip.loading
    ? `<div class="skeleton trip"></div><div class="skeleton trip"></div>`
    : state.trip.error
      ? `<div class="state-card">
          <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
          <h2>Nie udało się sprawdzić połączeń</h2>
          <p>${esc(state.trip.error)}</p>
          <button class="primary-btn" type="button" data-trip-act="retry">Spróbuj ponownie</button>
        </div>`
      : state.trip.data
        ? renderTripResults()
        : renderTripSuggestions();

  tripScroll.innerHTML = `
    <div class="page-head">
      <div class="eyebrow">WROCŁAW</div>
      <h1 class="page-title">Dokąd?</h1>
      <p class="page-sub">Wybierz cel. Sprawdzę najszybsze połączenia — bezpośrednie i z przesiadkami.</p>
    </div>
    <div class="trip-form">
      <button class="trip-field" type="button" data-trip-act="origin">
        <span class="trip-field-icon"><svg class="i"><use href="#i-locate"></use></svg></span>
        <span class="trip-field-copy">
          <span class="trip-label">Skąd</span>
          <span class="trip-value">${esc(origin)}</span>
        </span>
        <svg class="i chev"><use href="#i-chev"></use></svg>
      </button>
      <button class="trip-field" type="button" data-trip-act="dest">
        <span class="trip-field-icon"><svg class="i"><use href="#i-search"></use></svg></span>
        <span class="trip-field-copy">
          <span class="trip-label">Dokąd</span>
          <span class="trip-value ${destination ? "" : "muted"}">${
            destination ? esc(destination) : "Wybierz przystanek"
          }</span>
        </span>
        <svg class="i chev"><use href="#i-chev"></use></svg>
      </button>
    </div>
    ${content}`;
}

function onTripClick(event) {
  const target = event.target;
  const action = target.closest("[data-trip-act]")?.dataset.tripAct;
  if (action === "origin") {
    openSearch("tripFrom");
    return;
  }
  if (action === "dest") {
    openSearch("tripTo");
    return;
  }
  if (action === "retry") {
    runTripSearch();
    return;
  }
  const suggestion = target.closest("[data-trip-to]");
  if (suggestion) {
    const item = state.trip.suggestions?.[Number(suggestion.dataset.tripTo)];
    if (!item) return;
    state.trip.to = item;
    recordTripHabit(item, state.trip.from);
    runTripSearch();
    return;
  }
  const stop = target.closest("[data-stop]");
  if (stop) {
    haptic();
    switchNav("map");
    setTimeout(() => openStop(stop.dataset.stop), 30);
    return;
  }
  const navTo = target.closest("[data-nav-to]");
  if (navTo) {
    switchNav(navTo.dataset.navTo);
  }
}

/* ---------------- favorites page ---------------- */

function renderFavoritePreview(stop) {
  return state.favPreviews[stop.id]?.label ?? "";
}

function favoriteCard(stop) {
  return stopCard(stop, {
    preview: renderFavoritePreview(stop),
    previewKey: stop.id,
  });
}

function renderFavoritesPage() {
  const favorites = state.favs;
  const favoriteIds = new Set(favorites.map((stop) => stop.id));
  const frequent = habitStopList(6, favoriteIds);
  const recent = recentStopList(4).filter((stop) => !favoriteIds.has(stop.id));

  favScroll.innerHTML = `
    <div class="page-head">
      <div class="eyebrow">WROCŁAW</div>
      <h1 class="page-title">Ulubione</h1>
      <p class="page-sub">Twoje przystanki i skróty, które wybierasz najczęściej.</p>
    </div>
    ${
      favorites.length
        ? `<div class="section-block">
            <div class="section-head"><span class="section-title">Przypięte</span></div>
            <div class="fav-list">
              ${favorites.map((stop) => favoriteCard(stop)).join("")}
            </div>
          </div>`
        : `<div class="fav-empty">
            <div class="state-icon"><svg class="i"><use href="#i-star"></use></svg></div>
            <h2>Jeszcze pusto</h2>
            <p>Otwórz przystanek na mapie i dotknij gwiazdki, żeby mieć go zawsze pod ręką.</p>
            <button class="primary-btn" type="button" data-nav-to="map">Przejdź do mapy</button>
          </div>`
    }
    ${
      frequent.length
        ? `<div class="section-block">
            <div class="section-head"><span class="section-title">Często używane</span></div>
            <div class="fav-list">
              ${frequent.map((stop) => stopCard(stop)).join("")}
            </div>
          </div>`
        : ""
    }
    ${
      recent.length
        ? `<div class="section-block">
            <div class="section-head"><span class="section-title">Ostatnio</span></div>
            <div class="suggest-list">
              ${recent
                .map(
                  (stop) => `
                    <button class="suggest-chip" type="button" data-stop="${esc(stop.id)}">
                      <svg class="i"><use href="#i-clock"></use></svg>
                      ${esc(stop.name)}
                    </button>`
                )
                .join("")}
            </div>
          </div>`
        : ""
    }`;

  loadFavoritePreviews();
}

async function loadFavoritePreviews() {
  const token = ++state.favPreviewToken;
  const favorites = state.favs.slice(0, 3);
  const center = state.user ?? CENTER;
  const now = Date.now();

  await Promise.all(
    favorites.map(async (stop) => {
      const cached = state.favPreviews[stop.id];
      if (cached && now - cached.savedAt < 60000) return;
      try {
        const data = await api(
          `/api/stop?id=${encodeURIComponent(stop.id)}&lat=${center.lat}&lon=${center.lon}`
        );
        if (token !== state.favPreviewToken) return;
        const departure = (data.departures ?? []).find((item) => item.at > Date.now());
        state.favPreviews[stop.id] = departure
          ? {
              label: `${departure.line} · ${countdown(departure.at)}`,
              savedAt: Date.now(),
            }
          : { label: "brak odjazdów", savedAt: Date.now() };
      } catch {
        if (token !== state.favPreviewToken) return;
        state.favPreviews[stop.id] = {
          label: "sprawdź odjazdy",
          savedAt: Date.now(),
        };
      }
      const node = favScroll.querySelector(
        `[data-preview="${CSS.escape(stop.id)}"]`
      );
      if (node) node.textContent = state.favPreviews[stop.id]?.label ?? "";
    })
  );
}

function onFavClick(event) {
  const navTo = event.target.closest("[data-nav-to]");
  if (navTo) {
    switchNav(navTo.dataset.navTo);
    return;
  }
  const stop = event.target.closest("[data-stop]");
  if (stop) {
    haptic();
    switchNav("map");
    setTimeout(() => openStop(stop.dataset.stop), 30);
  }
}

/* ---------------- habits / smart shortcuts ---------------- */

function loadHabits() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HABITS_KEY) || "{}");
    if (!Array.isArray(parsed.events)) return { events: [] };
    return {
      events: parsed.events
        .filter((event) => event && typeof event.at === "number")
        .slice(-200),
    };
  } catch {
    return { events: [] };
  }
}

function saveHabits() {
  try {
    localStorage.setItem(
      HABITS_KEY,
      JSON.stringify({ events: state.habits.events.slice(-200) })
    );
  } catch {}
}

function sameDayType(a, b) {
  const weekend = (date) => date.getDay() === 0 || date.getDay() === 6;
  return weekend(a) === weekend(b);
}

function habitWeight(at, now = Date.now()) {
  const days = Math.max(0, (now - at) / 86400000);
  const recency = Math.exp(-days / 21);
  const eventDate = new Date(at);
  const nowDate = new Date(now);
  const minutes = eventDate.getHours() * 60 + eventDate.getMinutes();
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const distance = Math.min(
    Math.abs(minutes - nowMinutes),
    1440 - Math.abs(minutes - nowMinutes)
  );
  const timeBoost = sameDayType(eventDate, nowDate) && distance <= 120 ? 1.7 : 1;
  return recency * timeBoost;
}

function recordHabit(event) {
  if (!event || !event.at) return;
  state.habits.events.push(event);
  if (state.habits.events.length > 200) {
    state.habits.events.splice(0, state.habits.events.length - 200);
  }
  saveHabits();
}

function recordStopHabit(stop) {
  if (!stop?.id || !stop?.name) return;
  recordHabit({ type: "stop", id: stop.id, name: stop.name, at: Date.now() });
}

function recordTripHabit(to, from = null) {
  if (!to?.id || !to?.name) return;
  const fromStop = from?.mode === "stop" ? from.stop : null;
  recordHabit({
    type: "trip",
    toId: to.id,
    toName: to.name,
    fromId: fromStop?.id ?? null,
    fromName: fromStop?.name ?? "Moja lokalizacja",
    at: Date.now(),
  });
}

function habitStopList(limit = 6, excludeIds = new Set()) {
  const now = Date.now();
  const scores = new Map();
  const labels = new Map();
  for (const event of state.habits.events) {
    const items =
      event.type === "trip"
        ? [
            { id: event.fromId, name: event.fromName, weight: 1.1 },
            { id: event.toId, name: event.toName, weight: 1.25 },
          ]
        : [{ id: event.id, name: event.name, weight: 1 }];
    for (const item of items) {
      if (!item.id || !item.name || excludeIds.has(item.id)) continue;
      if (!labels.has(item.id)) labels.set(item.id, item.name);
      scores.set(
        item.id,
        (scores.get(item.id) ?? 0) + habitWeight(event.at, now) * item.weight
      );
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, score]) => ({ id, name: labels.get(id), score }));
}

function recentStopList(limit = 5) {
  const seen = new Set();
  const result = [];
  for (const event of [...state.habits.events].reverse()) {
    if (event.type !== "stop" || !event.id || seen.has(event.id)) continue;
    seen.add(event.id);
    result.push({ id: event.id, name: event.name });
    if (result.length >= limit) break;
  }
  return result;
}

function recentDestinationList(limit = 5) {
  const seen = new Set();
  const result = [];
  for (const event of [...state.habits.events].reverse()) {
    if (event.type !== "trip" || !event.toId || seen.has(event.toId)) continue;
    seen.add(event.toId);
    result.push({ id: event.toId, name: event.toName, at: event.at });
    if (result.length >= limit) break;
  }
  return result;
}

function timeDestinationList(limit = 3) {
  const now = Date.now();
  const current = new Date(now);
  const seen = new Set();
  const result = [];
  for (const event of [...state.habits.events].reverse()) {
    if (event.type !== "trip" || !event.toId || seen.has(event.toId)) continue;
    const date = new Date(event.at);
    if (!sameDayType(date, current)) continue;
    const minutes = date.getHours() * 60 + date.getMinutes();
    const nowMinutes = current.getHours() * 60 + current.getMinutes();
    const distance = Math.min(
      Math.abs(minutes - nowMinutes),
      1440 - Math.abs(minutes - nowMinutes)
    );
    if (distance > 120) continue;
    seen.add(event.toId);
    result.push({ id: event.toId, name: event.toName, at: event.at });
    if (result.length >= limit) break;
  }
  return result;
}
/* ---------------- line route ---------------- */

async function openLine(lineId) {
  if (!lineId) return;
  lineOverlay.hidden = false;
  updateMapMode();
  if (routeLayer) routeLayer.clearLayers();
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

function drawRouteOnMap(routeStops, type) {
  if (!map || !routeLayer) return;
  routeLayer.clearLayers();
  const points = routeStops
    .filter((stop) => Number.isFinite(stop.x) && Number.isFinite(stop.y))
    .map((stop) => [stop.y, stop.x]);
  if (points.length < 2) return;
  const color = type === "tram" ? "#0a84ff" : "#ff9f0a";
  const line = L.polyline(points, {
    color,
    weight: 6,
    opacity: 0.9,
    lineCap: "round",
    lineJoin: "round",
  }).addTo(routeLayer);
  L.circleMarker(points[0], {
    radius: 5,
    color: "#ffffff",
    weight: 2,
    fillColor: color,
    fillOpacity: 1,
  }).addTo(routeLayer);
  L.circleMarker(points[points.length - 1], {
    radius: 5,
    color: "#ffffff",
    weight: 2,
    fillColor: color,
    fillOpacity: 1,
  }).addTo(routeLayer);
  const panelHeight = linePanel.getBoundingClientRect().height || window.innerHeight * 0.56;
  try {
    map.fitBounds(line.getBounds(), {
      paddingTopLeft: [30, 92],
      paddingBottomRight: [30, Math.round(panelHeight + 30)],
      maxZoom: 15,
      animate: true,
    });
  } catch {}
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
  drawRouteOnMap(routeStops, type);
}

function closeLine() {
  lineOverlay.hidden = true;
  linePanel.innerHTML = "";
  state.line = null;
  if (routeLayer) routeLayer.clearLayers();
  updateMapMode();
  updateStopPins();
  if (state.view === "stop" && state.stop) flyToStop(state.stop);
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
  if (state.nearbyMode !== "nearby") return null;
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