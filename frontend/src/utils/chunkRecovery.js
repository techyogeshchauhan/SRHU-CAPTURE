const RELOAD_KEY = "cc_chunk_reload_at";
const RELOAD_COOLDOWN_MS = 60_000;

export function isChunkLoadError(error) {
  const message = typeof error === "string" ? error : error?.message || "";
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Failed to load module script|Unable to preload CSS|Loading (?:CSS )?chunk .+ failed/i.test(message);
}

/**
 * An open tab can still reference chunks removed by a newer deployment.
 * Fetch the current document once, keeping its URL, session and saved drafts.
 * Persist the guard BEFORE navigating so a broken deployment cannot loop.
 */
export function recoverChunkLoad(error, browser = window) {
  if (!isChunkLoadError(error)) return false;
  try {
    const now = Date.now();
    const previous = Number(browser.sessionStorage.getItem(RELOAD_KEY));
    if (previous > 0 && now - previous < RELOAD_COOLDOWN_MS) return false;
    browser.sessionStorage.setItem(RELOAD_KEY, String(now));
    browser.location.reload();
    return true;
  } catch {
    // Without persistent storage, leave recovery to the visible reload button.
    return false;
  }
}

export function installChunkRecovery(browser = window) {
  const onPreloadError = (event) => {
    // Let React's error boundary handle persistent failures and runtime errors.
    if (recoverChunkLoad(event.payload, browser)) event.preventDefault();
  };
  browser.addEventListener("vite:preloadError", onPreloadError);
  return () => browser.removeEventListener("vite:preloadError", onPreloadError);
}
