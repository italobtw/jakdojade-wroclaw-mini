export const WARSAW_CENTER = { lat: 51.1098, lon: 17.0322 };
export const NEARBY_MAX_METERS = 3000;

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(meters?: number | null) {
  if (meters === undefined || meters === null || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

const timeFormatter = new Intl.DateTimeFormat('pl-PL', {
  hour: '2-digit',
  minute: '2-digit',
});

export function formatTime(at?: number | null) {
  if (at === undefined || at === null || !Number.isFinite(at)) return '—';
  return timeFormatter.format(new Date(at));
}

export function countdown(at: number) {
  const diff = at - Date.now();
  if (!Number.isFinite(diff)) return '';
  if (diff <= 0) return 'teraz';
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'teraz';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function plural(count: number, one: string, few: string, many: string) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function stopDistanceLabel(stop: { distance?: number | null }) {
  return formatDistance(stop.distance);
}
