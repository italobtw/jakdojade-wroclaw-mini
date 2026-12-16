import {
  tg, $, $$, CENTER, FAV_KEY, HABITS_KEY, REFRESH_MS, NEAREST_LIMIT,
  NEARBY_MAX_METERS, SHEET_MIN, mapEl, sheet, sheetScroll, topChrome,
  tabbar, tripPage, tripScroll, favPage, favScroll, searchShell, locateBtn,
  searchOverlay, searchInput, searchClear, searchCancel, searchResults,
  lineOverlay, linePanel, toastEl, themeMedia, state, timeFormatter,
  haptic, api, errorText, stopDistance, haversineMeters, fmtDistance,
  fmtTime, fmtClock, countdown, plural, esc, showToast, saveFavorites,
  favoriteEntry, isFavorite, migrateFavoriteStop, recordStopHabit,
  recordTripHabit, habitStopList, recentStopList, recentDestinationList,
  timeDestinationList,
} from "./js/core.js";
import {
  map, initMap, initTheme, applyTheme, syncUserLayer, loadMapStops,
  updateMapMode, centerOnUser, fitStops, flyToStop, updateStopPins,
  drawRouteOnMap, drawTripOnMap, clearRouteOnMap, updateTrainPin,
} from "./js/map.js";
import { actions } from "./js/actions.js";
import { renderTripPage, runTripSearch, onTripClick, tripRouteCard } from "./js/trip.js";
import { emptyState, stopCard, lineBadge, skeletonRows } from "./js/components.js";
import { renderFavoritesPage, onFavClick } from "./js/favorites.js";
import { initSearch, openSearch, closeSearch } from "./js/search.js";
import { openLine, renderLine, closeLine } from "./js/line.js";

actions.openSearch = openSearch;
actions.switchNav = switchNav;
actions.openStop = openStop;
actions.openTripPreview = openTripPreview;
actions.syncBackButton = syncBackButton;

/* ---------------- boot ---------------- */

initTelegram();
initMap((id) => openStop(id), (stationId) => openTrain(stationId));
initTheme();
bindUi();
renderStart();
loadNearby({ fit: true });
setTimeout(() => {
  if (
    state.nav === "map" &&
    state.view === "list" &&
    !state.indexProgress &&
    document.querySelector("#sheet .warming")
  ) {
    renderWarming(null, { wake: true });
  }
}, 3500);
setTimeout(() => requestLocation({ silent: true }), 700);
setInterval(tick, 1000);
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  if (state.nav !== "map") return;
  if (state.view === "train") {
    refreshTrain({ silent: true });
  } else if (state.view === "list" && state.sheetTab === "trains" && trainData()) {
    loadTrains(undefined, { force: true });
  }
}, 45000);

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

function syncBackButton() {
  if (!tg?.BackButton) return;
  const visible =
    state.nav !== "map" ||
    state.view === "stop" ||
    state.view === "train" ||
    state.view === "tripPreview" ||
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
  if (state.view === "tripPreview") {
    switchNav("trip");
    return;
  }
  if (state.view === "train" || state.view === "stop") {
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
  if (nav !== "map") {
    if (state.view === "tripPreview") {
      state.view = "list";
      state.trip.preview = null;
      clearRouteOnMap();
    } else if (state.view === "train") {
      state.view = "list";
      state.trainStation = null;
      state.trainDepartures = [];
    }
  }
  tripPage.hidden = nav !== "trip";
  favPage.hidden = nav !== "favs";
  if (nav === "map") {
    searchInput.placeholder = "Szukaj przystanku";
    setTimeout(() => {
      try {
        map?.invalidateSize();
      } catch {}
    }, 40);
    if (state.view === "stop") {
      setSheetDetent("large", { animate: false });
      renderStop();
      updateMapMode();
    } else if (state.view === "train") {
      setSheetDetent("large", { animate: false });
      renderTrain();
      updateMapMode();
    } else if (state.view === "tripPreview") {
      setSheetDetent("medium", { animate: false });
      renderTripPreview();
      updateMapMode();
    } else {
      setSheetDetent("medium", { animate: false });
      renderList();
      updateMapMode();
      if (state.nearbyMode === "empty") centerOnUser(false);
      else fitStops(state.nearby);
    }
  } else if (nav === "trip") {
    if (state.view === "tripPreview") {
      state.view = "list";
      state.trip.preview = null;
      clearRouteOnMap();
    }
    renderTripPage();
  } else {
    renderFavoritesPage();
  }
  syncBackButton();
  haptic();
}

/* ---------------- map ---------------- */

function getSheetMetrics() {
  const navTop = tabbar?.getBoundingClientRect().top ?? window.innerHeight;
  const topBottom = topChrome?.getBoundingClientRect().bottom ?? 0;
  const max = Math.max(240, Math.round(navTop - 10 - (topBottom + 8)));
  const trainSheet =
    state.nearbyMode === "empty" &&
    state.sheetTab === "trains" &&
    Boolean(trainData());
  const empty = state.nearbyMode === "empty" && !trainSheet;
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
  if (
    state.nav === "map" &&
    state.view === "list" &&
    state.nearbyMode === "empty" &&
    state.user
  ) {
    requestAnimationFrame(() => centerOnUser(false));
  }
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
  initSearch();
  tabbar?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-nav]");
    if (button) switchNav(button.dataset.nav);
  });
  locateBtn?.addEventListener("click", () => requestLocation());
  sheetScroll?.addEventListener("click", onSheetClick);
  tripScroll?.addEventListener("click", onTripClick);
  favScroll?.addEventListener("click", onFavClick);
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
    if (document.visibilityState !== "visible") return;
    if (state.view === "stop") {
      refreshStop({ silent: true });
    } else if (state.view === "train") {
      refreshTrain({ silent: true });
    } else if (state.nav === "map" && state.view === "list") {
      if (state.sheetTab === "trains" && trainData()) {
        loadTrains(undefined, { force: true });
      }
      loadNearby({ preserveScroll: true });
    }
  });
}

function onSheetClick(event) {
  const target = event.target;

  const tabButton = target.closest("[data-sheet-tab]");
  if (tabButton) {
    state.sheetTab = tabButton.dataset.sheetTab === "trains" ? "trains" : "stops";
    state.sheetTabTouched = true;
    haptic();
    renderList();
    sheetScroll.scrollTop = 0;
    setSheetDetent("medium");
    updateMapMode();
    return;
  }

  const stopButton = target.closest("[data-stop]");
  if (stopButton) {
    haptic();
    openStop(stopButton.dataset.stop);
    return;
  }

  const trainButton = target.closest("[data-train-station]");
  if (trainButton) {
    haptic();
    openTrain(trainButton.dataset.trainStation);
    return;
  }

  const actionEl = target.closest("[data-act]");
  const action = actionEl?.dataset.act;

  if (action === "back" || action === "train-back") {
    showList();
    return;
  }
  if (action === "train-refresh") {
    refreshTrain();
    return;
  }
  if (action === "preview-close") {
    switchNav("trip");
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
  if (action === "focus-search") {
    openSearch("stop");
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

let locationWatchId = null;
let lastWatchAt = 0;

function startLocationWatch() {
  if (locationWatchId !== null || !navigator.geolocation?.watchPosition) return;
  lastWatchAt = Date.now();
  locationWatchId = navigator.geolocation.watchPosition(
    (position) => {
      const now = Date.now();
      if (now - lastWatchAt < 15000) return;
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      if (state.user) {
        const moved = haversineMeters(state.user.lat, state.user.lon, lat, lon);
        if (moved < 35) return;
      }
      lastWatchAt = now;
      state.user = {
        lat,
        lon,
        accuracy: position.coords.accuracy,
      };
      if (state.nav === "map" && state.view !== "list") {
        syncUserLayer();
        return;
      }
      loadNearby({
        fit:
          state.nav === "map" &&
          state.view === "list" &&
          state.nearbyMode === "empty",
        preserveScroll: true,
      }).then(() => {
        if (state.nav === "trip" && state.trip.from.mode === "location") {
          renderTripPage();
        }
      });
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 }
  );
}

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
      state.sheetTabTouched = false;
      startLocationWatch();
      if (state.warmTimer) {
        clearTimeout(state.warmTimer);
        state.warmTimer = null;
      }
      loadNearby({
        fit: state.nav === "map" && state.view === "list",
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

async function loadNearby({ fit = false, preserveScroll = false } = {}) {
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

    if (state.nearbyMode !== mode) state.sheetTabTouched = false;
    state.nearbyMode = mode;
    state.locationFar = mode === "empty";
    state.nearby = stops.slice(0, NEAREST_LIMIT);
    state.indexProgress = null;
    state.warmStartedAt = 0;
    if (state.warmTimer) {
      clearTimeout(state.warmTimer);
      state.warmTimer = null;
    }
    syncUserLayer();
    if (!state.mapStopsLoaded) loadMapStops();
    loadTrains(state.user ?? CENTER);

    if (state.nav !== "map") return;
    if (state.view === "stop" && state.stop) {
      updateStopPins();
      return;
    }
    if (state.view !== "list") {
      updateMapMode();
      return;
    }
    renderList({ preserveScroll });
    setSheetDetent(state.sheetDetent, { animate: false });
    updateMapMode();
    if (fit) {
      if (mode === "empty") centerOnUser();
      else fitStops(state.nearby);
    }
  } catch (error) {
    if (token !== state.nearbyToken) return;
    if (state.nav !== "map") return;
    const status = Number(error.status) || 0;
    const retryable = status === 0 || status === 502 || status === 503 || status === 504;
    if (retryable) {
      if (status === 503 && error.data?.retryAfter > 120) {
        renderError(
          (error.data.error || "Jakdojade chwilowo ogranicza dostęp") +
            " Odczekaj około " +
            Math.ceil(error.data.retryAfter / 60) +
            " min."
        );
        return;
      }
      const now = Date.now();
      if (!state.warmStartedAt) state.warmStartedAt = now;
      if (now - state.warmStartedAt < 90000) {
        state.indexProgress = status === 503 ? error.data?.progress ?? null : null;
        renderWarming(state.indexProgress, { wake: status !== 503 });
        if (!state.warmTimer) {
          state.warmTimer = setTimeout(() => {
            state.warmTimer = null;
            loadNearby({ fit });
          }, status === 503 ? 1500 : 2500);
        }
        return;
      }
    }
    renderError(errorText(error));
  }
}
function retryNearby() {
  if (state.warmTimer) {
    clearTimeout(state.warmTimer);
    state.warmTimer = null;
  }
  state.warmStartedAt = 0;
  state.indexProgress = null;
  renderWarming(null);
  loadNearby({ fit: true });
}

function showList() {
  if (state.nav !== "map") {
    switchNav("map");
    return;
  }
  state.view = "list";
  state.trip.preview = null;
  state.trainStation = null;
  state.trainDepartures = [];
  state.trainError = null;
  clearRouteOnMap();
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

function renderWarming(progress, { wake = false } = {}) {
  if (state.view === "stop") return;
  const done = Math.max(0, Number(progress?.done) || 0);
  const total = Math.max(0, Number(progress?.total) || 0);
  const percent = total ? Math.max(4, Math.min(100, Math.round((done / total) * 100))) : 8;
  const label = wake
    ? "Budzę serwer…"
    : total
      ? `${done} / ${total} linii`
      : "Pobieram listę linii…";
  const heading = wake ? "Łączę z serwerem" : "Przygotowuję przystanki";
  const copy = wake
    ? "Serwer po przerwie potrzebuje chwili, żeby się obudzić. Zaraz wracam z przystankami."
    : "Pierwsze uruchomienie pobiera rozkłady MPK Wrocław. Kolejne starty będą już natychmiastowe.";

  sheetScroll.innerHTML = `
    <div class="warming">
      <div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div>
      <h2>${heading}</h2>
      <p>${copy}</p>
      ${wake ? "" : `<div class="progress"><span style="width:${percent}%"></span></div>`}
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

/* ---------------- trains ---------------- */

function trainData() {
  const data = state.trains.data;
  if (!data?.ok || !data.station) return null;
  if (Number.isFinite(data.station.distance) && data.station.distance > 12000) {
    return null;
  }
  return {
    station: data.station,
    departures: Array.isArray(data.departures) ? data.departures : [],
  };
}

function trainRow(departure, { board = false } = {}) {
  const color = departure.brandColor || "var(--label)";
  const textColor = departure.brandTextColor || "#ffffff";
  const platformLabel = String(departure.platform ?? "").trim();
  const canceled = Boolean(departure.canceled);
  const delayMinutes = Math.max(
    0,
    Math.round((Number(departure.delaySeconds) || 0) / 60)
  );
  const expectedTime = Number.isFinite(departure.expectedTime)
    ? departure.expectedTime
    : departure.time;
  const timeSub = canceled
    ? "odwołany"
    : delayMinutes > 0
      ? `+${delayMinutes} min`
      : countdown(expectedTime);
  const timeClass = canceled ? " canceled" : delayMinutes > 0 ? " delayed" : "";
  const metaText = [
    departure.train,
    departure.name,
    departure.platformChanged ? "zmiana peronu" : "",
  ]
    .filter(Boolean)
    .map((item) => esc(item))
    .join(" · ");
  const platform = platformLabel
    ? `<span class="train-platform"><b${departure.platformChanged ? ' class="warn"' : ""}>${esc(
        platformLabel
      )}</b><span>${
        departure.platformChanged
          ? "zmiana"
          : departure.track
            ? `tor ${esc(departure.track)}`
            : platformLabel.toUpperCase() === "BUS"
              ? "bus"
              : "peron"
      }</span></span>`
    : "";
  return `
    <div class="train-row${board ? " train-row-board" : ""}">
      <div class="train-when">
        <b${canceled ? ' class="canceled"' : ""}>${canceled ? "—" : fmtTime(expectedTime)}</b>
        <span class="${timeClass}">${timeSub}</span>
      </div>
      <span class="train-brand" style="background:${esc(color)};color:${esc(
        textColor
      )}">${esc(departure.brand || "PKP")}</span>
      <div class="train-info">
        <div class="train-dest">${esc(departure.destination || "Kierunek")}</div>
        <div class="train-meta">${metaText}</div>
      </div>
      ${platform}
    </div>`;
}

function trainTabsHtml(train, active) {
  if (!train) return "";
  const tab = (id, label) => `
    <button class="sheet-tab${active === id ? " active" : ""}" type="button" role="tab" aria-selected="${
      active === id
    }" data-sheet-tab="${id}">${label}</button>`;
  return `<div class="sheet-tabs" role="tablist" aria-label="Widok mapy">
    ${tab("stops", "Przystanki")}
    ${tab("trains", "Pociągi")}
  </div>`;
}

function trainPanelHtml(train) {
  const station = train.station;
  const deps = train.departures.slice(0, 6);
  const distance = Number.isFinite(station.distance)
    ? fmtDistance(station.distance)
    : "";
  const meta = ["Dworzec PKP", distance].filter(Boolean).join(" · ");
  return `
    <section class="train-panel" aria-label="Pociągi z najbliższego dworca">
      <button class="station-card" type="button" data-train-station="${esc(
        station.id
      )}">
        <span class="station-badge"><svg class="i"><use href="#i-train"></use></svg></span>
        <span class="station-copy">
          <span class="station-name">${esc(station.name)}</span>
          <span class="station-meta">${esc(meta)}</span>
        </span>
        <span class="station-action">Tablica<svg class="i"><use href="#i-chev"></use></svg></span>
      </button>
      <div class="train-list-card">
        ${
          deps.length
            ? deps.map((departure) => trainRow(departure)).join("")
            : `<div class="train-empty">Brak najbliższych odjazdów z tego dworca.</div>`
        }
      </div>
      <div class="train-foot">Dane: Koleo / PKP · odświeżane automatycznie</div>
    </section>`;
}

async function loadTrains(center = state.user ?? CENTER, { force = false } = {}) {
  if (!center) return;
  const key = `${center.lat.toFixed(3)},${center.lon.toFixed(3)}`;
  const current = state.trains.data;
  if (
    !force &&
    current?.ok &&
    state.trains.key === key &&
    Date.now() - current.fetchedAt < 60000
  ) {
    return;
  }
  if (state.trains.loading) return;
  const token = ++state.trains.token;
  state.trains.loading = true;
  try {
    const params = new URLSearchParams({
      lat: String(center.lat),
      lon: String(center.lon),
      limit: "6",
    });
    const data = await api(`/api/trains?${params.toString()}`);
    if (token !== state.trains.token) return;
    state.trains.data = data;
    state.trains.key = key;
    state.trains.error = data.ok
      ? null
      : data.warning || "Pociągi chwilowo niedostępne";
    updateTrainPin();
  } catch (error) {
    if (token !== state.trains.token) return;
    state.trains.error = errorText(error);
  } finally {
    if (token === state.trains.token) {
      state.trains.loading = false;
      if (state.trains.data && state.nav === "map" && state.view === "list") {
        const top = sheetScroll.scrollTop;
        renderList({ preserveScroll: true });
        sheetScroll.scrollTop = top;
        if (state.nearbyMode === "empty") setSheetDetent("medium");
        updateMapMode();
      }
    }
  }
}

function renderTrain() {
  const station = state.trainStation;
  if (!station) return;
  const deps = state.trainDepartures;
  const list = state.trainLoading && !deps.length
    ? skeletonRows(5)
    : state.trainError
      ? `<div class="state-card"><div class="state-icon"><svg class="i"><use href="#i-cloud"></use></svg></div><h2>Pociągi niedostępne</h2><p>${esc(
          state.trainError
        )}</p><button class="primary-btn" type="button" data-act="train-refresh">Spróbuj ponownie</button></div>`
      : deps.length
        ? deps.map((departure) => trainRow(departure, { board: true })).join("")
        : `<div class="train-empty">Brak najbliższych odjazdów z tego dworca.</div>`;
  const distance = Number.isFinite(station.distance)
    ? fmtDistance(station.distance)
    : "";
  const meta = [distance, "Dane: Koleo"].filter(Boolean).join(" · ");
  sheetScroll.innerHTML = `
    <div class="train-hero">
      <div class="train-hero-top">
        <button class="icon-btn" type="button" data-act="train-back" aria-label="Wróć">
          <svg class="i"><use href="#i-back"></use></svg>
        </button>
      </div>
      <div class="eyebrow">DWORZEC PKP</div>
      <h1 class="stop-title">${esc(station.name)}</h1>
      <div class="stop-meta">${esc(meta)}</div>
    </div>
    <div class="train-board">${list}</div>
    <div class="train-foot">Odświeżane automatycznie</div>`;
}

async function refreshTrain({ silent = false } = {}) {
  if (!state.trainStation || state.trainLoading) return;
  const token = ++state.trainToken;
  if (!silent) {
    state.trainLoading = true;
    state.trainError = null;
    renderTrain();
  }
  try {
    const params = new URLSearchParams({
      stationId: String(state.trainStation.id),
      limit: "24",
    });
    const data = await api(`/api/trains?${params.toString()}`);
    if (token !== state.trainToken) return;
    if (data.ok) {
      state.trainStation = {
        ...data.station,
        distance: state.trainStation.distance ?? data.station.distance ?? null,
      };
      state.trainDepartures = data.departures;
      state.trainUpdatedAt = data.fetchedAt ?? Date.now();
      state.trainError = null;
    } else if (!silent) {
      state.trainError = data.warning || "Pociągi chwilowo niedostępne";
    }
  } catch (error) {
    if (token !== state.trainToken) return;
    if (!silent) state.trainError = errorText(error);
  } finally {
    if (token === state.trainToken) {
      state.trainLoading = false;
      if (state.view === "train") {
        const top = sheetScroll.scrollTop;
        renderTrain();
        sheetScroll.scrollTop = top;
      }
    }
  }
}

function openTrain(stationId) {
  clearRouteOnMap();
  const matches =
    state.trains.data?.station &&
    String(state.trains.data.station.id) === String(stationId);
  const station = matches
    ? state.trains.data.station
    : { id: stationId, name: "Pociągi", distance: null };
  state.view = "train";
  state.trainStation = { ...station };
  state.trainDepartures = matches ? state.trains.data.departures : [];
  state.trainError = null;
  state.trainLoading = false;
  sheet.classList.remove("stop-mode");
  setSheetDetent("large");
  renderTrain();
  updateMapMode();
  syncBackButton();
  haptic();
  if (Number.isFinite(station.lat) && Number.isFinite(station.lon)) {
    flyToStop({ y: station.lat, x: station.lon });
  }
  refreshTrain({ silent: state.trainDepartures.length > 0 });
}

/* ---------------- trip preview ---------------- */

function renderTripPreview() {
  const route = state.trip.preview;
  if (!route) {
    showList();
    return;
  }
  sheetScroll.innerHTML = `
    <div class="sheet-head">
      <h1 class="sheet-title">Podgląd trasy</h1>
      <button class="ghost-btn" type="button" data-act="preview-close">Wyniki</button>
    </div>
    ${tripRouteCard(route, undefined, { preview: true })}`;
}

function openTripPreview(index) {
  const route = state.trip.data?.routes?.[index];
  if (!route) return;
  state.trip.preview = route;
  state.view = "tripPreview";
  switchNav("map");
  setSheetDetent("medium");
  renderTripPreview();
  updateMapMode();
  drawTripOnMap(route);
  syncBackButton();
  haptic();
}

function renderList({ preserveScroll = false } = {}) {
  const list = state.nearby;
  const empty = state.nearbyMode === "empty";
  const quick = empty ? [] : quickAccessStops();
  const farthest = list[list.length - 1]?.distance;
  const train = trainData();

  if (train && !state.sheetTabTouched) {
    state.sheetTab = empty ? "trains" : "stops";
  }
  const activeTab = train && state.sheetTab === "trains" ? "trains" : "stops";

  let title;
  let subtitle;
  if (activeTab === "trains") {
    title = "Pociągi w pobliżu";
    const distance = fmtDistance(train.station.distance);
    subtitle = ["Najbliższy dworzec PKP", distance].filter(Boolean).join(" · ");
  } else if (empty) {
    title = "Brak przystanków MPK";
    subtitle = "W promieniu 3 km";
  } else if (state.nearbyMode === "city") {
    title = "Wrocław";
    subtitle = "Centrum · " + list.length + " najbliższych";
  } else {
    title = "W pobliżu";
    subtitle =
      list.length +
      " najbliższych" +
      (Number.isFinite(farthest) ? " · do " + fmtDistance(farthest) : "");
  }

  let content;
  if (activeTab === "trains") {
    content = trainPanelHtml(train);
  } else if (empty) {
    content = `
      <div class="empty-state">
        <div class="empty-icon"><svg class="i"><use href="${
          train ? "#i-train" : "#i-search"
        }"></use></svg></div>
        <h2>${
          train
            ? "Brak przystanków MPK w pobliżu"
            : "Brak przystanków w pobliżu"
        }</h2>
        <p>${
          train
            ? "Najbliższy dworzec PKP jest w zakładce Pociągi."
            : "Poszukaj przystanku w innym miejscu albo zaplanuj dojazd."
        }</p>
        <div class="empty-actions">
          <button class="secondary-btn" type="button" data-act="focus-search">Szukaj przystanku</button>
          <button class="primary-btn" type="button" data-act="plan-trip">Zaplanuj dojazd</button>
        </div>
      </div>`;
  } else if (list.length) {
    content = `<div class="stop-list">${list.map(stopCard).join("")}</div>`;
  } else {
    content = emptyState(
      "i-cloud",
      "Brak przystanków",
      "Nie udało się znaleźć przystanków. Spróbuj odświeżyć."
    );
  }

  const scrollTop = sheetScroll.scrollTop;
  sheetScroll.innerHTML = `
    <div class="sheet-head">
      <div class="sheet-head-copy">
        <h1 class="sheet-title">${esc(title)}</h1>
        <div class="sheet-sub">${esc(subtitle)}</div>
      </div>
    </div>
    ${train ? trainTabsHtml(train, activeTab) : ""}
    ${activeTab === "stops" ? quickRailHtml(quick) : ""}
    ${content}`;
  if (preserveScroll) sheetScroll.scrollTop = scrollTop;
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

async function openStop(id, { lineFilter = null } = {}) {
  if (!id) return;
  state.trip.preview = null;
  clearRouteOnMap();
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
      <button class="dep-badge ${type}" type="button" data-act="route" data-line-id="${esc(
        departure.lineId
      )}" aria-label="Pokaż trasę linii ${esc(departure.line)}">${esc(
        departure.line
      )}</button>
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

/* ---------------- misc ---------------- */
