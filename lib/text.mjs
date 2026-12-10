export function normalizeName(value) {
  return String(value ?? "")
    .toLocaleLowerCase("pl")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function slugify(value) {
  return normalizeName(value)
    .replace(/\s+/g, "-")
    .slice(0, 48)
    .replace(/^-+|-+$/g, "") || "stop";
}

const SMALL_WORDS = new Set(["z", "ze", "i", "w", "we", "na", "do", "od", "przy", "pod", "nad"]);
const KEEP_UPPER = new Set(["PKP", "MPK", "PKS", "DH", "CH", "EP", "WPT", "PWR", "UP", "US", "UM", "NFZ", "PZU", "P+R", "II", "III", "IV"]);

export function smartTitle(value) {
  const raw = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!raw) return "";
  let wordIndex = 0;
  return raw
    .toLocaleLowerCase("pl")
    .split(/(\s+|[-/()])/)
    .map((part) => {
      if (!part || /^\s+$/.test(part) || /^[-/()]$/.test(part)) return part;
      const upper = part.toLocaleUpperCase("pl");
      if (KEEP_UPPER.has(upper)) return upper;
      if (wordIndex > 0 && SMALL_WORDS.has(part)) {
        wordIndex += 1;
        return part;
      }
      wordIndex += 1;
      return part.charAt(0).toLocaleUpperCase("pl") + part.slice(1);
    })
    .join("");
}

export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return "";
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}
