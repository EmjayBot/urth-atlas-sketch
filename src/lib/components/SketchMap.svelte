<script>
  import { onMount } from "svelte";
  import L from "leaflet";
  import { asset } from "../paths.js";
  import { FULL_W, FULL_H, TILE_PX, TILES_V } from "../scale.js";
  import { clampX, clampY } from "../geo.js";
  import Icon from "./Icon.svelte";

  let {
    claim = null,
    draft = [],
    color = "#c026d3",
    loading = false,
    onMapClick = () => {},
    onDblClick = () => {},
    onCursor = () => {},
  } = $props();

  const WORLD_BOUNDS = L.latLngBounds([0, 0], [FULL_H, FULL_W]);
  const TRANSPARENT_PX =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

  let containerRef = $state();
  let mapRef = null;
  let overlayCanvas = $state();
  let hoverLatLng = null;

  function tileUrlFor(W, H) {
    return (coords) => {
      const S = TILE_PX / Math.pow(2, coords.z);
      const cols = Math.ceil(W / S);
      const rows = Math.ceil(H / S);
      const wx = ((coords.x % cols) + cols) % cols;
      const fy = -coords.y - 1;
      if (fy < 0 || fy >= rows) return TRANSPARENT_PX;
      return asset(`tiles/political/${coords.z}/${wx}/${fy}.jpg?v=${TILES_V}`);
    };
  }

  function hexToRgba(hex, alpha) {
    const v = parseInt(hex.slice(1), 16);
    const r = (v >> 16) & 255;
    const g = (v >> 8) & 255;
    const b = v & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function redraw() {
    const map = mapRef;
    const canvas = overlayCanvas;
    if (!map || !canvas || !containerRef) return;

    const w = containerRef.clientWidth;
    const h = containerRef.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const origin = map.latLngToContainerPoint([FULL_H, 0]);
    const scale = Math.pow(2, map.getZoom());

    // Claim fill: row runs are drawn in map-pixel coordinates with one path.
    if (claim?.runs?.length) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.translate(origin.x, origin.y);
      ctx.scale(scale, scale);
      ctx.fillStyle = hexToRgba(color, 0.52);
      ctx.beginPath();
      const runs = claim.runs;
      for (let i = 0; i < runs.length; i += 3) {
        ctx.rect(runs[i + 1], runs[i], runs[i + 2] - runs[i + 1], 1);
      }
      ctx.fill();
      ctx.restore();
    }

    // Draft polygon: vertices + dashed rubber band to the cursor.
    if (draft.length) {
      const pts = draft.map((p) => ({
        x: origin.x + p.x * scale,
        y: origin.y + (FULL_H - p.y) * scale,
      }));
      const hover = hoverLatLng ? map.latLngToContainerPoint(hoverLatLng) : null;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();

      if (pts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fillStyle = hexToRgba(color, 0.2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (hover) ctx.lineTo(hover.x, hover.y);
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 3.5;
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(hover ? [6, 5] : []);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  onMount(() => {
    if (!containerRef) return;
    const map = L.map(containerRef, {
      crs: L.CRS.Simple,
      minZoom: -3.5,
      maxZoom: 6,
      zoomSnap: 0,
      zoomDelta: 0.5,
      doubleClickZoom: false,
      attributionControl: false,
      zoomControl: false,
      inertia: false,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      trackResize: true,
      wheelPxPerZoomLevel: 90,
      maxBounds: L.latLngBounds(
        [-FULL_H * 0.06, -FULL_W * 0.06],
        [FULL_H * 1.06, FULL_W * 1.06]
      ),
      maxBoundsViscosity: 0.8,
    });
    mapRef = map;

    const tiles = L.tileLayer(asset("tiles/political/{z}/{x}/{y}.jpg"), {
      tileSize: TILE_PX,
      minZoom: -3.5,
      maxZoom: 6,
      minNativeZoom: -2,
      maxNativeZoom: 0,
      bounds: [
        [0, 0],
        [FULL_H, FULL_W],
      ],
      className: "sketch-base-tile",
    });
    tiles.getTileUrl = tileUrlFor(FULL_W, FULL_H);
    tiles.addTo(map);

    map.getContainer().classList.add("sketch-crosshair");
    map.fitBounds(WORLD_BOUNDS, { animate: false, padding: [10, 10] });

    const onMove = () => redraw();
    map.on("move zoom zoomend moveend resize viewreset", onMove);

    map.on("mousemove", (e) => {
      hoverLatLng = e.latlng;
      const xr = e.latlng.lng;
      const yr = e.latlng.lat;
      const inside = xr >= 0 && xr <= FULL_W && yr >= 0 && yr <= FULL_H;
      onCursor(
        inside
          ? {
              x: clampX(xr, FULL_W),
              y: clampY(yr, FULL_H),
            }
          : null
      );
      if (draft.length) redraw();
    });

    map.on("mouseout", () => {
      hoverLatLng = null;
      onCursor(null);
      if (draft.length) redraw();
    });

    map.on("click", (e) => {
      const xr = e.latlng.lng;
      const yr = e.latlng.lat;
      if (xr < 0 || xr > FULL_W || yr < 0 || yr > FULL_H) return;
      const x = clampX(xr, FULL_W);
      const y = clampY(yr, FULL_H);
      const col = Math.min(FULL_W - 1, Math.floor(x));
      const row = Math.min(FULL_H - 1, Math.floor(FULL_H - y));
      onMapClick({ x, y, col, row });
    });

    map.on("dblclick", () => {
      onDblClick();
    });

    redraw();

    return () => {
      map.off("move zoom zoomend moveend resize viewreset", onMove);
      map.remove();
      mapRef = null;
    };
  });

  $effect(() => {
    claim;
    draft;
    color;
    redraw();
  });

  export function zoomIn() {
    mapRef?.zoomIn();
  }
  export function zoomOut() {
    mapRef?.zoomOut();
  }
  export function resetView() {
    mapRef?.fitBounds(WORLD_BOUNDS, { animate: false, padding: [10, 10] });
  }
</script>

<div class="absolute inset-0">
  <div bind:this={containerRef} class="absolute inset-0"></div>
  <canvas
    bind:this={overlayCanvas}
    class="absolute inset-0 w-full h-full pointer-events-none z-[450]"
    aria-hidden="true"
  ></canvas>

  <div class="absolute bottom-3 right-3 z-[1000] flex flex-col items-center gap-1">
    <div
      class="bg-white rounded-md shadow-[0_1px_3px_rgba(0,0,0,0.1)] border border-[#d1d5db] overflow-hidden flex flex-col"
    >
      <button
        type="button"
        onclick={zoomIn}
        title="Zoom in"
        aria-label="Zoom in"
        class="w-9 h-9 flex items-center justify-center hover:bg-[#f3f4f6] text-zinc-700"
      >
        <Icon name="plus" width={16} height={16} />
      </button>
      <div class="h-px bg-[#e5e7eb] mx-1"></div>
      <button
        type="button"
        onclick={zoomOut}
        title="Zoom out"
        aria-label="Zoom out"
        class="w-9 h-9 flex items-center justify-center hover:bg-[#f3f4f6] text-zinc-700"
      >
        <Icon name="minus" width={16} height={16} />
      </button>
    </div>
    <button
      type="button"
      onclick={resetView}
      title="Show the whole world"
      aria-label="Show the whole world"
      class="w-9 h-9 bg-white rounded-md shadow-[0_1px_3px_rgba(0,0,0,0.1)] border border-[#d1d5db] flex items-center justify-center hover:bg-[#f3f4f6] text-zinc-600"
    >
      <Icon name="compass" width={16} height={16} />
    </button>
  </div>

  {#if loading}
    <div class="absolute inset-0 z-[900] flex items-center justify-center pointer-events-none">
      <div class="bg-white/95 rounded-lg shadow-xl border border-[#e5e7eb] px-5 py-3 text-center">
        <div
          class="w-6 h-6 border-[3px] border-[#1a6f34] border-t-transparent rounded-full animate-spin mx-auto mb-2"
        ></div>
        <div class="text-[12px] font-semibold tracking-wide text-zinc-600">
          Loading political map…
        </div>
      </div>
    </div>
  {/if}
</div>
