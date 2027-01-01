<script>
  let { name, width = 18, height = 18, class: className = "" } = $props();
</script>

<svg
  {width}
  {height}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  class={className}
  aria-hidden="true"
>
  {#if name === "fill"}
    <path d="M4 7l8-4 8 4-2 10-9 2z" />
    <path d="M9 9l4-2 4 3-1 5-5 1z" fill="currentColor" stroke="none" opacity="0.35" />
  {:else if name === "polygon"}
    <path d="M4 7l7-5 9 5-2 11-10 1z" />
    <circle cx="4" cy="7" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="11" cy="2" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="20" cy="7" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="18" cy="18" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="8" cy="19" r="1.2" fill="currentColor" stroke="none" />
  {:else if name === "undo"}
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
  {:else if name === "trash"}
    <path d="M3 6h18" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  {:else if name === "download"}
    <path d="M12 3v12" />
    <path d="m7 10 5 5 5-5" />
    <path d="M5 21h14" />
  {:else if name === "image"}
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <path d="m21 15-5-5L5 21" />
  {:else if name === "package"}
    <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z" />
    <path d="m4 7.5 8 4.5 8-4.5" />
    <path d="M12 12v9" />
  {:else if name === "copy"}
    <rect width="13" height="13" x="8.5" y="8.5" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  {:else if name === "plus"}
    <path d="M12 5v14M5 12h14" />
  {:else if name === "minus"}
    <path d="M5 12h14" />
  {:else if name === "compass"}
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" />
  {:else if name === "external"}
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <path d="M15 3h6v6" />
    <path d="M10 14 21 3" />
  {:else if name === "check"}
    <path d="M20 6 9 17l-5-5" />
  {/if}
</svg>
