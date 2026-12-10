import { esc, stopDistance, isFavorite, fmtDistance } from "./core.js";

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

function skeletonRows(count = 3) {
  return Array.from({ length: count }, () => '<div class="skeleton stop"></div>').join("");
}


export { emptyState, stopCard, lineBadge, skeletonRows };
