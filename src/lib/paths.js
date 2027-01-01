// Vite sets import.meta.env.BASE_URL from SvelteKit's paths.base, so the same
// build works at the domain root and under a GitHub Pages project subpath.
export const BASE_URL = import.meta.env.BASE_URL || "/";
export const BASE_PATH = BASE_URL.replace(/\/$/, "");

/** @param {string} path */
export function asset(path) {
  return `${BASE_PATH}/${String(path).replace(/^\/+/, "")}`;
}
