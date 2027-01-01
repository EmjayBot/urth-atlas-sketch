<script>
  import { onMount } from "svelte";
  import L from "leaflet";
  import { asset } from "../paths.js";
  import { FULL_W, FULL_H, TILE_PX, TILES_V } from "../scale.js";
  import { clampX, clampY } from "../geo.js";
  import { simplifyPath } from "../claim.js";
  import Icon from "./Icon.svelte";

  let {
    claim = null,
    color = "#c026d3",
    mode = "fill",
    loading = false,
    onMapClick = () => {},
    onShape = () => {},
    onCursor = () => {},
  } = $props();

  const WORLD_BOUNDS = L.latLngBounds([0, 0], [FULL_H, FULL_W]);
  const TRANSPARENT_PX =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

  let containerRef = $state();
  let overlayCanvas = $state();
  let mapRef = $state.raw(null);
  let spaceHeld = $state(false);

  // Freehand stroke state is local and intentionally non-reactive: it updates
  // on every pointermove and redraws the canvas directly.
  let stroke = [];
  let activePointerId = null;
  let lastScreen = null;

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

    // In-progress freehand stroke.
    if (stroke.length) {
      let pts = stroke.map((p) => ({
        x: origin.x + p.x * scale,
        y: origin.y + (FULL_H - p.y) * scale,
      }));
      if (pts.length === 1) {
        pts = [pts[0], { x: pts[0].x + 0.01, y: pts[0].y + 0.01 }];
      }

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
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (pts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.lineTo(pts[0].x, pts[0].y);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.restore();
    }
  }

  function eventLatLng(e) {
    const map = mapRef;
    if (!map) return null;
    const latlng = map.mouseEventToLatLng(e);
    return {
      x: clampX(latlng.lng, FULL_W),
      y: clampY(latlng.lat, FULL_H),
      insideX: latlng.lng >= 0 && latlng.lng <= FULL_W,
      insideY: latlng.lat >= 0 && latlng.lat <= FULL_H,
    };
  }

  function removeStrokeListeners() {
    window.removeEventListener("pointermove", onStrokeMove);
    window.removeEventListener("pointerup", onStrokeEnd);
    window.removeEventListener("pointercancel", onStrokeCancel);
  }

  function cancelStroke() {
    removeStrokeListeners();
    activePointerId = null;
    lastScreen = null;
    stroke = [];
    redraw();
  }

  function onStrokeMove(e) {
    if (e.pointerId !== activePointerId || !lastScreen) return;
    const dx = e.clientX - lastScreen.x;
    const dy = e.clientY - lastScreen.y;
    if (dx * dx + dy * dy < 6.25) return; // 2.5 screen pixels
    const pt = eventLatLng(e);
    if (!pt) return;
    stroke.push({ x: pt.x, y: pt.y });
    lastScreen = { x: e.clientX, y: e.clientY };
    redraw();
  }

  function onStrokeEnd(e) {
    if (e.pointerId !== activePointerId) return;
    removeStrokeListeners();
    const pt = eventLatLng(e);
    if (pt) {
      const last = stroke[stroke.length - 1];
      if (!last || last.x !== pt.x || last.y !== pt.y) {
        stroke.push({ x: pt.x, y: pt.y });
      }
    }
    const finished = stroke;
    stroke = [];
    activePointerId = null;
    lastScreen = null;
    redraw();

    if (finished.length >= 3 && mapRef) {
      const epsilon = Math.max(0.35, 1.25 / Math.pow(2, mapRef.getZoom()));
      const simplified = simplifyPath(finished, epsilon);
      if (simplified.length >= 3) onShape(simplified);
    }
  }

  function onStrokeCancel(e) {
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    cancelStroke();
  }

  function onPointerDown(e) {
    if (mode !== "draw" || spaceHeld || e.button !== 0) return;
    if (activePointerId !== null) {
      cancelStroke();
      return;
    }
    const pt = eventLatLng(e);
    if (!pt || !pt.insideX || !pt.insideY) return;
    e.preventDefault();
    try {
      containerRef.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    activePointerId = e.pointerId;
    lastScreen = { x: e.clientX, y: e.clientY };
    stroke = [{ x: pt.x, y: pt.y }];
    window.addEventListener("pointermove", onStrokeMove);
    window.addEventListener("pointerup", onStrokeEnd);
    window.addEventListener("pointercancel", onStrokeCancel);
    redraw();
  }

  function isTypingTarget(t) {
    return (
      t &&
      (t.tagName === "INPUT" ||
        t.tagName === "TEXTAREA" ||
        t.tagName === "SELECT" ||
        t.isContentEditable)
    );
  }

  function onKeyDown(e) {
    if (e.code !== "Space" || e.repeat || isTypingTarget(e.target)) return;
    e.preventDefault();
    spaceHeld = true;
  }

  function onKeyUp(e) {
    if (e.code === "Space") spaceHeld = false;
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
      boxZoom: false,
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

    map.fitBounds(WORLD_BOUNDS, { animate: false, padding: [10, 10] });

    const onMove = () => redraw();
    map.on("move zoom zoomend moveend resize viewreset", onMove);

    map.on("mousemove", (e) => {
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
    });

    map.on("mouseout", () => {
      onCursor(null);
    });

    map.on("click", (e) => {
      if (mode !== "fill") return;
      const xr = e.latlng.lng;
      const yr = e.latlng.lat;
      if (xr < 0 || xr > FULL_W || yr < 0 || yr > FULL_H) return;
      const x = clampX(xr, FULL_W);
      const y = clampY(yr, FULL_H);
      const col = Math.min(FULL_W - 1, Math.floor(x));
      const row = Math.min(FULL_H - 1, Math.floor(FULL_H - y));
      onMapClick({ x, y, col, row });
    });

    containerRef.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    redraw();

    return () => {
      removeStrokeListeners();
      map.off("move zoom zoomend moveend resize viewreset", onMove);
      containerRef?.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      map.remove();
      mapRef = null;
      stroke = [];
      activePointerId = null;
    };
  });

  $effect(() => {
    claim;
    color;
    redraw();
  });

  $effect(() => {
    const map = mapRef;
    const drawMode = mode === "draw";
    const panWithSpace = spaceHeld;
    if (!map) return;
    if (drawMode && !panWithSpace) map.dragging.disable();
    else map.dragging.enable();
    if (!drawMode && activePointerId !== null) cancelStroke();
    const el = map.getContainer();
    el.classList.toggle("sketch-crosshair", !panWithSpace);
    el.classList.toggle("sketch-space-pan", panWithSpace);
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
