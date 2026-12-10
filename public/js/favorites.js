import {
  state, favScroll, api, countdown, esc, habitStopList, recentStopList,
} from "./core.js";
import { stopCard } from "./components.js";
import { actions } from "./actions.js";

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
    actions.switchNav(navTo.dataset.navTo);
    return;
  }
  const stop = event.target.closest("[data-stop]");
  if (stop) {
    haptic();
    actions.switchNav("map");
    setTimeout(() => actions.openStop(stop.dataset.stop), 30);
  }
}

/* ---------------- habits / smart shortcuts ---------------- */

/* ---------------- line route ---------------- */

export { renderFavoritesPage, onFavClick };
