import { FULL_H, FULL_W } from "./scale.js";

/**
 * @typedef {{ x: number, y: number }} AtlasPoint x from left, y UP from bottom
 */

/**
 * Find the land region at an image pixel (col, row-from-top).
 * @param {Array<{id:number, areaPx:number, bbox:number[], runs:number[]}>} regions
 * @param {number} x
 * @param {number} y row from top
 */
export function findRegionAt(regions, x, y) {
  for (const region of regions) {
    const [bx, by, bx1, by1] = region.bbox;
    if (x < bx || x >= bx1 || y < by || y >= by1) continue;
    const runs = region.runs;
    for (let i = 0; i < runs.length; i += 3) {
      const row = by + runs[i];
      if (row < y) continue;
      if (row > y) break;
      if (x >= bx + runs[i + 1] && x < bx + runs[i + 2]) return region;
    }
  }
  return null;
}

/**
 * Rasterize an Atlas-pixel polygon (y-up) into row runs (row-from-top).
 * Pixel centres are sampled at (x + 0.5, row + 0.5); boundaries are clamped to
 * the world. Returns a flat [row, x0, x1, ...] array.
 * @param {AtlasPoint[]} points
 * @param {number} [H]
 * @param {number} [W]
 */
export function polygonToRuns(points, H = FULL_H, W = FULL_W) {
  if (!points || points.length < 3) return [];
  const n = points.length;
  const pts = points.map((p) => ({ x: p.x, y: H - p.y }));
  let minRow = Infinity;
  let maxRow = -Infinity;
  for (const p of pts) {
    if (p.y < minRow) minRow = p.y;
    if (p.y > maxRow) maxRow = p.y;
  }
  const rStart = Math.max(0, Math.floor(minRow));
  const rEnd = Math.min(H - 1, Math.ceil(maxRow) - 1);
  const out = [];

  for (let r = rStart; r <= rEnd; r++) {
    const yc = r + 0.5;
    const xs = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      if (a.y === b.y) continue;
      if (a.y > yc !== b.y > yc) {
        xs.push(a.x + ((yc - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, xs[k]);
      const xb = Math.min(W, xs[k + 1]);
      const c0 = Math.ceil(xa - 0.5);
      const c1 = Math.ceil(xb - 0.5);
      if (c1 > c0) out.push(r, c0, c1);
    }
  }
  return out;
}

/**
 * @param {Map<number, any>} regionById
 * @param {Array<{type:"region", id:number} | {type:"polygon", points:AtlasPoint[]}>} parts
 * @param {number} [H]
 */
function collectIntervals(parts, regionById, H) {
  /** @type {Map<number, Array<[number, number]>>} */
  const rows = new Map();
  const add = (row, x0, x1) => {
    let arr = rows.get(row);
    if (!arr) {
      arr = [];
      rows.set(row, arr);
    }
    arr.push([x0, x1]);
  };

  for (const part of parts) {
    if (part.type === "region") {
      const region = regionById.get(part.id);
      if (!region) continue;
      const [bx, by] = region.bbox;
      const runs = region.runs;
      for (let i = 0; i < runs.length; i += 3) {
        add(by + runs[i], bx + runs[i + 1], bx + runs[i + 2]);
      }
    } else if (part.type === "polygon") {
      const flat = polygonToRuns(part.points, H, FULL_W);
      for (let i = 0; i < flat.length; i += 3) {
        add(flat[i], flat[i + 1], flat[i + 2]);
      }
    }
  }
  return rows;
}

/**
 * Union selected regions + polygons into a single row-run mask and compute
 * exact flat-map area, bounds, and centroid.
 * @param {Array<{type:"region", id:number} | {type:"polygon", points:AtlasPoint[]}>} parts
 * @param {Map<number, any>} regionById
 * @param {number} [H]
 */
export function computeClaim(parts, regionById, H = FULL_H) {
  const rows = collectIntervals(parts, regionById, H);
  const sortedRows = [...rows.keys()].sort((a, b) => a - b);
  const runs = [];
  let areaPx = 0;
  let xMin = Infinity;
  let xMax = -Infinity;
  let rMin = Infinity;
  let rMax = -Infinity;
  let sumX = 0;
  let sumRow = 0;

  for (const row of sortedRows) {
    const intervals = rows.get(row);
    intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cur0 = intervals[0][0];
    let cur1 = intervals[0][1];
    const flush = () => {
      if (cur1 <= cur0) return;
      runs.push(row, cur0, cur1);
      const len = cur1 - cur0;
      areaPx += len;
      sumX += ((cur0 + cur1) / 2) * len;
      sumRow += (row + 0.5) * len;
      if (cur0 < xMin) xMin = cur0;
      if (cur1 > xMax) xMax = cur1;
      if (row < rMin) rMin = row;
      if (row + 1 > rMax) rMax = row + 1;
    };
    for (let i = 1; i < intervals.length; i++) {
      const [a, b] = intervals[i];
      if (a <= cur1) {
        if (b > cur1) cur1 = b;
      } else {
        flush();
        cur0 = a;
        cur1 = b;
      }
    }
    flush();
  }

  if (!areaPx) {
    return {
      runs: [],
      areaPx: 0,
      bbox: null,
      centroid: null,
      atlasBounds: null,
    };
  }

  const bbox = [xMin, rMin, xMax, rMax];
  const cx = sumX / areaPx;
  const cRow = sumRow / areaPx;
  return {
    runs,
    areaPx,
    bbox,
    centroid: { x: cx, y: H - cRow, row: cRow },
    atlasBounds: {
      xMin: bbox[0],
      xMax: bbox[2],
      yMin: H - bbox[3],
      yMax: H - bbox[1],
    },
  };
}

/** @param {Array<{id:number}>} regions */
export function indexRegions(regions) {
  return new Map(regions.map((r) => [r.id, r]));
}

function sqSegDist(p, a, b) {
  let x = a.x;
  let y = a.y;
  let dx = b.x - x;
  let dy = b.y - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b.x;
      y = b.y;
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p.x - x;
  dy = p.y - y;
  return dx * dx + dy * dy;
}

/**
 * Ramer-Douglas-Peucker simplification for a freehand stroke. The tolerance is
 * in Atlas map pixels, so callers scale it by viewport zoom.
 * @param {AtlasPoint[]} points
 * @param {number} epsilon
 * @returns {AtlasPoint[]}
 */
export function simplifyPath(points, epsilon) {
  if (!points || points.length <= 2) return points ? points.slice() : [];
  const sq = epsilon * epsilon;
  const step = (pts) => {
    if (pts.length <= 2) return pts;
    const a = pts[0];
    const b = pts[pts.length - 1];
    let maxDist = -1;
    let index = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = sqSegDist(pts[i], a, b);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > sq) {
      const left = step(pts.slice(0, index + 1));
      const right = step(pts.slice(index));
      return [...left.slice(0, -1), ...right];
    }
    return [a, b];
  };
  return step(points);
}
