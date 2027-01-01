# Urth Atlas Sketch

A small, standalone browser tool for sketching a map claim on the Urth political map and exporting a forum-ready image plus cartographer-friendly files.

**Unofficial test prototype.** Claims are not submitted, approved, or stored here. Claims are handled through the TEP forum process; this tool only removes the image-editing barrier for people who do not have GIMP or similar software.

- Live test instance: [emjaybot.github.io/urth-atlas-sketch](https://emjaybot.github.io/urth-atlas-sketch/)
- Main map: [atlas.urthmaps.com](https://atlas.urthmaps.com)
- TEP forum: [forum.theeastpacific.com](https://forum.theeastpacific.com/)

## What it does

- **Fill region** — click a coloured political region to add it; click again to remove it. Add islands or detached parts with more clicks.
- **Draw freehand** — drag on the map to sketch a shape; releasing closes and adds it. Hold Space and drag to pan the map while this tool is active. Ctrl/Cmd+Z or Undo removes the last part.
- Live flat-map area in km², mi², and px².
- Bounds, centroid, latitude/longitude, and the political map revision.
- Choose an image label and a highlight colour (magenta, cyan, orange, charcoal).
- Export a **claim image (PNG)** or a **cartographer pack (ZIP)**.
- Everything happens in the browser. No upload, account, or backend.

## Claim pack contents

`Download cartographer pack (.zip)` produces:

| File | Contents |
|---|---|
| `claim-preview.png` | 1600×1000 image with the highlighted claim, label, area, bounds, centroid, scale bar, and map revision |
| `claim-mask.png` | White opaque claim on transparent background, aligned to the full `11232 × 7525` map canvas (or cropped with an origin offset on low-memory devices) |
| `claim.json` | Area, bounds, centroid, parts, map hash, mask placement, coordinate conventions |
| `README.txt` | Import notes and coordinate conversion |

### Coordinates

- Atlas coordinates: X from the left, **Y up from the bottom**.
- GIMP/PNG image row: `row = 7525 − Y`.
- Scale canon: `1 px = 2.518 km`, `1 px² = 6.34126 km²`.
- Region fills use exact pixel counts from the political raster; polygon areas come from the unioned pixel mask (pixel-centre sampling), so the number matches `claim-mask.png`.

## Development

Requires Node.js **22.17 or newer**.

```sh
npm install
npm run setup   # builds static/claim-regions.json and static/tiles/political
npm run dev
```

`npm run setup` regenerates the two generated map inputs from `static/blank-political.png`. `static/tiles/` is gitignored; `static/claim-regions.json` is committed for convenience and rebuilt in the deploy workflow.

| Command | Purpose |
|---|---|
| `npm run dev` | Start the Vite/SvelteKit dev server |
| `npm run build` | Build the static site into `build/` |
| `npm run preview` | Preview the production build |
| `npm run lint` | ESLint over JS and Svelte |
| `npm run check` | `svelte-kit sync` + `svelte-check` (`checkJs`) |
| `npm run test` | Vitest unit tests for claim geometry |
| `npm run regions:build` | Re-derive `static/claim-regions.json` from `blank-political.png` |
| `npm run tiles:political` | Re-cut the political tile pyramid |

## Deploy

`.github/workflows/deploy.yml` runs checks, rebuilds regions and tiles, builds with `BASE_PATH=/<repo-name>`, and deploys `build/` to GitHub Pages.

## How region fill works

The political map (`static/blank-political.png`) is a flat-colour raster: ocean, black border lines, and six land-fill colours plus white/unclaimed land. `scripts/build-regions.mjs` finds connected components of each fill colour (4-connectivity) and stores each component as row runs in `static/claim-regions.json` alongside its exact pixel area and bounding box.

- Selected regions and freehand shapes are unioned row-by-row into one run mask for display, area, preview, and export.
- Freehand strokes are collected at screen resolution and simplified with a ~1.25 screen-pixel tolerance before rasterization; the exported mask and area always come from the same rasterized union.

### Limitations

- A click selects one connected land component. Islands, exclaves, and detached pieces must be added with additional clicks.
- White land (unclaimed) can form very large connected regions; use Draw freehand for a partial parcel.
- Fill stops at black border pixels. A gap in a border line would merge same-colour neighbours.
- No drafts are saved between page reloads.
- On phones/low-memory devices the mask export falls back to a cropped mask with an origin offset instead of the full 11232×7525 canvas.

## Credits

Map imagery and political map source: [Urth Cartography Department](https://urthmaps.com), CC BY-NC-SA 4.0. This is an unofficial companion tool.
