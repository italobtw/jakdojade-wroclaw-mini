import {
  state, CENTER, NEAREST_LIMIT, mapEl, sheet, topChrome, api, lineOverlay,
  linePanel, tg, themeMedia, esc,
} from "./core.js";

let map = null;
let stopLayer = null;
let overviewLayer = null;
let routeLayer = null;
let trainLayer = null;
let trainMarker = null;
let userLayer = null;
let mapLightLayer = null;
let mapDarkLayer = null;
const markers = new Map();

let stopSelectHandler = null;
let trainSelectHandler = null;

function selectStop(id) {
  if (typeof stopSelectHandler === "function") stopSelectHandler(id);
}

function selectTrain(id) {
  if (typeof trainSelectHandler === "function") trainSelectHandler(id);
}

function initMap(onStopSelect, onTrainSelect) {
  stopSelectHandler = typeof onStopSelect === "function" ? onStopSelect : null;
  trainSelectHandler = typeof onTrainSelect === "function" ? onTrainSelect : null;
  if (!window.L || !mapEl) return;
  try {
    map = L.map(mapEl, {
      zoomControl: false,
      attributionControl: false,
      preferCanvas: false,
      zoomSnap: 0.5,
    }).setView([CENTER.lat, CENTER.lon], 14);

    const tileOptions = {
      maxZoom: 19,
      maxNativeZoom: 18,
      crossOrigin: true,
      detectRetina: false,
      referrerPolicy: "no-referrer",
    };
    mapLightLayer = L.tileLayer(
      "https://maps.jakdojade.pl/osm/{z}/{x}/{y}.png",
      tileOptions
    );
    mapDarkLayer = L.tileLayer(
      "https://maps.jakdojade.pl/osm/{z}/{x}/{y}.png",
      { ...tileOptions, className: "tiles-dark" }
    );
    let tileFallbackApplied = false;
    const applyTileFallback = () => {
      if (tileFallbackApplied) return;
      tileFallbackApplied = true;
      const fallback = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
      mapLightLayer.setUrl(fallback);
      mapDarkLayer.setUrl(fallback);
    };
    mapLightLayer.on("tileerror", applyTileFallback);
    mapDarkLayer.on("tileerror", applyTileFallback);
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
    trainLayer = L.layerGroup().addTo(map);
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
      selectStop(stop.id);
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
    marker.on("click", () => selectStop(stop.id));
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

function plotTrainStation() {
  if (!map || !trainLayer) return;
  trainLayer.clearLayers();
  trainMarker = null;
  if (state.nav !== "map") return;
  const visible =
    state.view === "train" ||
    (state.view === "list" && state.sheetTab === "trains");
  if (!visible) return;
  const data = state.trains?.data;
  const station = data?.ok ? data.station : null;
  if (!station || !Number.isFinite(station.lat) || !Number.isFinite(station.lon)) {
    return;
  }
  if (Number.isFinite(station.distance) && station.distance > 12000) return;
  const icon = L.divIcon({
    className: "map-train-wrap",
    html: `<div class="map-train-pin"><span class="map-train-icon"><svg class="i"><use href="#i-train"></use></svg></span><span class="map-train-label">${esc(
      station.name
    )}</span></div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
  trainMarker = L.marker([station.lat, station.lon], {
    icon,
    keyboard: false,
    zIndexOffset: 600,
  }).addTo(trainLayer);
  trainMarker.on("click", () => selectTrain(station.id));
}

function updateMapMode() {
  if (!map || state.nav !== "map") return;
  plotTrainStation();
  if (state.view === "stop" || state.view === "tripPreview" || !lineOverlay.hidden) {
    if (overviewLayer) overviewLayer.clearLayers();
    if (state.view === "tripPreview" && stopLayer) stopLayer.clearLayers();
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
function visibleMapArea() {
  const height = window.innerHeight;
  const top = (topChrome?.getBoundingClientRect().bottom ?? 0) + 12;
  const sheetTop = sheet?.getBoundingClientRect().top ?? height * 0.55;
  const bottom = Math.max(top + 140, Math.min(height - 70, sheetTop - 12));
  return {
    top,
    bottom,
    centerY: Math.round(top + (bottom - top) / 2),
  };
}

function centerMapPoint(lat, lon, zoom, animate = true) {
  if (!map) return;
  try {
    const size = map.getSize();
    const { centerY } = visibleMapArea();
    const point = map.project([lat, lon], zoom);
    const offset = L.point(size.x / 2, centerY).subtract(
      L.point(size.x / 2, size.y / 2)
    );
    const center = map.unproject(point.subtract(offset), zoom);
    map.flyTo(center, zoom, { duration: animate ? 0.65 : 0 });
  } catch {}
}

function centerOnUser(animate = true) {
  if (!map || !state.user) return;
  centerMapPoint(state.user.lat, state.user.lon, 13, animate);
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
  if (points.length < 2) return;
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
  centerMapPoint(stop.y, stop.x, 16, true);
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


function drawTripOnMap(route) {
  if (!map || !routeLayer) return;
  routeLayer.clearLayers();
  const points = [];
  for (const part of route?.parts ?? []) {
    const shape = (part.shape ?? [])
      .map((point) => [Number(point?.[0]), Number(point?.[1])])
      .filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));
    if (shape.length < 2) continue;
    points.push(...shape);
    if (part.type === "transit") {
      const color = part.lineType === "tram" ? "#0a84ff" : "#ff9f0a";
      L.polyline(shape, {
        color: "#ffffff",
        weight: 9,
        opacity: 0.9,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(routeLayer);
      L.polyline(shape, {
        color,
        weight: 6,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(routeLayer);
    } else {
      L.polyline(shape, {
        color: "#8e8e93",
        weight: 4,
        opacity: 0.85,
        dashArray: part.type === "walk" ? "1 7" : "4 6",
        lineCap: "round",
      }).addTo(routeLayer);
    }
  }
  if (points.length) {
    const start = points[0];
    const end = points[points.length - 1];
    L.circleMarker(start, {
      radius: 7,
      color: "#ffffff",
      weight: 3,
      fillColor: "#34c759",
      fillOpacity: 1,
    }).addTo(routeLayer);
    L.circleMarker(end, {
      radius: 7,
      color: "#ffffff",
      weight: 3,
      fillColor: "#ff3b30",
      fillOpacity: 1,
    }).addTo(routeLayer);
  }
  const bounds = L.latLngBounds(points);
  if (!bounds.isValid()) return;
  const sheetTop = sheet?.getBoundingClientRect().top ?? window.innerHeight * 0.5;
  try {
    map.fitBounds(bounds, {
      paddingTopLeft: [30, 92],
      paddingBottomRight: [
        30,
        Math.max(120, Math.round(window.innerHeight - sheetTop + 28)),
      ],
      maxZoom: 15,
      animate: true,
    });
  } catch {}
}

function clearRouteOnMap() {
  if (routeLayer) routeLayer.clearLayers();
}

export {
  map,
  initMap,
  initTheme,
  applyTheme,
  syncUserLayer,
  loadMapStops,
  updateMapMode,
  centerOnUser,
  fitStops,
  flyToStop,
  updateStopPins,
  plotTrainStation as updateTrainPin,
  drawRouteOnMap,
  drawTripOnMap,
  clearRouteOnMap,
};
