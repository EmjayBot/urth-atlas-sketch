export function num(v, digits = 1) {
  return v.toLocaleString(void 0, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Sensible precision for an area in km² or mi². */
export function formatAreaValue(v) {
  const digits = v < 10 ? 2 : v < 100 ? 1 : v < 10000 ? 1 : 0;
  return num(v, digits);
}

export function formatLat(lat) {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}`;
}

export function formatLng(lng) {
  return `${Math.abs(lng).toFixed(2)}°${lng >= 0 ? "E" : "W"}`;
}

export function slugify(input) {
  const slug = String(input || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "urth-claim-sketch";
}
