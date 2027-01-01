<script>
  import { onMount } from "svelte";
  import SketchMap from "../lib/components/SketchMap.svelte";
  import Icon from "../lib/components/Icon.svelte";
  import GlobeHemisphereEast from "../lib/components/GlobeHemisphereEast.svelte";
  import { asset } from "../lib/paths.js";
  import { FULL_W, FULL_H, KM2_PER_PX2 } from "../lib/scale.js";
  import { latFromPixel, lngFromX } from "../lib/geo.js";
  import {
    computeClaim,
    findRegionAt,
    indexRegions,
  } from "../lib/claim.js";
  import {
    num,
    formatAreaValue,
    formatLat,
    formatLng,
  } from "../lib/format.js";
  import {
    areaNumbers,
    claimSummaryText,
    renderPreview,
    downloadPreviewPng,
    downloadPack,
  } from "../lib/export.js";

  const COLORS = [
    { hex: "#c026d3", name: "Magenta" },
    { hex: "#22d3ee", name: "Cyan" },
    { hex: "#fb923c", name: "Orange" },
    { hex: "#111827", name: "Charcoal" },
  ];

  let mode = $state("fill"); // "fill" | "draw"
  let parts = $state([]); // {type:"region", id} | {type:"polygon", points}
  let draft = $state([]); // polygon points being drawn
  let color = $state(COLORS[0].hex);
  let label = $state("Urth map claim sketch");
  let regionsData = $state(null);
  let regionsLoading = $state(true);
  let regionsError = $state("");
  let cursor = $state(null);
  let toast = $state(null);
  let exporting = $state("");
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let toastTimer;

  const regions = $derived(regionsData?.regions ?? []);
  const regionById = $derived(indexRegions(regions));
  const claim = $derived(computeClaim(parts, regionById, FULL_H));
  const hasClaim = $derived(claim.areaPx > 0);
  const area = $derived(areaNumbers(claim.areaPx));
  const regionCount = $derived(parts.filter((p) => p.type === "region").length);
  const polygonCount = $derived(parts.filter((p) => p.type === "polygon").length);
  const mapRevision = $derived((regionsData?.sourceSha256 ?? "").slice(0, 12));
  const cursorInfo = $derived.by(() => {
    if (!cursor) return null;
    return {
      ...cursor,
      lat: latFromPixel(cursor.y, FULL_H),
      lng: lngFromX(cursor.x, FULL_W),
    };
  });

  onMount(() => {
    let alive = true;
    fetch(asset("claim-regions.json"))
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (!alive) return;
        regionsData = data;
        regionsLoading = false;
      })
      .catch((e) => {
        if (!alive) return;
        regionsError = e.message || "Could not load regions";
        regionsLoading = false;
        showToast("Could not load political regions");
      });
    return () => {
      alive = false;
    };
  });

  function showToast(message) {
    if (toastTimer) clearTimeout(toastTimer);
    toast = { id: Date.now(), message };
    toastTimer = setTimeout(() => {
      toast = null;
    }, 2400);
  }

  function setMode(next) {
    if (next === mode) return;
    mode = next;
    if (next !== "draw") draft = [];
  }

  function handleMapClick({ x, y, col, row }) {
    if (mode === "fill") {
      if (!regionsData) {
        showToast("Regions are still loading");
        return;
      }
      const region = findRegionAt(regions, col, row);
      if (!region) {
        showToast("Click inside a coloured land region");
        return;
      }
      const existing = parts.findIndex(
        (p) => p.type === "region" && p.id === region.id
      );
      if (existing >= 0) {
        parts = parts.filter((_, i) => i !== existing);
        showToast("Region removed");
      } else {
        parts = [...parts, { type: "region", id: region.id }];
        showToast(`Region added · ${formatAreaValue(region.areaPx * KM2_PER_PX2)} km²`);
      }
    } else {
      draft = [...draft, { x, y }];
    }
  }

  function handleDblClick() {
    if (mode !== "draw") return;
    finishDraft(true);
  }

  function finishDraft(dropLast = false) {
    if (mode !== "draw") return;
    const pts = dropLast ? draft.slice(0, -1) : draft;
    if (pts.length >= 3) {
      parts = [...parts, { type: "polygon", points: pts }];
      draft = [];
      showToast("Polygon added");
    } else {
      draft = pts;
      if (dropLast) showToast("Add at least 3 points to finish");
    }
  }

  function undo() {
    if (draft.length) draft = draft.slice(0, -1);
    else if (parts.length) parts = parts.slice(0, -1);
  }

  function clearAll() {
    parts = [];
    draft = [];
    showToast("Cleared sketch");
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  async function copySummary() {
    if (!hasClaim) return;
    const text = claimSummaryText({
      label: label.trim() || "Urth map claim sketch",
      claim,
      area,
    });
    navigator.clipboard?.writeText(text).then(
      () => showToast("Coordinates copied"),
      () => showToast("Copy failed")
    );
  }

  async function downloadImage() {
    if (!hasClaim || exporting) return;
    exporting = "png";
    try {
      const blob = await renderPreview({
        label,
        claim,
        color,
        mapRevision,
        createdAt: today(),
      });
      downloadPreviewPng(blob, label);
      showToast("Claim image downloaded");
    } catch (e) {
      showToast(e.message || "Image export failed");
    } finally {
      exporting = "";
    }
  }

  async function downloadCartographerPack() {
    if (!hasClaim || exporting) return;
    exporting = "pack";
    try {
      const createdAt = today();
      const previewBlob = await renderPreview({
        label,
        claim,
        color,
        mapRevision,
        createdAt,
      });
      await downloadPack({
        label: label.trim() || "Urth map claim sketch",
        color,
        parts,
        claim,
        regionsInfo: regionsData,
        previewBlob,
        createdAt,
      });
      showToast("Cartographer pack downloaded");
    } catch (e) {
      showToast(e.message || "Pack export failed");
    } finally {
      exporting = "";
    }
  }

  $effect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (e.key === "Enter") {
        if (mode === "draw" && draft.length >= 3) finishDraft(false);
      } else if (e.key === "Escape") {
        if (draft.length) draft = draft.slice(0, -1);
        else if (parts.length) parts = parts.slice(0, -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
</script>

<div class="w-full h-[100dvh] flex flex-col bg-[#e5e3df] text-zinc-800 font-sans overflow-hidden">
  <header
    class="h-[56px] shrink-0 flex items-center gap-3 px-4 bg-white border-b border-[#e5e7eb] z-[1001] relative"
  >
    <div class="flex items-center gap-2.5 min-w-0">
      <GlobeHemisphereEast size={21} color="#6ea7a1" />
      <span class="urth-logo truncate">Urth Atlas Sketch</span>
    </div>
    <span class="hidden lg:inline text-[12px] text-zinc-500 ml-1">
      Unofficial claim sketch tool
    </span>
    <div class="ml-auto flex items-center gap-3 shrink-0 text-[12px] font-semibold">
      <a
        href="https://atlas.urthmaps.com"
        target="_blank"
        rel="noopener noreferrer"
        class="hidden sm:inline-flex items-center gap-1.5 text-zinc-600 hover:text-[#1a6f34] transition-colors"
        title="Open the main Urth Atlas map"
      >
        Urth Atlas <Icon name="external" width={13} height={13} />
      </a>
      <a
        href="https://forum.theeastpacific.com/"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1.5 text-zinc-600 hover:text-[#1a6f34] transition-colors"
        title="Claims are submitted on the TEP forum"
      >
        TEP forum <Icon name="external" width={13} height={13} />
      </a>
    </div>
  </header>

  <div class="flex-1 flex flex-col md:flex-row min-h-0">
    <aside
      class="w-full md:w-[340px] shrink-0 bg-white border-b md:border-b-0 md:border-r border-[#e5e7eb] overflow-y-auto max-h-[48vh] md:max-h-none z-[1000] shadow-[2px_0_8px_rgba(0,0,0,0.04)]"
    >
      <div class="p-4 space-y-5">
        <div class="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div class="text-[10px] font-bold tracking-widest uppercase text-amber-700 mb-1">
            Unofficial sketch tool
          </div>
          <p class="text-[11px] leading-4 text-amber-900">
            Nothing drawn here is submitted or approved. Use this page to make a
            clean claim image and coordinates, then post your claim on the TEP
            forum for the cartographers.
          </p>
        </div>

        <section>
          <div class="text-[10px] font-bold tracking-[0.14em] uppercase text-[#6b7280] mb-2">
            Claim area
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onclick={() => setMode("fill")}
              aria-pressed={mode === "fill"}
              class={`h-9 rounded-md text-[12px] font-semibold border transition-colors flex items-center justify-center gap-1.5 ${
                mode === "fill"
                  ? "bg-[#1a6f34] text-white border-[#1a6f34]"
                  : "bg-white text-zinc-700 border-zinc-200 hover:border-zinc-300"
              }`}
            >
              <Icon name="fill" width={15} height={15} /> Fill region
            </button>
            <button
              type="button"
              onclick={() => setMode("draw")}
              aria-pressed={mode === "draw"}
              class={`h-9 rounded-md text-[12px] font-semibold border transition-colors flex items-center justify-center gap-1.5 ${
                mode === "draw"
                  ? "bg-[#1a6f34] text-white border-[#1a6f34]"
                  : "bg-white text-zinc-700 border-zinc-200 hover:border-zinc-300"
              }`}
            >
              <Icon name="polygon" width={15} height={15} /> Draw polygon
            </button>
          </div>
          <p class="mt-2 text-[11px] leading-4 text-[#6b7280]">
            {#if mode === "fill"}
              Click inside a coloured political region to add it. Click it again to
              remove it. Add islands with more clicks.
            {:else}
              Click to add points. Press Enter or double-click to finish. Esc removes
              the last point.
            {/if}
          </p>
          {#if mode === "draw" && draft.length > 0}
            <button
              type="button"
              onclick={() => finishDraft(false)}
              disabled={draft.length < 3}
              class="mt-2 w-full h-8 rounded-md bg-[#1a6f34] text-white text-[12px] font-semibold hover:bg-[#145729] disabled:opacity-40 transition-colors"
            >
              Finish polygon ({draft.length} {draft.length === 1 ? "point" : "points"})
            </button>
          {/if}
        </section>

        <section>
          <div class="text-[10px] font-bold tracking-[0.14em] uppercase text-[#6b7280] mb-2">
            Selected area
          </div>
          <div class="rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-3">
            {#if hasClaim}
              <div class="flex items-baseline gap-2 flex-wrap">
                <span class="text-[23px] font-extrabold leading-7 text-[#111827]">
                  {formatAreaValue(area.km2)} km²
                </span>
                <span class="text-[12px] text-zinc-500">{formatAreaValue(area.mi2)} mi²</span>
              </div>
              <div class="mt-1 text-[11px] font-mono text-zinc-500">
                {num(area.px, 0)} px²
              </div>
              <div class="mt-2.5 pt-2 border-t border-[#e5e7eb] text-[11px] font-mono text-zinc-700 space-y-1">
                <div>
                  Bounds&nbsp; X {Math.floor(claim.atlasBounds.xMin)}–{Math.ceil(claim.atlasBounds.xMax)}
                  &nbsp;·&nbsp; Y {Math.floor(claim.atlasBounds.yMin)}–{Math.ceil(claim.atlasBounds.yMax)}
                </div>
                <div>
                  Centroid X {claim.centroid.x.toFixed(1)} · Y {claim.centroid.y.toFixed(1)}
                </div>
                <div class="text-zinc-500">
                  {formatLat(latFromPixel(claim.centroid.y, FULL_H))} · {formatLng(lngFromX(claim.centroid.x, FULL_W))}
                </div>
              </div>
            {:else}
              <div class="text-[15px] font-semibold text-zinc-500">Nothing selected</div>
              <div class="mt-1 text-[11px] leading-4 text-[#6b7280]">
                Fill a region or finish a polygon to see its area and coordinates.
              </div>
            {/if}
            <div class="mt-2 text-[11px] text-[#6b7280]">
              {regionCount} {regionCount === 1 ? "region" : "regions"} · {polygonCount}
              {polygonCount === 1 ? "polygon" : "polygons"}
            </div>
            <div class="mt-0.5 text-[10px] font-mono text-zinc-400">
              Map rev {mapRevision || "…"} · {FULL_W}×{FULL_H}
            </div>
          </div>
          <div class="mt-2 flex gap-1.5">
            <button
              type="button"
              onclick={undo}
              disabled={!draft.length && !parts.length}
              class="flex-1 h-8 rounded-md bg-white border border-zinc-200 text-zinc-700 text-[12px] font-semibold flex items-center justify-center gap-1.5 hover:bg-zinc-50 disabled:opacity-40 transition-colors"
            >
              <Icon name="undo" width={14} height={14} /> Undo
            </button>
            <button
              type="button"
              onclick={clearAll}
              disabled={!draft.length && !parts.length}
              class="flex-1 h-8 rounded-md bg-white border border-zinc-200 text-zinc-700 text-[12px] font-semibold flex items-center justify-center gap-1.5 hover:bg-zinc-50 disabled:opacity-40 transition-colors"
            >
              <Icon name="trash" width={14} height={14} /> Clear
            </button>
          </div>
        </section>

        <section>
          <div class="text-[10px] font-bold tracking-[0.14em] uppercase text-[#6b7280] mb-2">
            Image label
          </div>
          <label for="sketch-label" class="sr-only">Image label</label>
          <input
            id="sketch-label"
            bind:value={label}
            maxlength="80"
            placeholder="Urth map claim sketch"
            spellcheck="false"
            class="w-full h-9 px-3 rounded-md bg-[#f9fafb] border border-[#e5e7eb] focus:bg-white focus:border-[#1a6f34] outline-none text-[13px] placeholder:text-zinc-400"
          />
          <div class="mt-2.5 text-[10px] font-bold tracking-[0.14em] uppercase text-[#6b7280] mb-1.5">
            Highlight color
          </div>
          <div class="flex items-center gap-2.5">
            {#each COLORS as c (c.hex)}
              <button
                type="button"
                title={c.name}
                aria-label={`Use ${c.name}`}
                aria-pressed={color === c.hex}
                onclick={() => (color = c.hex)}
                class={`w-7 h-7 rounded-full ring-offset-2 ring-offset-white transition-shadow ${
                  color === c.hex ? "ring-2 ring-[#111827]" : "ring-1 ring-black/15"
                }`}
                style:background-color={c.hex}
              ></button>
            {/each}
          </div>
        </section>

        <section>
          <div class="text-[10px] font-bold tracking-[0.14em] uppercase text-[#6b7280] mb-2">
            Export
          </div>
          <div class="space-y-1.5">
            <button
              type="button"
              onclick={downloadImage}
              disabled={!hasClaim || !!exporting}
              class="w-full h-9 rounded-md bg-[#1a6f34] text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 hover:bg-[#145729] transition-colors"
            >
              <Icon name="image" width={14} height={14} />
              {exporting === "png" ? "Preparing image…" : "Download claim image (PNG)"}
            </button>
            <button
              type="button"
              onclick={downloadCartographerPack}
              disabled={!hasClaim || !!exporting}
              class="w-full h-9 rounded-md bg-white border border-[#d1d5db] text-zinc-700 text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 hover:bg-[#f9fafb] transition-colors"
            >
              <Icon name="package" width={14} height={14} />
              {exporting === "pack"
                ? "Preparing cartographer pack…"
                : "Download cartographer pack (.zip)"}
            </button>
            <button
              type="button"
              onclick={copySummary}
              disabled={!hasClaim || !!exporting}
              class="w-full h-8 rounded-md bg-white border border-zinc-200 text-zinc-600 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 hover:bg-zinc-50 transition-colors"
            >
              <Icon name="copy" width={13} height={13} /> Copy coordinates
            </button>
          </div>
          <p class="mt-2 text-[11px] leading-4 text-[#6b7280]">
            The ZIP includes the forum image, a transparent claim mask for the
            11232×7525 map, and a JSON file with coordinates and area. Nothing is
            uploaded.
          </p>
          {#if regionsError}
            <p class="mt-2 text-[11px] text-red-600">
              Could not load political regions: {regionsError}
            </p>
          {/if}
        </section>
      </div>
    </aside>

    <main class="flex-1 relative min-h-[280px] bg-[#7499b4] overflow-hidden">
      <SketchMap
        claim={hasClaim ? claim : null}
        {draft}
        {color}
        loading={regionsLoading}
        onMapClick={handleMapClick}
        onDblClick={handleDblClick}
        onCursor={(c) => (cursor = c)}
      />

      {#if toast}
        <div class="absolute bottom-14 left-1/2 -translate-x-1/2 z-[1200] pointer-events-none sketch-toast">
          <div
            class="bg-zinc-900 text-white text-[12px] font-medium px-4 py-2 rounded-full shadow-xl flex items-center gap-2 whitespace-nowrap"
          >
            <Icon name="check" width={14} height={14} class="text-emerald-400" />
            {toast.message}
          </div>
        </div>
      {/if}
    </main>
  </div>

  <footer
    class="h-[28px] shrink-0 bg-[#f9fafb] border-t border-[#e5e7eb] flex items-center gap-3 px-3 z-[1001] text-[12px] font-mono text-zinc-600 select-none overflow-hidden whitespace-nowrap"
  >
    <div class="truncate">
      {#if cursorInfo}
        X: {num(cursorInfo.x, 0)} Y: {num(cursorInfo.y, 0)} | Lat {formatLat(cursorInfo.lat)} Lng {formatLng(cursorInfo.lng)}
      {:else}
        Move over the map for coordinates
      {/if}
    </div>
    <div class="mx-auto hidden md:block text-zinc-500">
      {mode === "fill"
        ? "Fill region: click political regions to add or remove them"
        : "Draw polygon: click points, Enter or double-click to finish, Esc removes a point"}
    </div>
    <div class="hidden sm:block text-zinc-500 shrink-0">
      Unofficial sketch · claims are handled on the TEP forum
    </div>
  </footer>
</div>
