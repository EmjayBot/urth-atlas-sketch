// Builds static/claim-regions.json from the flat-colour political map.
//
// The political raster uses a small palette: ocean, black border lines, and
// flat land fills. A connected component of one fill colour (4-connectivity)
// is a selectable region. Each region is stored as row runs (RLE) so the
// browser can highlight it, test clicks, and compute exact pixel areas without
// decoding the full 84 MP image in the browser.
//
// Usage: npm run regions:build
import sharp from "sharp";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "static", "blank-political.png");
const OUT = join(root, "static", "claim-regions.json");
const MIN_AREA = 20;

// Keep in sync with the political map palette.
const COLORS = [
  { key: "blue", hex: "#425692", rgb: [66, 86, 146] },
  { key: "green", hex: "#298931", rgb: [41, 137, 49] },
  { key: "red", hex: "#b93f31", rgb: [185, 63, 49] },
  { key: "gold", hex: "#d9ab21", rgb: [217, 171, 33] },
  { key: "purple", hex: "#766185", rgb: [118, 97, 133] },
  { key: "gray", hex: "#7f7f7f", rgb: [127, 127, 127] },
  { key: "white", hex: "#ffffff", rgb: [255, 255, 255] },
];

const { data, info } = await sharp(SRC)
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const W = info.width;
const H = info.height;
if (W !== 11232 || H !== 7525) {
  throw new Error(`Unexpected political map size ${W}x${H}; expected 11232x7525`);
}

// Packed-RGB -> palette code (0 = not a land fill).
const lookup = new Uint8Array(0x1000000);
for (let i = 0; i < COLORS.length; i++) {
  const [r, g, b] = COLORS[i].rgb;
  lookup[(r << 16) | (g << 8) | b] = i + 1;
}

const codes = new Uint8Array(W * H);
for (let i = 0, p = 0; i < codes.length; i++, p += 3) {
  codes[i] = lookup[(data[p] << 16) | (data[p + 1] << 8) | data[p + 2]];
}

const regions = [];
let nextId = 0;

for (let ci = 1; ci <= COLORS.length; ci++) {
  const parent = [];
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const allRuns = [];
  let prev = [];

  for (let y = 0; y < H; y++) {
    const rowStart = y * W;
    const cur = [];
    let x = 0;
    while (x < W) {
      while (x < W && codes[rowStart + x] !== ci) x++;
      if (x >= W) break;
      const x0 = x;
      while (x < W && codes[rowStart + x] === ci) x++;
      const x1 = x;

      const label = parent.length;
      parent.push(label);
      allRuns.push({ y, x0, x1, label });

      let k = 0;
      while (k < prev.length && prev[k].x1 <= x0) k++;
      while (k < prev.length && prev[k].x0 < x1) {
        union(label, prev[k].label);
        k++;
      }
      cur.push({ x0, x1, label });
    }
    prev = cur;
  }

  const comps = new Map();
  for (const run of allRuns) {
    const rootLabel = find(run.label);
    let comp = comps.get(rootLabel);
    if (!comp) {
      comp = {
        areaPx: 0,
        x0: run.x0,
        x1: run.x1,
        y0: run.y,
        y1: run.y + 1,
        runs: [],
      };
      comps.set(rootLabel, comp);
    }
    const len = run.x1 - run.x0;
    comp.areaPx += len;
    if (run.x0 < comp.x0) comp.x0 = run.x0;
    if (run.x1 > comp.x1) comp.x1 = run.x1;
    if (run.y < comp.y0) comp.y0 = run.y;
    if (run.y + 1 > comp.y1) comp.y1 = run.y + 1;
    comp.runs.push(run);
  }

  const kept = [...comps.values()].filter((c) => c.areaPx >= MIN_AREA);
  kept.sort((a, b) => b.areaPx - a.areaPx);

  for (const comp of kept) {
    comp.runs.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    const flat = [];
    for (const r of comp.runs) {
      flat.push(r.y - comp.y0, r.x0 - comp.x0, r.x1 - comp.x0);
    }
    regions.push({
      id: nextId++,
      color: COLORS[ci - 1].key,
      areaPx: comp.areaPx,
      bbox: [comp.x0, comp.y0, comp.x1, comp.y1],
      runs: flat,
    });
  }
}

const sourceSha256 = createHash("sha256").update(readFileSync(SRC)).digest("hex");
const payload = {
  version: 1,
  source: "blank-political.png",
  sourceSha256,
  width: W,
  height: H,
  minAreaPx: MIN_AREA,
  colors: Object.fromEntries(COLORS.map((c) => [c.key, c.hex])),
  regions,
};

writeFileSync(OUT, JSON.stringify(payload));

const runCount = regions.reduce((sum, r) => sum + r.runs.length / 3, 0);
console.log(
  `wrote ${OUT}: ${regions.length} regions, ${runCount.toLocaleString()} row runs, ${(
    Buffer.byteLength(JSON.stringify(payload)) / 1024
  ).toFixed(0)} KB, sha256 ${sourceSha256.slice(0, 12)}`
);
