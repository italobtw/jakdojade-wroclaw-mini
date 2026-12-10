import {
  state, searchShell, locateBtn, searchOverlay, searchInput, searchClear,
  searchCancel, searchResults, api, esc, stopDistance, fmtDistance, haptic,
  recordTripHabit, habitStopList, recentDestinationList, NEAREST_LIMIT,
} from "./core.js";
import { stopCard, lineBadge, skeletonRows } from "./components.js";
import { actions } from "./actions.js";
import { runTripSearch, renderTripPage } from "./trip.js";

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
  actions.syncBackButton?.();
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
  actions.syncBackButton?.();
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
  actions.openStop(stop.id);
}
/* ---------------- trip planner ---------------- */


function initSearch() {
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
}

export { initSearch, openSearch, closeSearch };
