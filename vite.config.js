import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// GitHub Pages project sites live at /<repo-name>/. The deploy workflow sets
// BASE_PATH; local dev and preview use the domain root.
const rawBasePath = process.env.BASE_PATH || "";
/** @type {"" | `/${string}`} */
const basePath = rawBasePath
  ? /** @type {`/${string}`} */ (
      rawBasePath.startsWith("/") ? rawBasePath : `/${rawBasePath}`
    )
  : "";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: adapter({
        pages: "build",
        assets: "build",
        fallback: "index.html",
        precompress: false,
        strict: true,
      }),
      paths: {
        base: basePath,
      },
    }),
  ],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: "es2020",
  },
});
