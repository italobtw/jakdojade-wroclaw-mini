import {
  state, CENTER, tripScroll, api, errorText, fmtTime, fmtDistance, plural, esc,
  recordTripHabit, haptic, recentDestinationList, timeDestinationList,
} from "./core.js";
import { actions } from "./actions.js";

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

function tripRouteCard(route, index, { preview = false } = {}) {
  const interactive = index !== undefined && !preview;
  const departure = Number.isFinite(route.startAt) ? fmtTime(route.startAt) : "—";
  const arrival = Number.isFinite(route.endAt) ? fmtTime(route.endAt) : "—";
  const transferText = route.transfers
    ? `${route.transfers} ${plural(route.transfers, "przesiadka", "przesiadki", "przesiadek")}`
    : "bez przesiadki";
  const walkText = route.walkMeters > 0 ? `${fmtDistance(route.walkMeters)} pieszo` : "";
  const meta = [transferText, walkText].filter(Boolean).join(" · ");
  return `
    <article class="trip-route"${interactive ? ` data-trip-route="${index}" role="button" tabindex="0"` : ""}>
      <div class="trip-route-head">
        <div class="trip-route-when">
          <b>${departure}</b><span>→</span><b>${arrival}</b>
        </div>
        <span class="trip-route-duration">${route.durationMinutes} min</span>
      </div>
      <div class="trip-route-meta">${esc(meta)}</div>
      <div class="trip-route-legs">${route.parts.map(tripLegHtml).join("")}</div>
      ${interactive ? `<div class="trip-route-hint"><svg class="i"><use href="#i-map"></use></svg>Zobacz na mapie</div>` : ""}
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
    ${routes
      .slice(0, 4)
      .map((route, index) => tripRouteCard(route, index))
      .join("")}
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
  const routeCard = target.closest("[data-trip-route]");
  if (routeCard) {
    haptic();
    actions.openTripPreview?.(Number(routeCard.dataset.tripRoute));
    return;
  }
  const action = target.closest("[data-trip-act]")?.dataset.tripAct;
  if (action === "origin") {
    actions.openSearch("tripFrom");
    return;
  }
  if (action === "dest") {
    actions.openSearch("tripTo");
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
    actions.switchNav("map");
    setTimeout(() => actions.openStop(stop.dataset.stop), 30);
    return;
  }
  const navTo = target.closest("[data-nav-to]");
  if (navTo) {
    actions.switchNav(navTo.dataset.navTo);
  }
}

/* ---------------- favorites page ---------------- */


export { tripOriginLabel, renderTripPage, runTripSearch, onTripClick, tripRouteCard };
