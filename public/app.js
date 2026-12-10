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
  drawRouteOnMap, clearRouteOnMap,
} from "./js/map.js";
import { actions } from "./js/actions.js";
import { renderTripPage, runTripSearch, onTripClick } from "./js/trip.js";

actions.openSearch = openSearch;
actions.switchNav = switchNav;
actions.openStop = openStop;

/* ---------------- boot ---------------- */

initTelegram();
initMap((id) => openStop(id));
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

/* ---------------- line route ---------------- */

async function openLine(lineId) {
  if (!lineId) return;
  lineOverlay.hidden = false;
  updateMapMode();
  clearRouteOnMap();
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
  drawRouteOnMap(routeStops, type);
}

function closeLine() {
  lineOverlay.hidden = true;
  linePanel.innerHTML = "";
  state.line = null;
  clearRouteOnMap();
  updateMapMode();
  updateStopPins();
  if (state.view === "stop" && state.stop) flyToStop(state.stop);
  syncBackButton();
}

/* ---------------- misc ---------------- */
