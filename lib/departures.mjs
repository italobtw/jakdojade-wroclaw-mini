import { smartTitle } from "./text.mjs";

export function parseApiDate(value) {
  if (!value) return null;
  const text = String(value)
    .replace(/(\.\d{3})\d+/, "$1")
    .replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : null;
}

export function vehicleKind(vehicleType) {
  if (vehicleType === "VEHICLE_TYPE_TRAM") return "tram";
  if (vehicleType === "VEHICLE_TYPE_BUS") return "bus";
  return "other";
}

export function normalizeDepartures(data) {
  const now = Date.now();
  const departures = [];
  const seen = new Set();

  for (const group of data?.lineDepartures ?? []) {
    const info = group?.lineInfo ?? {};
    const type = vehicleKind(info.vehicleType);
    for (const departure of group?.departures ?? []) {
      const times = departure?.departureTime ?? departure?.arrivalTime;
      if (!times) continue;
      const at = parseApiDate(times.realtimeTime ?? times.scheduleTime);
      if (!at || at < now - 10000) continue;
      const key = `${info.lineId ?? info.lineName}|${departure.headingText ?? ""}|${at}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const markers = Array.isArray(departure.markers) ? departure.markers : [];
      const note =
        markers
          .map((marker) => marker?.description)
          .find(
            (description) =>
              description && !/niskopodłogow/i.test(description) && /\S/.test(description)
          ) ?? null;
      const lowFloor = markers.some(
        (marker) =>
          marker?.symbol === "_" || /niskopodłogow/i.test(marker?.description ?? "")
      );

      departures.push({
        line: info.lineName ?? "",
        lineId: info.lineId ?? "",
        type,
        heading: smartTitle(departure.headingText ?? ""),
        at,
        scheduledAt: parseApiDate(times.scheduleTime),
        live:
          Boolean(times.realtimeTime) ||
          departure.journeyRealtimeStatus === "PRESENT",
        lowFloor,
        note,
        stopCode: group?.stopInfo?.stopPointCode ?? null,
      });
    }
  }

  departures.sort((a, b) => a.at - b.at);
  return departures.slice(0, 80);
}