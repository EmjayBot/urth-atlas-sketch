import { zipSync } from "fflate";
import { asset } from "./paths.js";
import { FULL_W, FULL_H, KM2_PER_PX2, KM_PER_PX, MI2_PER_KM2, MI_PER_KM, TILE_PX, TILES_V } from "./scale.js";
import { latFromPixel, lngFromX } from "./geo.js";
import { num, formatAreaValue, formatLat, formatLng, slugify } from "./format.js";

const PREVIEW_W = 1600;
const PREVIEW_H = 1000;
const FONT_SANS = "Inter, system-ui, 'Segoe UI', Arial, sans-serif";
const FONT_SERIF = "'Bell MT', Georgia, 'Times New Roman', serif";
const FONT_MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";

function makeCanvas(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, Math.max(0, lo)).trimEnd()}…`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image failed: ${url}`));
    img.src = url;
  });
}

export function areaNumbers(areaPx) {
  const km2 = areaPx * KM2_PER_PX2;
  return {
    px: areaPx,
    km2,
    mi2: km2 * MI2_PER_KM2,
    acres: km2 * 247.105,
  };
}

export function claimSummaryText({ label, claim, area }) {
  const lat = latFromPixel(claim.centroid.y, FULL_H);
  const lng = lngFromX(claim.centroid.x, FULL_W);
  const b = claim.atlasBounds;
  return [
    `${label}`,
    `Area: ${formatAreaValue(area.km2)} km² (${formatAreaValue(area.mi2)} mi²)`,
    `Bounds: X ${Math.floor(b.xMin)}–${Math.ceil(b.xMax)}, Y ${Math.floor(b.yMin)}–${Math.ceil(b.yMax)}`,
    `Centroid: X ${claim.centroid.x.toFixed(1)}, Y ${claim.centroid.y.toFixed(1)} (${formatLat(lat)}, ${formatLng(lng)})`,
    `Map: ${FULL_W}×${FULL_H} px at 1 px = ${KM_PER_PX.toFixed(3)} km`,
  ].join("\n");
}

function computePreviewView(bbox) {
  const [x0, y0, x1, y1] = bbox ?? [0, 0, FULL_W, FULL_H];
  let cw = x1 - x0;
  let ch = y1 - y0;
  const pad = Math.min(700, Math.max(42, Math.max(cw, ch) * 0.18));
  let vx0 = x0 - pad;
  let vy0 = y0 - pad;
  cw += pad * 2;
  ch += pad * 2;

  const minW = 420;
  const minH = 260;
  if (cw < minW) {
    vx0 -= (minW - cw) / 2;
    cw = minW;
  }
  if (ch < minH) {
    vy0 -= (minH - ch) / 2;
    ch = minH;
  }

  const ratio = PREVIEW_W / PREVIEW_H;
  if (cw / ch < ratio) {
    const nw = ch * ratio;
    vx0 -= (nw - cw) / 2;
    cw = nw;
  } else {
    const nh = cw / ratio;
    vy0 -= (nh - ch) / 2;
    ch = nh;
  }

  if (cw > FULL_W || ch > FULL_H) {
    const factor = Math.max(cw / FULL_W, ch / FULL_H);
    cw /= factor;
    ch /= factor;
  }
  vx0 = Math.max(0, Math.min(FULL_W - cw, vx0));
  vy0 = Math.max(0, Math.min(FULL_H - ch, vy0));

  return { x: vx0, y: vy0, w: cw, h: ch, scale: PREVIEW_W / cw };
}

async function drawPreviewBasemap(ctx, view) {
  ctx.fillStyle = "#7399b5";
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);

  const needed = PREVIEW_W / view.w; // image px per map px needed
  let z = -2;
  while (z < 0 && Math.pow(2, z) < needed) z++;
  const S = TILE_PX / Math.pow(2, z);
  const cols = Math.ceil(FULL_W / S);
  const rows = Math.ceil(FULL_H / S);
  const tx0 = Math.max(0, Math.floor(view.x / S));
  const ty0 = Math.max(0, Math.floor(view.y / S));
  const tx1 = Math.min(cols - 1, Math.floor((view.x + view.w - 0.0001) / S));
  const ty1 = Math.min(rows - 1, Math.floor((view.y + view.h - 0.0001) / S));

  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const fy = rows - 1 - ty;
      const url = asset(`tiles/political/${z}/${tx}/${fy}.jpg?v=${TILES_V}`);
      jobs.push(
        loadImage(url).then((img) => ({
          img,
          dx: (tx * S - view.x) * view.scale,
          dy: (ty * S - view.y) * view.scale,
          dw: S * view.scale,
          dh: S * view.scale,
        }))
      );
    }
  }
  const results = await Promise.allSettled(jobs);
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const { img, dx, dy, dw, dh } = r.value;
    ctx.drawImage(img, dx, dy, dw, dh);
  }
}

function drawClaimOverlay(ctx, claim, view, color) {
  if (!claim?.runs?.length) return;
  const mask = makeCanvas(PREVIEW_W, PREVIEW_H);
  const mctx = mask.getContext("2d");
  mctx.fillStyle = "#ffffff";
  const s = view.scale;
  const runs = claim.runs;
  for (let i = 0; i < runs.length; i += 3) {
    const row = runs[i];
    const x0 = runs[i + 1];
    const x1 = runs[i + 2];
    const rx0 = Math.max(0, Math.floor((x0 - view.x) * s));
    const rx1 = Math.min(PREVIEW_W, Math.ceil((x1 - view.x) * s));
    const ry0 = Math.max(0, Math.floor((row - view.y) * s));
    const ry1 = Math.min(PREVIEW_H, Math.ceil((row + 1 - view.y) * s));
    if (rx1 > rx0 && ry1 > ry0) mctx.fillRect(rx0, ry0, rx1 - rx0, ry1 - ry0);
  }

  // Dark outline made from offset copies of the mask.
  const outline = makeCanvas(PREVIEW_W, PREVIEW_H);
  const octx = outline.getContext("2d");
  const r = 2;
  for (const [dx, dy] of [
    [-r, -r], [0, -r], [r, -r],
    [-r, 0], [r, 0],
    [-r, r], [0, r], [r, r],
  ]) {
    octx.drawImage(mask, dx, dy);
  }
  octx.globalCompositeOperation = "source-in";
  octx.fillStyle = "#111827";
  octx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);

  const tint = makeCanvas(PREVIEW_W, PREVIEW_H);
  const tctx = tint.getContext("2d");
  tctx.drawImage(mask, 0, 0);
  tctx.globalCompositeOperation = "source-in";
  tctx.fillStyle = color;
  tctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);

  ctx.drawImage(outline, 0, 0);
  ctx.globalAlpha = 0.58;
  ctx.drawImage(tint, 0, 0);
  ctx.globalAlpha = 1;
}

function drawScaleBar(ctx, view) {
  const x = PREVIEW_W - 228;
  const y = PREVIEW_H - 92;
  const w = 200;
  const h = 64;
  ctx.save();
  roundedRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = "rgba(255,255,255,0.94)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#d1d5db";
  ctx.stroke();

  const kmPerOutPx = (view.w / PREVIEW_W) * KM_PER_PX;
  const nice = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
  let km = nice[0];
  for (let i = nice.length - 1; i >= 0; i--) {
    if (nice[i] / kmPerOutPx <= 140) {
      km = nice[i];
      break;
    }
  }
  const barW = Math.max(10, Math.min(150, km / kmPerOutPx));
  const bx = x + 16;
  const by = y + 32;
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bx, by - 6);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + barW, by);
  ctx.lineTo(bx + barW, by - 6);
  ctx.stroke();

  ctx.fillStyle = "#111827";
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`${km.toLocaleString()} km`, bx, y + 20);
  ctx.fillStyle = "#6b7280";
  ctx.font = `11px ${FONT_SANS}`;
  ctx.fillText(`${(km * MI_PER_KM).toFixed(km < 10 ? 1 : 0)} mi`, bx + barW, y + 20);
  ctx.restore();
}

/**
 * Render the forum-ready PNG preview.
 */
export async function renderPreview({ label, claim, color, mapRevision, createdAt }) {
  const area = areaNumbers(claim.areaPx);
  const bbox = claim.bbox;
  const view = computePreviewView(bbox);
  const canvas = makeCanvas(PREVIEW_W, PREVIEW_H);
  const ctx = canvas.getContext("2d");
  await drawPreviewBasemap(ctx, view);
  drawClaimOverlay(ctx, claim, view, color);

  const b = claim.atlasBounds;
  const lat = latFromPixel(claim.centroid.y, FULL_H);
  const lng = lngFromX(claim.centroid.x, FULL_W);
  const title = (label || "Urth map claim sketch").trim() || "Urth map claim sketch";

  // Top-left title card.
  ctx.save();
  roundedRect(ctx, 26, 26, 560, 86, 9);
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.fill();
  ctx.strokeStyle = "#d1d5db";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#111827";
  ctx.font = `700 27px ${FONT_SERIF}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(fitText(ctx, title, 520), 44, 64);
  ctx.fillStyle = "#4b5563";
  ctx.font = `13px ${FONT_SANS}`;
  ctx.fillText("Unofficial claim sketch · Urth Atlas Sketch", 44, 89);
  ctx.restore();

  // Bottom-left statistics card.
  const cardX = 26;
  const cardY = PREVIEW_H - 190;
  const cardW = 540;
  const cardH = 164;
  ctx.save();
  roundedRect(ctx, cardX, cardY, cardW, cardH, 9);
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.fill();
  ctx.strokeStyle = "#d1d5db";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#6b7280";
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.fillText("CLAIM AREA", cardX + 18, cardY + 24);
  ctx.fillStyle = "#111827";
  ctx.font = `700 30px ${FONT_SANS}`;
  ctx.fillText(`${formatAreaValue(area.km2)} km²`, cardX + 18, cardY + 60);
  ctx.fillStyle = "#4b5563";
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.fillText(`${formatAreaValue(area.mi2)} mi²  ·  ${num(area.px, 0)} px²`, cardX + 18, cardY + 84);

  ctx.fillStyle = "#374151";
  ctx.font = `12px ${FONT_MONO}`;
  ctx.fillText(
    fitText(ctx, `Bounds   X ${Math.floor(b.xMin)}–${Math.ceil(b.xMax)}   Y ${Math.floor(b.yMin)}–${Math.ceil(b.yMax)}`, 500),
    cardX + 18,
    cardY + 112
  );
  ctx.fillText(
    fitText(
      ctx,
      `Centroid X ${claim.centroid.x.toFixed(1)}  Y ${claim.centroid.y.toFixed(1)}  (${formatLat(lat)}, ${formatLng(lng)})`,
      500
    ),
    cardX + 18,
    cardY + 132
  );
  ctx.fillStyle = "#6b7280";
  ctx.font = `11px ${FONT_MONO}`;
  ctx.fillText(
    `Map ${FULL_W}×${FULL_H} px · ${createdAt} · rev ${mapRevision || "unknown"}`,
    cardX + 18,
    cardY + 151
  );
  ctx.restore();

  drawScaleBar(ctx, view);

  return await new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG encode failed"))),
      "image/png"
    );
  });
}

async function renderMaskCanvas(claim, full) {
  const [bx0, by0, bx1, by1] = claim.bbox;
  const ox = full ? 0 : bx0;
  const oy = full ? 0 : by0;
  const w = full ? FULL_W : bx1 - bx0;
  const h = full ? FULL_H : by1 - by0;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  const runs = claim.runs;
  for (let i = 0; i < runs.length; i += 3) {
    ctx.fillRect(runs[i + 1] - ox, runs[i] - oy, runs[i + 2] - runs[i + 1], 1);
  }
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))),
      "image/png"
    );
  });
  return { blob, width: w, height: h, originX: ox, originY: oy, fullSize: full };
}

export async function renderMask(claim) {
  // A full 11232x7525 canvas is ~338 MB decoded; low-memory devices get the
  // cropped mask plus placement offset instead.
  const lowMem =
    typeof navigator !== "undefined" &&
    ((typeof (/** @type {any} */ (navigator).deviceMemory) === "number" &&
      /** @type {any} */ (navigator).deviceMemory <= 4) ||
      /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || ""));
  if (lowMem) return await renderMaskCanvas(claim, false);
  try {
    return await renderMaskCanvas(claim, true);
  } catch {
    return await renderMaskCanvas(claim, false);
  }
}

export function buildClaimJson({ label, color, parts, claim, regionsInfo, maskInfo, createdAt }) {
  const area = areaNumbers(claim.areaPx);
  const c = claim.centroid;
  const b = claim.atlasBounds;
  const lat = latFromPixel(c.y, FULL_H);
  const lng = lngFromX(c.x, FULL_W);
  return {
    tool: "Urth Atlas Sketch",
    unofficial: true,
    version: 1,
    label,
    createdAt,
    map: {
      source: regionsInfo.source,
      sha256: regionsInfo.sourceSha256,
      revision: (regionsInfo.sourceSha256 || "").slice(0, 12),
      width: FULL_W,
      height: FULL_H,
      kmPerPx: KM_PER_PX,
      km2PerPx2: KM2_PER_PX2,
      pixelConvention: "x left→right; y bottom→top; image/GIMP row = 7525 - y",
    },
    area: {
      px2: area.px,
      km2: area.km2,
      mi2: area.mi2,
      acres: area.acres,
    },
    bounds: {
      atlas: {
        xMin: b.xMin,
        xMax: b.xMax,
        yMin: b.yMin,
        yMax: b.yMax,
      },
      imageRows: {
        rowMin: claim.bbox[1],
        rowMax: claim.bbox[3],
      },
    },
    centroid: {
      x: c.x,
      y: c.y,
      row: c.row,
      lat,
      lng,
    },
    parts: parts.map((part) => {
      if (part.type === "region") {
        const region = regionsInfo.regions.find((r) => r.id === part.id);
        return {
          type: "region",
          regionId: part.id,
          color: region?.color ?? null,
          areaPx: region?.areaPx ?? null,
        };
      }
      return {
        type: "polygon",
        points: part.points.map((p) => [
          Number(p.x.toFixed(2)),
          Number(p.y.toFixed(2)),
        ]),
      };
    }),
    mask: {
      file: "claim-mask.png",
      width: maskInfo.width,
      height: maskInfo.height,
      originX: maskInfo.originX,
      originY: maskInfo.originY,
      fullCanvas: maskInfo.fullSize,
      style: "white opaque claim on transparent background",
    },
    preview: {
      file: "claim-preview.png",
      width: PREVIEW_W,
      height: PREVIEW_H,
      color,
    },
  };
}

export function buildPackReadme({ label, claim, maskInfo, mapRevision, createdAt }) {
  const b = claim.atlasBounds;
  const maskLine = maskInfo.fullSize
    ? `Mask: claim-mask.png — full map canvas ${FULL_W} x ${FULL_H}, aligned at (0, 0). Import as a layer onto the map.`
    : `Mask: claim-mask.png — cropped ${maskInfo.width} x ${maskInfo.height}. Place its top-left corner at map pixel X ${maskInfo.originX}, row ${maskInfo.originY} (from the top).`;
  return `URTH ATLAS SKETCH — cartographer pack
====================================

Label: ${label}
Generated: ${createdAt}
Map: ${FULL_W} x ${FULL_H} px, ${KM_PER_PX.toFixed(3)} km per pixel, revision ${mapRevision || "unknown"}

Files
-----
- claim-preview.png : forum-ready image of the sketch
- claim-mask.png    : white opaque claim on transparent background
- claim.json        : area, bounds, centroid, parts, coordinate conventions

${maskLine}

Coordinate convention
---------------------
- Atlas coordinates: X from the left, Y UP from the bottom.
- Image / GIMP row: row = ${FULL_H} - Y.
- Claim bounds (Atlas): X ${Math.floor(b.xMin)}–${Math.ceil(b.xMax)}, Y ${Math.floor(b.yMin)}–${Math.ceil(b.yMax)}.
- Claim area: ${formatAreaValue(areaNumbers(claim.areaPx).km2)} km² (${formatAreaValue(areaNumbers(claim.areaPx).mi2)} mi²).

This is an unofficial sketch generated in a browser. Claims are submitted and
approved through the TEP forum process; this pack does not change the official
map by itself.
`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadPreviewPng(blob, label) {
  downloadBlob(blob, `${slugify(label)}-claim.png`);
}

export async function downloadPack({
  label,
  color,
  parts,
  claim,
  regionsInfo,
  previewBlob,
  createdAt,
}) {
  const maskInfo = await renderMask(claim);
  const json = buildClaimJson({
    label,
    color,
    parts,
    claim,
    regionsInfo,
    maskInfo,
    createdAt,
  });
  const readme = buildPackReadme({
    label,
    claim,
    maskInfo,
    mapRevision: (regionsInfo.sourceSha256 || "").slice(0, 12),
    createdAt,
  });
  const files = {
    "claim-preview.png": new Uint8Array(await previewBlob.arrayBuffer()),
    "claim-mask.png": new Uint8Array(await maskInfo.blob.arrayBuffer()),
    "claim.json": new TextEncoder().encode(JSON.stringify(json, null, 2)),
    "README.txt": new TextEncoder().encode(readme),
  };
  const zipped = zipSync(files, { level: 6 });
  downloadBlob(new Blob([zipped], { type: "application/zip" }), `${slugify(label)}-claim-pack.zip`);
  return maskInfo;
}
