import { state, lineOverlay, linePanel, api, errorText, esc, haptic } from "./core.js";
import { skeletonRows } from "./components.js";
import {
  updateMapMode, clearRouteOnMap, drawRouteOnMap, flyToStop, updateStopPins,
} from "./map.js";
import { actions } from "./actions.js";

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
  actions.syncBackButton?.();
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
  actions.syncBackButton?.();
}


export { openLine, renderLine, closeLine };
