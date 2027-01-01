// Urth Atlas coordinate helpers. Map pixels use x from the left and y measured
// UP from the bottom; image rows (GIMP/PNG) are measured DOWN from the top.
export const LAT_TOP = 75;
export const LAT_SPAN = 150;

/** @param {number} y @param {number} H @returns {number} */
export function latFromPixel(y, H) {
  return (y / H) * LAT_SPAN - LAT_TOP;
}

/** @param {number} lat @param {number} H @returns {number} */
export function pixelFromLat(lat, H) {
  return ((lat + LAT_TOP) / LAT_SPAN) * H;
}

/** @param {number} x @param {number} W @returns {number} */
export function lngFromX(x, W) {
  return (x / W - 0.5) * 360;
}

/** @param {number} x @param {number} W @returns {number} */
export function wrapX(x, W) {
  return ((x % W) + W) % W;
}

/** @param {number} x @param {number} W @returns {number} */
export function clampX(x, W) {
  return Math.max(0, Math.min(W, x));
}

/** @param {number} y @param {number} H @returns {number} */
export function clampY(y, H) {
  return Math.max(0, Math.min(H, y));
}
